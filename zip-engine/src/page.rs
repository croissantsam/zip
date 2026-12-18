//! Page state exposed by the embedding API.

use crate::blob::BlobStore;
use crate::error::EngineError;
use crate::frame::FrameDocuments;
use crate::history::{HistoryEntry, SessionHistory};
use crate::ids::{ContextId, PageId};
use crate::window_host::{FormSubmission, WindowBridge, WindowRequest, WindowSlot};
use std::cell::RefCell;
use std::collections::HashMap;
use std::fmt;
use std::num::NonZeroU64;
use std::rc::Rc;
use std::sync::Arc;
use zip_base::ViewportSize;
use zip_dom::{Document, NodeId};
use zip_js::{
    CookieBridge, FrameLoader, Network, RealmHost, ScriptHost, ScriptLoader, ScriptOutcome,
    ScriptRealm, SharedFrameLoader, SharedScriptLoader,
};
use zip_layout::FontSet;
use zip_paint::RgbaImage;

/// Lifecycle state of the document in a page.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum DocumentLifecycle {
    /// No document is loaded.
    Empty,
    /// A document is loading.
    Loading,
    /// The document is parsed but subresources may still be loading.
    Interactive,
    /// The document and its subresources are complete.
    Complete,
}

impl fmt::Display for DocumentLifecycle {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        let name = match self {
            Self::Empty => "empty",
            Self::Loading => "loading",
            Self::Interactive => "interactive",
            Self::Complete => "complete",
        };
        formatter.write_str(name)
    }
}

/// A host closure that resolves a resource URL to its bytes.
#[allow(clippy::type_complexity)]
struct ResourceLoader(Box<dyn Fn(&str) -> Option<Vec<u8>> + Send + Sync + 'static>);

impl fmt::Debug for ResourceLoader {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("ResourceLoader")
    }
}

/// A web page owned by the engine.
///
/// A page is not a DOM document, but it owns one after a navigation commits.
/// The document is an internal implementation detail; embedders can read safe
/// summary information such as the title through this type.
pub struct Page {
    pub(crate) id: PageId,
    pub(crate) context_id: ContextId,
    pub(crate) viewport: ViewportSize,
    pub(crate) url: Option<Arc<str>>,
    pub(crate) lifecycle: DocumentLifecycle,
    pub(crate) document: Option<Document>,
    pub(crate) title: Option<String>,
    pub(crate) history: SessionHistory,
    pub(crate) opener: Option<PageId>,
    pub(crate) window_name: Option<String>,
    pub(crate) parent_frame: Option<PageId>,
    pub(crate) frames: Vec<PageId>,
    pub(crate) pending_popstate: Option<HistoryEntry>,
    pub(crate) blobs: BlobStore,
    pub(crate) window_host: Option<Arc<WindowBridge>>,
    pub(crate) window_requests: Vec<WindowRequest>,
    pub(crate) form_submissions: Vec<FormSubmission>,
    pub(crate) windows: Vec<WindowSlot>,
    pub(crate) next_window_id: u64,
    fonts: RefCell<FontSet>,
    resource_loader: Option<ResourceLoader>,
    frame_loader: Option<SharedFrameLoader>,
    script_loader: Option<SharedScriptLoader>,
    worker_script_loader: Option<SharedScriptLoader>,
    network: Option<Rc<dyn Network>>,
    cookie_bridge: Option<Arc<dyn CookieBridge>>,
}

impl fmt::Debug for Page {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("Page")
            .field("id", &self.id)
            .field("title", &self.title)
            .finish_non_exhaustive()
    }
}

impl Page {
    pub(crate) fn new(id: PageId, context_id: ContextId, viewport: ViewportSize) -> Self {
        Self {
            id,
            context_id,
            viewport,
            url: None,
            lifecycle: DocumentLifecycle::Empty,
            document: None,
            title: None,
            history: SessionHistory::new(),
            opener: None,
            window_name: None,
            parent_frame: None,
            frames: Vec::new(),
            pending_popstate: None,
            blobs: BlobStore::new(),
            window_host: None,
            window_requests: Vec::new(),
            form_submissions: Vec::new(),
            windows: Vec::new(),
            next_window_id: 1,
            fonts: RefCell::new(FontSet::new()),
            resource_loader: None,
            frame_loader: None,
            script_loader: None,
            worker_script_loader: None,
            network: None,
            cookie_bridge: None,
        }
    }

    /// Sets the default font of the page from a font file.
    ///
    /// The bytes must be a TrueType or OpenType file. Text of the page that
    /// names no font, and any generic family, draws with this font instead of
    /// the synthetic Ahem squares. Returns false when the bytes do not parse,
    /// which leaves the page unchanged.
    pub fn set_default_font(&mut self, data: &[u8]) -> bool {
        self.fonts.borrow_mut().set_default(data)
    }

    /// Sets the loader of local resources of the page.
    ///
    /// The engine calls the closure with each image URL that the document
    /// names: an `img` `src` attribute and a CSS `url()` in a `style` block or
    /// attribute. The closure returns the file bytes, or `None` when the
    /// resource cannot be read. The engine decodes PNG, JPEG and ICO bytes and
    /// ignores the others. `None` removes the loader.
    #[allow(clippy::type_complexity)]
    pub fn set_resource_loader(
        &mut self,
        loader: Option<Box<dyn Fn(&str) -> Option<Vec<u8>> + Send + Sync + 'static>>,
    ) {
        self.resource_loader = loader.map(ResourceLoader);
    }

    /// Creates a page with a parsed HTML document but without an engine.
    ///
    /// This constructor lets a host drive one page directly. The page gets the
    /// fixed diagnostic identifiers one and no URL; [`Engine`](crate::Engine)
    /// normally creates pages and assigns their identifiers.
    pub fn from_html(html: &str, viewport: ViewportSize) -> Self {
        let document = zip_dom::parse_document(html);
        let title = document.title();
        Self {
            id: PageId::from_non_zero(NonZeroU64::MIN),
            context_id: ContextId::from_non_zero(NonZeroU64::MIN),
            viewport,
            url: None,
            lifecycle: DocumentLifecycle::Complete,
            document: Some(document),
            title,
            history: SessionHistory::with_entry(Arc::from("")),
            opener: None,
            window_name: None,
            parent_frame: None,
            frames: Vec::new(),
            pending_popstate: None,
            blobs: BlobStore::new(),
            window_host: None,
            window_requests: Vec::new(),
            form_submissions: Vec::new(),
            windows: Vec::new(),
            next_window_id: 1,
            fonts: RefCell::new(FontSet::new()),
            resource_loader: None,
            frame_loader: None,
            script_loader: None,
            worker_script_loader: None,
            network: None,
            cookie_bridge: None,
        }
    }

    /// Creates a page with a parsed HTML document at a known URL.
    ///
    /// The URL becomes the address of the page and the first session-history
    /// entry, so a later `pushState` or `replaceState` resolves a relative
    /// reference against it. The URL must be absolute; a relative or invalid
    /// reference returns [`EngineError::InvalidUrl`].
    pub fn from_html_at_url(
        html: &str,
        viewport: ViewportSize,
        url: &str,
    ) -> Result<Self, EngineError> {
        let parsed = zip_net::Url::parse(url).map_err(|_| EngineError::InvalidUrl {
            url: url.to_owned(),
        })?;
        let mut page = Self::from_html(html, viewport);
        let address: Arc<str> = Arc::from(parsed.as_str());
        page.history = SessionHistory::with_entry(address.clone());
        page.url = Some(address);
        Ok(page)
    }

    /// Creates a page with a parsed XML document, such as an SVG image.
    ///
    /// Returns `None` when the source is not well-formed XML. The page has the
    /// same fixed diagnostic identifiers as [`Page::from_html`] and no URL.
    #[must_use]
    pub fn from_xml(source: &str, viewport: ViewportSize) -> Option<Self> {
        let document = zip_dom::xml::parse_xml(source)?;
        Some(Self::from_document(document, viewport))
    }

    /// Creates a page from a document the caller parsed.
    ///
    /// Use this for a document that is not HTML: parse the markup with
    /// `zip_dom` and hand the tree over. The page gets the same fixed
    /// diagnostic identifiers as [`Page::from_html`] and no URL.
    pub fn from_document(document: Document, viewport: ViewportSize) -> Self {
        let title = document.title();
        Self {
            id: PageId::from_non_zero(NonZeroU64::MIN),
            context_id: ContextId::from_non_zero(NonZeroU64::MIN),
            viewport,
            url: None,
            lifecycle: DocumentLifecycle::Complete,
            document: Some(document),
            title,
            history: SessionHistory::with_entry(Arc::from("")),
            opener: None,
            window_name: None,
            parent_frame: None,
            frames: Vec::new(),
            pending_popstate: None,
            blobs: BlobStore::new(),
            window_host: None,
            window_requests: Vec::new(),
            form_submissions: Vec::new(),
            windows: Vec::new(),
            next_window_id: 1,
            fonts: RefCell::new(FontSet::new()),
            resource_loader: None,
            frame_loader: None,
            script_loader: None,
            worker_script_loader: None,
            network: None,
            cookie_bridge: None,
        }
    }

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
            network: self.network.clone(),
            cookie_bridge: self.cookie_bridge.clone(),
            document_url: self.url.as_deref().unwrap_or("").to_owned(),
            window_host: Some(bridge),
            frame_loader: self.frame_loader.clone(),
            script_loader: self.script_loader.clone(),
            worker_script_loader: self.worker_script_loader.clone(),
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

    /// Sets the function that loads the source of a frame.
    ///
    /// A frame with a `src` gives the URL to this function and parses the text
    /// it returns; `None` means that the resource does not exist, and the frame
    /// keeps an empty document. The engine never reads a file or a socket
    /// itself, so the host keeps that power. The loader belongs to the page and
    /// reaches its realm when the realm opens.
    pub fn set_frame_loader(&mut self, loader: Option<FrameLoader>) {
        self.frame_loader = loader.map(|loader| Rc::new(RefCell::new(loader)));
    }

    /// Sets the function that loads the text and type of an external script.
    ///
    /// A classic script with a `src` gives the URL to this function and runs
    /// the text it returns, unless the MIME type blocks the response or it is
    /// not JavaScript with `nosniff`. `None` means that no external script
    /// loads. The loader belongs to the page and reaches its realm when the
    /// realm opens.
    pub fn set_script_loader(&mut self, loader: Option<ScriptLoader>) {
        self.script_loader = loader.map(|loader| Rc::new(RefCell::new(loader)));
    }

    /// Sets the function that loads the script and `importScripts` of a worker.
    ///
    /// Without a worker loader, a worker uses the script loader. The loader
    /// belongs to the page and reaches its realm when the realm opens.
    pub fn set_worker_script_loader(&mut self, loader: Option<ScriptLoader>) {
        self.worker_script_loader = loader.map(|loader| Rc::new(RefCell::new(loader)));
    }

    /// Sets the network that page requests use.
    ///
    /// A page script reaches the network through `fetch`. The network belongs
    /// to the page and reaches its realm when the realm opens. `None` makes
    /// every request fail, which is the state of a page that a host renders
    /// with no network at all.
    pub fn set_network(&mut self, network: Option<Box<dyn Network>>) {
        // `document.cookie` reads and writes the same pot as the transport, so
        // the page keeps the cookie bridge of the network the host gives.
        self.cookie_bridge = network
            .as_deref()
            .and_then(|network| network.cookie_bridge());
        self.network = network.map(|network| {
            let shared: Rc<dyn Network> = Rc::new(network);
            shared
        });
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

    /// Returns the page that opened this page with [`Engine::open_window`].
    ///
    /// [`Engine::open_window`]: crate::Engine::open_window
    #[must_use]
    pub fn opener(&self) -> Option<PageId> {
        self.opener
    }

    /// Returns the target name this page was opened with.
    ///
    /// A reserved name such as `_blank` gives `None`, because it never names a
    /// window that a later `window.open` can reuse.
    #[must_use]
    pub fn window_name(&self) -> Option<&str> {
        self.window_name.as_deref()
    }

    /// Returns the frames the engine created under this page.
    ///
    /// Each identifier is a page of its own, made by
    /// [`Engine::open_frame`](crate::Engine::open_frame) in the context of
    /// this page.
    #[must_use]
    pub fn frame_ids(&self) -> &[PageId] {
        &self.frames
    }

    /// Returns the number of child browsing contexts of the page.
    ///
    /// This is the engine side of `window.length`. The engine frame list wins
    /// while it holds a frame; before the frame builder registers one, the
    /// count falls back to the `iframe` and `frame` elements of the document.
    #[must_use]
    pub fn frame_count(&self) -> usize {
        if !self.frames.is_empty() {
            return self.frames.len();
        }
        self.document_frame_count()
    }

    /// Registers the document behind a `blob:` URL.
    ///
    /// A page script makes the URL with `URL.createObjectURL`, and the host
    /// hands the same URL and the bytes of the blob to this call. A later
    /// navigation or frame load to that URL parses the document here, so a
    /// `blob:` page works without a socket. The store keeps at most 64
    /// documents and drops the oldest first.
    ///
    /// # Errors
    ///
    /// Returns [`EngineError::InvalidUrl`] when the URL is not a `blob:` URL,
    /// and [`EngineError::UnsupportedUrl`] for a media type other than
    /// `text/html`.
    pub fn register_blob_document(
        &self,
        url: &str,
        media_type: &str,
        bytes: Vec<u8>,
    ) -> Result<(), EngineError> {
        self.blobs.insert(url, media_type, bytes)
    }

    /// Removes the document behind a `blob:` URL, as `revokeObjectURL` does.
    ///
    /// Returns whether the page held that URL.
    pub fn revoke_blob_document(&self, url: &str) -> bool {
        self.blobs.remove(url)
    }

    /// Returns the documents behind the `blob:` URLs of the page.
    #[must_use]
    pub fn blob_store(&self) -> &BlobStore {
        &self.blobs
    }

    /// Returns the loader for the frame documents that need no socket.
    ///
    /// Hand it to [`Page::set_frame_loader`] through a clone: the closure may
    /// not borrow the page that owns it.
    #[must_use]
    pub fn frame_documents(&self) -> FrameDocuments {
        FrameDocuments::new(self.blobs.clone())
    }
    /// Adds the entry of a committed navigation and drops the forward entries.
    pub(crate) fn commit_navigation(&mut self, url: Arc<str>) {
        self.history.push(url);
    }

    /// Returns the page identifier.
    pub fn id(&self) -> PageId {
        self.id
    }

    /// Returns the context that owns the page.
    pub fn context_id(&self) -> ContextId {
        self.context_id
    }

    /// Returns the current viewport.
    pub fn viewport(&self) -> ViewportSize {
        self.viewport
    }

    /// Returns the committed URL, or `None` before the first commit.
    pub fn url(&self) -> Option<&str> {
        self.url.as_deref()
    }

    /// Returns the current document lifecycle.
    pub fn lifecycle(&self) -> DocumentLifecycle {
        self.lifecycle
    }

    /// Returns `true` after a document has been attached to the page.
    pub fn has_document(&self) -> bool {
        self.document.is_some()
    }

    /// Returns the number of `iframe` and `frame` elements in the document.
    ///
    /// This is the fallback of [`Page::frame_count`]. It counts the frame
    /// elements of the page document, not the frames of a child document.
    #[must_use]
    fn document_frame_count(&self) -> usize {
        self.document
            .as_ref()
            .map_or(0, |document| count_frames(document, document.root()))
    }

    /// Returns the document title, when the document has one.
    pub fn title(&self) -> Option<&str> {
        self.title.as_deref()
    }

    /// Renders the page into a new image at the current viewport size.
    ///
    /// The image comes from `zip-paint`: it paints the white canvas, the
    /// background of the root element or of the body, which CSS propagates, and
    /// the background and border frame of each box. The document stays private;
    /// only pixels leave. Returns `None` when the viewport has a zero side or
    /// the buffer does not fit.
    #[must_use]
    pub fn render(&self) -> Option<RgbaImage> {
        let mut fonts = self.fonts.borrow().clone();
        let mut images = HashMap::new();
        let mut sizes = HashMap::new();
        let mut svg_sources: HashMap<String, Vec<u8>> = HashMap::new();
        let mut resolved = None;
        let layout = match self.document.as_ref() {
            Some(original) => {
                let document = if let Some(loader) = self.resource_loader.as_ref()
                    && super::svg_resources::has_external_svg_reference(original)
                {
                    let mut copy = original.clone();
                    let load = |url: &str| (loader.0)(url);
                    super::svg_resources::inline_external_svg_resources(&mut copy, &load);
                    &*resolved.insert(copy)
                } else {
                    original
                };
                if let Some(loader) = self.resource_loader.as_ref() {
                    let mut urls = Vec::new();
                    let mut styles = Vec::new();
                    collect_resources(document, document.root(), &mut urls, &mut styles);
                    for css in &styles {
                        for (family, url) in font_faces(css) {
                            if let Some(bytes) = (loader.0)(&url) {
                                fonts.add_face(&family, &bytes);
                            }
                        }
                        urls.extend(css_urls(css));
                    }
                    for url in urls {
                        if images.contains_key(&url) {
                            continue;
                        }
                        let Some(bytes) = (loader.0)(&url) else {
                            continue;
                        };
                        let load = |resource: &str| (loader.0)(resource);
                        let mut decoded = zip_paint::decode_image(&bytes);
                        let is_svg =
                            decoded.is_none() && super::svg_image::looks_like_svg_bytes(&bytes);
                        if is_svg {
                            decoded = super::svg_image::decode_svg_image(&bytes, &url, &load, None);
                        }
                        let Some(decoded) = decoded else {
                            continue;
                        };
                        sizes.insert(
                            url.clone(),
                            zip_layout::ImageSize {
                                width: decoded.width(),
                                height: decoded.height(),
                            },
                        );
                        if is_svg {
                            svg_sources.insert(url.clone(), bytes);
                        }
                        images.insert(url, decoded);
                    }
                }
                zip_layout::layout_page_with_images(document, self.viewport, &fonts, &sizes)
            }
            None => zip_layout::Layout::default(),
        };
        if !svg_sources.is_empty()
            && let Some(loader) = self.resource_loader.as_ref()
        {
            let targets = image_targets(&layout);
            let load = |resource: &str| (loader.0)(resource);
            for (url, (width, height)) in targets {
                let loaded;
                let bytes = if let Some(bytes) = svg_sources.get(&url) {
                    bytes.as_slice()
                } else {
                    let Some(bytes) = (loader.0)(&url) else {
                        continue;
                    };
                    loaded = bytes;
                    loaded.as_slice()
                };
                if !svg_sources.contains_key(&url) && !super::svg_image::looks_like_svg_bytes(bytes)
                {
                    continue;
                }
                if let Some(image) =
                    super::svg_image::decode_svg_image(bytes, &url, &load, Some((width, height)))
                {
                    images.insert(url, image);
                }
            }
        }
        zip_paint::paint_with_images(&layout, self.viewport, &fonts, &images)
    }
}

/// Returns the painted pixel size of each image URL in one layout.
fn image_targets(layout: &zip_layout::Layout) -> HashMap<String, (u32, u32)> {
    let urls = layout.image_urls();
    let mut targets: HashMap<String, (u32, u32)> = HashMap::new();
    fn record(
        layer: Option<&zip_layout::ImageLayer>,
        urls: &[String],
        targets: &mut HashMap<String, (u32, u32)>,
    ) {
        let Some(layer) = layer else {
            return;
        };
        let Some(url) = urls.get(layer.resource as usize) else {
            return;
        };
        let width = layer.width.ceil().max(1.0) as u32;
        let height = layer.height.ceil().max(1.0) as u32;
        let entry = targets.entry(url.clone()).or_insert((width, height));
        if u64::from(width) * u64::from(height) > u64::from(entry.0) * u64::from(entry.1) {
            *entry = (width, height);
        }
    }
    if let Some(root) = layout.root().as_ref() {
        record(root.background_image.as_ref(), urls, &mut targets);
        record(root.background_image2.as_ref(), urls, &mut targets);
        record(root.content_image.as_ref(), urls, &mut targets);
    }
    if let Some(body) = layout.body().as_ref() {
        record(body.background_image.as_ref(), urls, &mut targets);
        record(body.background_image2.as_ref(), urls, &mut targets);
        record(body.content_image.as_ref(), urls, &mut targets);
    }
    for block in layout.children() {
        record(block.background_image.as_ref(), urls, &mut targets);
        record(block.background_image2.as_ref(), urls, &mut targets);
        record(block.content_image.as_ref(), urls, &mut targets);
    }
    targets
}

/// Counts the frame elements under `node` in `document`.
fn count_frames(document: &Document, node: NodeId) -> usize {
    let Some(current) = document.node(node) else {
        return 0;
    };
    let own = usize::from(document.element_name(node).is_some_and(|name| {
        name.eq_ignore_ascii_case("iframe") || name.eq_ignore_ascii_case("frame")
    }));
    own + current
        .children()
        .iter()
        .map(|child| count_frames(document, *child))
        .sum::<usize>()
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
}

/// Collects the image URLs and CSS texts of one document subtree.
fn collect_resources(
    document: &Document,
    node: NodeId,
    urls: &mut Vec<String>,
    styles: &mut Vec<String>,
) {
    let Some(current) = document.node(node) else {
        return;
    };
    if let Some(element) = current.as_element() {
        let tag = element.qualified_name();
        let is_image = tag.eq_ignore_ascii_case("img");
        let is_style = tag.eq_ignore_ascii_case("style");
        for attribute in element.attributes() {
            if is_image && attribute.name().eq_ignore_ascii_case("src") {
                let value = attribute.value().trim();
                if !value.is_empty() {
                    urls.push(value.to_owned());
                }
            }
            if attribute.name().eq_ignore_ascii_case("style") {
                styles.push(attribute.value().to_owned());
            }
        }
        if is_style {
            let mut text = String::new();
            for child in current.children() {
                if let Some(data) = document.node(*child).and_then(|node| node.data().as_text()) {
                    text.push_str(data);
                }
            }
            styles.push(text);
        }
    }
    let children: Vec<NodeId> = current.children().to_vec();
    for child in children {
        collect_resources(document, child, urls, styles);
    }
}

/// Returns every URL written in CSS `url()` functions, in source order.
fn css_urls(css: &str) -> Vec<String> {
    let lower = css.to_ascii_lowercase();
    let mut urls = Vec::new();
    let mut start = 0;
    while let Some(offset) = lower.get(start..).and_then(|rest| rest.find("url(")) {
        let open = start + offset + 4;
        let Some(rest) = css.get(open..) else {
            break;
        };
        let trimmed = rest.trim_start();
        let consumed = rest.len() - trimmed.len();
        let (url, length) = match trimmed.chars().next() {
            Some(quote @ ('\'' | '"')) => {
                let inner = &trimmed[1..];
                match inner.find(quote) {
                    Some(close) => (&inner[..close], 1 + close + 1),
                    None => (inner, 1 + inner.len()),
                }
            }
            _ => match trimmed.find(')') {
                Some(close) => (&trimmed[..close], close),
                None => (trimmed, trimmed.len()),
            },
        };
        let url = url.trim();
        if !url.is_empty() {
            urls.push(url.to_owned());
        }
        start = open + consumed + length + 1;
        if start >= css.len() {
            break;
        }
    }
    urls
}

/// Returns the family name and URL of each `@font-face` rule of one sheet.
fn font_faces(css: &str) -> Vec<(String, String)> {
    let lower = css.to_ascii_lowercase();
    let mut faces = Vec::new();
    let mut start = 0;
    while let Some(offset) = lower.get(start..).and_then(|rest| rest.find("@font-face")) {
        let at = start + offset;
        let Some(open) = lower
            .get(at..)
            .and_then(|rest| rest.find('{'))
            .map(|i| at + i)
        else {
            break;
        };
        let mut depth = 0_i32;
        let mut end = None;
        for (index, character) in lower[open..].char_indices() {
            match character {
                '{' => depth += 1,
                '}' => {
                    depth -= 1;
                    if depth == 0 {
                        end = Some(open + index);
                        break;
                    }
                }
                _ => {}
            }
        }
        let Some(end) = end else {
            break;
        };
        let body = css.get(open + 1..end).unwrap_or("");
        let body_lower = body.to_ascii_lowercase();
        if let Some(family_at) = body_lower.find("font-family") {
            let rest = body.get(family_at + "font-family".len()..).unwrap_or("");
            if let Some((_, value)) = rest.split_once(':') {
                let family = value
                    .split([';', '}'])
                    .next()
                    .unwrap_or("")
                    .trim()
                    .trim_matches(['"', '\''])
                    .trim()
                    .to_owned();
                if let Some(url) = css_urls(body).into_iter().next() {
                    faces.push((family, url));
                }
            }
        }
        start = end + 1;
        if start >= css.len() {
            break;
        }
    }
    faces
}
