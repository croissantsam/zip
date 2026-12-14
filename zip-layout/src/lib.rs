//! Block layout of the Zip web engine, first slice.
//!
//! Two kinds of box exist: the `body` element and every block descendant below
//! it. Width, height, margins and padding come from the `<style>` sheets of the
//! document when they declare a pixel length, and from the user agent rules
//! otherwise: an 8 pixel margin on each side of the body, a size that the
//! viewport leaves, and no margin on a descendant. A `div` is a block box; any
//! other element takes the initial `display: inline` and gets no box yet.
//!
//! A block with `height: auto` takes its content height: the sum of its block
//! children, each with its top and bottom margin, plus its vertical padding.
//! Margins do not collapse yet, so a parent keeps the bottom margin of its last
//! child, which CSS would merge with the parent margin. Inline content is not
//! laid out, so a block that holds only inline children still has a content
//! height of zero.
//!
//! `zip-style` has no user agent origin, so the initial `0px` of a margin
//! cannot be told apart from a declared zero. A zero margin therefore counts as
//! undeclared and gets the 8 pixel default on the body. Shorthand properties
//! such as `margin` are not expanded yet, so only the longhand names reach a
//! box.
//!
//! This crate produces geometry only. Turning a box into pixels is the job of
//! the painter, which stays in `zip-engine`.

#![forbid(unsafe_code)]

mod color;

use zip_base::ViewportSize;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyle, ComputedStyles, PropertyId, StyleSheet};

/// The default margin of the `body` element, in CSS pixels.
pub const BODY_MARGIN: f32 = 8.0;

/// A block box in viewport coordinates, in CSS pixels.
///
/// The box is the border box: content plus padding. Borders do not exist in
/// this slice, so the border box and the padding box are the same rectangle.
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
}

/// The boxes of one page.
///
/// The boxes are painted in order: the body first, then its block descendants
/// in document order, each parent before its children. They may overlap, since
/// a child sits inside the box of its parent and paints over it.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Layout {
    body: Option<BlockBox>,
    children: Vec<BlockBox>,
}

impl Layout {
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
/// the content box of its parent.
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
    let margin_top = body_margin(body_style, PropertyId::MarginTop);
    let padding_left = padding(body_style, PropertyId::PaddingLeft);
    let padding_right = padding(body_style, PropertyId::PaddingRight);
    let padding_top = padding(body_style, PropertyId::PaddingTop);
    let padding_bottom = padding(body_style, PropertyId::PaddingBottom);
    let content_width = declared(body_style, PropertyId::Width).unwrap_or_else(|| {
        (viewport_width - margin_left - margin_right - padding_left - padding_right).max(0.0)
    });

    let mut children = Vec::new();
    let content_height = layout_children(
        document,
        body,
        &styles,
        margin_left + padding_left,
        margin_top + padding_top,
        content_width,
        &mut children,
    );
    let content_height = declared(body_style, PropertyId::Height).unwrap_or(content_height);

    let body_box = BlockBox {
        x: margin_left,
        y: margin_top,
        width: content_width + padding_left + padding_right,
        height: content_height + padding_top + padding_bottom,
        background: background(body_style),
    };

    Layout {
        body: Some(body_box),
        children,
    }
}

/// Lays out the block children of one node, one below the other.
///
/// Pushes each child box, then the boxes of its descendants, into `boxes`. The
/// boxes start at `content_x` and `content_y`, the top left corner of the
/// parent content box, and a child is at most `content_width` wide. Returns the
/// used content height, margins included.
fn layout_children(
    document: &Document,
    parent: NodeId,
    styles: &ComputedStyles<'_>,
    content_x: f32,
    content_y: f32,
    content_width: f32,
    boxes: &mut Vec<BlockBox>,
) -> f32 {
    let mut cursor = content_y;
    let Some(node) = document.node(parent) else {
        return 0.0;
    };
    for child in node.children() {
        if !is_block_child(document, *child, styles) {
            continue;
        }
        let style = styles.get(*child);
        let margin_top = margin_side(style, PropertyId::MarginTop);
        let height = layout_block(
            document,
            *child,
            styles,
            content_x,
            cursor + margin_top,
            content_width,
            boxes,
        );
        cursor += margin_top + height + margin_side(style, PropertyId::MarginBottom);
    }
    cursor - content_y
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
    let margin_left = margin_side(style, PropertyId::MarginLeft);
    let margin_right = margin_side(style, PropertyId::MarginRight);
    let padding_left = padding(style, PropertyId::PaddingLeft);
    let padding_right = padding(style, PropertyId::PaddingRight);
    let padding_top = padding(style, PropertyId::PaddingTop);
    let padding_bottom = padding(style, PropertyId::PaddingBottom);

    let content_width = declared(style, PropertyId::Width).unwrap_or_else(|| {
        (parent_width - margin_left - margin_right - padding_left - padding_right).max(0.0)
    });
    let x = parent_x + margin_left;
    let index = boxes.len();
    boxes.push(BlockBox {
        x,
        y: border_top,
        width: content_width + padding_left + padding_right,
        height: 0.0,
        background: background(style),
    });

    let content_height = layout_children(
        document,
        node,
        styles,
        x + padding_left,
        border_top + padding_top,
        content_width,
        boxes,
    );
    let content_height = declared(style, PropertyId::Height).unwrap_or(content_height);
    let height = content_height + padding_top + padding_bottom;
    if let Some(block) = boxes.get_mut(index) {
        block.height = height;
    }
    height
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

/// Reads the declared background color of a box.
fn background(style: Option<&ComputedStyle<'_>>) -> Option<[u8; 4]> {
    style.and_then(|style| color::parse(style.get(PropertyId::BackgroundColor)))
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
    let mut pending = vec![document.root()];
    while let Some(node) = pending.pop() {
        let Some(current) = document.node(node) else {
            continue;
        };
        if current
            .as_element()
            .is_some_and(|element| element.qualified_name().eq_ignore_ascii_case("body"))
        {
            return Some(node);
        }
        for child in current.children().iter().rev() {
            pending.push(*child);
        }
    }
    None
}
