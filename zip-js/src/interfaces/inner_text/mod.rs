//! `innerText` and `outerText` on HTML elements, and `CSS.supports`.
//!
//! The property lives on `Element.prototype` and checks the namespace, so an
//! HTML element keeps the standard surface while an SVG or MathML element
//! answers `undefined` and ignores a write. An HTML element that a creator
//! made inherits the accessors through its own interface, which inherits
//! `Element.prototype`.
//!
//! The getter reads the computed style of each element and runs the rendered
//! text collection steps of the HTML standard: blocks break lines, `p` adds a
//! blank line, table cells join with tabs and rows with newlines, inline
//! blocks stay inline and trim their own edges, and white-space and
//! text-transform apply to the text of each node. The setter turns newlines
//! into `br` elements and replaces the children or the element itself.
//!
//! `CSS.supports` is defined here for the one question the suite asks of it:
//! whether a `display` value is one this surface knows.

use crate::ScriptError;
use v8::PinScope;

/// The JavaScript of the `innerText` and `outerText` surface.
const CLASSES: &str = concat!(
    include_str!("js/css.js"),
    include_str!("js/styles.js"),
    include_str!("js/builder.js"),
    include_str!("js/collect.js"),
    include_str!("js/properties.js"),
);

/// Installs `innerText`, `outerText` and `CSS.supports` into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let error = || ScriptError {
        name: "Error".to_owned(),
        message: "cannot install innerText".to_owned(),
    };
    let source = v8::String::new(scope, CLASSES).ok_or_else(error)?;
    let script = v8::Script::compile(scope, source, None).ok_or_else(error)?;
    script.run(scope).ok_or_else(error)?;
    Ok(())
}
