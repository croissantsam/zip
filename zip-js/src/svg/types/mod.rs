//! The SVG value types: numbers, lengths, angles, points, matrices, rectangles,
//! transforms, lists and the animated wrappers.

use super::run_script;
use crate::ScriptError;
use v8::PinScope;

/// The JavaScript of the SVG value types, joined into one scope.
const CLASSES: &str = concat!(
    include_str!("js/numbers-length.js"),
    include_str!("js/angle-rect-point.js"),
    include_str!("js/transform-animated.js"),
    include_str!("js/viewbox.js"),
    include_str!("js/enums.js"),
    include_str!("js/enum-animated.js"),
);

/// Installs the SVG value types in the open realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    run_script(scope, CLASSES, "cannot install the SVG value types")
}
