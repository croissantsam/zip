//! The tree writes of `Node.prototype`: insert, remove, replace and clone.
//!
//! See `super` for the feature-module contract.

use super::super::dom;
use super::super::{with_session, with_session_mut};
use super::support::*;
use super::wrapper::*;
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};
/// Runs `appendChild`.
pub(crate) fn node_append_child(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(parent) = node_from_object(scope, arguments.this()) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let Some(child) = node_argument(scope, arguments.get(0)) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let observing = super::super::mutation::observing(scope);
    let added = if observing {
        inserted_nodes(child)
    } else {
        Vec::new()
    };
    let previous = if observing {
        session_siblings(child).0
    } else {
        None
    };
    match with_session_mut(|session| dom::insert_before(&mut session.document, parent, child, None))
    {
        Some(Ok(())) => {
            if observing {
                super::super::mutation::announce_child_list(
                    scope,
                    parent,
                    &added,
                    &[],
                    previous,
                    None,
                );
            }
            return_value.set(node_object(scope, child).into());
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}
/// Runs `removeChild`.
pub(crate) fn node_remove_child(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(parent) = node_from_object(scope, arguments.this()) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let Some(child) = node_argument(scope, arguments.get(0)) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let observing = super::super::mutation::observing(scope);
    let (previous, next) = if observing {
        session_siblings(child)
    } else {
        (None, None)
    };
    match with_session_mut(|session| session.document.remove_child(parent, child)) {
        Some(Ok(())) => {
            if observing {
                super::super::mutation::announce_child_list(
                    scope,
                    parent,
                    &[],
                    &[child],
                    previous,
                    next,
                );
            }
            return_value.set(node_object(scope, child).into());
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}
/// Runs `insertBefore`.
pub(crate) fn node_insert_before(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(parent) = node_from_object(scope, arguments.this()) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let Some(child) = node_argument(scope, arguments.get(0)) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let reference_value = arguments.get(1);
    let reference = if reference_value.is_null_or_undefined() {
        None
    } else {
        match node_argument(scope, reference_value) {
            Some(node) => Some(node),
            None => {
                throw_type_error(scope, "not a DOM node");
                return;
            }
        }
    };
    let observing = super::super::mutation::observing(scope);
    let added = if observing {
        inserted_nodes(child)
    } else {
        Vec::new()
    };
    let previous = if observing {
        session_siblings(child).0
    } else {
        None
    };
    match with_session_mut(|session| {
        dom::insert_before(&mut session.document, parent, child, reference)
    }) {
        Some(Ok(())) => {
            if observing {
                super::super::mutation::announce_child_list(
                    scope,
                    parent,
                    &added,
                    &[],
                    previous,
                    reference,
                );
            }
            return_value.set(node_object(scope, child).into());
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}
/// Runs `remove`.
pub(crate) fn node_remove(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.this()) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let observing = super::super::mutation::observing(scope);
    let removed = if observing {
        with_session(|session| session.document.node(node).and_then(|node| node.parent())).flatten()
    } else {
        None
    };
    let (previous, next) = if observing {
        session_siblings(node)
    } else {
        (None, None)
    };
    match with_session_mut(|session| dom::remove(&mut session.document, node)) {
        Some(Ok(())) => {
            if let Some(parent) = removed {
                super::super::mutation::announce_child_list(
                    scope,
                    parent,
                    &[],
                    &[node],
                    previous,
                    next,
                );
            }
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}
/// Runs `cloneNode`.
pub(crate) fn node_clone(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.this()) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let deep = arguments.get(0).boolean_value(scope);
    match with_session_mut(|session| dom::clone_node(&mut session.document, node, deep)) {
        Some(Ok(clone)) => return_value.set(node_object(scope, clone).into()),
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}
/// Runs `contains`.
pub(crate) fn node_contains(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.this()) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let found = match node_argument(scope, arguments.get(0)) {
        Some(other) => {
            with_session(|session| dom::contains(&session.document, node, other)).unwrap_or(false)
        }
        None => false,
    };
    return_value.set(v8::Boolean::new(scope, found).into());
}
/// Runs `isSameNode`.
pub(crate) fn node_is_same(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.this()) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let same = node_argument(scope, arguments.get(0)) == Some(node);
    return_value.set(v8::Boolean::new(scope, same).into());
}
/// Runs `replaceChild`.
pub(crate) fn node_replace_child(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(parent) = node_from_object(scope, arguments.this()) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let Some(new_child) = node_argument(scope, arguments.get(0)) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let Some(old_child) = node_argument(scope, arguments.get(1)) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let observing = super::super::mutation::observing(scope);
    let added = if observing {
        inserted_nodes(new_child)
    } else {
        Vec::new()
    };
    let (previous, next) = if observing {
        session_siblings(old_child)
    } else {
        (None, None)
    };
    match with_session_mut(|session| {
        dom::replace_child(&mut session.document, parent, new_child, old_child)
    }) {
        Some(Ok(())) => {
            if observing {
                super::super::mutation::announce_child_list(
                    scope,
                    parent,
                    &added,
                    &[old_child],
                    previous,
                    next,
                );
            }
            return_value.set(node_object(scope, old_child).into());
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}
