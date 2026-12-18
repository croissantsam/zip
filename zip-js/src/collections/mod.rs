//! `HTMLCollection` and the live element children of `ParentNode`.
//!
//! The feature-module contract is in [`super`]. The collection is a `Proxy`
//! over a plain object: every read walks the tree, so the collection stays
//! live, and no node list is cached. The supported names follow the DOM
//! standard: the `id` of every element, then the `name` of every HTML element,
//! in tree order and without duplicates.

use crate::ScriptError;
use v8::{Local, Object, PinScope};

/// The JavaScript classes, the collection proxy and the element getters.
const CLASSES: &str = concat!(
    include_str!("js/header.js"),
    include_str!("js/collection.js"),
    include_str!("js/queries.js"),
    include_str!("js/forms.js"),
    include_str!("js/document-collections.js"),
    include_str!("js/all-collection.js"),
);


/// Installs the collection classes and the element getters into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let error = || ScriptError {
        name: "Error".to_owned(),
        message: "cannot install the collection classes".to_owned(),
    };
    let source = v8::String::new(scope, CLASSES).ok_or_else(error)?;
    let script = v8::Script::compile(scope, source, None).ok_or_else(error)?;
    script.run(scope).ok_or_else(error)?;
    Ok(())
}

/// Adds the collection queries to the `document` object.
pub(crate) fn install_document(scope: &mut PinScope<'_, '_>, document: Local<'_, Object>) {
    let global = scope.get_current_context().global(scope);
    let Some(table_key) = v8::String::new(scope, "__zipCollectionDocumentMethods") else {
        return;
    };
    let Some(table) = global
        .get(scope, table_key.into())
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
