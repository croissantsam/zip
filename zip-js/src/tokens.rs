//! `DOMTokenList` and `Element.classList`.
//!
//! The feature-module contract is in [`super`]. The list is a `Proxy` over a
//! plain object: every read splits the attribute value again, so the list stays
//! live, and one list is cached per element. The attribute is read and written
//! with `getAttribute` and `setAttribute`, so a `classList` change announces
//! itself to `MutationObserver` like any other attribute write.

use crate::ScriptError;
use v8::{Local, Object, PinScope};

/// The JavaScript class, the live proxy and the token-list getters.
const CLASSES: &str = include_str!("tokens/classes.js");

/// Installs the `DOMTokenList` class and the `classList` getter.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let error = || ScriptError {
        name: "Error".to_owned(),
        message: "cannot install the token list class".to_owned(),
    };
    let source = v8::String::new(scope, CLASSES).ok_or_else(error)?;
    let script = v8::Script::compile(scope, source, None).ok_or_else(error)?;
    script.run(scope).ok_or_else(error)?;
    Ok(())
}

/// Adds nothing to `document`: `DOMTokenList` is reached through `classList`.
pub(crate) fn install_document(_scope: &mut PinScope<'_, '_>, _document: Local<'_, Object>) {}
