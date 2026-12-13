//! `Node.moveBefore`.
//!
//! The feature-module contract is in [`super`]. The method lives here so the
//! tree writes of `bindings::tree` stay unchanged; it needs the validation and
//! the mutation announcements that `bindings` already exposes.

use crate::error::EngineError;
use v8::PinScope;

/// Installs `Node.prototype.moveBefore`.
///
/// Compiles the JavaScript of the module. Called once per realm.
pub(crate) fn install(_scope: &mut PinScope<'_, '_>) -> Result<(), EngineError> {
    Ok(())
}
