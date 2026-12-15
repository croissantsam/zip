//! `DOMImplementation` and `document.implementation`.
//!
//! The feature-module contract is in [`super`]. The class stays in
//! JavaScript because it needs nothing from the document. No method of the
//! interface can fail yet, so the module adds no Rust callback of its own.
//!
//! The DOM standard makes `hasFeature` a method that always returns true: the
//! feature strings it used to test are gone. The one `document.implementation`
//! object per realm follows `[SameObject]`, so the module keeps a singleton.

use super::bindings;
use crate::ScriptError;
use v8::{Local, Object, PinScope, PropertyCallbackArguments, ReturnValue, Value};

/// The `DOMImplementation` class and its one instance for a realm.
const CLASSES: &str = r#"
(function () {
  'use strict';

  function DOMImplementation() { throw new TypeError('Illegal constructor'); }
  Object.defineProperty(DOMImplementation.prototype, Symbol.toStringTag, {
    value: 'DOMImplementation', configurable: true
  });
  DOMImplementation.prototype.hasFeature = function () { return true; };
  DOMImplementation.prototype.createHTMLDocument = function (title) {
    var name = title === undefined ? '' : String(title);
    return globalThis.__zipCreateHTMLDocument.call(this, name);
  };
  DOMImplementation.prototype.createDocument = function (namespace, qualifiedName, doctype) {
    // The IDL requires the qualified name and gives it
    // `[LegacyNullToEmptyString]`: a missing name is a TypeError, a `null` name
    // is empty, and `undefined` is the text "undefined".
    if (arguments.length < 2) {
      throw new TypeError("createDocument needs 2 arguments");
    }
    var uri = namespace === undefined || namespace === null ? '' : String(namespace);
    var name = qualifiedName === null ? '' : String(qualifiedName);
    return globalThis.__zipCreateDocument.call(this, uri, name, doctype === undefined ? null : doctype);
  };
  DOMImplementation.prototype.createDocumentType = function (name, publicId, systemId) {
    return globalThis.__zipCreateDocumentType.call(
      this,
      String(name),
      publicId === undefined || publicId === null ? '' : String(publicId),
      systemId === undefined || systemId === null ? '' : String(systemId)
    );
  };

  var instance = null;
  globalThis.DOMImplementation = DOMImplementation;
  globalThis.__zipImplementation = function () {
    if (instance === null) {
      instance = Object.create(DOMImplementation.prototype);
    }
    return instance;
  };
})();
"#;

/// Installs the `DOMImplementation` class and its singleton factory.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let error = || ScriptError {
        name: "Error".to_owned(),
        message: "cannot install the DOMImplementation class".to_owned(),
    };
    let source = v8::String::new(scope, CLASSES).ok_or_else(error)?;
    let script = v8::Script::compile(scope, source, None).ok_or_else(error)?;
    script.run(scope).ok_or_else(error)?;
    Ok(())
}

/// Adds the `implementation` accessor to the `document` object.
pub(crate) fn install_document(scope: &mut PinScope<'_, '_>, document: Local<'_, Object>) {
    bindings::set_getter(scope, document, "implementation", document_implementation);
}

/// Returns the one `DOMImplementation` of the realm.
fn document_implementation(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, v8::Name>,
    _arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = bindings::string(scope, "__zipImplementation") else {
        return;
    };
    let Some(value) = global.get(scope, key.into()) else {
        return;
    };
    let Ok(function) = Local::<v8::Function>::try_from(value) else {
        return;
    };
    let undefined = v8::undefined(scope);
    if let Some(instance) = function.call(scope, undefined.into(), &[]) {
        return_value.set(instance);
    }
}
