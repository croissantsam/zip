//! The SVG element interfaces and the reflected attributes.
//!
//! A parsed SVG element keeps `Element.prototype` in this engine, so every
//! SVG accessor lives on `Element.prototype` and checks the SVG namespace. The
//! interface constructors are still real functions with their prototype chain,
//! so `instanceof` and the class string follow the interface of the local name.

use super::run_script;
use crate::ScriptError;
use v8::PinScope;

/// The JavaScript of the SVG element interfaces, joined into one scope.
const CLASSES: &str = concat!(
    include_str!("js/interfaces.js"),
    include_str!("js/property-setup.js"),
    include_str!("js/property-anchors.js"),
    include_str!("js/animation-events.js"),
);

/// Installs the SVG element interfaces in the open realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    run_script(scope, CLASSES, "cannot install the SVG element interfaces")
}
