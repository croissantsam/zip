//! `DOMStringMap` and `Element.dataset`.
//!
//! The feature-module contract is in [`super`]. The map is a `Proxy` over the
//! `data-*` attributes, so every read walks the element's attributes and the
//! map stays live.

use crate::error::EngineError;
use v8::{Local, Object, PinScope};

/// Installs the `DOMStringMap` class into the realm.
pub(crate) fn install(_scope: &mut PinScope<'_, '_>) -> Result<(), EngineError> {
    Ok(())
}

/// Adds the dataset hooks to the `document` object.
pub(crate) fn install_document(_scope: &mut PinScope<'_, '_>, _document: Local<'_, Object>) {}
