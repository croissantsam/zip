(function () {
  'use strict';

  type ConnectionGlobals = { __zipConnectionClasses?: boolean; __zipScriptImportPolicy?: string; };
  if ((globalThis as unknown as ConnectionGlobals).__zipConnectionClasses === true) {
    return;
  }
  (globalThis as unknown as ConnectionGlobals).__zipConnectionClasses = true;

  var CURRENT_SCRIPT_VALUES = new WeakMap();
  var CURRENT_SCRIPT_FRAMES = new WeakMap();
  var CURRENT_SCRIPT_STACK = [];
  function enterCurrentScript(node) {
    var doc = node && node.ownerDocument ? node.ownerDocument : globalThis.document;
    if (doc === null || doc === undefined) return null;
    var frames = CURRENT_SCRIPT_FRAMES.get(doc);
    if (frames === undefined) {
      frames = [];
      CURRENT_SCRIPT_FRAMES.set(doc, frames);
    }
    frames.push({ had: CURRENT_SCRIPT_VALUES.has(doc), value: CURRENT_SCRIPT_VALUES.get(doc) });
    var value = null;
    try {
      var root = typeof node.getRootNode === 'function' ? node.getRootNode() : doc;
      value = root === doc ? node : null;
    } catch (error) {}
    CURRENT_SCRIPT_VALUES.set(doc, value);
    return doc;
  }
  function leaveCurrentScript(doc) {
    if (doc === null || doc === undefined) return;
    var frames = CURRENT_SCRIPT_FRAMES.get(doc);
    if (frames === undefined || frames.length === 0) return;
    var frame = frames.pop();
    if (frame.had) CURRENT_SCRIPT_VALUES.set(doc, frame.value);
    else CURRENT_SCRIPT_VALUES.delete(doc);
    if (frames.length === 0) CURRENT_SCRIPT_FRAMES.delete(doc);
  }
  globalThis.__zipEnterCurrentScript = enterCurrentScript;
  globalThis.__zipLeaveCurrentScript = leaveCurrentScript;
  globalThis.__zipCurrentScriptOf = function (doc: Document | null | undefined) {
    if (doc === null || doc === undefined) return null;
    var value = CURRENT_SCRIPT_VALUES.get(doc);
    return value === undefined ? null : value;
  };
  globalThis.__zipPushCurrentScript = function (node) {
    CURRENT_SCRIPT_STACK.push(enterCurrentScript(node));
  };
  globalThis.__zipPopCurrentScript = function () {
    leaveCurrentScript(CURRENT_SCRIPT_STACK.pop());
  };

  var XHTML = 'http://www.w3.org/1999/xhtml';
  var SVG = 'http://www.w3.org/2000/svg';
  // External scripts that a DOM write added while the parser was running run
  // after it finishes, so the tree of the page exists when they execute.
  var DEFERRED_EXTERNAL = [];
  var PARSING = 0;
  globalThis.__zipBeginParse = function () {
    PARSING += 1;
  };
  globalThis.__zipIsParsing = function () {
    return PARSING > 0;
  };
  globalThis.__zipEndParse = function () {
    if (PARSING > 0) {
      PARSING -= 1;
    }
    if (PARSING > 0) {
      return;
    }
    while (DEFERRED_EXTERNAL.length > 0) {
      var task = DEFERRED_EXTERNAL.shift();
      try {
        task();
      } catch (error) {
        report(error, null);
      }
    }
  };
  // The types of a classic script. A type the list does not name is a data
  // block, and a module waits for the module loader.
  var CLASSIC = {
    '': true,
    'text/javascript': true,
    'application/javascript': true,
    'application/ecmascript': true,
    'application/x-ecmascript': true,
    'application/x-javascript': true,
    'text/ecmascript': true,
    'text/javascript1.0': true,
    'text/javascript1.1': true,
    'text/javascript1.2': true,
    'text/javascript1.3': true,
    'text/javascript1.4': true,
    'text/javascript1.5': true,
    'text/jscript': true,
    'text/livescript': true,
    'text/x-ecmascript': true,
    'text/x-javascript': true
  };

  // The text of a script element is the text of its own text children. A
  // nested script element keeps its text for itself.
