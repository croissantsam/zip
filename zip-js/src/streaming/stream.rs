use super::*;
use crate::bindings::{node_from_object, node_object, string, throw_type_error};
use crate::dom;
use crate::with_session_mut;
use html5lib_parser::{
    FragmentContext, FragmentStream, Namespace as ParserNamespace, ParseOptions, StreamEvent,
    TreeSink,
};
use v8::{Array, FunctionCallbackArguments, Local, Object, PinScope, ReturnValue, Value};
use zip_dom::{Document, Namespace, NodeData, NodeId};

// ------------------------------------------------------------------- state --

#[derive(Clone, Copy)]
pub(super) struct ScriptTask {
    pub(super) node: NodeId,
    pub(super) blocking: bool,
}

pub(super) struct StreamState {
    pub(super) parser: FragmentStream<HtmlStreamSink>,
    pub(super) handle: u32,
    pub(super) safe: bool,
    pub(super) run_scripts: bool,
    pub(super) finished: bool,
    pub(super) template_target: bool,
    pub(super) intended_document: Option<NodeId>,
    pub(super) queued_input: std::collections::VecDeque<String>,
    pub(super) blocked: Option<u32>,
    pub(super) tasks: HashMap<u32, ScriptTask>,
    pub(super) next_task: u32,
    pub(super) deferred: Vec<(NodeId, String)>,
    pub(super) close_requested: bool,
    pub(super) abort_requested: bool,
}

pub(super) fn stream_state_take(handle: u32) -> Option<StreamState> {
    STREAMS.with(|cell| cell.borrow_mut().remove(&handle))
}

pub(super) fn stream_state_put(state: StreamState) {
    STREAMS.with(|cell| {
        cell.borrow_mut().insert(state.handle, state);
    });
}

pub(super) fn node_is_connected(scope: &mut PinScope<'_, '_>, node: NodeId) -> bool {
    if with_session_mut(|session| dom::is_connected(&session.document, node)).unwrap_or(false) {
        return true;
    }
    let object = node_object(scope, node);
    if let Some(key) = string(scope, "isConnected")
        && let Some(value) = object.get(scope, key.into())
        && value.boolean_value(scope)
    {
        return true;
    }
    // A shadow root is detached in the DOM arena; its host gives connection.
    let global = scope.get_current_context().global(scope);
    if let Some(key) = string(scope, "__zipShadowHost")
        && let Some(hook) = global.get(scope, key.into())
        && hook.is_function()
    {
        let hook = hook.cast::<v8::Function>();
        let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
        let try_catch = try_catch.init();
        if let Some(host) = hook.call(&try_catch, global.into(), &[object.into()])
            && !host.is_null_or_undefined()
            && let Some(host_object) = host.to_object(&try_catch)
            && let Some(host_node) = node_from_object(&try_catch, host_object)
        {
            return with_session_mut(|session| dom::is_connected(&session.document, host_node))
                .unwrap_or(false);
        }
    }
    false
}

pub(super) fn target_is_connected(scope: &mut PinScope<'_, '_>, target: NodeId) -> bool {
    node_is_connected(scope, target)
}

pub(super) fn option_flag(
    scope: &mut PinScope<'_, '_>,
    options: Local<'_, Value>,
    name: &str,
) -> bool {
    let Ok(object) = Local::<Object>::try_from(options) else {
        return false;
    };
    let Some(key) = string(scope, name) else {
        return false;
    };
    let Some(value) = object.get(scope, key.into()) else {
        return false;
    };
    value.boolean_value(scope)
}

pub(super) fn is_script_element(document: &Document, node: NodeId) -> bool {
    document
        .node(node)
        .and_then(|node| node.data().as_element())
        .is_some_and(|element| {
            element.name().eq_ignore_ascii_case("script")
                && matches!(element.namespace(), Namespace::Html | Namespace::Svg)
        })
}

pub(super) fn is_html_element(document: &Document, node: NodeId) -> bool {
    document
        .node(node)
        .and_then(|node| node.data().as_element())
        .is_some_and(|element| element.namespace() == Namespace::Html && element.name() == "html")
}

pub(super) fn is_plain_document_fragment(
    scope: &mut PinScope<'_, '_>,
    document: &Document,
    node: NodeId,
) -> bool {
    let is_fragment = document
        .node(node)
        .is_some_and(|node| matches!(node.data(), NodeData::TemplateContents));
    if !is_fragment {
        return false;
    }
    // Template contents have a template parent in the store; a shadow root
    // has the hidden flag on its wrapper.
    if document
        .node(node)
        .and_then(|node| node.parent())
        .is_some_and(|parent| {
            document
                .node(parent)
                .and_then(|node| node.data().as_element())
                .is_some_and(|element| {
                    element.namespace() == Namespace::Html && element.name() == "template"
                })
        })
    {
        return false;
    }
    let object = node_object(scope, node);
    if let Some(key) = string(scope, "__zipShadowRoot")
        && let Some(value) = object.get(scope, key.into())
        && value.boolean_value(scope)
    {
        return false;
    }
    true
}

pub(super) fn template_content(document: &Document, node: NodeId) -> Option<NodeId> {
    let element = document.node(node)?.data().as_element()?;
    if element.namespace() != Namespace::Html || element.name() != "template" {
        return None;
    }
    document
        .node(node)?
        .children()
        .iter()
        .copied()
        .find(|child| {
            document
                .node(*child)
                .is_some_and(|node| matches!(node.data(), NodeData::TemplateContents))
        })
}

/// Reads one pseudo-attribute from the data of a processing instruction.
pub(super) fn processing_instruction_attribute(data: &str, wanted: &str) -> Option<String> {
    let mut rest = data.trim_start();
    while !rest.is_empty() {
        let name_end = rest
            .find(|character: char| character.is_whitespace() || character == '=')
            .unwrap_or(rest.len());
        if name_end == 0 {
            rest = rest[1..].trim_start();
            continue;
        }
        let name = &rest[..name_end];
        rest = rest[name_end..].trim_start();
        let Some(after_equals) = rest.strip_prefix('=') else {
            continue;
        };
        rest = after_equals.trim_start();
        let (value, remainder) = match rest.chars().next() {
            Some(quote @ ('"' | '\'')) => {
                let after_quote = &rest[quote.len_utf8()..];
                match after_quote.find(quote) {
                    Some(end) => (
                        after_quote[..end].to_string(),
                        &after_quote[end + quote.len_utf8()..],
                    ),
                    None => (after_quote.to_string(), ""),
                }
            }
            Some(_) => {
                let end = rest
                    .find(|character: char| character.is_whitespace())
                    .unwrap_or(rest.len());
                (rest[..end].to_string(), &rest[end..])
            }
            None => {
                if name.eq_ignore_ascii_case(wanted) {
                    return Some(String::new());
                }
                break;
            }
        };
        if name.eq_ignore_ascii_case(wanted) {
            return Some(value);
        }
        rest = remainder.trim_start();
    }
    None
}

/// Finds the first content patching markers below `scope` for `marker_name`.
///
/// Returns the start marker, its parent, and the matching end marker.
pub(super) fn find_template_markers(
    document: &Document,
    scope: NodeId,
    marker_name: &str,
) -> Option<(NodeId, NodeId, Option<NodeId>)> {
    let mut stack = document
        .node(scope)
        .map(|node| node.children().to_vec())
        .unwrap_or_default();
    stack.reverse();
    while let Some(node) = stack.pop() {
        let Some(data) = document.node(node).map(|current| current.data()) else {
            continue;
        };
        if let NodeData::ProcessingInstruction(instruction) = data {
            let name = processing_instruction_attribute(instruction.data(), "name");
            if instruction.target() == "marker" && name.as_deref() == Some(marker_name) {
                let target = document.node(node).and_then(|current| current.parent())?;
                return Some((node, target, Some(node)));
            }
            if instruction.target() == "start" && name.as_deref() == Some(marker_name) {
                let target = document.node(node).and_then(|current| current.parent())?;
                let siblings = document
                    .node(target)
                    .map(|current| current.children().to_vec())
                    .unwrap_or_default();
                let mut level = 0usize;
                let mut after = false;
                let mut end = None;
                for sibling in siblings {
                    if sibling == node {
                        after = true;
                        continue;
                    }
                    if !after {
                        continue;
                    }
                    let Some(NodeData::ProcessingInstruction(instruction)) =
                        document.node(sibling).map(|current| current.data())
                    else {
                        continue;
                    };
                    if instruction.target() == "start" {
                        level += 1;
                    } else if instruction.target() == "end" {
                        if level == 0 {
                            end = Some(sibling);
                            break;
                        }
                        level -= 1;
                    }
                }
                return Some((node, target, end));
            }
        }
        if let Some(children) = document
            .node(node)
            .map(|current| current.children().to_vec())
        {
            for child in children.into_iter().rev() {
                stack.push(child);
            }
        }
    }
    None
}

pub(super) fn scripting_enabled_for_context(scope: &mut PinScope<'_, '_>, node: NodeId) -> bool {
    let Some(document) = crate::realm::node_document_of(node) else {
        return true;
    };
    let document_object = node_object(scope, document);
    let Some(view_key) = string(scope, "defaultView") else {
        return true;
    };
    let Some(view_value) = document_object.get(scope, view_key.into()) else {
        return false;
    };
    if view_value.is_null_or_undefined() {
        return false;
    }
    let Some(view) = view_value.to_object(scope) else {
        return true;
    };
    let Some(frame_key) = string(scope, "frameElement") else {
        return true;
    };
    let Some(frame_value) = view.get(scope, frame_key.into()) else {
        return true;
    };
    if frame_value.is_null_or_undefined() {
        return true;
    }
    let Some(frame) = frame_value.to_object(scope) else {
        return true;
    };
    let Some(attribute_key) = string(scope, "getAttribute") else {
        return true;
    };
    let Some(attribute_fn) = frame
        .get(scope, attribute_key.into())
        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
    else {
        return true;
    };
    let Some(sandbox_key) = string(scope, "sandbox") else {
        return true;
    };
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let Some(value) = attribute_fn.call(&try_catch, frame.into(), &[sandbox_key.into()]) else {
        return true;
    };
    if value.is_null_or_undefined() {
        return true;
    }
    let sandbox = value.to_rust_string_lossy(&try_catch);
    sandbox
        .split('\t')
        .flat_map(str::split_whitespace)
        .any(|token| token.eq_ignore_ascii_case("allow-scripts"))
}

pub(super) fn quirks_mode_for_context(scope: &mut PinScope<'_, '_>, node: NodeId) -> bool {
    let Some(document) = crate::realm::node_document_of(node) else {
        return false;
    };
    let document_object = node_object(scope, document);
    let Some(key) = string(scope, "compatMode") else {
        return false;
    };
    document_object.get(scope, key.into()).is_some_and(|value| {
        !value.is_null_or_undefined() && value.to_rust_string_lossy(scope) == "BackCompat"
    })
}

pub(super) fn element_name_and_ns(
    document: &Document,
    node: NodeId,
) -> Option<(String, ParserNamespace)> {
    let element = document.node(node)?.data().as_element()?;
    Some((
        element.name().to_owned(),
        parser_namespace(element.namespace()),
    ))
}

pub(super) fn stream_create<'s>(
    scope: &mut PinScope<'s, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'s, Value>,
) {
    let value = arguments.get(0);
    let Some(object) = value.to_object(scope) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let Some(receiver) = node_from_object(scope, object) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let name = arguments.get(1).to_rust_string_lossy(scope);
    let options = arguments.get(2);
    let safe = !name.ends_with("Unsafe");
    let run_scripts = !safe && option_flag(scope, options, "runScripts");

    let is_shadow = object
        .get(
            scope,
            match string(scope, "__zipShadowRoot") {
                Some(key) => key.into(),
                None => {
                    return_undefined(scope, return_value);
                    return;
                }
            },
        )
        .is_some_and(|value| value.boolean_value(scope));

    let inside = matches!(
        name.as_str(),
        "streamHTML"
            | "streamHTMLUnsafe"
            | "streamAppendHTML"
            | "streamAppendHTMLUnsafe"
            | "streamPrependHTML"
            | "streamPrependHTMLUnsafe"
    );
    let replace_method = name.starts_with("streamReplaceWithHTML");
    let clear = name == "streamHTML" || name == "streamHTMLUnsafe";

    // Work out the structural parent and context. Hierarchy errors come before
    // script-context errors and sanitizer validation.
    let mut error: Option<StreamError> = None;
    let mut target = receiver;
    let mut context = receiver;
    let mut insertion_parent: Option<NodeId> = None;
    let mut reference: Option<NodeId> = None;
    let mut remove_receiver = false;
    let mut inert_target = false;
    let mut clear_target = None;

    let setup = with_session_mut(|session| {
        let document = &mut session.document;
        let receiver_kind_element = document
            .node(receiver)
            .and_then(|node| node.data().as_element())
            .is_some();
        if inside {
            if is_shadow {
                let host = {
                    let object = node_object(scope, receiver);
                    let Some(key) = string(scope, "host") else {
                        return Err(StreamError::dom(
                            "NotSupportedError",
                            "the shadow root has no host",
                        ));
                    };
                    let Some(host_value) = object.get(scope, key.into()) else {
                        return Err(StreamError::dom(
                            "NotSupportedError",
                            "the shadow root has no host",
                        ));
                    };
                    let Some(host_object) = host_value.to_object(scope) else {
                        return Err(StreamError::dom(
                            "NotSupportedError",
                            "the shadow root has no host",
                        ));
                    };
                    node_from_object(scope, host_object)
                };
                let Some(host) = host else {
                    return Err(StreamError::dom(
                        "NotSupportedError",
                        "the shadow root has no host",
                    ));
                };
                target = receiver;
                context = host;
                if (name.starts_with("streamAppendHTML") || name.starts_with("streamPrependHTML"))
                    && is_html_element(document, host)
                {
                    return Err(StreamError::dom(
                        "HierarchyRequestError",
                        "cannot insert into the html element",
                    ));
                }
            } else {
                if !receiver_kind_element {
                    return Err(StreamError::type_error("target is not an element"));
                }
                let is_template = document
                    .node(receiver)
                    .and_then(|node| node.data().as_element())
                    .is_some_and(|element| {
                        element.namespace() == Namespace::Html && element.name() == "template"
                    });
                let contents = if is_template {
                    template_content(document, receiver).or_else(|| {
                        let fragment = document.create_template_contents();
                        document.append_child(receiver, fragment).ok()?;
                        Some(fragment)
                    })
                } else {
                    None
                };
                if let Some(contents) = contents {
                    target = contents;
                    context = receiver;
                    inert_target = true;
                } else {
                    target = receiver;
                    context = receiver;
                }
                let html = is_html_element(document, context);
                if html
                    && (name.starts_with("streamAppendHTML")
                        || name.starts_with("streamPrependHTML"))
                {
                    return Err(StreamError::dom(
                        "HierarchyRequestError",
                        "cannot append or prepend to the html element",
                    ));
                }
            }
            if clear {
                clear_target = Some(target);
            }
            if name.starts_with("streamPrependHTML") {
                reference = document
                    .node(target)
                    .and_then(|node| node.children().first().copied());
            }
        } else {
            // Sibling positions on an element or character data node.
            let parent = document.node(receiver).and_then(|node| node.parent());
            let Some(parent) = parent else {
                return Err(StreamError::dom(
                    "HierarchyRequestError",
                    "the node has no parent",
                ));
            };
            if document
                .node(parent)
                .is_some_and(|node| matches!(node.data(), NodeData::Document))
            {
                return Err(StreamError::dom(
                    "HierarchyRequestError",
                    "the parent is a document",
                ));
            }
            if is_plain_document_fragment(scope, document, parent) {
                return Err(StreamError::dom(
                    "HierarchyRequestError",
                    "the parent is a document fragment",
                ));
            }
            if is_html_element(document, parent) {
                return Err(StreamError::dom(
                    "HierarchyRequestError",
                    "the parent is the html element",
                ));
            }
            if document
                .node(parent)
                .and_then(|node| node.data().as_element())
                .is_some_and(|element| {
                    element.namespace() == Namespace::Html && element.name() == "template"
                })
            {
                return Err(StreamError::dom(
                    "HierarchyRequestError",
                    "the parent is a template element",
                ));
            }
            target = parent;
            context = parent;
            let parent_is_contents = document
                .node(parent)
                .is_some_and(|node| matches!(node.data(), NodeData::TemplateContents));
            if parent_is_contents {
                let grandparent = document.node(parent).and_then(|node| node.parent());
                let template_parent = grandparent.is_some_and(|grandparent| {
                    document
                        .node(grandparent)
                        .and_then(|node| node.data().as_element())
                        .is_some_and(|element| {
                            element.namespace() == Namespace::Html && element.name() == "template"
                        })
                });
                if template_parent {
                    if let Some(grandparent) = grandparent {
                        context = grandparent;
                    }
                } else {
                    let object = node_object(scope, parent);
                    let is_shadow = string(scope, "__zipShadowRoot").is_some_and(|key| {
                        object
                            .get(scope, key.into())
                            .is_some_and(|value| value.boolean_value(scope))
                    });
                    if is_shadow
                        && let Some(key) = string(scope, "host")
                        && let Some(host_value) = object.get(scope, key.into())
                        && let Some(host_object) = host_value.to_object(scope)
                        && let Some(host) = node_from_object(scope, host_object)
                    {
                        context = host;
                    }
                }
            }
            insertion_parent = Some(parent);
            if name.starts_with("streamBeforeHTML") {
                reference = Some(receiver);
            } else if name.starts_with("streamAfterHTML") {
                let children = document
                    .node(parent)
                    .map(|node| node.children().to_vec())
                    .unwrap_or_default();
                reference = children
                    .iter()
                    .position(|&item| item == receiver)
                    .and_then(|index| children.get(index + 1).copied());
            } else if replace_method {
                let children = document
                    .node(parent)
                    .map(|node| node.children().to_vec())
                    .unwrap_or_default();
                reference = children
                    .iter()
                    .position(|&item| item == receiver)
                    .and_then(|index| children.get(index + 1).copied());
                remove_receiver = true;
            }
            // Keep the insertion target in `reference` when present; otherwise
            // appends go to the end of the parent.
        }
        let _ = insertion_parent;
        Ok(())
    })
    .unwrap_or_else(|| Err(StreamError::type_error("no open session")));
    if let Err(err) = setup {
        error = Some(err);
    }

    // Script context: a streaming setter whose parse context is an HTML or SVG
    // script element is not supported, and this is checked before the options.
    if error.is_none() {
        let script_context =
            with_session_mut(|session| is_script_element(&session.document, context))
                .unwrap_or(false);
        if script_context {
            error = Some(StreamError::dom(
                "NotSupportedError",
                "cannot stream into a script element",
            ));
        }
    }

    let sanitizer = if error.is_none() {
        match parse_sanitizer_option(scope, options, safe) {
            Ok(sanitizer) => sanitizer,
            Err(err) => {
                error = Some(err);
                Sanitizer::none()
            }
        }
    } else {
        Sanitizer::none()
    };

    if let Some(error) = error {
        return_error(scope, return_value, error);
        return;
    }

    let handle = NEXT_HANDLE.with(|cell| {
        let mut cell = cell.borrow_mut();
        let value = *cell;
        *cell = cell.wrapping_add(1).max(1);
        value
    });
    let connected = target_is_connected(scope, target);
    let mut sink = HtmlStreamSink::new(target, inert_target, connected, run_scripts, sanitizer);
    sink.handle = handle;
    sink.reference = reference;
    if context != target {
        sink.context_alias = Some(context);
    }
    let context_info = with_session_mut(|session| {
        let (name, namespace) = element_name_and_ns(&session.document, context)?;
        let contents = if namespace == ParserNamespace::Html && name == "template" {
            template_content(&session.document, context)
        } else {
            None
        };
        Some((name, namespace, contents))
    })
    .flatten();
    let Some((context_name, context_ns, contents)) = context_info else {
        return_error(
            scope,
            return_value,
            StreamError::type_error("invalid parse context"),
        );
        return;
    };
    let context_scripting = scripting_enabled_for_context(scope, context);
    let run_scripts = run_scripts && context_scripting;
    let parse_options = ParseOptions {
        scripting: context_scripting,
        quirks: quirks_mode_for_context(scope, context),
    };
    let parser = FragmentStream::new(
        sink,
        FragmentContext {
            namespace: context_ns,
            name: context_name,
            node: context,
            contents,
        },
        parse_options,
    );
    let template_target = inert_target;
    let intended_document = crate::realm::node_document_of(target);
    stream_state_put(StreamState {
        parser,
        handle,
        safe,
        run_scripts,
        finished: false,
        template_target,
        intended_document,
        queued_input: std::collections::VecDeque::new(),
        blocked: None,
        tasks: HashMap::new(),
        next_task: 0,
        deferred: Vec::new(),
        close_requested: false,
        abort_requested: false,
    });

    let result = Object::new(scope);
    if let Some(key) = string(scope, "handle") {
        result.set(
            scope,
            key.into(),
            v8::Number::new(scope, handle as f64).into(),
        );
    }
    if let Some(key) = string(scope, "clear") {
        result.set(scope, key.into(), v8::Boolean::new(scope, clear).into());
    }
    if let Some(key) = string(scope, "clearTarget") {
        match clear_target {
            Some(node) => {
                let target_object = node_object(scope, node);
                result.set(scope, key.into(), target_object.into());
            }
            None => {
                result.set(scope, key.into(), v8::null(scope).into());
            }
        }
    }
    if let Some(key) = string(scope, "removeReceiver") {
        result.set(
            scope,
            key.into(),
            v8::Boolean::new(scope, remove_receiver).into(),
        );
    }
    return_value.set(result.into());
}

pub(super) fn report_script_error(scope: &mut PinScope<'_, '_>, message: &str) {
    let Some(message_value) = string(scope, message) else {
        return;
    };
    let global = scope.get_current_context().global(scope);
    if let Some(key) = string(scope, "__zipStreamReportError") {
        if let Some(value) = global.get(scope, key.into()) {
            if value.is_function() {
                let function = value.cast::<v8::Function>();
                let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
                let try_catch = try_catch.init();
                let _ = function.call(&try_catch, global.into(), &[message_value.into()]);
                return;
            }
        }
    }
    let Some(key) = string(scope, "__zipHarness") else {
        return;
    };
    let Some(harness) = global.get(scope, key.into()) else {
        return;
    };
    let Some(object) = harness.to_object(scope) else {
        return;
    };
    let Some(key) = string(scope, "scriptError") else {
        return;
    };
    let Some(value) = object.get(scope, key.into()) else {
        return;
    };
    if !value.is_function() {
        return;
    }
    let function = value.cast::<v8::Function>();
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = function.call(&try_catch, harness, &[message_value.into()]);
}

pub(super) fn parser_script_text(
    scope: &mut PinScope<'_, '_>,
    node: NodeId,
    fallback: &str,
) -> Option<String> {
    let global = scope.get_current_context().global(scope);
    let function = string(scope, "__zipParserScriptText")
        .and_then(|key| global.get(scope, key.into()))
        .filter(|value| value.is_function());
    let Some(function) = function else {
        return Some(fallback.to_owned());
    };
    let wrapper = node_object(scope, node);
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
    Some(result.to_rust_string_lossy(&try_catch))
}

pub(super) fn call_nodes_hook(scope: &mut PinScope<'_, '_>, name: &str, nodes: &[NodeId]) {
    if nodes.is_empty() {
        return;
    }
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, name) else {
        return;
    };
    let Some(function) = global
        .get(scope, key.into())
        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    let array = Array::new(scope, nodes.len() as i32);
    for (index, node) in nodes.iter().enumerate() {
        let object = node_object(scope, *node);
        array.set_index(scope, index as u32, object.into());
    }
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = function.call(&try_catch, global.into(), &[array.into()]);
}

pub(super) fn call_nodes_hook_flag(
    scope: &mut PinScope<'_, '_>,
    name: &str,
    nodes: &[NodeId],
    flag: bool,
) {
    if nodes.is_empty() {
        return;
    }
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, name) else {
        return;
    };
    let Some(function) = global
        .get(scope, key.into())
        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    let array = Array::new(scope, nodes.len() as i32);
    for (index, node) in nodes.iter().enumerate() {
        let object = node_object(scope, *node);
        array.set_index(scope, index as u32, object.into());
    }
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = function.call(
        &try_catch,
        global.into(),
        &[array.into(), v8::Boolean::new(&try_catch, flag).into()],
    );
}

pub(super) fn call_global(scope: &mut PinScope<'_, '_>, name: &str) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, name) else {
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

pub(super) fn update_style_pending(
    scope: &mut PinScope<'_, '_>,
    state: &StreamState,
    clear_all: bool,
) {
    let styles = state.parser.sink().styles.clone();
    if styles.is_empty() {
        return;
    }
    let global = scope.get_current_context().global(scope);
    let Some(hook_key) = string(scope, "__zipSetStylePending") else {
        return;
    };
    let Some(hook) = global
        .get(scope, hook_key.into())
        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    let open: HashSet<NodeId> = if clear_all {
        HashSet::new()
    } else {
        state.parser.open_nodes().into_iter().collect()
    };
    for node in styles {
        let pending = open.contains(&node);
        let object = node_object(scope, node);
        let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
        let try_catch = try_catch.init();
        let _ = hook.call(
            &try_catch,
            global.into(),
            &[object.into(), v8::Boolean::new(&try_catch, pending).into()],
        );
    }
}

pub(super) fn drain_events(
    scope: &mut PinScope<'_, '_>,
    events: Vec<SinkEvent>,
    deferred: &[NodeId],
) {
    if events.is_empty() {
        return;
    }
    let has_mutation = events.iter().any(|event| {
        matches!(
            event,
            SinkEvent::ChildList { .. } | SinkEvent::CharData { .. }
        )
    });
    if has_mutation {
        call_global(scope, "__zipBeginMutationBatch");
    }
    for event in events {
        match event {
            SinkEvent::ChildList {
                parent,
                added,
                removed,
                previous,
                next,
            } => {
                crate::mutation::announce_child_list_exact(
                    scope, parent, &added, &removed, previous, next,
                );
            }
            SinkEvent::CharData { node, old } => {
                crate::mutation::announce_character_data(scope, node, Some(&old));
            }
            SinkEvent::Inserted { node, connected } => {
                call_nodes_hook(scope, "__zipStreamNoteInserted", &[node]);
                if deferred.contains(&node) {
                    if connected {
                        call_nodes_hook(scope, "__zipImageConnected", &[node]);
                    }
                    continue;
                }
                call_nodes_hook(scope, "__zipCustomElementUpgrade", &[node]);
                call_nodes_hook_flag(scope, "__zipCustomElementConnected", &[node], connected);
                if connected {
                    call_nodes_hook(scope, "__zipImageConnected", &[node]);
                }
            }
            SinkEvent::Removed {
                node,
                was_connected,
            } => {
                if was_connected {
                    call_nodes_hook(scope, "__zipCustomElementDisconnectForced", &[node]);
                }
            }
        }
    }
    if has_mutation {
        call_global(scope, "__zipEndMutationBatch");
    }
}

pub(super) fn attach_declarative_roots(
    scope: &mut PinScope<'_, '_>,
    state: &mut StreamState,
    templates: &[NodeId],
) {
    if templates.is_empty() {
        return;
    }
    call_nodes_hook(scope, "__zipAttachDeclarativeShadowRoots", templates);
    let Some(root_key) = string(scope, "__zipDeclarativeRoot") else {
        return;
    };
    let Some(host_key) = string(scope, "__zipDeclarativeHost") else {
        return;
    };
    let mut entries = Vec::new();
    for &template in templates {
        let object = node_object(scope, template);
        let root = object
            .get(scope, root_key.into())
            .and_then(|value| value.to_object(scope))
            .and_then(|root| node_from_object(scope, root));
        let host = object
            .get(scope, host_key.into())
            .and_then(|value| value.to_object(scope))
            .and_then(|host| node_from_object(scope, host));
        let (Some(root), Some(host)) = (root, host) else {
            continue;
        };
        let contents =
            with_session_mut(|session| template_content(&session.document, template)).flatten();
        if let Some(contents) = contents {
            entries.push((contents, root, host));
        }
    }
    state.parser.sink_mut().add_declarative_redirects(entries);
}

pub(super) fn run_deferred_upgrades(scope: &mut PinScope<'_, '_>, state: &mut StreamState) {
    let nodes = state.parser.sink_mut().take_deferred_upgrades();
    if !nodes.is_empty() {
        call_nodes_hook(scope, "__zipCustomElementUpgrade", &nodes);
    }
}

pub(super) fn flush_sink(scope: &mut PinScope<'_, '_>, state: &mut StreamState) {
    state.parser.sink_mut().flush_pending_text();
    let dsd = state.parser.sink_mut().take_declarative_templates();
    attach_declarative_roots(scope, state, &dsd);
    let deferred = state.parser.sink().deferred_upgrades();
    let events = state.parser.sink_mut().take_events();
    drain_events(scope, events, &deferred);
}

#[derive(Clone)]
pub(super) struct ScriptInfo {
    pub(super) external: bool,
    pub(super) url: String,
    pub(super) classic: bool,
    pub(super) module: bool,
    pub(super) defer: bool,
    pub(super) async_attr: bool,
}

pub(super) fn script_info(scope: &mut PinScope<'_, '_>, node: NodeId) -> Option<ScriptInfo> {
    let global = scope.get_current_context().global(scope);
    let key = string(scope, "__zipStreamScriptInfo")?;
    let value = global.get(scope, key.into())?;
    if !value.is_function() {
        return None;
    }
    let function = value.cast::<v8::Function>();
    let object = node_object(scope, node);
    let result = {
        let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
        let try_catch = try_catch.init();
        let value = function.call(&try_catch, global.into(), &[object.into()])?;
        value.to_object(&try_catch)?
    };
    let flag = |scope: &mut PinScope<'_, '_>, name: &str| -> bool {
        let Some(key) = string(scope, name) else {
            return false;
        };
        let Some(value) = result.get(scope, key.into()) else {
            return false;
        };
        value.boolean_value(scope)
    };
    let string_field = |scope: &mut PinScope<'_, '_>, name: &str| -> String {
        let Some(key) = string(scope, name) else {
            return String::new();
        };
        result
            .get(scope, key.into())
            .map(|value| value.to_rust_string_lossy(scope))
            .unwrap_or_default()
    };
    Some(ScriptInfo {
        external: flag(scope, "external"),
        url: string_field(scope, "url"),
        classic: flag(scope, "classic"),
        module: flag(scope, "module"),
        defer: flag(scope, "defer"),
        async_attr: flag(scope, "async"),
    })
}

pub(super) fn call_global_with_values(
    scope: &mut PinScope<'_, '_>,
    name: &str,
    args: &[Local<'_, Value>],
) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, name) else {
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
    let _ = function.call(&try_catch, global.into(), args);
}

pub(super) fn start_script_fetch(scope: &mut PinScope<'_, '_>, handle: u32, token: u32, url: &str) {
    let handle_value = v8::Integer::new(scope, handle as i32);
    let token_value = v8::Integer::new(scope, token as i32);
    let Some(url_value) = string(scope, url) else {
        return;
    };
    call_global_with_values(
        scope,
        "__zipStreamFetchScript",
        &[handle_value.into(), token_value.into(), url_value.into()],
    );
}

pub(super) fn fire_script_event(scope: &mut PinScope<'_, '_>, node: NodeId, kind: &str) {
    let object = node_object(scope, node);
    let Some(kind_value) = string(scope, kind) else {
        return;
    };
    call_global_with_values(
        scope,
        "__zipStreamFireScriptEvent",
        &[object.into(), kind_value.into()],
    );
}

pub(super) fn return_pending<'s>(
    scope: &mut PinScope<'s, '_>,
    mut return_value: ReturnValue<'s, Value>,
) {
    let object = Object::new(scope);
    if let Some(key) = string(scope, "__zipPending") {
        object.set(scope, key.into(), v8::Boolean::new(scope, true).into());
    }
    return_value.set(object.into());
}

pub(super) fn settle_pending_close(
    scope: &mut PinScope<'_, '_>,
    handle: u32,
    error: Option<StreamError>,
) {
    let handle_value = v8::Integer::new(scope, handle as i32);
    match error {
        None => {
            let null = v8::null(scope);
            call_global_with_values(
                scope,
                "__zipStreamFinishClose",
                &[handle_value.into(), null.into()],
            );
        }
        Some(error) => {
            let object = Object::new(scope);
            if let Some(key) = string(scope, "__zipStreamError") {
                object.set(scope, key.into(), v8::Boolean::new(scope, true).into());
            }
            if let Some(key) = string(scope, "__zipErrorKind") {
                if let Some(text) = string(scope, error.kind) {
                    object.set(scope, key.into(), text.into());
                }
            }
            if let Some(key) = string(scope, "__zipErrorName") {
                if let Some(text) = string(scope, &error.name) {
                    object.set(scope, key.into(), text.into());
                }
            }
            if let Some(key) = string(scope, "__zipErrorMessage") {
                if let Some(text) = string(scope, &error.message) {
                    object.set(scope, key.into(), text.into());
                }
            }
            call_global_with_values(
                scope,
                "__zipStreamFinishClose",
                &[handle_value.into(), object.into()],
            );
        }
    }
}

pub(super) fn schedule_inline_ready(scope: &mut PinScope<'_, '_>, handle: u32, token: u32) {
    call_global_with_values(
        scope,
        "__zipStreamInlineReady",
        &[
            v8::Integer::new(scope, handle as i32).into(),
            v8::Integer::new(scope, token as i32).into(),
        ],
    );
}

pub(super) fn schedule_deferred(scope: &mut PinScope<'_, '_>, items: Vec<(NodeId, String)>) {
    if items.is_empty() {
        return;
    }
    let array = Array::new(scope, items.len() as i32);
    for (index, (node, url)) in items.iter().enumerate() {
        let object = Object::new(scope);
        let node_value = node_object(scope, *node);
        if let Some(key) = string(scope, "node") {
            object.set(scope, key.into(), node_value.into());
        }
        if let Some(key) = string(scope, "url") {
            if let Some(text) = string(scope, url) {
                object.set(scope, key.into(), text.into());
            }
        }
        array.set_index(scope, index as u32, object.into());
    }
    call_global_with_values(scope, "__zipStreamRunDeferred", &[array.into()]);
}

pub(super) fn drain_nested_ops(state: &mut StreamState, handle: u32) {
    let ops = NESTED_OPS.with(|cell| cell.borrow_mut().remove(&handle));
    if let Some(ops) = ops {
        for op in ops {
            match op {
                NestedOp::Write(text) => state.queued_input.push_back(text),
                NestedOp::Close => state.close_requested = true,
                NestedOp::Abort => state.abort_requested = true,
            }
        }
    }
}

pub(super) fn mark_live_scripts_started(state: &StreamState) {
    let scripts: Vec<NodeId> = state.parser.sink().live.iter().copied().collect();
    for node in scripts {
        let is_script =
            with_session_mut(|session| is_script_element(&session.document, node)).unwrap_or(false);
        if is_script {
            crate::connection::mark_script_started(node);
        }
    }
}

pub(super) fn abort_state(scope: &mut PinScope<'_, '_>, state: StreamState) {
    mark_live_scripts_started(&state);
    ABORT_FLAGS.with(|cell| {
        cell.borrow_mut().remove(&state.handle);
    });
    update_style_pending(scope, &state, true);
}

pub(super) fn script_node_runnable(
    scope: &mut PinScope<'_, '_>,
    state: &StreamState,
    node: NodeId,
) -> bool {
    if !state.run_scripts || state.safe || !state.parser.sink().run_scripts {
        return false;
    }
    if state.template_target {
        return false;
    }
    if !state.parser.sink().live.contains(&node) {
        return false;
    }
    let same_document = state
        .intended_document
        .is_some_and(|document| crate::realm::node_document_of(node) == Some(document));
    if !same_document {
        return false;
    }
    node_is_connected(scope, node)
}

pub(super) fn eval_script_via_js(
    scope: &mut PinScope<'_, '_>,
    node: NodeId,
    text: &str,
    ignore_writes: bool,
) -> Option<String> {
    let object = node_object(scope, node);
    let text_value = string(scope, text)?;
    let global = scope.get_current_context().global(scope);
    let key = string(scope, "__zipStreamEvalScript")?;
    let value = global.get(scope, key.into())?;
    if !value.is_function() {
        return None;
    }
    let function = value.cast::<v8::Function>();
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let result = function.call(
        &try_catch,
        global.into(),
        &[
            object.into(),
            text_value.into(),
            v8::Boolean::new(&try_catch, ignore_writes).into(),
        ],
    )?;
    if result.is_null_or_undefined() {
        return None;
    }
    Some(result.to_rust_string_lossy(&try_catch))
}

pub(super) fn eval_stream_script_resuming(
    scope: &mut PinScope<'_, '_>,
    state: &mut StreamState,
    node: NodeId,
    text: &str,
    external: bool,
) {
    if text.is_empty() {
        return;
    }
    crate::connection::mark_script_started(node);
    let handle = state.handle;
    RESUMING.with(|cell| {
        cell.borrow_mut().insert(handle);
    });
    let result = eval_script_via_js(scope, node, text, external);
    RESUMING.with(|cell| {
        cell.borrow_mut().remove(&handle);
    });
    drain_nested_ops(state, handle);
    if let Some(message) = result {
        report_script_error(scope, &message);
    }
}

pub(super) fn eval_inline_script(
    scope: &mut PinScope<'_, '_>,
    state: &mut StreamState,
    node: NodeId,
    source: &str,
    async_run: bool,
) {
    if !async_run {
        let text = parser_script_text(scope, node, source);
        let Some(text) = text else {
            crate::connection::mark_script_started(node);
            return;
        };
        if text.is_empty() {
            crate::connection::mark_script_started(node);
            return;
        }
        crate::connection::mark_script_started(node);
        if let Some(message) = eval_script_via_js(scope, node, &text, false) {
            report_script_error(scope, &message);
        }
        return;
    }
    eval_stream_script_resuming(scope, state, node, source, false);
}

pub(super) fn finalize_stream_tail(
    scope: &mut PinScope<'_, '_>,
    state: &mut StreamState,
    settle_js: Option<Result<(), StreamError>>,
) {
    flush_sink(scope, state);
    update_style_pending(scope, state, true);
    let deferred = std::mem::take(&mut state.deferred);
    let failed = settle_js.as_ref().is_some_and(|result| result.is_err());
    if !failed {
        schedule_deferred(scope, deferred);
    }
    if let Some(result) = settle_js {
        settle_pending_close(scope, state.handle, result.err());
    }
}

pub(super) enum DriveStatus {
    NeedMore,
    Paused,
    Finished,
    Aborted,
}

pub(super) struct AsyncRunGuard(Option<u32>);

impl Drop for AsyncRunGuard {
    fn drop(&mut self) {
        if let Some(handle) = self.0 {
            ASYNC_RUN_HANDLE.with(|cell| {
                if *cell.borrow() == Some(handle) {
                    *cell.borrow_mut() = None;
                }
            });
        }
    }
}

pub(super) fn halted_result(
    state: &StreamState,
    async_run: bool,
) -> Result<DriveStatus, StreamError> {
    if async_run && ABORT_FLAGS.with(|cell| cell.borrow().contains(&state.handle)) {
        Ok(DriveStatus::Aborted)
    } else {
        Err(StreamError::dom(
            "HierarchyRequestError",
            "the stream insertion point is no longer valid",
        ))
    }
}

pub(super) fn drive_stream(
    scope: &mut PinScope<'_, '_>,
    state: &mut StreamState,
    mut event: StreamEvent<HtmlStreamSink>,
    async_run: bool,
) -> Result<DriveStatus, StreamError> {
    let _guard = if async_run {
        ASYNC_RUN_HANDLE.with(|cell| *cell.borrow_mut() = Some(state.handle));
        Some(AsyncRunGuard(Some(state.handle)))
    } else {
        None
    };
    loop {
        if state.abort_requested {
            return Ok(DriveStatus::Aborted);
        }
        match event {
            StreamEvent::Script {
                node,
                source,
                at_eof,
            } => {
                flush_sink(scope, state);
                if state.parser.sink().stream_halted() {
                    return halted_result(state, async_run);
                }
                let live = state.parser.sink().live.contains(&node);
                let same_document = state
                    .intended_document
                    .is_some_and(|document| crate::realm::node_document_of(node) == Some(document));
                if !live
                    || !same_document
                    || !state.parser.sink().run_scripts
                    || !state.run_scripts
                    || state.safe
                    || state.template_target
                    || at_eof
                {
                    crate::connection::mark_script_started(node);
                    event = state.parser.resume(None);
                    continue;
                }
                let info = script_info(scope, node);
                let external = info.as_ref().is_some_and(|info| info.external);
                let classic = info.as_ref().is_some_and(|info| info.classic);
                let module = info.as_ref().is_some_and(|info| info.module);
                let defer = info.as_ref().is_some_and(|info| info.defer);
                let async_attr = info.as_ref().is_some_and(|info| info.async_attr);
                if !classic && !module {
                    crate::connection::mark_script_started(node);
                    event = state.parser.resume(None);
                    continue;
                }
                let connected = node_is_connected(scope, node);
                if !external {
                    if !connected {
                        event = state.parser.resume(None);
                        continue;
                    }
                    if module {
                        // An inline module script runs after the parse; treat it
                        // as a deferred script with its own text.
                        crate::connection::mark_script_started(node);
                        state.deferred.push((node, String::new()));
                        event = state.parser.resume(None);
                        continue;
                    }
                    if async_run {
                        let token = state.next_task;
                        state.next_task = state.next_task.wrapping_add(1).max(1);
                        state.tasks.insert(
                            token,
                            ScriptTask {
                                node,
                                blocking: false,
                            },
                        );
                        state.blocked = Some(token);
                        schedule_inline_ready(scope, state.handle, token);
                        return Ok(DriveStatus::Paused);
                    }
                    eval_inline_script(scope, state, node, &source, false);
                    if state.abort_requested {
                        return Ok(DriveStatus::Aborted);
                    }
                    event = state.parser.resume(None);
                    continue;
                }
                let url = info
                    .as_ref()
                    .map(|info| info.url.clone())
                    .unwrap_or_default();
                if !connected {
                    event = state.parser.resume(None);
                    continue;
                }
                if module || defer {
                    crate::connection::mark_script_started(node);
                    state.deferred.push((node, url));
                    event = state.parser.resume(None);
                    continue;
                }
                if async_attr {
                    crate::connection::mark_script_started(node);
                    let token = state.next_task;
                    state.next_task = state.next_task.wrapping_add(1).max(1);
                    state.tasks.insert(
                        token,
                        ScriptTask {
                            node,
                            blocking: false,
                        },
                    );
                    start_script_fetch(scope, state.handle, token, &url);
                    event = state.parser.resume(None);
                    continue;
                }
                crate::connection::mark_script_started(node);
                let token = state.next_task;
                state.next_task = state.next_task.wrapping_add(1).max(1);
                state.tasks.insert(
                    token,
                    ScriptTask {
                        node,
                        blocking: true,
                    },
                );
                state.blocked = Some(token);
                start_script_fetch(scope, state.handle, token, &url);
                return Ok(DriveStatus::Paused);
            }
            StreamEvent::Checkpoint => {
                flush_sink(scope, state);
                if state.parser.sink().stream_halted() {
                    return halted_result(state, async_run);
                }
                scope.perform_microtask_checkpoint();
                if state.parser.sink().stream_halted() {
                    return halted_result(state, async_run);
                }
                event = state.parser.resume(None);
            }
            StreamEvent::NeedMore => {
                flush_sink(scope, state);
                if state.parser.sink().stream_halted() {
                    return halted_result(state, async_run);
                }
                if ABORT_FLAGS.with(|cell| cell.borrow().contains(&state.handle)) {
                    return Ok(DriveStatus::Aborted);
                }
                run_deferred_upgrades(scope, state);
                if ABORT_FLAGS.with(|cell| cell.borrow().contains(&state.handle)) {
                    return Ok(DriveStatus::Aborted);
                }
                if state.parser.sink().stream_halted() {
                    return halted_result(state, async_run);
                }
                if let Some(chunk) = state.queued_input.pop_front() {
                    event = state.parser.feed(&chunk);
                    continue;
                }
                return Ok(DriveStatus::NeedMore);
            }
            StreamEvent::Finished => {
                flush_sink(scope, state);
                if state.parser.sink().stream_halted() {
                    return halted_result(state, async_run);
                }
                if ABORT_FLAGS.with(|cell| cell.borrow().contains(&state.handle)) {
                    return Ok(DriveStatus::Aborted);
                }
                run_deferred_upgrades(scope, state);
                if ABORT_FLAGS.with(|cell| cell.borrow().contains(&state.handle)) {
                    return Ok(DriveStatus::Aborted);
                }
                if state.parser.sink().stream_halted() {
                    return halted_result(state, async_run);
                }
                state.parser.sink_mut().finish_open_templates();
                flush_sink(scope, state);
                if state.parser.sink().stream_halted() {
                    return halted_result(state, async_run);
                }
                state.finished = true;
                return Ok(DriveStatus::Finished);
            }
            StreamEvent::Halted => {
                flush_sink(scope, state);
                if async_run && ABORT_FLAGS.with(|cell| cell.borrow().contains(&state.handle)) {
                    return Ok(DriveStatus::Aborted);
                }
                return Err(StreamError::dom(
                    "HierarchyRequestError",
                    "the stream insertion point is no longer valid",
                ));
            }
        }
    }
}

pub(super) fn finish_parser_and_drive(
    scope: &mut PinScope<'_, '_>,
    state: &mut StreamState,
    async_run: bool,
) -> Result<DriveStatus, StreamError> {
    let event = state.parser.finish();
    drive_stream(scope, state, event, async_run)
}

pub(super) fn stream_script_ready<'s>(
    scope: &mut PinScope<'s, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'s, Value>,
) {
    let handle = arguments.get(0).uint32_value(scope).unwrap_or(0);
    let token = arguments.get(1).uint32_value(scope).unwrap_or(0);
    let text_value = arguments.get(2);
    let text = if text_value.is_null_or_undefined() {
        None
    } else {
        Some(text_value.to_rust_string_lossy(scope))
    };
    let Some(mut state) = stream_state_take(handle) else {
        return;
    };
    let Some(task) = state.tasks.remove(&token) else {
        stream_state_put(state);
        return;
    };
    let was_blocked = state.blocked == Some(token);
    if was_blocked {
        state.blocked = None;
    }
    let runnable = script_node_runnable(scope, &state, task.node);
    if runnable {
        match text {
            Some(text) if !text.is_empty() => {
                eval_stream_script_resuming(scope, &mut state, task.node, &text, true);
            }
            _ => {
                if task.blocking {
                    fire_script_event(scope, task.node, "error");
                }
            }
        }
    }
    if state.abort_requested {
        abort_state(scope, state);
        return;
    }
    if !was_blocked {
        if state.tasks.is_empty() && state.close_requested {
            finalize_stream_tail(scope, &mut state, Some(Ok(())));
        } else {
            stream_state_put(state);
        }
        return;
    }
    ASYNC_RUN_HANDLE.with(|cell| *cell.borrow_mut() = Some(state.handle));
    let event = state.parser.resume(None);
    ASYNC_RUN_HANDLE.with(|cell| *cell.borrow_mut() = None);
    match drive_stream(scope, &mut state, event, true) {
        Ok(DriveStatus::Paused) => {
            stream_state_put(state);
        }
        Ok(DriveStatus::Aborted) => {
            let pending = state.close_requested;
            abort_state(scope, state);
            let _ = pending;
        }
        Ok(DriveStatus::Finished) => {
            let pending = state.close_requested;
            finalize_stream_tail(scope, &mut state, if pending { Some(Ok(())) } else { None });
        }
        Ok(DriveStatus::NeedMore) => {
            if state.close_requested {
                match finish_parser_and_drive(scope, &mut state, true) {
                    Ok(DriveStatus::Finished) => {
                        finalize_stream_tail(scope, &mut state, Some(Ok(())));
                    }
                    Ok(DriveStatus::Paused) => {
                        stream_state_put(state);
                    }
                    Ok(_) => {
                        stream_state_put(state);
                    }
                    Err(error) => {
                        finalize_stream_tail(scope, &mut state, Some(Err(error)));
                    }
                }
            } else {
                stream_state_put(state);
            }
        }
        Err(error) => {
            finalize_stream_tail(scope, &mut state, Some(Err(error)));
        }
    }
}

pub(super) fn stream_inline_ready<'s>(
    scope: &mut PinScope<'s, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'s, Value>,
) {
    let handle = arguments.get(0).uint32_value(scope).unwrap_or(0);
    let token = arguments.get(1).uint32_value(scope).unwrap_or(0);
    let Some(mut state) = stream_state_take(handle) else {
        return;
    };
    let Some(task) = state.tasks.remove(&token) else {
        stream_state_put(state);
        return;
    };
    if state.blocked == Some(token) {
        state.blocked = None;
    }
    let text = parser_script_text(scope, task.node, "").unwrap_or_default();
    eval_stream_script_resuming(scope, &mut state, task.node, &text, false);
    if state.abort_requested {
        abort_state(scope, state);
        return;
    }
    ASYNC_RUN_HANDLE.with(|cell| *cell.borrow_mut() = Some(state.handle));
    let event = state.parser.resume(None);
    ASYNC_RUN_HANDLE.with(|cell| *cell.borrow_mut() = None);
    match drive_stream(scope, &mut state, event, true) {
        Ok(DriveStatus::Paused) => {
            stream_state_put(state);
        }
        Ok(DriveStatus::Aborted) => {
            abort_state(scope, state);
        }
        Ok(DriveStatus::Finished) => {
            let pending = state.close_requested;
            finalize_stream_tail(scope, &mut state, if pending { Some(Ok(())) } else { None });
        }
        Ok(DriveStatus::NeedMore) => {
            if state.close_requested {
                match finish_parser_and_drive(scope, &mut state, true) {
                    Ok(DriveStatus::Finished) => {
                        finalize_stream_tail(scope, &mut state, Some(Ok(())));
                    }
                    Ok(DriveStatus::Paused) => {
                        stream_state_put(state);
                    }
                    Ok(_) => {
                        stream_state_put(state);
                    }
                    Err(error) => {
                        finalize_stream_tail(scope, &mut state, Some(Err(error)));
                    }
                }
            } else {
                stream_state_put(state);
            }
        }
        Err(error) => {
            finalize_stream_tail(scope, &mut state, Some(Err(error)));
        }
    }
}

pub(super) fn stream_deferred_ready<'s>(
    scope: &mut PinScope<'s, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'s, Value>,
) {
    let Some(node) = arguments
        .get(0)
        .to_object(scope)
        .and_then(|object| node_from_object(scope, object))
    else {
        return;
    };
    let text_value = arguments.get(1);
    if text_value.is_null_or_undefined() {
        return;
    }
    let text = text_value.to_rust_string_lossy(scope);
    if text.is_empty() {
        return;
    }
    if !node_is_connected(scope, node) {
        return;
    }
    crate::connection::mark_script_started(node);
    if let Some(message) = eval_script_via_js(scope, node, &text, true) {
        report_script_error(scope, &message);
    }
}

pub(super) fn stream_write<'s>(
    scope: &mut PinScope<'s, '_>,
    arguments: FunctionCallbackArguments<'_>,
    return_value: ReturnValue<'s, Value>,
) {
    let handle = arguments.get(0).uint32_value(scope).unwrap_or(0);
    let text = arguments.get(1).to_rust_string_lossy(scope);
    let resuming = RESUMING.with(|cell| cell.borrow().contains(&handle));
    if resuming {
        NESTED_OPS.with(|cell| {
            cell.borrow_mut()
                .entry(handle)
                .or_default()
                .push(NestedOp::Write(text));
        });
        return_undefined(scope, return_value);
        return;
    }
    let Some(mut state) = stream_state_take(handle) else {
        return_undefined(scope, return_value);
        return;
    };
    if state.finished {
        stream_state_put(state);
        return_error(
            scope,
            return_value,
            StreamError::dom("InvalidStateError", "the stream has finished"),
        );
        return;
    }
    let invalid_reference = {
        let sink = state.parser.sink();
        sink.reference.is_some()
            && !with_session_mut(|session| sink.reference_valid(&session.document)).unwrap_or(true)
    };
    if invalid_reference {
        abort_state(scope, state);
        return_error(
            scope,
            return_value,
            StreamError::dom(
                "HierarchyRequestError",
                "the stream insertion point is no longer valid",
            ),
        );
        return;
    }
    if state.blocked.is_some() {
        state.queued_input.push_back(text);
        stream_state_put(state);
        return_undefined(scope, return_value);
        return;
    }
    let event = state.parser.feed(&text);
    match drive_stream(scope, &mut state, event, false) {
        Ok(DriveStatus::Paused) => {
            update_style_pending(scope, &state, false);
            stream_state_put(state);
            return_undefined(scope, return_value);
        }
        Ok(DriveStatus::NeedMore) => {
            let aborted = ABORT_FLAGS.with(|cell| cell.borrow_mut().remove(&handle));
            if aborted {
                abort_state(scope, state);
                return_undefined(scope, return_value);
                return;
            }
            update_style_pending(scope, &state, false);
            stream_state_put(state);
            return_undefined(scope, return_value);
        }
        Ok(DriveStatus::Finished) => {
            finalize_stream_tail(scope, &mut state, None);
            return_undefined(scope, return_value);
        }
        Ok(DriveStatus::Aborted) => {
            abort_state(scope, state);
            return_undefined(scope, return_value);
        }
        Err(error) => {
            abort_state(scope, state);
            return_error(scope, return_value, error);
        }
    }
}

pub(super) fn stream_close<'s>(
    scope: &mut PinScope<'s, '_>,
    arguments: FunctionCallbackArguments<'_>,
    return_value: ReturnValue<'s, Value>,
) {
    let handle = arguments.get(0).uint32_value(scope).unwrap_or(0);
    if RESUMING.with(|cell| cell.borrow().contains(&handle)) {
        NESTED_OPS.with(|cell| {
            cell.borrow_mut()
                .entry(handle)
                .or_default()
                .push(NestedOp::Close);
        });
        return_pending(scope, return_value);
        return;
    }
    let Some(mut state) = stream_state_take(handle) else {
        return_undefined(scope, return_value);
        return;
    };
    if state.finished {
        return_undefined(scope, return_value);
        return;
    }
    if !state.tasks.is_empty() {
        state.close_requested = true;
        stream_state_put(state);
        return_pending(scope, return_value);
        return;
    }
    if state.blocked.is_some() {
        state.close_requested = true;
        stream_state_put(state);
        return_pending(scope, return_value);
        return;
    }
    match finish_parser_and_drive(scope, &mut state, false) {
        Ok(DriveStatus::Finished) => {
            finalize_stream_tail(scope, &mut state, None);
            return_undefined(scope, return_value);
        }
        Ok(DriveStatus::Paused) => {
            state.close_requested = true;
            stream_state_put(state);
            return_pending(scope, return_value);
        }
        Ok(DriveStatus::NeedMore) => {
            finalize_stream_tail(scope, &mut state, None);
            return_undefined(scope, return_value);
        }
        Ok(DriveStatus::Aborted) => {
            abort_state(scope, state);
            return_undefined(scope, return_value);
        }
        Err(error) => {
            abort_state(scope, state);
            return_error(scope, return_value, error);
        }
    }
}

pub(super) fn stream_abort(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let handle = arguments.get(0).uint32_value(scope).unwrap_or(0);
    if RESUMING.with(|cell| cell.borrow().contains(&handle)) {
        NESTED_OPS.with(|cell| {
            cell.borrow_mut()
                .entry(handle)
                .or_default()
                .push(NestedOp::Abort);
        });
        return;
    }
    let Some(state) = stream_state_take(handle) else {
        ABORT_FLAGS.with(|cell| {
            cell.borrow_mut().insert(handle);
        });
        return;
    };
    abort_state(scope, state);
}
