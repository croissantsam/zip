//! The `crypto` global of a page realm.
//!
//! `crypto.subtle.digest` covers SHA-256, which the fetch cases that check a
//! decoded body use. The digest is computed by the script of the realm, so the
//! page receives an ordinary `ArrayBuffer`.

use crate::ScriptError;

/// Registers the `crypto` global for lazy loading.
///
/// A read of `crypto` runs [`install`] the first time.
pub(crate) fn install_lazy(scope: &mut v8::PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::register_lazy(scope, &["crypto"], install);
    Ok(())
}

/// Installs the `crypto` global in the current realm.
pub(crate) fn install(scope: &mut v8::PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/crypto.js")
}
