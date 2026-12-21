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

use crate::ScriptError;
use v8::PinScope;

/// Installs `Observable`, `Subscriber` and `EventTarget.when` in the realm.
///
/// The caller runs this after [`super::events`] and [`super::abort`], because
/// the source reads `globalThis.EventTarget` and `globalThis.AbortSignal`.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/observable/observable.js")
}
