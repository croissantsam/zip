//! Page state exposed by the embedding API.

use crate::error::EngineError;
use crate::ids::{ContextId, PageId};
use crate::render::RgbaImage;
use crate::script::{ScriptOutcome, ScriptRealm};
use std::fmt;
use std::num::NonZeroU64;
use std::sync::Arc;
use zip_base::ViewportSize;
use zip_dom::Document;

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

/// A web page owned by the engine.
///
/// A page is not a DOM document, but it owns one after a navigation commits.
/// The function a host gives to load the source of a frame.
///
/// It receives the URL of the frame and returns the text to parse, or `None`
/// when the host has no such resource.
pub type FrameLoader = Box<dyn FnMut(&str) -> Option<String>>;

/// The document is an internal implementation detail; embedders can read safe
/// summary information such as the title through this type.
#[derive(Debug)]
pub struct Page {
    pub(crate) id: PageId,
    pub(crate) context_id: ContextId,
    pub(crate) viewport: ViewportSize,
    pub(crate) url: Option<Arc<str>>,
    pub(crate) lifecycle: DocumentLifecycle,
    pub(crate) document: Option<Document>,
    pub(crate) title: Option<String>,
}

/// Paints one block box: its background, then its border frame.
///
/// A transparent background paints nothing, so what is below shows through.
/// The initial value of `background-color` is transparent. An opaque color
/// copies its bytes, and a translucent one blends over the pixels already
/// there, source over, in 8-bit sRGB.
///
/// The background covers the whole border box, which is what `background-clip:
/// border-box` means. The border frame then paints over it, inside the border
/// box, on the four sides, in `border_width` pixels. A box with a zero width or
/// no border color paints the background alone.
///
/// The box carries no border style yet, so every border paints solid. A dashed
/// or dotted border therefore paints as a solid frame until the layout carries
/// `border-style`.
fn paint_box(image: &mut RgbaImage, block: &zip_layout::BlockBox) {
    let x = block.x.round() as i32;
    let y = block.y.round() as i32;
    let width = block.width.max(0.0).round() as u32;
    let height = block.height.max(0.0).round() as u32;

    if let Some(background) = block.background.filter(|color| color[3] > 0) {
        paint_rect(image, x, y, width, height, background);
    }
    let Some(color) = block.border_color.filter(|color| color[3] > 0) else {
        return;
    };
    let border = block.border_width.round().max(0.0) as u32;
    if border == 0 || width == 0 || height == 0 {
        return;
    }

    // The top and bottom bands span the whole box, the left and right bands
    // fill the middle. A box thinner than two borders is fully covered.
    let band = border.min(height);
    paint_rect(image, x, y, width, band, color);
    paint_rect(image, x, y + (height - band) as i32, width, band, color);
    let middle = height.saturating_sub(band.saturating_mul(2));
    if middle > 0 {
        let side = border.min(width);
        paint_rect(image, x, y + band as i32, side, middle, color);
        paint_rect(
            image,
            x + (width - side) as i32,
            y + band as i32,
            side,
            middle,
            color,
        );
    }
}

/// Paints one rectangle in one color, opaque or translucent.
fn paint_rect(image: &mut RgbaImage, x: i32, y: i32, width: u32, height: u32, color: [u8; 4]) {
    if width == 0 || height == 0 {
        return;
    }
    if color[3] == 255 {
        image.fill_rect(x, y, width, height, color);
        return;
    }
    blend_rect(image, x, y, width, height, color);
}

/// Fills the whole canvas with one background color.
///
/// An opaque color replaces every pixel; a translucent one blends over the
/// white canvas, which is the initial background of the viewport.
fn fill_canvas(image: &mut RgbaImage, color: [u8; 4]) {
    paint_rect(image, 0, 0, image.width(), image.height(), color);
}

/// Paints one rectangle with a translucent color over the pixels below it.
///
/// The rectangle is clipped to the image, as [`RgbaImage::fill_rect`] clips, so
/// a negative origin or a size past the edge paints only the part inside it.
fn blend_rect(image: &mut RgbaImage, x: i32, y: i32, width: u32, height: u32, source: [u8; 4]) {
    let image_width = i64::from(image.width());
    let image_height = i64::from(image.height());
    let left = i64::from(x).max(0);
    let top = i64::from(y).max(0);
    let right = (i64::from(x) + i64::from(width)).min(image_width);
    let bottom = (i64::from(y) + i64::from(height)).min(image_height);
    for row in top..bottom {
        for column in left..right {
            let (Ok(px), Ok(py)) = (u32::try_from(column), u32::try_from(row)) else {
                continue;
            };
            let Some(under) = image.pixel(px, py) else {
                continue;
            };
            let composed = blend(source, under);
            image.fill_rect(column as i32, row as i32, 1, 1, composed);
        }
    }
}

/// Composes one source pixel over one destination pixel.
///
/// Both sides are straight alpha. The result rounds once per channel, which
/// keeps the value within one step of the exact composition.
fn blend(source: [u8; 4], under: [u8; 4]) -> [u8; 4] {
    let source_alpha = u32::from(source[3]);
    let under_alpha = u32::from(under[3]);
    let kept = under_alpha * (255 - source_alpha) / 255;
    let alpha = source_alpha + kept;
    if alpha == 0 {
        return [0, 0, 0, 0];
    }
    let mut composed = [0_u8; 4];
    for (index, channel) in composed.iter_mut().take(3).enumerate() {
        let value = u32::from(source[index]) * source_alpha + u32::from(under[index]) * kept;
        *channel = ((value + alpha / 2) / alpha) as u8;
    }
    composed[3] = alpha as u8;
    composed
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
        }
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
        }
    }

    /// Opens a JavaScript realm over the page's private document.
    ///
    /// The realm keeps its globals and microtask queue between evaluations.
    /// Drop it to write its document changes back to the page. Only one realm
    /// can be open on a thread at a time. The document stays private.
    pub fn open_script_realm(&mut self) -> Result<ScriptRealm<'_>, EngineError> {
        if crate::script::has_session() {
            return Err(EngineError::ScriptError {
                name: "Error".to_owned(),
                message: "another script realm is open on this thread".to_owned(),
            });
        }
        self.ensure_script_document();
        let Some(document) = self.document.take() else {
            return Err(EngineError::ScriptError {
                name: "Error".to_owned(),
                message: "page has no document".to_owned(),
            });
        };
        crate::script::begin(document);
        ScriptRealm::open(self)
    }

    /// Sets the function that loads the source of a frame.
    ///
    /// A frame with a `src` gives the URL to this function and parses the text
    /// it returns; `None` means that the resource does not exist, and the frame
    /// keeps an empty document. The engine never reads a file or a socket
    /// itself, so the host keeps that power. The loader belongs to the thread:
    /// set it before `open_script_realm`, and replace it for the next page.
    pub fn set_frame_loader(&mut self, loader: Option<FrameLoader>) {
        crate::script::set_frame_loader(loader);
    }

    /// Runs a script against the page's private document.
    ///
    /// The script sees a `document` global with `write`, `title`, `body`,
    /// `createElement` and `getElementById`. It runs synchronously in a realm
    /// that lives for this call only. The document stays private; the result
    /// carries only safe summaries. Every failure is a typed [`EngineError`].
    pub fn run_script(&mut self, source: &str) -> Result<ScriptOutcome, EngineError> {
        let mut realm = self.open_script_realm()?;
        let evaluation = realm.eval(source)?;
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

    /// Puts a document back after a script realm closes.
    pub(crate) fn restore_document(&mut self, document: Document) {
        self.document = Some(document);
        self.title = self.document.as_ref().and_then(Document::title);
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

    /// Returns the document title, when the document has one.
    pub fn title(&self) -> Option<&str> {
        self.title.as_deref()
    }

    /// Renders the page into a new image at the current viewport size.
    ///
    /// The canvas is white, or takes the declared background of the root
    /// element, or the background of the body when the root has none, which is
    /// what CSS propagates. Each box then paints its background and its border
    /// frame in `border_width` pixels, and a translucent color blends over what
    /// is below it. Every border paints solid, because the box carries no
    /// border style yet. Text and images are not painted. The document stays
    /// private; only pixels leave. Returns `None` when the viewport has a zero
    /// side or the buffer does not fit.
    #[must_use]
    pub fn render(&self) -> Option<RgbaImage> {
        let mut image = RgbaImage::filled(
            self.viewport.width(),
            self.viewport.height(),
            RgbaImage::WHITE,
        )?;
        let Some(document) = self.document.as_ref() else {
            return Some(image);
        };
        let layout = zip_layout::layout_page(document, self.viewport);
        // CSS paints the background of the root element over the whole canvas.
        // With no root background, the body one reaches the canvas, and the
        // body box does not paint it a second time.
        let root_background = layout
            .root()
            .and_then(|root| root.background)
            .filter(|color| color[3] > 0);
        let body_background = layout
            .body()
            .and_then(|body| body.background)
            .filter(|color| color[3] > 0);
        if let Some(background) = root_background.or(body_background) {
            fill_canvas(&mut image, background);
        }
        if root_background.is_some()
            && let Some(body) = layout.body()
        {
            paint_box(&mut image, &body);
        }
        for child in layout.children() {
            paint_box(&mut image, child);
        }
        Some(image)
    }
}
