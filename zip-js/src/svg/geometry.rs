//! The SVG geometry interface methods.
//!
//! This module installs the SVG geometry methods. It computes bounding boxes,
//! transformation matrices, path lengths and path data, and tests points
//! against fill and stroke geometry for the basic shapes and path data.

use crate::ScriptError;
use v8::PinScope;

/// Installs the SVG geometry methods in the open realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/svg/geometry_metrics.js")?;
    crate::js_modules::run(scope, "src/svg/geometry_shapes.js")?;
    crate::js_modules::run(scope, "src/svg/geometry_layout/box-helpers.js")?;
    crate::js_modules::run(scope, "src/svg/geometry_path.js")?;
    crate::js_modules::run(scope, "src/svg/geometry_stroke.js")?;
    crate::js_modules::run(scope, "src/svg/geometry_content/style-font.js")?;
    crate::js_modules::run(scope, "src/svg/geometry_length.js")?;
    crate::js_modules::run(scope, "src/svg/geometry_hit/fill.js")?;
    crate::js_modules::run(scope, "src/svg/geometry_hit_stroke.js")?;
    crate::js_modules::run(scope, "src/svg/geometry_ctm.js")?;
    crate::js_modules::run(scope, "src/svg/geometry_clip.js")?;
    crate::js_modules::run(scope, "src/svg/geometry.js")
}
