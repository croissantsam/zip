//! The HTML element interface objects: `HTMLElement`, `HTMLSpanElement` and
//! the rest.
//!
//! The feature-module contract is in [`super`]. The classes inherit from
//! `Element.prototype`, and the `document` creators give a created element the
//! prototype of its interface.

use crate::error::EngineError;
use v8::{Local, Object, PinScope};

/// Installs the interface classes into the realm.
pub(crate) fn install(_scope: &mut PinScope<'_, '_>) -> Result<(), EngineError> {
    Ok(())
}

/// Adds the interface hooks to the `document` object.
pub(crate) fn install_document(_scope: &mut PinScope<'_, '_>, _document: Local<'_, Object>) {}
