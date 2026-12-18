//! The page network surface: one request type, one response type, one trait.
//!
//! `zip-js` opens no socket. A host gives the realm a [`Network`] with
//! [`set_network`], the `fetch` bindings of this crate start a request through
//! it, and the realm takes the finished responses back on
//! [`ScriptRealm::pump`](crate::ScriptRealm::pump).
//!
//! The trait is asynchronous on purpose: V8 must never block on a socket. A
//! step of the event loop marks a request in flight, and the next step settles
//! the promises of the responses that arrived in between.
//!
//! The engine implements [`Network`] over `zip-net`. A test host implements it
//! over a stub, the same way it gives a frame loader.
//!
//! # Bytes across the boundary
//!
//! A body is a byte string in both directions: every byte becomes one Unicode
//! code point below 256. The JavaScript side rebuilds a `Uint8Array` from those
//! code points, so a binary body survives without an array-buffer handle and
//! without an encoding guess.

use std::cell::RefCell;
use std::collections::HashMap;
use std::fmt;
use std::sync::Arc;
use v8::{FunctionCallbackArguments, Integer, PinScope, ReturnValue, Value};
use zip_dom::NodeId;

use crate::ScriptError;

/// The JavaScript classes and functions of the network surface.
const NET: &str = concat!(
    include_str!("js/intro.js"),
    include_str!("js/guards.js"),
    include_str!("js/headers.js"),
    include_str!("js/body.js"),
    include_str!("js/request.js"),
    include_str!("js/response.js"),
    include_str!("js/fetch.js"),
    include_str!("js/exports.js")
);

/// The `ReadableStream` that a response body is exposed as.
const STREAM: &str = include_str!("../stream.js");

/// Identifier of one request started through a [`Network`].
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct RequestId(u64);

impl RequestId {
    /// Wraps a host identifier.
    pub fn new(raw: u64) -> Self {
        Self(raw)
    }

    /// Returns the host identifier.
    pub fn get(self) -> u64 {
        self.0
    }
}

/// What a page asks the client to do with a redirect.
///
/// `Follow` is the default of the Fetch standard. `Manual` returns the redirect
/// response so the page makes it an opaque redirect, and `Error` fails the
/// request. The transport follows or stops; the page decides what the response
/// means.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum RedirectMode {
    /// Follows the chain, up to the limit of the client.
    #[default]
    Follow,
    /// Returns the redirect response, for the page to make opaque.
    Manual,
    /// Fails the request instead of following it.
    Error,
}

impl RedirectMode {
    /// Reads the `redirect` member of a `RequestInit`.
    ///
    /// The script side refuses any other value, so an unknown one here can only
    /// come from a host: it reads as the default.
    fn parse(value: &str) -> Self {
        match value {
            "manual" => Self::Manual,
            "error" => Self::Error,
            _ => Self::Follow,
        }
    }
}

/// What a page asks the client to do with the HTTP cache of its request.
///
/// The values are the six names of `RequestInit.cache`. The transport decides
/// what each one means; a host that keeps no cache reads them as the default.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum RequestCache {
    /// The usual lookup, `default`.
    #[default]
    Default,
    /// Fetches from the network and stores nothing, `no-store`.
    NoStore,
    /// Fetches from the network and replaces the stored entry, `reload`.
    Reload,
    /// Validates the stored entry with the origin, `no-cache`.
    NoCache,
    /// Uses the stored entry without checking its freshness, `force-cache`.
    ForceCache,
    /// Uses only a stored entry, `only-if-cached`.
    OnlyIfCached,
}

impl RequestCache {
    /// Reads the `cache` member of a `RequestInit`.
    ///
    /// The script side refuses any other value, so an unknown one here can only
    /// come from a host: it reads as the default.
    fn parse(value: &str) -> Self {
        match value {
            "no-store" => Self::NoStore,
            "reload" => Self::Reload,
            "no-cache" => Self::NoCache,
            "force-cache" => Self::ForceCache,
            "only-if-cached" => Self::OnlyIfCached,
            _ => Self::Default,
        }
    }
}

/// What a page asks the client to send as credentials with its request.
///
/// The three values of `RequestInit.credentials`. They decide whether the
/// cookie jar is read and written, and whether the cache key carries them.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum CredentialsMode {
    /// Sends no cookie, `omit`.
    Omit,
    /// Sends a cookie to the same origin only, `same-origin`.
    #[default]
    SameOrigin,
    /// Sends a cookie to every origin, `include`.
    Include,
}

impl CredentialsMode {
    /// Reads the `credentials` member of a `RequestInit`.
    ///
    /// The script side refuses any other value, so an unknown one here can only
    /// come from a host: it reads as the default.
    fn parse(value: &str) -> Self {
        match value {
            "omit" => Self::Omit,
            "include" => Self::Include,
            _ => Self::SameOrigin,
        }
    }
}

/// What a page lets the client do when the answer comes from another origin.
///
/// The values of `RequestInit.mode` that the network surface acts on. The
/// page already applies the same-origin and no-cors rules to the response,
/// and the transport reads this to decide whether a cross-origin request
/// needs a CORS preflight.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum RequestMode {
    /// Only the origin of the page is allowed, `same-origin`.
    SameOrigin,
    /// Another origin is allowed through CORS, `cors`.
    #[default]
    Cors,
    /// Another origin is allowed without CORS, as an opaque response,
    /// `no-cors`.
    NoCors,
}

impl RequestMode {
    /// Reads the `mode` member of a `RequestInit`.
    ///
    /// The script side refuses any other value, so an unknown one here can
    /// only come from a host: it reads as the default.
    fn parse(value: &str) -> Self {
        match value {
            "same-origin" => Self::SameOrigin,
            "no-cors" => Self::NoCors,
            _ => Self::Cors,
        }
    }
}

/// One request a page makes, already resolved against its base URL.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Request {
    /// Method, uppercase, such as `GET`.
    pub method: String,
    /// Absolute URL, serialized.
    pub url: String,
    /// Header name and value pairs, in the order the page set them.
    pub headers: Vec<(String, String)>,
    /// Request body, empty for a body-less method.
    pub body: Vec<u8>,
    /// What to do with a redirect response.
    pub redirect: RedirectMode,
    /// URL of the document that made the request, or empty when there is none.
    pub referrer: String,
    /// URL of the document that made the request, or empty when unknown.
    pub page_url: String,
    /// The `referrerPolicy` of the request, such as
    /// `strict-origin-when-cross-origin`. An empty string means the default.
    pub referrer_policy: String,
    /// What to do with the HTTP cache.
    pub cache: RequestCache,
    /// What to send as credentials.
    pub credentials: CredentialsMode,
    /// What cross-origin behavior the request asks for.
    pub mode: RequestMode,
    /// Whether an upload listener forces a CORS preflight, as an
    /// asynchronous `XMLHttpRequest` with a body does.
    pub force_preflight: bool,
    /// Whether the host should report the response head and its body pieces
    /// as they arrive, as an asynchronous `XMLHttpRequest` asks.
    pub stream_progress: bool,
}

impl Request {
    /// Reports whether the transport must stop at the first redirect.
    ///
    /// A host reads this instead of naming [`RedirectMode`], so the mode can
    /// grow without a change in every host.
    #[must_use]
    pub fn stops_at_redirect(&self) -> bool {
        self.redirect != RedirectMode::Follow
    }
}

/// One response the host received.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Response {
    /// Status code, such as `200`.
    pub status: u16,
    /// Reason phrase, empty when the wire had none.
    pub status_text: String,
    /// Header name and value pairs, in wire order.
    pub headers: Vec<(String, String)>,
    /// Decoded response body.
    pub body: Vec<u8>,
    /// URL of the response: the last hop of a redirect chain.
    pub url: String,
    /// Whether at least one redirect was followed.
    pub redirected: bool,
    /// Every URL of the chain, in request order, ending with `url`.
    ///
    /// A response that followed no redirect has one entry, its own URL. A host
    /// that answers from a blob or a cache fills it with the one URL it knows.
    pub url_list: Vec<String>,
}

/// One piece of a response that arrived before the request finished.
///
/// A host that streams a response reports its pieces through
/// [`Network::take_parts`] before it reports the finished [`Response`].
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ResponsePart {
    /// The status line and the headers of the response.
    Head {
        /// Status code, such as `200`.
        status: u16,
        /// Reason phrase, empty when the wire had none.
        status_text: String,
        /// Header name and value pairs, in wire order.
        headers: Vec<(String, String)>,
        /// URL of the response: the last hop of a redirect chain.
        url: String,
        /// Whether the chain followed at least one redirect.
        redirected: bool,
        /// Every URL of the chain, in request order, ending with `url`.
        url_list: Vec<String>,
    },
    /// One piece of the response body.
    Chunk(Vec<u8>),
}

/// Why a request produced no response.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum NetError {
    /// The host gave the realm no network.
    Unavailable,
    /// The transport cannot open this URL scheme.
    UnsupportedUrl,
    /// The host refused the request before it was sent.
    Refused(String),
    /// The request failed after it was sent, or the response is malformed.
    Failed(String),
}

impl fmt::Display for NetError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Unavailable => formatter.write_str("the host gave no network"),
            Self::UnsupportedUrl => formatter.write_str("the URL scheme is not supported"),
            Self::Refused(reason) => write!(formatter, "the request was refused: {reason}"),
            Self::Failed(reason) => write!(formatter, "the request failed: {reason}"),
        }
    }
}

impl std::error::Error for NetError {}

/// The transport a realm uses for page requests.
///
/// The host owns the sockets, the cache and the cookies. The realm owns the
/// promises. One implementation serves every realm of a thread.
pub trait Network {
    /// Starts one request and returns its identifier.
    fn start(&self, request: Request) -> RequestId;

    /// Moves every response that arrived since the last call out of the queue.
    fn take_finished(&self, into: &mut Vec<(RequestId, Result<Response, NetError>)>);

    /// Moves the response pieces that arrived since the last call out of the
    /// queue.
    ///
    /// A host that streams a response reports its head and body pieces here
    /// before it reports the finished response. The default queues nothing,
    /// so a host that answers whole needs no change.
    fn take_parts(&self, _into: &mut Vec<(RequestId, ResponsePart)>) {}

    /// Stops one request. A response that arrives later is dropped.
    fn cancel(&self, id: RequestId);

    /// Opens a WebSocket, sends one text message and returns the reply.
    ///
    /// A host that does not speak WebSocket keeps the default and returns
    /// `None`.
    fn websocket_echo(&self, _url: &str, _message: &str) -> Option<String> {
        None
    }

    /// Sends one request and waits for its response on the calling thread.
    ///
    /// A page that opens `XMLHttpRequest` with `async` false blocks until the
    /// answer arrives, so this is the one path that lets V8 wait on a socket.
    /// A host that cannot send that way keeps the default, and the script then
    /// throws `NetworkError` instead of hanging.
    fn send_blocking(&self, _request: Request) -> Result<Response, NetError> {
        Err(NetError::Unavailable)
    }

    /// Returns the cookie pot of this network, when it keeps one.
    ///
    /// `document.cookie` reads and writes through it. A network that keeps no
    /// pot returns `None`, and the page then reads an empty string.
    fn cookie_bridge(&self) -> Option<std::sync::Arc<dyn crate::CookieBridge>> {
        None
    }

    /// Tells the transport that the virtual time of the page moved by
    /// `millis` milliseconds.
    ///
    /// The test harness fires a delayed timer at once and advances the page
    /// clock by the delay, so a cache that ages an entry by its clock can
    /// follow. A host that keeps no such clock ignores the call.
    fn advance_time(&self, _millis: u64) {}
}

impl<T: Network + ?Sized> Network for Box<T> {
    fn start(&self, request: Request) -> RequestId {
        (**self).start(request)
    }

    fn take_finished(&self, into: &mut Vec<(RequestId, Result<Response, NetError>)>) {
        (**self).take_finished(into);
    }

    fn take_parts(&self, into: &mut Vec<(RequestId, ResponsePart)>) {
        (**self).take_parts(into);
    }

    fn cancel(&self, id: RequestId) {
        (**self).cancel(id);
    }

    fn websocket_echo(&self, url: &str, message: &str) -> Option<String> {
        (**self).websocket_echo(url, message)
    }

    fn send_blocking(&self, request: Request) -> Result<Response, NetError> {
        (**self).send_blocking(request)
    }

    fn cookie_bridge(&self) -> Option<Arc<dyn crate::CookieBridge>> {
        (**self).cookie_bridge()
    }

    fn advance_time(&self, millis: u64) {
        (**self).advance_time(millis);
    }
}

/// The realm root that started each request still waiting for its answer.
static REQUEST_REALMS: crate::realm_local::RealmLocal<RefCell<HashMap<u64, NodeId>>> =
    crate::realm_local::RealmLocal::new(Default::default);
/// The worker that started each request still waiting for its answer.
static REQUEST_WORKERS: crate::realm_local::RealmLocal<RefCell<HashMap<u64, u64>>> =
    crate::realm_local::RealmLocal::new(Default::default);

/// Drops the request maps of the realm that closes.
pub(crate) fn clear() {
    REQUEST_REALMS.clear_active();
    REQUEST_WORKERS.clear_active();
}

/// Opens a WebSocket through the network of the realm and exchanges one
/// message.
pub(crate) fn websocket_echo(url: &str, message: &str) -> Option<String> {
    crate::network().and_then(|network| network.websocket_echo(url, message))
}

/// Starts a request on the network of the realm.
///
/// # Errors
///
/// Returns [`NetError::Unavailable`] when the host set no network.
pub fn start(request: Request) -> Result<RequestId, NetError> {
    crate::network()
        .map(|network| network.start(request))
        .ok_or(NetError::Unavailable)
}

/// Takes the responses that arrived since the last call.
pub(crate) fn take_finished() -> Vec<(RequestId, Result<Response, NetError>)> {
    let Some(network) = crate::network() else {
        return Vec::new();
    };
    let mut finished = Vec::new();
    network.take_finished(&mut finished);
    finished
}

/// Takes the response pieces that arrived since the last call.
pub(crate) fn take_parts() -> Vec<(RequestId, ResponsePart)> {
    let Some(network) = crate::network() else {
        return Vec::new();
    };
    let mut parts = Vec::new();
    network.take_parts(&mut parts);
    parts
}

/// Stops one request on the network of the realm.
///
/// The `AbortSignal` of `fetch` calls it through `__zipFetchCancel`. A response
/// that arrives after the stop is dropped, so the promise a page abandoned is
/// never settled.
pub fn cancel(id: RequestId) {
    if let Some(network) = crate::network() {
        network.cancel(id);
    }
}

/// Sends one request and waits for the response on this thread.
///
/// This is the path of a synchronous `XMLHttpRequest`: the standard makes the
/// page wait, so the realm waits with it. A host with no network, or one that
/// implements no blocking send, gives [`NetError::Unavailable`] and the script
/// throws `NetworkError`.
pub fn send_blocking(request: Request) -> Result<Response, NetError> {
    match crate::network() {
        Some(network) => network.send_blocking(request),
        None => Err(NetError::Unavailable),
    }
}

/// Tells the network of the realm that the page clock moved on.
///
/// The harness calls this when it fires a delayed timer, with the delay the
/// timer asked for. A host with no network, or one that keeps no clock, does
/// nothing.
pub(crate) fn advance_time(millis: u64) {
    if let Some(network) = crate::network() {
        network.advance_time(millis);
    }
}

/// Installs the network classes, `fetch` and the request bridge into a realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let stream = crate::bindings::string(scope, STREAM)
        .ok_or_else(|| crate::bindings::error("cannot allocate the stream classes"))?;
    let stream_script = v8::Script::compile(scope, stream, None)
        .ok_or_else(|| crate::bindings::error("cannot compile the stream classes"))?;
    stream_script
        .run(scope)
        .ok_or_else(|| crate::bindings::error("cannot install the stream classes"))?;
    let source = crate::bindings::string(scope, NET)
        .ok_or_else(|| crate::bindings::error("cannot allocate the network classes"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| crate::bindings::error("cannot compile the network classes"))?;
    script
        .run(scope)
        .ok_or_else(|| crate::bindings::error("cannot install the network classes"))?;
    let global = scope.get_current_context().global(scope);
    crate::bindings::set_function(scope, global, "__zipFetchStart", fetch_start);
    crate::bindings::set_function(scope, global, "__zipFetchCancel", fetch_cancel);
    crate::bindings::set_function(scope, global, "__zipFetchSync", fetch_sync);
    crate::bindings::set_function(scope, global, "__zipWebSocketEcho", websocket_echo_host);
    crate::bindings::set_function(
        scope,
        global,
        "__zipAdvanceNetworkTime",
        advance_network_time,
    );
    Ok(())
}

/// Runs `__zipAdvanceNetworkTime`: passes a page clock step to the host.
fn advance_network_time(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(raw) = arguments.get(0).number_value(scope) else {
        return;
    };
    if raw.is_finite() && raw > 0.0 {
        advance_time(raw as u64);
    }
}

/// Runs `__zipFetchCancel`: stops one request of the page.
///
/// The identifier comes from `__zipFetchStart`. One the host already answered,
/// or one no host gave, is ignored.
fn fetch_cancel(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(raw) = arguments.get(0).uint32_value(scope) else {
        return;
    };
    cancel(RequestId::new(u64::from(raw)));
}

/// Runs `__zipFetchStart`: starts one page request and returns its identifier.
///
/// The body arrives as one code point per byte. A host with no network, or one
/// that refuses the request, gives `-1`, and the promise of the script rejects.
fn fetch_start(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let request = read_request(scope, &arguments);
    let identifier = match start(request) {
        Ok(id) => {
            if let Some(worker) = crate::worker::current_worker_id(scope) {
                REQUEST_WORKERS.with(|cell| {
                    cell.borrow_mut().insert(id.get(), worker);
                });
            } else if let Some(root) = crate::realm::current_realm_root(scope) {
                REQUEST_REALMS.with(|cell| {
                    cell.borrow_mut().insert(id.get(), root);
                });
            }
            id.get() as i32
        }
        Err(_) => -1,
    };
    return_value.set(Integer::new(scope, identifier).into());
}

/// Runs `__zipFetchSync`: sends one page request and waits for its response.
///
/// The answer is `null` when the request failed, and the script turns that into
/// a `NetworkError`. Otherwise it is `[true, status, statusText, headers, body,
/// url]`, in the form [`settle`] uses.
fn fetch_sync(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let request = read_request(scope, &arguments);
    let Ok(response) = send_blocking(request) else {
        return_value.set(v8::null(scope).into());
        return;
    };
    let answer = v8::Array::new(scope, 6);
    let status = Integer::new(scope, i32::from(response.status));
    let Some(status_text) = v8::String::new(scope, &response.status_text) else {
        return;
    };
    let Some(headers) = v8::String::new(scope, &flatten_headers(&response.headers)) else {
        return;
    };
    let Some(body) = v8::String::new(scope, &latin1(&response.body)) else {
        return;
    };
    let Some(url) = v8::String::new(scope, &response.url) else {
        return;
    };
    answer.set_index(scope, 0, v8::Boolean::new(scope, true).into());
    answer.set_index(scope, 1, status.into());
    answer.set_index(scope, 2, status_text.into());
    answer.set_index(scope, 3, headers.into());
    answer.set_index(scope, 4, body.into());
    answer.set_index(scope, 5, url.into());
    return_value.set(answer.into());
}

/// Runs `__zipWebSocketEcho`: opens a WebSocket, sends one message and returns
/// the reply text, or `null` when the exchange fails.
fn websocket_echo_host(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let url = arguments.get(0).to_rust_string_lossy(scope);
    let message = arguments.get(1).to_rust_string_lossy(scope);
    match websocket_echo(&url, &message) {
        Some(reply) => {
            if let Some(text) = v8::String::new(scope, &reply) {
                return_value.set(text.into());
            }
        }
        None => return_value.set(v8::null(scope).into()),
    }
}

/// Reads the ten arguments both bridges share as one [`Request`].
///
/// `XMLHttpRequest` passes only the first four, so its redirect mode, referrer,
/// cache mode, credentials mode and request mode read as their defaults.
fn read_request(
    scope: &mut PinScope<'_, '_>,
    arguments: &FunctionCallbackArguments<'_>,
) -> Request {
    let method = arguments.get(0).to_rust_string_lossy(scope);
    let url = arguments.get(1).to_rust_string_lossy(scope);
    let headers = arguments.get(2).to_rust_string_lossy(scope);
    let body_value = arguments.get(3);
    let body = if body_value.is_null_or_undefined() {
        Vec::new()
    } else {
        body_value
            .to_rust_string_lossy(scope)
            .chars()
            .map(|character| character as u32 as u8)
            .collect()
    };
    Request {
        method,
        url,
        headers: parse_headers(&headers),
        body,
        redirect: RedirectMode::parse(&arguments.get(4).to_rust_string_lossy(scope)),
        referrer: arguments.get(5).to_rust_string_lossy(scope),
        page_url: arguments.get(12).to_rust_string_lossy(scope),
        referrer_policy: arguments.get(6).to_rust_string_lossy(scope),
        cache: RequestCache::parse(&arguments.get(7).to_rust_string_lossy(scope)),
        credentials: CredentialsMode::parse(&arguments.get(8).to_rust_string_lossy(scope)),
        mode: RequestMode::parse(&arguments.get(9).to_rust_string_lossy(scope)),
        force_preflight: arguments.get(10).is_true(),
        stream_progress: arguments.get(11).is_true(),
    }
}

/// Reads the host form of a header list: `name`, NUL, `value`, newline.
fn parse_headers(flat: &str) -> Vec<(String, String)> {
    let mut headers = Vec::new();
    for row in flat.split('\n') {
        if row.is_empty() {
            continue;
        }
        if let Some((name, value)) = row.split_once('\0') {
            headers.push((name.to_owned(), value.to_owned()));
        }
    }
    headers
}

/// Settles the promise of one finished request.
///
/// The call reaches `__zipNetSettle` of the realm, which owns the promise
/// table. A realm without that function, or a value V8 refuses, is ignored: the
/// promise then stays pending, as a response that never arrives.
pub(crate) fn settle(
    scope: &mut PinScope<'_, '_>,
    id: RequestId,
    result: Result<Response, NetError>,
) {
    let worker = REQUEST_WORKERS.with(|cell| cell.borrow_mut().remove(&id.get()));
    if let Some(worker) = worker {
        crate::worker::with_worker_context(scope, worker, |scope| {
            settle_in_realm(scope, id, result)
        });
        return;
    }
    let root = REQUEST_REALMS.with(|cell| cell.borrow_mut().remove(&id.get()));
    if let Some(root) = root
        && crate::realm::current_realm_root(scope) != Some(root)
        && let Some(context) = crate::realm::context_of_realm_root(scope, root)
    {
        let scope = &mut v8::ContextScope::new(scope, context);
        settle_in_realm(scope, id, result);
        return;
    }
    settle_in_realm(scope, id, result);
}

/// Settles one request in the realm of the current context.
fn settle_in_realm(
    scope: &mut PinScope<'_, '_>,
    id: RequestId,
    result: Result<Response, NetError>,
) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = v8::String::new(scope, "__zipNetSettle") else {
        return;
    };
    let Some(value) = global.get(scope, key.into()) else {
        return;
    };
    let Ok(function) = v8::Local::<v8::Function>::try_from(value) else {
        return;
    };
    let (ok, status, status_text, headers, body, url, redirected, url_list) = match result {
        Ok(response) => (
            true,
            response.status as i32,
            response.status_text,
            flatten_headers(&response.headers),
            latin1(&response.body),
            response.url,
            response.redirected,
            response.url_list.join("\n"),
        ),
        Err(_) => (
            false,
            0,
            String::new(),
            String::new(),
            String::new(),
            String::new(),
            false,
            String::new(),
        ),
    };
    let id_value = Integer::new(scope, id.get() as i32);
    let status_value = Integer::new(scope, status);
    let Some(status_text) = v8::String::new(scope, &status_text) else {
        return;
    };
    let Some(headers_value) = v8::String::new(scope, &headers) else {
        return;
    };
    let Some(body_value) = v8::String::new(scope, &body) else {
        return;
    };
    let Some(url_value) = v8::String::new(scope, &url) else {
        return;
    };
    let Some(url_list_value) = v8::String::new(scope, &url_list) else {
        return;
    };
    let arguments = [
        id_value.into(),
        v8::Boolean::new(scope, ok).into(),
        status_value.into(),
        status_text.into(),
        headers_value.into(),
        body_value.into(),
        url_value.into(),
        v8::Boolean::new(scope, redirected).into(),
        url_list_value.into(),
    ];
    function.call(scope, global.into(), &arguments);
}

/// Reports one piece of a response to the realm.
///
/// The call reaches `__zipNetPart` of the realm, which gives the piece to the
/// request that owns the identifier when it asked for pieces.
pub(crate) fn part(scope: &mut PinScope<'_, '_>, id: RequestId, part: ResponsePart) {
    let worker = REQUEST_WORKERS.with(|cell| cell.borrow().get(&id.get()).copied());
    if let Some(worker) = worker {
        crate::worker::with_worker_context(scope, worker, |scope| part_in_realm(scope, id, part));
        return;
    }
    let root = REQUEST_REALMS.with(|cell| cell.borrow().get(&id.get()).copied());
    if let Some(root) = root
        && crate::realm::current_realm_root(scope) != Some(root)
        && let Some(context) = crate::realm::context_of_realm_root(scope, root)
    {
        let scope = &mut v8::ContextScope::new(scope, context);
        part_in_realm(scope, id, part);
        return;
    }
    part_in_realm(scope, id, part);
}

/// Reports one response piece in the realm of the current context.
fn part_in_realm(scope: &mut PinScope<'_, '_>, id: RequestId, part: ResponsePart) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = v8::String::new(scope, "__zipNetPart") else {
        return;
    };
    let Some(value) = global.get(scope, key.into()) else {
        return;
    };
    let Ok(function) = v8::Local::<v8::Function>::try_from(value) else {
        return;
    };
    let (kind, status, second, third, fourth, redirected, url_list) = match part {
        ResponsePart::Head {
            status,
            status_text,
            headers,
            url,
            redirected,
            url_list,
        } => (
            0,
            status as i32,
            status_text,
            flatten_headers(&headers),
            url,
            redirected,
            url_list.join("\n"),
        ),
        ResponsePart::Chunk(bytes) => (
            1,
            0,
            String::new(),
            latin1(&bytes),
            String::new(),
            false,
            String::new(),
        ),
    };
    let id_value = Integer::new(scope, id.get() as i32);
    let kind_value = Integer::new(scope, kind);
    let status_value = Integer::new(scope, status);
    let Some(second_value) = v8::String::new(scope, &second) else {
        return;
    };
    let Some(third_value) = v8::String::new(scope, &third) else {
        return;
    };
    let Some(fourth_value) = v8::String::new(scope, &fourth) else {
        return;
    };
    let Some(url_list_value) = v8::String::new(scope, &url_list) else {
        return;
    };
    let arguments = [
        id_value.into(),
        kind_value.into(),
        status_value.into(),
        second_value.into(),
        third_value.into(),
        fourth_value.into(),
        v8::Boolean::new(scope, redirected).into(),
        url_list_value.into(),
    ];
    function.call(scope, global.into(), &arguments);
}

/// Writes a header list in the host form: `name`, NUL, `value`, newline.
fn flatten_headers(headers: &[(String, String)]) -> String {
    let mut flat = String::new();
    for (name, value) in headers {
        flat.push_str(name);
        flat.push('\0');
        flat.push_str(value);
        flat.push('\n');
    }
    flat
}

/// Writes bytes as one code point per byte, so JavaScript reads them back.
fn latin1(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| *byte as char).collect()
}
