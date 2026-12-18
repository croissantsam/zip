//! The DOM event system exposed to page scripts.
//!
//! `Event`, `CustomEvent` and `EventTarget` live in JavaScript over the
//! existing wrappers. A wrapper carries a stable `__node` identifier, so every
//! wrapper of one node shares one listener list, and `document` is a target of
//! its own. Dispatch walks the parent chain through the `parentNode` binding,
//! so bubbling needs no host callback per hop and the document stays private.

use crate::ScriptError;
use std::cell::RefCell;
use v8::{FunctionCallbackArguments, Global, Local, Object, PinScope, ReturnValue, Value};

/// The source of the event classes, installed once per realm.
///
/// Listeners are called through the JavaScript `call`, so a listener keeps the
/// target's wrapper as `this`. A listener that throws is reported as zero
/// effect: the dispatch continues with the next listener.
const EVENTS: &str = concat!(
    include_str!("js/listeners.js"),
    include_str!("js/dispatch.js"),
    include_str!("js/file-reader.js"),
    include_str!("js/event-classes.js"),
    include_str!("js/input-events.js"),
    include_str!("js/messages.js"),
    include_str!("js/target-globals.js"),
    include_str!("js/handlers.js"),
    include_str!("js/network.js"),
);

/// Installs the event classes and makes `document` an event target.
///
/// The caller runs this after it installs the DOM classes and the `document`
/// global, because the source reads `globalThis.document` and
/// `globalThis.__zipPrototypes`.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let source =
        v8::String::new(scope, EVENTS).ok_or_else(|| error("cannot allocate the event classes"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the event classes"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the event classes"))?;
    let global = scope.get_current_context().global(scope);
    let installer = v8::String::new(scope, "globalThis.__zipCSPInstallViolationEvent();")
        .ok_or_else(|| error("cannot allocate the violation event hook"))?;
    v8::Script::compile(scope, installer, None)
        .and_then(|script| script.run(scope))
        .ok_or_else(|| error("cannot install the violation event class"))?;
    crate::bindings::set_function(scope, global, "__zipRealmGlobalOf", realm_global_of);
    crate::bindings::set_function(
        scope,
        global,
        "__zipEnteredRealmGlobal",
        entered_realm_global,
    );
    crate::bindings::set_function(scope, global, "__zipPushRealmGlobal", push_realm_global);
    crate::bindings::set_function(scope, global, "__zipPopRealmGlobal", pop_realm_global);
    crate::bindings::set_function(
        scope,
        global,
        "__zipPerformMicrotaskCheckpoint",
        perform_microtask_checkpoint,
    );
    Ok(())
}

/// Runs the microtask checkpoint of the isolate.
///
/// A listener callback runs its microtasks before the dispatch clears the
/// current event, as a browser's clean-up after a callback does.
fn perform_microtask_checkpoint(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    scope.perform_microtask_checkpoint();
}

/// Returns the global of the realm that entered the current call.
///
/// A host function of one realm called by a script of another realm reads the
/// context V8 entered through the C++ API, which is the caller's realm.
fn entered_realm_global(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let mut active: Option<Local<'_, Object>> = None;
    CURRENT_REALMS.with(|stack| {
        if let Some(handle) = stack.borrow().last() {
            active = Some(Local::new(scope, handle));
        }
    });
    if let Some(global) = active {
        return_value.set(global.into());
        return;
    }
    let context = scope.get_entered_or_microtask_context();
    let global = context.global(scope);
    return_value.set(global.into());
}

thread_local! {
    static CURRENT_REALMS: RefCell<Vec<Global<Object>>> = const { RefCell::new(Vec::new()) };
}

/// Releases the call-realm stack of the thread.
///
/// The handles belong to the isolate of the realm that closes. A callback that
/// never reached its pop leaves its handle here, and a later realm on the same
/// thread would read a handle of a disposed isolate.
pub(crate) fn clear_current_realms() {
    CURRENT_REALMS.with(|stack| stack.borrow_mut().clear());
}

/// Pushes the realm of a running callback onto the call-realm stack.
fn push_realm_global(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(global) = arguments.get(0).to_object(scope) else {
        return;
    };
    let handle = Global::new(scope, global);
    CURRENT_REALMS.with(|stack| stack.borrow_mut().push(handle));
}

/// Pops the realm of a callback that returned or threw.
fn pop_realm_global(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let popped = CURRENT_REALMS.with(|stack| stack.borrow_mut().pop());
    if let Some(handle) = popped {
        let _local = Local::new(scope, &handle);
    }
}

/// Returns the global object of the realm that made `value`.
///
/// A revoked proxy refuses property reads, so its realm is read from the V8
/// creation context instead of its `constructor` chain.
fn realm_global_of(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(context) = arguments
        .get(0)
        .to_object(scope)
        .and_then(|object| object.get_creation_context(scope))
    else {
        return;
    };
    let global = context.global(scope);
    return_value.set(global.into());
}

/// Builds a typed error for a host binding failure.
fn error(message: &str) -> ScriptError {
    ScriptError {
        name: "Error".to_owned(),
        message: message.to_owned(),
    }
}
