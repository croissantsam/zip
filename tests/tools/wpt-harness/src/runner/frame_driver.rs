//! The in-page frame driver and its helper markup.

/// Adds the driver commands of the harness to a frame document.
///
/// A cookie case calls `test_driver.delete_all_cookies()` from inside a frame.
/// The page realm gets those commands from `harness.js`, but a frame runs its
/// own realm, and `testdriver-vendor.js` is empty in the pinned checkout, so
/// every command of `testdriver.js` throws there. The script runs at the end
/// of the frame document, after the driver script of the page itself.
pub(super) fn with_frame_driver(html: &str, path: &str) -> String {
    let script = FRAME_DRIVER.replace("__ZIP_FRAME_PATH__", path);
    let tag = format!("<script>{script}</script>");
    for anchor in ["</body>", "</html>"] {
        if let Some(at) = last_ignore_case(html, anchor) {
            let mut out = String::with_capacity(html.len() + tag.len());
            out.push_str(&html[..at]);
            out.push_str(&tag);
            out.push_str(&html[at..]);
            return out;
        }
    }
    let mut out = html.to_owned();
    out.push_str(&tag);
    out
}

/// Builds the document a browser shows for a 4xx reply to a frame.
///
/// The frame still navigates and fires `load`, and its location is the address
/// it asked for; only a 5xx or a reply the client rejects gives no document.
pub(super) fn error_document() -> String {
    String::from(
        "<!doctype html><meta charset=utf-8><title>404 Not Found</title>\
         <body><p>The server cannot find this document.</p></body>",
    )
}

/// Returns the byte offset of the last `needle` in `haystack`, ignoring case.
pub(super) fn last_ignore_case(haystack: &str, needle: &str) -> Option<usize> {
    haystack
        .to_ascii_lowercase()
        .rfind(&needle.to_ascii_lowercase())
}

/// Fills the driver of a frame realm with the cookie commands the suite needs.
///
/// `__ZIP_FRAME_PATH__` becomes the path of the frame document, so a cookie
/// set with `path=/cookies` is cleared from the paths above it too.
pub(super) const FRAME_DRIVER: &str = r#"(function () {
  // `cookie-test.js` walks `window.top` to reach the root window before it
  // talks to the driver. A frame that reports itself as its own top window
  // skips that walk.
  if (globalThis.top === undefined) globalThis.top = globalThis;
  var path = '__ZIP_FRAME_PATH__';
  function cookieString() {
    var doc = globalThis.document;
    if (doc === null || typeof doc !== 'object') return '';
    return String(doc.cookie || '');
  }
  function paths() {
    var out = [path, '/'];
    var rest = path;
    while (rest.length > 1) {
      var cut = rest.lastIndexOf('/');
      rest = cut <= 0 ? '' : rest.slice(0, cut);
      out.push(rest === '' ? '/' : rest);
      out.push(rest === '' ? '/' : rest + '/');
    }
    return out;
  }
  function entries() {
    var visible = cookieString();
    var parts = visible === '' ? [] : visible.split('; ');
    var out = [];
    for (var index = 0; index < parts.length; index += 1) {
      var at = parts[index].indexOf('=');
      out.push({
        name: at < 0 ? parts[index] : parts[index].slice(0, at),
        value: at < 0 ? '' : parts[index].slice(at + 1)
      });
    }
    return out;
  }
  // `testdriver.js` builds `test_driver` from `test_driver_internal`, and a
  // frame document is a realm of its own: the driver script does not always
  // run there, so the object is absent. Make one when it is, and fill the
  // commands the cookie cases call: a command outside this list still throws,
  // as it did when the driver was missing.
  var driver = globalThis.test_driver_internal;
  if (driver === null || typeof driver !== 'object') {
    driver = {};
    try {
      Object.defineProperty(globalThis, 'test_driver_internal',
                            {value: driver, configurable: true,
                             writable: true});
    } catch (error) {}
  }
  driver.set_test_context = function () { return Promise.resolve(); };
  driver.delete_all_cookies = function () {
    var all = entries();
    var places = paths();
    for (var p = 0; p < places.length; p += 1) {
      for (var n = 0; n < all.length; n += 1) {
        globalThis.document.cookie = all[n].name + '=; Max-Age=0; path=' + places[p];
      }
    }
    return Promise.resolve();
  };
  driver.get_all_cookies = function () {
    var all = entries();
    var out = [];
    for (var index = 0; index < all.length; index += 1) {
      out.push({
        name: all[index].name,
        value: all[index].value,
        path: '/',
        domain: '',
        secure: false,
        httpOnly: false,
        sameSite: 'None',
        expiry: null
      });
    }
    return Promise.resolve(out);
  };
  driver.get_named_cookie = function (name) {
    return driver.get_all_cookies().then(function (cookies) {
      for (var index = 0; index < cookies.length; index += 1) {
        if (cookies[index].name === name) return cookies[index];
      }
      return Promise.reject(new Error('no cookie named ' + name));
    });
  };
  // A frame whose driver script did not run reads `test_driver` directly, so
  // give it the same four commands.
  if (globalThis.test_driver === null ||
      typeof globalThis.test_driver !== 'object') {
    globalThis.test_driver = {
      set_test_context: driver.set_test_context,
      delete_all_cookies: driver.delete_all_cookies,
      get_all_cookies: driver.get_all_cookies,
      get_named_cookie: driver.get_named_cookie
    };
  }
  // `cookie-test.js` defines this helper, and its script does not always run in
  // a frame, so a case that calls it from one throws.
  if (typeof globalThis.setTestContextUsingRootWindow !== 'function') {
    globalThis.setTestContextUsingRootWindow = function () {
      globalThis.test_driver.set_test_context(globalThis.top);
    };
  }
})();"#;
