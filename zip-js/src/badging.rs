//! The Badging API (`navigator.setAppBadge` and `navigator.clearAppBadge`).
//!
//! `NavigatorBadge` is a `[SecureContext]` mixin on `Navigator` and
//! `WorkerNavigator`. No operating-system badge exists yet and no WPT case
//! reads the badge value, so the value stays in page-local JavaScript state
//! and the shell sees nothing. The JavaScript surface lives in
//! `src/badging.ts`.

use crate::ScriptError;
use v8::PinScope;

/// Installs the badging methods in the current realm, after `sw::install` has
/// created the navigator interface.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/badging.js")
}
