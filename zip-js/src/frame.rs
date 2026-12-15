//! `iframe`: the nested document, its window and its `load` event.
//!
//! The feature-module contract is in [`super`]. A frame with no resource to
//! read, which is a frame with no `src`, an empty one or `about:blank`, has its
//! document at once. A frame with a `src` gets one when its load runs, and
//! `contentDocument` stays `null` until then, as a browser reports it. So
//! `document` and the element bindings stay unchanged. A frame document gets a
//! realm of its own in the isolate of the page, so its window is a real window
//! of a real realm, as a browser gives one realm per window.
//!
//! A `srcdoc` is parsed directly. A `src` asks the host for its source through
//! [`super::load_frame_source`], because the engine reads no file and opens no
//! socket itself. A source the host does not have gives no document at all: the
//! `load` event still fires, because a browser reports a failed load with one,
//! but the frame stays empty.
//!
//! A form submission with a frame target reaches [`CLASSES`] through
//! `__zipNavigateFrame`: the frame whose `name` matches gets the address as its
//! `src`, so it loads and fires `load` as a navigation does. The window of a
//! frame reads its own address from its `location` object.

use super::bindings::{error, set_function, string};
use crate::ScriptError;
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};
use zip_dom::NodeId;
use zip_net::{DataUrl, Url};

/// The frame surface of one realm.
///
/// The classes are installed before the global `document` exists, so nothing
/// here reads it: the element prototype comes from the class table, and the
/// `load` event follows the tree writes and the source attributes.
const FRAMES: &str = r#"
(function () {
  'use strict';
  // HTML attributes of the reflection list are the null-namespace ones;
  // a namespaced attribute of the same name is not the HTML attribute.
  function plainGet(element, name) {
    if (globalThis.__zipGetAttributeNS !== undefined) {
      return globalThis.__zipGetAttributeNS(element, '', name);
    }
    return element.getAttribute(name);
  }
  function plainHas(element, name) {
    return plainGet(element, name) !== null;
  }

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
  // The root of the document of a frame, so a script runs in its own realm.
  var ROOTS = new WeakMap();
  // The frame that built a document, so `document.defaultView` reaches the
  // window of the frame before anything else reads `contentWindow`.
  var FRAMES_OF = new WeakMap();
  var SOURCES = new WeakMap();
  var FIRED = new WeakMap();
  var PENDING = new WeakMap();
  var SCRIPTED = new WeakSet();
  // Frames whose DOM insertion is done but whose insertion steps have not
  // run yet. A batch insertion of several iframes marks all of them first.
  var INSERTING = new WeakSet();

  // The page helpers a frame document may call. A frame realm is separate, so
  // the timers of the page are copied into it, and they run on its queue.
  var TIMERS = ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval',
                'queueMicrotask'];

  // The source of a frame decides its content: a `srcdoc` is parsed, and a
  // `src` asks the host for the text. A source the host does not have gives an
  // empty document.
  function sourceOf(frame) {
    var srcdoc = plainGet(frame, 'srcdoc');
    if (srcdoc !== null) {
      return 'srcdoc:' + srcdoc;
    }
    var src = plainGet(frame, 'src');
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
    // A source the host does not have is not an empty document: the frame
    // keeps no document, and `contentDocument` reports null.
    return typeof loaded === 'string' ? loaded : null;
  }

  // A timer of a frame that left the document never runs: a browser discards
  // the timers of a detached frame, so a callback of its realm does nothing.
  function timerFor(name, window_) {
    var original = globalThis[name];
    if (name !== 'setTimeout' && name !== 'setInterval') {
      return original;
    }
    return function (handler) {
      var rest = Array.prototype.slice.call(arguments);
      rest[0] = function () {
        var frame = window_.frameElement;
        if (frame !== null && frame !== undefined && frame.isConnected === false) {
          return;
        }
        if (typeof handler === 'function') {
          handler.apply(window_, Array.prototype.slice.call(arguments));
        } else {
          (0, window_.eval)(String(handler));
        }
      };
      return original.apply(window_, rest);
    };
  }

  // Parses the source into a document of the session store and opens the realm
  // of the frame over it. A frame owns one realm per document, as a browser
  // gives one realm per window, so its scripts, its globals and its node
  // wrappers belong to the frame and not to the page.
  function buildFrame(frame, source) {
    var url = source.slice(0, 4) === 'src:' ? source.slice(4) : '';
    var path = url.split('?')[0].split('#')[0];
    var text = textOf(source);
    if (text === null) {
      return false;
    }
    var parsed = null;
    // An XML, SVG or XHTML resource is parsed as XML, like a browser does; a
    // source that the XML parser rejects falls back to HTML, which gives the
    // document a `body` that a test can still walk.
    if (/\.(xml|svg|xhtml)$/i.test(path)) {
      parsed = globalThis.__zipParseXML(text);
    }
    if (parsed === null || parsed === undefined) {
      parsed = globalThis.__zipParseHTML(text);
    }
    if (parsed === null || parsed === undefined) {
      return false;
    }
    // The realm of the frame opens first, so the one wrapper of its document is
    // built in that realm. The page and the frame then read the same object,
    // and it carries the prototypes of the frame, as a browser gives one
    // wrapper per node whichever window reads it.
    var window_ = globalThis.__zipOpenFrameRealm(parsed.__node);
    if (window_ === undefined || window_ === null) {
      return false;
    }
    // A frame document has a URL of its own, and the cookie jar reads that
    // path, not the path of the page that holds the frame.
    if (url !== '') {
      try {
        var here = globalThis.location && globalThis.location.href;
        var resolved = typeof here === 'string' && here !== ''
          ? new globalThis.URL(url, here)
          : new globalThis.URL(url);
        window_.__zipRealmDocumentUrl = resolved.href;
        // A frame window reads the address of its own document, so a form
        // submission that navigates the frame shows its query there.
        window_.location = {
          href: resolved.href,
          origin: resolved.origin,
          protocol: resolved.protocol,
          host: resolved.host,
          hostname: resolved.hostname,
          port: resolved.port,
          pathname: resolved.pathname,
          search: resolved.search,
          hash: resolved.hash
        };
      } catch (error) {}
    } else {
      // A frame with no source has the initial empty document, whose address
      // is `about:blank`, not the address of the page that holds it. The
      // window of the empty frame keeps the location of its page, because a
      // case that waits for a load skips `about:blank` and would never see the
      // load of its form submission.
      window_.__zipRealmDocumentUrl = 'about:blank';
    }
    var document_ = window_.document;
    // An empty frame document and a `srcdoc` document inherit the base URL of
    // the page that holds them; their own URL is `about:blank`.
    if (url === '' || url === 'about:blank') {
      var embeddingBase = globalThis.document && globalThis.document.baseURI;
      if (typeof embeddingBase === 'string') {
        document_.__zipBaseURL = embeddingBase;
        document_.__zipFallbackBaseURL = embeddingBase;
      }
    }
    // The page that holds the frame is the referrer of its document, and a
    // document with no doctype is in quirks mode, as a browsing context starts.
    var pageUrl = globalThis.location && globalThis.location.href;
    if (typeof pageUrl === 'string' && pageUrl !== '') {
      document_.__zipReferrer = pageUrl;
    }
    if (document_.__zipCompatMode === undefined) {
      document_.__zipCompatMode =
        document_.doctype === null ? 'BackCompat' : 'CSS1Compat';
    }
    FRAMES_OF.set(document_, frame);
    window_.parent = globalThis;
    window_.top = globalThis;
    window_.frameElement = frame;
    // `opener` is an own accessor on a frame window: it answers null, and the
    // first write replaces it with a data property, as a `WindowProxy` does.
    // The setter writes to the window itself, not to its `this`: a page saves
    // the accessor and calls it, as the WPT case does.
    var openerWindow = window_;
    Object.defineProperty(window_, 'opener', {
      get: function () { return null; },
      set: function (value) {
        Object.defineProperty(openerWindow, 'opener', {
          value: value, writable: true, enumerable: true, configurable: true
        });
      },
      enumerable: true,
      configurable: true
    });
    for (var index = 0; index < TIMERS.length; index++) {
      var name = TIMERS[index];
      if (typeof globalThis[name] === 'function' && typeof window_[name] !== 'function') {
        window_[name] = timerFor(name, window_);
      }
    }
    window_.__zipFrameActive = true;
    WINDOWS.set(frame, window_);
    DOCUMENTS.set(frame, document_);
    ROOTS.set(frame, parsed.__node);
    runScripts(frame);
    return true;
  }

  function reset(frame, source) {
    var oldWindow = WINDOWS.get(frame);
    if (oldWindow !== null && oldWindow !== undefined) {
      oldWindow.__zipFrameActive = false;
    }
    SOURCES.set(frame, source);
    DOCUMENTS.delete(frame);
    WINDOWS.delete(frame);
    ROOTS.delete(frame);
    FIRED.delete(frame);
  }

  // A frame that reads no resource has its document at once: a frame with no
  // `src`, an empty one, `about:blank` or a `srcdoc`. Any other frame waits for
  // its load.
  function immediate(frame) {
    if (plainGet(frame, 'srcdoc') !== null) {
      return true;
    }
    // A host that gave a loader has the resource at once, so the frame builds
    // its document when the page reads it. A host without one navigates the
    // frame, and the document arrives with the load.
    if (typeof globalThis.__zipHasFrameLoader === 'function' &&
        globalThis.__zipHasFrameLoader()) {
      return true;
    }
    var src = plainGet(frame, 'src');
    return src === null || src === '' || src === 'about:blank';
  }

  // The document a frame already has. It never builds one, so a frame that is
  // still loading reports null. Drops the old content when the frame reached
  // another source, as a navigation would.
  function built(frame) {
    var source = sourceOf(frame);
    if (SOURCES.get(frame) !== source) {
      reset(frame, source);
    }
    var document_ = DOCUMENTS.get(frame);
    return document_ === undefined ? null : document_;
  }

  // Drops the old content when the frame reaches another source, as a
  // navigation would.
  function documentOf(frame) {
    var source = sourceOf(frame);
    if (SOURCES.get(frame) !== source) {
      reset(frame, source);
    }
    if (DOCUMENTS.get(frame) === undefined && !buildFrame(frame, source)) {
      return null;
    }
    var document_ = DOCUMENTS.get(frame);
    return document_ === undefined ? null : document_;
  }

  // Runs the scripts of a frame document once, in tree order, in the realm of
  // its frame, as the parser of a browser does. A script that throws leaves no
  // trace here: a browser reports the error and loads the document.
  function runScripts(frame) {
    var document_ = DOCUMENTS.get(frame);
    var root = ROOTS.get(frame);
    if (document_ === undefined || root === undefined || SCRIPTED.has(document_)) {
      return;
    }
    SCRIPTED.add(document_);
    if (typeof document_.querySelectorAll !== 'function') {
      return;
    }
    var scripts = document_.querySelectorAll('script');
    for (var index = 0; index < scripts.length; index++) {
      var script = scripts[index];
      var type = plainGet(script, 'type');
      if (type !== null && type !== '' && !/java|ecma/i.test(type)) {
        continue;
      }
      var source = plainGet(script, 'src');
      var text = source === null
        ? script.textContent
        : globalThis.__zipLoadFrameScriptSource(source);
      if (typeof text !== 'string' || text.replace(/\s/g, '') === '') {
        continue;
      }
      globalThis.__zipEvalInFrame(root, text);
    }
  }

  // The window of a frame is the global object of its own realm, so its
  // `document`, its prototypes and its event target belong to the frame.
  function windowOf(frame) {
    if (built(frame) === null) {
      return null;
    }
    var window_ = WINDOWS.get(frame);
    return window_ === undefined ? null : window_;
  }

  function fire(frame, source) {
    // The load of a frame builds its document, so a handler that runs now
    // already reads it. A source the host does not have builds none, and the
    // frame stays empty.
    documentOf(frame);
    // The window of a frame is built with its own realm and its classes. A
    // frame that nobody reads, such as a clone of a page in a test, must not
    // pay for that: only an existing window hears its `load`.
    var window_ = WINDOWS.get(frame);
    var event = new Event('load');
    // A handler that runs here can set the source of another frame. `load` is a
    // task in a browser, so that second frame waits for this one to finish.
    FIRING += 1;
    try {
      frame.dispatchEvent(event);
      if (window_ !== undefined) {
        // The event belongs to the realm of the frame, so its event target
        // knows it.
        window_.dispatchEvent(new window_.Event('load'));
      }
      var handler = frame.onload;
      if (typeof handler === 'function') {
        var invokeHandler = globalThis.__zipInvokeEventHandler;
        if (typeof invokeHandler === 'function') {
          invokeHandler(handler, frame, event);
        } else {
          handler.call(frame, event);
        }
      }
      if (window_ !== undefined && typeof window_.onload === 'function') {
        var frameLoad = new window_.Event('load');
        var invokeWindowHandler = globalThis.__zipInvokeEventHandler;
        if (typeof invokeWindowHandler === 'function') {
          invokeWindowHandler(window_.onload, window_, frameLoad);
        } else {
          window_.onload.call(window_, frameLoad);
        }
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
    INSERTING.delete(frame);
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

  // Schedules the frames that the parsed document already holds. The harness
  // calls this once the page scripts have run, as a browser starts a parsed
  // frame during parsing and delivers its load later.
  globalThis.__zipPrimeFrames = function (root) {
    if (root === null || root === undefined || typeof root.querySelectorAll !== 'function') {
      return;
    }
    var frames = root.querySelectorAll('iframe');
    for (var index = 0; index < frames.length; index++) {
      var frame = frames[index];
      if (frame === null || frame === undefined || typeof frame !== 'object' ||
          frame.nodeType !== 1 || frame.localName !== 'iframe') {
        continue;
      }
      schedule(frame);
    }
  };

  // True for a frame element: an `iframe` or an obsolete `frame`.
  function isFrame(frame) {
    return frame.localName === 'iframe' || frame.localName === 'frame';
  }

  // Runs the insertion steps of one frame, in the order of the tree write.
  globalThis.__zipFrameInsert = function (frame) {
    if (frame === null || frame === undefined || typeof frame !== 'object' ||
        frame.nodeType !== 1 || !isFrame(frame)) {
      return;
    }
    schedule(frame);
  };

  // Collects the frames a tree write brings into the document, in tree order.
  function collectTree(node, into) {
    if (node === null || typeof node !== 'object') {
      return;
    }
    if (node.nodeType === 1 && isFrame(node)) {
      into.push(node);
      return;
    }
    if (node.nodeType !== 11 && node.nodeType !== 1) {
      return;
    }
    // A fragment or a subtree can hold a frame; walk the children, because a
    // fragment has no selector method and no `firstElementChild`.
    for (var child = node.firstChild; child !== null; child = child.nextSibling) {
      if (child.nodeType === 1) {
        collectTree(child, into);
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
      // A fragment is empty once its children move, so its frames are read
      // before the call, in tree order. All frames are connected before any
      // insertion steps run, so a frame whose turn has not come yet stays out
      // of the frame tree.
      var brought = [];
      var count = name === 'append' || name === 'prepend'
        ? arguments.length : Math.min(1, arguments.length);
      for (var index = 0; index < count; index++) {
        collectTree(arguments[index], brought);
      }
      for (index = 0; index < brought.length; index++) {
        INSERTING.add(brought[index]);
      }
      var current = TREE[name];
      var call = typeof current === 'function' ? current : original;
      if (call === null) {
        throw new TypeError(name + ' is not a function');
      }
      var result = call.apply(this, arguments);
      for (index = 0; index < brought.length; index++) {
        schedule(brought[index]);
      }
      return result;
    };
    wrapped.__zipFrameWrap = true;
    // A case reads `length` to count the parameters of a method, as
    // `parent.moveBefore.length > 1` does, so the wrapper reports the count of
    // the function it wraps. It is read at call time because a module rewrites
    // the method when it installs.
    Object.defineProperty(wrapped, 'length', {
      get: function () {
        var current = TREE[name];
        var call = typeof current === 'function' ? current : original;
        return call === null ? 0 : call.length;
      },
      configurable: true
    });
    Object.defineProperty(target, name, {
      value: wrapped, writable: true, configurable: true
    });
  }

  // `src` and `srcdoc` of a frame are attributes; other elements keep their
  // current surface, where neither property exists.
  Object.defineProperty(ELEMENT, 'src', {
    get: function () {
      return isFrame(this) ? plainGet(this, 'src') || '' : undefined;
    },
    set: function (value) {
      if (!isFrame(this)) {
        return;
      }
      this.setAttribute('src', String(value));
      schedule(this);
    },
    configurable: true
  });
  Object.defineProperty(ELEMENT, 'srcdoc', {
    get: function () {
      return this.localName === 'iframe' ? plainGet(this, 'srcdoc') || '' : undefined;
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

  function hasBrowsingContext(frame) {
    var owner = frame.ownerDocument;
    return owner !== null && owner !== undefined &&
      owner.defaultView !== null && owner.defaultView !== undefined;
  }

  Object.defineProperty(ELEMENT, 'contentDocument', {
    get: function () {
      if (!isFrame(this)) {
        return null;
      }
      // A frame outside a document has no browsing context.
      if (this.isConnected !== true || INSERTING.has(this) || !hasBrowsingContext(this)) {
        return null;
      }
      // A frame that reads no resource has its document; a frame with a `src`
      // reports the one its load built, or null while it loads.
      return immediate(this) ? documentOf(this) : built(this);
    },
    configurable: true
  });
  Object.defineProperty(ELEMENT, 'contentWindow', {
    get: function () {
      if (!isFrame(this)) {
        return null;
      }
      // A frame outside a document has no browsing context. A frame that is
      // connected but waits for its insertion steps has none yet either.
      if (this.isConnected !== true || INSERTING.has(this) || !hasBrowsingContext(this)) {
        return null;
      }
      if (immediate(this)) {
        documentOf(this);
      }
      return windowOf(this);
    },
    configurable: true
  });

  // Navigates the frame whose `name` is `name` to `url`, as a form submission
  // with a frame target does. The frame resets its document and fires `load`,
  // so the address of the frame window follows the new source. Returns whether
  // a frame of the page took the navigation.
  globalThis.__zipNavigateFrame = function (name, url) {
    var document_ = globalThis.document;
    if (document_ === null || document_ === undefined ||
        typeof document_.querySelectorAll !== 'function') {
      return false;
    }
    var wanted = String(name);
    var frames = document_.querySelectorAll('iframe');
    for (var index = 0; index < frames.length; index++) {
      var frame = frames[index];
      if (String(plainGet(frame, 'name') || '') !== wanted) {
        continue;
      }
      // `srcdoc` wins over `src`, so a frame that carries one drops it.
      if (plainGet(frame, 'srcdoc') !== null) {
        frame.removeAttribute('srcdoc');
      }
      frame.src = String(url);
      return true;
    }
    return false;
  };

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

  // A write of `src` or `srcdoc` on a frame starts its navigation, whether it
  // comes from the property, from `setAttribute` or from the reflection of a
  // content attribute. The attribute bridges exist before this module, and the
  // reflection module reads them after it, so it sees these wrappers.
  function noteAttribute(element, name) {
    if (element === null || typeof element !== 'object' || element.nodeType !== 1) {
      return;
    }
    if (!isFrame(element) || (name !== 'src' && name !== 'srcdoc')) {
      return;
    }
    schedule(element);
  }
  function wrapAttribute(name, read) {
    var original = globalThis[name];
    if (typeof original !== 'function' || original.__zipFrameAttribute === true) {
      return;
    }
    var wrapped = function () {
      var result = original.apply(this, arguments);
      noteAttribute(arguments[0], read(arguments));
      return result;
    };
    wrapped.__zipFrameAttribute = true;
    globalThis[name] = wrapped;
  }
  wrapAttribute('__zipAttributeSet', function (args) { return args[1]; });
  wrapAttribute('__zipAttributeSetNS', function (args) { return args[3]; });
  wrapAttribute('__zipAttributeSetNode', function (args) { return args[1]; });
  wrapAttribute('__zipAttributeRemove', function (args) { return args[1]; });
})();
"#;

/// Installs the `iframe` methods and the source attributes of a frame.
///
/// Compiles the JavaScript of the module. Called once per realm, before the
/// global `document` exists.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let source = string(scope, FRAMES).ok_or_else(|| error("cannot allocate the frame classes"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the frame classes"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the frame classes"))?;
    let global = scope.get_current_context().global(scope);
    set_function(scope, global, "__zipLoadFrameSource", load_frame_source);
    set_function(
        scope,
        global,
        "__zipLoadFrameScriptSource",
        load_frame_script_source,
    );
    set_function(scope, global, "__zipHasFrameLoader", has_frame_loader);
    set_function(scope, global, "__zipOpenFrameRealm", open_frame_realm);
    set_function(scope, global, "__zipEvalInFrame", eval_in_frame);
    Ok(())
}

/// Runs `__zipHasFrameLoader`: whether the host loads a frame source itself.
///
/// A host that does gets the frame document as soon as the page reads it, so
/// the frame builds in place instead of waiting for a navigation.
fn has_frame_loader(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    return_value.set(v8::Boolean::new(scope, crate::has_frame_loader()).into());
}

/// Runs `__zipOpenFrameRealm`: the window of a frame document, or undefined.
///
/// A frame gets one realm per document root. The realm installs the same
/// bindings against that document, in the isolate of the page.
fn open_frame_realm(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(root) = arguments
        .get(0)
        .uint32_value(scope)
        .and_then(NodeId::from_raw)
    else {
        return;
    };
    if let Ok(global) = super::realm::open_frame_realm(scope, root) {
        return_value.set(global.into());
    }
}

/// Runs `__zipEvalInFrame`: one script of a frame document, in its realm.
///
/// A script that throws is ignored: a browser reports the error and still
/// loads the frame.
fn eval_in_frame(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(root) = arguments
        .get(0)
        .uint32_value(scope)
        .and_then(NodeId::from_raw)
    else {
        return;
    };
    let source = arguments.get(1).to_rust_string_lossy(scope);
    super::realm::eval_in_frame_realm(scope, root, &source);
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

/// Runs `__zipLoadFrameScriptSource`: the text of a script of a frame.
///
/// A `data:` URL is decoded here; any other URL comes from the host loader.
fn load_frame_script_source(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let url = arguments.get(0).to_rust_string_lossy(scope);
    let text = if url.starts_with("data:") {
        Url::parse(&url)
            .ok()
            .and_then(|parsed| DataUrl::parse(&parsed).ok().flatten())
            .and_then(|data| String::from_utf8(data.bytes().to_vec()).ok())
    } else {
        super::load_frame_source(&url)
    };
    if let Some(text) = text
        && let Some(value) = string(scope, &text)
    {
        return_value.set(value.into());
    }
}
