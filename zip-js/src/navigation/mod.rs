//! `window.navigation`: the Navigation API over the entry list of the realm.
//!
//! The feature-module contract is in [`super`]. The object keeps its own entry
//! list in JavaScript, seeded with the address of the document and the length
//! of the session history, so `currentEntry` and `entries()` answer at once.
//!
//! A call to `navigate`, `back`, `forward` or `traverseTo` sends a `navigate`
//! event first. A listener that calls `preventDefault()` aborts the move, and a
//! listener that calls `intercept()` keeps it in the document. The entry list
//! changes, and the two promises of the result resolve with the new entry.

use crate::ScriptError;
use crate::bindings::{error, string};
use v8::PinScope;

/// The JavaScript side of the Navigation API, installed once per realm.
const NAVIGATION: &str = concat!(
    include_str!("js/core.js"),
    include_str!("js/entries.js"),
    include_str!("js/intercept.js"),
    include_str!("js/handlers/run.js"),
    include_str!("js/handlers/navigation.js"),
    include_str!("js/handlers/navigate.js"),
    include_str!("js/handlers/traverse.js"),
    include_str!("js/handlers/traverse-result.js"),
    include_str!("js/handlers/results.js"),
    include_str!("js/history.js"),
    include_str!("js/hooks.js"),
    include_str!("js/location.js"),
);

/// Installs the Navigation API objects into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let source = string(scope, NAVIGATION)
        .ok_or_else(|| error("cannot allocate the navigation bindings"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the navigation bindings"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the navigation bindings"))?;
    Ok(())
}
