//! `HTMLCanvasElement`, `OffscreenCanvas` and the 2D context.
//!
//! The feature-module contract is in [`super`]. The canvas keeps a pixel
//! buffer of straight RGBA bytes for each surface and paints into it from
//! JavaScript: colors are parsed and serialized in `canvas/color.js`, the
//! geometry, rasterizer and compositing live in `canvas/raster/*.js`, the path
//! builder in `canvas/pen.js`, and the element and context surface in the
//! `canvas/context-*.js` slices.
//!
//! A parsed element keeps `Element.prototype`, so the methods live there and
//! check the tag. An element that a creator made inherits them through
//! `HTMLCanvasElement.prototype`.

use crate::ScriptError;
use v8::PinScope;

/// Installs the canvas element and its 2D context into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/canvas/color.js")
}
