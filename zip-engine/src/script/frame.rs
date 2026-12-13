//! `iframe`: the nested document, its window and its `load` event.
//!
//! The feature-module contract is in [`super`]. The nested document is built on
//! the first read of `contentDocument` or `contentWindow`, so `document` and
//! the element bindings stay unchanged.
//!
//! A `srcdoc` is parsed directly. A `src` asks the host for its source through
//! [`super::load_frame_source`], because the engine reads no file and opens no
//! socket itself; a source the host does not have gives an empty HTML document,
//! and the `load` event then says that the frame is ready, not that the resource
//! arrived.

use super::bindings::{error, set_function, string};
use crate::error::EngineError;
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};

/// The frame surface of one realm.
///
/// The classes are installed before the global `document` exists, so nothing
/// here reads it: the element prototype comes from the class table, and the
/// `load` event follows the tree writes and the source attributes.
const FRAMES: &str = r#"
(function () {
  'use strict';

  if (globalThis.__zipFrameClasses === true) {
    return;
  }
  globalThis.__zipFrameClasses = true;

  var ELEMENT = globalThis.__zipPrototypes.element;
  var NODE = globalThis.__zipPrototypes.node;
  var FRAGMENT = globalThis.__zipPrototypes.fragment;
  var TREE = NODE;

  var DOCUMENTS = new WeakMap();
  var WINDOWS = new WeakMap();
  // The frame that built a document, so `document.defaultView` reaches the
  // window of the frame before anything else reads `contentWindow`.
  var FRAMES_OF = new WeakMap();
  var SOURCES = new WeakMap();
  var FIRED = new WeakMap();
  var PENDING = new WeakMap();

  // The source of a frame decides its content: a `srcdoc` is parsed, and a
  // `src` asks the host for the text. A source the host does not have gives an
  // empty document.
  function sourceOf(frame) {
    var srcdoc = frame.getAttribute('srcdoc');
    if (srcdoc !== null) {
      return 'srcdoc:' + srcdoc;
    }
    var src = frame.getAttribute('src');
    return src === null ? '' : 'src:' + src;
  }

  function textOf(source) {
    if (source.slice(0, 7) === 'srcdoc:') {
      return source.slice(7);
    }
    if (source.slice(0, 4) !== 'src:') {
      return '';
    }
    var url = source.slice(4);
    if (url === '' || url === 'about:blank') {
      return '';
    }
    var loaded = globalThis.__zipLoadFrameSource(url);
    return typeof loaded === 'string' ? loaded : '';
  }

  // An XML, SVG or XHTML resource is parsed as XML, like a browser does; any
  // other source is HTML. A source the XML parser rejects falls back to HTML,
  // which gives the document a `body` that a test can still walk.
  function buildDocument(source) {
    var url = source.slice(0, 4) === 'src:' ? source.slice(4) : '';
    var path = url.split('?')[0].split('#')[0];
    if (/\.(xml|svg|xhtml)$/i.test(path)) {
      var parsed = globalThis.__zipParseXML(textOf(source));
      if (parsed !== null && parsed !== undefined) {
        return globalThis.__zipDocumentObject(parsed);
      }
    }
    return globalThis.__zipDocumentObject(globalThis.__zipParseHTML(textOf(source)));
  }

  function reset(frame, source) {
    SOURCES.set(frame, source);
    DOCUMENTS.delete(frame);
    WINDOWS.delete(frame);
    FIRED.delete(frame);
  }

  // Drops the old content when the frame reaches another source, as a
  // navigation would.
  function documentOf(frame) {
    var source = sourceOf(frame);
    if (SOURCES.get(frame) !== source) {
      reset(frame, source);
    }
    var document_ = DOCUMENTS.get(frame);
    if (document_ === undefined) {
      document_ = buildDocument(source);
      DOCUMENTS.set(frame, document_);
      // A second frame of the same source gets its own document, and the first
      // entry stays: the map only answers a document that a caller holds.
      FRAMES_OF.set(document_, frame);
      runScripts(frame, document_);
    }
    return document_;
  }

  // The values the scripts of a frame leave on the realm globals. A browser
  // gives each frame a realm of its own; this engine runs every document in the
  // page realm, so a call through the window of a frame installs the values
  // that frame wrote, and moves back what the call wrote when it ends.
  var STATES = new WeakMap();
  var SCRIPTED = new WeakSet();

  function stateOf(frame) {
    var state = STATES.get(frame);
    if (state === undefined) {
      state = { values: Object.create(null) };
      STATES.set(frame, state);
    }
    return state;
  }

  // The own data properties of the realm global, which are the variables a
  // script can read.
  function realmValues() {
    var names = Object.getOwnPropertyNames(globalThis);
    var values = Object.create(null);
    for (var index = 0; index < names.length; index++) {
      var name = names[index];
      if (name === 'document' || name === 'window' || name === 'self') {
        continue;
      }
      try {
        values[name] = globalThis[name];
      } catch (problem) {
        // A global with a throwing reader keeps no value of its own.
      }
    }
    return values;
  }

  // Runs `body` as the scripts of `frame` see the realm: its last values, its
  // document and its window. The values the body changes become the values of
  // the frame, and the realm gets its own values back.
  function withFrame(frame, body) {
    var window_ = windowOf(frame);
    var state = stateOf(frame);
    var before = realmValues();
    var savedDocument = globalThis.document;
    var savedWindow = globalThis.window;
    var savedSelf = globalThis.self;
    for (var name in state.values) {
      try {
        globalThis[name] = state.values[name];
      } catch (problem) {
        // A name the realm refuses keeps no value of the frame.
      }
    }
    globalThis.document = documentOf(frame);
    globalThis.window = window_;
    globalThis.self = window_;
    try {
      return body();
    } finally {
      var after = realmValues();
      for (var key in after) {
        if (after[key] === before[key]) {
          continue;
        }
        state.values[key] = after[key];
        if (key in before) {
          try {
            globalThis[key] = before[key];
          } catch (problem) {
            // A frozen name keeps the value the body wrote.
          }
        } else {
          try {
            delete globalThis[key];
          } catch (problem) {
            // A name a script declared stays where the declaration put it.
          }
        }
      }
      globalThis.document = savedDocument;
      globalThis.window = savedWindow;
      globalThis.self = savedSelf;
    }
  }

  // Runs the scripts of a frame document once, in tree order, as the parser of
  // a browser does. A script that throws leaves no trace here: a browser reports
  // the error and loads the document.
  function runScripts(frame, document_) {
    if (SCRIPTED.has(document_)) {
      return;
    }
    SCRIPTED.add(document_);
    if (typeof document_.querySelectorAll !== 'function') {
      return;
    }
    var scripts = document_.querySelectorAll('script');
    for (var index = 0; index < scripts.length; index++) {
      var script = scripts[index];
      var type = script.getAttribute('type');
      if (type !== null && type !== '' && !/java|ecma/i.test(type)) {
        continue;
      }
      var source = script.getAttribute('src');
      var text = source === null
        ? script.textContent
        : globalThis.__zipLoadFrameSource(source);
      if (typeof text !== 'string' || text.replace(/\s/g, '') === '') {
        continue;
      }
      withFrame(frame, function () {
        globalThis.__zipRunFrameScript(text);
      });
    }
  }

  // The window of a frame inherits the page window, so it has the timers and
  // the event methods of the page, and its own `document`, `parent`, `top` and
  // `frameElement`. A call through the window runs as its frame: the property
  // of the frame that a script wrote wins, and a function runs with the frame
  // values installed.
  function windowOf(frame) {
    var window_ = WINDOWS.get(frame);
    if (window_ !== undefined) {
      return window_;
    }
    var target = Object.create(globalThis);
    var bound = new Map();
    window_ = new Proxy(target, {
      get: function (object, key) {
        if (key === 'document') {
          return documentOf(frame);
        }
        var state = STATES.get(frame);
        // A value the scripts of the frame wrote wins over the realm value, and
        // a function of the frame runs as its frame, however it got here.
        var value = state !== undefined && key in state.values
          ? state.values[key]
          : object[key];
        if (key === 'window' || key === 'self' || key === 'parent' || key === 'top' ||
            key === 'frameElement' || typeof value !== 'function') {
          return value;
        }
        // A class or a constructor keeps its identity: a test asserts
        // `exception.constructor === win.DOMException`, and a wrapper of the
        // constructor would not be that. A helper of the page starts with a
        // lowercase letter, as `setupRangeTests` does, and runs as the frame.
        if (/^[A-Z]/.test(String(value.name))) {
          return value;
        }
        var cached = bound.get(key);
        if (cached !== undefined && cached.value === value) {
          return cached.call;
        }
        var call = new Proxy(value, {
          apply: function (callable, thisArgument, arguments_) {
            return withFrame(frame, function () {
              return Reflect.apply(callable, thisArgument, arguments_);
            });
          }
        });
        bound.set(key, { value: value, call: call });
        return call;
      },
      set: function (object, key, value) {
        if (key === 'window' || key === 'self' || key === 'parent' || key === 'top' ||
            key === 'frameElement') {
          object[key] = value;
          return true;
        }
        stateOf(frame).values[key] = value;
        return true;
      }
    });
    target.window = window_;
    target.self = window_;
    target.parent = globalThis;
    target.top = globalThis;
    target.frameElement = frame;
    // The page window has no event target of its own, so the window of a
    // frame keeps its own listeners: only `load` reaches it today.
    var listeners = [];
    target.addEventListener = function (type, listener) {
      if (typeof listener === 'function' || (listener && typeof listener.handleEvent === 'function')) {
        listeners.push({ type: String(type), listener: listener });
      }
    };
    target.removeEventListener = function (type, listener) {
      listeners = listeners.filter(function (entry) {
        return entry.type !== String(type) || entry.listener !== listener;
      });
    };
    target.dispatchEvent = function (event) {
      var type = String(event.type);
      var copy = listeners.slice();
      for (var index = 0; index < copy.length; index++) {
        if (copy[index].type !== type) {
          continue;
        }
        var listener = copy[index].listener;
        try {
          if (typeof listener === 'function') {
            listener.call(window_, event);
          } else {
            listener.handleEvent(event);
          }
        } catch (problem) {
          setTimeout(function () { throw problem; }, 0);
        }
      }
      return true;
    };
    WINDOWS.set(frame, window_);
    return window_;
  }

  function fire(frame, source) {
    // The window of a frame is built on demand, with its own realm and its
    // classes. A frame that nobody reads, such as a clone of a page in a test,
    // must not pay for that: only an existing window hears its `load`.
    var window_ = WINDOWS.get(frame);
    var event = new Event('load');
    // A handler that runs here can set the source of another frame. `load` is a
    // task in a browser, so that second frame waits for this one to finish.
    FIRING += 1;
    try {
      frame.dispatchEvent(event);
      if (window_ !== undefined) {
        window_.dispatchEvent(new Event('load'));
      }
      var handler = frame.onload;
      if (typeof handler === 'function') {
        handler.call(frame, event);
      }
      if (window_ !== undefined && typeof window_.onload === 'function') {
        window_.onload.call(window_, new Event('load'));
      }
    } finally {
      FIRING -= 1;
    }
  }

  // One `load` per source. A handler that already exists runs at once; without
  // one the event waits for a microtask, so a handler that the test sets right
  // after the insertion still sees it. A frame that leaves the document before
  // the microtask fires nothing, and fires when it comes back.
  // The number of `load` handlers that are running now.
  var FIRING = 0;

  function schedule(frame) {
    var source = sourceOf(frame);
    if (PENDING.get(frame) === source || FIRED.get(frame) === source) {
      return;
    }
    if (!frame.isConnected) {
      return;
    }
    if (typeof frame.onload === 'function' && FIRING === 0) {
      if (SOURCES.get(frame) !== source) {
        reset(frame, source);
      }
      FIRED.set(frame, source);
      fire(frame, source);
      return;
    }
    PENDING.set(frame, source);
    Promise.resolve().then(function () {
      PENDING.delete(frame);
      if (!frame.isConnected) {
        return;
      }
      if (sourceOf(frame) !== source || FIRED.get(frame) === source) {
        return;
      }
      if (SOURCES.get(frame) !== source) {
        reset(frame, source);
      }
      FIRED.set(frame, source);
      fire(frame, source);
    });
  }

  // Collects the elements of a fragment, before the call empties it.
  function collectFrames(node, into) {
    if (node === null || typeof node !== 'object' || node.nodeType !== 11) {
      return;
    }
    for (var child = node.firstChild; child !== null; child = child.nextSibling) {
      if (child.nodeType === 1) {
        into.push(child);
      }
    }
  }

  // Walks what a tree write brings into the document.
  function noteTree(node) {
    if (node === null || typeof node !== 'object') {
      return;
    }
    if (node.nodeType === 1 && node.localName === 'iframe') {
      schedule(node);
      return;
    }
    if (node.nodeType !== 11 && node.nodeType !== 1) {
      return;
    }
    // A fragment or a subtree can hold a frame; walk the children, because a
    // fragment has no selector method and no `firstElementChild`.
    for (var child = node.firstChild; child !== null; child = child.nextSibling) {
      if (child.nodeType === 1) {
        noteTree(child);
      }
    }
  }

  // The tree methods are installed after the modules, so the wrapper of this
  // module is written first and reaches the current function when it runs: the
  // wrapper of the other modules still applies, and none is lost.
  function wrapTree(target, name) {
    var known = target[name];
    if (typeof known === 'function' && known.__zipFrameWrap) {
      return;
    }
    var original = typeof known === 'function' ? known : null;
    var wrapped = function () {
      // A fragment is empty once its children move, so its children are read
      // before the call and noted after it.
      var carried = [];
      for (var index = 0; index < arguments.length; index++) {
        collectFrames(arguments[index], carried);
      }
      var current = TREE[name];
      var call = typeof current === 'function' ? current : original;
      if (call === null) {
        throw new TypeError(name + ' is not a function');
      }
      var result = call.apply(this, arguments);
      for (index = 0; index < arguments.length; index++) {
        noteTree(arguments[index]);
      }
      for (index = 0; index < carried.length; index++) {
        noteTree(carried[index]);
      }
      return result;
    };
    wrapped.__zipFrameWrap = true;
    Object.defineProperty(target, name, {
      value: wrapped, writable: true, configurable: true
    });
  }

  // `src` and `srcdoc` of a frame are attributes; other elements keep their
  // current surface, where neither property exists.
  Object.defineProperty(ELEMENT, 'src', {
    get: function () {
      return this.localName === 'iframe' ? this.getAttribute('src') || '' : undefined;
    },
    set: function (value) {
      if (this.localName !== 'iframe') {
        return;
      }
      this.setAttribute('src', String(value));
      schedule(this);
    },
    configurable: true
  });
  Object.defineProperty(ELEMENT, 'srcdoc', {
    get: function () {
      return this.localName === 'iframe' ? this.getAttribute('srcdoc') || '' : undefined;
    },
    set: function (value) {
      if (this.localName !== 'iframe') {
        return;
      }
      this.setAttribute('srcdoc', String(value));
      schedule(this);
    },
    configurable: true
  });

  Object.defineProperty(ELEMENT, 'contentDocument', {
    get: function () {
      return this.localName === 'iframe' ? documentOf(this) : null;
    },
    configurable: true
  });
  Object.defineProperty(ELEMENT, 'contentWindow', {
    get: function () {
      return this.localName === 'iframe' ? windowOf(this) : null;
    },
    configurable: true
  });

  // `document.defaultView` of a frame document is the window of its frame. The
  // getter in `bindings` asks here, because only this module knows the frame.
  globalThis.__zipDefaultViewOf = function (viewDocument) {
    var frame = FRAMES_OF.get(viewDocument);
    if (frame === undefined) {
      return null;
    }
    return windowOf(frame);
  };

  // The wrappers sit on `Element.prototype`, not on `Node.prototype`: the node
  // methods are installed after the modules, so a wrapper there would be
  // replaced. Each call reads the current `Node` function, so the wrappers of
  // `range` and of `iterator` still run.
  wrapTree(ELEMENT, 'appendChild');
  wrapTree(ELEMENT, 'insertBefore');
  wrapTree(ELEMENT, 'replaceChild');
  wrapTree(ELEMENT, 'moveBefore');
  wrapTree(ELEMENT, 'append');
  wrapTree(ELEMENT, 'prepend');
  wrapTree(FRAGMENT, 'appendChild');
  wrapTree(FRAGMENT, 'insertBefore');
  wrapTree(FRAGMENT, 'replaceChild');
  wrapTree(FRAGMENT, 'append');
  wrapTree(FRAGMENT, 'prepend');
})();
"#;

/// Installs the `iframe` methods and the source attributes of a frame.
///
/// Compiles the JavaScript of the module. Called once per realm, before the
/// global `document` exists.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), EngineError> {
    let source = string(scope, FRAMES).ok_or_else(|| error("cannot allocate the frame classes"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the frame classes"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the frame classes"))?;
    let global = scope.get_current_context().global(scope);
    set_function(scope, global, "__zipLoadFrameSource", load_frame_source);
    set_function(scope, global, "__zipRunFrameScript", run_frame_script);
    Ok(())
}

/// Runs `__zipRunFrameScript`: one script of a frame document.
///
/// The script runs in the page realm, with the values and the document of its
/// frame installed by the JavaScript of the module. A script that throws is
/// ignored: a browser reports the error and still loads the frame.
fn run_frame_script(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let source = arguments.get(0).to_rust_string_lossy(scope);
    let _ = super::eval_in_scope(scope, &source);
}

/// Runs `__zipLoadFrameSource`: the text of a frame source, or undefined.
///
/// The engine reads nothing itself, so a host that sets no loader, or that does
/// not know the URL, gives undefined and the frame stays empty.
fn load_frame_source(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let url = arguments.get(0).to_rust_string_lossy(scope);
    if let Some(text) = super::load_frame_source(&url)
        && let Some(value) = string(scope, &text)
    {
        return_value.set(value.into());
    }
}
