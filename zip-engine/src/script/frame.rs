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

use super::bindings::{error, node_from_object, set_function, string};
use crate::error::EngineError;
use std::cell::RefCell;
use std::collections::HashMap;
use v8::{Context, FunctionCallbackArguments, Global, Local, Object, PinScope, ReturnValue, Value};

/// The child realm of one frame element and the document it last ran.
///
/// A frame keeps one realm for its whole life: a test that resets the source of
/// the same frame a hundred times must not install the bindings a hundred
/// times. The document is noted, so the scripts of a new one run again.
struct FrameRealm {
    document: u32,
    context: Global<Context>,
}

thread_local! {
    /// The child realm of each frame element, so a frame keeps its globals.
    static REALMS: RefCell<HashMap<u32, FrameRealm>> = RefCell::new(HashMap::new());
}

/// Drops every frame realm of the thread.
///
/// A frame realm lives in the isolate of its page, so `realm` calls this before
/// that isolate goes.
pub(crate) fn clear_realms() {
    REALMS.with(|realms| realms.borrow_mut().clear());
}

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

  function buildDocument(source) {
    return globalThis.__zipDocumentObject(globalThis.__zipParseHTML(textOf(source)));
  }

  // The scripts of a frame document, in document order: the inline code, and
  // the text of an external script through the loader of the host. A source the
  // host does not have is skipped, as a failed request would be.
  function scriptSources(document_) {
    var scripts = [];
    var list = document_.querySelectorAll('script');
    for (var index = 0; index < list.length; index++) {
      var script = list[index];
      var src = script.getAttribute('src');
      if (src === null) {
        scripts.push(script.textContent);
        continue;
      }
      var text = globalThis.__zipLoadFrameSource(src);
      if (typeof text === 'string') {
        scripts.push(text);
      }
    }
    return scripts;
  }

  // The child realm of a frame runs its scripts, so a test can call
  // `contentWindow.setupRangeTests()` and read `window.testRange`. The realm is
  // one V8 context per frame document; the document object stays the one of
  // the page realm, so `contentDocument === contentWindow.document`.
  function realmOf(frame) {
    var document_ = documentOf(frame);
    var sources = scriptSources(document_).join('\u0000');
    return globalThis.__zipFrameRealm(frame, document_, sources);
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
    }
    return document_;
  }

  // The window of a frame inherits the page window, so it has the timers and
  // the event methods of the page, and its own `document`, `parent`, `top` and
  // `frameElement`.
  function windowOf(frame) {
    var window_ = WINDOWS.get(frame);
    if (window_ === undefined) {
      var child = realmOf(frame);
      window_ = child === undefined ? Object.create(globalThis) : child;
      if (child === undefined) {
        window_.document = documentOf(frame);
        window_.window = window_;
        window_.self = window_;
      }
      window_.parent = globalThis;
      window_.top = globalThis;
      window_.frameElement = frame;
      // The page window has no event target of its own, so the window of a
      // frame keeps its own listeners: only `load` reaches it today.
      var listeners = [];
      window_.addEventListener = function (type, listener) {
        if (typeof listener === 'function' || (listener && typeof listener.handleEvent === 'function')) {
          listeners.push({ type: String(type), listener: listener });
        }
      };
      window_.removeEventListener = function (type, listener) {
        listeners = listeners.filter(function (entry) {
          return entry.type !== String(type) || entry.listener !== listener;
        });
      };
      window_.dispatchEvent = function (event) {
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
    }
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
    set_function(scope, global, "__zipFrameRealm", frame_realm);
    Ok(())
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

/// Runs `__zipFrameRealm`: the child realm of one frame document.
///
/// The realm is one V8 context per frame document, created on the first read of
/// the frame's window. The bindings are installed again in that context, so the
/// frame has its own globals, its own `document` and its own classes. The
/// document object is the one the page realm already built, so `contentDocument`
/// and `contentWindow.document` are the same object.
///
/// `sources` holds the scripts of the document, joined by a NUL. Each runs in
/// the frame realm in order; a script that throws leaves the realm usable.
fn frame_realm(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(frame) = arguments.get(0).to_object(scope) else {
        return;
    };
    let Some(document) = arguments.get(1).to_object(scope) else {
        return;
    };
    let (Some(frame_id), Some(document_id)) = (
        node_from_object(scope, frame),
        node_from_object(scope, document),
    ) else {
        return;
    };
    let sources = arguments.get(2).to_rust_string_lossy(scope);
    let known = REALMS.with(|realms| {
        realms
            .borrow()
            .get(&frame_id.get())
            .map(|known| (known.document, known.context.clone()))
    });
    if let Some((known_document, known_context)) = known {
        let context = Local::new(scope, &known_context);
        if known_document == document_id.get() {
            return_value.set(context.global(scope).into());
            return;
        }
        let global = context.global(scope);
        let scope = &mut v8::ContextScope::new(scope, context);
        set_property(scope, global, "document", document.into());
        run_scripts(scope, &sources);
        REALMS.with(|realms| {
            realms.borrow_mut().insert(
                frame_id.get(),
                FrameRealm {
                    document: document_id.get(),
                    context: Global::new(scope, context),
                },
            );
        });
        return_value.set(global.into());
        return;
    }
    let page = document
        .get_creation_context(scope)
        .map(|context| context.global(scope));
    let context = Context::new(scope, Default::default());
    let scope = &mut v8::ContextScope::new(scope, context);
    if super::bindings::install(scope, context).is_err() {
        return;
    }
    let global = context.global(scope);
    // The same token as the page: a frame is the same origin, so the page can
    // read its functions and the frame can read the page globals.
    if let Some(page) = page {
        context.set_security_token(page.into());
        // The page globals stay reachable: the child realm has no timers of its
        // own, and the suite reads `setTimeout` from a frame.
        global.set_prototype(scope, page.into());
        set_property(scope, global, "parent", page.into());
        set_property(scope, global, "top", page.into());
    }
    set_property(scope, global, "document", document.into());
    run_scripts(scope, &sources);
    REALMS.with(|realms| {
        realms.borrow_mut().insert(
            frame_id.get(),
            FrameRealm {
                document: document_id.get(),
                context: Global::new(scope, context),
            },
        );
    });
    return_value.set(global.into());
}

/// Runs the scripts of one frame document, in order.
///
/// A script that throws is not fatal: the frame keeps the globals it made, and
/// the `load` event still says that the frame is ready.
fn run_scripts(scope: &mut PinScope<'_, '_>, sources: &str) {
    for source in sources.split('\0') {
        let _ = super::eval_in_scope(scope, source);
    }
}

/// Sets one global property of a frame realm.
fn set_property(
    scope: &mut PinScope<'_, '_>,
    global: Local<'_, Object>,
    name: &str,
    value: Local<'_, Value>,
) {
    if let Some(key) = string(scope, name) {
        global.set(scope, key.into(), value);
    }
}
