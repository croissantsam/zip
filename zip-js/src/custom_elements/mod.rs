//! `customElements`: the registry of the defined custom element names, the
//! upgrade of an element to its custom class, and the connected and
//! disconnected callbacks.
//!
//! The registry holds one definition per name: the constructor, the local name
//! it extends (`extends` of the options, for a customized built-in) and the
//! lifecycle callbacks read from its prototype at `define` time. A registry is
//! the global `customElements`, or an instance of `CustomElementRegistry` that
//! a shadow root takes in its `customElementRegistry` option.
//!
//! An element is a custom element candidate when it is an HTML element whose
//! local name is a valid custom element name, or when it carries an `is`
//! attribute that names a definition. The upgrade sets the prototype of the
//! element to the prototype of the constructor and runs the constructor with
//! the element as `this`: the constructor of the class calls `super()`, and
//! the `HTMLElement` constructor here returns the element that is being
//! upgraded (or a fresh element for `new MyElement()`).
//!
//! The host calls the hooks after a tree write: `__zipPostConnection` walks the
//! new subtree, so a newly connected element upgrades and runs its
//! `connectedCallback`, and the [`disconnect_before`] helper runs the
//! `disconnectedCallback` of a subtree that leaves the document before the
//! write. `moveBefore` calls `__zipCustomElementMoved`, which runs
//! `connectedMoveCallback` or the disconnected/connected pair.

use super::bindings::{error, node_from_object, node_object, set_function, string};
use super::realm;
use super::with_session_mut;
use crate::ScriptError;
use std::cell::Cell;
use v8::{Array, FunctionCallbackArguments, Local, PinScope, ReturnValue, Value};
use zip_dom::NodeId;

/// Whether the realm defined a custom element, or used a custom element
/// registry. A page that does neither skips the hooks.
static ACTIVE: crate::realm_local::RealmLocal<Cell<bool>> =
    crate::realm_local::RealmLocal::new(Default::default);
/// The customized built-in definitions of the realm: name and extended tag.
static DEFINED_BUILTINS: crate::realm_local::RealmLocal<
    std::cell::RefCell<std::collections::HashSet<(String, String)>>,
> = crate::realm_local::RealmLocal::new(Default::default);

/// Reports whether any custom element definition is in use on this thread.
pub(crate) fn active() -> bool {
    ACTIVE.with(|cell| cell.get())
}

/// Clears the flag with the realms of the page.
pub(crate) fn clear() {
    ACTIVE.clear_active();
    DEFINED_BUILTINS.clear_active();
}

/// Upgrades the custom element candidates under `nodes`, even when detached.
pub(crate) fn upgrade_nodes(scope: &mut PinScope<'_, '_>, nodes: &[NodeId]) {
    if !active() || nodes.is_empty() {
        return;
    }
    call_nodes_hook(scope, "__zipCustomElementUpgrade", nodes);
}

/// Reports whether a customized built-in definition extends `local_name`.
pub(crate) fn builtin_defined(name: &str, local_name: &str) -> bool {
    DEFINED_BUILTINS.with(|set| {
        set.borrow()
            .contains(&(name.to_owned(), local_name.to_owned()))
    })
}

/// The registry, the custom element state and the hooks.
const CLASSES: &str = concat!(
    include_str!("js/header.js"),
    include_str!("js/registry.js"),
    include_str!("js/upgrade.js"),
    include_str!("js/element.js"),
    include_str!("js/hooks.js"),
);


/// Runs the creation hook after `document.createElement` or
/// `createElementNS` builds an element: the element takes its options and
/// upgrades at once.
pub(crate) fn created(
    scope: &mut PinScope<'_, '_>,
    element: Local<'_, v8::Object>,
    options: Local<'_, Value>,
    owner: Local<'_, v8::Object>,
    html_namespace: bool,
) {
    if !active() && options.is_null_or_undefined() {
        if html_namespace && let Some(key) = string(scope, "__zipDefaultRegistry") {
            let _ = element.set(scope, key.into(), owner.into());
        }
        return;
    }
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipCustomElementCreated") else {
        return;
    };
    let Some(hook) = global
        .get(scope, key.into())
        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    let _ = hook.call(scope, global.into(), &[element.into(), options]);
}

/// Installs `customElements` into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let source = string(scope, CLASSES)
        .ok_or_else(|| error("cannot allocate the custom element registry"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the custom element registry"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the custom element registry"))?;
    let global = scope.get_current_context().global(scope);
    set_function(scope, global, "__zipCustomCreate", host_create);
    set_function(scope, global, "__zipMarkCustomElements", mark_active);
    set_function(scope, global, "__zipCustomElementDefineNote", define_note);
    Ok(())
}

/// Records a customized built-in definition that the registry created.
fn define_note(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let name = arguments.get(0).to_rust_string_lossy(scope);
    let local_name = arguments.get(1).to_rust_string_lossy(scope);
    DEFINED_BUILTINS.with(|set| {
        set.borrow_mut().insert((name, local_name));
    });
}

/// Marks the custom element hooks active for this page.
fn mark_active(
    _scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    ACTIVE.with(|cell| cell.set(true));
}

/// Creates an element node in the document of the current realm.
///
/// The `HTMLElement` constructor of the module calls this for `new MyElement()`:
/// the element is detached, belongs to the document `document` of the realm and
/// has the prototype the module then sets.
fn host_create(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let local_name = arguments.get(0).to_rust_string_lossy(scope);
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "document") else {
        return;
    };
    let Some(document) = global
        .get(scope, key.into())
        .and_then(|value| value.to_object(scope))
    else {
        return;
    };
    let Some(root) = node_from_object(scope, document) else {
        return;
    };
    let Some(node) = with_session_mut(|session| session.document.create_element(&local_name))
    else {
        return;
    };
    let object = node_object(scope, node);
    if let Some(owner_key) = string(scope, "__zipOwner") {
        let _ = object.set(scope, owner_key.into(), document.into());
    }
    realm::remember_owner_document(node, root);
    return_value.set(object.into());
}

/// Runs the disconnected callbacks of `nodes` before a tree write removes them.
///
/// Called before the write, while the nodes are still connected: a node of a
/// detached tree reports `isConnected` false and does nothing. A move of
/// `moveBefore` sets the suppress flag, so its own hook runs the callbacks.
pub(crate) fn disconnect_before(scope: &mut PinScope<'_, '_>, nodes: &[NodeId]) {
    if !active() {
        return;
    }
    call_nodes_hook(scope, "__zipCustomElementDisconnect", nodes);
}

/// Calls one global hook with an array of node wrappers.
fn call_nodes_hook(scope: &mut PinScope<'_, '_>, name: &str, nodes: &[NodeId]) {
    let Some(hook) = hook(scope, name) else {
        return;
    };
    let array = Array::new(scope, nodes.len() as i32);
    for (index, node) in nodes.iter().enumerate() {
        let object = node_object(scope, *node);
        array.set_index(scope, index as u32, object.into());
    }
    let this = global(scope);
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    hook.call(&try_catch, this.into(), &[array.into()]);
}

/// Returns the global hook function of the module, when it exists.
fn hook<'s>(scope: &mut PinScope<'s, '_>, name: &str) -> Option<v8::Local<'s, v8::Function>> {
    let global = scope.get_current_context().global(scope);
    let key = string(scope, name)?;
    global
        .get(scope, key.into())
        .and_then(|value| v8::Local::<v8::Function>::try_from(value).ok())
}

/// Returns the global object of the current context.
fn global<'s>(scope: &mut PinScope<'s, '_>) -> v8::Local<'s, v8::Object> {
    scope.get_current_context().global(scope)
}
