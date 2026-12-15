//! The items of a flex container: their collection and their outer sizes.

use crate::flex_style::{Axis, collapsed, number, right_margin};
use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyle, ComputedStyles, PropertyId};

/// One item of the container, with what the placement needs.
#[derive(Clone, Copy, Debug)]
pub(super) struct Item {
    /// The element.
    pub(super) node: NodeId,
    /// Its horizontal metrics against the container content width.
    pub(super) metrics: Horizontal,
    /// Content width the item takes on the main axis.
    pub(super) main: f32,
    /// Content height the item declares, when it declares one.
    pub(super) declared_height: Option<Length>,
    /// The extra content width that `flex-grow` shares.
    pub(super) grow: f32,
    /// True when `visibility: collapse` removes the item from the main axis.
    pub(super) collapsed: bool,
    /// True when the item declares no width, so it takes a share of the space.
    pub(super) automatic: bool,
    /// True when the item has an `auto` margin on the main axis of a row.
    pub(super) auto_left: bool,
    /// True when the item has an `auto` margin on the far side of a row.
    pub(super) auto_right: bool,
    /// True when the item has an `auto` margin above it.
    pub(super) auto_top: bool,
    /// True when the item has an `auto` margin below it.
    pub(super) auto_bottom: bool,
    /// Box numbers this item owns, for a later shift.
    pub(super) start: usize,
    /// First run of this item, for a later shift.
    pub(super) run: usize,
    /// Height the item used.
    pub(super) height: f32,
}

/// Collects the items of the container, in the order they are laid out.
pub(super) fn collect(
    document: &Document,
    node: &zip_dom::Node,
    styles: &ComputedStyles<'_>,
    content: &ContentRect,
) -> Vec<Item> {
    let mut items = Vec::new();
    for child in node.children() {
        if !is_item(document, *child) {
            continue;
        }
        let style = styles.get(*child);
        if scheme(style) == Scheme::Absolute {
            continue;
        }
        let metrics = horizontal(style, content.width, 0.0);
        let declared_width = length(style, PropertyId::Width);
        let basis = length(style, PropertyId::FlexBasis).and_then(|length| match length {
            Length::Auto => None,
            declared => declared.resolve(content.width),
        });
        // A declared width wins over `flex-basis` here, because the block pass
        // reads `width`; an item without one fills the share it is given.
        let main = match (declared_width, basis) {
            (Some(Length::Auto) | None, Some(basis)) => basis,
            (Some(_), _) => metrics.content_width,
            (None, None) => 0.0,
        };
        let automatic = matches!(declared_width, Some(Length::Auto) | None);
        items.push(Item {
            node: *child,
            metrics,
            main: if automatic { 0.0 } else { main },
            declared_height: length(style, PropertyId::Height),
            grow: number(style, PropertyId::FlexGrow),
            collapsed: collapsed(style),
            automatic,
            auto_left: is_auto(style, PropertyId::MarginLeft),
            auto_right: is_auto(style, PropertyId::MarginRight),
            auto_top: is_auto(style, PropertyId::MarginTop),
            auto_bottom: is_auto(style, PropertyId::MarginBottom),
            start: 0,
            run: 0,
            height: 0.0,
        });
    }
    items
}

/// Reports whether one margin is `auto`, which takes the free space.
pub(super) fn is_auto(style: Option<&ComputedStyle<'_>>, property: PropertyId) -> bool {
    matches!(length(style, property), Some(Length::Auto))
}

/// Reports whether a child of a flex container is an item.
///
/// CSS blockifies every child of a flex container, so an element needs no
/// `display: block` here, unlike a block child. Text is not an item: the text of
/// the container is laid out by its own pass, after the items.
fn is_item(document: &Document, node: NodeId) -> bool {
    const SILENT: [&str; 8] = [
        "script", "style", "template", "noscript", "title", "head", "link", "meta",
    ];
    let Some(element) = document
        .node(node)
        .and_then(|node| node.data().as_element())
    else {
        return false;
    };
    let name = element.qualified_name();
    !SILENT.iter().any(|tag| tag.eq_ignore_ascii_case(&name))
}

/// Returns the outer main size of one item.
pub(super) fn outer(item: &Item, axis: Axis) -> f32 {
    let margins = if axis.is_row() {
        item.metrics.margin_left
    } else {
        0.0
    };
    let edges =
        item.metrics.padding_left
            + item.metrics.padding_right
            + item.metrics.border_sides[3].width
            + item.metrics.border_sides[1].width;
    let content = if axis.is_row() {
        item.main
    } else {
        item.metrics.content_width.max(item.main)
    };
    margins + edges + content
}

/// Returns the outer main size of a row item, its right margin included.
pub(super) fn row_outer(item: &Item, style: Option<&ComputedStyle<'_>>, base: f32) -> f32 {
    outer(item, Axis::Row) + right_margin(style, base)
}

/// Returns the outer cross size of a row item: its height and its margins.
///
/// The height that layout returns already holds the padding and the borders of
/// the box, so only the margins are added here.
pub(super) fn outer_height(item: &Item, style: Option<&ComputedStyle<'_>>, base: f32) -> f32 {
    item.height
        + vertical_margin(style, PropertyId::MarginTop, base)
        + vertical_margin(style, PropertyId::MarginBottom, base)
}

/// Returns the outer cross size of a column item: its width and side margins.
pub(super) fn cross_outer(item: &Item, style: Option<&ComputedStyle<'_>>, base: f32) -> f32 {
    item.metrics.margin_left
        + right_margin(style, base)
        + item.metrics.padding_left
        + item.metrics.padding_right
        + item.metrics.border_sides[0].width
        + item.metrics.border_sides[2].width
        + item.metrics.content_width
}

/// Returns the outer main size of one item in a column container.
///
/// The main axis is vertical there, so the height of the item counts, not its
/// width. A column item has no measured height before it is laid out, which is
/// why a column shares no free space.
pub(super) fn vertical_outer(style: Option<&ComputedStyle<'_>>, item: &Item, base: f32) -> f32 {
    item.height
        + vertical_margin(style, PropertyId::MarginTop, base)
        + vertical_margin(style, PropertyId::MarginBottom, base)
}

/// Returns the content size of the container on the main axis.
///
/// A column container whose height is `auto` has no main size to share, so it
/// offers no free space: its items keep their own heights.
pub(super) fn main_size(content: ContentRect, axis: Axis) -> f32 {
    if axis.is_row() {
        content.width.max(0.0)
    } else {
        content.height.unwrap_or(0.0).max(0.0)
    }
}
