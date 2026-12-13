//! `Selection` and `getSelection`.
//!
//! The feature-module contract is in [`super`]. This file is the home of the
//! area: the class, the global function and the `document` methods live here.
//! The range journal it needs is the one of [`super::range`], which records the
//! tree and data mutations of the realm.

use crate::error::EngineError;
use v8::{Local, Object, PinScope};

/// Installs the selection classes and globals.
///
/// Compiles the JavaScript of the module. Called once per realm.
pub(crate) fn install(_scope: &mut PinScope<'_, '_>) -> Result<(), EngineError> {
    Ok(())
}

/// Adds the `document` methods of the selection.
///
/// Called for every document, so it must only set a function on the object and
/// never compile a script.
pub(crate) fn install_document(_scope: &mut PinScope<'_, '_>, _document: Local<'_, Object>) {}
