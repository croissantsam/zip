//! A small SMIL engine for SVG animation elements.
//!
//! It follows the timeline that `SVGSVGElement.setCurrentTime`,
//! `pauseAnimations` and `unpauseAnimations` drive and answers
//! `__zipSvgAnimatedValue(element, name)` with the animated value of the
//! active `<set>`, `<animate>`, `<animateTransform>` and `<animateMotion>`
//! elements. It also exposes the `SVGAnimationElement` timing methods and
//! dispatch of the `beginEvent`, `repeatEvent` and `endEvent` events.

use super::bindings::{error, string};
use crate::ScriptError;
use v8::PinScope;

const SOURCE: &str = concat!(
    include_str!("js/timeline-state.js"),
    include_str!("js/timing.js"),
    include_str!("js/values.js"),
    include_str!("js/paths.js"),
    include_str!("js/animation/10-values.js"),
    include_str!("js/animation/20-interpolate.js"),
    include_str!("js/animation/30-transform-motion.js"),
    include_str!("js/animation/40-validation.js"),
    include_str!("js/animation/50-value.js"),
    include_str!("js/events.js"),
    include_str!("js/methods.js"),
);

/// Installs the SMIL animation engine.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let source = string(scope, SOURCE).ok_or_else(|| error("cannot allocate the SMIL engine"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the SMIL engine"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the SMIL engine"))?;
    Ok(())
}
