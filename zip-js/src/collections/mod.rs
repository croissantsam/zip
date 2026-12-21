//! `HTMLCollection` and the live element children of `ParentNode`.
//!
//! The feature-module contract is in [`super`]. The collection is a `Proxy`
//! over a plain object: every read walks the tree, so the collection stays
//! live, and no node list is cached. The supported names follow the DOM
//! standard: the `id` of every element, then the `name` of every HTML element,
//! in tree order and without duplicates.

use crate::ScriptError;
use v8::{Local, Object, PinScope};

/// Installs the collection classes and the element getters into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/collections/js/header.js")
}

/// Adds the collection queries to the `document` object.
pub(crate) fn install_document(scope: &mut PinScope<'_, '_>, document: Local<'_, Object>) {
    let Some(table) = crate::js_modules::lookup(scope, "__zipCollectionDocumentMethods")
        .and_then(|it| it.to_object(scope))
    else {
        return;
    };
    for name in [
        "getElementsByTagName",
        "getElementsByTagNameNS",
        "getElementsByClassName",
        "getElementsByName",
    ] {
        let Some(key) = v8::String::new(scope, name) else {
            continue;
        };
        let Some(value) = table.get(scope, key.into()) else {
            continue;
        };
        document.set(scope, key.into(), value);
    }
}
