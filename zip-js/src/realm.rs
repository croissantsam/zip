//! A page's JavaScript realm, kept open across evaluations.

use crate::error::EngineError;
use crate::page::Page;
use std::cell::RefCell;
use v8::{Context, Global, Local, Object, OwnedIsolate, PinScope};
use zip_dom::NodeId;

thread_local! {
    /// The realms of the frame documents of the open page realm, by document
    /// root. A frame realm lives as long as the page realm that owns it.
    static FRAME_REALMS: RefCell<Vec<(u32, Global<Context>)>> = const { RefCell::new(Vec::new()) };
    /// The security token of the open page realm, shared by its frame realms.
    static ORIGIN_TOKEN: RefCell<Option<Global<v8::Value>>> = const { RefCell::new(None) };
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
/// unique across them.
pub(crate) fn open_frame_realm<'s>(
    scope: &mut PinScope<'s, '_>,
    root: NodeId,
) -> Result<Local<'s, Object>, EngineError> {
    let existing =
        FRAME_REALMS.with(|cell| cell.borrow().iter().position(|(id, _)| *id == root.get()));
    if let Some(index) = existing {
        let context = FRAME_REALMS.with(|cell| Local::new(scope, &cell.borrow()[index].1));
        return Ok(context.global(scope));
    }
    let context = Context::new(scope, Default::default());
    let global = {
        let scope = &mut v8::ContextScope::new(scope, context);
        if let Some(token) = origin_token(scope) {
            context.set_security_token(token);
        }
        super::bindings::install_with_root(scope, context, Some(root))?;
        super::events::install(scope)?;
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

/// Releases the frame realms of the thread.
///
/// The contexts belong to the page isolate, so they go away before it does. A
/// dropped `Global` frees its V8 handle, so the contexts are released here.
pub(crate) fn close_frame_realms() {
    FRAME_REALMS.with(|cell| cell.borrow_mut().clear());
    ORIGIN_TOKEN.with(|cell| *cell.borrow_mut() = None);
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
    page: &'a mut Page,
    context: Global<v8::Context>,
    isolate: OwnedIsolate,
}

impl<'a> ScriptRealm<'a> {
    /// Opens a realm over a page whose document is already in the session.
    pub(crate) fn open(page: &'a mut Page) -> Result<Self, EngineError> {
        super::initialize_v8();
        let mut isolate = v8::Isolate::new(Default::default());
        let installed = {
            let handle_scope = std::pin::pin!(v8::HandleScope::new(&mut isolate));
            let scope = &mut handle_scope.init();
            let context = v8::Context::new(scope, Default::default());
            let scope = &mut v8::ContextScope::new(scope, context);
            // A frame realm shares this token, so a frame reaches the page and
            // the page reaches a frame, as two documents of one origin do.
            // A frame realm shares this token, so a frame reaches the page and
            // the page reaches a frame, as two documents of one origin do.
            if let Some(token) = origin_token(scope) {
                context.set_security_token(token);
            }
            super::bindings::install(scope, context)
                .and_then(|()| super::events::install(scope))
                .map(|()| Global::new(scope, context))
        };
        let context = match installed {
            Ok(context) => context,
            Err(error) => {
                if let Some(session) = super::end() {
                    page.restore_document(session.document);
                }
                return Err(error);
            }
        };
        Ok(Self {
            page,
            context,
            isolate,
        })
    }

    /// Evaluates one script and returns its completion and counts.
    ///
    /// The counts cover this evaluation only. V8 runs pending promise jobs
    /// before this method returns. A thrown or unparsable script returns a
    /// typed [`EngineError::ScriptError`] and the realm stays usable.
    pub fn eval(&mut self, source: &str) -> Result<ScriptEvaluation, EngineError> {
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
            self.page.restore_document(session.document);
        }
    }
}
