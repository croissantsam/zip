//! The WebAssembly streaming functions of a page realm.
//!
//! V8 provides the `WebAssembly` namespace but leaves `compileStreaming`
//! and `instantiateStreaming` to the host, because they read a fetched
//! `Response`. The script of this module installs them over the fetch
//! surface, in the page, frame and worker realms, after `net`.

use crate::ScriptError;
use crate::bindings::{error as script_error, string};

/// The script that installs the streaming functions on `WebAssembly`.
const WASM: &str = include_str!("wasm.js");

/// Installs `WebAssembly.compileStreaming` and `instantiateStreaming`.
pub(crate) fn install(scope: &mut v8::PinScope<'_, '_>) -> Result<(), ScriptError> {
    let source =
        string(scope, WASM).ok_or_else(|| script_error("cannot allocate the wasm classes"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| script_error("cannot compile the wasm classes"))?;
    script
        .run(scope)
        .ok_or_else(|| script_error("cannot install the wasm classes"))?;
    Ok(())
}
