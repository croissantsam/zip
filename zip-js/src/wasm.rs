//! The WebAssembly streaming functions of a page realm.
//!
//! V8 provides the `WebAssembly` namespace but leaves `compileStreaming`
//! and `instantiateStreaming` to the host, because they read a fetched
//! `Response`. The script of this module installs them over the fetch
//! surface, in the page, frame and worker realms, after `net`.

use crate::ScriptError;

/// Installs `WebAssembly.compileStreaming` and `instantiateStreaming`.
pub(crate) fn install(scope: &mut v8::PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/wasm.js")
}
