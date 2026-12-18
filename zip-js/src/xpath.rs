//! `XPathResult` and `document.evaluate`.
//!
//! The evaluator runs over the DOM bindings, so it needs no tree access of its
//! own: it walks `firstChild`, `nextSibling`, `attributes` and `ownerElement`.
//! The source covers the part of XPath 1.0 that the DOM cases use: location
//! paths, the axes, name and node-type tests, positional predicates, unions,
//! the comparison of node-sets and the core functions. A prefixed name does not
//! resolve yet; a test compares the local name.
//!
//! A node-set keeps document order, because a predicate reads `position()` and
//! `last()`. An element sorts before its attributes, and an attribute before
//! the children of its element.

use super::bindings::error;
use crate::ScriptError;
use v8::PinScope;

/// The evaluator, its parser and the `XPathResult` class.
const XPATH: &str = concat!(
    include_str!("xpath/js/preamble.js"),
    include_str!("xpath/js/tree.js"),
    include_str!("xpath/js/lexer.js"),
    include_str!("xpath/js/parser.js"),
    include_str!("xpath/js/evaluate.js"),
    include_str!("xpath/js/result.js")
);

/// Installs `XPathResult` and `document.evaluate` in the realm.
///
/// The caller runs this after [`super::bindings`], because the evaluator walks
/// the document and the method goes on the document object.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let source = v8::String::new(scope, XPATH)
        .ok_or_else(|| error("cannot allocate the XPath evaluator"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the XPath evaluator"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the XPath evaluator"))?;
    install_evaluate(scope);
    Ok(())
}

/// Puts the evaluator on the document object as `evaluate`.
///
/// The source leaves it on the global as `__zipXPathEvaluate`, because the
/// document is an object of the bindings and not a class of this module.
fn install_evaluate(scope: &mut PinScope<'_, '_>) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = v8::String::new(scope, "document") else {
        return;
    };
    let Some(document) = global
        .get(scope, key.into())
        .and_then(|value| value.to_object(scope))
    else {
        return;
    };
    super::traversal::install_factory(scope, document, "evaluate", "__zipXPathEvaluate");
}
