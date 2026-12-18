//! `NodeIterator`.
//!
//! The feature-module contract is in [`super`]: `install` adds the classes and
//! the globals of one realm, and `install_document` adds the `document`
//! methods. `NodeFilter` and `TreeWalker` stay in `traversal`.
//!
//! The traversal runs in JavaScript over the node wrappers. The pre-remove
//! steps need a signal before every removal, so `install_document` wraps the
//! five tree methods that remove or move a node. The wrapper runs after
//! `bindings` installs them, so it wraps the real bindings.

use crate::ScriptError;
use v8::{Local, Object, PinScope};

/// The iterator class, the traversal and the removal hook.
const CLASSES: &str = include_str!("iterator/classes.js");

/// Wraps the tree methods that remove a node, so the pre-remove steps run.
const WRAPPERS: &str = include_str!("iterator/wrappers.js");

/// Installs the iterator classes and globals into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let error = || ScriptError {
        name: "Error".to_owned(),
        message: "cannot install the node iterator classes".to_owned(),
    };
    let source = v8::String::new(scope, CLASSES).ok_or_else(error)?;
    let script = v8::Script::compile(scope, source, None).ok_or_else(error)?;
    script.run(scope).ok_or_else(error)?;
    Ok(())
}

/// Adds `createNodeIterator` to the `document` object and installs the hook.
pub(crate) fn install_document(scope: &mut PinScope<'_, '_>, document: Local<'_, Object>) {
    if let Some(source) = v8::String::new(scope, WRAPPERS) {
        if let Some(script) = v8::Script::compile(scope, source, None) {
            script.run(scope);
        }
    }
    super::traversal::install_factory(
        scope,
        document,
        "createNodeIterator",
        "__zipCreateNodeIterator",
    );
}
