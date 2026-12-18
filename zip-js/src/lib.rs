//! JavaScript execution for a page.
//!
//! Scripts run in a V8 realm against a page's document. The document is moved
//! into a per-realm session while the realm is open, so bindings can mutate
//! it without exposing any DOM type. The session goes back to its
//! [`ScriptHost`] when the realm is dropped. Each open realm keys its state by
//! its own identifier, so several realms can be open on one thread.
//!
//! # Feature modules
//!
//! One page API area is one module: `range`, `mutation`, `collections`,
//! `iterator`, `traversal`, `events`, `abort`, `observable`, `attrs`, `tokens`,
//! `namespaces`, `implementation`, `interfaces`, `processing`, `dataset`,
//! `order`, `style`, `parser`, `selection`, `move_before`, `shadow`, `frame`,
//! `net`, `url_api`, `blob`, `xhr`, `cookie`, `encode`, `storage` and
//! `broadcast`. A module holds everything the area
//! needs and owns its own file and test file. It offers:
//!
//! - `install(scope)`: compile its JavaScript classes and add its globals.
//! - `install_document(scope, document)`: add its `document` methods.
//!
//! `bindings` calls both and owns the shared Node and Element surface. A module
//! uses the `pub(crate)` helpers of `bindings` to build or read a wrapper, and
//! never edits another module.

#![forbid(unsafe_code)]

mod abort;
mod animations;
mod attrs;
mod audio;
mod bindings;
mod blob;
mod broadcast;
mod canvas;
mod collections;
mod connection;
mod cookie;
mod crypto;
mod csp;
mod custom_elements;
mod data_transfer;
mod dataset;
mod dom;
mod encode;
mod es_modules;
mod events;
mod font_math;
mod form_data;
mod frame;
mod history;
mod implementation;
mod interfaces;
mod iterator;
mod live_parser;
mod media;
mod mixed;
mod move_before;
mod mutation;
mod named;
mod namespaces;
mod navigation;
mod net;
mod observable;
mod order;
mod origin;
mod parser;
mod positional;
mod processing;
mod range;
mod realm;
pub(crate) mod realm_local;
mod search_params;
mod selection;
mod serializer;
mod shadow;
mod smil;
mod storage;
mod streaming;
mod style;
mod svg;
mod sw;
mod template_for;
mod tokens;
mod traversal;
mod url_api;
mod wasm;
mod window;
mod worker;
mod xhr;
mod xpath;

pub use cookie::CookieBridge;
pub use net::{
    CredentialsMode, NetError, Network, Request, RequestCache, RequestId, RequestMode, Response,
    ResponsePart,
};
pub use realm::{ScriptAbort, ScriptEvaluation, ScriptRealm};
pub use window::{WindowError, WindowHost};

use realm_local::RealmLocal;

use std::cell::RefCell;
use std::error::Error;
use std::fmt;
use std::rc::Rc;
use std::sync::Arc;
use std::sync::Once;
use v8::{Local, PinScope, Value};
use zip_dom::{Document, NodeId};

/// One request for a frame resource a host loads.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FrameRequest {
    /// The URL of the frame resource.
    pub url: String,
    /// The URL of the document that made the request, for the `Referer` field.
    pub referrer: Option<String>,
    /// The referrer policy to apply, such as `no-referrer`.
    pub referrer_policy: String,
    /// The HTTP method, `GET` or `POST`.
    pub method: String,
    /// The `Content-Type` field of a form submission body, if any.
    pub content_type: Option<String>,
    /// The body bytes of a form submission.
    pub body: Vec<u8>,
    /// The `Sec-Required-CSP` value the navigation carries, if any.
    pub required_csp: Option<String>,
}

/// The text and response metadata of a frame resource a host loads.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FrameSource {
    /// The source text of the frame.
    pub text: String,
    /// The `Content-Type` field of the response, as the server sent it.
    pub content_type: Option<String>,
    /// The `Referrer-Policy` field of the response, if it has one.
    pub referrer_policy: Option<String>,
    /// The `Refresh` field of the response, if it has one.
    pub refresh: Option<String>,
    /// Every `Content-Security-Policy` field of the response.
    pub content_security_policy: Vec<String>,
    /// Every `Content-Security-Policy-Report-Only` field of the response.
    pub content_security_policy_report_only: Vec<String>,
    /// The `Allow-CSP-From` field of the response, if it has one.
    pub allow_csp_from: Option<String>,
    /// The `Reporting-Endpoints` field of the response, if it has one.
    pub reporting_endpoints: Option<String>,
    /// The `Report-To` field of the response, if it has one.
    pub report_to: Option<String>,
    /// URL of the response after redirects, or empty when the host does not know it.
    pub url: String,
    /// Every URL of the redirect chain in request order, ending with `url`.
    pub url_list: Vec<String>,
}

/// The function a host gives to load the source of a frame resource.
///
/// It receives the request of the frame and returns its text, type and final
/// URL, or `None` when the host has no such resource.
pub type FrameLoader = Box<dyn FnMut(&FrameRequest) -> Option<FrameSource>>;

/// The text and response type of an external script a host loads.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ScriptSource {
    /// The source text of the script.
    pub text: String,
    /// The `Content-Type` field of the response, as the server sent it.
    pub content_type: Option<String>,
    /// Whether the response carries `X-Content-Type-Options: nosniff`.
    pub nosniff: bool,
    /// The `Referrer-Policy` field of the response, if it has one.
    pub referrer_policy: Option<String>,
    /// URL of the response after redirects, or empty when the host does not know it.
    pub url: String,
    /// The `Content-Security-Policy` field of the response, if it has one.
    pub csp: Option<String>,
}

/// One request for a script resource a host loads.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ScriptRequest {
    /// The URL of the script resource.
    pub url: String,
    /// The URL of the document or worker that made the request.
    pub referrer: Option<String>,
    /// The referrer policy to apply, such as `no-referrer`.
    pub referrer_policy: String,
}

/// The function a host gives to load the source of an external script.
///
/// It receives the request of the script and returns its text with the type of
/// the response, or `None` when the host has no such resource.
pub type ScriptLoader = Box<dyn FnMut(&ScriptRequest) -> Option<ScriptSource>>;

/// The document that a realm runs over.
///
/// A realm takes the document when it opens and gives it back when it closes,
/// so no DOM type crosses the public interface of this crate.
pub trait ScriptHost {
    /// Removes the document from the host and gives it to the realm.
    ///
    /// `None` stops the realm from opening with a typed error.
    fn take_document(&mut self) -> Option<Document>;

    /// Takes the document back when the realm closes.
    ///
    /// It runs on every close, also after a failed open or a thrown script.
    fn restore_document(&mut self, document: Document);
}

/// A frame loader shared by the page and its realms.
pub type SharedFrameLoader = Rc<RefCell<FrameLoader>>;

/// A script loader shared by the page and its realms.
pub type SharedScriptLoader = Rc<RefCell<ScriptLoader>>;

/// The host objects a realm uses.
///
/// A host builds one and passes it to [`ScriptRealm::open_with`]. Each realm
/// keeps its own object, so two pages on one thread never read each other's
/// network, cookie jar, window manager or loaders.
#[derive(Default)]
pub struct RealmHost {
    /// The transport under `fetch` and `XMLHttpRequest`.
    pub network: Option<Rc<dyn Network>>,
    /// The cookie jar that `document.cookie` reads and writes.
    pub cookie_bridge: Option<Arc<dyn CookieBridge>>,
    /// The committed URL of the page document.
    pub document_url: String,
    /// The window and session-history bridge.
    pub window_host: Option<Arc<dyn WindowHost>>,
    /// The loader that a frame uses for its `src`.
    pub frame_loader: Option<SharedFrameLoader>,
    /// The loader that an external script uses for its `src`.
    pub script_loader: Option<SharedScriptLoader>,
    /// The loader that a worker uses for its script and its `importScripts`.
    pub worker_script_loader: Option<SharedScriptLoader>,
}

static SESSION: RealmLocal<RefCell<Option<Session>>> = RealmLocal::new(Default::default);

static SERVICES: RealmLocal<RefCell<RealmHost>> = RealmLocal::new(Default::default);

/// Installs the host objects of the realm that is opening.
pub(crate) fn set_realm_host(host: RealmHost) {
    SERVICES.with(|cell| *cell.borrow_mut() = host);
}

/// Clones one host object out of the realm, so no borrow stays held while
/// the host answers.
pub(crate) fn with_services<R>(read: impl FnOnce(&RealmHost) -> R) -> R {
    SERVICES.with(|cell| read(&cell.borrow()))
}

/// Returns the network of the active realm.
pub(crate) fn network() -> Option<Rc<dyn Network>> {
    with_services(|host| host.network.clone())
}

/// Returns the cookie jar of the active realm.
pub(crate) fn cookie_bridge() -> Option<Arc<dyn CookieBridge>> {
    with_services(|host| host.cookie_bridge.clone())
}

/// Returns the committed URL of the active realm.
pub(crate) fn document_url() -> String {
    with_services(|host| host.document_url.clone())
}

/// Returns the window host of the active realm.
pub(crate) fn window_host() -> Option<Arc<dyn WindowHost>> {
    with_services(|host| host.window_host.clone())
}

/// Returns the frame loader of the active realm.
pub(crate) fn frame_loader() -> Option<SharedFrameLoader> {
    with_services(|host| host.frame_loader.clone())
}

/// Returns the script loader of the active realm.
pub(crate) fn script_loader() -> Option<SharedScriptLoader> {
    with_services(|host| host.script_loader.clone())
}

/// Returns the worker script loader of the active realm.
pub(crate) fn worker_script_loader() -> Option<SharedScriptLoader> {
    with_services(|host| host.worker_script_loader.clone())
}

/// Loads the source of a frame resource through the host's loader.
///
/// `None` means the host has no such resource, and the frame keeps an empty
/// document. Nothing here reads the network or the file system: the host owns
/// both.
pub(crate) fn load_frame_source(request: &FrameRequest) -> Option<FrameSource> {
    let loader = frame_loader()?;
    (loader.borrow_mut())(request)
}

/// Loads the source and response type of an external script.
///
/// `None` means the host has no such resource. Nothing here reads the network
/// or the file system: the host owns both.
pub(crate) fn load_script_resource(request: &ScriptRequest) -> Option<ScriptSource> {
    let loader = script_loader()?;
    (loader.borrow_mut())(request)
}

/// Loads one worker script through the host's loader.
///
/// A worker uses its own loader when the host set one, and the script loader
/// otherwise.
pub(crate) fn load_worker_script_resource(request: &ScriptRequest) -> Option<ScriptSource> {
    if let Some(loader) = worker_script_loader() {
        return (loader.borrow_mut())(request);
    }
    load_script_resource(request)
}

/// Reports whether the host gave a loader that a frame uses for its `src`.
///
/// A host that gives one loads the resource at once, so the frame has its
/// document when the page reads it. A host without one navigates the frame
/// through the network, and the frame reports no document until it arrives.
pub(crate) fn has_frame_loader() -> bool {
    with_services(|host| host.frame_loader.is_some())
}

static V8_INIT: Once = Once::new();

/// A page script that threw or failed to parse.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ScriptError {
    /// Constructor name of the error, such as `TypeError`.
    pub name: String,
    /// Readable error message.
    pub message: String,
}

impl fmt::Display for ScriptError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        if self.message.is_empty() {
            write!(formatter, "{}", self.name)
        } else {
            write!(formatter, "{}: {}", self.name, self.message)
        }
    }
}

impl Error for ScriptError {}

/// The result of one script execution.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ScriptOutcome {
    /// The completion value converted to text, or `None` when it is undefined.
    pub completion: Option<String>,
    /// Number of `document.write` calls the script made.
    pub document_writes: usize,
    /// Number of bytes the script passed to `document.write`.
    pub bytes_written: usize,
    /// Number of DOM nodes the script created or imported.
    pub nodes_added: usize,
}

/// Mutable state shared by the bindings during one script execution.
pub(crate) struct Session {
    pub(crate) document: Document,
    /// The root of the page document. Every other document root of the store
    /// was made by a script, and the page root is the one the host loaded.
    pub(crate) page: NodeId,
    pub(crate) writes: usize,
    pub(crate) bytes: usize,
    /// Input collected by `document.write` on a document without a live parser.
    pub(crate) write_inputs: std::collections::HashMap<NodeId, String>,
    /// The serialized document after the last write, to spot script changes.
    pub(crate) write_snapshots: std::collections::HashMap<NodeId, String>,
}

/// Installs `document` into the session and returns the starting node count.
pub(crate) fn begin(document: Document) -> usize {
    let nodes_before = document.node_count();
    let page = document.root();
    SESSION.with(|cell| {
        *cell.borrow_mut() = Some(Session {
            document,
            page,
            writes: 0,
            bytes: 0,
            write_inputs: std::collections::HashMap::new(),
            write_snapshots: std::collections::HashMap::new(),
        });
    });
    nodes_before
}

/// Removes and returns the session state after a script finishes.
pub(crate) fn end() -> Option<Session> {
    SESSION.with(|cell| cell.borrow_mut().take())
}

/// Drops the realm-local state of the closing realm.
pub(crate) fn clear_realm() {
    SESSION.clear_active();
    SERVICES.clear_active();
    named::clear();
    es_modules::clear();
    net::clear();
    connection::clear();
    custom_elements::clear();
    shadow::clear();
    streaming::clear();
    sw::clear();
    url_api::clear();
    worker::clear();
    realm::clear_realm_state();
}

/// Reads from the current session.
pub(crate) fn with_session<T>(read: impl FnOnce(&Session) -> T) -> Option<T> {
    SESSION.with(|cell| cell.borrow().as_ref().map(read))
}

/// Mutates the current session.
pub(crate) fn with_session_mut<T>(update: impl FnOnce(&mut Session) -> T) -> Option<T> {
    SESSION.with(|cell| cell.borrow_mut().as_mut().map(update))
}

/// Returns the write counts and node count of the current session.
pub(crate) fn counts() -> (usize, usize, usize) {
    with_session(|session| (session.writes, session.bytes, session.document.node_count()))
        .unwrap_or((0, 0, 0))
}

/// Runs `source` in the current realm and returns its completion value.
pub(crate) fn eval_in_scope(
    scope: &mut PinScope<'_, '_>,
    source: &str,
) -> Result<Option<String>, ScriptError> {
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();

    let outcome = (|| -> Option<Option<String>> {
        let source = v8::String::new(&try_catch, source)?;
        let script = v8::Script::compile(&try_catch, source, None)?;
        let value = script.run(&try_catch)?;
        if value.is_undefined() {
            return Some(None);
        }
        let global = try_catch.get_current_context().global(&try_catch);
        let key = v8::String::new(&try_catch, "__zipString")?;
        let ctor = global.get(&try_catch, key.into())?;
        if !ctor.is_function() {
            return Some(None);
        }
        let text = ctor
            .cast::<v8::Function>()
            .call(&try_catch, global.into(), &[value])?;
        Some(Some(text.to_rust_string_lossy(&try_catch)))
    })();

    if try_catch.has_caught() || outcome.is_none() {
        let exception = try_catch.exception();
        let (name, message) = match exception {
            Some(exception) => describe_exception(&try_catch, exception),
            None => ("Error".to_owned(), "script failed".to_owned()),
        };
        return Err(ScriptError { name, message });
    }

    Ok(outcome.flatten())
}

/// Starts V8 once for the process.
pub(crate) fn initialize_v8() {
    V8_INIT.call_once(|| {
        let platform = v8::new_default_platform(0, false).make_shared();
        v8::V8::initialize_platform(platform);
        v8::V8::initialize();
    });
}

/// Reads the constructor name and message of a thrown value.
fn describe_exception(scope: &PinScope<'_, '_>, exception: Local<'_, Value>) -> (String, String) {
    let Some(object) = exception.to_object(scope) else {
        return ("Error".to_owned(), exception.to_rust_string_lossy(scope));
    };
    let name = property_string(scope, object, "name").unwrap_or_else(|| "Error".to_owned());
    let message = property_string(scope, object, "message").unwrap_or_default();
    (name, message)
}

/// Reads a string property from an object.
fn property_string(
    scope: &PinScope<'_, '_>,
    object: Local<'_, v8::Object>,
    name: &str,
) -> Option<String> {
    let key = v8::String::new(scope, name)?;
    let value = object.get(scope, key.into())?;
    if value.is_undefined() || value.is_null() {
        return None;
    }
    Some(value.to_rust_string_lossy(scope))
}
