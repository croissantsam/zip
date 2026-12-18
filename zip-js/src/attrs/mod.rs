//! `Attr`, `NamedNodeMap` and the attribute methods of `Element`.
//!
//! The feature-module contract is in [`super`]. The `Attr` objects and the
//! `NamedNodeMap` live in JavaScript; this module registers the few host
//! functions that read or write one attribute, so every write still reaches
//! the document and announces itself to the observers.
//!
//! An attribute node has no identifier in the document, so its identity stays
//! in the realm: one `Attr` object per element and qualified name until the
//! attribute is removed. The element wrapper is the key, so a second wrapper
//! of the same element gets its own `Attr` objects.

use super::bindings::{error, set_function, string};
use crate::ScriptError;
use v8::{Local, Object, PinScope};

/// The `Attr` class, the `NamedNodeMap` proxy and the element methods.
const CLASSES: &str = concat!(
    "\n",
    include_str!("js/core.js"),
    include_str!("js/attr.js"),
    include_str!("js/map.js"),
    include_str!("js/element.js"),
    include_str!("js/document.js")
);

/// Installs the attribute classes and globals into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let global = scope.get_current_context().global(scope);
    set_function(scope, global, "__zipAttributeList", attribute_list);
    set_function(scope, global, "__zipAttributeGet", attribute_get);
    set_function(scope, global, "__zipAttributeSet", attribute_set);
    set_function(scope, global, "__zipAttributeSetNS", attribute_set_ns);
    set_function(scope, global, "__zipAttributeSetNode", attribute_set_node);
    set_function(scope, global, "__zipAttributeRemove", attribute_remove);
    set_function(
        scope,
        global,
        "__zipRealmGlobalOfDocument",
        realm_global_of_document,
    );
    let source = string(scope, CLASSES).ok_or_else(|| error("cannot allocate the attributes"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the attributes"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the attributes"))?;
    Ok(())
}

/// Adds `createAttribute`, `createAttributeNS` and the `importNode` rule for an
/// attribute to the `document` object.
pub(crate) fn install_document(scope: &mut PinScope<'_, '_>, document: Local<'_, Object>) {
    super::traversal::install_factory(scope, document, "createAttribute", "__zipCreateAttribute");
    super::traversal::install_factory(
        scope,
        document,
        "createAttributeNS",
        "__zipCreateAttributeNS",
    );
    wrap_import_node(scope, document);
}

/// Wraps `document.importNode` so that it accepts an attribute.
///
/// The wrapper is pure JavaScript and keeps the host function for every other
/// node, because those copies belong to the store.
fn wrap_import_node(scope: &mut PinScope<'_, '_>, document: Local<'_, Object>) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = v8::String::new(scope, "__zipWrapImportNode") else {
        return;
    };
    let Some(wrapper) = global
        .get(scope, key.into())
        .and_then(|value| v8::Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    wrapper.call(scope, global.into(), &[document.into()]);
}

mod namespace;
mod operations;

pub(crate) use namespace::{is_valid_attribute_name, namespace_of_attribute};
pub(crate) use operations::note_attribute_realm;
use operations::{
    attribute_get, attribute_list, attribute_remove, attribute_set, attribute_set_node,
    attribute_set_ns, realm_global_of_document,
};
