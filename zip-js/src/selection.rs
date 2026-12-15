//! `Selection` and `getSelection`.
//!
//! The feature-module contract is in [`super`]. A realm owns one selection, and
//! `getSelection()` and `document.getSelection()` return that object. The
//! selection holds at most one [`super::range`] `Range` and hands it back from
//! `getRangeAt`, so the journal of the range module moves the selection too: a
//! selection never copies boundary points.
//!
//! # What a selection is here
//!
//! The DOM standard gives a selection a list of ranges and a direction. Zip
//! keeps one range, adds a range only when the selection is empty, and reports
//! `forward` as the direction, because no page script can set the direction
//! without a user gesture. `modify()` does nothing, for the same reason.

use super::bindings::{set_function, string};
use crate::ScriptError;
use v8::{FunctionCallbackArguments, Local, Object, PinScope, ReturnValue, Value};

/// The `Selection` class and the `getSelection` global of one realm.
const CLASSES: &str = r#"
(function () {
  'use strict';

  // Only the realm makes a selection: `new Selection()` is an illegal
  // constructor, as the standard says.
  var TOKEN = {};

  function sizeOf(value) {
    var number = Number(value);
    if (!isFinite(number) || number < 0) {
      return 0;
    }
    return Math.floor(number);
  }

  function fail(name, message) {
    return new DOMException(message, name);
  }

  function Selection(token) {
    if (token !== TOKEN) {
      throw new TypeError('Illegal constructor');
    }
    this.__range = null;
  }

  Object.defineProperty(Selection.prototype, Symbol.toStringTag, {
    value: 'Selection', configurable: true
  });

  Object.defineProperty(Selection.prototype, 'rangeCount', {
    get: function () { return this.__range === null ? 0 : 1; },
    configurable: true
  });

  Object.defineProperty(Selection.prototype, 'type', {
    get: function () {
      if (this.__range === null) {
        return 'None';
      }
      return this.__range.collapsed ? 'Caret' : 'Range';
    },
    configurable: true
  });

  Object.defineProperty(Selection.prototype, 'isCollapsed', {
    get: function () {
      return this.__range === null ? true : this.__range.collapsed;
    },
    configurable: true
  });

  Object.defineProperty(Selection.prototype, 'direction', {
    get: function () { return this.__range === null ? 'none' : 'forward'; },
    configurable: true
  });

  // A read of `startContainer` or `endContainer` replays the mutations that the
  // range has not seen yet, so the selection reads them the same way.
  Object.defineProperty(Selection.prototype, 'anchorNode', {
    get: function () { return this.__range === null ? null : this.__range.startContainer; },
    configurable: true
  });

  Object.defineProperty(Selection.prototype, 'anchorOffset', {
    get: function () { return this.__range === null ? 0 : this.__range.startOffset; },
    configurable: true
  });

  Object.defineProperty(Selection.prototype, 'focusNode', {
    get: function () { return this.__range === null ? null : this.__range.endContainer; },
    configurable: true
  });

  Object.defineProperty(Selection.prototype, 'focusOffset', {
    get: function () { return this.__range === null ? 0 : this.__range.endOffset; },
    configurable: true
  });

  function checkedRange(selection, index) {
    if (index < 0 || index >= selection.rangeCount) {
      throw fail('IndexSizeError', 'The index is larger than the range count.');
    }
    return selection.__range;
  }

  function rangeFor(selection) {
    if (selection.__range === null) {
      selection.__range = globalThis.document.createRange();
    }
    return selection.__range;
  }

  Object.defineProperty(Selection.prototype, 'getRangeAt', {
    value: function (index) {
      return checkedRange(this, sizeOf(index));
    }, writable: true, configurable: true
  });

  Object.defineProperty(Selection.prototype, 'addRange', {
    value: function (range) {
      if (!(range instanceof globalThis.Range)) {
        throw new TypeError('The argument is not a Range.');
      }
      // The standard adds the range only when the selection is empty.
      if (this.__range === null) {
        this.__range = range;
      }
    }, writable: true, configurable: true
  });

  Object.defineProperty(Selection.prototype, 'removeRange', {
    value: function (range) {
      if (this.__range === null || this.__range !== range) {
        throw fail('NotFoundError', 'The range is not in the selection.');
      }
      this.__range = null;
    }, writable: true, configurable: true
  });

  Object.defineProperty(Selection.prototype, 'removeAllRanges', {
    value: function () { this.__range = null; },
    writable: true, configurable: true
  });

  Object.defineProperty(Selection.prototype, 'empty', {
    value: function () { this.__range = null; },
    writable: true, configurable: true
  });

  Object.defineProperty(Selection.prototype, 'collapse', {
    value: function (node, offset) {
      var range = rangeFor(this);
      var index = node === null ? 0 : sizeOf(offset);
      if (node === null) {
        range.setStart(globalThis.document, 0);
        range.setEnd(globalThis.document, 0);
        return;
      }
      range.setStart(node, index);
      range.setEnd(node, index);
    }, writable: true, configurable: true
  });

  Object.defineProperty(Selection.prototype, 'setPosition', {
    value: function (node, offset) { this.collapse(node, offset); },
    writable: true, configurable: true
  });

  Object.defineProperty(Selection.prototype, 'setBaseAndExtent', {
    value: function (node, offset, focusNode, focusOffset) {
      if (node === null || node === undefined ||
          focusNode === null || focusNode === undefined) {
        this.__range = null;
        return;
      }
      var range = rangeFor(this);
      range.setStart(node, sizeOf(offset));
      range.setEnd(focusNode, sizeOf(focusOffset));
    }, writable: true, configurable: true
  });

  Object.defineProperty(Selection.prototype, 'collapseToStart', {
    value: function () {
      var range = checkedRange(this, 0);
      range.setEnd(range.startContainer, range.startOffset);
    }, writable: true, configurable: true
  });

  Object.defineProperty(Selection.prototype, 'collapseToEnd', {
    value: function () {
      var range = checkedRange(this, 0);
      range.setStart(range.endContainer, range.endOffset);
    }, writable: true, configurable: true
  });

  Object.defineProperty(Selection.prototype, 'extend', {
    value: function (node, offset) {
      var range = rangeFor(this);
      range.setEnd(node, sizeOf(offset));
    }, writable: true, configurable: true
  });

  Object.defineProperty(Selection.prototype, 'selectAllChildren', {
    value: function (node) {
      var range = rangeFor(this);
      range.selectNodeContents(node);
    }, writable: true, configurable: true
  });

  Object.defineProperty(Selection.prototype, 'deleteFromDocument', {
    value: function () {
      if (this.__range !== null) {
        this.__range.deleteContents();
      }
    }, writable: true, configurable: true
  });

  Object.defineProperty(Selection.prototype, 'containsNode', {
    value: function (node) {
      return this.__range !== null && this.__range.intersectsNode(node);
    }, writable: true, configurable: true
  });

  Object.defineProperty(Selection.prototype, 'modify', {
    value: function () {},
    writable: true, configurable: true
  });

  Object.defineProperty(Selection.prototype, 'toString', {
    value: function () {
      return this.__range === null ? '' : String(this.__range);
    }, writable: true, configurable: true
  });

  var selection = new Selection(TOKEN);

  globalThis.Selection = Selection;
  globalThis.__zipSelection = selection;
  globalThis.getSelection = function () { return selection; };
})();
"#;

/// Installs the `Selection` class and the `getSelection` globals.
///
/// Compiles the JavaScript of the module. Called once per realm, after the
/// range module, because a selection makes its first range with `createRange`.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let error = || ScriptError {
        name: "Error".to_owned(),
        message: "cannot install the selection classes".to_owned(),
    };
    let source = v8::String::new(scope, CLASSES).ok_or_else(error)?;
    let script = v8::Script::compile(scope, source, None).ok_or_else(error)?;
    script.run(scope).ok_or_else(error)?;
    Ok(())
}

/// Adds `document.getSelection` to the `document` object.
///
/// Called for every document, so it sets a function and compiles nothing. Every
/// document of one realm answers with the selection of the realm.
pub(crate) fn install_document(scope: &mut PinScope<'_, '_>, document: Local<'_, Object>) {
    set_function(scope, document, "getSelection", document_get_selection);
}

/// Returns the selection of the realm as `document.getSelection` does.
fn document_get_selection(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipSelection") else {
        return;
    };
    if let Some(value) = global.get(scope, key.into()) {
        return_value.set(value);
    }
}
