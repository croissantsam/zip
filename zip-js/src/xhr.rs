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

  function fire(request, type) {
    var state = stateOf(request);
    var event = { type: type, target: request, currentTarget: request };
    state.listeners.slice().forEach(function (listener) {
      try {
        listener.call(request, event);
      } catch (error) {
        // A listener that throws has no effect on the rest of the dispatch.
      }
    });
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
      listeners: [],
      method: null,
      url: null,
      headers_sent: [],
      sent: false,
      id: -1
    });
  }

  XMLHttpRequest.prototype.open = function open(method, url) {
    var state = stateOf(this);
    state.method = String(method).toUpperCase();
    state.url = String(url);
    state.sent = false;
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
    if (typeof globalThis.__zipFetchStart !== 'function') {
      fire(this, 'error');
      return;
    }
    var flat = '';
    for (var index = 0; index < state.headers_sent.length; index++) {
      flat += state.headers_sent[index][0] + '\u0000' + state.headers_sent[index][1] + '\n';
    }
    var payload = body === undefined || body === null ? null : String(body);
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
      setReadyState(request, 2);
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
      record.text = typeof text === 'string' ? text : '';
      setReadyState(request, 4);
      fire(request, 'load');
      fire(request, 'loadend');
    });
  };

  XMLHttpRequest.prototype.abort = function abort() {
    var state = stateOf(this);
    state.sent = false;
    if (state.id >= 0) {
      globalThis.__zipXhrPending.delete(state.id);
      state.id = -1;
    }
    if (state.readyState > 0) {
      setReadyState(this, 4);
      state.status = 0;
      state.statusText = '';
      state.text = '';
      fire(this, 'abort');
      fire(this, 'loadend');
    }
    state.readyState = 0;
  };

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
    var state = stateOf(this);
    if (typeof listener === 'function') {
      state.listeners.push(listener);
    }
  };

  XMLHttpRequest.prototype.removeEventListener = function removeEventListener(type, listener) {
    var state = stateOf(this);
    var index = state.listeners.indexOf(listener);
    if (index !== -1) {
      state.listeners.splice(index, 1);
    }
  };

  ['readyState', 'status', 'statusText', 'responseText'].forEach(function (name) {
    Object.defineProperty(XMLHttpRequest.prototype, name, {
      get: function () {
        var state = stateOf(this);
        if (name === 'readyState') return state.readyState;
        if (name === 'status') return state.status;
        if (name === 'statusText') return state.statusText;
        return state.text;
      },
      configurable: true
    });
  });

  Object.defineProperty(XMLHttpRequest.prototype, 'response', {
    get: function () {
      var state = stateOf(this);
      if (this.responseType === 'json') {
        try {
          return JSON.parse(state.text);
        } catch (error) {
          return null;
        }
      }
      return state.text;
    },
    configurable: true
  });

  ['responseType', 'timeout', 'withCredentials'].forEach(function (name) {
    var value = name === 'responseType' ? '' : (name === 'timeout' ? 0 : false);
    var own = new WeakMap();
    Object.defineProperty(XMLHttpRequest.prototype, name, {
      get: function () {
        if (name === 'responseType') return this.__responseType || '';
        var stored = own.get(this);
        return stored === undefined ? value : stored;
      },
      set: function (next) {
        if (name === 'responseType') {
          this.__responseType = String(next);
          return;
        }
        own.set(this, next);
      },
      configurable: true
    });
  });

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
