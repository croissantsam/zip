//! The script realm of a page and its window requests.

use super::{DocumentLifecycle, Page};
use crate::error::EngineError;
use crate::window_host::{FormSubmission, WindowBridge, WindowRequest};
use std::rc::Rc;
use std::sync::Arc;
use zip_dom::Document;
use zip_js::{RealmHost, ScriptHost, ScriptOutcome, ScriptRealm};

impl Page {
    /// Opens a JavaScript realm over the page's private document.
    ///
    /// The realm keeps its globals and microtask queue between evaluations.
    /// Drop it to write its document changes back to the page. Each realm gets
    /// its own host objects, so another page can have its realm open on the
    /// same thread. The document stays private.
    pub fn open_script_realm(&mut self) -> Result<ScriptRealm<'_>, EngineError> {
        // `window.history`, `window.name` and `window.open` read the page, so
        // the realm gets the bridge of this page when it opens.
        let bridge = Arc::new(WindowBridge::new(self));
        self.window_host = Some(bridge.clone());
        let host = RealmHost {
            viewport: Some((self.viewport.width(), self.viewport.height())),
            network: self.network.clone(),
            cookie_bridge: self.cookie_bridge.clone(),
            document_url: self.url.as_deref().unwrap_or("").to_owned(),
            window_host: Some(bridge),
            frame_loader: self.frame_loader.clone(),
            script_loader: self.script_loader.clone(),
            worker_script_loader: self.worker_script_loader.clone(),
            ice_bridge: Some(Rc::new(crate::ice::EngineIce::new())),
        };
        ScriptRealm::open_with(self, host).map_err(EngineError::from)
    }

    /// Takes the windows that the last realm asked to open.
    ///
    /// A realm cannot create a page, so `window.open` notes the request and
    /// returns `null`. A host that can open a window reads the requests here
    /// and calls [`Engine::open_window`](crate::Engine::open_window), which
    /// keeps the opener and the target name. The page keeps at most 16
    /// requests and drops the oldest first.
    #[must_use]
    pub fn take_window_requests(&mut self) -> Vec<WindowRequest> {
        std::mem::take(&mut self.window_requests)
    }

    /// Takes the form submissions that the last realm asked for.
    ///
    /// A realm builds the entry list but cannot navigate the page, so
    /// `form.submit()` and `form.requestSubmit()` note the request there. A
    /// host that can send it reads the requests here. The page keeps at most
    /// 16 of them and drops the oldest first.
    #[must_use]
    pub fn take_form_submissions(&mut self) -> Vec<FormSubmission> {
        std::mem::take(&mut self.form_submissions)
    }

    /// Runs a script against the page's private document.
    ///
    /// The script sees a `document` global with `write`, `title`, `body`,
    /// `createElement` and `getElementById`. It runs synchronously in a realm
    /// that lives for this call only. The document stays private; the result
    /// carries only safe summaries. Every failure is a typed [`EngineError`].
    pub fn run_script(&mut self, source: &str) -> Result<ScriptOutcome, EngineError> {
        let mut realm = self.open_script_realm()?;
        let evaluation = realm.eval(source).map_err(EngineError::from)?;
        drop(realm);
        Ok(ScriptOutcome {
            completion: evaluation.completion,
            document_writes: evaluation.document_writes,
            bytes_written: evaluation.bytes_written,
            nodes_added: evaluation.nodes_added,
        })
    }

    /// Runs the script elements of a freshly loaded top-level document once.
    ///
    /// A document without a script element costs no realm. The realm runs the
    /// scripts in tree order over the page document and closes again, so the
    /// title, attributes and nodes that the scripts changed stay on the page
    /// while listeners and timers do not outlive the navigation. A frame
    /// document runs its scripts inside the realm of its parent page.
    pub(crate) fn run_navigation_scripts(&mut self) {
        if self.parent_frame.is_some() {
            return;
        }
        let has_scripts = self
            .document
            .as_ref()
            .is_some_and(|document| document_has_scripts(document, document.root()));
        if !has_scripts {
            return;
        }
        if let Ok(mut realm) = self.open_script_realm() {
            realm.run_document_scripts();
        }
        self.clear_image_cache();
    }

    /// Creates the empty document that a page script needs, when missing.
    pub(crate) fn ensure_script_document(&mut self) {
        if self.document.is_none() {
            let document = zip_dom::parse_document("");
            self.title = document.title();
            self.document = Some(document);
            if self.lifecycle == DocumentLifecycle::Empty {
                self.lifecycle = DocumentLifecycle::Complete;
            }
        }
    }
}

/// Reports whether the subtree under `node` holds a `script` element.
fn document_has_scripts(document: &Document, node: zip_dom::NodeId) -> bool {
    let Some(current) = document.node(node) else {
        return false;
    };
    let own = document
        .element_name(node)
        .is_some_and(|name| name.eq_ignore_ascii_case("script"));
    own || current
        .children()
        .iter()
        .any(|child| document_has_scripts(document, *child))
}

impl ScriptHost for Page {
    fn take_document(&mut self) -> Option<Document> {
        self.ensure_script_document();
        self.document.take()
    }

    fn restore_document(&mut self, document: Document) {
        self.document = Some(document);
        self.title = self.document.as_ref().and_then(Document::title);
        // The realm borrowed the document, so its history writes apply here.
        self.apply_window_writes();
    }

    fn set_svg_animations(&mut self, values: Vec<(u32, String, String)>) {
        let mut animations = zip_layout::SvgAnimations::default();
        for (node, name, value) in values {
            animations.insert(node, &name, value);
        }
        *self.svg_animations.borrow_mut() = animations;
        self.svg_animations_revision = self.svg_animations_revision.wrapping_add(1);
    }

    fn set_webvtt_snapshot(&mut self, snapshot: zip_js::WebVttSnapshot) {
        *self.webvtt_snapshot.borrow_mut() = snapshot;
        self.webvtt_revision = self.webvtt_revision.wrapping_add(1);
    }
}
