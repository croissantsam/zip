//! A page's JavaScript realm, kept open across evaluations.

/// The most V8 platform tasks one `pump` runs before it returns to the host.
///
/// A task is a background job, such as the compilation of one WebAssembly
/// module. A test file can chain hundreds of them, so a turn drains every
/// task that is ready; the bound keeps one turn from running forever.
const TASKS_PER_TURN: usize = 256;

use crate::ScriptError;
use crate::ScriptHost;
use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;
use v8::{Context, Global, Local, Object, OwnedIsolate, PinScope, Weak};
use zip_dom::NodeId;

use super::realm_local::{RealmActivation, RealmLocal, next_realm_id};

/// The contexts of the frame realms of one page realm.
type FrameRealms = RefCell<Vec<(u32, Global<Context>)>>;

/// The realms of the frame documents of the open page realm, by document
/// root. A frame realm lives as long as the page realm that owns it.
static FRAME_REALMS: RealmLocal<FrameRealms> = RealmLocal::new(Default::default);
/// The security token of the open page realm, shared by its frame realms.
static ORIGIN_TOKEN: RealmLocal<RefCell<Option<Global<v8::Value>>>> =
    RealmLocal::new(Default::default);
/// The context of the page realm of the open isolate.
///
/// A frame realm needs it to build the wrapper of a page node, and the page
/// needs it to build the wrapper of a frame node.
static PAGE_REALM: RealmLocal<RefCell<Option<Global<Context>>>> = RealmLocal::new(Default::default);
/// One weak wrapper per node, shared by every realm of the page.
///
/// A node has one wrapper in a browser, whichever realm reads it, and the
/// object carries the prototypes of the realm that owns the node. The table
/// is indexed by node id, so it holds one slot per node of the session
/// arena and is freed with the realm. A weak handle keeps a wrapper that
/// the page still holds, and lets the collector free the wrappers of nodes
/// the page dropped: a test file that builds many trees must not retain
/// every wrapper until the realm closes.
static NODE_WRAPPERS: RealmLocal<RefCell<Vec<Option<Weak<Object>>>>> =
    RealmLocal::new(Default::default);
/// The realm root of a document root that is neither the page nor a frame:
/// a document a script made, whose realm is the realm that made it.
static DOCUMENT_REALMS: RealmLocal<RefCell<HashMap<u32, u32>>> = RealmLocal::new(Default::default);
/// The creation realm of a node whose node document changed after its
/// creation. The key is the realm root of its node document at creation.
static CREATION_REALMS: RealmLocal<RefCell<HashMap<u32, u32>>> = RealmLocal::new(Default::default);
/// The node document a creator noted for the root of a detached tree, so a
/// later adoption reads the document the node leaves.
static OWNER_DOCUMENTS: RealmLocal<RefCell<HashMap<u32, u32>>> = RealmLocal::new(Default::default);
/// The inert document that owns the contents of the templates of one
/// document. A template-contents owner document maps to itself, so a
/// template inside template contents keeps the same owner.
static TEMPLATE_OWNERS: RealmLocal<RefCell<HashMap<u32, u32>>> = RealmLocal::new(Default::default);

thread_local! {
    /// The shared isolate of the realms open on this thread. Each realm has
    /// its own context and its own state, but one isolate serves them all: V8
    /// enters an isolate when it is made, so a second isolate on the same
    /// thread would sit above the first in the isolate stack. The weak handle
    /// lets the isolate go when its last realm closes.
    static ISOLATE: RefCell<Option<std::rc::Weak<RefCell<OwnedIsolate>>>> =
        const { RefCell::new(None) };
}

/// Returns the shared isolate of this thread, and makes it when none is live.
fn thread_isolate() -> Rc<RefCell<OwnedIsolate>> {
    let existing = ISOLATE.with(|cell| cell.borrow().as_ref().and_then(std::rc::Weak::upgrade));
    if let Some(isolate) = existing {
        return isolate;
    }
    super::initialize_v8();
    let mut isolate = v8::Isolate::new(Default::default());
    super::csp::install_codegen_callbacks(&mut isolate);
    super::es_modules::install(&mut isolate);
    let shared = Rc::new(RefCell::new(isolate));
    ISOLATE.with(|cell| *cell.borrow_mut() = Some(Rc::downgrade(&shared)));
    shared
}

/// Drops the realm maps and wrappers of the realm that is closing.
pub(crate) fn clear_realm_state() {
    FRAME_REALMS.clear_active();
    ORIGIN_TOKEN.clear_active();
    PAGE_REALM.clear_active();
    NODE_WRAPPERS.clear_active();
    DOCUMENT_REALMS.clear_active();
    CREATION_REALMS.clear_active();
    OWNER_DOCUMENTS.clear_active();
    TEMPLATE_OWNERS.clear_active();
}

/// The security token that every realm of one page shares.
///
/// Two contexts with the same token reach each other's objects, as two
/// documents of one origin do. V8 compares tokens by identity, so one page
/// makes one token object and every frame realm gets that same object: a token
/// of its own in each realm throws `TypeError: no access` when the page reads a
/// node that lives in a frame, and the other way round.
pub(crate) fn origin_token<'s>(scope: &mut PinScope<'s, '_>) -> Option<Local<'s, v8::Value>> {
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
    context.set_allow_generation_from_strings(false);
    // Register the realm before installing its globals: the installers wrap
    // nodes of the frame document, and the wrapper cache chooses a realm from
    // this table. Without the entry, a node of the frame would take the realm
    // of the page that parsed the document.
    DOCUMENT_REALMS.with(|cell| {
        cell.borrow_mut().remove(&root.get());
    });
    let handle = Global::new(scope, context);
    FRAME_REALMS.with(|cell| cell.borrow_mut().push((root.get(), handle)));
    let installed = {
        let scope = &mut v8::ContextScope::new(scope, context);
        (|| -> Result<(), ScriptError> {
            if let Some(token) = origin_token(scope) {
                context.set_security_token(token);
            }
            super::bindings::install_with_root(scope, context, Some(root))?;
            super::mixed::install(scope)?;
            super::media::install(scope)?;
            super::crypto::install(scope)?;
            super::named::install(scope)?;
            super::custom_elements::install(scope)?;
            super::url_api::install(scope)?;
            super::search_params::install(scope)?;
            super::blob::install(scope)?;
            super::encode::install(scope)?;
            super::cookie::install(scope)?;
            super::net::install(scope)?;
            super::sw::install(scope)?;
            super::font_math::install(scope)?;
            super::wasm::install(scope)?;
            super::xhr::install(scope)?;
            super::events::install(scope)?;
            super::interfaces::document_installed(scope);
            super::worker::install(scope)?;
            super::window::install(scope)?;
            super::broadcast::install(scope)?;
            super::history::install(scope)?;
            super::abort::install(scope)?;
            super::observable::install(scope)?;
            super::xpath::install(scope)?;
            super::serializer::install(scope)?;
            super::storage::install(scope)?;
            super::canvas::install(scope)?;
            super::audio::install(scope)?;
            super::positional::install(scope)?;
            super::navigation::install(scope)?;
            super::streaming::install(scope)?;
            super::bindings::hide_interfaces(scope)?;
            Ok(())
        })()
    };
    if let Err(error) = installed {
        FRAME_REALMS.with(|cell| cell.borrow_mut().retain(|(id, _)| *id != root.get()));
        return Err(error);
    }
    Ok(context.global(scope))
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
    if let Err(error) = super::eval_in_scope(scope, source)
        && std::env::var_os("ZIP_HARNESS_DEBUG").is_some()
    {
        eprintln!("frame script error: {error}");
    }
}

/// Runs `source` as an ES module in the realm of the frame document `root`.
pub(crate) fn eval_module_in_frame_realm(
    scope: &mut PinScope<'_, '_>,
    root: NodeId,
    source: &str,
    base: &str,
    page: &str,
    policy: &str,
) {
    let index =
        FRAME_REALMS.with(|cell| cell.borrow().iter().position(|(id, _)| *id == root.get()));
    let Some(index) = index else {
        return;
    };
    let context = FRAME_REALMS.with(|cell| Local::new(scope, &cell.borrow()[index].1));
    let scope = &mut v8::ContextScope::new(scope, context);
    if let Err(error) = super::es_modules::evaluate_module(scope, source, base, page, policy)
        && std::env::var_os("ZIP_HARNESS_DEBUG").is_some()
    {
        eprintln!("frame module error: {error}");
    }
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
        wrapper.to_local(scope)
    })
}

/// Stores the wrapper of one node for every realm of the page.
pub(crate) fn remember_wrapper(
    scope: &mut PinScope<'_, '_>,
    node: NodeId,
    object: Local<'_, Object>,
) {
    let index = node.get() as usize;
    NODE_WRAPPERS.with(|cell| {
        let mut wrappers = cell.borrow_mut();
        if wrappers.len() <= index {
            wrappers.resize_with(index + 1, || None);
        }
        wrappers[index] = Some(Weak::new(scope, object));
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
/// the page belongs to the page realm, whichever realm reads it. A node that
/// was adopted keeps the realm of the document that created it. A detached node
/// has no realm of its own and takes the one that reads it.
pub(crate) fn context_of_node<'s>(
    scope: &PinScope<'s, '_>,
    node: NodeId,
) -> Option<Local<'s, Context>> {
    let creation = CREATION_REALMS.with(|cell| cell.borrow().get(&node.get()).copied());
    if let Some(key) = creation
        && let Some(root) = NodeId::from_raw(key)
        && let Some(context) = context_of_realm_root(scope, root)
    {
        return Some(context);
    }
    let root = document_root(node)?;
    if let Some(context) = context_of_root(scope, root) {
        return Some(context);
    }
    // A detached tree takes the realm of the document that created its root,
    // so a child of a detached node made by a frame document belongs to the
    // frame.
    let owner = OWNER_DOCUMENTS
        .with(|cell| cell.borrow().get(&root.get()).copied())
        .or_else(|| OWNER_DOCUMENTS.with(|cell| cell.borrow().get(&node.get()).copied()))
        .and_then(NodeId::from_raw)?;
    context_of_root(scope, owner)
}

/// Returns the realm root the current context belongs to.
///
/// The realm root of the page realm is the page document root, and the realm
/// root of a frame realm is the root of the frame document.
pub(crate) fn current_realm_root(scope: &PinScope<'_, '_>) -> Option<NodeId> {
    let current = scope.get_current_context();
    let frame = FRAME_REALMS.with(|cell| {
        cell.borrow()
            .iter()
            .find(|(_, context)| Local::new(scope, context) == current)
            .map(|(id, _)| *id)
    });
    if let Some(id) = frame {
        return NodeId::from_raw(id);
    }
    let page = PAGE_REALM.with(|cell| {
        cell.borrow()
            .as_ref()
            .is_some_and(|context| Local::new(scope, context) == current)
    });
    if page {
        return super::with_session(|session| Some(session.page)).unwrap_or(None);
    }
    None
}

/// Notes the realm of a document root a script just made.
///
/// The page root and the frame roots name their own realm; every other document
/// root takes the realm that created it.
pub(crate) fn note_document_root(scope: &PinScope<'_, '_>, root: NodeId) {
    let Some(key) = current_realm_root(scope) else {
        return;
    };
    DOCUMENT_REALMS.with(|cell| {
        cell.borrow_mut().insert(root.get(), key.get());
    });
}

/// Returns the realm root of a document root, or `None` when it has none.
fn realm_root_of_document(root: NodeId) -> Option<NodeId> {
    let frame = FRAME_REALMS.with(|cell| cell.borrow().iter().any(|(id, _)| *id == root.get()));
    if frame {
        return Some(root);
    }
    let page = super::with_session(|session| Some(session.page)).unwrap_or(None);
    if page == Some(root) {
        return Some(root);
    }
    DOCUMENT_REALMS
        .with(|cell| cell.borrow().get(&root.get()).copied())
        .and_then(NodeId::from_raw)
}

/// Returns the context of a realm named by its realm root.
pub(crate) fn context_of_realm_root<'s>(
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
    let page = super::with_session(|session| Some(session.page)).unwrap_or(None);
    if page != Some(root) {
        return None;
    }
    PAGE_REALM.with(|cell| {
        cell.borrow()
            .as_ref()
            .map(|context| Local::new(scope, context))
    })
}

/// Returns the template-contents owner document of `document`, and makes one
/// when the document has none yet. The document itself is the owner when it
/// already is a template-contents owner document.
pub(crate) fn template_contents_owner(document: NodeId) -> Option<NodeId> {
    if let Some(found) = TEMPLATE_OWNERS.with(|cell| cell.borrow().get(&document.get()).copied()) {
        return NodeId::from_raw(found);
    }
    // The template contents owner document is an HTML document, so its
    // `createElement` lowercases a name.
    let inert = super::with_session_mut(|session| Some(session.document.create_document(true)))
        .flatten()?;
    TEMPLATE_OWNERS.with(|cell| {
        let mut map = cell.borrow_mut();
        map.insert(document.get(), inert.get());
        map.insert(inert.get(), inert.get());
    });
    Some(inert)
}

/// Notes the node document of a detached root a creator made.
pub(crate) fn remember_owner_document(node: NodeId, document: NodeId) {
    OWNER_DOCUMENTS.with(|cell| {
        cell.borrow_mut().insert(node.get(), document.get());
    });
}

/// Returns the node document of a node, also when its tree is detached.
pub(crate) fn node_document_of(node: NodeId) -> Option<NodeId> {
    node_document(node)
}

/// Returns the node document of a node, also when its tree is detached.
fn node_document(node: NodeId) -> Option<NodeId> {
    let root = super::with_session(|session| {
        let mut current = node;
        loop {
            let parent = session.document.node(current)?.parent();
            match parent {
                Some(parent) => current = parent,
                None => return Some(current),
            }
        }
    })
    .flatten()?;
    let is_document =
        super::with_session(|session| session.document.is_document_root(root)).unwrap_or(false);
    if is_document {
        return Some(root);
    }
    OWNER_DOCUMENTS
        .with(|cell| cell.borrow().get(&root.get()).copied())
        .and_then(NodeId::from_raw)
        .or_else(|| {
            OWNER_DOCUMENTS
                .with(|cell| cell.borrow().get(&node.get()).copied())
                .and_then(NodeId::from_raw)
        })
}

/// Records the creation realm of the unwrapped nodes of a subtree that a write
/// adopts into another document.
///
/// `parent` is the node the write lands in and `child` the node it moves. A
/// node that already has a wrapper keeps the realm of that wrapper.
pub(crate) fn note_adoption(scope: &PinScope<'_, '_>, parent: NodeId, child: NodeId) {
    let Some(target) = node_document(parent) else {
        return;
    };
    let Some(current) = node_document(child) else {
        return;
    };
    if current == target {
        return;
    }
    remember_adopted(scope, child, current);
}

/// Records the creation realm of a subtree that leaves the document `old`.
pub(crate) fn remember_adopted(scope: &PinScope<'_, '_>, child: NodeId, old: NodeId) {
    let Some(realm_root) = realm_root_of_document(old) else {
        return;
    };
    let nodes = super::with_session(|session| {
        let mut nodes = Vec::new();
        let mut stack = vec![child];
        while let Some(current) = stack.pop() {
            if session.document.node(current).is_none() {
                continue;
            }
            nodes.push(current);
            if let Some(node) = session.document.node(current) {
                for grandchild in node.children().iter().rev() {
                    stack.push(*grandchild);
                }
            }
        }
        nodes
    })
    .unwrap_or_default();
    CREATION_REALMS.with(|cell| {
        let mut realms = cell.borrow_mut();
        for node in nodes {
            if node_wrapper(scope, node).is_none() && !realms.contains_key(&node.get()) {
                realms.insert(node.get(), realm_root.get());
            }
        }
    });
}

/// Drops the cached wrappers and node maps of a document before a live parse
/// replaces it.
///
/// The new document starts its node ids at the same numbers as the old one, so
/// a cached wrapper of an old node would otherwise answer for a new node of
/// another kind. The wrapper of the document root stays, because the page
/// keeps its one `document` object.
pub(crate) fn reset_document_wrappers(_scope: &mut PinScope<'_, '_>) {
    let Some(root) = super::with_session(|session| Some(session.document.root())).flatten() else {
        return;
    };
    NODE_WRAPPERS.with(|cell| {
        let mut wrappers = cell.borrow_mut();
        let slot = wrappers
            .get_mut(root.get() as usize)
            .and_then(|slot| slot.take());
        wrappers.clear();
        if let Some(slot) = slot {
            wrappers.resize_with(root.get() as usize + 1, || None);
            wrappers[root.get() as usize] = Some(slot);
        }
    });
    DOCUMENT_REALMS.with(|cell| cell.borrow_mut().clear());
    CREATION_REALMS.with(|cell| cell.borrow_mut().clear());
    OWNER_DOCUMENTS.with(|cell| cell.borrow_mut().clear());
    TEMPLATE_OWNERS.with(|cell| cell.borrow_mut().clear());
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
    if let Some(context) = context_of_realm_root(scope, root) {
        return Some(context);
    }
    let key = DOCUMENT_REALMS
        .with(|cell| cell.borrow().get(&root.get()).copied())
        .and_then(NodeId::from_raw)?;
    context_of_realm_root(scope, key)
}

/// Releases the frame realms, wrappers and host bridges of the closing realm.
///
/// The contexts and the wrappers belong to the page isolate, so they go away
/// before it does. A dropped `Global` frees its V8 handle, so the contexts and
/// the wrappers are released here.
pub(crate) fn close_frame_realms() {
    super::clear_realm();
    super::events::clear_current_realms();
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
/// Stops the script that runs in a realm from another thread.
///
/// A host uses it to end a script that does not return, such as a loop the
/// page started. The evaluation that the stop interrupts returns a typed
/// [`ScriptError`]; the realm stays open and can run more scripts after
/// [`ScriptAbort::resume`].
#[derive(Clone)]
pub struct ScriptAbort {
    handle: v8::IsolateHandle,
}

impl ScriptAbort {
    /// Stops the running script. Returns `false` when the isolate is gone.
    pub fn terminate(&self) -> bool {
        self.handle.terminate_execution()
    }

    /// Lets the realm run scripts again after [`terminate`](Self::terminate).
    pub fn resume(&self) -> bool {
        self.handle.cancel_terminate_execution()
    }
}

/// The realm keeps its globals and its microtask queue. V8 runs pending
/// promise jobs after each evaluation returns to the host, so one evaluation
/// can start a promise and a later evaluation can read its effect. Dropping
/// the realm writes every document change back to the page.
///
/// Several realms can be open on a thread at the same time: each keeps its
/// document and its state under its own identifier. The document stays
/// private: an evaluation reports only safe summaries.
pub struct ScriptRealm<'a> {
    host: &'a mut dyn ScriptHost,
    context: Global<v8::Context>,
    isolate: Rc<RefCell<OwnedIsolate>>,
    id: u64,
}

impl<'a> ScriptRealm<'a> {
    /// Opens a realm over the document of a host, with no host objects.
    ///
    /// The host gives its document to the session, and takes it back when the
    /// realm closes.
    pub fn open(host: &'a mut dyn ScriptHost) -> Result<Self, ScriptError> {
        Self::open_with(host, super::RealmHost::default())
    }

    /// Opens a realm over the document of a host, with its own host objects.
    ///
    /// The host gives its document to the session, and takes it back when the
    /// realm closes. `host_objects` carries the network, cookie bridge, page
    /// URL, window host and loaders of this realm. Another realm on the same
    /// thread can be open at the same time and keeps its own objects.
    pub fn open_with(
        host: &'a mut dyn ScriptHost,
        host_objects: super::RealmHost,
    ) -> Result<Self, ScriptError> {
        let id = next_realm_id();
        let _activation = RealmActivation::enter(id);
        let Some(document) = host.take_document() else {
            return Err(ScriptError {
                name: "Error".to_owned(),
                message: "page has no document".to_owned(),
            });
        };
        super::set_realm_host(host_objects);
        super::begin(document);
        if let Some(page) = super::with_session(|session| Some(session.page)).unwrap_or(None) {
            super::connection::mark_subtree(page);
        }
        let shared_isolate = thread_isolate();
        let mut isolate = shared_isolate.borrow_mut();
        let installed = {
            let handle_scope = std::pin::pin!(v8::HandleScope::new(&mut *isolate));
            let scope = &mut handle_scope.init();
            let template = super::named::prepare(scope);
            let options = v8::ContextOptions {
                global_template: Some(template),
                ..Default::default()
            };
            let context = v8::Context::new(scope, options);
            context.set_allow_generation_from_strings(false);
            let scope = &mut v8::ContextScope::new(scope, context);
            // A frame realm shares this token, so a frame reaches the page and
            // the page reaches a frame, as two documents of one origin do.
            if let Some(token) = origin_token(scope) {
                context.set_security_token(token);
            }
            let installed = super::bindings::install(scope, context)
                .and_then(|()| super::mixed::install(scope))
                .and_then(|()| super::media::install(scope))
                .and_then(|()| super::crypto::install(scope))
                .and_then(|()| super::named::install(scope))
                .and_then(|()| super::custom_elements::install(scope))
                .and_then(|()| super::url_api::install(scope))
                .and_then(|()| super::search_params::install(scope))
                .and_then(|()| super::blob::install(scope))
                .and_then(|()| super::encode::install(scope))
                .and_then(|()| super::cookie::install(scope))
                .and_then(|()| super::net::install(scope))
                .and_then(|()| super::sw::install(scope))
                .and_then(|()| super::font_math::install(scope))
                .and_then(|()| super::wasm::install(scope))
                .and_then(|()| super::xhr::install(scope))
                .and_then(|()| super::events::install(scope))
                .map(|()| super::interfaces::document_installed(scope))
                .and_then(|()| super::worker::install(scope))
                .and_then(|()| super::window::install(scope))
                .and_then(|()| super::broadcast::install(scope))
                .and_then(|()| super::history::install(scope))
                .and_then(|()| super::abort::install(scope))
                .and_then(|()| super::observable::install(scope))
                .and_then(|()| super::xpath::install(scope))
                .and_then(|()| super::serializer::install(scope))
                .and_then(|()| super::storage::install(scope))
                .and_then(|()| super::canvas::install(scope))
                .and_then(|()| super::audio::install(scope))
                .and_then(|()| super::positional::install(scope))
                .and_then(|()| super::navigation::install(scope))
                .and_then(|()| super::streaming::install(scope))
                .and_then(|()| super::bindings::hide_interfaces(scope));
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
                let session = super::end();
                super::clear_realm();
                if let Some(session) = session {
                    host.restore_document(session.document);
                }
                return Err(error);
            }
        };
        drop(isolate);
        Ok(Self {
            host,
            context,
            isolate: shared_isolate,
            id,
        })
    }

    /// Advances the network of the page by one step and returns the number of
    /// responses, response pieces and V8 platform tasks it ran.
    ///
    /// A host runs this between timer steps, in the same loop, so a `fetch`
    /// resolves on the wire and its promise settles in the realm. A response or
    /// one of its pieces arrives on the worker of the network and waits here
    /// for a turn of the isolate, because V8 must not be entered from another
    /// thread.
    pub fn pump(&mut self) -> usize {
        let _activation = RealmActivation::enter(self.id);
        let mut isolate = self.isolate.borrow_mut();
        let finished = super::net::take_finished();
        let parts = super::net::take_parts();
        // V8 background work (a WebAssembly.compile, for one) finishes on
        // platform tasks, not on promise jobs: run what is ready without
        // blocking, then let its promise jobs settle below. This runs
        // before the scope opens, because the scope borrows the isolate.
        // A file can chain hundreds of compilations, so drain every task
        // that is ready in this turn, with a bound: one task per turn
        // would cost a turn per module and could exhaust the stall budget
        // of the host loop.
        let platform = v8::V8::get_current_platform();
        let mut ran_task = false;
        for _ in 0..TASKS_PER_TURN {
            if !v8::Platform::pump_message_loop(&platform, &isolate, false) {
                break;
            }
            ran_task = true;
        }
        let mut count = finished.len() + parts.len();
        let handle_scope = std::pin::pin!(v8::HandleScope::new(&mut *isolate));
        let scope = &mut handle_scope.init();
        let context = Local::new(scope, &self.context);
        let scope = &mut v8::ContextScope::new(scope, context);
        for (id, part) in parts {
            super::net::part(scope, id, part);
        }
        for (id, result) in finished {
            super::net::settle(scope, id, result);
        }
        count += super::worker::pump(scope);
        if ran_task {
            count += 1;
            scope.perform_microtask_checkpoint();
        }
        count
    }

    /// Runs a microtask checkpoint in the realm.
    ///
    /// This processes the microtask queue, resolving promises and running
    /// any queued microtasks. Useful for tests that need to advance promise
    /// state without a timer step.
    pub fn run_microtasks(&mut self) {
        let _activation = RealmActivation::enter(self.id);
        let mut isolate = self.isolate.borrow_mut();
        let handle_scope = std::pin::pin!(v8::HandleScope::new(&mut *isolate));
        let scope = &mut handle_scope.init();
        let context = Local::new(scope, &self.context);
        let scope = &mut v8::ContextScope::new(scope, context);
        scope.perform_microtask_checkpoint();
    }

    /// Parses `html` as the page document and runs its scripts as the parser
    /// reads them.
    ///
    /// A script runs when the parser reaches its end tag, before the next
    /// token is read. The parser writes reach `MutationObserver` before the
    /// next script, and microtasks run before and after each script. The final
    /// tree replaces the document of the page.
    pub fn parse_html(&mut self, html: &str) {
        let _activation = RealmActivation::enter(self.id);
        let mut isolate = self.isolate.borrow_mut();
        let handle_scope = std::pin::pin!(v8::HandleScope::new(&mut *isolate));
        let scope = &mut handle_scope.init();
        let context = Local::new(scope, &self.context);
        let scope = &mut v8::ContextScope::new(scope, context);
        super::live_parser::parse_html_live(scope, html);
    }

    /// Parses `xml` as the page document and runs its XHTML scripts as the
    /// parser reads them.
    ///
    /// Returns `false` when the text is not well formed; the page document
    /// keeps the part that was parsed.
    #[must_use]
    pub fn parse_xml(&mut self, xml: &str) -> bool {
        let _activation = RealmActivation::enter(self.id);
        let mut isolate = self.isolate.borrow_mut();
        let handle_scope = std::pin::pin!(v8::HandleScope::new(&mut *isolate));
        let scope = &mut handle_scope.init();
        let context = Local::new(scope, &self.context);
        let scope = &mut v8::ContextScope::new(scope, context);
        super::live_parser::parse_xml_live(scope, xml)
    }

    /// Returns a handle that stops the running script from another thread.
    pub fn abort_handle(&self) -> ScriptAbort {
        ScriptAbort {
            handle: self.isolate.borrow().thread_safe_handle(),
        }
    }

    /// Evaluates one script and returns its completion and counts.
    ///
    /// The counts cover this evaluation only. V8 runs pending promise jobs
    /// before this method returns. A thrown or unparsable script returns a
    /// typed [`ScriptError`] and the realm stays usable.
    pub fn eval(&mut self, source: &str) -> Result<ScriptEvaluation, ScriptError> {
        let _activation = RealmActivation::enter(self.id);
        let mut isolate = self.isolate.borrow_mut();
        let (writes_before, bytes_before, nodes_before) = super::counts();
        let completion = {
            let handle_scope = std::pin::pin!(v8::HandleScope::new(&mut *isolate));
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
        let _activation = RealmActivation::enter(self.id);
        let session = super::end();
        super::realm::close_frame_realms();
        if let Some(session) = session {
            self.host.restore_document(session.document);
        }
    }
}
