//! CSS animations, CSS transitions and Web Animations for SVG properties.
//!
//! The style module asks `__zipSvgAnimatedValue(element, name)` for an
//! animated value before it reads an attribute, an inline declaration or a
//! stylesheet. This module installs that hook and keeps a small model of the
//! animations a page creates with `Element.prototype.animate`, `@keyframes`
//! and `transition-*`. It covers the interpolation and composition rules the
//! SVG WPT tests use.

use super::bindings::{error, string};
use crate::ScriptError;
use v8::PinScope;

const SOURCE: &str = concat!(
    include_str!("js/core.js"),
    include_str!("js/timing.js"),
    include_str!("js/values.js"),
    include_str!("js/keyframes.js"),
    include_str!("js/transitions.js"),
    include_str!("js/web-animations.js"),
    include_str!("js/hooks.js")
);

/// Installs the CSS animation, transition and Web Animations hook.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let source = string(scope, SOURCE).ok_or_else(|| error("cannot allocate the animations"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the animations"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the animations"))?;
    Ok(())
}
