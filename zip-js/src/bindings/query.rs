//! The selector queries over a node wrapper.
//!
//! See `super` for the feature-module contract.

use super::super::with_session;
use super::support::*;
use super::wrapper::*;
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};
/// Runs a selector query for one node.
pub(crate) fn node_query_selector(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let selector = arguments.get(1).to_rust_string_lossy(scope);
    let found =
        with_session(|session| zip_style::query_selector(&session.document, node, &selector));
    match found {
        Some(Ok(Some(found))) => return_value.set(node_object(scope, found).into()),
        Some(Ok(None)) => return_value.set(v8::null(scope).into()),
        Some(Err(error)) => throw_syntax_error(scope, &error),
        None => {}
    }
}
/// Runs a selector query for one node and returns every match.
pub(crate) fn node_query_all(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let selector = arguments.get(1).to_rust_string_lossy(scope);
    let found =
        with_session(|session| zip_style::query_selector_all(&session.document, node, &selector));
    match found {
        Some(Ok(nodes)) => {
            let array = v8::Array::new(scope, nodes.len() as i32);
            for (index, child) in nodes.iter().enumerate() {
                let object = node_object(scope, *child);
                array.set_index(scope, index as u32, object.into());
            }
            return_value.set(array.into());
        }
        Some(Err(error)) => throw_syntax_error(scope, &error),
        None => {}
    }
}
/// Runs `matches` for one node.
pub(crate) fn node_matches(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let selector = arguments.get(1).to_rust_string_lossy(scope);
    match with_session(|session| zip_style::matches(&session.document, node, &selector)) {
        Some(Ok(found)) => return_value.set(v8::Boolean::new(scope, found).into()),
        Some(Err(error)) => throw_syntax_error(scope, &error),
        None => {}
    }
}
/// Runs `closest` for one node.
pub(crate) fn node_closest(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let selector = arguments.get(1).to_rust_string_lossy(scope);
    let found = with_session(|session| zip_style::closest(&session.document, node, &selector));
    match found {
        Some(Ok(Some(found))) => return_value.set(node_object(scope, found).into()),
        Some(Ok(None)) => return_value.set(v8::null(scope).into()),
        Some(Err(error)) => throw_syntax_error(scope, &error),
        None => {}
    }
}
/// Turns a selector failure into a JavaScript `SyntaxError`.
pub(crate) fn throw_syntax_error(scope: &PinScope<'_, '_>, error: &zip_style::SelectorError) {
    throw_dom_exception(scope, "SyntaxError", &error.to_string());
}
