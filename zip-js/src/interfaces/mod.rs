//! The HTML element interface objects: `HTMLElement`, `HTMLSpanElement` and
//! the rest.
//!
//! The feature-module contract is in [`super`]. The classes inherit from
//! `Element.prototype`, and the `document` creators give a created element the
//! prototype of its interface.
//!
//! The interface of an element follows its namespace and its local name, not
//! its case: `createElementNS(HTML, "SPAN")` keeps the local name `SPAN` and
//! gets `HTMLUnknownElement`, while `createElement("SPAN")` lowers the name
//! first and gets `HTMLSpanElement`. An element outside the XHTML namespace
//! keeps `Element.prototype`.
//!
//! The parser builds its elements before any script runs, so a parsed element
//! keeps `Element.prototype`. Only the two creators give an interface.

use super::bindings::{node_object, set_getter, string};
use crate::ScriptError;
use v8::{Function, Local, Name, Object, PinScope, PropertyCallbackArguments, ReturnValue, Value};
use zip_dom::NodeId;

mod inner_text;
mod reflect;

/// The interface objects, their tag map and the two creator wrappers.
const CLASSES: &str = concat!(
    include_str!("js/helpers.js"),
    include_str!("js/selection.js"),
    include_str!("js/interfaces.js"),
    include_str!("js/focus.js"),
    include_str!("js/selectors.js"),
    include_str!("js/activation/state.js"),
    include_str!("js/activation/actions.js"),
    include_str!("js/activation/links.js"),
    include_str!("js/activation/clicks.js"),
    include_str!("js/forms.js"),
    include_str!("js/controls.js"),
    include_str!("js/tables.js"),
    include_str!("js/elements.js"),
    include_str!("js/validation/attributes.js"),
    include_str!("js/validation/constraints.js"),
    include_str!("js/validation/validity.js"),
    include_str!("js/validation/patterns.js"),
    include_str!("js/validation/values.js"),
    include_str!("js/validation/stepping.js"),
    include_str!("js/validation/api.js"),
    include_str!("js/dialog/details.js"),
    include_str!("js/dialog/dialog-state.js"),
    include_str!("js/dialog/dialog-reflection.js"),
    include_str!("js/dialog/dialog-methods.js"),
    include_str!("js/dialog/dialog-hooks.js"),
);

/// Installs the interface classes into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let error = || ScriptError {
        name: "Error".to_owned(),
        message: "cannot install the HTML interface classes".to_owned(),
    };
    let source = v8::String::new(scope, CLASSES).ok_or_else(error)?;
    let script = v8::Script::compile(scope, source, None).ok_or_else(error)?;
    script.run(scope).ok_or_else(error)?;
    reflect::install(scope)?;
    inner_text::install(scope)?;
    Ok(())
}

/// Reads `document.activeElement`.
///
/// The focus lives in the JavaScript of the module, so this getter asks
/// `__zipActiveElement` for the element of the document it was read from.
fn document_get_active_element(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let holder = arguments.holder();
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipActiveElement") else {
        return;
    };
    let Some(function) = global.get(scope, key.into()) else {
        return;
    };
    if !function.is_function() {
        return;
    }
    let function = function.cast::<Function>();
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    if let Some(value) = function.call(&try_catch, global.into(), &[holder.into()]) {
        return_value.set(value);
    }
}

/// Gives the two `document` creators the interface of the element they make.
pub(crate) fn install_document(scope: &mut PinScope<'_, '_>, document: Local<'_, Object>) {
    set_getter(
        scope,
        document,
        "activeElement",
        document_get_active_element,
    );
    reflect::install_document(scope, document);
    let global = scope.get_current_context().global(scope);
    let Some(key) = v8::String::new(scope, "__zipAdoptInterfaces") else {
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
    function.call(&try_catch, global.into(), &[document.into()]);
}

/// Calls one JavaScript hook with two node arguments.
fn call_clone_hook(scope: &mut PinScope<'_, '_>, name: &str, source: NodeId, copy: NodeId) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, name) else {
        return;
    };
    let Some(hook) = global
        .get(scope, key.into())
        .and_then(|value| Local::<Function>::try_from(value).ok())
    else {
        return;
    };
    let source = node_object(scope, source);
    let copy = node_object(scope, copy);
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = hook.call(&try_catch, global.into(), &[source.into(), copy.into()]);
}

/// Copies form-control state from a node to its clone.
pub(crate) fn copy_clone_state(scope: &mut PinScope<'_, '_>, source: NodeId, copy: NodeId) {
    call_clone_hook(scope, "__zipCopyCloneState", source, copy);
    call_clone_hook(scope, "__zipCopyNonce", source, copy);
}

/// Tells the details element hook that a node was inserted or moved.
pub(crate) fn details_inserted(scope: &mut PinScope<'_, '_>, node: NodeId) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipDetailsInserted") else {
        return;
    };
    let Some(hook) = global
        .get(scope, key.into())
        .and_then(|value| Local::<Function>::try_from(value).ok())
    else {
        return;
    };
    let object = node_object(scope, node);
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = hook.call(&try_catch, global.into(), &[object.into()]);
}

/// Tells the form-control state hook that an attribute changed.
/// Tells the form-control state hook that a node was inserted or moved.
pub(crate) fn form_inserted(scope: &mut PinScope<'_, '_>, node: NodeId) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipFormOwnerReset") else {
        return;
    };
    let Some(hook) = global
        .get(scope, key.into())
        .and_then(|value| Local::<Function>::try_from(value).ok())
    else {
        return;
    };
    let object = node_object(scope, node);
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = hook.call(&try_catch, global.into(), &[object.into()]);
}

/// Tells the form-control state hook that a subtree moved or left the tree.
pub(crate) fn form_tree_changed(scope: &mut PinScope<'_, '_>, node: NodeId) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipFormTreeChanged") else {
        return;
    };
    let Some(hook) = global
        .get(scope, key.into())
        .and_then(|value| Local::<Function>::try_from(value).ok())
    else {
        return;
    };
    let object = node_object(scope, node);
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = hook.call(&try_catch, global.into(), &[object.into()]);
}

/// Tells the form-control state hook that an attribute changed.
pub(crate) fn document_installed(scope: &mut PinScope<'_, '_>) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipDialogDocumentReady") else {
        return;
    };
    let Some(hook) = global
        .get(scope, key.into())
        .and_then(|value| Local::<Function>::try_from(value).ok())
    else {
        return;
    };
    let Some(document_key) = string(scope, "document") else {
        return;
    };
    let Some(document) = global.get(scope, document_key.into()) else {
        return;
    };
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = hook.call(&try_catch, global.into(), &[document]);
}

/// Tells the form-control state hook that an attribute changed.
pub(crate) fn form_control_attribute_changed(
    scope: &mut PinScope<'_, '_>,
    node: NodeId,
    name: &str,
) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipFormControlAttributeChanged") else {
        return;
    };
    let Some(hook) = global
        .get(scope, key.into())
        .and_then(|value| Local::<Function>::try_from(value).ok())
    else {
        return;
    };
    let Some(name) = string(scope, name) else {
        return;
    };
    let object = node_object(scope, node);
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = hook.call(&try_catch, global.into(), &[object.into(), name.into()]);
}
