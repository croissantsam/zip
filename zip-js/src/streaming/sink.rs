use super::*;
use crate::with_session_mut;
use html5lib_parser::{Namespace as ParserNamespace, TreeSink};
use std::collections::{HashMap, HashSet};
use zip_dom::{Document, Namespace, NodeData, NodeId};

// -------------------------------------------------------------------- sink --

#[derive(Default)]
pub(super) struct NodeMeta {
    pub(super) name: String,
    pub(super) namespace: Option<ParserNamespace>,
    pub(super) attrs: Vec<(Option<String>, String, String)>,
    pub(super) text: String,
    pub(super) is_contents: bool,
    pub(super) is_doctype: bool,
}

#[derive(Clone)]
pub(super) enum SinkEvent {
    ChildList {
        parent: NodeId,
        added: Vec<NodeId>,
        removed: Vec<NodeId>,
        previous: Option<NodeId>,
        next: Option<NodeId>,
    },
    CharData {
        node: NodeId,
        old: String,
    },
    Inserted {
        node: NodeId,
        connected: bool,
    },
    Removed {
        node: NodeId,
        was_connected: bool,
    },
}

pub(super) struct TemplatePatch {
    pub(super) target: NodeId,
    pub(super) start: NodeId,
    pub(super) end: Option<NodeId>,
    pub(super) contents: Option<NodeId>,
}

pub(super) struct HtmlStreamSink {
    pub(super) handle: u32,
    pub(super) target: NodeId,
    pub(super) reference: Option<NodeId>,
    pub(super) context_alias: Option<NodeId>,
    pub(super) inert_target: bool,
    pub(super) target_connected: bool,
    pub(super) run_scripts: bool,
    pub(super) sanitizer: Sanitizer,
    pub(super) meta: HashMap<NodeId, NodeMeta>,
    pub(super) scratch: Option<NodeId>,
    pub(super) pending_text: String,
    pub(super) pending_parent: Option<NodeId>,
    pub(super) hoisted: HashMap<NodeId, Option<(NodeId, Option<NodeId>)>>,
    pub(super) blocked: HashSet<NodeId>,
    pub(super) live: HashSet<NodeId>,
    pub(super) ever_live: HashSet<NodeId>,
    pub(super) last_parent: HashMap<NodeId, NodeId>,
    pub(super) styles: Vec<NodeId>,
    pub(super) events: Vec<SinkEvent>,
    pub(super) dsd_templates: Vec<NodeId>,
    pub(super) redirects: HashMap<NodeId, (NodeId, Option<NodeId>)>,
    pub(super) template_patches: HashMap<NodeId, TemplatePatch>,
    pub(super) pending_patches: HashMap<NodeId, TemplatePatch>,
    pub(super) shadow_hosts: HashMap<NodeId, NodeId>,
    pub(super) deferred_upgrades: Vec<NodeId>,
    pub(super) halted: bool,
}

impl HtmlStreamSink {
    pub(super) fn new(
        target: NodeId,
        inert_target: bool,
        target_connected: bool,
        run_scripts: bool,
        sanitizer: Sanitizer,
    ) -> Self {
        Self {
            handle: 0,
            target,
            reference: None,
            context_alias: None,
            inert_target,
            target_connected,
            run_scripts,
            sanitizer,
            meta: HashMap::new(),
            scratch: None,
            pending_text: String::new(),
            pending_parent: None,
            hoisted: HashMap::new(),
            blocked: HashSet::new(),
            live: HashSet::new(),
            ever_live: HashSet::new(),
            last_parent: HashMap::new(),
            styles: Vec::new(),
            events: Vec::new(),
            dsd_templates: Vec::new(),
            redirects: HashMap::new(),
            template_patches: HashMap::new(),
            pending_patches: HashMap::new(),
            shadow_hosts: HashMap::new(),
            deferred_upgrades: Vec::new(),
            halted: false,
        }
    }

    pub(super) fn take_declarative_templates(&mut self) -> Vec<NodeId> {
        std::mem::take(&mut self.dsd_templates)
    }

    pub(super) fn add_declarative_redirects(&mut self, entries: Vec<(NodeId, NodeId, NodeId)>) {
        for (contents, root, host) in entries {
            self.redirects.insert(contents, (root, None));
            self.shadow_hosts.insert(root, host);
        }
    }

    pub(super) fn take_deferred_upgrades(&mut self) -> Vec<NodeId> {
        std::mem::take(&mut self.deferred_upgrades)
    }

    pub(super) fn deferred_upgrades(&self) -> Vec<NodeId> {
        self.deferred_upgrades.clone()
    }

    pub(super) fn meta_namespace(&self, node: NodeId) -> Option<ParserNamespace> {
        if let Some(meta) = self.meta.get(&node) {
            return meta.namespace;
        }
        with_session_mut(|session| {
            session.document.node(node).and_then(|node| {
                node.data()
                    .as_element()
                    .map(|el| parser_namespace(el.namespace()))
            })
        })
        .flatten()
    }

    pub(super) fn meta_name(&self, node: NodeId) -> Option<String> {
        if let Some(meta) = self.meta.get(&node) {
            if !meta.name.is_empty() {
                return Some(meta.name.clone());
            }
        }
        None
    }

    pub(super) fn element_name_for(&self, node: NodeId) -> String {
        if let Some(name) = self.meta_name(node) {
            return name;
        }
        with_session_mut(|session| {
            session
                .document
                .node(node)
                .and_then(|node| node.data().as_element().map(|el| el.name().to_owned()))
        })
        .flatten()
        .unwrap_or_default()
    }

    pub(super) fn reference_valid(&self, document: &Document) -> bool {
        let Some(reference) = self.reference else {
            return true;
        };
        document
            .node(reference)
            .and_then(|node| node.parent())
            .is_some_and(|parent| parent == self.target)
    }

    pub(super) fn location_checks_stream_reference(
        &self,
        parent_hoisted: bool,
        live_parent: NodeId,
        live_ref: Option<NodeId>,
    ) -> bool {
        live_parent == self.target
            && self.reference.is_some()
            && (!parent_hoisted || live_ref == self.reference)
    }

    pub(super) fn insertion_failure_halts(
        &self,
        parent_hoisted: bool,
        live_parent: NodeId,
        live_ref: Option<NodeId>,
    ) -> bool {
        if live_parent != self.target {
            return false;
        }
        !parent_hoisted || (self.reference.is_some() && live_ref == self.reference)
    }

    pub(super) fn ensure_scratch(&mut self) -> NodeId {
        if let Some(scratch) = self.scratch {
            return scratch;
        }
        let scratch =
            with_session_mut(|session| session.document.create_fragment()).unwrap_or(self.target);
        self.scratch = Some(scratch);
        scratch
    }

    pub(super) fn is_inert_parent(&self, parent: NodeId) -> bool {
        if self.inert_target && parent == self.target {
            return true;
        }
        with_session_mut(|session| {
            let mut current = parent;
            loop {
                let Some(node) = session.document.node(current) else {
                    return false;
                };
                if matches!(node.data(), NodeData::TemplateContents) {
                    if let Some(grand) = node.parent()
                        && let Some(grand_node) = session.document.node(grand)
                        && let Some(element) = grand_node.data().as_element()
                        && element.namespace() == Namespace::Html
                        && element.name() == "template"
                    {
                        return true;
                    }
                    return false;
                }
                match node.parent() {
                    Some(next_node) => current = next_node,
                    None => return false,
                }
            }
        })
        .unwrap_or(false)
    }

    /// Resolves where an insertion into `parent` lands in the live tree.
    /// Returns `None` when the parent is dropped or hoisted without children.
    pub(super) fn live_location(
        &self,
        document: &Document,
        parent: NodeId,
        explicit: Option<NodeId>,
    ) -> Option<(NodeId, Option<NodeId>)> {
        let parent = if self.context_alias == Some(parent) {
            self.target
        } else {
            parent
        };
        if let Some(&(target, reference)) = self.redirects.get(&parent) {
            let reference = reference.filter(|reference| {
                document
                    .node(*reference)
                    .and_then(|node| node.parent())
                    .is_some_and(|parent| parent == target)
            });
            return Some((target, reference));
        }
        if self.blocked.contains(&parent) {
            return None;
        }
        if let Some(location) = self.hoisted.get(&parent) {
            return *location;
        }
        if parent == self.target {
            if let Some(reference) = explicit {
                return Some((self.target, Some(reference)));
            }
            return Some((self.target, self.reference));
        }
        if explicit.is_some() {
            Some((parent, explicit))
        } else {
            // A nested parent may itself be detached (a template content), but
            // that is a valid live insertion location.
            let _ = document;
            Some((parent, None))
        }
    }

    pub(super) fn connected_location(&self, parent: NodeId) -> bool {
        if !self.target_connected {
            return false;
        }
        if parent == self.target {
            return true;
        }
        if self.is_inert_parent(parent) {
            return false;
        }
        with_session_mut(|session| {
            let mut current = Some(parent);
            while let Some(node) = current {
                if node == self.target {
                    return true;
                }
                if let Some(&host) = self.shadow_hosts.get(&node) {
                    current = Some(host);
                    continue;
                }
                current = session.document.node(node).and_then(|node| node.parent());
            }
            false
        })
        .unwrap_or(false)
    }

    pub(super) fn insert_live_node(
        &mut self,
        child: NodeId,
        live_parent: NodeId,
        live_ref: Option<NodeId>,
    ) -> bool {
        let mut event_info = None;
        let mut inserted = false;
        with_session_mut(|session| {
            let document = &mut session.document;
            if let Some(reference) = live_ref {
                let valid = document
                    .node(reference)
                    .and_then(|node| node.parent())
                    .is_some_and(|parent| parent == live_parent);
                if !valid {
                    return;
                }
            }
            let children = document
                .node(live_parent)
                .map(|node| node.children().to_vec())
                .unwrap_or_default();
            let previous = match live_ref {
                Some(reference) => children
                    .iter()
                    .position(|&item| item == reference)
                    .and_then(|index| index.checked_sub(1))
                    .and_then(|index| children.get(index).copied()),
                None => children.last().copied(),
            };
            let next = live_ref;
            let parent_is_document = document
                .node(live_parent)
                .is_some_and(|node| matches!(node.data(), NodeData::Document));
            if parent_is_document
                && document
                    .node(child)
                    .is_some_and(|node| node.data().as_element().is_some())
                && document.node(live_parent).is_some_and(|node| {
                    node.children().iter().any(|&item| {
                        document
                            .node(item)
                            .is_some_and(|child| child.data().as_element().is_some())
                    })
                })
            {
                return;
            }
            let result = match live_ref {
                Some(reference) => document.insert_before(live_parent, child, Some(reference)),
                None => document.append_child(live_parent, child),
            };
            if result.is_ok() {
                inserted = true;
                event_info = Some((previous, next));
            }
        });
        if inserted {
            self.live.insert(child);
            self.ever_live.insert(child);
            self.last_parent.remove(&child);
            if let Some((previous, next)) = event_info {
                self.events.push(SinkEvent::ChildList {
                    parent: live_parent,
                    added: vec![child],
                    removed: Vec::new(),
                    previous,
                    next,
                });
                if !self.is_inert_parent(live_parent) {
                    let connected = self.connected_location(live_parent);
                    self.events.push(SinkEvent::Inserted {
                        node: child,
                        connected,
                    });
                }
            }
        }
        inserted
    }

    pub(super) fn handle_element_insert(
        &mut self,
        parent: NodeId,
        child: NodeId,
        explicit: Option<NodeId>,
    ) -> bool {
        if self.halted {
            with_session_mut(|session| {
                let _ = session
                    .document
                    .append_child(self.ensure_scratch_inner(), child);
            });
            return true;
        }
        let (namespace, name) = {
            let ns = self.meta_namespace(child).unwrap_or(ParserNamespace::Html);
            let name = self.element_name_for(child);
            (ns, name)
        };
        let ns_uri = element_ns_uri(namespace).to_owned();
        let parent_hoisted = self.hoisted.contains_key(&parent);
        let parent_live = self.live_location_with_session(parent, explicit);
        let location = match parent_live {
            Some(location) => location,
            None => {
                // Parent is dropped or transparent: attach the node to the
                // dropped subtree or to scratch so the parser keeps its links.
                if self.blocked.contains(&parent) {
                    with_session_mut(|session| {
                        let _ = session.document.append_child(parent, child);
                    });
                } else {
                    let scratch = self.ensure_scratch();
                    with_session_mut(|session| {
                        let _ = session.document.append_child(scratch, child);
                    });
                }
                self.blocked.insert(child);
                return true;
            }
        };
        let action = self.sanitizer.element_action(&ns_uri, &name);
        // Validate the stream insertion point before the sanitizer drops a
        // node: a displaced reference still errors the stream.
        if self.location_checks_stream_reference(parent_hoisted, location.0, location.1) {
            let valid =
                with_session_mut(|session| self.reference_valid(&session.document)).unwrap_or(true);
            if !valid {
                self.halted = true;
                if self.ever_live.contains(&child)
                    && let Some(previous) = self.last_parent.remove(&child)
                {
                    with_session_mut(|session| {
                        let _ = session.document.append_child(previous, child);
                    });
                    // Undo the queued removal of the existing node, because the
                    // failed move leaves it where it was.
                    let mut index = self.events.len();
                    while index > 0 {
                        index -= 1;
                        let keep = match &self.events[index] {
                            SinkEvent::Removed { node, .. } => *node != child,
                            SinkEvent::ChildList {
                                parent,
                                removed,
                                added,
                                ..
                            } => {
                                !(*parent == previous
                                    && removed.contains(&child)
                                    && added.is_empty())
                            }
                            _ => true,
                        };
                        if !keep {
                            self.events.remove(index);
                        }
                    }
                    self.live.insert(child);
                    return false;
                }
                return true;
            }
        }
        match action {
            ElementAction::Remove => {
                // Attach to scratch or to a dropped parent; never to the live
                // tree, so no custom element or resource starts.
                if self.blocked.contains(&parent) {
                    with_session_mut(|session| {
                        let _ = session.document.append_child(parent, child);
                    });
                } else {
                    let scratch = self.ensure_scratch();
                    with_session_mut(|session| {
                        let _ = session.document.append_child(scratch, child);
                    });
                }
                self.blocked.insert(child);
                true
            }
            ElementAction::Replace => {
                let is_template = namespace == ParserNamespace::Html && name == "template";
                let loc = if is_template { None } else { Some(location) };
                self.hoisted.insert(child, loc);
                if loc.is_none() {
                    self.blocked.insert(child);
                }
                let scratch = self.ensure_scratch();
                with_session_mut(|session| {
                    let _ = session.document.append_child(scratch, child);
                });
                // Declarative shadow roots are not attached inside a replaced
                // ancestor; the template stays a plain template.
                true
            }
            ElementAction::Allow => {
                let mut is_dsd_candidate = false;
                let (live_parent, live_ref) = location;
                if namespace == ParserNamespace::Html
                    && name == "template"
                    && !parent_hoisted
                    && self.try_prepare_template_patch(child, live_parent)
                {
                    let scratch = self.ensure_scratch();
                    with_session_mut(|session| {
                        let _ = session.document.append_child(scratch, child);
                    });
                    self.blocked.insert(child);
                    return true;
                }
                // A template element keeps its contents node attached even when
                // the template itself is hoisted or dropped.
                let inserted = self.insert_live_node(child, live_parent, live_ref);
                if !inserted {
                    if self.insertion_failure_halts(parent_hoisted, live_parent, live_ref) {
                        self.halted = true;
                        return true;
                    }
                    let scratch = self.ensure_scratch();
                    with_session_mut(|session| {
                        let _ = session.document.append_child(scratch, child);
                    });
                    self.blocked.insert(child);
                    return true;
                }
                if namespace == ParserNamespace::Html
                    && name == "template"
                    && !parent_hoisted
                    && parent != self.target
                    && !self.inert_target
                {
                    is_dsd_candidate = true;
                }
                if is_dsd_candidate {
                    self.dsd_templates.push(child);
                    self.deferred_upgrades.push(child);
                }
                true
            }
        }
    }

    pub(super) fn live_location_with_session(
        &self,
        parent: NodeId,
        explicit: Option<NodeId>,
    ) -> Option<(NodeId, Option<NodeId>)> {
        with_session_mut(|session| self.live_location(&session.document, parent, explicit))
            .flatten()
    }

    pub(super) fn ensure_scratch_inner(&mut self) -> NodeId {
        self.ensure_scratch()
    }

    pub(super) fn flush_pending_text(&mut self) {
        if self.pending_text.is_empty() {
            self.pending_parent = None;
            return;
        }
        let text = std::mem::take(&mut self.pending_text);
        let Some(parent) = self.pending_parent.take() else {
            return;
        };
        if self.halted {
            return;
        }
        let parent_hoisted = self.hoisted.contains_key(&parent);
        let location = self.live_location_with_session(parent, None);
        let Some((live_parent, live_ref)) = location else {
            if self.blocked.contains(&parent) {
                return;
            }
            return;
        };
        if self.location_checks_stream_reference(parent_hoisted, live_parent, live_ref) {
            let valid =
                with_session_mut(|session| self.reference_valid(&session.document)).unwrap_or(true);
            if !valid {
                self.halted = true;
                return;
            }
        }
        if self.blocked.contains(&live_parent) {
            return;
        }
        let mut merged = None;
        let mut inserted = None;
        let mut failed = false;
        with_session_mut(|session| {
            let document = &mut session.document;
            if let Some(reference) = live_ref {
                let valid = document
                    .node(reference)
                    .and_then(|node| node.parent())
                    .is_some_and(|value| value == live_parent);
                if !valid {
                    failed = true;
                    return;
                }
            }
            if self.blocked.contains(&live_parent) {
                return;
            }
            let children = document
                .node(live_parent)
                .map(|node| node.children().to_vec())
                .unwrap_or_default();
            let previous = match live_ref {
                Some(reference) => {
                    let Some(index) = children.iter().position(|&item| item == reference) else {
                        failed = true;
                        return;
                    };
                    index
                        .checked_sub(1)
                        .and_then(|index| children.get(index).copied())
                }
                None => children.last().copied(),
            };
            let previous_text = previous.and_then(|id| {
                document
                    .node(id)
                    .and_then(|node| node.data().as_text().map(|old| (id, old.to_owned())))
            });
            if let Some((node, old)) = previous_text {
                let combined = format!("{old}{text}");
                if document.set_character_data(node, &combined).is_ok() {
                    merged = Some((node, old));
                    return;
                }
            }
            let node = document.create_text(&text);
            let result = match live_ref {
                Some(reference) => document.insert_before(live_parent, node, Some(reference)),
                None => document.append_child(live_parent, node),
            };
            if result.is_ok() {
                inserted = Some((node, previous, live_ref));
            } else {
                failed = true;
            }
        });
        if failed {
            if self.insertion_failure_halts(parent_hoisted, live_parent, live_ref) {
                self.halted = true;
            }
            return;
        }
        if let Some((node, old)) = merged {
            self.events.push(SinkEvent::CharData { node, old });
            return;
        }
        if let Some((node, previous, next)) = inserted {
            self.live.insert(node);
            self.ever_live.insert(node);
            self.events.push(SinkEvent::ChildList {
                parent: live_parent,
                added: vec![node],
                removed: Vec::new(),
                previous,
                next,
            });
        }
    }

    pub(super) fn take_events(&mut self) -> Vec<SinkEvent> {
        std::mem::take(&mut self.events)
    }

    pub(super) fn abort_requested(&self) -> bool {
        self.stream_halted() || ABORT_FLAGS.with(|cell| cell.borrow().contains(&self.handle))
    }

    pub(super) fn try_prepare_template_patch(
        &mut self,
        template: NodeId,
        live_parent: NodeId,
    ) -> bool {
        if !self.sanitizer.attribute_allowed(HTML_NS, "template", "for") {
            return false;
        }
        let marker_name = self.meta.get(&template).and_then(|meta| {
            meta.attrs
                .iter()
                .find(|(_, name, _)| name.eq_ignore_ascii_case("for"))
                .map(|(_, _, value)| value.clone())
        });
        let Some(marker_name) = marker_name.filter(|name| !name.is_empty()) else {
            return false;
        };
        let scope = live_parent;
        let Some((start, target, end)) = with_session_mut(|session| {
            find_template_markers(&session.document, scope, &marker_name)
        })
        .flatten() else {
            return false;
        };
        if end != Some(start) {
            let children = self.children(target);
            let mut after_start = false;
            for child in children {
                if child == start {
                    after_start = true;
                    continue;
                }
                if !after_start {
                    continue;
                }
                if Some(child) == end {
                    break;
                }
                self.remove_live_node(target, child);
            }
        }
        self.pending_patches.insert(
            template,
            TemplatePatch {
                target,
                start,
                end,
                contents: None,
            },
        );
        self.deferred_upgrades.push(template);
        true
    }

    pub(super) fn finish_open_templates(&mut self) {
        let mut templates: Vec<NodeId> = self.template_patches.keys().copied().collect();
        templates.extend(self.pending_patches.keys().copied());
        for template in templates {
            self.finish_template(template);
        }
    }

    pub(super) fn finish_template(&mut self, template: NodeId) {
        self.flush_pending_text();
        let patch = self
            .template_patches
            .remove(&template)
            .or_else(|| self.pending_patches.remove(&template));
        let Some(patch) = patch else {
            return;
        };
        if let Some(contents) = patch.contents {
            self.redirects.remove(&contents);
        }
        if self.abort_requested() {
            return;
        }
        let parent_of = |node: NodeId| -> Option<NodeId> {
            with_session_mut(|session| session.document.node(node).and_then(|node| node.parent()))
                .flatten()
        };
        if let Some(parent) = parent_of(patch.start) {
            self.remove_live_node(parent, patch.start);
        }
        if let Some(end) = patch.end
            && end != patch.start
            && let Some(parent) = parent_of(end)
        {
            self.remove_live_node(parent, end);
        }
    }

    pub(super) fn remove_live_node(&mut self, parent: NodeId, child: NodeId) -> bool {
        let was_live = self.live.contains(&child);
        let was_connected = was_live && self.connected_location(parent);
        let mut removed = false;
        let mut previous = None;
        let mut next = None;
        with_session_mut(|session| {
            let document = &mut session.document;
            if document.node(child).and_then(|node| node.parent()) != Some(parent) {
                return;
            }
            let children = document
                .node(parent)
                .map(|node| node.children().to_vec())
                .unwrap_or_default();
            if let Some(index) = children.iter().position(|&item| item == child) {
                previous = index
                    .checked_sub(1)
                    .and_then(|value| children.get(value).copied());
                next = children.get(index + 1).copied();
            }
            if document.remove_child(parent, child).is_ok() {
                removed = true;
            }
        });
        if !removed {
            return false;
        }
        if was_live {
            self.last_parent.insert(child, parent);
        }
        self.live.remove(&child);
        self.events.push(SinkEvent::ChildList {
            parent,
            added: Vec::new(),
            removed: vec![child],
            previous,
            next,
        });
        if was_live && !self.is_inert_parent(parent) {
            self.events.push(SinkEvent::Removed {
                node: child,
                was_connected,
            });
        }
        true
    }

    pub(super) fn append_live_text(&mut self, parent: NodeId, text: &str) {
        if text.is_empty() {
            return;
        }
        if self.pending_parent != Some(parent) {
            self.flush_pending_text();
        }
        if self.pending_parent.is_none() {
            self.pending_parent = Some(parent);
        }
        self.pending_text.push_str(text);
    }

    pub(super) fn append_physically(&mut self, parent: NodeId, child: NodeId) -> bool {
        with_session_mut(|session| session.document.append_child(parent, child).is_ok())
            .unwrap_or(false)
    }
}

impl TreeSink for HtmlStreamSink {
    type Node = NodeId;

    fn root(&self) -> Self::Node {
        with_session_mut(|session| session.document.root()).unwrap_or(self.target)
    }

    fn create_element(&mut self, namespace: ParserNamespace, name: &str) -> Self::Node {
        let node = with_session_mut(|session| {
            session
                .document
                .create_element_in(dom_namespace(namespace), name)
        })
        .unwrap_or(self.target);
        let stored_name = if namespace == ParserNamespace::Html {
            name.to_ascii_lowercase()
        } else {
            name.to_owned()
        };
        if namespace == ParserNamespace::Html && stored_name == "style" {
            self.styles.push(node);
        }
        self.meta.insert(
            node,
            NodeMeta {
                name: stored_name,
                namespace: Some(namespace),
                ..Default::default()
            },
        );
        node
    }

    fn create_text(&mut self, text: &str) -> Self::Node {
        let node =
            with_session_mut(|session| session.document.create_text(text)).unwrap_or(self.target);
        self.meta.insert(
            node,
            NodeMeta {
                text: text.to_owned(),
                ..Default::default()
            },
        );
        node
    }

    fn create_comment(&mut self, text: &str) -> Self::Node {
        with_session_mut(|session| session.document.create_comment(text)).unwrap_or(self.target)
    }

    fn create_doctype(
        &mut self,
        name: &str,
        public_id: Option<&str>,
        system_id: Option<&str>,
    ) -> Self::Node {
        let doctype =
            zip_dom::Doctype::with_ids(name, public_id.map(Into::into), system_id.map(Into::into));
        let node = with_session_mut(|session| session.document.create_doctype(doctype))
            .unwrap_or(self.target);
        self.meta.insert(
            node,
            NodeMeta {
                is_doctype: true,
                ..Default::default()
            },
        );
        node
    }

    fn create_processing_instruction(&mut self, target: &str, data: &str) -> Self::Node {
        with_session_mut(|session| session.document.create_processing_instruction(target, data))
            .unwrap_or(self.target)
    }

    fn create_contents(&mut self) -> Self::Node {
        let node = with_session_mut(|session| session.document.create_template_contents())
            .unwrap_or(self.target);
        self.meta.insert(
            node,
            NodeMeta {
                is_contents: true,
                ..Default::default()
            },
        );
        node
    }

    fn append_child(&mut self, parent: Self::Node, child: Self::Node) -> bool {
        // Template contents belong to their template element in the store,
        // whatever happens to the element.
        if self.meta.get(&child).is_some_and(|meta| meta.is_contents) {
            if let Some(patch) = self.pending_patches.remove(&parent) {
                self.redirects.insert(child, (patch.target, patch.end));
                self.template_patches.insert(
                    parent,
                    TemplatePatch {
                        contents: Some(child),
                        ..patch
                    },
                );
            }
            return self.append_physically(parent, child);
        }
        self.flush_pending_text();
        let is_text = self
            .meta
            .get(&child)
            .is_some_and(|meta| meta.namespace.is_none() && meta.text != String::new())
            || with_session_mut(|session| {
                session
                    .document
                    .node(child)
                    .is_some_and(|node| matches!(node.data(), NodeData::Text(_)))
            })
            .unwrap_or(false);
        if is_text {
            self.flush_pending_text();
            if self.halted {
                return true;
            }
            let parent_hoisted = self.hoisted.contains_key(&parent);
            let Some((live_parent, live_ref)) = self.live_location_with_session(parent, None)
            else {
                return true;
            };
            if self.location_checks_stream_reference(parent_hoisted, live_parent, live_ref) {
                let valid = with_session_mut(|session| self.reference_valid(&session.document))
                    .unwrap_or(true);
                if !valid {
                    self.halted = true;
                    return true;
                }
            }
            if self.insert_live_node(child, live_parent, live_ref) {
                return true;
            }
            if self.insertion_failure_halts(parent_hoisted, live_parent, live_ref) {
                self.halted = true;
            }
            return true;
        }
        if self.halted {
            if self.blocked.contains(&parent) {
                return self.append_physically(parent, child);
            }
            let scratch = self.ensure_scratch();
            let _ = self.append_physically(scratch, child);
            return true;
        }
        // Comments and doctypes have their own rules.
        let is_comment = with_session_mut(|session| {
            session
                .document
                .node(child)
                .is_some_and(|node| matches!(node.data(), NodeData::Comment(_)))
        })
        .unwrap_or(false);
        if is_comment {
            let allow = !self.sanitizer.enabled || self.sanitizer.allow_comments;
            if !allow {
                return true;
            }
            let parent_hoisted = self.hoisted.contains_key(&parent);
            if let Some((live_parent, live_ref)) = self.live_location_with_session(parent, None) {
                if self.location_checks_stream_reference(parent_hoisted, live_parent, live_ref) {
                    let valid = with_session_mut(|session| self.reference_valid(&session.document))
                        .unwrap_or(true);
                    if !valid {
                        self.halted = true;
                        return true;
                    }
                }
                if self.insert_live_node(child, live_parent, live_ref) {
                    return true;
                }
                if self.insertion_failure_halts(parent_hoisted, live_parent, live_ref) {
                    self.halted = true;
                }
                return true;
            }
            return true;
        }
        self.handle_element_insert(parent, child, None)
    }

    fn append_text(&mut self, parent: Self::Node, text: &str) -> Option<Self::Node> {
        if self.halted {
            return Some(parent);
        }
        // Text of a blocked/dropped subtree is dropped, but the parser gets a
        // valid handle. Text of a hoisted element goes to its hoisted location.
        self.append_live_text(parent, text);
        Some(parent)
    }

    fn insert_before(
        &mut self,
        parent: Self::Node,
        child: Self::Node,
        reference: Option<Self::Node>,
    ) -> bool {
        if self.meta.get(&child).is_some_and(|meta| meta.is_contents) {
            return self.append_physically(parent, child);
        }
        self.flush_pending_text();
        if self.halted {
            return true;
        }
        let is_text = with_session_mut(|session| {
            session
                .document
                .node(child)
                .is_some_and(|node| matches!(node.data(), NodeData::Text(_)))
        })
        .unwrap_or(false);
        if is_text {
            // A text node created by `create_text` for a fostered run.
            let parent_hoisted = self.hoisted.contains_key(&parent);
            if let Some((live_parent, live_ref)) =
                self.live_location_with_session(parent, reference)
            {
                if self.location_checks_stream_reference(parent_hoisted, live_parent, live_ref) {
                    let valid = with_session_mut(|session| self.reference_valid(&session.document))
                        .unwrap_or(true);
                    if !valid {
                        self.halted = true;
                        return true;
                    }
                }
                // Foster text: remove any existing text at that spot merged by
                // the parser's own rules; insert the node as-is.
                let inserted = self.insert_live_node(child, live_parent, live_ref);
                if inserted {
                    return true;
                }
                if self.insertion_failure_halts(parent_hoisted, live_parent, live_ref) {
                    self.halted = true;
                }
                return true;
            }
            return true;
        }
        self.handle_element_insert(parent, child, reference)
    }

    fn remove_child(&mut self, parent: Self::Node, child: Self::Node) -> bool {
        self.flush_pending_text();
        let was_live = self.live.contains(&child);
        let was_connected = was_live && self.connected_location(parent);
        let mut removed = false;
        let mut previous = None;
        let mut next = None;
        with_session_mut(|session| {
            let document = &mut session.document;
            let current_parent = document.node(child).and_then(|node| node.parent());
            if current_parent != Some(parent) {
                return;
            }
            let children = document
                .node(parent)
                .map(|node| node.children().to_vec())
                .unwrap_or_default();
            if let Some(index) = children.iter().position(|&item| item == child) {
                previous = index
                    .checked_sub(1)
                    .and_then(|value| children.get(value).copied());
                next = children.get(index + 1).copied();
            }
            if document.remove_child(parent, child).is_ok() {
                removed = true;
            }
        });
        if removed {
            if was_live {
                self.last_parent.insert(child, parent);
            }
            self.live.remove(&child);
            self.events.push(SinkEvent::ChildList {
                parent,
                added: Vec::new(),
                removed: vec![child],
                previous,
                next,
            });
            if was_live && !self.is_inert_parent(parent) {
                self.events.push(SinkEvent::Removed {
                    node: child,
                    was_connected,
                });
            }
            true
        } else {
            // A node that was never attached to its parser parent (dropped or
            // hoisted) is unlinked from scratch instead.
            with_session_mut(|session| {
                if session.document.remove_child(parent, child).is_ok() {
                    return true;
                }
                if let Some(scratch) = self.scratch
                    && session.document.remove_child(scratch, child).is_ok()
                {
                    return true;
                }
                false
            })
            .unwrap_or(false)
        }
    }

    fn set_attribute(
        &mut self,
        node: Self::Node,
        prefix: Option<&str>,
        name: &str,
        value: &str,
    ) -> bool {
        let meta = self.meta.entry(node).or_default();
        let mut replaced = false;
        for (existing_prefix, existing_name, existing_value) in &mut meta.attrs {
            if existing_name.eq_ignore_ascii_case(name) && existing_prefix.as_deref() == prefix {
                *existing_value = value.to_owned();
                replaced = true;
                break;
            }
        }
        if !replaced {
            meta.attrs
                .push((prefix.map(str::to_owned), name.to_owned(), value.to_owned()));
        }
        let namespace = self.meta_namespace(node).unwrap_or(ParserNamespace::Html);
        let element_name = self.element_name_for(node);
        let ns_uri = element_ns_uri(namespace);
        if !self
            .sanitizer
            .attribute_allowed(ns_uri, &element_name, name)
        {
            return true;
        }
        with_session_mut(|session| match prefix {
            Some(prefix) => session
                .document
                .set_attribute_with_prefix(node, prefix, name, value)
                .is_ok(),
            None => session
                .document
                .set_attribute_preserving_case(node, name, value)
                .is_ok(),
        })
        .unwrap_or(false)
    }

    fn parent(&self, node: Self::Node) -> Option<Self::Node> {
        with_session_mut(|session| session.document.node(node).and_then(|node| node.parent()))
            .flatten()
    }

    fn children(&self, node: Self::Node) -> Vec<Self::Node> {
        with_session_mut(|session| {
            session
                .document
                .node(node)
                .map(|node| node.children().to_vec())
                .unwrap_or_default()
        })
        .unwrap_or_default()
    }

    fn element_name(&self, node: Self::Node) -> Option<&str> {
        if let Some(meta) = self.meta.get(&node)
            && !meta.name.is_empty()
        {
            return Some(meta.name.as_str());
        }
        None
    }

    fn element_namespace(&self, node: Self::Node) -> Option<ParserNamespace> {
        self.meta_namespace(node)
    }

    fn attribute(&self, node: Self::Node, name: &str) -> Option<&str> {
        let meta = self.meta.get(&node)?;
        meta.attrs
            .iter()
            .find(|(_, attr_name, _)| attr_name.eq_ignore_ascii_case(name))
            .map(|(_, _, value)| value.as_str())
    }

    fn attributes(&self, node: Self::Node) -> Vec<(Option<&str>, &str, &str)> {
        let Some(meta) = self.meta.get(&node) else {
            return Vec::new();
        };
        meta.attrs
            .iter()
            .map(|(prefix, name, value)| (prefix.as_deref(), name.as_str(), value.as_str()))
            .collect()
    }

    fn text(&self, node: Self::Node) -> Option<&str> {
        self.meta.get(&node).map(|meta| meta.text.as_str())
    }

    fn is_doctype(&self, node: Self::Node) -> bool {
        self.meta.get(&node).is_some_and(|meta| meta.is_doctype)
            || with_session_mut(|session| {
                session
                    .document
                    .node(node)
                    .is_some_and(|node| node.data().as_doctype().is_some())
            })
            .unwrap_or(false)
    }

    fn is_contents(&self, node: Self::Node) -> bool {
        self.meta.get(&node).is_some_and(|meta| meta.is_contents)
            || with_session_mut(|session| {
                session
                    .document
                    .node(node)
                    .is_some_and(|node| node.data().is_template_contents())
            })
            .unwrap_or(false)
    }

    fn stream_halted(&self) -> bool {
        if self.halted {
            return true;
        }
        ASYNC_RUN_HANDLE.with(|cell| {
            cell.borrow().is_some_and(|handle| {
                handle == self.handle && ABORT_FLAGS.with(|flags| flags.borrow().contains(&handle))
            })
        })
    }

    fn stream_checkpoint(&self) -> bool {
        ASYNC_RUN_HANDLE.with(|cell| *cell.borrow() == Some(self.handle))
    }

    fn stream_finish_template(&mut self, template: Self::Node) {
        self.finish_template(template);
    }
}
