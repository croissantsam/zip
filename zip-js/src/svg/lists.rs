//! The SVG list interfaces and their reflected attributes.
//!
//! `SVGLengthList`, `SVGNumberList`, `SVGPointList`, `SVGStringList` and
//! `SVGTransformList` share the list rules of SVG 2: indexed and named
//! getters, item identity, detached items, read-only animated lists, and
//! synchronisation when the content attribute changes. This module owns those
//! rules and the parsing and serialisation of the attribute grammars.

use super::run_script;
use crate::ScriptError;
use v8::PinScope;

const CLASSES: &str = include_str!("lists/classes.js");

/// Installs the SVG list types in the open realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    run_script(scope, CLASSES, "cannot install the SVG list interfaces")
}
