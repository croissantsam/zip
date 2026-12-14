//! Named access on the page global: `window.frames`, `window.<id>`, `window.<name>`.
//!
//! A browser resolves an unknown property of a window through the named
//! properties of its document: `frames` is the collection of the child windows,
//! then comes the `id` of an element, then its `name`, both in tree order. The
//! page runs on the V8 global object, so this module installs one named property
//! handler on the global template. V8 consults that handler only when a real
//! global misses, so `document`, a function and a page global keep their own
//! meaning, and the handler can never shadow them.
//!
//! The handler itself is small: it asks the JavaScript helper for the value of
//! the name, because the frames, the wrappers and the document all live in
//! script. A name the helper does not know leaves the global absent, so
//! `window.nothing` stays `undefined` and `typeof nothing` stays `"undefined"`.

use super::bindings::{error, string};
use crate::ScriptError;
use v8::{
    Function, Local, Name, NamedPropertyHandlerConfiguration, ObjectTemplate,
    PropertyCallbackArguments, PinScope, ReturnValue, Value,
};

/// The JavaScript side of the lookup, and the collection of the child windows.
///
/// A frame element answers its window, as the named property of a window does,
/// so `window.myFrame` is the window of `<iframe name="myFrame">`.
const NAMED: &str = r#"
(function () {
  'use strict';

  if (globalThis.__zipNamedLookup !== undefined) {
    return;
  }

  // The elements whose named property is the window of a nested document.
  var FRAMES = 'iframe, frame, object, embed';

  function isFrame(element) {
    var tag = element.localName;
    return tag === 'iframe' || tag === 'frame' ||
           tag === 'object' || tag === 'embed';
  }

  // A frame element answers its window; any other element answers itself.
  function valueOf(element) {
    if (isFrame(element)) {
      var view = element.contentWindow;
      if (view) {
        return view;
      }
    }
    return element;
  }

  function frameList(doc) {
    var windows = [];
    if (doc) {
      var elements = doc.querySelectorAll(FRAMES);
      for (var index = 0; index < elements.length; index++) {
        var view = elements[index].contentWindow;
        if (view) {
          windows.push(view);
        }
      }
    }
    var list = {};
    for (var slot = 0; slot < windows.length; slot++) {
      list[slot] = windows[slot];
    }
    list.length = windows.length;
    list.item = function (index) {
      return index < windows.length && index >= 0 ? windows[index] : null;
    };
    list.namedItem = function (name) {
      return name === 'frames' ? undefined : lookup(globalThis.document, name);
    };
    return list;
  }

  // The first element of the document with this id, then with this name, both
  // in tree order. A name that no element carries names nothing.
  function lookup(doc, name) {
    if (!doc || name === '') {
      return undefined;
    }
    var byId = doc.getElementById(name);
    if (byId) {
      return valueOf(byId);
    }
    var named = doc.querySelectorAll('[name]');
    for (var index = 0; index < named.length; index++) {
      if (named[index].getAttribute('name') === name) {
        return valueOf(named[index]);
      }
    }
    return undefined;
  }

  globalThis.__zipNamedLookup = function (name) {
    if (name === 'frames') {
      return frameList(globalThis.document);
    }
    return lookup(globalThis.document, name);
  };
})();
"#;

/// Builds the global template of a realm, with the named property handler.
///
/// The template must be given to [`v8::Context::new`]: V8 installs the handler
/// of the global object when it makes the context, and a handler set later on
/// the global object does not see a variable of the global scope.
pub(crate) fn global_template<'s>(scope: &mut PinScope<'s, '_>) -> Local<'s, ObjectTemplate> {
    let template = ObjectTemplate::new(scope);
    let configuration = NamedPropertyHandlerConfiguration::new().getter(named_getter);
    template.set_named_property_handler(configuration);
    template
}

/// Installs the JavaScript side of the lookup, after `document` exists.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let source = string(scope, NAMED).ok_or_else(|| error("cannot allocate the named access"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the named access"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the named access"))?;
    Ok(())
}

/// Answers one unknown property of the global through the document.
///
/// A symbol key and a name the document does not carry leave the property
/// absent: the callback sets no return value, so V8 reports `undefined` and the
/// lookup continues as a normal miss. The helper is an own property of the
/// global, so reading it here cannot come back to this handler.
fn named_getter(
    scope: &mut PinScope<'_, '_>,
    name: Local<'_, Name>,
    _arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let key: Local<'_, Value> = name.into();
    if !key.is_string() {
        return;
    }
    let key = name.to_rust_string_lossy(scope);
    if key.is_empty() {
        return;
    }
    let Some(helper_name) = string(scope, "__zipNamedLookup") else {
        return;
    };
    let global = scope.get_current_context().global(scope);
    let Some(helper) = global.get(scope, helper_name.into()) else {
        return;
    };
    if !helper.is_function() {
        return;
    }
    let Some(argument) = string(scope, &key) else {
        return;
    };
    let Some(result) = helper
        .cast::<Function>()
        .call(scope, global.into(), &[argument.into()])
    else {
        return;
    };
    if !result.is_undefined() {
        return_value.set(result);
    }
}
