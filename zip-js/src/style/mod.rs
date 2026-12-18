//! `Element.style` and `window.getComputedStyle` as a small
//! `CSSStyleDeclaration`.
//!
//! The feature-module contract is in [`super`]. The declaration is a live view
//! of the `style` attribute: every read parses the attribute text and every
//! write rewrites it through the attribute host functions, so a
//! `MutationObserver` and the cascade see the same string.
//!
//! There is no CSS value parser here. A value is stored as given, and only a
//! property name is checked against the property-name grammar. A property the
//! table does not name is not exposed as a camel-case accessor, as in a browser
//! that does not implement it; `setProperty` still accepts any valid name.

use super::bindings::{error, string};
use crate::ScriptError;
use v8::{Local, Object, PinScope};

/// The `CSSStyleDeclaration` class and the `style` getter.
const CLASSES: &str = concat!(
    include_str!("js/values/core.js"),
    include_str!("js/values/numeric.js"),
    include_str!("js/values/color.js"),
    include_str!("js/values/transforms.js"),
    include_str!("js/properties.js"),
    include_str!("js/cssom/rules.js"),
    include_str!("js/cssom/links.js"),
    include_str!("js/cssom/loading.js"),
    include_str!("js/cssom/processing.js"),
    include_str!("js/attributes.js"),
    include_str!("js/hints.js"),
    include_str!("js/computed.js"),
    include_str!("js/declaration.js"),
    include_str!("js/typed-om.js"),
    include_str!("js/worklets.js"),
);

/// Installs the `CSSStyleDeclaration` class and the `style` getter.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let source = string(scope, CLASSES).ok_or_else(|| error("cannot allocate the styles"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the styles"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the styles"))?;
    Ok(())
}

/// Adds the style hooks to the `document` object.
///
/// The declaration hangs off `Element.prototype`, so the document needs no
/// method of its own.
pub(crate) fn install_document(_scope: &mut PinScope<'_, '_>, _document: Local<'_, Object>) {}
