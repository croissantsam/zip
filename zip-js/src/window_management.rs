//! The Window Management API surface: `Screen.isExtended`, `getScreenDetails`,
//! `ScreenDetails`/`ScreenDetailed`, window bounds, movement methods and the
//! additional windowing controls.
//!
//! The host state lives in the window state record of the page realm. The
//! module installs the same surface in a page and in each frame realm, so a
//! popup window reads its own bounds, screen and always-on-top flag.

use crate::ScriptError;
use v8::PinScope;

/// Installs the Window Management globals in the current page or frame realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/window_management.js")
}
