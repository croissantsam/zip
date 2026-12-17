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
    /// The factor `flex-shrink` uses to take space back.
    pub(super) shrink: f32,
    /// The automatic minimum size of the item on the main axis.
    pub(super) minimum: f32,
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
    /// Main size imposed on the item on the vertical axis of a column.
    pub(super) main_height: Option<f32>,
}

/// Collects the items of the container, in the order they are laid out.
pub(super) fn collect(
    document: &Document,
    node: &zip_dom::Node,
    styles: &ComputedStyles<'_>,
    content: &ContentRect,
    fonts: &FontSet,
    axis: Axis,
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
        let basis = length(style, PropertyId::FlexBasis).and_then(|declared| match declared {
            Length::Auto => None,
            Length::Px(value) => value.is_finite().then_some(value.max(0.0)),
            Length::Percent(fraction) if axis.is_row() => Some(content.width * fraction),
            Length::Percent(fraction) => content.height.map(|height| height * fraction),
            declared if axis.is_row() => declared.resolve(content.width),
            declared => content.height.and_then(|height| declared.resolve(height)),
        });
        // A declared width wins over `flex-basis` here, because the block pass
        // reads `width`; an item with a flex basis keeps that size, and an item
        // with neither fills the share it is given.
        let mut main = match (declared_width, basis) {
            (Some(Length::Auto) | None, Some(basis)) => basis,
            (Some(_), _) => metrics.content_width,
            (None, None) => 0.0,
        };
        let content_basis = style.is_some_and(|style| {
            style
                .get(PropertyId::FlexBasis)
                .trim()
                .eq_ignore_ascii_case("content")
        });
        let mut automatic = matches!(declared_width, Some(Length::Auto) | None) && basis.is_none();
        if !axis.is_row() && content_basis {
            automatic = false;
        }
        // Size containment gives an `auto`-width row item an intrinsic width,
        // which is its flex base size as well as its minimum size.
        if axis.is_row() && automatic {
            let intrinsic = crate::contain_intrinsic_size(style)
                .map(|(width, _)| width)
                .or_else(|| crate::contain_inline_width(style));
            if let Some(width) = intrinsic {
                main = width;
                automatic = false;
            }
        }
        if axis.is_row()
            && (automatic || content_basis)
            && let Some(aspect) = crate::aspect::read(style)
        {
            let stretched = content.height.filter(|_| {
                !is_auto(style, PropertyId::MarginTop) && !is_auto(style, PropertyId::MarginBottom)
            });
            let base_height = used_height_in(style, content.height, None).or(stretched);
            let raw = base_height.unwrap_or(0.0);
            let clamped = clamp_height(style, content.height, content.width, raw);
            let height = (base_height.is_some() || clamped > 0.0).then_some(clamped);
            if let Some(height) = height {
                let edges_x =
                    metrics.padding_left + metrics.padding_right + 2.0 * metrics.border_width;
                let edges_y =
                    metrics.padding_top + metrics.padding_bottom + 2.0 * metrics.border_width;
                main = aspect.width_for_height(height, edges_x, edges_y, border_box(style));
                automatic = false;
            } else if content.height.is_some()
                && (is_auto(style, PropertyId::MarginTop)
                    || is_auto(style, PropertyId::MarginBottom))
            {
                automatic = false;
            }
        }
        let mut main_height = if !axis.is_row() {
            basis.filter(|basis| *basis > 0.0)
        } else {
            None
        };
        if !axis.is_row()
            && content_basis
            && let Some(aspect) = crate::aspect::read(style)
            && matches!(declared_width, Some(length) if !matches!(length, Length::Auto))
        {
            let edges_x = metrics.padding_left + metrics.padding_right + 2.0 * metrics.border_width;
            let edges_y = metrics.padding_top + metrics.padding_bottom + 2.0 * metrics.border_width;
            main =
                aspect.height_for_width(metrics.content_width, edges_x, edges_y, border_box(style));
            main_height = Some(main);
        }
        let minimum = if min_width_auto(style) && automatic_minimum(style) {
            text::min_content_width(document, styles, *child, content.width, fonts)
        } else {
            0.0
        };
        items.push(Item {
            node: *child,
            metrics,
            main: if automatic { 0.0 } else { main },
            declared_height: length(style, PropertyId::Height),
            grow: number(style, PropertyId::FlexGrow),
            shrink: number(style, PropertyId::FlexShrink),
            minimum,
            collapsed: collapsed(style),
            automatic,
            auto_left: is_auto(style, PropertyId::MarginLeft),
            auto_right: is_auto(style, PropertyId::MarginRight),
            auto_top: is_auto(style, PropertyId::MarginTop),
            auto_bottom: is_auto(style, PropertyId::MarginBottom),
            start: 0,
            run: 0,
            height: 0.0,
            main_height,
        });
    }
    items.sort_by_key(|item| order(styles.get(item.node)));
    items
}

/// Reports whether the minimum size of an item is the automatic one.
fn min_width_auto(style: Option<&ComputedStyle<'_>>) -> bool {
    style.is_none_or(|style| {
        let text = style.get(PropertyId::MinWidth).trim();
        text.is_empty() || text.eq_ignore_ascii_case("auto")
    })
}

/// Reports whether an item uses its content-based automatic minimum size.
///
/// The minimum applies when both overflow axes are `visible` or `clip`; any
/// other value makes the automatic minimum size zero.
fn automatic_minimum(style: Option<&ComputedStyle<'_>>) -> bool {
    let Some(style) = style else {
        return true;
    };
    let free = |text: &str| {
        let text = text.trim();
        text.is_empty() || text.eq_ignore_ascii_case("visible") || text.eq_ignore_ascii_case("clip")
    };
    free(style.get(PropertyId::Overflow)) && free(style.get(PropertyId::OverflowY))
}

/// Reads `order` of one flex item; a value the reader does not know is zero.
fn order(style: Option<&ComputedStyle<'_>>) -> i32 {
    style
        .and_then(|style| style.get(PropertyId::Order).trim().parse::<i32>().ok())
        .unwrap_or(0)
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
        item.metrics.padding_left + item.metrics.padding_right + 2.0 * item.metrics.border_width;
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
        + 2.0 * item.metrics.border_width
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
