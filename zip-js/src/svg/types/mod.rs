//! The SVG value types: numbers, lengths, angles, points, matrices, rectangles,
//! transforms, lists and the animated wrappers.

use super::run_script;
use crate::ScriptError;
use v8::PinScope;

/// The JavaScript of the SVG value types, joined into one scope.
const CLASSES: &str = include_str!("js/numbers-length.js");

/// Installs the SVG value types in the open realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    run_script(scope, CLASSES, "cannot install the SVG value types")
}
