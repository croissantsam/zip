//! A page's JavaScript realm, kept open across evaluations.

use crate::ScriptError;
use crate::ScriptHost;
use std::cell::RefCell;
use v8::{Context, Global, Local, Object, OwnedIsolate, PinScope};
use zip_dom::NodeId;

thread_local! {
    /// The realms of the frame documents of the open page realm, by document
    /// root. A frame realm lives as long as the page realm that owns it.
    static FRAME_REALMS: RefCell<Vec<(u32, Global<Context>)>> = const { RefCell::new(Vec::new()) };
    /// The security token of the open page realm, shared by its frame realms.
    static ORIGIN_TOKEN: RefCell<Option<Global<v8::Value>>> = const { RefCell::new(None) };
    /// The context of the page realm of the open isolate.
    ///
    /// A frame realm needs it to build the wrapper of a page node, and the page
    /// needs it to build the wrapper of a frame node.
    static PAGE_REALM: RefCell<Option<Global<Context>>> = const { RefCell::new(None) };
    /// One wrapper per node, shared by every realm of the page.
    ///
    /// A node has one wrapper in a browser, whichever realm reads it, and the
    /// object carries the prototypes of the realm that owns the node. The table
    /// is indexed by node id, so it holds one slot per node of the session
    /// arena and is freed with the realm: it cannot outgrow the document, and
    /// it never keeps a node of a finished realm alive.
    static NODE_WRAPPERS: RefCell<Vec<Option<Global<Object>>>> = const { RefCell::new(Vec::new()) };
}

/// The security token that every realm of one page shares.
///
/// Two contexts with the same token reach each other's objects, as two
/// documents of one origin do. V8 compares tokens by identity, so one page
/// makes one token object and every frame realm gets that same object: a token
/// of its own in each realm throws `TypeError: no access` when the page reads a
/// node that lives in a frame, and the other way round.
fn origin_token<'s>(scope: &mut PinScope<'s, '_>) -> Option<Local<'s, v8::Value>> {
    if let Some(token) =
        ORIGIN_TOKEN.with(|cell| cell.borrow().as_ref().map(|token| Local::new(scope, token)))
    {
        return Some(token);
    }
    let token: Local<v8::Value> = v8::String::new(scope, "zip:same-origin")?.into();
    ORIGIN_TOKEN.with(|cell| *cell.borrow_mut() = Some(Global::new(scope, token)));
    Some(token)
}

/// Opens the realm of a frame document, or returns the one it already has.
///
/// Every frame document gets its own V8 context over the shared session, so
/// `contentWindow` is a real window of a real realm: its globals, its
/// prototypes and its node wrappers belong to the frame, as a browser gives one
/// realm per window. Both realms see one document arena, so a `NodeId` stays
/// unique across them, and one node has one wrapper for the whole page.
pub(crate) fn open_frame_realm<'s>(
    scope: &mut PinScope<'s, '_>,
    root: NodeId,
) -> Result<Local<'s, Object>, ScriptError> {
    let existing =
        FRAME_REALMS.with(|cell| cell.borrow().iter().position(|(id, _)| *id == root.get()));
    if let Some(index) = existing {
        let context = FRAME_REALMS.with(|cell| Local::new(scope, &cell.borrow()[index].1));
        return Ok(context.global(scope));
    }
    let options = v8::ContextOptions {
        global_template: super::named::global_template(scope),
        ..Default::default()
    };
    let context = Context::new(scope, options);
    let global = {
        let scope = &mut v8::ContextScope::new(scope, context);
        if let Some(token) = origin_token(scope) {
            context.set_security_token(token);
        }
        super::bindings::install_with_root(scope, context, Some(root))?;
        super::named::install(scope)?;
        super::custom_elements::install(scope)?;
        super::url_api::install(scope)?;
        super::search_params::install(scope)?;
        super::blob::install(scope)?;
        super::encode::install(scope)?;
        super::cookie::install(scope)?;
        super::net::install(scope)?;
        super::xhr::install(scope)?;
        super::events::install(scope)?;
        super::window::install(scope)?;
        super::broadcast::install(scope)?;
        super::history::install(scope)?;
        super::abort::install(scope)?;
        super::observable::install(scope)?;
        super::xpath::install(scope)?;
        super::serializer::install(scope)?;
        super::storage::install(scope)?;
        super::canvas::install(scope)?;
        super::positional::install(scope)?;
        context.global(scope)
    };
    let handle = Global::new(scope, context);
    FRAME_REALMS.with(|cell| cell.borrow_mut().push((root.get(), handle)));
    Ok(global)
}

/// Runs `source` in the realm of the frame document `root`.
///
/// A script of a frame that throws leaves no trace, as a browser reports the
/// error and still loads the document.
pub(crate) fn eval_in_frame_realm(scope: &mut PinScope<'_, '_>, root: NodeId, source: &str) {
    let index =
        FRAME_REALMS.with(|cell| cell.borrow().iter().position(|(id, _)| *id == root.get()));
    let Some(index) = index else {
        return;
    };
    let context = FRAME_REALMS.with(|cell| Local::new(scope, &cell.borrow()[index].1));
    let scope = &mut v8::ContextScope::new(scope, context);
    let _ = super::eval_in_scope(scope, source);
}

/// Reads the wrapper of one node from the page cache.
///
/// The cache belongs to the page, not to a realm, so the page and all its
/// frames get the same object for one node.
pub(crate) fn node_wrapper<'s>(
    scope: &PinScope<'s, '_>,
    node: NodeId,
) -> Option<Local<'s, Object>> {
    NODE_WRAPPERS.with(|cell| {
        let wrappers = cell.borrow();
        let wrapper = wrappers.get(node.get() as usize)?.as_ref()?;
        Some(Local::new(scope, wrapper))
    })
}

/// Stores the wrapper of one node for every realm of the page.
pub(crate) fn remember_wrapper(scope: &PinScope<'_, '_>, node: NodeId, object: Local<'_, Object>) {
    let index = node.get() as usize;
    NODE_WRAPPERS.with(|cell| {
        let mut wrappers = cell.borrow_mut();
        if wrappers.len() <= index {
            wrappers.resize_with(index + 1, || None);
        }
        wrappers[index] = Some(Global::new(scope, object));
    });
}

/// Returns the document root of `node`, or `None` when the node is unknown.
///
/// A node of a frame document walks up to the root of that document, and a node
/// of the page to the root of the page. A detached node is its own root.
fn document_root(node: NodeId) -> Option<NodeId> {
    super::with_session(|session| {
        let mut current = node;
        loop {
            match session.document.node(current)?.parent() {
                Some(parent) => current = parent,
                None => return Some(current),
            }
        }
    })
    .flatten()
}

/// Returns the context of the realm that owns `node`.
///
/// A node of a frame document belongs to the realm of its frame and a node of
/// the page belongs to the page realm, whichever realm reads it. A detached node
/// has no realm of its own and takes the one that reads it.
pub(crate) fn context_of_node<'s>(
    scope: &PinScope<'s, '_>,
    node: NodeId,
) -> Option<Local<'s, Context>> {
    context_of_root(scope, document_root(node)?)
}

/// Returns the context of the realm that owns `root`.
///
/// A frame document root names the realm of its frame. The page root names the
/// page realm. Any other root, a detached subtree or a shadow root, names no
/// realm of its own: its wrapper belongs to the realm that reads it.
pub(crate) fn context_of_root<'s>(
    scope: &PinScope<'s, '_>,
    root: NodeId,
) -> Option<Local<'s, Context>> {
    let frame = FRAME_REALMS.with(|cell| {
        cell.borrow()
            .iter()
            .find(|(id, _)| *id == root.get())
            .map(|(_, context)| Local::new(scope, context))
    });
    if frame.is_some() {
        return frame;
    }
    if !super::with_session(|session| session.page == root).unwrap_or(false) {
        return None;
    }
    PAGE_REALM.with(|cell| {
        cell.borrow()
            .as_ref()
            .map(|context| Local::new(scope, context))
    })
}

/// Releases the frame realms and the wrappers of the thread.
///
/// The contexts and the wrappers belong to the page isolate, so they go away
/// before it does. A dropped `Global` frees its V8 handle, so the contexts and
/// the wrappers are released here.
pub(crate) fn close_frame_realms() {
    FRAME_REALMS.with(|cell| cell.borrow_mut().clear());
    super::named::clear();
    ORIGIN_TOKEN.with(|cell| *cell.borrow_mut() = None);
    PAGE_REALM.with(|cell| *cell.borrow_mut() = None);
    NODE_WRAPPERS.with(|cell| cell.borrow_mut().clear());
}

/// The result of one evaluation in a [`ScriptRealm`].
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ScriptEvaluation {
    /// The completion value converted to text, or `None` when it is undefined.
    pub completion: Option<String>,
    /// Number of `document.write` calls this evaluation made.
    pub document_writes: usize,
    /// Number of bytes this evaluation passed to `document.write`.
    pub bytes_written: usize,
    /// Number of DOM nodes this evaluation created or imported.
    pub nodes_added: usize,
}

/// A page's JavaScript realm, kept open across evaluations.
///
/// The realm keeps its globals and its microtask queue. V8 runs pending
/// promise jobs after each evaluation returns to the host, so one evaluation
/// can start a promise and a later evaluation can read its effect. Dropping
/// the realm writes every document change back to the page.
///
/// Only one realm can be open on a thread at a time. The document stays
/// private: an evaluation reports only safe summaries.
pub struct ScriptRealm<'a> {
    host: &'a mut dyn ScriptHost,
    context: Global<v8::Context>,
    isolate: OwnedIsolate,
}

impl<'a> ScriptRealm<'a> {
    /// Opens a realm over the document of a host.
    ///
    /// The host gives its document to the session, and takes it back when the
    /// realm closes. Only one realm can be open on a thread at a time.
    pub fn open(host: &'a mut dyn ScriptHost) -> Result<Self, ScriptError> {
        if super::has_session() {
            return Err(ScriptError {
                name: "Error".to_owned(),
                message: "another script realm is open on this thread".to_owned(),
            });
        }
        let Some(document) = host.take_document() else {
            return Err(ScriptError {
                name: "Error".to_owned(),
                message: "page has no document".to_owned(),
            });
        };
        super::begin(document);
        super::initialize_v8();
        let mut isolate = v8::Isolate::new(Default::default());
        let installed = {
            let handle_scope = std::pin::pin!(v8::HandleScope::new(&mut isolate));
            let scope = &mut handle_scope.init();
            let template = super::named::prepare(scope);
            let options = v8::ContextOptions {
                global_template: Some(template),
                ..Default::default()
            };
            let context = v8::Context::new(scope, options);
            let scope = &mut v8::ContextScope::new(scope, context);
            // A frame realm shares this token, so a frame reaches the page and
            // the page reaches a frame, as two documents of one origin do.
            if let Some(token) = origin_token(scope) {
                context.set_security_token(token);
            }
            let installed = super::bindings::install(scope, context)
                .and_then(|()| super::named::install(scope))
                .and_then(|()| super::custom_elements::install(scope))
                .and_then(|()| super::url_api::install(scope))
                .and_then(|()| super::search_params::install(scope))
                .and_then(|()| super::blob::install(scope))
                .and_then(|()| super::encode::install(scope))
                .and_then(|()| super::cookie::install(scope))
                .and_then(|()| super::net::install(scope))
                .and_then(|()| super::xhr::install(scope))
                .and_then(|()| super::events::install(scope))
                .and_then(|()| super::window::install(scope))
                .and_then(|()| super::broadcast::install(scope))
                .and_then(|()| super::history::install(scope))
                .and_then(|()| super::abort::install(scope))
                .and_then(|()| super::observable::install(scope))
                .and_then(|()| super::xpath::install(scope))
                .and_then(|()| super::serializer::install(scope))
                .and_then(|()| super::storage::install(scope))
                .and_then(|()| super::canvas::install(scope))
                .and_then(|()| super::positional::install(scope));
            if installed.is_ok() {
                // A frame realm builds the wrapper of a page node in this
                // context, so it needs this one from the page realm.
                PAGE_REALM.with(|cell| *cell.borrow_mut() = Some(Global::new(scope, context)));
            }
            installed.map(|()| Global::new(scope, context))
        };
        let context = match installed {
            Ok(context) => context,
            Err(error) => {
                if let Some(session) = super::end() {
                    host.restore_document(session.document);
                }
                return Err(error);
            }
        };
        Ok(Self {
            host,
            context,
            isolate,
        })
    }

    /// Advances the network of the page by one step and returns the number of
    /// responses it took.
    ///
    /// A host runs this between timer steps, in the same loop, so a `fetch`
    /// resolves on the wire and its promise settles in the realm. A response
    /// arrives on the worker of the network and waits here for a turn of the
    /// isolate, because V8 must not be entered from another thread.
    pub fn pump(&mut self) -> usize {
        let finished = super::net::take_finished();
        if finished.is_empty() {
            return 0;
        }
        let count = finished.len();
        let handle_scope = std::pin::pin!(v8::HandleScope::new(&mut self.isolate));
        let scope = &mut handle_scope.init();
        let context = Local::new(scope, &self.context);
        let scope = &mut v8::ContextScope::new(scope, context);
        for (id, result) in finished {
            super::net::settle(scope, id, result);
        }
        count
    }

    /// Evaluates one script and returns its completion and counts.
    ///
    /// The counts cover this evaluation only. V8 runs pending promise jobs
    /// before this method returns. A thrown or unparsable script returns a
    /// typed [`ScriptError`] and the realm stays usable.
    pub fn eval(&mut self, source: &str) -> Result<ScriptEvaluation, ScriptError> {
        let (writes_before, bytes_before, nodes_before) = super::counts();
        let completion = {
            let handle_scope = std::pin::pin!(v8::HandleScope::new(&mut self.isolate));
            let scope = &mut handle_scope.init();
            let context = Local::new(scope, &self.context);
            let scope = &mut v8::ContextScope::new(scope, context);
            super::eval_in_scope(scope, source)?
        };
        let (writes, bytes, nodes) = super::counts();
        Ok(ScriptEvaluation {
            completion,
            document_writes: writes.saturating_sub(writes_before),
            bytes_written: bytes.saturating_sub(bytes_before),
            nodes_added: nodes.saturating_sub(nodes_before),
        })
    }
}

impl Drop for ScriptRealm<'_> {
    fn drop(&mut self) {
        super::realm::close_frame_realms();
        if let Some(session) = super::end() {
            self.host.restore_document(session.document);
        }
    }
}
