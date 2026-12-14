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
//! A block with `height: auto` takes its content height: the sum of its block
//! children, each with its top and bottom margin, plus its vertical padding and
//! borders. Margins collapse between adjacent siblings, where the larger of the
//! bottom and the top margin wins, and between a parent and its first child,
//! when the parent has no border and no padding on that side. The bottom margin
//! of a last child does not collapse with the parent bottom margin yet. Inline
//! content is not laid out, so a block that holds only inline children still
//! has a content height of zero.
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

pub use color::Gradient;

use zip_base::ViewportSize;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyle, ComputedStyles, PropertyId, StyleSheet};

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
    let margin_left = body_margin(body_style, PropertyId::MarginLeft);
    let margin_right = body_margin(body_style, PropertyId::MarginRight);
    let margin_top = body_outer_top_margin(document, body, &styles);
    let (border_width, border_color) = border(body_style);
    let padding_left = padding(body_style, PropertyId::PaddingLeft);
    let padding_right = padding(body_style, PropertyId::PaddingRight);
    let padding_top = padding(body_style, PropertyId::PaddingTop);
    let padding_bottom = padding(body_style, PropertyId::PaddingBottom);
    let content_width = declared(body_style, PropertyId::Width).unwrap_or_else(|| {
        (viewport_width
            - margin_left
            - margin_right
            - padding_left
            - padding_right
            - 2.0 * border_width)
            .max(0.0)
    });

    let collapse_first = border_width == 0.0 && padding_top == 0.0;
    let mut children = Vec::new();
    let content = ContentRect {
        x: margin_left + border_width + padding_left,
        y: margin_top + border_width + padding_top,
        width: content_width,
    };
    let content_height = layout_children(
        document,
        body,
        &styles,
        content,
        collapse_first,
        &mut children,
    );
    let content_height = declared(body_style, PropertyId::Height).unwrap_or(content_height);

    let body_box = BlockBox {
        x: margin_left,
        y: margin_top,
        width: content_width + padding_left + padding_right + 2.0 * border_width,
        height: content_height + padding_top + padding_bottom + 2.0 * border_width,
        background: background(body_style),
        border_width,
        border_color,
        border_style: BorderStyle::Solid,
        border_radius: 0.0,
        gradient: gradient(
            body_style,
            content_width + padding_left + padding_right + 2.0 * border_width,
            content_height + padding_top + padding_bottom + 2.0 * border_width,
        ),
    };

    let root =
        find_element(document, "html").map(|root| html_box(styles.get(root), viewport, body_box));

    Layout {
        root,
        body: Some(body_box),
        children,
    }
}

/// Builds the box of the root `html` element.
///
/// The user agent gives the root no margin, so it starts at the viewport
/// origin. Its `height: auto` covers the body box, and its `width: auto` the
/// viewport.
fn html_box(style: Option<&ComputedStyle<'_>>, viewport: ViewportSize, body: BlockBox) -> BlockBox {
    let width = declared(style, PropertyId::Width).unwrap_or(viewport.width() as f32);
    let height = declared(style, PropertyId::Height).unwrap_or((body.y + body.height).max(0.0));
    let (border_width, border_color) = border(style);
    BlockBox {
        x: 0.0,
        y: 0.0,
        width,
        height,
        background: background(style),
        border_width,
        border_color,
        border_style: BorderStyle::Solid,
        border_radius: 0.0,
        gradient: gradient(style, width, height),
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
    boxes: &mut Vec<BlockBox>,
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
            outer_top_margin(document, *child, styles)
        };
        let child_top = if first {
            top + margin_top
        } else {
            top + pending_bottom.max(margin_top)
        };
        let height = layout_block(
            document,
            *child,
            styles,
            content.x,
            child_top,
            content.width,
            boxes,
        );
        top = child_top + height;
        pending_bottom = margin_side(style, PropertyId::MarginBottom);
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
    parent_x: f32,
    border_top: f32,
    parent_width: f32,
    boxes: &mut Vec<BlockBox>,
) -> f32 {
    let style = styles.get(node);
    let (border_width, border_color) = border(style);
    let margin_left = margin_side(style, PropertyId::MarginLeft);
    let margin_right = margin_side(style, PropertyId::MarginRight);
    let padding_left = padding(style, PropertyId::PaddingLeft);
    let padding_right = padding(style, PropertyId::PaddingRight);
    let padding_top = padding(style, PropertyId::PaddingTop);
    let padding_bottom = padding(style, PropertyId::PaddingBottom);

    let content_width = declared(style, PropertyId::Width).unwrap_or_else(|| {
        (parent_width
            - margin_left
            - margin_right
            - padding_left
            - padding_right
            - 2.0 * border_width)
            .max(0.0)
    });
    let x = parent_x + margin_left;
    let index = boxes.len();
    boxes.push(BlockBox {
        x,
        y: border_top,
        width: content_width + padding_left + padding_right + 2.0 * border_width,
        height: 0.0,
        background: background(style),
        border_width,
        border_color,
        border_style: BorderStyle::Solid,
        border_radius: 0.0,
        gradient: None,
    });

    let collapse_first = border_width == 0.0 && padding_top == 0.0;
    let content = ContentRect {
        x: x + border_width + padding_left,
        y: border_top + border_width + padding_top,
        width: content_width,
    };
    let content_height = layout_children(document, node, styles, content, collapse_first, boxes);
    let content_height = declared(style, PropertyId::Height).unwrap_or(content_height);
    let height = content_height + padding_top + padding_bottom + 2.0 * border_width;
    if let Some(block) = boxes.get_mut(index) {
        block.height = height;
    }
    height
}

/// Returns the top margin of a node, collapsed with the margins of its first
/// block descendants when nothing separates them.
fn outer_top_margin(document: &Document, node: NodeId, styles: &ComputedStyles<'_>) -> f32 {
    let style = styles.get(node);
    let margin = margin_side(style, PropertyId::MarginTop);
    collapsed_top_margin(document, node, styles, margin)
}

/// Returns the top margin of the body, from its user agent default and the
/// margins of its first block descendants.
fn body_outer_top_margin(document: &Document, body: NodeId, styles: &ComputedStyles<'_>) -> f32 {
    let style = styles.get(body);
    let margin = body_margin(style, PropertyId::MarginTop);
    collapsed_top_margin(document, body, styles, margin)
}

/// Collapses a margin with the top margin of the first block child, when no
/// border and no padding separate them.
fn collapsed_top_margin(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    margin: f32,
) -> f32 {
    let style = styles.get(node);
    let (border_width, _) = border(style);
    if border_width > 0.0 || padding(style, PropertyId::PaddingTop) > 0.0 {
        return margin;
    }
    let Some(first) = first_block_child(document, node, styles) else {
        return margin;
    };
    margin.max(outer_top_margin(document, first, styles))
}

/// The content rectangle of one parent box, in viewport coordinates.
#[derive(Clone, Copy, Debug)]
struct ContentRect {
    x: f32,
    y: f32,
    width: f32,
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
        .find(|child| is_block_child(document, *child, styles))
}

/// Reports whether a node of a parent content box is a block child, in this
/// slice.
///
/// `zip-style` has no user agent stylesheet, so `display` starts at `inline`.
/// A `div` counts as a block box, because the user agent makes it one; any
/// other element needs a declared `display: block`.
fn is_block_child(document: &Document, node: NodeId, styles: &ComputedStyles<'_>) -> bool {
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

/// Returns a declared pixel length of a property.
fn declared(style: Option<&ComputedStyle<'_>>, property: PropertyId) -> Option<f32> {
    let value = style?.get(property);
    let value = pixel(value)?;
    value.is_finite().then_some(value.max(0.0))
}

/// Returns the margin of one side of the body, with its user agent default.
fn body_margin(style: Option<&ComputedStyle<'_>>, property: PropertyId) -> f32 {
    match declared(style, property) {
        Some(value) if value > 0.0 => value,
        _ => BODY_MARGIN,
    }
}

/// Returns the margin of one side of a block descendant; it is zero by default.
fn margin_side(style: Option<&ComputedStyle<'_>>, property: PropertyId) -> f32 {
    declared(style, property).unwrap_or(0.0)
}

/// Returns the padding of one side.
fn padding(style: Option<&ComputedStyle<'_>>, property: PropertyId) -> f32 {
    declared(style, property).unwrap_or(0.0)
}

/// Reads a CSS pixel length: a number with `px`, or a bare zero.
fn pixel(value: &str) -> Option<f32> {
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
