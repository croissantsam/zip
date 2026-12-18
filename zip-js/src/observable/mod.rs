//! `Observable`, `Subscriber` and `EventTarget.when`.
//!
//! The feature-module contract is in [`super`]. The interface follows the WICG
//! Observable proposal, and its case files under `dom/observable/tentative`
//! decide the behavior.
//!
//! One `Observable` holds its subscribe callback. One `Subscriber` holds the
//! observer, the internal observers, the teardown callbacks and its own
//! `AbortController`. Closing a subscription marks the subscriber inactive,
//! aborts the controller (which fires the `abort` event and closes every
//! subscription that used its signal) and then runs the teardowns in reverse
//! insertion order. That order is what the case files assert.
//!
//! The module runs after [`super::events`] and [`super::abort`], because a
//! subscriber signal is an `AbortSignal` and `EventTarget.when` patches the
//! `EventTarget` prototype.

use super::bindings::error;
use crate::ScriptError;
use v8::PinScope;

/// The classes, their state and the operators.
const OBSERVABLE: &str = concat!(
    "\n",
    include_str!("js/state.js"),
    include_str!("js/subscriber.js"),
    include_str!("js/observable.js"),
    include_str!("js/operators.js"),
    include_str!("js/consumers.js"),
    include_str!("js/higher.js")
);

/// Installs `Observable`, `Subscriber` and `EventTarget.when` in the realm.
///
/// The caller runs this after [`super::events`] and [`super::abort`], because
/// the source reads `globalThis.EventTarget` and `globalThis.AbortSignal`.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let source = v8::String::new(scope, OBSERVABLE)
        .ok_or_else(|| error("cannot allocate the observable classes"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the observable classes"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the observable classes"))?;
    Ok(())
}
