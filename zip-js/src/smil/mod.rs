//! A small SMIL engine for SVG animation elements.
//!
//! It follows the timeline that `SVGSVGElement.setCurrentTime`,
//! `pauseAnimations` and `unpauseAnimations` drive and answers
//! `__zipSvgAnimatedValue(element, name)` with the animated value of the
//! active `<set>`, `<animate>`, `<animateTransform>` and `<animateMotion>`
//! elements. It also exposes the `SVGAnimationElement` timing methods and
//! dispatch of the `beginEvent`, `repeatEvent` and `endEvent` events.

use crate::ScriptError;
use v8::PinScope;

/// Installs the SMIL animation engine.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/smil/js/timeline-state.js")
}
