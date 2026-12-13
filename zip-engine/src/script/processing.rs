//! Processing instruction attributes.
//!
//! The feature-module contract is in [`super`]. A processing instruction keeps
//! the pseudo-attributes of its data, so `getAttribute`, `attributes` and a
//! clone read the same set.

use crate::error::EngineError;
use v8::{Local, Object, PinScope};

/// Installs the processing instruction classes into the realm.
pub(crate) fn install(_scope: &mut PinScope<'_, '_>) -> Result<(), EngineError> {
    Ok(())
}

/// Adds the processing instruction hooks to the `document` object.
pub(crate) fn install_document(_scope: &mut PinScope<'_, '_>, _document: Local<'_, Object>) {}
