//! `XMLHttpRequest`: the legacy page request.
//!
//! The feature-module contract is in [`super`]. The class lives in JavaScript
//! because it needs no DOM wrapper: the request starts through the same host
//! bridge as `fetch`, and the response arrives through the same settle call
//! that `net` uses.
//!
//! The surface is the part that a page still uses: `open`, `setRequestHeader`,
//! `send`, `abort`, the ready states, the status and the response text, and the
//! three handlers. A blocking request waits for its answer inside `send`: the
//! state goes from opened straight to done, the start events are not fired, and
//! a failure throws `NetworkError`, as the standard says. `responseType` still
//! refuses a value on one. A `timeout` and a blocking request exclude each
//! other: the attribute refuses to be set, and `open` refuses to open a
//! blocking request while a timeout is set.
//!
//! The text of a response is decoded by the charset of its MIME type, UTF-8 by
//! default, and the blob of a `blob` response keeps that MIME type as written.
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
const CLASSES: &str = concat!(
    include_str!("js/helpers.js"),
    include_str!("js/mime.js"),
    include_str!("js/decode.js"),
    include_str!("js/events.js"),
    include_str!("js/request.js"),
    include_str!("js/prototype.js"),
);

/// The jis0208 index of the Encoding standard as base64, two little-endian
/// bytes per pointer, for the Shift_JIS decoder of `XMLHttpRequest`.
const SHIFT_JIS_INDEX: &str = include_str!("xhr_jis0208.txt");

/// Installs the `XMLHttpRequest` class into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let source = CLASSES.replace("__SHIFT_JIS_INDEX__", SHIFT_JIS_INDEX);
    let source =
        string(scope, &source).ok_or_else(|| error("cannot allocate the XMLHttpRequest class"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the XMLHttpRequest class"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the XMLHttpRequest class"))?;
    Ok(())
}
