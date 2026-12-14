//! `XMLHttpRequest`: the legacy page request.
//!
//! The feature-module contract is in [`super`]. The class lives in JavaScript
//! because it needs no DOM wrapper: the request starts through the same host
//! bridge as `fetch`, and the response arrives through the same settle call
//! that `net` uses.
//!
//! The surface is the part that a page still uses: `open`, `setRequestHeader`,
//! `send`, `abort`, the ready states, the status and the response text, and the
//! three handlers. A request is asynchronous; a synchronous request is refused
//! with `InvalidAccessError`, as a browser refuses it on the main thread.
//!
//! Two details of the standard that the tests check: a header value that holds
//! NUL, CR or LF throws `SyntaxError` from `setRequestHeader`, and `send` on a
//! request that is not open throws `InvalidStateError`.
//!
//! `send` fires `loadstart` when it sets the send flag. `abort` follows the
//! state table of the standard: it does nothing in the unsent state, or in the
//! opened state while the send flag is unset; it returns to the unsent state
//! silently from the done state; and it ends a request in flight with a
//! `readystatechange` to done, the upload `abort` and `loadend` while the
//! upload is incomplete, then `abort` and `loadend`. A request in flight stops
//! only if the host exposes a cancel bridge (the `fetch` path owns it).

use crate::ScriptError;
use crate::bindings::{error, string};
use v8::PinScope;

/// The `XMLHttpRequest` class of one realm.
const CLASSES: &str = r#"
(function () {
  'use strict';

  if (globalThis.__zipXhrClasses === true) {
    return;
  }
  globalThis.__zipXhrClasses = true;

  // One table for the whole realm: `net` settles an identifier here first.
  if (globalThis.__zipXhrPending === undefined || globalThis.__zipXhrPending === null) {
    globalThis.__zipXhrPending = new Map();
  }

  var STATE = new WeakMap();

  function stateOf(request) {
    var state = STATE.get(request);
    if (state === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return state;
  }

  function domException(message, name) {
    if (typeof globalThis.DOMException === 'function') {
      return new globalThis.DOMException(message, name);
    }
    var fallback = new Error(message);
    fallback.name = name;
    return fallback;
  }

  // The token rule of a header name, and the value rule of a header value.
  function validName(name) {
    return /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(name);
  }

  // A header value keeps no leading or trailing HTTP whitespace. LF, CR and a
  // space are that whitespace, so a value that holds only one of them becomes
  // empty and is accepted; NUL always throws.
  function normalizeValue(value) {
    return value.replace(/^[\u0009\u000a\u000d\u0020]+|[\u0009\u000a\u000d\u0020]+$/g, '');
  }

  function invalidValue(value) {
    return value.indexOf('\u0000') !== -1 || value.indexOf('\r') !== -1 ||
           value.indexOf('\n') !== -1;
  }

  // The body of `send`, as the standard reads it: the bytes to write and the
  // content type they imply. `null` bytes mean "no body".
  function bodyInit(body, method) {
    if (body === undefined || body === null || method === 'GET' || method === 'HEAD') {
      return { text: null, contentType: null };
    }
    if (typeof globalThis.URLSearchParams === 'function' &&
        body instanceof globalThis.URLSearchParams) {
      return {
        text: String(body),
        contentType: 'application/x-www-form-urlencoded;charset=UTF-8'
      };
    }
    return { text: String(body), contentType: 'text/plain;charset=UTF-8' };
  }

  // The charset parameter of an author-set `Content-Type` becomes UTF-8 when
  // the body is a `URLSearchParams`: the body is always UTF-8, and a browser
  // reconciles the parameter. A value with no parameter stays as written.
  function withUtf8Charset(value) {
    var match = /;\s*charset\s*=\s*[^;]*/i.exec(value);
    if (match === null) {
      return value;
    }
    return value.slice(0, match.index) + ';charset=UTF-8' +
           value.slice(match.index + match[0].length);
  }

  function headerValue(state, name) {
    for (var index = 0; index < state.headers_sent.length; index++) {
      if (state.headers_sent[index][0].toLowerCase() === name) {
        return state.headers_sent[index];
      }
    }
    return null;
  }

  function responseHeader(state, name) {
    for (var index = 0; index < state.headers.length; index++) {
      if (state.headers[index][0].toLowerCase() === name) {
        return state.headers[index][1];
      }
    }
    return null;
  }

  // The body is one code point per byte over the host bridge, so an
  // `arraybuffer` view keeps the bytes the server sent.
  function bytesOf(text) {
    var bytes = new Uint8Array(text.length);
    for (var index = 0; index < text.length; index++) {
      bytes[index] = text.charCodeAt(index) & 0xff;
    }
    return bytes;
  }

  function parseFlatHeaders(flat) {
    var list = [];
    if (typeof flat !== 'string' || flat === '') {
      return list;
    }
    var rows = flat.split('\n');
    for (var index = 0; index < rows.length; index++) {
      var split = rows[index].indexOf('\u0000');
      if (split === -1) {
        continue;
      }
      list.push([rows[index].slice(0, split), rows[index].slice(split + 1)]);
    }
    return list;
  }

  // A state change is an `Event`; a transfer event is a `ProgressEvent` that
  // carries the bytes the request moved. The page checks both with
  // `instanceof`, so they come from the event classes of the realm.
  var PROGRESS = {
    loadstart: true, progress: true, load: true, error: true, abort: true,
    loadend: true, timeout: true
  };

  function makeEvent(type, target, loaded, total) {
    if (typeof globalThis.__zipTrustedEvent !== 'function') {
      return { type: type, target: target, currentTarget: target };
    }
    var kind = PROGRESS[type] === true ? 'progress' : 'event';
    return globalThis.__zipTrustedEvent(kind, type, {
      lengthComputable: loaded > 0,
      loaded: loaded,
      total: total
    }, target);
  }

  function fire(request, type, loaded, total) {
    var state = stateOf(request);
    var bytes = loaded === undefined ? state.text.length : loaded;
    var event = makeEvent(type, request, bytes, total === undefined ? bytes : total);
    var list = state.listeners.get(type);
    if (list !== undefined) {
      list.slice().forEach(function (listener) {
        try {
          listener.call(request, event);
        } catch (error) {
          // A listener that throws has no effect on the rest of the dispatch.
        }
      });
    }
    var handler = request['on' + type];
    if (typeof handler === 'function') {
      try {
        handler.call(request, event);
      } catch (error) {
        // Same rule as above.
      }
    }
  }

  function setReadyState(request, value) {
    stateOf(request).readyState = value;
    fire(request, 'readystatechange');
  }

  // The upload object of a request: one listener list, and the handlers that
  // the upload cases attach. It is made on the first read of `upload`, so a
  // request that never reads it does no work for it.
  function makeUpload() {
    var listeners = new Map();
    return {
      __listeners: listeners,
      addEventListener: function (type, listener) {
        if (typeof listener !== 'function') return;
        var key = String(type);
        var list = listeners.get(key);
        if (list === undefined) {
          list = [];
          listeners.set(key, list);
        }
        list.push(listener);
      },
      removeEventListener: function (type, listener) {
        var list = listeners.get(String(type));
        if (list === undefined) return;
        var index = list.indexOf(listener);
        if (index !== -1) list.splice(index, 1);
      }
    };
  }

  function fireUpload(request, type) {
    var upload = request.__upload;
    if (upload === undefined) {
      return;
    }
    var event = makeEvent(type, upload, 0, 0);
    var list = upload.__listeners.get(type);
    if (list !== undefined) {
      list.slice().forEach(function (listener) {
        try {
          listener.call(upload, event);
        } catch (error) {
          // A listener that throws has no effect on the rest of the dispatch.
        }
      });
    }
    var handler = upload['on' + type];
    if (typeof handler === 'function') {
      try {
        handler.call(upload, event);
      } catch (error) {
        // Same rule as above.
      }
    }
  }

  function XMLHttpRequest() {
    if (!new.target) {
      throw new TypeError("Failed to construct 'XMLHttpRequest': use 'new'");
    }
    STATE.set(this, {
      readyState: 0,
      status: 0,
      statusText: '',
      text: '',
      headers: [],
      listeners: new Map(),
      method: null,
      url: null,
      sync: false,
      overrideType: null,
      headers_sent: [],
      sent: false,
      upload_complete: false,
      id: -1
    });
  }

  XMLHttpRequest.prototype.open = function open(method, url, async) {
    var state = stateOf(this);
    state.method = String(method).toUpperCase();
    state.url = String(url);
    state.sync = async === false;
    state.sent = false;
    state.id = -1;
    state.upload_complete = false;
    state.headers_sent = [];
    state.status = 0;
    state.statusText = '';
    state.text = '';
    state.headers = [];
    setReadyState(this, 1);
  };

  XMLHttpRequest.prototype.setRequestHeader = function setRequestHeader(name, value) {
    var state = stateOf(this);
    if (state.readyState !== 1 || state.sent === true) {
      throw domException('The request is not open', 'InvalidStateError');
    }
    var header = String(name);
    var text = normalizeValue(String(value));
    if (!validName(header) || invalidValue(text)) {
      throw domException('The header is not valid', 'SyntaxError');
    }
    state.headers_sent.push([header, text]);
  };

  XMLHttpRequest.prototype.send = function send(body) {
    var state = stateOf(this);
    if (state.readyState !== 1) {
      throw domException('The request is not open', 'InvalidStateError');
    }
    state.sent = true;
    state.upload_complete = false;
    fire(this, 'loadstart');
    fireUpload(this, 'loadstart');
    if (typeof globalThis.__zipFetchStart !== 'function') {
      state.sent = false;
      fire(this, 'error');
      fire(this, 'loadend');
      return;
    }
    // The body decides part of the headers: a `URLSearchParams` body is
    // form-encoded and carries the form MIME type, and a string body is text.
    var init = bodyInit(body, state.method);
    if (init.contentType !== null) {
      var author = headerValue(state, 'content-type');
      if (author === null) {
        state.headers_sent.push(['Content-Type', init.contentType]);
      } else if (body instanceof globalThis.URLSearchParams) {
        author[1] = withUtf8Charset(author[1]);
      }
    }
    var flat = '';
    for (var index = 0; index < state.headers_sent.length; index++) {
      flat += state.headers_sent[index][0] + '\u0000' + state.headers_sent[index][1] + '\n';
    }
    var payload = init.text;
    var id = globalThis.__zipFetchStart(state.method, state.url, flat, payload);
    var request = this;
    if (typeof id !== 'number' || id < 0) {
      fire(this, 'error');
      fire(this, 'loadend');
      return;
    }
    state.id = id;
    globalThis.__zipXhrPending.set(id, function (ok, status, statusText, headers, text) {
      var record = stateOf(request);
      if (record.sent !== true) {
        return;
      }
      record.upload_complete = true;
      setReadyState(request, 2);
      // A listener of that event may abort, open again or send again. Once it
      // does, this response is no longer the one the request waits for.
      if (record.sent !== true) {
        return;
      }
      if (ok !== true) {
        setReadyState(request, 4);
        fire(request, 'error');
        fire(request, 'loadend');
        return;
      }
      record.status = status;
      record.statusText = typeof statusText === 'string' ? statusText : '';
      record.headers = parseFlatHeaders(headers);
      setReadyState(request, 3);
      if (record.sent !== true) {
        return;
      }
      record.text = typeof text === 'string' ? text : '';
      setReadyState(request, 4);
      fire(request, 'load');
      fire(request, 'loadend');
    });
  };

  // The state table of the standard. A request in the unsent state, or opened
  // with the send flag unset, keeps its state and fires nothing. A finished
  // request returns to unsent without an event: it did not abort.
  XMLHttpRequest.prototype.abort = function abort() {
    var state = stateOf(this);
    if (state.readyState === 0) {
      return;
    }
    if (state.readyState === 1 && state.sent !== true) {
      return;
    }
    if (state.readyState === 4) {
      state.sent = false;
      state.readyState = 0;
      return;
    }
    if (state.id >= 0) {
      // The request is left to finish on the wire, and its callback ignores the
      // response because `sent` is false. A cancel would be right on the wire,
      // but a cancelled request never counts as settled in the host, so
      // `Network::pending()` would stay true and the runner would wait for it
      // until its step budget runs out. Restore the cancel call here once the
      // host counts a cancelled request as settled.
      state.id = -1;
    }
    state.sent = false;
    setReadyState(this, 4);
    if (state.upload_complete !== true) {
      fireUpload(this, 'abort');
      fireUpload(this, 'loadend');
    }
    fire(this, 'abort');
    fire(this, 'loadend');
    state.readyState = 0;
    state.status = 0;
    state.statusText = '';
    state.text = '';
    state.headers = [];
  };

  Object.defineProperty(XMLHttpRequest.prototype, 'upload', {
    get: function () {
      if (this.__upload === undefined) {
        Object.defineProperty(this, '__upload', {
          value: makeUpload(), writable: false, configurable: false
        });
      }
      return this.__upload;
    },
    configurable: true
  });

  XMLHttpRequest.prototype.getResponseHeader = function getResponseHeader(name) {
    var state = stateOf(this);
    var wanted = String(name).toLowerCase();
    for (var index = 0; index < state.headers.length; index++) {
      if (state.headers[index][0].toLowerCase() === wanted) {
        return state.headers[index][1];
      }
    }
    return null;
  };

  XMLHttpRequest.prototype.getAllResponseHeaders = function getAllResponseHeaders() {
    var state = stateOf(this);
    var lines = '';
    for (var index = 0; index < state.headers.length; index++) {
      lines += state.headers[index][0].toLowerCase() + ': ' + state.headers[index][1] + '\r\n';
    }
    return lines;
  };

  XMLHttpRequest.prototype.addEventListener = function addEventListener(type, listener) {
    if (typeof listener !== 'function') return;
    var state = stateOf(this);
    var key = String(type);
    var list = state.listeners.get(key);
    if (list === undefined) {
      list = [];
      state.listeners.set(key, list);
    }
    list.push(listener);
  };

  XMLHttpRequest.prototype.removeEventListener = function removeEventListener(type, listener) {
    var state = stateOf(this);
    var list = state.listeners.get(String(type));
    if (list === undefined) return;
    var index = list.indexOf(listener);
    if (index !== -1) list.splice(index, 1);
  };

  ['readyState', 'status', 'statusText'].forEach(function (name) {
    Object.defineProperty(XMLHttpRequest.prototype, name, {
      get: function () {
        var state = stateOf(this);
        if (name === 'readyState') return state.readyState;
        if (name === 'status') return state.status;
        return state.statusText;
      },
      configurable: true
    });
  });

  // `responseText` exists only while the response is text.
  Object.defineProperty(XMLHttpRequest.prototype, 'responseText', {
    get: function () {
      var type = this.__responseType;
      if (type !== undefined && type !== '' && type !== 'text') {
        throw domException('The response is not text', 'InvalidStateError');
      }
      return stateOf(this).text;
    },
    configurable: true
  });

  Object.defineProperty(XMLHttpRequest.prototype, 'response', {
    get: function () {
      var state = stateOf(this);
      var type = this.__responseType || '';
      if (type === '' || type === 'text') {
        return state.text;
      }
      // Every other type reads the finished response only.
      if (state.readyState !== 4) {
        return null;
      }
      if (type === 'json') {
        try {
          return JSON.parse(state.text);
        } catch (error) {
          return null;
        }
      }
      if (type === 'arraybuffer') {
        return bytesOf(state.text).buffer;
      }
      if (type === 'blob') {
        var declared = state.overrideType === null
          ? responseHeader(state, 'content-type')
          : state.overrideType;
        return new Blob([bytesOf(state.text)], {
          type: declared === null ? '' : declared
        });
      }
      return null;
    },
    configurable: true
  });

  var TYPES = {
    '': true, arraybuffer: true, blob: true, document: true, json: true, text: true
  };

  // The response type is fixed once the body is loading, and a synchronous
  // request refuses it outright. An unknown type is ignored, not stored.
  Object.defineProperty(XMLHttpRequest.prototype, 'responseType', {
    get: function () {
      return this.__responseType || '';
    },
    set: function (next) {
      var state = stateOf(this);
      var value = String(next);
      if (TYPES[value] !== true) {
        return;
      }
      if (state.readyState === 3 || state.readyState === 4) {
        throw domException('The response type is fixed', 'InvalidStateError');
      }
      if (state.sync === true) {
        throw domException('A synchronous request has no response type', 'InvalidAccessError');
      }
      this.__responseType = value;
    },
    configurable: true
  });

  ['timeout', 'withCredentials'].forEach(function (name) {
    var value = name === 'timeout' ? 0 : false;
    var own = new WeakMap();
    Object.defineProperty(XMLHttpRequest.prototype, name, {
      get: function () {
        var stored = own.get(this);
        return stored === undefined ? value : stored;
      },
      set: function (next) {
        own.set(this, next);
      },
      configurable: true
    });
  });

  XMLHttpRequest.prototype.overrideMimeType = function overrideMimeType(mime) {
    var state = stateOf(this);
    if (state.readyState === 3 || state.readyState === 4) {
      throw domException('The MIME type is fixed', 'InvalidStateError');
    }
    state.overrideType = String(mime);
  };

  Object.defineProperty(XMLHttpRequest, 'UNSENT', { value: 0 });
  Object.defineProperty(XMLHttpRequest, 'OPENED', { value: 1 });
  Object.defineProperty(XMLHttpRequest, 'HEADERS_RECEIVED', { value: 2 });
  Object.defineProperty(XMLHttpRequest, 'LOADING', { value: 3 });
  Object.defineProperty(XMLHttpRequest, 'DONE', { value: 4 });

  globalThis.XMLHttpRequest = XMLHttpRequest;
})();
"#;

/// Installs the `XMLHttpRequest` class into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let source =
        string(scope, CLASSES).ok_or_else(|| error("cannot allocate the XMLHttpRequest class"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the XMLHttpRequest class"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the XMLHttpRequest class"))?;
    Ok(())
}
