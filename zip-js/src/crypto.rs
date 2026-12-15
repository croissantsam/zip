//! The `crypto` global of a page realm.
//!
//! `crypto.subtle.digest` covers SHA-256, which the fetch cases that check a
//! decoded body use. The digest is computed by the script of the realm, so the
//! page receives an ordinary `ArrayBuffer`.

use crate::ScriptError;
use crate::bindings::{error as script_error, string};

/// The script that installs `crypto` and its `subtle` object.
const CRYPTO: &str = include_str!("crypto.js");

/// Installs the `crypto` global in the current realm.
pub(crate) fn install(scope: &mut v8::PinScope<'_, '_>) -> Result<(), ScriptError> {
    let source =
        string(scope, CRYPTO).ok_or_else(|| script_error("cannot allocate the crypto classes"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| script_error("cannot compile the crypto classes"))?;
    script
        .run(scope)
        .ok_or_else(|| script_error("cannot install the crypto classes"))?;
    Ok(())
}
