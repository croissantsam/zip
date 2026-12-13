//! A page's JavaScript realm, kept open across evaluations.

use crate::error::EngineError;
use crate::page::Page;
use v8::{Global, Local, OwnedIsolate};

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
        // A frame realm of an earlier page died with its isolate.
        super::frame::clear_realms();
        let mut isolate = v8::Isolate::new(Default::default());
        let installed = {
            let handle_scope = std::pin::pin!(v8::HandleScope::new(&mut isolate));
            let scope = &mut handle_scope.init();
            let context = v8::Context::new(scope, Default::default());
            let scope = &mut v8::ContextScope::new(scope, context);
            // A frame realm shares this token, so a frame reaches the page and
            // the page reaches a frame, as two documents of one origin do.
            context.set_security_token(context.global(scope).into());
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
        // The frame realms live in the isolate that this realm owns, so they go
        // before the isolate does.
        super::frame::clear_realms();
        if let Some(session) = super::end() {
            self.page.restore_document(session.document);
        }
    }
}
