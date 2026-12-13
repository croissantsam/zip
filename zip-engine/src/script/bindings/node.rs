//! Node reads, character data and the `Node.prototype` method table.
//!
//! See `super` for the feature-module contract.

use super::super::dom;
use super::super::{with_session, with_session_mut};
use super::document::*;
use super::element::*;
use super::query::*;
use super::support::*;
use super::tree::*;
use super::wrapper::*;
use crate::error::EngineError;
use v8::{
    FunctionCallbackArguments, Local, Name, PinScope, PropertyCallbackArguments, ReturnValue, Value,
};
/// Adds the tree methods that every node wrapper shares to `Node.prototype`.
pub(crate) fn install_node_methods(scope: &mut PinScope<'_, '_>) -> Result<(), EngineError> {
    let node =
        prototype_object(scope, "node").ok_or_else(|| error("cannot find the Node prototype"))?;
    set_function(scope, node, "appendChild", node_append_child);
    set_function(scope, node, "removeChild", node_remove_child);
    set_function(scope, node, "insertBefore", node_insert_before);
    set_function(scope, node, "remove", node_remove);
    set_function(scope, node, "cloneNode", node_clone);
    set_function(scope, node, "contains", node_contains);
    set_function(scope, node, "isSameNode", node_is_same);
    set_function(scope, node, "replaceChild", node_replace_child);
    let global = scope.get_current_context().global(scope);
    set_function(scope, global, "__zipNodeRead", node_read);
    set_function(scope, global, "__zipSetData", node_set_data);
    set_function(scope, global, "__zipQuerySelector", node_query_selector);
    set_function(scope, global, "__zipQueryAll", node_query_all);
    set_function(scope, global, "__zipMatches", node_matches);
    set_function(scope, global, "__zipClosest", node_closest);
    set_function(scope, global, "__zipChildAt", child_at);
    set_function(scope, global, "__zipChildCount", child_count);
    set_function(scope, global, "__zipInnerHTML", inner_html);
    set_function(scope, global, "__zipSetInnerHTML", set_inner_html);
    set_function(scope, global, "__zipConstructNode", construct_node);
    Ok(())
}
/// Reads `nodeType`.
pub(crate) fn node_get_type(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let number = with_session(|session| dom::kind(&session.document, node))
        .flatten()
        .map_or(0, dom::NodeKind::number);
    return_value.set(v8::Integer::new(scope, number).into());
}
/// Reads `nodeName`.
pub(crate) fn node_get_name(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let name = with_session(|session| {
        if session
            .document
            .node(node)
            .and_then(|node| node.data().as_element())
            .is_some()
        {
            dom::tag_name(&session.document, node)
        } else {
            dom::node_name(&session.document, node)
        }
    })
    .unwrap_or_default();
    if let Some(name) = string(scope, &name) {
        return_value.set(name.into());
    }
}
/// Reads `parentNode`.
pub(crate) fn node_get_parent(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let parent = with_session(|session| session.document.node(node).and_then(|node| node.parent()))
        .flatten();
    match parent {
        Some(parent) => return_value.set(node_object(scope, parent).into()),
        None => return_value.set(v8::null(scope).into()),
    }
}
/// Reads `firstChild`.
pub(crate) fn node_get_first_child(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let child = with_session(|session| {
        session
            .document
            .node(node)
            .and_then(|node| node.children().first().copied())
    })
    .flatten();
    match child {
        Some(child) => return_value.set(node_object(scope, child).into()),
        None => return_value.set(v8::null(scope).into()),
    }
}
/// Reads `lastChild`.
pub(crate) fn node_get_last_child(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let child = with_session(|session| {
        session
            .document
            .node(node)
            .and_then(|node| node.children().last().copied())
    })
    .flatten();
    match child {
        Some(child) => return_value.set(node_object(scope, child).into()),
        None => return_value.set(v8::null(scope).into()),
    }
}
/// Reads `data` of a character node.
pub(crate) fn character_get_data(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let data =
        with_session(|session| dom::character_data(&session.document, node).map(str::to_owned))
            .flatten()
            .unwrap_or_default();
    if let Some(data) = string(scope, &data) {
        return_value.set(data.into());
    }
}
/// Writes `data` of a character node.
pub(crate) fn character_set_data(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    value: Local<'_, Value>,
    arguments: PropertyCallbackArguments<'_>,
    _return_value: ReturnValue<'_, ()>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let text = if value.is_null() {
        String::new()
    } else {
        value.to_rust_string_lossy(scope)
    };
    let observing = super::super::mutation::observing(scope);
    let old = if observing { session_data(node) } else { None };
    match with_session_mut(|session| dom::set_character_data(&mut session.document, node, &text)) {
        Some(Ok(())) => {
            if observing {
                super::super::mutation::announce_character_data(scope, node, old.as_deref());
            }
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}
/// Runs the `__zipSetData` write of a character node.
pub(crate) fn node_set_data(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let text = arguments.get(1).to_rust_string_lossy(scope);
    let observing = super::super::mutation::observing(scope);
    let old = if observing { session_data(node) } else { None };
    match with_session_mut(|session| dom::set_character_data(&mut session.document, node, &text)) {
        Some(Ok(())) => {
            if observing {
                super::super::mutation::announce_character_data(scope, node, old.as_deref());
            }
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}
/// Reads one node property for a JavaScript getter on `Node.prototype`.
pub(crate) fn node_read(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        return;
    };
    match arguments.get(1).to_rust_string_lossy(scope).as_str() {
        "nodeValue" => {
            let value = with_session(|session| {
                dom::character_data(&session.document, node).map(str::to_owned)
            })
            .flatten();
            match value {
                Some(value) => {
                    if let Some(value) = string(scope, &value) {
                        return_value.set(value.into());
                    }
                }
                None => return_value.set(v8::null(scope).into()),
            }
        }
        "parentElement" => {
            let parent =
                with_session(|session| dom::parent_element(&session.document, node)).flatten();
            match parent {
                Some(parent) => return_value.set(node_object(scope, parent).into()),
                None => return_value.set(v8::null(scope).into()),
            }
        }
        "previousSibling" | "nextSibling" => {
            let next = arguments.get(1).to_rust_string_lossy(scope) == "nextSibling";
            let sibling =
                with_session(|session| dom::sibling(&session.document, node, next)).flatten();
            match sibling {
                Some(sibling) => return_value.set(node_object(scope, sibling).into()),
                None => return_value.set(v8::null(scope).into()),
            }
        }
        "textContent" => {
            let kind = with_session(|session| dom::kind(&session.document, node)).flatten();
            if kind == Some(dom::NodeKind::Document) {
                return_value.set(v8::null(scope).into());
                return;
            }
            let text = with_session(|session| dom::text_content(&session.document, node))
                .unwrap_or_default();
            if let Some(text) = string(scope, &text) {
                return_value.set(text.into());
            }
        }
        "isConnected" => {
            let connected =
                with_session(|session| dom::is_connected(&session.document, node)).unwrap_or(false);
            return_value.set(v8::Boolean::new(scope, connected).into());
        }
        _ => {}
    }
}
/// Returns the child at `index`, or null when the index is out of range.
pub(crate) fn child_at(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        return_value.set(v8::null(scope).into());
        return;
    };
    let index = arguments.get(1).number_value(scope).unwrap_or(-1.0);
    let child = if index < 0.0 {
        None
    } else {
        let index = index as usize;
        with_session(|session| {
            session
                .document
                .node(node)
                .and_then(|node| node.children().get(index).copied())
        })
        .flatten()
    };
    match child {
        Some(child) => return_value.set(node_object(scope, child).into()),
        None => return_value.set(v8::null(scope).into()),
    }
}
/// Returns the number of children of a node.
pub(crate) fn child_count(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let count = node_argument(scope, arguments.get(0))
        .and_then(|node| {
            with_session(|session| {
                session
                    .document
                    .node(node)
                    .map(|node| node.children().len())
            })
            .flatten()
        })
        .unwrap_or(0);
    return_value.set(v8::Integer::new(scope, i32::try_from(count).unwrap_or(i32::MAX)).into());
}
/// Creates a `Text`, `Comment` or `DocumentFragment` node for a constructor.
pub(crate) fn construct_node(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let kind = arguments.get(0).to_rust_string_lossy(scope);
    let data_value = arguments.get(1);
    let data = if data_value.is_undefined() {
        String::new()
    } else {
        data_value.to_rust_string_lossy(scope)
    };
    let node = with_session_mut(|session| match kind.as_str() {
        "text" => Some(session.document.create_text(&data)),
        "comment" => Some(session.document.create_comment(&data)),
        "fragment" => Some(dom::create_fragment(&mut session.document)),
        _ => None,
    });
    let Some(Some(node)) = node else {
        throw_type_error(scope, "unknown node constructor");
        return;
    };
    let object = node_object(scope, node);
    if kind == "fragment" {
        install_parent_node(scope, object);
    }
    return_value.set(object.into());
}
