//! The boxes a page hands to the painter.
//!
//! A box is a border box with its background, its border, its corner radius,
//! its gradient, its shadow and its outline. A run is one stretch of Ahem text.
//! The types carry geometry only; no function of this module reads a document.

use crate::Gradient;

/// The default margin of the `body` element, in CSS pixels.
pub const BODY_MARGIN: f32 = 8.0;

/// A block box in viewport coordinates, in CSS pixels.
///
/// The box is the border box: content plus padding plus border. The border is
/// uniform, so one width describes all four sides.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct BlockBox {
    /// Distance from the left edge of the viewport to the border box.
    pub x: f32,
    /// Distance from the top edge of the viewport to the border box.
    pub y: f32,
    /// Width of the border box.
    pub width: f32,
    /// Height of the border box.
    pub height: f32,
    /// Background color as 8-bit sRGB with straight alpha, when the cascade
    /// declares a form the slice reads.
    pub background: Option<[u8; 4]>,
    /// Width of the border on each side, in CSS pixels. Zero when the box has
    /// no border, and the border box is then the padding box.
    pub border_width: f32,
    /// Border color as 8-bit sRGB with straight alpha, when the slice reads it.
    pub border_color: Option<[u8; 4]>,
    /// Style of the border, from `border-style`.
    pub border_style: BorderStyle,
    /// Corner radius of the border box, in CSS pixels. The slice reads one
    /// uniform radius; zero gives square corners.
    pub border_radius: f32,
    /// Background gradient of the box, when the cascade declares a
    /// `linear-gradient` the reader understands.
    pub gradient: Option<Gradient>,
    /// Outer shadow of the box, when `box-shadow` declares one the reader
    /// understands.
    pub shadow: Option<BoxShadow>,
    /// Outline of the box, when `outline-style` is not `none`.
    pub outline: Option<Outline>,
    /// Clip rectangle of the box, in viewport pixels: `left`, `top`, `right`,
    /// `bottom`. Absent when nothing clips this box.
    pub clip: Option<[f32; 4]>,
    /// True when the content of the box is clipped to its padding box, which
    /// `overflow` other than `visible` means here: there is no scroll.
    pub clips: bool,
}

/// A shadow of a box, in viewport pixels from the box.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct BoxShadow {
    /// Offset of the shadow to the right, in CSS pixels.
    pub x: f32,
    /// Offset of the shadow down, in CSS pixels.
    pub y: f32,
    /// Blur radius, in CSS pixels. Zero is a sharp edge.
    pub blur: f32,
    /// Spread radius, in CSS pixels.
    pub spread: f32,
    /// Color as 8-bit sRGB with straight alpha.
    pub color: [u8; 4],
}

/// An outline drawn around a box, outside its border.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Outline {
    /// Width of the line, in CSS pixels.
    pub width: f32,
    /// Distance from the border box, in CSS pixels.
    pub offset: f32,
    /// Color as 8-bit sRGB with straight alpha.
    pub color: [u8; 4],
    /// Style of the line, from `outline-style`.
    pub style: BorderStyle,
}

/// The decoration lines of one text run.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Decoration {
    /// A line under the text.
    pub underline: bool,
    /// A line over the text.
    pub overline: bool,
    /// A line through the middle of the text.
    pub line_through: bool,
    /// Color of the lines as 8-bit sRGB with straight alpha.
    pub color: [u8; 4],
    /// Thickness of the lines, in CSS pixels.
    pub thickness: f32,
    /// Vertical shift of the underline and the overline, from
    /// `text-underline-offset`: down for the underline, up for the overline.
    pub offset: f32,
    /// `[start, end]` shortening of the lines, from `text-decoration-inset`.
    pub inset: [f32; 2],
}

/// The border styles a box can carry.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum BorderStyle {
    /// No border, or a style this slice paints as nothing.
    #[default]
    None,
    /// A solid frame.
    Solid,
    /// A frame of dashes.
    Dashed,
    /// A frame of dots.
    Dotted,
    /// Two solid lines with a gap between them.
    Double,
    /// A carved frame: a dark inner edge and a light outer one.
    Groove,
    /// A raised frame: a light inner edge and a dark outer one.
    Ridge,
    /// A frame that looks pressed in.
    Inset,
    /// A frame that looks raised.
    Outset,
}

/// The boxes of one page.
///
/// The boxes are painted in order: the body first, then its block descendants
/// in document order, each parent before its children. They may overlap, since
/// a child sits inside the box of its parent and paints over it.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Layout {
    pub(crate) root: Option<BlockBox>,
    pub(crate) body: Option<BlockBox>,
    pub(crate) children: Vec<BlockBox>,
    pub(crate) text: Vec<TextRun>,
}

/// One stretch of text, in viewport coordinates.
///
/// The page draws Ahem, the test font of WPT: every glyph is a filled square
/// of the font size and a space is empty. A run therefore carries the box of a
/// stretch of characters and its color, not any glyph outline, and the painter
/// fills that box. `height` is the font size, and `y` is the top of the line
/// box, so a run can be shorter than its line.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct TextRun {
    /// Distance from the left edge of the viewport to the first glyph.
    pub x: f32,
    /// Distance from the top edge of the viewport to the top of the run.
    pub y: f32,
    /// Width of the run: one font size per character, spacing included.
    pub width: f32,
    /// Height of the run, which is the font size.
    pub height: f32,
    /// Color as 8-bit sRGB with straight alpha.
    pub color: [u8; 4],
    /// Decoration lines of the run, when `text-decoration-line` declares one.
    pub decoration: Option<Decoration>,
    /// Clip rectangle of the run, in viewport pixels: `left`, `top`, `right`,
    /// `bottom`. Absent when nothing clips it.
    pub clip: Option<[f32; 4]>,
}

impl Layout {
    /// Returns the box of the root `html` element, if the document has one.
    ///
    /// CSS paints the background of this box over the whole canvas, and lets
    /// the body background reach the canvas only when this box has none.
    #[must_use]
    pub fn root(&self) -> Option<BlockBox> {
        self.root
    }

    /// Returns the body box, if the document has a body element.
    #[must_use]
    pub fn body(&self) -> Option<BlockBox> {
        self.body
    }

    /// Returns the block descendants of the body, in paint order.
    ///
    /// A parent comes before its children, and siblings keep document order.
    #[must_use]
    pub fn children(&self) -> &[BlockBox] {
        &self.children
    }

    /// Returns the text runs of the page, in document order.
    ///
    /// A run holds the box of a stretch of Ahem glyphs and its color, because a
    /// glyph of Ahem is a filled square. The painter draws the runs after every
    /// block box, which is exact while no later box covers an earlier line of
    /// text.
    #[must_use]
    pub fn text(&self) -> &[TextRun] {
        &self.text
    }
}
