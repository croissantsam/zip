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
use crate::ScriptError;
use v8::{
    FunctionCallbackArguments, Local, Name, PinScope, PropertyCallbackArguments, ReturnValue, Value,
};
/// Adds the tree methods that every node wrapper shares to `Node.prototype`.
pub(crate) fn install_node_methods(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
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
    set_function(scope, global, "__zipSetTextContent", node_set_text_content);
    set_function(scope, global, "__zipReplaceAll", node_replace_all);
    set_function(scope, global, "__zipWholeText", node_whole_text);
    set_function(scope, global, "__zipQuerySelector", node_query_selector);
    set_function(scope, global, "__zipQueryAll", node_query_all);
    set_function(scope, global, "__zipMatches", node_matches);
    set_function(scope, global, "__zipClosest", node_closest);
    set_function(scope, global, "__zipChildAt", child_at);
    set_function(scope, global, "__zipChildCount", child_count);
    set_function(scope, global, "__zipInnerHTML", inner_html);
    set_function(scope, global, "__zipSetInnerHTML", set_inner_html);
    set_function(scope, global, "__zipConstructNode", construct_node);
    install_text_surface(scope)?;
    Ok(())
}

/// The JavaScript of the `textContent` setter and of `Text.wholeText`.
///
/// The accessors stay in JavaScript because a V8 accessor callback sees only
/// the object that holds the accessor, and `textContent` lives on
/// `Node.prototype`, above the receiver it must read. The getter of
/// `textContent` is the one `classes.js` installed, which already reads the
/// receiver; this adds the setter next to it.
const TEXT_SURFACE: &str = r#"
(function () {
  'use strict';

  var descriptor = Object.getOwnPropertyDescriptor(Node.prototype, 'textContent');
  Object.defineProperty(Node.prototype, 'textContent', {
    get: descriptor.get,
    set: function (value) {
      globalThis.__zipSetTextContent(this, value === null ? null : String(value));
    },
    configurable: true
  });

  // A suite case reads `insertBefore.length` to decide how many arguments to
  // pass, so the tree methods must report their WebIDL arity. `frame` wraps the
  // tree methods of an element and of a fragment, so the wrapper needs the
  // number too.
  var holders = [Node.prototype, Element.prototype, DocumentFragment.prototype];
  [['appendChild', 1], ['removeChild', 1], ['insertBefore', 2], ['replaceChild', 2]]
    .forEach(function (pair) {
      holders.forEach(function (holder) {
        var method = holder[pair[0]];
        if (typeof method === 'function') {
          Object.defineProperty(method, 'length', {
            value: pair[1], configurable: true
          });
        }
      });
    });

  var prototypes = globalThis.__zipPrototypes;
  var text = prototypes === undefined ? undefined : prototypes.text;
  if (text !== undefined) {
    Object.defineProperty(text, 'wholeText', {
      get: function () { return globalThis.__zipWholeText(this); },
      configurable: true
    });
  }
})();
"#;

/// Compiles the `textContent` setter and the `wholeText` getter.
fn install_text_surface(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let source =
        string(scope, TEXT_SURFACE).ok_or_else(|| error("cannot allocate the text surface"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the text surface"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the text surface"))?;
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
            tag_name(&session.document, node)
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
        "textContent" => read_text_content(scope, node, &mut return_value),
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

/// Reads `textContent` of any node kind.
///
/// A character data node reads its own data, a document and a doctype read
/// null, and an element or a fragment joins the text of the text nodes below
/// it. The DOM standard leaves comments and processing instructions out of
/// that join.
fn read_text_content(
    scope: &PinScope<'_, '_>,
    node: zip_dom::NodeId,
    return_value: &mut ReturnValue<'_, Value>,
) {
    let read = with_session(|session| {
        let document = &session.document;
        match dom::kind(document, node)? {
            dom::NodeKind::Document | dom::NodeKind::Doctype => None,
            dom::NodeKind::Text | dom::NodeKind::Comment | dom::NodeKind::ProcessingInstruction => {
                Some(dom::character_data(document, node).unwrap_or("").to_owned())
            }
            _ => Some(dom::text_content(document, node)),
        }
    })
    .flatten();
    match read.and_then(|text| string(scope, &text)) {
        Some(text) => return_value.set(text.into()),
        None => return_value.set(v8::null(scope).into()),
    }
}

/// Runs `__zipSetTextContent`: the `textContent` setter.
///
/// A character data node takes the new data. A container drops its children
/// and keeps one text node, unless the value is null or empty, which leaves no
/// child. A document and a doctype ignore the write, as the DOM standard says.
/// The write queues one mutation record: one `characterData` record for the
/// data, or one `childList` record that names both the removed children and
/// the new text node.
pub(crate) fn node_set_text_content(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = arguments
        .get(0)
        .to_object(scope)
        .and_then(|object| node_from_object(scope, object))
    else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let value = arguments.get(1);
    let text = if value.is_null() {
        None
    } else {
        Some(value.to_rust_string_lossy(scope))
    };
    let observing = super::super::mutation::observing(scope);
    let kind = with_session(|session| dom::kind(&session.document, node)).flatten();
    let old_data = if observing {
        with_session(|session| dom::character_data(&session.document, node).map(str::to_owned))
            .flatten()
    } else {
        None
    };
    let removed: Vec<zip_dom::NodeId> = if observing {
        with_session(|session| {
            session
                .document
                .node(node)
                .map(|node| node.children().to_vec())
        })
        .flatten()
        .unwrap_or_default()
    } else {
        Vec::new()
    };
    let mut added: Vec<zip_dom::NodeId> = Vec::new();
    let result = with_session_mut(|session| {
        let document = &mut session.document;
        match dom::kind(document, node) {
            Some(dom::NodeKind::Document | dom::NodeKind::Doctype) => Ok(()),
            Some(
                dom::NodeKind::Text | dom::NodeKind::Comment | dom::NodeKind::ProcessingInstruction,
            ) => dom::set_character_data(document, node, text.as_deref().unwrap_or("")),
            _ => {
                let children: Vec<zip_dom::NodeId> = document
                    .node(node)
                    .map(|node| node.children().to_vec())
                    .unwrap_or_default();
                for child in children {
                    document.remove_child(node, child)?;
                }
                match text {
                    Some(text) if !text.is_empty() => {
                        let child = document.create_text(&text);
                        dom::insert_before(document, node, child, None).map(|()| added.push(child))
                    }
                    _ => Ok(()),
                }
            }
        }
    });
    match result {
        Some(Ok(())) => {
            if observing {
                announce_text_content(scope, node, kind, old_data.as_deref(), &added, &removed);
            }
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}

/// Queues the mutation record of a `textContent` write.
///
/// A character data write queues nothing when the data does not change, and a
/// container queues nothing when it loses no child and gains no text.
fn announce_text_content(
    scope: &mut PinScope<'_, '_>,
    node: zip_dom::NodeId,
    kind: Option<dom::NodeKind>,
    old_data: Option<&str>,
    added: &[zip_dom::NodeId],
    removed: &[zip_dom::NodeId],
) {
    match kind {
        Some(
            dom::NodeKind::Text | dom::NodeKind::Comment | dom::NodeKind::ProcessingInstruction,
        ) => {
            let data = with_session(|session| {
                dom::character_data(&session.document, node).map(str::to_owned)
            })
            .flatten();
            if data.as_deref() != old_data {
                super::super::mutation::announce_character_data(scope, node, old_data);
            }
        }
        Some(_) if !removed.is_empty() || !added.is_empty() => {
            super::super::mutation::announce_child_list(scope, node, added, removed, None, None);
        }
        _ => {}
    }
}

/// Runs `__zipWholeText`: the data of this text node and of every text node
/// next to it, joined in document order.
pub(crate) fn node_whole_text(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = arguments
        .get(0)
        .to_object(scope)
        .and_then(|object| node_from_object(scope, object))
    else {
        return;
    };
    let text = with_session(|session| {
        let document = &session.document;
        let mut before: Vec<String> = Vec::new();
        let mut cursor = dom::sibling(document, node, false);
        while let Some(current) = cursor {
            if dom::kind(document, current) != Some(dom::NodeKind::Text) {
                break;
            }
            before.push(
                dom::character_data(document, current)
                    .unwrap_or("")
                    .to_owned(),
            );
            cursor = dom::sibling(document, current, false);
        }
        before.reverse();
        let mut after = String::new();
        let mut cursor = dom::sibling(document, node, true);
        while let Some(current) = cursor {
            if dom::kind(document, current) != Some(dom::NodeKind::Text) {
                break;
            }
            after.push_str(dom::character_data(document, current).unwrap_or(""));
            cursor = dom::sibling(document, current, true);
        }
        let mut text = before.concat();
        text.push_str(dom::character_data(document, node).unwrap_or(""));
        text.push_str(&after);
        text
    })
    .unwrap_or_default();
    if let Some(text) = string(scope, &text) {
        return_value.set(text.into());
    }
}
