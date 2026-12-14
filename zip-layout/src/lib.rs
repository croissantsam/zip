//! Block layout of the Zip web engine, first slice.
//!
//! Two kinds of box exist: the `body` element and every block descendant below
//! it. Width, height, margins, padding and borders come from the `<style>`
//! sheets of the document when they declare a pixel length, and from the user
//! agent rules otherwise: an 8 pixel margin on each side of the body, a size
//! that the viewport leaves, and no margin on a descendant. A `div` is a block
//! box; any other element takes the initial `display: inline` and gets no box
//! yet.
//!
//! A box is a border box: it covers the content, the padding and the border on
//! each side. A declared `width` and `height` are the content size, as CSS says,
//! so the border box is larger by the padding and the two borders. The border
//! is uniform: when the four sides differ, the top side wins. It exists only
//! when `border-style` is neither `none` nor `hidden` and the width is positive,
//! and a `currentcolor` border takes the computed `color` of the element.
//!
//! A block with `height: auto` takes its content height: the lines of its own
//! inline content, then the sum of its block children, each with its top and
//! bottom margin, plus its vertical padding and borders. Margins collapse
//! between adjacent siblings, where the larger of the bottom and the top margin
//! wins, and between a parent and its first child, when the parent has no
//! border and no padding on that side. The bottom margin of a last child does
//! not collapse with the parent bottom margin yet.
//!
//! The inline content of a block is laid out in Ahem metrics, in `text.rs`. Ahem
//! is the test font of WPT: a glyph is a filled square of the font size and a
//! space is empty, so no font file is read. White space is collapsed as
//! `white-space` says, a word that does not fit starts a new line, `line-height`
//! sizes the line box, `text-align` shifts the line, and the glyphs leave as
//! [`TextRun`]s that the painter fills. The text of a block follows its block
//! children, which is exact while a block child starts every content group.
//!
//! A length may be a pixel value, a percentage or `auto`. A percentage of a
//! `width`, of a `margin-*` or of a `padding-*` resolves against the width of
//! the containing block content box, and a percentage of a `height` against the
//! height of that box, which must be definite. `auto` on a horizontal margin
//! centres a box of declared width in its containing block; it counts as zero
//! on a vertical margin, and on a box whose width is also `auto`.
//!
//! `position` moves a box in three ways. `relative` keeps the box in the flow
//! and shifts it, with its whole subtree, by `top` or `left` (`bottom` and
//! `right` shift it the other way). `absolute` and `fixed` take the box out of
//! the flow: it gives no height to its parent and no place to its siblings, and
//! it places itself against the padding box of its nearest positioned ancestor,
//! or against the viewport when there is none. `static` is the flow itself, and
//! `sticky` behaves as `static` because there is no scroll yet.
//!
//! `zip-style` has no user agent origin, so the initial `0px` of a margin
//! cannot be told apart from a declared zero. A zero margin therefore counts as
//! undeclared and gets the 8 pixel default on the body. The `margin`, `padding`
//! and `background` shorthands are expanded by `zip-style`; the `border`
//! shorthand is up to it too.
//!
//! This crate produces geometry only. Turning a box into pixels is the job of
//! the painter, which lives in `zip-paint`.

#![forbid(unsafe_code)]

mod color;
mod shadow;
mod text;

pub use color::Gradient;

use zip_base::ViewportSize;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyle, ComputedStyles, PropertyId, StyleSheet};

/// The default margin of the `body` element, in CSS pixels.
pub const BODY_MARGIN: f32 = 8.0;

/// One length as the cascade declares it.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Length {
    /// `auto`: the containing block or the box itself decides.
    Auto,
    /// An absolute length, in CSS pixels.
    Px(f32),
    /// A percentage of the containing block, kept as a fraction.
    Percent(f32),
}

impl Length {
    /// Reads a declared length.
    ///
    /// Returns `None` for a form this slice does not read, such as `calc()` or
    /// a unit other than `px`.
    fn read(value: &str) -> Option<Self> {
        let value = value.trim();
        if value.eq_ignore_ascii_case("auto") {
            return Some(Self::Auto);
        }
        if let Some(number) = value.strip_suffix('%') {
            let fraction = number.trim().parse::<f32>().ok()? / 100.0;
            return fraction.is_finite().then_some(Self::Percent(fraction));
        }
        pixel(value).map(Self::Px)
    }

    /// Returns the length in CSS pixels, or `None` for `auto`.
    fn resolve(self, base: f32) -> Option<f32> {
        match self {
            Self::Auto => None,
            Self::Px(value) => value.is_finite().then_some(value),
            Self::Percent(fraction) => {
                let value = base * fraction;
                value.is_finite().then_some(value)
            }
        }
    }
}

/// How one box takes part in the flow of its containing block.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Scheme {
    /// In the flow, at its static position.
    Flow,
    /// In the flow, then shifted by its offsets.
    Relative,
    /// Out of the flow, placed against its containing block.
    Absolute,
}

/// Reads the positioning scheme of a box.
///
/// `fixed` is absolute against the viewport, and `sticky` behaves as `static`
/// until a scroll moves it, which this slice does not have.
fn scheme(style: Option<&ComputedStyle<'_>>) -> Scheme {
    let Some(style) = style else {
        return Scheme::Flow;
    };
    let position = style.get(PropertyId::Position);
    if position.eq_ignore_ascii_case("relative") {
        Scheme::Relative
    } else if position.eq_ignore_ascii_case("absolute") || position.eq_ignore_ascii_case("fixed") {
        Scheme::Absolute
    } else {
        Scheme::Flow
    }
}

/// The rectangle that an absolutely positioned box places itself against.
///
/// It is the padding box of the nearest positioned ancestor, or the viewport
/// when there is none. The height is `None` while the box below is still being
/// laid out, so a `bottom` offset against it counts as `auto`.
#[derive(Clone, Copy, Debug)]
struct Containing {
    /// Left edge of the containing block, in viewport coordinates.
    x: f32,
    /// Top edge of the containing block, in viewport coordinates.
    y: f32,
    /// Width of the containing block, in CSS pixels.
    width: f32,
    /// Height of the containing block, when it is definite.
    height: Option<f32>,
}

/// The four offsets of one box, in CSS pixels.
#[derive(Clone, Copy, Debug, Default)]
struct Offsets {
    /// `left`, resolved against the containing block width.
    left: Option<f32>,
    /// `right`, resolved against the containing block width.
    right: Option<f32>,
    /// `top`, resolved against the containing block height.
    top: Option<f32>,
    /// `bottom`, resolved against the containing block height.
    bottom: Option<f32>,
}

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
}

/// The boxes of one page.
///
/// The boxes are painted in order: the body first, then its block descendants
/// in document order, each parent before its children. They may overlap, since
/// a child sits inside the box of its parent and paints over it.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Layout {
    root: Option<BlockBox>,
    body: Option<BlockBox>,
    children: Vec<BlockBox>,
    text: Vec<TextRun>,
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
}

/// The boxes and the text runs of the page being laid out.
///
/// The two travel together because one shift moves both: a relative box
/// displaces its text with it, and so does an absolutely positioned one.
struct Flow<'a> {
    /// Block boxes, in paint order.
    boxes: &'a mut Vec<BlockBox>,
    /// Text runs, in paint order.
    runs: &'a mut Vec<TextRun>,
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

/// Lays out one document for a viewport.
///
/// The `body` element is a block box. A declared pixel length wins over the
/// user agent default, and an 8 pixel margin insets the box when the cascade
/// declares no margin. Each block child starts below the box before it, inside
/// the content box of its parent, and the first child margin collapses with the
/// body top margin when the body has no border and no top padding.
#[must_use]
pub fn layout_page(document: &Document, viewport: ViewportSize) -> Layout {
    let Some(body) = find_body(document) else {
        return Layout::default();
    };

    let texts = style_texts(document);
    let sheets: Vec<StyleSheet<'_>> = texts
        .iter()
        .filter_map(|text| StyleSheet::parse(text.as_str()).ok())
        .collect();
    let borrowed: Vec<&StyleSheet<'_>> = sheets.iter().collect();
    let styles = ComputedStyles::compute(document, &borrowed);

    let body_style = styles.get(body);
    let viewport_width = viewport.width() as f32;
    let viewport_height = viewport.height() as f32;
    let metrics = horizontal(body_style, viewport_width, BODY_MARGIN);
    let margin_top = body_outer_top_margin(document, body, &styles, viewport_width);
    let body_height = used_height(body_style, Some(viewport_height));

    let collapse_first = metrics.border_width == 0.0 && metrics.padding_top == 0.0;
    // An absolutely positioned descendant places itself against the body
    // padding box when the body is positioned, and against the viewport
    // otherwise.
    let containing = match scheme(body_style) {
        Scheme::Flow => Containing {
            x: 0.0,
            y: 0.0,
            width: viewport_width,
            height: Some(viewport_height),
        },
        Scheme::Relative | Scheme::Absolute => Containing {
            x: metrics.margin_left + metrics.border_width,
            y: margin_top + metrics.border_width,
            width: (metrics.content_width + metrics.padding_left + metrics.padding_right).max(0.0),
            height: None,
        },
    };
    let mut children = Vec::new();
    let content = ContentRect {
        x: metrics.margin_left + metrics.border_width + metrics.padding_left,
        y: margin_top + metrics.border_width + metrics.padding_top,
        width: metrics.content_width,
        height: body_height,
    };
    let mut runs = Vec::new();
    // The inline content of the body follows its block children. A page that
    // mixes the two keeps the text after the blocks, which is exact only when
    // a block starts every content group.
    let (children_height, text_height) = {
        let mut flow = Flow {
            boxes: &mut children,
            runs: &mut runs,
        };
        let children_height = layout_children(
            document,
            body,
            &styles,
            content,
            collapse_first,
            containing,
            &mut flow,
        );
        let text_height = text::layout_inline(
            document,
            &styles,
            body,
            content.x,
            content.y + children_height,
            content.width,
            flow.runs,
        );
        (children_height, text_height)
    };
    let content_height = body_height.unwrap_or(children_height + text_height);

    let box_width = metrics.content_width
        + metrics.padding_left
        + metrics.padding_right
        + 2.0 * metrics.border_width;
    let box_height =
        content_height + metrics.padding_top + metrics.padding_bottom + 2.0 * metrics.border_width;
    let body_box = BlockBox {
        x: metrics.margin_left,
        y: margin_top,
        width: box_width,
        height: box_height,
        background: background(body_style),
        border_width: metrics.border_width,
        border_color: metrics.border_color,
        border_style: border_kind(body_style),
        border_radius: radius(body_style, box_width, box_height),
        gradient: gradient(body_style, box_width, box_height),
        shadow: shadow::box_shadow(body_style),
        outline: shadow::outline(body_style),
    };

    let root =
        find_element(document, "html").map(|root| html_box(styles.get(root), viewport, body_box));

    Layout {
        root,
        body: Some(body_box),
        children,
        text: runs,
    }
}

/// Builds the box of the root `html` element.
///
/// The user agent gives the root no margin, so it starts at the viewport
/// origin. Its `height: auto` covers the body box, and its `width: auto` the
/// viewport.
fn html_box(style: Option<&ComputedStyle<'_>>, viewport: ViewportSize, body: BlockBox) -> BlockBox {
    let viewport_width = viewport.width() as f32;
    let viewport_height = viewport.height() as f32;
    let width = length_px(style, PropertyId::Width, viewport_width).unwrap_or(viewport_width);
    let height =
        used_height(style, Some(viewport_height)).unwrap_or((body.y + body.height).max(0.0));
    let (border_width, border_color) = border(style);
    BlockBox {
        x: 0.0,
        y: 0.0,
        width,
        height,
        background: background(style),
        border_width,
        border_color,
        border_style: border_kind(style),
        border_radius: radius(style, width, height),
        gradient: gradient(style, width, height),
        shadow: shadow::box_shadow(style),
        outline: shadow::outline(style),
    }
}

/// Lays out the block children of one node, one below the other.
///
/// Pushes each child box, then the boxes of its descendants, into `boxes`. The
/// boxes start at `content_x` and `content_y`, the top left corner of the
/// parent content box, and a child is at most `content_width` wide. Returns the
/// used content height, margins included.
///
/// Adjacent margins collapse: the gap between two children is the larger of the
/// bottom margin of the first and the top margin of the second. With
/// `collapse_first`, the top margin of the first child collapsed with the
/// parent margin, so it adds nothing here.
fn layout_children(
    document: &Document,
    parent: NodeId,
    styles: &ComputedStyles<'_>,
    content: ContentRect,
    collapse_first: bool,
    containing: Containing,
    flow: &mut Flow<'_>,
) -> f32 {
    let mut top = content.y;
    let mut pending_bottom: f32 = 0.0;
    let mut first = true;
    let Some(node) = document.node(parent) else {
        return 0.0;
    };
    for child in node.children() {
        if !is_block_child(document, *child, styles) {
            continue;
        }
        let style = styles.get(*child);
        let margin_top = if first && collapse_first {
            0.0
        } else {
            outer_top_margin(document, *child, styles, content.width)
        };
        let child_top = if first {
            top + margin_top
        } else {
            top + pending_bottom.max(margin_top)
        };
        if scheme(style) == Scheme::Absolute {
            // Out of the flow: it gives no height to the parent and no place
            // to its siblings, and it does not collapse a margin with them.
            layout_absolute(
                document, *child, styles, child_top, content, containing, flow,
            );
            continue;
        }
        let start = flow.boxes.len();
        let run_start = flow.runs.len();
        let height = layout_block(
            document, *child, styles, child_top, content, containing, flow,
        );
        if scheme(style) == Scheme::Relative {
            let offsets = offsets(style, content.width, content.height);
            let (dx, dy) = relative_delta(&offsets);
            shift(&mut flow.boxes[start..], dx, dy);
            shift_runs(&mut flow.runs[run_start..], dx, dy);
        }
        top = child_top + height;
        pending_bottom = vertical_margin(style, PropertyId::MarginBottom, content.width);
        first = false;
    }
    top - content.y + pending_bottom
}

/// Lays out one block box and its descendants, and returns its used height.
///
/// `border_top` is the top edge of the border box. The box is pushed before its
/// children, which keeps paint order: a parent paints under its children.
fn layout_block(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    border_top: f32,
    parent: ContentRect,
    containing: Containing,
    flow: &mut Flow<'_>,
) -> f32 {
    let style = styles.get(node);
    let metrics = horizontal(style, parent.width, 0.0);
    let x = parent.x + metrics.margin_left;
    let width = metrics.content_width
        + metrics.padding_left
        + metrics.padding_right
        + 2.0 * metrics.border_width;
    let index = flow.boxes.len();
    flow.boxes.push(BlockBox {
        x,
        y: border_top,
        width,
        height: 0.0,
        background: background(style),
        border_width: metrics.border_width,
        border_color: metrics.border_color,
        border_style: border_kind(style),
        border_radius: 0.0,
        gradient: None,
        shadow: shadow::box_shadow(style),
        outline: shadow::outline(style),
    });

    let collapse_first = metrics.border_width == 0.0 && metrics.padding_top == 0.0;
    // A positioned box becomes the containing block of its absolute
    // descendants. Its height is not known yet, so a `bottom` offset against it
    // counts as `auto`.
    let inside = match scheme(style) {
        Scheme::Flow => containing,
        Scheme::Relative | Scheme::Absolute => Containing {
            x: x + metrics.border_width,
            y: border_top + metrics.border_width,
            width: (metrics.content_width + metrics.padding_left + metrics.padding_right).max(0.0),
            height: None,
        },
    };
    let content = ContentRect {
        x: x + metrics.border_width + metrics.padding_left,
        y: border_top + metrics.border_width + metrics.padding_top,
        width: metrics.content_width,
        height: used_height(style, parent.height),
    };
    let children_height = layout_children(
        document,
        node,
        styles,
        content,
        collapse_first,
        inside,
        flow,
    );
    let text_height = text::layout_inline(
        document,
        styles,
        node,
        content.x,
        content.y + children_height,
        content.width,
        flow.runs,
    );
    let content_height = content.height.unwrap_or(children_height + text_height);
    let height =
        content_height + metrics.padding_top + metrics.padding_bottom + 2.0 * metrics.border_width;
    if let Some(block) = flow.boxes.get_mut(index) {
        block.height = height;
        block.gradient = gradient(style, width, height);
        block.border_radius = radius(style, width, height);
    }
    height
}

/// Lays out one absolutely positioned box and its descendants.
///
/// The box is laid out first at its static position, where the flow would put
/// it, and it is placed against its containing block after that. The whole
/// subtree then moves by the same shift, so a descendant keeps its place inside
/// the box. The box takes no place in the flow: the caller does not advance.
fn layout_absolute(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    static_top: f32,
    parent: ContentRect,
    containing: Containing,
    flow: &mut Flow<'_>,
) {
    let style = styles.get(node);
    let base = containing.width;
    let (border_width, border_color) = border(style);
    let padding_left = length_px(style, PropertyId::PaddingLeft, base).unwrap_or(0.0);
    let padding_right = length_px(style, PropertyId::PaddingRight, base).unwrap_or(0.0);
    let padding_top = length_px(style, PropertyId::PaddingTop, base).unwrap_or(0.0);
    let padding_bottom = length_px(style, PropertyId::PaddingBottom, base).unwrap_or(0.0);
    let margin_left = margin_px(style, PropertyId::MarginLeft, base);
    let margin_right = margin_px(style, PropertyId::MarginRight, base);
    let margin_top = margin_px(style, PropertyId::MarginTop, base);
    let margin_bottom = margin_px(style, PropertyId::MarginBottom, base);
    let edges_x = padding_left + padding_right + 2.0 * border_width;
    let edges_y = padding_top + padding_bottom + 2.0 * border_width;
    let offsets = offsets(style, base, containing.height);

    // `width: auto` fills the containing block, except between a `left` and a
    // `right` that leave less room than that.
    let content_width = match length(style, PropertyId::Width) {
        Some(Length::Auto) | None => match (offsets.left, offsets.right) {
            (Some(left), Some(right)) => {
                (containing.width - left - right - edges_x - margin_left - margin_right).max(0.0)
            }
            _ => (containing.width - edges_x - margin_left - margin_right).max(0.0),
        },
        Some(declared) => declared.resolve(base).map_or(0.0, |value| value.max(0.0)),
    };
    let box_width = content_width + edges_x;
    let declared_height = used_height(style, containing.height);

    let index = flow.boxes.len();
    let run_start = flow.runs.len();
    flow.boxes.push(BlockBox {
        x: parent.x + margin_left,
        y: static_top,
        width: box_width,
        height: 0.0,
        background: background(style),
        border_width,
        border_color,
        border_style: border_kind(style),
        border_radius: 0.0,
        gradient: None,
        shadow: shadow::box_shadow(style),
        outline: shadow::outline(style),
    });

    let inside = Containing {
        x: parent.x + margin_left + border_width,
        y: static_top + border_width,
        width: content_width + padding_left + padding_right,
        height: None,
    };
    let content = ContentRect {
        x: inside.x + padding_left,
        y: inside.y + padding_top,
        width: content_width,
        height: declared_height,
    };
    let children_height = layout_children(document, node, styles, content, false, inside, flow);
    let text_height = text::layout_inline(
        document,
        styles,
        node,
        content.x,
        content.y + children_height,
        content.width,
        flow.runs,
    );
    let height = match declared_height {
        Some(value) => value,
        None => match (offsets.top, offsets.bottom, containing.height) {
            (Some(top), Some(bottom), Some(base)) => {
                (base - top - bottom - edges_y - margin_top - margin_bottom).max(0.0)
            }
            _ => children_height + text_height + edges_y,
        },
    };

    let x = match (offsets.left, offsets.right) {
        (Some(left), _) => containing.x + left + margin_left,
        (None, Some(right)) => containing.x + containing.width - right - margin_right - box_width,
        (None, None) => parent.x + margin_left,
    };
    let y = match (offsets.top, offsets.bottom) {
        (Some(top), _) => containing.y + top + margin_top,
        (None, Some(bottom)) => match containing.height {
            Some(base) => containing.y + base - bottom - margin_bottom - height,
            None => static_top,
        },
        (None, None) => static_top,
    };

    let provisional = flow
        .boxes
        .get(index)
        .map_or((x, y), |block| (block.x, block.y));
    if let Some(block) = flow.boxes.get_mut(index) {
        block.x = x;
        block.y = y;
        block.width = box_width;
        block.height = height;
        block.gradient = gradient(style, box_width, height);
        block.border_radius = radius(style, box_width, height);
    }
    shift(
        &mut flow.boxes[index + 1..],
        x - provisional.0,
        y - provisional.1,
    );
    shift_runs(
        &mut flow.runs[run_start..],
        x - provisional.0,
        y - provisional.1,
    );
}

/// Reads the offsets of a box against a containing block of the given size.
///
/// A percentage of a vertical offset needs a definite height and counts as
/// `auto` without one, as CSS does.
fn offsets(style: Option<&ComputedStyle<'_>>, width: f32, height: Option<f32>) -> Offsets {
    let vertical = |property: PropertyId| match height {
        Some(base) => offset_px(style, property, base),
        None => match length(style, property) {
            Some(Length::Px(value)) => value.is_finite().then_some(value),
            _ => None,
        },
    };
    Offsets {
        left: offset_px(style, PropertyId::Left, width),
        right: offset_px(style, PropertyId::Right, width),
        top: vertical(PropertyId::Top),
        bottom: vertical(PropertyId::Bottom),
    }
}

/// Returns one declared offset in CSS pixels; `None` means `auto`.
fn offset_px(style: Option<&ComputedStyle<'_>>, property: PropertyId, base: f32) -> Option<f32> {
    match length(style, property)? {
        Length::Auto => None,
        declared => declared.resolve(base),
    }
}

/// Returns one margin of an absolutely positioned box in CSS pixels, where
/// `auto` counts as zero.
fn margin_px(style: Option<&ComputedStyle<'_>>, property: PropertyId, base: f32) -> f32 {
    match length(style, property) {
        Some(Length::Auto) | None => 0.0,
        Some(declared) => declared.resolve(base).map_or(0.0, |value| value.max(0.0)),
    }
}

/// The shift of a `position: relative` box.
///
/// `top` wins over `bottom`, and `left` over `right`, as CSS resolves the pair.
/// A negative offset is a shift to the other side.
fn relative_delta(offsets: &Offsets) -> (f32, f32) {
    let x = match (offsets.left, offsets.right) {
        (Some(left), _) => left,
        (None, Some(right)) => -right,
        (None, None) => 0.0,
    };
    let y = match (offsets.top, offsets.bottom) {
        (Some(top), _) => top,
        (None, Some(bottom)) => -bottom,
        (None, None) => 0.0,
    };
    (x, y)
}

/// Moves a run of boxes by the same shift.
fn shift(boxes: &mut [BlockBox], dx: f32, dy: f32) {
    if dx == 0.0 && dy == 0.0 {
        return;
    }
    for block in boxes {
        block.x += dx;
        block.y += dy;
    }
}

/// Moves a run of text runs by the same shift, so text follows its box.
fn shift_runs(runs: &mut [TextRun], dx: f32, dy: f32) {
    if dx == 0.0 && dy == 0.0 {
        return;
    }
    for run in runs {
        run.x += dx;
        run.y += dy;
    }
}

/// Returns the top margin of a node, collapsed with the margins of its first
/// block descendants when nothing separates them.
///
/// `base` is the width of the node's containing block, which a percentage
/// margin and the top padding resolve against.
fn outer_top_margin(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    base: f32,
) -> f32 {
    let style = styles.get(node);
    let margin = vertical_margin(style, PropertyId::MarginTop, base);
    collapsed_top_margin(document, node, styles, margin, base, 0.0)
}

/// Returns the top margin of the body, from its user agent default and the
/// margins of its first block descendants.
fn body_outer_top_margin(
    document: &Document,
    body: NodeId,
    styles: &ComputedStyles<'_>,
    base: f32,
) -> f32 {
    let style = styles.get(body);
    let margin = margin(style, PropertyId::MarginTop, base, BODY_MARGIN).unwrap_or(0.0);
    collapsed_top_margin(document, body, styles, margin, base, BODY_MARGIN)
}

/// Collapses a margin with the top margin of the first block child, when no
/// border and no padding separate them.
///
/// `base` is the width of the containing block of `node`, and `default_margin`
/// its user agent margin. The first child resolves against the content width of
/// `node`, which the horizontal metrics give.
fn collapsed_top_margin(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    margin: f32,
    base: f32,
    default_margin: f32,
) -> f32 {
    let metrics = horizontal(styles.get(node), base, default_margin);
    if metrics.border_width > 0.0 || metrics.padding_top > 0.0 {
        return margin;
    }
    let Some(first) = first_block_child(document, node, styles) else {
        return margin;
    };
    margin.max(outer_top_margin(
        document,
        first,
        styles,
        metrics.content_width,
    ))
}

/// The content rectangle of one parent box, in viewport coordinates.
#[derive(Clone, Copy, Debug)]
struct ContentRect {
    x: f32,
    y: f32,
    width: f32,
    /// Height of the content box, when the parent declares one. A percentage
    /// height of a child needs it, and `None` makes that child `auto`.
    height: Option<f32>,
}

/// Returns the first block child of a node, in tree order.
fn first_block_child(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
) -> Option<NodeId> {
    document
        .node(node)?
        .children()
        .iter()
        .copied()
        .find(|child| {
            is_block_child(document, *child, styles)
                && scheme(styles.get(*child)) != Scheme::Absolute
        })
}

/// Reports whether a node of a parent content box is a block child, in this
/// slice.
///
/// `zip-style` has no user agent stylesheet, so `display` starts at `inline`.
/// A `div` counts as a block box, because the user agent makes it one; any
/// other element needs a declared `display: block`.
pub(crate) fn is_block_child(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
) -> bool {
    let Some(element) = document
        .node(node)
        .and_then(|node| node.data().as_element())
    else {
        return false;
    };
    let display = styles
        .get(node)
        .map_or("inline", |style| style.get(PropertyId::Display));
    display.eq_ignore_ascii_case("block")
        || (display.eq_ignore_ascii_case("inline")
            && element.qualified_name().eq_ignore_ascii_case("div"))
}

/// Reads the border of a box: a uniform width in CSS pixels and its color.
///
/// The border exists only when `border-style` is neither `none` nor `hidden` and
/// the width is positive. The four sides are not separate in this slice: when
/// they differ, the top side wins. A `currentcolor` border takes the computed
/// `color` of the element.
fn border(style: Option<&ComputedStyle<'_>>) -> (f32, Option<[u8; 4]>) {
    let Some(style) = style else {
        return (0.0, None);
    };
    let border_style = style.get(PropertyId::BorderStyle);
    if border_style.eq_ignore_ascii_case("none") || border_style.eq_ignore_ascii_case("hidden") {
        return (0.0, None);
    }
    let width = border_width(style.get(PropertyId::BorderWidth));
    if width <= 0.0 {
        return (0.0, None);
    }
    let text = style.get(PropertyId::BorderColor);
    let color = if text.trim().eq_ignore_ascii_case("currentcolor") {
        color::parse(style.get(PropertyId::Color))
    } else {
        color::parse(text)
    };
    (width, color)
}

/// Reads the border style of a box, in the three forms the painter draws.
///
/// A style the painter does not draw yet, such as `double`, `groove` or
/// `inset`, keeps painting solid: the border box is right and the frame is an
/// approximation. `none` and `hidden` paint nothing, and `border` gives them a
/// zero width already.
fn border_kind(style: Option<&ComputedStyle<'_>>) -> BorderStyle {
    let Some(style) = style else {
        return BorderStyle::None;
    };
    let text = style.get(PropertyId::BorderStyle);
    if text.eq_ignore_ascii_case("none") || text.eq_ignore_ascii_case("hidden") {
        return BorderStyle::None;
    }
    if text.eq_ignore_ascii_case("dashed") {
        return BorderStyle::Dashed;
    }
    if text.eq_ignore_ascii_case("dotted") {
        return BorderStyle::Dotted;
    }
    BorderStyle::Solid
}

/// Reads the corner radius of a box of `width` by `height` CSS pixels.
///
/// One uniform radius serves all four corners, as `BlockBox` says, and it is
/// clamped to half of the smaller side, which is the limit of a uniform radius
/// in CSS. A percentage radius needs a plot per corner and stays square for
/// now; so does a form the reader does not know.
fn radius(style: Option<&ComputedStyle<'_>>, width: f32, height: f32) -> f32 {
    let Some(style) = style else {
        return 0.0;
    };
    let value = style.get(PropertyId::BorderRadius);
    let first = value.split_whitespace().next().unwrap_or("0px");
    let Some(pixels) = pixel(first) else {
        return 0.0;
    };
    let limit = width.max(0.0).min(height.max(0.0)) / 2.0;
    pixels.max(0.0).min(limit)
}

/// Reads a border width: a pixel length, or one of the three keywords.
fn border_width(value: &str) -> f32 {
    let value = value.trim();
    if value.eq_ignore_ascii_case("thin") {
        return 1.0;
    }
    if value.eq_ignore_ascii_case("medium") {
        return 3.0;
    }
    if value.eq_ignore_ascii_case("thick") {
        return 5.0;
    }
    pixel(value).unwrap_or(0.0)
}

/// Reads the declared background color of a box.
fn background(style: Option<&ComputedStyle<'_>>) -> Option<[u8; 4]> {
    style.and_then(|style| color::parse(style.get(PropertyId::BackgroundColor)))
}

/// Reads the background gradient of a box that is `width` by `height` CSS
/// pixels.
fn gradient(style: Option<&ComputedStyle<'_>>, width: f32, height: f32) -> Option<Gradient> {
    color::parse_gradient(style?.get(PropertyId::BackgroundImage), width, height)
}

/// The horizontal metrics of one block inside a containing block.
#[derive(Clone, Copy, Debug)]
struct Horizontal {
    /// Used left margin, in CSS pixels.
    margin_left: f32,
    /// Left padding, in CSS pixels.
    padding_left: f32,
    /// Right padding, in CSS pixels.
    padding_right: f32,
    /// Top padding, in CSS pixels.
    padding_top: f32,
    /// Bottom padding, in CSS pixels.
    padding_bottom: f32,
    /// Border width on each side, in CSS pixels.
    border_width: f32,
    /// Border color, when the box paints a border.
    border_color: Option<[u8; 4]>,
    /// Used content width, in CSS pixels.
    content_width: f32,
}

/// Resolves the horizontal metrics of one block.
///
/// `base` is the width of the containing block content box: a percentage and
/// the free space of an `auto` margin resolve against it. `default_margin` is
/// the user agent margin of the element, [`BODY_MARGIN`] for the body and zero
/// for a descendant.
fn horizontal(style: Option<&ComputedStyle<'_>>, base: f32, default_margin: f32) -> Horizontal {
    let (border_width, border_color) = border(style);
    let padding_left = length_px(style, PropertyId::PaddingLeft, base).unwrap_or(0.0);
    let padding_right = length_px(style, PropertyId::PaddingRight, base).unwrap_or(0.0);
    let padding_top = length_px(style, PropertyId::PaddingTop, base).unwrap_or(0.0);
    let padding_bottom = length_px(style, PropertyId::PaddingBottom, base).unwrap_or(0.0);

    let left = margin(style, PropertyId::MarginLeft, base, default_margin);
    let right = margin(style, PropertyId::MarginRight, base, default_margin);
    let edges = padding_left + padding_right + 2.0 * border_width;
    let fill = |left: f32, right: f32| (base - left - right - edges).max(0.0);
    let content_width = match length(style, PropertyId::Width) {
        Some(declared) => declared.resolve(base).map_or_else(
            || fill(left.unwrap_or(0.0), right.unwrap_or(0.0)),
            |value| value.max(0.0),
        ),
        None => fill(left.unwrap_or(0.0), right.unwrap_or(0.0)),
    };

    // A box whose width is `auto` fills the containing block, so no free space
    // is left and its `auto` margins end up at zero. A box of declared width
    // gives its free space to the `auto` sides, half each when both are `auto`.
    let free = (base - content_width - edges - left.unwrap_or(0.0) - right.unwrap_or(0.0)).max(0.0);
    let margin_left = match (left, right) {
        (Some(left), _) => left,
        (None, Some(_)) => free,
        (None, None) => free / 2.0,
    };
    Horizontal {
        margin_left,
        padding_left,
        padding_right,
        padding_top,
        padding_bottom,
        border_width,
        border_color,
        content_width,
    }
}

/// Returns the declared length of a property, when the cascade sets one.
fn length(style: Option<&ComputedStyle<'_>>, property: PropertyId) -> Option<Length> {
    Length::read(style?.get(property))
}

/// Returns a declared length in CSS pixels, never below zero.
fn length_px(style: Option<&ComputedStyle<'_>>, property: PropertyId, base: f32) -> Option<f32> {
    length(style, property)?
        .resolve(base)
        .map(|value| value.max(0.0))
}

/// Returns one horizontal margin in CSS pixels; `None` means `auto`.
///
/// A declared zero counts as undeclared, because `zip-style` cannot tell it
/// from the initial value, so the user agent default applies instead.
fn margin(
    style: Option<&ComputedStyle<'_>>,
    property: PropertyId,
    base: f32,
    default: f32,
) -> Option<f32> {
    match length(style, property) {
        Some(Length::Auto) => None,
        Some(declared) => match declared.resolve(base) {
            Some(value) if value > 0.0 => Some(value),
            _ => Some(default),
        },
        None => Some(default),
    }
}

/// Returns one vertical margin in CSS pixels. `auto` counts as zero.
fn vertical_margin(style: Option<&ComputedStyle<'_>>, property: PropertyId, base: f32) -> f32 {
    match length(style, property) {
        Some(Length::Auto) | None => 0.0,
        Some(declared) => declared.resolve(base).map_or(0.0, |value| value.max(0.0)),
    }
}

/// Returns a declared height in CSS pixels, when the containing block has a
/// definite height.
///
/// A percentage height of an indefinite containing block is `auto`, which is
/// what CSS does with it.
fn used_height(style: Option<&ComputedStyle<'_>>, base: Option<f32>) -> Option<f32> {
    match length(style, PropertyId::Height)? {
        Length::Auto => None,
        Length::Px(value) => value.is_finite().then_some(value.max(0.0)),
        Length::Percent(fraction) => base.map(|base| (base * fraction).max(0.0)),
    }
}

/// Reads a CSS pixel length: a number with `px`, or a bare zero.
pub(crate) fn pixel(value: &str) -> Option<f32> {
    let value = value.trim();
    if value == "0" {
        return Some(0.0);
    }
    let number = value
        .strip_suffix("px")
        .or_else(|| value.strip_suffix("PX"))?;
    number.trim().parse::<f32>().ok()
}

/// Returns the text of every `<style>` element, in document order.
fn style_texts(document: &Document) -> Vec<String> {
    let mut texts = Vec::new();
    let mut pending = vec![document.root()];
    while let Some(node) = pending.pop() {
        let Some(current) = document.node(node) else {
            continue;
        };
        if current
            .as_element()
            .is_some_and(|element| element.qualified_name().eq_ignore_ascii_case("style"))
        {
            let mut text = String::new();
            for child in current.children() {
                if let Some(data) = document.node(*child).and_then(|node| node.data().as_text()) {
                    text.push_str(data);
                }
            }
            texts.push(text);
        }
        for child in current.children().iter().rev() {
            pending.push(*child);
        }
    }
    texts
}

/// Returns the first `body` element of a document, in tree order.
fn find_body(document: &Document) -> Option<NodeId> {
    find_element(document, "body")
}

/// Returns the first element of a document with one qualified name, in tree
/// order.
fn find_element(document: &Document, name: &str) -> Option<NodeId> {
    let mut pending = vec![document.root()];
    while let Some(node) = pending.pop() {
        let Some(current) = document.node(node) else {
            continue;
        };
        if current
            .as_element()
            .is_some_and(|element| element.qualified_name().eq_ignore_ascii_case(name))
        {
            return Some(node);
        }
        for child in current.children().iter().rev() {
            pending.push(*child);
        }
    }
    None
}
