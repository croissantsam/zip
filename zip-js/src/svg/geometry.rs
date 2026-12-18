//! The SVG geometry interface methods.
//!
//! This module installs the SVG geometry methods. It computes bounding boxes,
//! transformation matrices, path lengths and path data, and tests points
//! against fill and stroke geometry for the basic shapes and path data.

use super::run_script;
use crate::ScriptError;
use v8::PinScope;

const METRICS: &str = include_str!("geometry_metrics.js");
const SHAPES: &str = include_str!("geometry_shapes.js");
const LAYOUT: &str = concat!(
    include_str!("geometry_layout/box-helpers.js"),
    include_str!("geometry_layout/math-boxes.js"),
    include_str!("geometry_layout/math-flow.js"),
    include_str!("geometry_layout/document-rects.js"),
);
const PATHS: &str = include_str!("geometry_path.js");
const STROKE: &str = include_str!("geometry_stroke.js");
const CONTENT: &str = concat!(
    include_str!("geometry_content/style-font.js"),
    include_str!("geometry_content/text-clusters.js"),
    include_str!("geometry_content/text-layout.js"),
    include_str!("geometry_content/range-image.js"),
);
const LENGTH: &str = include_str!("geometry_length.js");
const HIT: &str = concat!(
    include_str!("geometry_hit/fill.js"),
    include_str!("geometry_hit/element.js"),
    include_str!("geometry_hit/shape-text.js"),
    include_str!("geometry_hit/html-hit.js"),
    include_str!("geometry_hit/document-hit.js"),
);
const HIT_STROKE: &str = include_str!("geometry_hit_stroke.js");
const CTM: &str = include_str!("geometry_ctm.js");
const CLIP: &str = include_str!("geometry_clip.js");
const CLASSES: &str = include_str!("geometry.js");

/// Installs the SVG geometry methods in the open realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    run_script(scope, METRICS, "cannot install the SVG font metrics")?;
    run_script(scope, SHAPES, "cannot install the SVG shape geometry")?;
    run_script(scope, LAYOUT, "cannot install the SVG layout geometry")?;
    run_script(scope, PATHS, "cannot install the SVG path geometry")?;
    run_script(scope, STROKE, "cannot install the SVG stroke geometry")?;
    run_script(
        scope,
        CONTENT,
        "cannot install the SVG text and image geometry",
    )?;
    run_script(scope, LENGTH, "cannot install the SVG path lengths")?;
    run_script(scope, HIT, "cannot install the SVG fill hit testing")?;
    run_script(
        scope,
        HIT_STROKE,
        "cannot install the SVG stroke hit testing",
    )?;
    run_script(scope, CTM, "cannot install the SVG transformation matrices")?;
    run_script(scope, CLIP, "cannot install the SVG clipping geometry")?;
    run_script(scope, CLASSES, "cannot install the SVG geometry methods")
}
