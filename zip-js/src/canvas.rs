//! `HTMLCanvasElement`, `OffscreenCanvas` and the 2D context.
//!
//! The feature-module contract is in [`super`]. The canvas keeps a pixel
//! buffer of straight RGBA bytes for each surface and paints into it from
//! JavaScript: colors are parsed and serialized in `canvas/color.js`, the
//! geometry, rasterizer and compositing live in `canvas/raster.js`, the path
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
    include_str!("canvas/raster.js"),
    "\n",
    include_str!("canvas/pen.js"),
    "\n",
    include_str!("canvas/image.js"),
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
    include_str!("canvas/context-elements.js"),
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
