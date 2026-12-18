//! Parsing that runs the scripts of a document as it reads them.
//!
//! A normal parse builds the whole tree, and the host runs the scripts later.
//! A browser interleaves the two: a `script` element runs when its end tag is
//! read, before the parser reads the next token. This module gives the HTML
//! and XML parsers a sink and hooks that run each script in the open realm and
//! announce the parser writes to `MutationObserver` before the next script.

use crate::ScriptError;
use html5lib_parser::{Namespace as SinkNamespace, ParseOptions, TreeSink};
use v8::PinScope;
use zip_dom::xml::XmlParseHooks;
use zip_dom::{Document, Namespace, NodeData, NodeId};

thread_local! {
    /// Text that a parser script writes with `document.write`.
    static PARSER_WRITES: std::cell::RefCell<Vec<String>> =
        const { std::cell::RefCell::new(Vec::new()) };
}

/// Starts collecting the text one parser script writes.
fn begin_parser_writes() {
    PARSER_WRITES.with(|cell| cell.borrow_mut().push(String::new()));
}

/// Adds text to the write buffer of the parser script that is running.
///
/// Returns `false` when no parser script is running.
pub(crate) fn capture_parser_write(text: &str) -> bool {
    PARSER_WRITES.with(|cell| {
        let mut cell = cell.borrow_mut();
        let Some(buffer) = cell.last_mut() else {
            return false;
        };
        buffer.push_str(text);
        true
    })
}

/// Ends collection and returns the text the parser script wrote.
fn take_parser_writes() -> Option<String> {
    PARSER_WRITES.with(|cell| cell.borrow_mut().pop())
}

/// One child list write of the parser, with the siblings at write time.
struct PendingMutation {
    parent: NodeId,
    added: Option<NodeId>,
    removed: Option<NodeId>,
    previous: Option<NodeId>,
    next: Option<NodeId>,
}

/// The markers and target of a `<template for>` that the parser patches as it reads.
struct TemplatePatch {
    target: NodeId,
    start: NodeId,
    end: Option<NodeId>,
    reference: Option<NodeId>,
    contents: Option<NodeId>,
}

/// The HTML tree sink that records parser writes and notes script elements.
struct LiveHtmlSink {
    document: Document,
    pending: Vec<PendingMutation>,
    record: bool,
    last_script: Option<NodeId>,
    has_declarative_shadow: bool,
    patch_index: crate::template_for::PatchIndex,
    template_namespaces: std::collections::HashMap<NodeId, Namespace>,
    patched_scripts: std::collections::VecDeque<NodeId>,
    patched_elements: Vec<NodeId>,
    dsd_winners: std::collections::HashSet<NodeId>,
    dsd_hosts: std::collections::HashSet<NodeId>,
    redirects: std::collections::HashMap<NodeId, (NodeId, Option<NodeId>)>,
    pending_patches: std::collections::HashMap<NodeId, TemplatePatch>,
    template_patches: std::collections::HashMap<NodeId, TemplatePatch>,
    pending_template: Option<NodeId>,
    pending_removals: Vec<NodeId>,
    pending_metas: Vec<NodeId>,
    pending_nonces: Vec<NodeId>,
    parser_forms: Vec<(NodeId, NodeId)>,
    synced_forms: usize,
}

impl LiveHtmlSink {
    fn new() -> Self {
        Self {
            document: Document::new(),
            pending: Vec::new(),
            record: false,
            last_script: None,
            has_declarative_shadow: false,
            patch_index: crate::template_for::PatchIndex::new(),
            template_namespaces: std::collections::HashMap::new(),
            patched_scripts: std::collections::VecDeque::new(),
            patched_elements: Vec::new(),
            dsd_winners: std::collections::HashSet::new(),
            dsd_hosts: std::collections::HashSet::new(),
            redirects: std::collections::HashMap::new(),
            pending_patches: std::collections::HashMap::new(),
            template_patches: std::collections::HashMap::new(),
            pending_template: None,
            pending_removals: Vec::new(),
            pending_metas: Vec::new(),
            pending_nonces: Vec::new(),
            parser_forms: Vec::new(),
            synced_forms: 0,
        }
    }

    /// Maps an insertion into a redirected template contents node to its target.
    fn redirect_location(
        &self,
        parent: NodeId,
        reference: Option<NodeId>,
    ) -> (NodeId, Option<NodeId>, bool) {
        let Some(&(target, redirect_reference)) = self.redirects.get(&parent) else {
            return (parent, reference, false);
        };
        let valid = |node: NodeId| {
            self.document
                .node(node)
                .and_then(|node| node.parent())
                .is_some_and(|parent| parent == target)
        };
        let reference = reference
            .filter(|reference| valid(*reference))
            .or_else(|| redirect_reference.filter(|reference| valid(*reference)));
        (target, reference, true)
    }

    /// Notes an element inserted by a template patch for custom element upgrade.
    fn note_patched(&mut self, node: NodeId) {
        if self
            .document
            .node(node)
            .is_some_and(|node| node.data().as_element().is_some())
            && !in_template_contents_in(&self.document, node)
        {
            self.patched_elements.push(node);
        }
    }

    /// Removes `child` from `parent` and records the write for observers.
    fn remove_recorded(&mut self, parent: NodeId, child: NodeId) {
        let children = self
            .document
            .node(parent)
            .map(|node| node.children().to_vec())
            .unwrap_or_default();
        let index = children.iter().position(|item| *item == child);
        let previous = index
            .and_then(|index| index.checked_sub(1))
            .and_then(|index| children.get(index).copied());
        let next = index.and_then(|index| children.get(index + 1).copied());
        if self.document.remove_child(parent, child).is_ok() && self.record {
            self.pending.push(PendingMutation {
                parent,
                added: None,
                removed: Some(child),
                previous,
                next,
            });
        }
    }

    /// Notes a `<template shadowrootmode>` that must become a shadow root
    /// before the next script runs.
    fn note_declarative_shadow(&mut self, parent: NodeId, node: NodeId) {
        let is_declarative = self
            .document
            .node(node)
            .and_then(|node| node.data().as_element())
            .is_some_and(|element| {
                element.namespace() == Namespace::Html
                    && element.name() == "template"
                    && element.attributes().iter().any(|attribute| {
                        attribute.name() == "shadowrootmode"
                            && matches!(attribute.value(), "open" | "closed")
                    })
            });
        if is_declarative {
            self.has_declarative_shadow = true;
            let host = self
                .document
                .node(parent)
                .and_then(|node| node.data().as_element())
                .is_some_and(|element| {
                    element.namespace() == Namespace::Html
                        && (matches!(
                            element.name(),
                            "article"
                                | "aside"
                                | "blockquote"
                                | "body"
                                | "div"
                                | "footer"
                                | "h1"
                                | "h2"
                                | "h3"
                                | "h4"
                                | "h5"
                                | "h6"
                                | "header"
                                | "main"
                                | "nav"
                                | "p"
                                | "section"
                                | "span"
                        ) || element.name().contains('-'))
                });
            if host && !self.dsd_hosts.contains(&parent) {
                self.dsd_hosts.insert(parent);
                self.dsd_winners.insert(node);
            }
        }
    }

    /// Records an insertion of `child` into `parent`.
    fn note_added(
        &mut self,
        parent: NodeId,
        child: NodeId,
        previous: Option<NodeId>,
        next: Option<NodeId>,
    ) {
        if !self.record {
            return;
        }
        self.pending.push(PendingMutation {
            parent,
            added: Some(child),
            removed: None,
            previous,
            next,
        });
    }

    /// Queues a `meta` element the parser connected, so the referrer policy
    /// of the document is set before the next script runs.
    fn note_meta(&mut self, child: NodeId) {
        if self
            .document
            .node(child)
            .and_then(|node| node.data().as_element())
            .is_some_and(|element| {
                matches!(element.name(), "meta" | "style" | "link" | "img" | "use")
                    || (element.name() == "image" && element.namespace() == Namespace::Svg)
            })
        {
            self.pending_metas.push(child);
        }
    }

    /// Returns the last child of `parent`.
    fn last_child(&self, parent: NodeId) -> Option<NodeId> {
        self.document
            .node(parent)
            .and_then(|node| node.children().last().copied())
    }
}

/// Reports whether a node is or contains an HTML `iframe`.
fn contains_frame(document: &Document, node: NodeId) -> bool {
    let Some(current) = document.node(node) else {
        return false;
    };
    if current
        .data()
        .as_element()
        .is_some_and(|element| element.namespace() == Namespace::Html && element.name() == "iframe")
    {
        return true;
    }
    current
        .children()
        .iter()
        .any(|&child| contains_frame(document, child))
}

/// Converts a parser namespace to the namespace of the DOM.
fn dom_namespace(namespace: SinkNamespace) -> Namespace {
    match namespace {
        SinkNamespace::Html => Namespace::Html,
        SinkNamespace::Svg => Namespace::Svg,
        SinkNamespace::MathMl => Namespace::MathMl,
    }
}

/// Converts a DOM namespace to the namespace of the parser.
fn parser_namespace(namespace: Namespace) -> SinkNamespace {
    match namespace {
        Namespace::Html => SinkNamespace::Html,
        Namespace::Svg => SinkNamespace::Svg,
        Namespace::MathMl => SinkNamespace::MathMl,
    }
}

impl TreeSink for LiveHtmlSink {
    type Node = NodeId;

    fn root(&self) -> Self::Node {
        self.document.root()
    }

    fn create_element(&mut self, namespace: SinkNamespace, name: &str) -> Self::Node {
        let namespace = dom_namespace(namespace);
        let node = self.document.create_element_in(namespace, name);
        if matches!(namespace, Namespace::Html | Namespace::Svg)
            && name.eq_ignore_ascii_case("script")
        {
            self.last_script = Some(node);
        }
        node
    }

    fn associate_form_control(&mut self, control: Self::Node, form: Self::Node) {
        self.parser_forms.push((control, form));
    }

    fn create_text(&mut self, text: &str) -> Self::Node {
        self.document.create_text(text)
    }

    fn create_comment(&mut self, text: &str) -> Self::Node {
        self.document.create_comment(text)
    }

    fn create_doctype(
        &mut self,
        name: &str,
        public_id: Option<&str>,
        system_id: Option<&str>,
    ) -> Self::Node {
        let doctype =
            zip_dom::Doctype::with_ids(name, public_id.map(Into::into), system_id.map(Into::into));
        self.document.create_doctype(doctype)
    }

    fn create_processing_instruction(&mut self, target: &str, data: &str) -> Self::Node {
        self.document.create_processing_instruction(target, data)
    }

    fn create_contents(&mut self) -> Self::Node {
        let contents = self.document.create_template_contents();
        if let Some(template) = self.pending_template.take()
            && let Some(patch) = self.pending_patches.remove(&template)
        {
            self.redirects
                .insert(contents, (patch.target, patch.reference));
            self.template_patches.insert(
                template,
                TemplatePatch {
                    contents: Some(contents),
                    ..patch
                },
            );
        }
        contents
    }

    fn template_content_namespace(&mut self, template: Self::Node) -> SinkNamespace {
        let namespace = crate::template_for::template_content_namespace(
            &self.document,
            template,
            &mut self.patch_index,
            true,
        );
        if let Some(patch) = crate::template_for::prepare_stream_patch(
            &self.document,
            template,
            &mut self.patch_index,
            true,
        ) {
            let deferred = patch
                .interior
                .iter()
                .any(|&node| contains_frame(&self.document, node));
            if deferred {
                self.pending_removals.extend(patch.interior);
            } else {
                for child in patch.interior {
                    let parent = patch.target;
                    let children = self
                        .document
                        .node(parent)
                        .map(|node| node.children().to_vec())
                        .unwrap_or_default();
                    let index = children.iter().position(|item| *item == child);
                    let previous = index
                        .and_then(|index| index.checked_sub(1))
                        .and_then(|index| children.get(index).copied());
                    let next = index.and_then(|index| children.get(index + 1).copied());
                    if self.document.remove_child(parent, child).is_ok() && self.record {
                        self.pending.push(PendingMutation {
                            parent,
                            added: None,
                            removed: Some(child),
                            previous,
                            next,
                        });
                    }
                }
            }
            self.pending_patches.insert(
                template,
                TemplatePatch {
                    target: patch.target,
                    start: patch.start,
                    end: patch.end,
                    reference: patch.reference,
                    contents: None,
                },
            );
            self.pending_template = Some(template);
        }
        parser_namespace(namespace)
    }

    fn set_template_namespace(&mut self, contents: Self::Node, namespace: SinkNamespace) {
        self.template_namespaces
            .insert(contents, dom_namespace(namespace));
    }

    fn template_namespace(&self, contents: Self::Node) -> Option<SinkNamespace> {
        self.template_namespaces
            .get(&contents)
            .copied()
            .map(parser_namespace)
    }

    fn append_child(&mut self, parent: Self::Node, child: Self::Node) -> bool {
        let (parent, reference, redirected) = self.redirect_location(parent, None);
        let previous = match reference {
            Some(reference) => self.document.node(parent).and_then(|node| {
                node.children()
                    .iter()
                    .position(|item| *item == reference)
                    .and_then(|index| index.checked_sub(1))
                    .and_then(|index| node.children().get(index).copied())
            }),
            None => self.last_child(parent),
        };
        let result = match reference {
            Some(reference) => self.document.insert_before(parent, child, Some(reference)),
            None => self.document.append_child(parent, child),
        };
        if result.is_err() {
            return false;
        }
        self.note_added(parent, child, previous, reference);
        self.note_declarative_shadow(parent, child);
        self.note_meta(child);
        if self
            .document
            .node(child)
            .is_some_and(|node| matches!(node.data(), NodeData::ProcessingInstruction(_)))
        {
            self.patch_index.clear();
        }
        if redirected {
            self.note_patched(child);
        }
        true
    }

    fn append_text(&mut self, parent: Self::Node, text: &str) -> Option<Self::Node> {
        let (parent, reference, _redirected) = self.redirect_location(parent, None);
        let previous = match reference {
            Some(reference) => self.document.node(parent).and_then(|node| {
                node.children()
                    .iter()
                    .position(|item| *item == reference)
                    .and_then(|index| index.checked_sub(1))
                    .and_then(|index| node.children().get(index).copied())
            }),
            None => self.last_child(parent),
        };
        let child = match reference {
            Some(reference) => {
                let child = self.document.create_text(text);
                if self
                    .document
                    .insert_before(parent, child, Some(reference))
                    .is_err()
                {
                    return None;
                }
                child
            }
            None => self.document.append_text(parent, text).ok()?,
        };
        if previous != Some(child) {
            self.note_added(parent, child, previous, reference);
        }
        Some(child)
    }

    fn insert_before(
        &mut self,
        parent: Self::Node,
        child: Self::Node,
        reference: Option<Self::Node>,
    ) -> bool {
        let (parent, reference, redirected) = self.redirect_location(parent, reference);
        let previous = match reference {
            Some(reference) => self.document.node(parent).and_then(|node| {
                node.children()
                    .iter()
                    .position(|item| *item == reference)
                    .and_then(|index| index.checked_sub(1))
                    .and_then(|index| node.children().get(index).copied())
            }),
            None => self.last_child(parent),
        };
        if self
            .document
            .insert_before(parent, child, reference)
            .is_err()
        {
            return false;
        }
        self.note_added(parent, child, previous, reference);
        self.note_declarative_shadow(parent, child);
        self.note_meta(child);
        if self
            .document
            .node(child)
            .is_some_and(|node| matches!(node.data(), NodeData::ProcessingInstruction(_)))
        {
            self.patch_index.clear();
        }
        if redirected {
            self.note_patched(child);
        }
        true
    }

    fn remove_child(&mut self, parent: Self::Node, child: Self::Node) -> bool {
        let siblings = self.document.node(parent).and_then(|node| {
            let children = node.children();
            let index = children.iter().position(|item| *item == child)?;
            Some((
                index
                    .checked_sub(1)
                    .and_then(|index| children.get(index).copied()),
                children.get(index + 1).copied(),
            ))
        });
        if self.document.remove_child(parent, child).is_err() {
            return false;
        }
        if self.record {
            let (previous, next) = siblings.unwrap_or((None, None));
            self.pending.push(PendingMutation {
                parent,
                added: None,
                removed: Some(child),
                previous,
                next,
            });
        }
        true
    }

    fn set_attribute(
        &mut self,
        node: Self::Node,
        prefix: Option<&str>,
        name: &str,
        value: &str,
    ) -> bool {
        let result = match prefix {
            Some(prefix) => self
                .document
                .set_attribute_with_prefix(node, prefix, name, value),
            None => self
                .document
                .set_attribute_preserving_case(node, name, value),
        };
        if result.is_ok()
            && name.eq_ignore_ascii_case("style")
            && self
                .document
                .node(node)
                .is_some_and(|node| node.as_element().is_some())
            && !self.pending_metas.contains(&node)
        {
            self.pending_metas.push(node);
        }
        if result.is_ok()
            && name.eq_ignore_ascii_case("nonce")
            && self
                .document
                .node(node)
                .is_some_and(|node| node.as_element().is_some())
            && !self.pending_nonces.contains(&node)
        {
            self.pending_nonces.push(node);
        }
        result.is_ok()
    }

    fn parent(&self, node: Self::Node) -> Option<Self::Node> {
        self.document.node(node).and_then(|node| node.parent())
    }

    fn children(&self, node: Self::Node) -> Vec<Self::Node> {
        self.document
            .node(node)
            .map(|node| node.children().to_vec())
            .unwrap_or_default()
    }

    fn element_name(&self, node: Self::Node) -> Option<&str> {
        self.document.element_name(node)
    }

    fn element_namespace(&self, node: Self::Node) -> Option<SinkNamespace> {
        self.document.element_namespace(node).map(parser_namespace)
    }

    fn attribute(&self, node: Self::Node, name: &str) -> Option<&str> {
        self.document.attribute(node, name)
    }

    fn attributes(&self, node: Self::Node) -> Vec<(Option<&str>, &str, &str)> {
        let Some(element) = self.document.node(node).and_then(|node| node.as_element()) else {
            return Vec::new();
        };
        element
            .attributes()
            .iter()
            .map(|attribute| (attribute.prefix(), attribute.name(), attribute.value()))
            .collect()
    }

    fn text(&self, node: Self::Node) -> Option<&str> {
        match self.document.node(node)?.data() {
            NodeData::Text(text) => Some(text),
            _ => None,
        }
    }

    fn is_doctype(&self, node: Self::Node) -> bool {
        self.document
            .node(node)
            .is_some_and(|node| node.data().as_doctype().is_some())
    }

    fn is_contents(&self, node: Self::Node) -> bool {
        self.document
            .node(node)
            .is_some_and(|node| node.data().is_template_contents())
    }

    fn stream_finish_template(&mut self, template: Self::Node) {
        if let Some(patch) = self
            .template_patches
            .remove(&template)
            .or_else(|| self.pending_patches.remove(&template))
        {
            if let Some(contents) = patch.contents {
                self.redirects.remove(&contents);
            }
            if let Some(parent) = self
                .document
                .node(patch.start)
                .and_then(|node| node.parent())
            {
                self.remove_recorded(parent, patch.start);
            }
            if let Some(end) = patch.end
                && end != patch.start
                && let Some(parent) = self.document.node(end).and_then(|node| node.parent())
            {
                self.remove_recorded(parent, end);
            }
            if let Some(parent) = self.document.node(template).and_then(|node| node.parent()) {
                self.remove_recorded(parent, template);
            }
            return;
        }
        self.patched_elements.push(template);
        if self.dsd_winners.contains(&template) {
            return;
        }
        let outcome = crate::template_for::patch_template(
            &mut self.document,
            template,
            &mut self.patch_index,
            crate::template_for::PatchOptions {
                redirect_body: true,
                shadowrootmode_wins: false,
                fragment_target_refuses: false,
            },
        );
        let Some(outcome) = outcome else {
            return;
        };
        for event in outcome.events {
            if let Some(added) = event.added
                && !in_template_contents_in(&self.document, added)
            {
                self.patched_elements.push(added);
            }
            if self.record {
                self.pending.push(PendingMutation {
                    parent: event.parent,
                    added: event.added,
                    removed: event.removed,
                    previous: event.previous,
                    next: event.next,
                });
            }
        }
        for node in outcome.scripts {
            let inside = in_template_contents_in(&self.document, node);
            if !inside {
                self.patched_scripts.push_back(node);
            }
        }
    }
}

/// Reports whether a node is inside the contents fragment of a template.
fn in_template_contents(document: &Document, node: NodeId) -> bool {
    if let Some(inside) =
        super::with_session(|session| in_template_contents_in(&session.document, node))
    {
        return inside;
    }
    in_template_contents_in(document, node)
}

fn in_template_contents_in(document: &Document, node: NodeId) -> bool {
    let mut current = node;
    while let Some(current_node) = document.node(current) {
        if matches!(current_node.data(), NodeData::TemplateContents) {
            return true;
        }
        let Some(parent) = current_node.parent() else {
            return false;
        };
        current = parent;
    }
    false
}

/// Information about a parser script.
struct ParserScriptInfo {
    text: String,
    is_module: bool,
}

/// Reads the source of a parser script through the connection rules.
///
/// Returns `None` when the script does not run: a missing source, a blocked
/// type, or an empty body.
fn parser_script_text(
    scope: &mut PinScope<'_, '_>,
    node: NodeId,
    fallback: &str,
) -> Option<ParserScriptInfo> {
    let global = scope.get_current_context().global(scope);
    let function = super::bindings::string(scope, "__zipParserScriptText")
        .and_then(|key| global.get(scope, key.into()))
        .filter(|value| value.is_function());
    let Some(function) = function else {
        return Some(ParserScriptInfo {
            text: fallback.to_owned(),
            is_module: false,
        });
    };
    let wrapper = super::bindings::node_object(scope, node);
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let result = function
        .cast::<v8::Function>()
        .call(&try_catch, global.into(), &[wrapper.into()]);
    if try_catch.has_caught() {
        return None;
    }
    let result = result?;
    if result.is_null() || result.is_undefined() {
        return None;
    }
    // Check if the result is an object with isModule property
    if let Some(obj) = result.to_object(&try_catch) {
        let is_module_key = super::bindings::string(&try_catch, "isModule");
        if let Some(is_module_key) = is_module_key {
            if let Some(is_module_val) = obj.get(&try_catch, is_module_key.into()) {
                let is_module = is_module_val.boolean_value(&try_catch);
                let text_key = super::bindings::string(&try_catch, "text");
                if let Some(text_key) = text_key {
                    if let Some(text_val) = obj.get(&try_catch, text_key.into()) {
                        if text_val.is_null_or_undefined() {
                            return None;
                        }
                        let text = text_val.to_rust_string_lossy(&try_catch);
                        return Some(ParserScriptInfo { text, is_module });
                    }
                }
            }
        }
    }
    // Fallback: classic script returns just the text string
    Some(ParserScriptInfo {
        text: result.to_rust_string_lossy(&try_catch),
        is_module: false,
    })
}

/// Reports a parser script failure through the harness hook when it exists.
fn report_script_error(scope: &mut PinScope<'_, '_>, message: &str) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = super::bindings::string(scope, "__zipHarness") else {
        return;
    };
    let Some(harness) = global.get(scope, key.into()) else {
        return;
    };
    let Some(object) = harness.to_object(scope) else {
        return;
    };
    let Some(key) = super::bindings::string(scope, "scriptError") else {
        return;
    };
    let Some(value) = object.get(scope, key.into()) else {
        return;
    };
    if !value.is_function() {
        return;
    }
    let function = value.cast::<v8::Function>();
    let Some(message) = super::bindings::string(scope, message) else {
        return;
    };
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = function.call(&try_catch, harness, &[message.into()]);
}

/// Queues the parser mutations to the observers of the realm.
///
/// The parser writes reach the queue in document order, both for HTML and XML,
/// and each record keeps the siblings captured when the parser wrote it.
fn flush_pending(scope: &mut PinScope<'_, '_>, pending: &mut Vec<PendingMutation>) {
    if pending.is_empty() {
        return;
    }
    let operations = std::mem::take(pending);
    call_global(scope, "__zipBeginMutationBatch");
    for operation in operations {
        match (operation.added, operation.removed) {
            (Some(added), _) => super::mutation::announce_child_list_exact(
                scope,
                operation.parent,
                &[added],
                &[],
                operation.previous,
                operation.next,
            ),
            (None, Some(removed)) => super::mutation::announce_child_list_exact(
                scope,
                operation.parent,
                &[],
                &[removed],
                operation.previous,
                operation.next,
            ),
            _ => {}
        }
    }
    call_global(scope, "__zipEndMutationBatch");
}

/// Runs the referrer-meta hook of each meta element the parser connected, in
/// document order.
fn flush_metas(scope: &mut PinScope<'_, '_>, metas: &mut Vec<NodeId>) {
    for node in std::mem::take(metas) {
        super::connection::parser_element_connected(scope, node);
    }
}

/// Calls one argument-less global function when it exists.
fn call_global(scope: &mut PinScope<'_, '_>, name: &str) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = super::bindings::string(scope, name) else {
        return;
    };
    let Some(value) = global.get(scope, key.into()) else {
        return;
    };
    if !value.is_function() {
        return;
    }
    let function = value.cast::<v8::Function>();
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = function.call(&try_catch, global.into(), &[]);
}

/// Exchanges the document of a parser with the document of the open session.
///
/// Returns the session document that was there before, to put back after the
/// script. The parser and the page use the same root id, so node wrappers
/// stay valid across the exchange.
fn enter_parser_document(document: &mut Document, fresh: Document) -> Option<Document> {
    let parser_document = std::mem::replace(document, fresh);
    super::with_session_mut(|session| {
        Some(std::mem::replace(&mut session.document, parser_document))
    })
    .flatten()
}

/// Puts back the document that was in the session before a script.
fn leave_parser_document(document: &mut Document, previous: Document) {
    let mutated =
        super::with_session_mut(|session| Some(std::mem::replace(&mut session.document, previous)))
            .flatten();
    if let Some(mutated) = mutated {
        *document = mutated;
    }
}

/// Reports whether a script element started: it has a source or its own text.
fn script_started(node: NodeId) -> bool {
    super::with_session(|session| {
        let Some(element) = session
            .document
            .node(node)
            .and_then(|node| node.data().as_element())
        else {
            return false;
        };
        let has_source = element
            .attributes()
            .iter()
            .any(|attribute| attribute.name() == "src");
        let has_text = !session
            .document
            .text_content(node)
            .unwrap_or_default()
            .is_empty();
        has_source || has_text
    })
    .unwrap_or(false)
}

/// Hides the nonce attributes of the elements the parser created so far.
fn hide_parser_nonces(scope: &mut PinScope<'_, '_>, sink: &mut LiveHtmlSink) {
    let nodes = std::mem::take(&mut sink.pending_nonces);
    for node in nodes {
        call_global_node(scope, "__zipHideNonceElement", node);
    }
}

/// Calls one global function with the wrapper of a node, when it exists.
fn call_global_node(scope: &mut PinScope<'_, '_>, name: &str, node: NodeId) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = super::bindings::string(scope, name) else {
        return;
    };
    let Some(value) = global.get(scope, key.into()) else {
        return;
    };
    if !value.is_function() {
        return;
    }
    let wrapper = super::bindings::node_object(scope, node);
    let function = value.cast::<v8::Function>();
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = function.call(&try_catch, global.into(), &[wrapper.into()]);
}

/// Runs one parser script node in the open realm.
fn run_script_node(scope: &mut PinScope<'_, '_>, node: NodeId, source: &str) {
    let script_info = parser_script_text(scope, node, source);
    if script_info.is_some() && script_started(node) {
        super::connection::mark_script_started(node);
    }
    let Some(info) = script_info else {
        return;
    };
    if info.text.is_empty() {
        return;
    }
    call_global_node(scope, "__zipPushCurrentScript", node);
    let result = if info.is_module {
        // Call __zipEvalModuleScript(node, text, base, page, policy)
        // The JavaScript implementation reads baseURI, URL, and __zipReferrerPolicy from the document
        let node_obj = super::bindings::node_object(scope, node);
        let text_val = super::bindings::string(scope, &info.text);
        let global = scope.get_current_context().global(scope);
        let key = super::bindings::string(scope, "__zipEvalModuleScript");
        let func = key.and_then(|k| global.get(scope, k.into()));
        match (text_val, func) {
            (Some(text_val), Some(func)) => {
                if func.is_function() {
                    let func = func.cast::<v8::Function>();
                    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
                    let try_catch = try_catch.init();
                    let result = func.call(
                        &try_catch,
                        global.into(),
                        &[node_obj.into(), text_val.into()],
                    );
                    if try_catch.has_caught() {
                        Err(ScriptError {
                            name: "Error".to_owned(),
                            message: "module evaluation failed".to_owned(),
                        })
                    } else if let Some(result) = result {
                        if !result.is_null_or_undefined() {
                            Err(ScriptError {
                                name: "Error".to_owned(),
                                message: result.to_rust_string_lossy(&try_catch),
                            })
                        } else {
                            Ok(())
                        }
                    } else {
                        Ok(())
                    }
                } else {
                    Err(ScriptError {
                        name: "Error".to_owned(),
                        message: "module evaluation not supported".to_owned(),
                    })
                }
            }
            _ => Err(ScriptError {
                name: "Error".to_owned(),
                message: "failed to prepare module evaluation arguments".to_owned(),
            }),
        }
    } else {
        super::eval_in_scope(scope, &info.text).map(|_| ())
    };
    call_global(scope, "__zipPopCurrentScript");
    if let Err(error) = result {
        report_script_error(scope, &error.message);
    }
}

/// Removes the nodes that a template patch replaced, after the frames they
/// hold have run their `pagehide` listeners.
fn process_pending_removals(scope: &mut PinScope<'_, '_>, sink: &mut LiveHtmlSink) {
    let removals = std::mem::take(&mut sink.pending_removals);
    if removals.is_empty() {
        return;
    }
    crate::custom_elements::disconnect_before(scope, &removals);
    crate::frame::disconnect_before(scope, &removals);
    let mut events = Vec::new();
    super::with_session_mut(|session| {
        for node in removals {
            let Some(parent) = session.document.node(node).and_then(|node| node.parent()) else {
                continue;
            };
            let children = session
                .document
                .node(parent)
                .map(|node| node.children().to_vec())
                .unwrap_or_default();
            let index = children.iter().position(|item| *item == node);
            let previous = index
                .and_then(|index| index.checked_sub(1))
                .and_then(|index| children.get(index).copied());
            let next = index.and_then(|index| children.get(index + 1).copied());
            if session.document.remove_child(parent, node).is_ok() {
                events.push(PendingMutation {
                    parent,
                    added: None,
                    removed: Some(node),
                    previous,
                    next,
                });
            }
        }
    });
    crate::frame::disconnect_after(scope);
    if sink.record {
        sink.pending.extend(events);
    }
}

/// Runs the parser script of an HTML sink.
///
/// Returns the text the script wrote with `document.write`, which the parser
/// tokenizes at the point where the script ended.
fn run_html_script(
    scope: &mut PinScope<'_, '_>,
    sink: &mut LiveHtmlSink,
    source: &str,
) -> Option<String> {
    let script = sink.last_script.take();
    let previous = enter_parser_document(&mut sink.document, Document::new())?;
    sync_parser_forms(scope, sink);
    begin_parser_writes();
    // A script inside a template is inert until a patch moves it into the
    // document. A patch that already moved a script runs it before the next
    // parser script and in source order.
    loop {
        process_pending_removals(scope, sink);
        flush_pending(scope, &mut sink.pending);
        flush_metas(scope, &mut sink.pending_metas);
        hide_parser_nonces(scope, sink);
        let patched = std::mem::take(&mut sink.patched_elements);
        crate::custom_elements::upgrade_nodes(scope, &patched);
        if sink.has_declarative_shadow {
            let document = super::bindings::document_object(scope);
            super::shadow::attach_initial_roots(scope, document);
            sink.has_declarative_shadow = false;
        }
        scope.perform_microtask_checkpoint();
        if let Some(node) = sink.patched_scripts.pop_front() {
            if in_template_contents(&sink.document, node) {
                continue;
            }
            run_script_node(scope, node, "");
            scope.perform_microtask_checkpoint();
            sink.record = super::mutation::observing(scope);
            continue;
        }
        if let Some(node) = script {
            let connected =
                super::with_session(|session| session.document.document_of(node).is_some())
                    .unwrap_or(true);
            if connected && !in_template_contents(&sink.document, node) {
                run_script_node(scope, node, source);
            }
            scope.perform_microtask_checkpoint();
        }
        sink.record = super::mutation::observing(scope);
        sink.patch_index.clear();
        break;
    }
    let written = take_parser_writes();
    leave_parser_document(&mut sink.document, previous);
    written
}

/// Parses `input` as HTML and runs its scripts in the open realm.
///
/// The final tree replaces the document of the session. A script that throws
/// reports its error through the harness hook and the parse continues.
pub(crate) fn parse_html_live(scope: &mut PinScope<'_, '_>, input: &str) {
    super::realm::reset_document_wrappers(scope);
    let _ = super::eval_in_scope(
        scope,
        "if (globalThis.__zipBeginParse) { globalThis.__zipBeginParse(); }",
    );
    let mut runner = |sink: &mut LiveHtmlSink, source: &str| -> Option<String> {
        run_html_script(scope, sink, source)
    };
    let mut sink = html5lib_parser::parse_into_with_scripts(
        LiveHtmlSink::new(),
        input,
        ParseOptions::default(),
        &mut runner,
    );
    if let Some(previous) = enter_parser_document(&mut sink.document, Document::new()) {
        process_pending_removals(scope, &mut sink);
        leave_parser_document(&mut sink.document, previous);
    }
    let root = sink.document.root();
    super::with_session_mut(|session| {
        session.document = std::mem::replace(&mut sink.document, Document::new());
    });
    sync_parser_forms(scope, &mut sink);
    flush_pending(scope, &mut sink.pending);
    flush_metas(scope, &mut sink.pending_metas);
    hide_parser_nonces(scope, &mut sink);
    let patched = std::mem::take(&mut sink.patched_elements);
    crate::custom_elements::upgrade_nodes(scope, &patched);
    if sink.has_declarative_shadow {
        let document = super::bindings::document_object(scope);
        super::shadow::attach_initial_roots(scope, document);
        sink.has_declarative_shadow = false;
    }
    // The parser creates custom elements without the creator hook. Elements
    // under a select that already have a definition upgrade when the tree is
    // ready, because selectedcontent clones the contents of their options.
    let _ = super::eval_in_scope(
        scope,
        "if (globalThis.__zipCustomElementUpgrade) { var selects = document.querySelectorAll('select'); if (selects.length > 0) globalThis.__zipCustomElementUpgrade(Array.from(selects)); }",
    );
    let _ = super::eval_in_scope(
        scope,
        "if (globalThis.__zipCSPCheckDocumentHandlers) { globalThis.__zipCSPCheckDocumentHandlers(document); }",
    );
    let _ = super::eval_in_scope(
        scope,
        "if (globalThis.__zipDocumentConnected) { globalThis.__zipDocumentConnected(document); }",
    );
    let _ = super::eval_in_scope(
        scope,
        "if (globalThis.__zipEndParse) { globalThis.__zipEndParse(); }",
    );
    scope.perform_microtask_checkpoint();
    super::connection::mark_subtree(root);
}

/// Installs the parser associations created since the last sync into the
/// JavaScript form-owner state.
fn sync_parser_forms(scope: &mut PinScope<'_, '_>, sink: &mut LiveHtmlSink) {
    if sink.synced_forms >= sink.parser_forms.len() {
        return;
    }
    let pending: Vec<(NodeId, NodeId)> = sink.parser_forms[sink.synced_forms..].to_vec();
    sink.synced_forms = sink.parser_forms.len();
    let global = scope.get_current_context().global(scope);
    let Some(key) = v8::String::new(scope, "__zipParserAssociate") else {
        return;
    };
    let Some(value) = global.get(scope, key.into()) else {
        return;
    };
    let Ok(function) = v8::Local::<v8::Function>::try_from(value) else {
        return;
    };
    for (control, form) in pending {
        let control_object = super::bindings::node_object(scope, control);
        let form_object = super::bindings::node_object(scope, form);
        let result = {
            let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
            let try_catch = try_catch.init();
            function.call(
                &try_catch,
                global.into(),
                &[control_object.into(), form_object.into()],
            )
        };
        let _ = result;
    }
}

/// The XML parser hooks of a live parse.
struct LiveXmlHooks<'a, 's, 'i> {
    scope: &'a mut PinScope<'s, 'i>,
    pending: Vec<PendingMutation>,
    record: bool,
}

impl XmlParseHooks for LiveXmlHooks<'_, '_, '_> {
    fn child_inserted(&mut self, parent: NodeId, child: NodeId, previous: Option<NodeId>) {
        if !self.record {
            return;
        }
        self.pending.push(PendingMutation {
            parent,
            added: Some(child),
            removed: None,
            previous,
            next: None,
        });
    }

    fn run_script(&mut self, document: &mut Document, element: NodeId, source: &str) {
        let Some(previous) = enter_parser_document(document, Document::new_xml()) else {
            return;
        };
        flush_pending(self.scope, &mut self.pending);
        self.scope.perform_microtask_checkpoint();
        if script_started(element) {
            super::connection::mark_script_started(element);
        }
        if let Some(info) = parser_script_text(self.scope, element, source)
            && !info.text.is_empty()
        {
            call_global_node(self.scope, "__zipPushCurrentScript", element);
            let result = if info.is_module {
                // For XML parser, evaluate module scripts the same way
                let node_obj = super::bindings::node_object(self.scope, element);
                let text_val = super::bindings::string(self.scope, &info.text);
                let global = self.scope.get_current_context().global(self.scope);
                let key = super::bindings::string(self.scope, "__zipEvalModuleScript");
                let func = key.and_then(|k| global.get(self.scope, k.into()));
                match (text_val, func) {
                    (Some(text_val), Some(func)) => {
                        if func.is_function() {
                            let func = func.cast::<v8::Function>();
                            let try_catch = std::pin::pin!(v8::TryCatch::new(self.scope));
                            let try_catch = try_catch.init();
                            let result = func.call(
                                &try_catch,
                                global.into(),
                                &[node_obj.into(), text_val.into()],
                            );
                            if try_catch.has_caught() {
                                Err(ScriptError {
                                    name: "Error".to_owned(),
                                    message: "module evaluation failed".to_owned(),
                                })
                            } else if let Some(result) = result {
                                if !result.is_null_or_undefined() {
                                    Err(ScriptError {
                                        name: "Error".to_owned(),
                                        message: result.to_rust_string_lossy(&try_catch),
                                    })
                                } else {
                                    Ok(())
                                }
                            } else {
                                Ok(())
                            }
                        } else {
                            Err(ScriptError {
                                name: "Error".to_owned(),
                                message: "module evaluation not supported".to_owned(),
                            })
                        }
                    }
                    _ => Err(ScriptError {
                        name: "Error".to_owned(),
                        message: "failed to prepare module evaluation arguments".to_owned(),
                    }),
                }
            } else {
                super::eval_in_scope(self.scope, &info.text).map(|_| ())
            };
            call_global(self.scope, "__zipPopCurrentScript");
            if let Err(error) = result {
                report_script_error(self.scope, &error.message);
            }
        }
        self.scope.perform_microtask_checkpoint();
        self.record = super::mutation::observing(self.scope);
        leave_parser_document(document, previous);
    }
}

/// Parses `input` as XML and runs its XHTML scripts in the open realm.
///
/// Returns whether the XML was well formed.
pub(crate) fn parse_xml_live(scope: &mut PinScope<'_, '_>, input: &str) -> bool {
    super::realm::reset_document_wrappers(scope);
    let _ = super::eval_in_scope(
        scope,
        "if (globalThis.__zipBeginParse) { globalThis.__zipBeginParse(); }",
    );
    let mut document = Document::new_xml();
    let root = document.root();
    let mut hooks = LiveXmlHooks {
        scope,
        pending: Vec::new(),
        record: false,
    };
    let parsed =
        zip_dom::xml::parse_xml_into_with_hooks(&mut document, root, input, &mut hooks).is_some();
    let final_root = document.root();
    super::with_session_mut(|session| {
        session.document = document;
    });
    let mut pending = std::mem::take(&mut hooks.pending);
    flush_pending(hooks.scope, &mut pending);
    hooks.scope.perform_microtask_checkpoint();
    let _ = super::eval_in_scope(
        scope,
        "if (globalThis.__zipEndParse) { globalThis.__zipEndParse(); }",
    );
    super::connection::mark_subtree(final_root);
    parsed
}
