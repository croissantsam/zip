//! The `crypto` global of a page realm.
//!
//! `crypto.subtle.digest` covers SHA-256, which the fetch cases that check a
//! decoded body use. The digest is computed by the script of the realm, so the
//! page receives an ordinary `ArrayBuffer`.

use crate::ScriptError;

/// Installs the `crypto` global in the current realm.
pub(crate) fn install(scope: &mut v8::PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/crypto.js")
}
