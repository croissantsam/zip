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

/// The JavaScript of the canvas module, joined into one scope.
const CLASSES: &str = concat!(
    "(function () {\n'use strict';\n",
    "if (globalThis.__zipCanvasClasses === true) { return; }\n",
    "globalThis.__zipCanvasClasses = true;\n",
    include_str!("canvas/color.js"),
    "\n",
    include_str!("canvas/color_syntax.js"),
    "\n",
    include_str!("canvas/raster/geometry.js"),
    "\n",
    include_str!("canvas/raster/raster-stroke.js"),
    "\n",
    include_str!("canvas/raster/compositing.js"),
    "\n",
    include_str!("canvas/raster/paint.js"),
    "\n",
    include_str!("canvas/raster/blur.js"),
    "\n",
    include_str!("canvas/pen.js"),
    "\n",
    include_str!("canvas/image/inflate.js"),
    "\n",
    include_str!("canvas/image/png-filter.js"),
    "\n",
    include_str!("canvas/image/decoders.js"),
    "\n",
    include_str!("canvas/image/image-decode.js"),
    "\n",
    include_str!("canvas/image/encode.js"),
    "\n",
    include_str!("canvas/context-core.js"),
    "\n",
    include_str!("canvas/context-2d.js"),
    "\n",
    include_str!("canvas/context-transform.js"),
    "\n",
    include_str!("canvas/context-paint.js"),
    "\n",
    include_str!("canvas/context-text.js"),
    "\n",
    include_str!("canvas/context-images.js"),
    "\n",
    include_str!("canvas/context-offscreen.js"),
    "\n",
    include_str!("canvas/context-elements/element-methods.js"),
    "\n",
    include_str!("canvas/context-elements/offscreen-css.js"),
    "\n",
    include_str!("canvas/context-elements/structured-clone.js"),
    "\n",
    include_str!("canvas/context-elements/matrix-parse.js"),
    "\n",
    include_str!("canvas/context-elements/matrix-classes.js"),
    "\n",
    include_str!("canvas/context-elements/fonts.js"),
    "\n})();\n"
);

/// Installs the canvas element and its 2D context into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let error = || ScriptError {
        name: "Error".to_owned(),
        message: "cannot install the canvas".to_owned(),
    };
    let source = v8::String::new(scope, CLASSES).ok_or_else(error)?;
    let script = v8::Script::compile(scope, source, None).ok_or_else(error)?;
    script.run(scope).ok_or_else(error)?;
    Ok(())
}
