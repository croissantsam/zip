//! The window object of a page: `window.open`, `window.close`, `window.name`,
//! `window.opener`, `window.closed`, `window.length` and the bridge behind them.
//!
//! The feature-module contract is in [`super`]. A window belongs to the host:
//! another page, its name and whether it is closed are state of the engine, not
//! of this crate. This module declares [`WindowHost`], a host installs one with
//! [`set_window_host`], and the bindings ask it for each read and write.
//!
//! With no host a page has no opener, no child window, a length of zero and a
//! name that stays empty, and `window.open` returns `null`. That is the state
//! of a page a harness runs with no window manager.
//!
//! A window a page opens is a proxy, not a realm: the engine owns its page and
//! its document, so this crate gives the reads that need no document. The
//! `document` of another window stays absent.

use crate::ScriptError;
use crate::bindings::{error, set_function, string, throw_dom_exception};
use std::cell::{Cell, RefCell};
use std::sync::Arc;
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};

/// The error a host reports for a window or history call.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum WindowError {
    /// The URL is not same origin with the page. The binding throws
    /// `SecurityError`.
    Security,
    /// The host cannot do the call. The binding throws `NotSupportedError`.
    Unsupported,
}

/// The windows and the session history that a host lends to a page realm.
///
/// Every method has a default, so a host implements only the calls it can
/// serve. The defaults describe a page with no window manager: no opener, no
/// child window and no history beyond its own entry.
pub trait WindowHost: Send + Sync {
    /// Returns the number of entries in the session history of the page.
    fn history_length(&self) -> usize {
        0
    }

    /// Returns the serialized state of the current entry, when it has one.
    fn history_state(&self) -> Option<String> {
        None
    }

    /// Adds one entry, with a serialized state and an optional URL.
    ///
    /// The host resolves the URL against the page and checks its origin. A host
    /// with no session history accepts the call: a same-document entry costs it
    /// nothing, and `history.length` follows the list of the realm.
    fn push_state(&self, state: Option<&str>, url: Option<&str>) -> Result<(), WindowError> {
        let _ = (state, url);
        Ok(())
    }

    /// Replaces the current entry, with a serialized state and an optional URL.
    fn replace_state(&self, state: Option<&str>, url: Option<&str>) -> Result<(), WindowError> {
        let _ = (state, url);
        Ok(())
    }

    /// Moves `delta` entries through the session history, and reloads the page
    /// when `delta` is zero. Returns whether the host moved.
    fn go_history(&self, delta: i64) -> bool {
        let _ = delta;
        false
    }

    /// Returns the number of child windows the engine holds for the page.
    fn frame_count(&self) -> usize {
        0
    }

    /// Returns the name of the page's window, or an empty string.
    fn window_name(&self) -> String {
        String::new()
    }

    /// Sets the name of the page's window.
    fn set_window_name(&self, name: &str) {
        let _ = name;
    }

    /// Returns the identifier of the window that opened the page, when one did.
    fn opener(&self) -> Option<u64> {
        None
    }

    /// Reports whether a window is closed. `None` names the page itself.
    fn is_closed(&self, window: Option<u64>) -> bool {
        window.is_none()
    }

    /// Closes a window. `None` names the page itself.
    fn close(&self, window: Option<u64>) {
        let _ = window;
    }

    /// Opens a window and returns its identifier, or `None` when the host
    /// refuses. A `url` of `None` asks for an empty document.
    fn open(&self, url: Option<&str>, target: &str, features: &str) -> Option<u64> {
        let _ = (url, target, features);
        None
    }

    /// Notes a form submission that the realm cannot perform alone.
    ///
    /// The realm has already built the entry list. `url` is an absolute
    /// address and carries the query of a `get`; `method` is `get`, `post` or
    /// `dialog`; `target` is the target name as the form wrote it; `enctype`
    /// is the encoding name; and `body` is the urlencoded entry list, empty
    /// when the form has no successful control. A host that can navigate
    /// returns `true`, and the realm stops.
    fn submit_form(
        &self,
        url: &str,
        method: &str,
        target: &str,
        enctype: &str,
        body: &str,
    ) -> bool {
        let _ = (url, method, target, enctype, body);
        false
    }
}

thread_local! {
    static HOST: RefCell<Option<Arc<dyn WindowHost>>> = const { RefCell::new(None) };
    /// Set while a frame fires its unload events: a browser refuses a popup
    /// from a page that is being unloaded, as the term nesting level does.
    static UNLOADING: Cell<bool> = const { Cell::new(false) };
}

/// Marks whether an unload of a frame is in progress.
pub(crate) fn set_unloading(value: bool) {
    UNLOADING.with(|cell| cell.set(value));
}

/// Reports whether a frame unload is in progress.
pub(crate) fn is_unloading() -> bool {
    UNLOADING.with(|cell| cell.get())
}

/// Installs the windows and the history that the page bindings read and write.
///
/// The host belongs to the thread, like the network: set it before
/// `open_script_realm`, and replace it for the next page. `None` leaves a page
/// with no window manager, which is the state a bare harness gives it.
pub fn set_window_host(host: Option<Arc<dyn WindowHost>>) {
    HOST.with(|cell| *cell.borrow_mut() = host);
}

/// Reads from the host, or gives `fallback` when no host is installed.
pub(crate) fn with_host<T>(read: impl FnOnce(&dyn WindowHost) -> T, fallback: T) -> T {
    HOST.with(|cell| match cell.borrow().as_ref() {
        Some(host) => read(host.as_ref()),
        None => fallback,
    })
}

/// The JavaScript side of the window, installed once per realm.
///
/// A name, an opener and a child window belong to the host, and the bindings
/// ask it on every read, so a name the engine changes reaches the page. The
/// object of an opened window is a proxy: it carries the reads that need no
/// document, and its `document` stays absent.
const WINDOW: &str = r#"
(function () {
  'use strict';

  if (globalThis.__zipWindowInstalled === true) {
    return;
  }
  globalThis.__zipWindowInstalled = true;

  var view = globalThis;
  var closedHere = false;

  // The listeners of a window proxy. A proxy is not an EventTarget of the
  // bindings, because those need a node of the tree, so it keeps its own list.
  var LISTENERS = new WeakMap();

  function listenersOf(target, type) {
    var byType = LISTENERS.get(target);
    if (byType === undefined) {
      byType = Object.create(null);
      LISTENERS.set(target, byType);
    }
    var key = String(type);
    var list = byType[key];
    if (list === undefined) {
      list = [];
      byType[key] = list;
    }
    return list;
  }

  function dispatchWindowEvent(target, type, event) {
    var list = listenersOf(target, type).slice();
    for (var index = 0; index < list.length; index++) {
      var listener = list[index];
      try {
        if (typeof listener === 'function') listener.call(target, event);
        else if (listener !== null && typeof listener === 'object' &&
                 typeof listener.handleEvent === 'function') {
          listener.handleEvent(event);
        }
      } catch (error) {}
    }
    var property = target['__zipOn' + type];
    if (typeof property === 'function') {
      try {
        property.call(target, event);
      } catch (error) {}
    }
  }

  function dispatchMessage(target, event) {
    dispatchWindowEvent(target, 'message', event);
  }

  // Never-rendered SVG elements cannot take focus, even with a tabindex.
  var SVG_NEVER_RENDERED = {
    defs: true, desc: true, metadata: true, title: true, symbol: true,
    pattern: true, marker: true, mask: true, clipPath: true, filter: true,
    linearGradient: true, radialGradient: true, style: true, script: true,
    animate: true, animateMotion: true, animateTransform: true, set: true
  };

  function isFocusable(element) {
    if (element === null || element === undefined || element.nodeType !== 1) {
      return false;
    }
    var ns = element.namespaceURI;
    if (ns === 'http://www.w3.org/2000/svg' &&
        SVG_NEVER_RENDERED[element.localName] === true) {
      return false;
    }
    if (typeof element.hasAttribute === 'function' &&
        element.hasAttribute('tabindex')) {
      return true;
    }
    var name = element.localName;
    if (name === 'a' || name === 'area') {
      return typeof element.hasAttribute === 'function' &&
        element.hasAttribute('href');
    }
    if (ns === 'http://www.w3.org/2000/svg') return false;
    return name === 'button' || name === 'input' || name === 'select' ||
      name === 'textarea' || name === 'iframe' || name === 'summary';
  }

  var AUTOFOCUS_SEEN = new WeakSet();

  // Applies the autofocus attribute of a connected element once its document
  // has reached a stable state, as a browser does before the first frame.
  function processAutofocus(document) {
    if (document === null || document === undefined ||
        typeof document.querySelectorAll !== 'function') {
      return;
    }
    var candidates = [];
    try {
      candidates = document.querySelectorAll('[autofocus]');
    } catch (error) {
      return;
    }
    for (var index = 0; index < candidates.length; index++) {
      var element = candidates[index];
      if (AUTOFOCUS_SEEN.has(element)) continue;
      if (element.isConnected !== true || !isFocusable(element)) continue;
      AUTOFOCUS_SEEN.add(element);
      if (typeof element.focus === 'function') {
        element.focus();
      }
      return;
    }
  }

  globalThis.__zipProcessAutofocus = processAutofocus;

  // The text of a `data:text/html` address, or null for any other address.
  function dataText(href) {
    var text = String(href);
    if (text.slice(0, 5).toLowerCase() !== 'data:') return null;
    var comma = text.indexOf(',');
    if (comma < 0) return null;
    var meta = text.slice(5, comma).toLowerCase();
    if (meta.indexOf('text/html') < 0) return null;
    var body = text.slice(comma + 1);
    try {
      if (meta.slice(-7) === ';base64') {
        var raw = atob(body);
        var bytes = new Uint8Array(raw.length);
        for (var index = 0; index < raw.length; index++) {
          bytes[index] = raw.charCodeAt(index);
        }
        return new TextDecoder().decode(bytes);
      }
      return decodeURIComponent(body);
    } catch (error) {
      return null;
    }
  }

  // The document of a window that the engine did not make: `about:blank` and a
  // `data:text/html` address parse here, in the realm that opened it. Another
  // address gives no document, as a cross-origin window does.
  function windowDocument(href) {
    var page = globalThis.document;
    if (page === null || page === undefined) return null;
    var text = dataText(href);
    if (text === null) {
      var lowered = String(href).toLowerCase();
      if (lowered !== '' && lowered !== 'about:blank') {
        var path = lowered.split('#')[0].split('?')[0];
        if (path.length > 4 && path.slice(-4) === '.svg') {
          try {
            return page.implementation.createDocument(
              'http://www.w3.org/2000/svg', 'svg', null);
          } catch (error) {
            return null;
          }
        }
        return null;
      }
      try {
        return page.implementation.createHTMLDocument('');
      } catch (error) {
        return null;
      }
    }
    if (typeof DOMParser !== 'function') return null;
    try {
      return new DOMParser().parseFromString(text, 'text/html');
    } catch (error) {
      return null;
    }
  }

  function popupDocument(href, referrer, policy) {
    var lowered = String(href).toLowerCase();
    var path = lowered.split('#')[0].split('?')[0];
    if (path !== '' && path !== 'about:blank') return null;
    var page = globalThis.document;
    if (page === null || page === undefined ||
        typeof page.createElement !== 'function') {
      return null;
    }
    var host = page.body || page.documentElement;
    if (host === null || host === undefined ||
        typeof host.appendChild !== 'function') {
      return null;
    }
    try {
      var frame = page.createElement('iframe');
      frame.__zipPopup = true;
      frame.__zipPopupOpener = view;
      if (typeof referrer === 'string') frame.__zipPopupReferrer = referrer;
      if (typeof policy === 'string') frame.__zipPopupPolicy = policy;
      host.appendChild(frame);
      return frame.contentDocument;
    } catch (error) {
      return null;
    }
  }

  function count(value) {
    var number = Number(value);
    return number === number && number > 0 ? number : 0;
  }

  // A window a page opened, as far as this realm can see it: its name, whether
  // it is closed, and the window that opened it. The engine owns its documents.
  function WindowProxy(id, href, name, opener, referrer, policy) {
    Object.defineProperty(this, '__zipWindowId', { value: id, configurable: true });
    if (typeof referrer === 'string') {
      Object.defineProperty(this, '__zipPopupReferrer', { value: referrer, configurable: true });
    }
    if (typeof policy === 'string') {
      Object.defineProperty(this, '__zipPopupPolicy', { value: policy, configurable: true });
    }
    Object.defineProperty(this, '__zipWindowName', { value: name, configurable: true });
    Object.defineProperty(this, '__zipWindowOpener', { value: opener, configurable: true });
    Object.defineProperty(this, 'location', {
      value: {
        href: href,
        toString: function () { return href; }
      },
      writable: false,
      configurable: true
    });
    // The `opener` of a window proxy is an own accessor, and the first write
    // replaces it with a data property, as the WindowProxy object does.
    Object.defineProperty(this, 'opener', {
      get: function () { return this.__zipWindowOpener; },
      enumerable: true,
      configurable: true
    });

    // The document of an empty window or of a `data:` address lives in this
    // realm, and the first read builds it. Another address has no document.
    var proxy = this;
    Object.defineProperty(this, 'document', {
      get: function () {
        if (proxy.__zipDocument === undefined) {
          var made = popupDocument(href, proxy.__zipPopupReferrer, proxy.__zipPopupPolicy);
          if (made === null || made === undefined) {
            made = windowDocument(href);
            if (made !== null && made !== undefined) {
              try { made.__zipDefaultView = proxy; } catch (error) {}
            }
          }
          proxy.__zipDocument = made;
        }
        return proxy.__zipDocument;
      },
      configurable: true
    });

    // A proxy delivers `message` to its own listeners: the page that holds it
    // is the only realm it has.
    Object.defineProperty(this, 'postMessage', {
      value: function postMessage(data, targetOrigin) {
        var init = {
          data: data,
          origin: targetOrigin === undefined || targetOrigin === null
            ? '' : String(targetOrigin),
          source: view
        };
        var deliver = function () {
          var event = new MessageEvent('message', init);
          dispatchMessage(proxy, event);
        };
        if (typeof setTimeout === 'function') setTimeout(deliver, 0);
        else deliver();
      },
      writable: true,
      configurable: true
    });
    Object.defineProperty(this, 'addEventListener', {
      value: function addEventListener(type, listener) {
        if (listener === null || listener === undefined) return;
        var list = listenersOf(proxy, type);
        if (list.indexOf(listener) < 0) list.push(listener);
      },
      writable: true,
      configurable: true
    });
    Object.defineProperty(this, 'removeEventListener', {
      value: function removeEventListener(type, listener) {
        var list = listenersOf(proxy, type);
        var index = list.indexOf(listener);
        if (index >= 0) list.splice(index, 1);
      },
      writable: true,
      configurable: true
    });
    Object.defineProperty(this, 'onmessage', {
      get: function () { return proxy.__zipOnMessage; },
      set: function (value) { proxy.__zipOnMessage = value; },
      enumerable: true,
      configurable: true
    });
    Object.defineProperty(this, 'onload', {
      get: function () { return proxy.__zipOnload; },
      set: function (value) { proxy.__zipOnload = value; },
      enumerable: true,
      configurable: true
    });
    // The document of an opened window finishes loading in a later task.
    if (typeof setTimeout === 'function') {
      setTimeout(function () {
        if (proxy.__zipClosed === true) return;
        var event;
        try { event = new Event('load'); }
        catch (error) { event = { type: 'load', target: proxy }; }
        try { Object.defineProperty(event, 'target', { value: proxy }); }
        catch (error) {}
        dispatchWindowEvent(proxy, 'load', event);
      }, 0);
    }
  }

  // The window proxy semantics a plain object cannot carry: a write of `opener`
  // replaces the accessor of the object with the value.
  function windowProxy(object) {
    return new Proxy(object, {
      set: function (target, key, value) {
        if (key === 'opener') {
          Object.defineProperty(target, 'opener', {
            value: value, writable: true, enumerable: true, configurable: true
          });
          return true;
        }
        target[key] = value;
        return true;
      }
    });
  }

  ['window', 'self', 'top', 'parent'].forEach(function (name) {
    Object.defineProperty(WindowProxy.prototype, name, {
      get: function () { return this; },
      configurable: true
    });
  });

  Object.defineProperty(WindowProxy.prototype, 'closed', {
    get: function () {
      if (this.__zipClosed === true) return true;
      return globalThis.__zipWindowClosed(this.__zipWindowId) === true;
    },
    configurable: true
  });

  Object.defineProperty(WindowProxy.prototype, 'name', {
    get: function () { return this.__zipWindowName; },
    set: function (value) { this.__zipWindowName = String(value); },
    configurable: true
  });

  Object.defineProperty(WindowProxy.prototype, 'opener', {
    get: function () { return this.__zipWindowOpener; },
    configurable: true
  });

  Object.defineProperty(WindowProxy.prototype, 'length', {
    get: function () { return 0; },
    configurable: true
  });

  Object.defineProperty(WindowProxy.prototype, 'open', {
    value: function open(url, target, features) {
      return globalThis.open(url, target, features);
    },
    writable: true,
    configurable: true
  });

  Object.defineProperty(WindowProxy.prototype, 'close', {
    value: function close() {
      this.__zipClosed = true;
      globalThis.__zipWindowClose(this.__zipWindowId);
    },
    writable: true,
    configurable: true
  });

  Object.defineProperty(WindowProxy.prototype, 'focus', {
    value: function focus() {},
    writable: true,
    configurable: true
  });
  Object.defineProperty(WindowProxy.prototype, 'blur', {
    value: function blur() {},
    writable: true,
    configurable: true
  });
  Object.defineProperty(view, 'focus', {
    value: function focus() {},
    writable: true,
    configurable: true
  });
  Object.defineProperty(view, 'blur', {
    value: function blur() {},
    writable: true,
    configurable: true
  });

  Object.defineProperty(WindowProxy.prototype, 'requestAnimationFrame', {
    value: function requestAnimationFrame(callback) {
      var target = this;
      var run = function (time) {
        try { processAutofocus(target.document); } catch (error) {}
        if (typeof callback === 'function') callback.call(globalThis, time);
      };
      if (typeof globalThis.requestAnimationFrame === 'function') {
        return globalThis.requestAnimationFrame(run);
      }
      if (typeof setTimeout === 'function') {
        return setTimeout(function () { run(Date.now()); }, 0);
      }
      run(Date.now());
      return 0;
    },
    writable: true,
    configurable: true
  });

  Object.defineProperty(WindowProxy.prototype, 'cancelAnimationFrame', {
    value: function cancelAnimationFrame(id) {
      if (typeof globalThis.cancelAnimationFrame === 'function') {
        globalThis.cancelAnimationFrame(id);
      }
    },
    writable: true,
    configurable: true
  });

  Object.defineProperty(view, 'name', {
    get: function () { return String(globalThis.__zipWindowName()); },
    set: function (value) { globalThis.__zipSetWindowName(String(value)); },
    configurable: true
  });

  Object.defineProperty(view, 'closed', {
    get: function () {
      if (closedHere) {
        return true;
      }
      return globalThis.__zipWindowClosed(-1) === true;
    },
    configurable: true
  });

  Object.defineProperty(view, 'opener', {
    get: function () {
      // The getter of the page also serves a window proxy: called on one, it
      // answers the opener the proxy keeps inside it.
      if (this !== null && this !== undefined && this.__zipWindowId !== undefined) {
        return this.__zipWindowOpener;
      }
      var id = Number(globalThis.__zipWindowOpener());
      if (!(id >= 0)) {
        return null;
      }
      return windowProxy(new WindowProxy(id, '', '', null));
    },
    configurable: true
  });

  // `window.length` is [Replaceable]: a page may assign to it and read the
  // value back, as the SVGLength cases do to keep a length in a short name.
  var lengthOverride;
  Object.defineProperty(view, 'length', {
    get: function () {
      if (lengthOverride !== undefined) return lengthOverride;
      if (typeof globalThis.__zipDocumentFrameCount === 'function') {
        return count(globalThis.__zipDocumentFrameCount());
      }
      return count(globalThis.__zipFrameCount());
    },
    set: function (value) { lengthOverride = value; },
    configurable: true
  });

  // The four target keywords, and only them: any other name that starts with
  // `_` names a window, so `_current` is a normal name.
  var RESERVED_TARGETS = {
    '_blank': true, '_self': true, '_parent': true, '_top': true
  };
  // A named window that this page opened answers the same proxy object on a
  // later call with the same name, as a browsing context group does.
  var OPENED = Object.create(null);

  Object.defineProperty(view, 'open', {
    value: function open(url, target, features) {
      if (typeof globalThis.__zipUnloading === 'function' &&
          globalThis.__zipUnloading()) {
        return null;
      }
      var href = url === undefined || url === null ? 'about:blank' : String(url);
      var name = target === undefined || target === null ? '_blank' : String(target);
      var windowFeatures = features === undefined || features === null ? '' : String(features);
      var lowered = name.toLowerCase();
      var trimmedHref = href.replace(/^[\u0000-\u0020]+|[\u0000-\u0020]+$/g, '');
      if (trimmedHref.slice(0, 11).toLowerCase() === 'javascript:') {
        var cspDocument = globalThis.document || null;
        if (cspDocument && typeof globalThis.__zipCSPAllowInline === 'function' &&
            globalThis.__zipCSPAllowInline(
              cspDocument, 'javascript', null, trimmedHref,
              {sample: trimmedHref}) === false) {
          return null;
        }
        var jsSource = trimmedHref.slice(11);
        try {
          jsSource = decodeURIComponent(jsSource);
        } catch (error) {}
        try {
          var trusted = globalThis.__zipEvalTrusted;
          if (typeof trusted === 'function') {
            var openerFunction = trusted('(function(opener){' + jsSource + '\n})');
            if (typeof openerFunction === 'function') {
              openerFunction.call(view, view);
            }
          } else {
            (0, eval)(jsSource);
          }
        } catch (error) {}
        return view;
      }
      if (RESERVED_TARGETS[lowered] === true) {
        // With no parent, `_self`, `_parent` and `_top` all name this window.
        if (lowered !== '_blank') {
          var targetWindow = view;
          if (lowered === '_parent' && view.parent && view.parent !== view) {
            targetWindow = view.parent;
          } else if (lowered === '_top' && view.top && view.top !== view) {
            targetWindow = view.top;
          }
          if (targetWindow !== view &&
              typeof targetWindow.__zipNavigationNavigate === 'function') {
            var targetHref = href;
            try {
              if (typeof globalThis.location === 'object' && globalThis.location !== null &&
                  typeof globalThis.location.href === 'string' &&
                  globalThis.location.href !== '') {
                targetHref = new globalThis.URL(href, globalThis.location.href).href;
              }
            } catch (error) {}
            targetWindow.__zipNavigationNavigate(targetHref, {
              type: 'push',
              forcePush: true,
              carryState: true,
              userInitiated: false,
              sourceElement: null
            });
          } else if (typeof view.__zipNavigationNavigate === 'function' &&
              url !== undefined && url !== null) {
            var selfHref = href;
            try {
              if (typeof globalThis.location === 'object' && globalThis.location !== null &&
                  typeof globalThis.location.href === 'string' &&
                  globalThis.location.href !== '') {
                selfHref = new globalThis.URL(href, globalThis.location.href).href;
              }
            } catch (error) {}
            view.__zipNavigationNavigate(selfHref, {
              type: 'push',
              forcePush: true,
              carryState: true,
              userInitiated: false,
              sourceElement: null
            });
          }
          return targetWindow;
        }
      } else {
        var opened = OPENED[name];
        if (opened !== undefined && opened.closed !== true) return opened;
        if (typeof globalThis.__zipFrameWindowByName === 'function') {
          var frameWindow = globalThis.__zipFrameWindowByName(name);
          if (frameWindow !== null && frameWindow !== undefined) {
            var absolute = href;
            try {
              if (typeof globalThis.location === 'object' && globalThis.location !== null &&
                  typeof globalThis.location.href === 'string' &&
                  globalThis.location.href !== '') {
                absolute = new globalThis.URL(href, globalThis.location.href).href;
              }
            } catch (error) {}
            if (typeof frameWindow.__zipNavigationNavigate === 'function') {
              frameWindow.__zipNavigationNavigate(absolute, {
                type: 'push',
                forcePush: true,
                carryState: true,
                userInitiated: false,
                sourceElement: null
              });
            } else if (frameWindow.location) {
              frameWindow.location.href = absolute;
            }
            return frameWindow;
          }
        }
      }
      var id = Number(globalThis.__zipWindowOpen(href, name, windowFeatures));
      if (!(id >= 0)) {
        return null;
      }
      // A reserved target such as `_blank` never names a window.
      var windowName = lowered === '_blank' ? '' : name;
      var proxy = windowProxy(new WindowProxy(id, href, windowName, view));
      if (lowered !== '_blank') OPENED[name] = proxy;
      return proxy;
    },
    writable: true,
    configurable: true
  });

  // Opens or reuses the top-level window that a form submission names with a
  // non-reserved target. The window remembers the referrer of the navigation
  // request that created it, as a form submission's request does.
  Object.defineProperty(view, '__zipOpenFormTarget', {
    value: function openFormTarget(target, href, referrer, policy) {
      var name = String(target);
      var opened = OPENED[name];
      if (opened !== undefined && opened.closed !== true) return opened;
      var id = Number(globalThis.__zipWindowOpen(href, name, ''));
      if (!(id >= 0)) return null;
      var proxy = windowProxy(new WindowProxy(id, href, name, view, referrer, policy));
      OPENED[name] = proxy;
      return proxy;
    },
    writable: false,
    configurable: true
  });

  Object.defineProperty(view, 'close', {
    value: function close() {
      closedHere = true;
      globalThis.__zipWindowClose(-1);
    },
    writable: true,
    configurable: true
  });

  // `navigator.cookieEnabled` says whether the document may store a cookie.
  // A frame without cookie access keeps the legacy answer, true, because its
  // write is refused by the sandbox rather than ignored.
  if (globalThis.navigator === undefined) {
    Object.defineProperty(view, 'navigator', {
      value: {},
      writable: true,
      configurable: true
    });
  }
  Object.defineProperty(globalThis.navigator, 'cookieEnabled', {
    get: function () { return true; },
    enumerable: true,
    configurable: true
  });
  Object.defineProperty(globalThis.navigator, 'sendBeacon', {
    value: function sendBeacon(url) {
      if (typeof globalThis.__zipSendBeacon === 'function') {
        return globalThis.__zipSendBeacon(url);
      }
      return false;
    },
    writable: true,
    configurable: true
  });

  // The window is an instance of `Window`, whose prototype inherits
  // `EventTarget`, as the interfaces of a browser chain.
  var WindowProto = Object.create(Object.getPrototypeOf(globalThis));
  var Window = function Window() {};
  Window.prototype = WindowProto;
  Object.defineProperty(WindowProto, 'constructor', {
    value: Window, writable: true, configurable: true
  });
  Object.setPrototypeOf(globalThis, WindowProto);
  Object.defineProperty(globalThis, 'Window', {
    value: Window, writable: true, configurable: true
  });

  // `window.stop()` stops the open loads of the document; the asynchronous
  // requests of the page receive their abort events in a later task.
  Object.defineProperty(view, 'stop', {
    value: function stop() {
      if (typeof globalThis.__zipXhrStopAll === 'function') {
        globalThis.__zipXhrStopAll();
      }
      if (typeof globalThis.__zipNavigationStop === 'function') {
        globalThis.__zipNavigationStop();
      }
    },
    writable: true,
    configurable: true
  });
})();
"#;

/// Installs the window host functions and the window object. Called once per realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let global = scope.get_current_context().global(scope);
    set_function(scope, global, "__zipWindowName", window_name);
    set_function(scope, global, "__zipSetWindowName", set_window_name);
    set_function(scope, global, "__zipWindowOpener", window_opener);
    set_function(scope, global, "__zipWindowClosed", window_closed);
    set_function(scope, global, "__zipWindowClose", window_close);
    set_function(scope, global, "__zipWindowOpen", window_open);
    set_function(scope, global, "__zipSetUnloading", set_unloading_binding);
    set_function(scope, global, "__zipUnloading", window_unloading);
    set_function(scope, global, "__zipFrameCount", frame_count);
    let source =
        string(scope, WINDOW).ok_or_else(|| error("cannot allocate the window bindings"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the window bindings"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the window bindings"))?;
    Ok(())
}

/// Runs `__zipWindowName`.
fn window_name(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let name = with_host(|host| host.window_name(), String::new());
    if let Some(text) = string(scope, &name) {
        return_value.set(text.into());
    }
}

/// Runs `__zipSetWindowName`.
fn set_window_name(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let name = arguments.get(0).to_rust_string_lossy(scope);
    with_host(|host| host.set_window_name(&name), ());
}

/// Runs `__zipWindowOpener`: the opener identifier, or `-1`.
fn window_opener(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let opener = with_host(|host| host.opener(), None);
    let id = opener.map_or(-1.0, |id| id as f64);
    return_value.set(v8::Number::new(scope, id).into());
}

/// Runs `__zipWindowClosed`: whether a window is closed, `-1` naming this page.
fn window_closed(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let id = window_id(&arguments, scope);
    let closed = with_host(|host| host.is_closed(id), id.is_none());
    return_value.set(v8::Boolean::new(scope, closed).into());
}

/// Runs `__zipWindowClose`.
fn window_close(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let id = window_id(&arguments, scope);
    with_host(|host| host.close(id), ());
}

/// Runs `__zipSetUnloading`: marks whether an unload of a frame is running.
fn set_unloading_binding(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let value = arguments.get(0).boolean_value(scope);
    set_unloading(value);
}

/// Runs `__zipUnloading`: whether an unload of a frame is in progress.
fn window_unloading(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    return_value.set(v8::Boolean::new(scope, is_unloading()).into());
}

/// Runs `__zipWindowOpen`: the identifier of the new window, or `-1`.
fn window_open(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    if is_unloading() {
        return_value.set(v8::Number::new(scope, -1.0).into());
        return;
    }
    let url = optional_text(&arguments, scope, 0);
    let target = arguments.get(1).to_rust_string_lossy(scope);
    let features = arguments.get(2).to_rust_string_lossy(scope);
    let opened = with_host(|host| host.open(url.as_deref(), &target, &features), None);
    let id = opened.map_or(-1.0, |id| id as f64);
    return_value.set(v8::Number::new(scope, id).into());
}

/// Runs `__zipFrameCount`: the number of child windows of the page.
fn frame_count(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let count = with_host(|host| host.frame_count(), 0);
    return_value.set(v8::Number::new(scope, count as f64).into());
}

/// Reads one argument as an identifier of a window, or `None` for this page.
fn window_id(arguments: &FunctionCallbackArguments<'_>, scope: &PinScope<'_, '_>) -> Option<u64> {
    let value = arguments.get(0);
    if !value.is_number() {
        return None;
    }
    let id = value.number_value(scope).unwrap_or(-1.0);
    if id < 0.0 { None } else { Some(id as u64) }
}

/// Reads one argument as text, and treats an empty string as absent.
fn optional_text(
    arguments: &FunctionCallbackArguments<'_>,
    scope: &PinScope<'_, '_>,
    index: i32,
) -> Option<String> {
    let value = arguments.get(index);
    if value.is_null_or_undefined() {
        return None;
    }
    let text = value.to_rust_string_lossy(scope);
    if text.is_empty() { None } else { Some(text) }
}

/// Throws the `DOMException` that a host error names.
pub(crate) fn throw_window_error(scope: &PinScope<'_, '_>, error: WindowError) {
    match error {
        WindowError::Security => throw_dom_exception(
            scope,
            "SecurityError",
            "the URL is not same origin with the page",
        ),
        WindowError::Unsupported => throw_dom_exception(
            scope,
            "NotSupportedError",
            "the host cannot use the session history",
        ),
    }
}
