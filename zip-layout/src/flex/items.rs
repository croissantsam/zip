//! The items of a flex container: their collection and their outer sizes.

use crate::flex_style::{Align, Axis, align_self, collapsed, number, right_margin};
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
    /// True when the item is a replaced image or inline SVG.
    pub(super) replaced: bool,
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
    /// Upper limit of the main height, from `max-height: min-content`.
    pub(super) max_main: Option<f32>,
    /// Main-axis minimum from a keyword `min-width`, in content pixels.
    pub(super) keyword_min: Option<f32>,
    /// Main-axis maximum from a keyword `max-width`, in content pixels.
    pub(super) keyword_max: Option<f32>,
}

/// Collects the items of the container, in the order they are laid out.
#[allow(clippy::too_many_arguments)]
pub(super) fn collect(
    document: &Document,
    node: &zip_dom::Node,
    styles: &ComputedStyles<'_>,
    content: &ContentRect,
    fonts: &FontSet,
    axis: Axis,
    align: Align,
    viewport: ViewportSize,
    image_sizes: &std::collections::HashMap<String, crate::ImageSize>,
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
        let mut metrics = horizontal(style, content.width, 0.0);
        // An `auto` main margin absorbs free space in the line, not in the
        // block metrics, so it counts as zero here.
        if matches!(length(style, PropertyId::MarginLeft), Some(Length::Auto)) {
            metrics.margin_left = 0.0;
        }
        let declared_width = length(style, PropertyId::Width);
        let mut basis = length(style, PropertyId::FlexBasis).and_then(|declared| match declared {
            Length::Auto => None,
            Length::Px(value) => (value.is_finite() && value >= 0.0).then_some(value),
            Length::Percent(fraction) if axis.is_row() => Some(content.width * fraction),
            Length::Percent(fraction) => content.height.map(|height| height * fraction),
            declared if axis.is_row() => declared.resolve(content.width),
            declared => content.height.and_then(|height| declared.resolve(height)),
        });
        // A zero percentage `flex-basis` is zero against any main size, so it
        // also replaces the height of a column item whose container has no
        // definite height. A non-zero percentage there behaves as `auto`.
        let declared_basis = length(style, PropertyId::FlexBasis);
        if !axis.is_row() && content.height.is_none() {
            // A percentage or zero basis cannot resolve without a definite
            // height, so it behaves as `auto`; a positive length keeps its
            // definite main size. A zero basis with a definite height stays
            // zero, so percentage children of that item stay indefinite.
            let definite_height = matches!(
                length(style, PropertyId::Height),
                Some(height) if !matches!(height, Length::Auto)
            );
            let zero_declared = matches!(declared_basis, Some(Length::Percent(fraction)) if fraction == 0.0)
                || basis == Some(0.0);
            basis = if zero_declared {
                definite_height.then_some(0.0)
            } else {
                match basis {
                    Some(value) if value > 0.0 => {
                        (!matches!(declared_basis, Some(Length::Percent(_)))).then_some(value)
                    }
                    _ => None,
                }
            };
        }
        // `flex-basis` wins over `width` when it is not `auto`. The basis is
        // the content size of the item; a block size that the item is given
        // later replaces it after the free space is shared.
        let mut main = match (basis, declared_width) {
            (Some(basis), _) => basis,
            (None, Some(Length::Auto) | None) => 0.0,
            (None, Some(_)) => metrics.content_width,
        };
        let content_basis = style.is_some_and(|style| {
            style
                .get(PropertyId::FlexBasis)
                .trim()
                .eq_ignore_ascii_case("content")
        });
        let mut automatic = matches!(declared_width, Some(Length::Auto) | None) && basis.is_none();
        if axis.is_row() {
            let margins =
                metrics.margin_left + crate::flex_style::right_margin(style, content.width);
            let outer = margins + metrics.horizontal_edges();
            // `stretch()` and a fixed `fit-content()` argument size the
            // item's margin box, so its margins, padding and border come out
            // of the argument.
            if let Some(style) = style {
                let basis_text = style.get(PropertyId::FlexBasis);
                let basis_text = basis_text.trim();
                let lower = basis_text.to_ascii_lowercase();
                if basis.is_none() && lower.starts_with("stretch(") && basis_text.ends_with(')') {
                    let inside = &basis_text[8..basis_text.len() - 1];
                    let font_size =
                        length_px(Some(style), PropertyId::FontSize, content.width).unwrap_or(16.0);
                    if let Some(target) = Length::read(inside, font_size)
                        .and_then(|length| length.resolve(content.width))
                    {
                        let width = (target - outer).max(0.0);
                        basis = Some(width);
                        main = width;
                        automatic = false;
                    }
                }
            }
            if basis.is_none()
                && matches!(declared_width, Some(Length::Auto) | None)
                && let Some(width) = fit_content_size(
                    document,
                    styles,
                    *child,
                    style,
                    PropertyId::FlexBasis,
                    content.width,
                    fonts,
                    outer,
                )
            {
                basis = Some(width);
                main = width;
                automatic = false;
            }
            if let Some(width) = fit_content_size(
                document,
                styles,
                *child,
                style,
                PropertyId::Width,
                content.width,
                fonts,
                outer,
            ) {
                main = width;
                automatic = false;
                metrics.content_width = width;
            }
        }
        if !axis.is_row() && content_basis {
            automatic = false;
        }
        // A replaced item takes its own content size: the decoded image or the
        // SVG viewport, with the declared height transferred through the
        // intrinsic ratio. The text pass does not see replaced content.
        let replaced = crate::image::is_image_element(document, *child)
            || crate::image::is_svg_element(document, *child);
        let auto_replaced_width = || {
            if crate::image::is_svg_element(document, *child) {
                let has_size = document
                    .node(*child)
                    .and_then(|node| node.data().as_element())
                    .is_some_and(|element| {
                        element.attributes().iter().any(|attribute| {
                            attribute.name().eq_ignore_ascii_case("width")
                                || attribute.name().eq_ignore_ascii_case("height")
                        })
                    });
                let auto_height =
                    matches!(length(style, PropertyId::Height), Some(Length::Auto) | None);
                if !has_size && auto_height && matches!(declared_width, Some(Length::Auto) | None) {
                    let margins =
                        metrics.margin_left + crate::flex_style::right_margin(style, content.width);
                    return (content.width - margins).max(0.0);
                }
                return crate::svg::inline_svg_size(
                    document,
                    *child,
                    style,
                    content.width,
                    content.height,
                    viewport,
                    metrics.horizontal_edges(),
                )
                .0
                .max(0.0);
            }
            crate::image::replaced_size(
                document,
                *child,
                style,
                crate::image::ReplacedBox {
                    base_width: content.width,
                    base_height: content.height,
                    viewport,
                    edges: metrics.horizontal_edges(),
                },
                image_sizes,
            )
            .map(|(width, _)| width.max(0.0))
            .unwrap_or(0.0)
        };
        // The width that a row item's aspect ratio transfers from a definite
        // cross size: its height, or the stretched height of the line.
        let aspect_width = || -> Option<f32> {
            let aspect = crate::aspect::read(style)?;
            let stretched = content.height.filter(|_| {
                !is_auto(style, PropertyId::MarginTop) && !is_auto(style, PropertyId::MarginBottom)
            });
            let base_height = used_height_in(style, content.height, None).or(stretched);
            let raw = base_height.unwrap_or(0.0);
            let clamped = clamp_height(style, content.height, content.width, raw);
            (base_height.is_some() || clamped > 0.0).then(|| {
                aspect.width_for_height(
                    clamped,
                    metrics.horizontal_edges(),
                    metrics.vertical_edges(),
                    border_box(style),
                )
            })
        };
        if axis.is_row() && (automatic || content_basis) {
            if let Some(width) = aspect_width() {
                main = width;
                automatic = false;
            } else if content.height.is_some()
                && (is_auto(style, PropertyId::MarginTop)
                    || is_auto(style, PropertyId::MarginBottom))
            {
                automatic = false;
            }
        }
        // A row item with an automatic flex base size takes its max-content
        // width, not a share of the free space. Only `flex-grow` shares that
        // space later. A declared minimum width is not part of that base size;
        // it applies as a minimum when the main sizes are resolved.
        if axis.is_row() && automatic {
            if replaced {
                main = auto_replaced_width();
                automatic = false;
            } else {
                let auto_width = style;
                let raw =
                    if crate::grid::is_grid(auto_width) || crate::flex_style::is_flex(auto_width) {
                        super::intrinsic::intrinsic_width(
                            document,
                            styles,
                            *child,
                            content.width,
                            fonts,
                            true,
                        )
                    } else {
                        crate::text::max_content_width_raw(
                            document,
                            styles,
                            *child,
                            content.width,
                            fonts,
                        )
                    };
                main = raw.max(0.0);
                automatic = false;
            }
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
        // A definite `flex-basis` of a column item, even zero, is its main
        // size and replaces its height.
        let mut main_height = if !axis.is_row() { basis } else { None };
        if !axis.is_row()
            && content_basis
            && let Some(aspect) = crate::aspect::read(style)
            && matches!(declared_width, Some(length) if !matches!(length, Length::Auto))
        {
            let edges_x = metrics.horizontal_edges();
            let edges_y = metrics.vertical_edges();
            main =
                aspect.height_for_width(metrics.content_width, edges_x, edges_y, border_box(style));
            main_height = Some(main);
        }
        // The natural height of a replaced item, for its content-based minimum.
        let auto_replaced_height = || {
            if crate::image::is_svg_element(document, *child) {
                return crate::svg::inline_svg_size(
                    document,
                    *child,
                    style,
                    content.width,
                    content.height,
                    viewport,
                    metrics.horizontal_edges(),
                )
                .1
                .max(0.0);
            }
            crate::image::replaced_size(
                document,
                *child,
                style,
                crate::image::ReplacedBox {
                    base_width: content.width,
                    base_height: content.height,
                    viewport,
                    edges: metrics.horizontal_edges(),
                },
                image_sizes,
            )
            .map(|(_, height)| height.max(0.0))
            .unwrap_or(0.0)
        };
        // A column item's automatic minimum is its content height, capped by
        // its definite height: the item cannot shrink below its content
        // unless `min-height` is not `auto`.
        let column_minimum = if !axis.is_row()
            && min_height_auto(style)
            && automatic_minimum(style)
            && !crate::table::is_table(style)
        {
            let content_min = if replaced {
                let natural = crate::image::image_source(document, *child)
                    .and_then(|url| image_sizes.get(&url))
                    .map(|size| (size.width as f32, size.height as f32));
                let ratio = crate::aspect::read(style)
                    .map(|aspect| aspect.ratio)
                    .or_else(|| {
                        natural.and_then(|(width, height)| {
                            (width > 0.0 && height > 0.0).then_some(width / height)
                        })
                    });
                let edges_h = metrics.horizontal_edges();
                let left = metrics.margin_left;
                let right = right_margin(style, content.width);
                let natural_width = auto_replaced_width();
                let mut used_width = match declared_width {
                    Some(Length::Px(_)) | Some(Length::Percent(_)) => {
                        metrics.content_width.max(0.0)
                    }
                    _ => {
                        if align_self(style, align) == Align::Stretch
                            && !is_auto(style, PropertyId::MarginLeft)
                            && !is_auto(style, PropertyId::MarginRight)
                        {
                            (content.width - edges_h - left - right).max(0.0)
                        } else {
                            natural_width
                        }
                    }
                };
                let content_limit = |limit: f32| {
                    if border_box(style) {
                        (limit - edges_h).max(0.0)
                    } else {
                        limit.max(0.0)
                    }
                };
                if let Some(limit) = crate::length_px(style, PropertyId::MinWidth, content.width)
                    && limit.is_finite()
                {
                    used_width = used_width.max(content_limit(limit));
                }
                if let Some(limit) = crate::length_px(style, PropertyId::MaxWidth, content.width)
                    && limit.is_finite()
                {
                    used_width = used_width.min(content_limit(limit));
                }
                let transferred =
                    ratio.map_or(
                        0.0,
                        |ratio| {
                            if ratio > 0.0 { used_width / ratio } else { 0.0 }
                        },
                    );
                if transferred > 0.0 {
                    transferred
                } else {
                    auto_replaced_height()
                }
            } else {
                super::intrinsic::content_height(document, styles, *child, content.width)
            };
            let edges_y = metrics.vertical_edges();
            let specified = match length(style, PropertyId::Height) {
                Some(Length::Px(value)) if value.is_finite() => value.max(0.0),
                Some(Length::Percent(fraction)) => content
                    .height
                    .map_or(f32::INFINITY, |height| (height * fraction).max(0.0)),
                Some(Length::Calc { px, percent }) => match content.height {
                    Some(height) => (px + height * percent).max(0.0),
                    None if percent == 0.0 => px.max(0.0),
                    None => f32::INFINITY,
                },
                _ => f32::INFINITY,
            };
            let specified = if border_box(style) {
                (specified - edges_y).max(0.0)
            } else {
                specified
            };
            // `max-height` caps the automatic minimum size too.
            let maximum = length_px(style, PropertyId::MaxHeight, content.height.unwrap_or(0.0))
                .filter(|value| value.is_finite())
                .map_or(f32::INFINITY, |value| {
                    if border_box(style) {
                        (value - edges_y).max(0.0)
                    } else {
                        value.max(0.0)
                    }
                });
            // The main size used by the line is the border box, so the
            // borders and padding come on top of the content minimum.
            content_min.min(specified).min(maximum) + edges_y
        } else {
            0.0
        };
        // A column item with a keyword `max-height` caps its used height.
        let max_main = if !axis.is_row() {
            let text = style
                .map_or("", |style| style.get(PropertyId::MaxHeight))
                .trim();
            (text.eq_ignore_ascii_case("min-content") || text.eq_ignore_ascii_case("max-content"))
                .then(|| super::intrinsic::content_height(document, styles, *child, content.width))
        } else {
            None
        };
        // The automatic minimum size is the content-based minimum, capped by
        // a definite specified size: a `width: 75px` item does not grow to
        // fit wider content, its content overflows instead.
        let mut minimum = if axis.is_row() && min_width_auto(style) && automatic_minimum(style) {
            let specified = match declared_width {
                Some(Length::Auto) | None => f32::INFINITY,
                Some(_) => metrics.content_width.max(0.0),
            };
            if replaced {
                // A replaced element has no text content size suggestion; its
                // natural aspect ratio gives the content size. A declared
                // width gives the smaller specified size suggestion.
                let mut content_min = auto_replaced_width();
                // A definite cross-axis size, from `height`, `min-height`,
                // `max-height` or a stretched line, transfers through the
                // natural aspect ratio to a main-axis content size suggestion.
                let natural = crate::image::image_source(document, *child)
                    .and_then(|url| image_sizes.get(&url))
                    .map(|size| (size.width as f32, size.height as f32));
                let ratio = crate::aspect::read(style)
                    .map(|aspect| aspect.ratio)
                    .or_else(|| {
                        natural.and_then(|(width, height)| {
                            (width > 0.0 && height > 0.0).then_some(width / height)
                        })
                    });
                let mut transferred = 0.0f32;
                let base = content.height.unwrap_or(0.0);
                let declared_height = length(style, PropertyId::Height);
                let min_height = crate::length_px(style, PropertyId::MinHeight, base)
                    .filter(|value| value.is_finite());
                let stretched_height = content.height.filter(|_| {
                    !is_auto(style, PropertyId::MarginTop)
                        && !is_auto(style, PropertyId::MarginBottom)
                });
                if let Some(ratio) = ratio {
                    let mut height = match declared_height {
                        Some(Length::Px(value)) if value.is_finite() => value.max(0.0),
                        Some(Length::Percent(fraction)) => (base * fraction).max(0.0),
                        _ => {
                            if let Some(stretched) = stretched_height {
                                stretched
                            } else if let Some(minimum) = min_height {
                                // A definite `min-height` is the cross size that
                                // transfers to the main axis.
                                minimum.max(0.0)
                            } else {
                                let natural_height = auto_replaced_height();
                                if natural_height > 0.0 {
                                    natural_height
                                } else if let Some((width, _)) = natural {
                                    if ratio > 0.0 { width / ratio } else { 0.0 }
                                } else {
                                    0.0
                                }
                            }
                        }
                    };
                    for (property, is_min) in [
                        (PropertyId::MinHeight, true),
                        (PropertyId::MaxHeight, false),
                    ] {
                        if let Some(limit) = crate::length_px(style, property, base)
                            && limit.is_finite()
                        {
                            if is_min {
                                height = height.max(limit.max(0.0));
                            } else {
                                height = height.min(limit.max(0.0));
                            }
                        }
                    }
                    if height > 0.0 {
                        transferred = crate::aspect::AspectRatio { ratio, auto: false }
                            .width_for_height(
                                height,
                                metrics.horizontal_edges(),
                                metrics.vertical_edges(),
                                border_box(style),
                            );
                    }
                }
                if transferred > 0.0 {
                    content_min = transferred;
                }
                let mut minimum = content_min.min(specified);
                if let Some(limit) = crate::length_px(style, PropertyId::MaxWidth, content.width)
                    && limit.is_finite()
                {
                    minimum = minimum.min(limit.max(0.0));
                }
                if crate::image::is_svg_element(document, *child)
                    && matches!(declared_width, Some(Length::Auto) | None)
                {
                    let has_size = document
                        .node(*child)
                        .and_then(|node| node.data().as_element())
                        .is_some_and(|element| {
                            element.attributes().iter().any(|attribute| {
                                attribute.name().eq_ignore_ascii_case("width")
                                    || attribute.name().eq_ignore_ascii_case("height")
                            })
                        });
                    if !has_size {
                        minimum = 0.0;
                    }
                }
                minimum
            } else {
                let mut content_min =
                    super::intrinsic::min_width(document, styles, *child, content.width, fonts);
                if let Some(width) = aspect_width() {
                    content_min = content_min.max(width);
                }
                content_min.min(specified)
            }
        } else {
            column_minimum
        };
        // An explicit `min-width` raises the minimum size on the main axis.
        if axis.is_row()
            && !min_width_auto(style)
            && let Some(minimum_width) = length_px(style, PropertyId::MinWidth, content.width)
            && minimum_width.is_finite()
        {
            let edges_x = metrics.horizontal_edges();
            let adjusted = if border_box(style) {
                (minimum_width - edges_x).max(0.0)
            } else {
                minimum_width.max(0.0)
            };
            minimum = minimum.max(adjusted);
        }
        // An explicit `min-height` raises the minimum size of a column item.
        if !axis.is_row()
            && !min_height_auto(style)
            && let Some(minimum_height) =
                length_px(style, PropertyId::MinHeight, content.height.unwrap_or(0.0))
            && minimum_height.is_finite()
        {
            let edges_y = metrics.vertical_edges();
            let adjusted = if border_box(style) {
                minimum_height.max(0.0)
            } else {
                minimum_height.max(0.0) + edges_y
            };
            minimum = minimum.max(adjusted);
        }
        // A table keeps its own used minimum width even with `min-width: 0`.
        if axis.is_row() && crate::table::is_table(style) {
            minimum = minimum.max(super::intrinsic::min_width(
                document,
                styles,
                *child,
                content.width,
                fonts,
            ));
        }
        let keyword_min = if !min_width_auto(style) {
            keyword_width(
                document,
                styles,
                *child,
                style,
                PropertyId::MinWidth,
                content.width,
                fonts,
            )
        } else {
            None
        };
        let keyword_max = keyword_width(
            document,
            styles,
            *child,
            style,
            PropertyId::MaxWidth,
            content.width,
            fonts,
        );
        items.push(Item {
            node: *child,
            metrics,
            main: if automatic { 0.0 } else { main },
            declared_height: length(style, PropertyId::Height),
            grow: number(style, PropertyId::FlexGrow, 0.0),
            shrink: number(style, PropertyId::FlexShrink, 1.0),
            minimum,
            collapsed: collapsed(style),
            replaced,
            automatic,
            auto_left: is_auto(style, PropertyId::MarginLeft),
            auto_right: is_auto(style, PropertyId::MarginRight),
            auto_top: is_auto(style, PropertyId::MarginTop),
            auto_bottom: is_auto(style, PropertyId::MarginBottom),
            start: 0,
            run: 0,
            height: 0.0,
            main_height,
            max_main,
            keyword_min,
            keyword_max,
        });
    }
    items.sort_by_key(|item| order(styles.get(item.node)));
    items
}

/// Reports whether the minimum height of an item is the automatic one.
fn min_height_auto(style: Option<&ComputedStyle<'_>>) -> bool {
    style.is_none_or(|style| {
        let text = style.get(PropertyId::MinHeight).trim();
        text.is_empty()
            || text.eq_ignore_ascii_case("auto")
            || text.eq_ignore_ascii_case("min-content")
            || text.eq_ignore_ascii_case("max-content")
            || text.eq_ignore_ascii_case("fit-content")
    })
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

/// Returns the first baseline of one laid-out item, from its box top.
///
/// The baseline is the baseline of the first text run of the item; an item
/// without text uses its bottom edge.
pub(super) fn baseline_in_box(flow: &Flow<'_>, item: &Item, end: (usize, usize)) -> f32 {
    let Some(block) = flow.boxes.get(item.start) else {
        return 0.0;
    };
    let box_top = block.y;
    let run_end = end.1.max(item.run);
    let runs = flow.runs.get(item.run..run_end).unwrap_or(&[]);
    if let Some(run) = runs.iter().find(|run| run.height > 0.0 && run.width > 0.0) {
        let ratio = run
            .glyph
            .map_or(0.8_f32, |glyph| flow.fonts.ascent_ratio(glyph.font));
        return (run.y - box_top) + run.height * ratio;
    }
    // A nested block may emit its runs outside the item's own slice, or the
    // line pass may join adjacent items into one run. Take the first run that
    // overlaps this item's box on both axes, which gives the line baseline
    // instead of the bottom edge.
    let width = flow.boxes.get(item.start).map_or(0.0, |block| block.width);
    if let Some(run) = flow.runs.iter().find(|run| {
        run.height > 0.0
            && run.width > 0.0
            && run.y >= box_top - 0.5
            && run.y < box_top + block.height + 0.5
            && run.x < block.x + width + 0.5
            && run.x + run.width > block.x - 0.5
    }) {
        let ratio = run
            .glyph
            .map_or(0.8_f32, |glyph| flow.fonts.ascent_ratio(glyph.font));
        return (run.y - box_top) + run.height * ratio;
    }
    block.height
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
    let edges = item.metrics.horizontal_edges();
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
        + item.metrics.horizontal_edges()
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

/// Clamps a flex item's content main size by its declared min and max width.
pub(super) fn clamp_main(
    value: f32,
    style: Option<&ComputedStyle<'_>>,
    base: f32,
    edges: f32,
) -> f32 {
    let adjust = |limit: f32| {
        if border_box(style) {
            (limit - edges).max(0.0)
        } else {
            limit.max(0.0)
        }
    };
    let mut used = value;
    if let Some(maximum) = length_px(style, PropertyId::MaxWidth, base)
        && maximum.is_finite()
    {
        used = used.min(adjust(maximum));
    }
    if let Some(minimum) = length_px(style, PropertyId::MinWidth, base)
        && minimum.is_finite()
    {
        used = used.max(adjust(minimum));
    }
    used
}

/// Resolves a `fit-content()` width or flex basis of one item when its
/// argument is a length, using the item's own min-content and max-content.
#[allow(clippy::too_many_arguments)]
fn fit_content_size(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    style: Option<&ComputedStyle<'_>>,
    property: PropertyId,
    base: f32,
    fonts: &FontSet,
    outer: f32,
) -> Option<f32> {
    let style = style?;
    let text = style.get(property).trim();
    let open = text.to_ascii_lowercase();
    if !open.starts_with("fit-content(") || !text.ends_with(')') {
        return None;
    }
    let inside = &text[12..text.len() - 1];
    let font_size = length_px(Some(style), PropertyId::FontSize, base).unwrap_or(16.0);
    let limit = Length::read(inside, font_size)?.resolve(base)?;
    let maximum = super::intrinsic::intrinsic_width(document, styles, node, base, fonts, true);
    let minimum = super::intrinsic::intrinsic_width(document, styles, node, base, fonts, false);
    Some(maximum.min(minimum.max(limit - outer)).max(0.0))
}

/// Resolves a keyword width limit (`min-content`, `max-content`,
/// `fit-content`) of one item to a content size in CSS pixels.
fn keyword_width(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    style: Option<&ComputedStyle<'_>>,
    property: PropertyId,
    available: f32,
    fonts: &FontSet,
) -> Option<f32> {
    let text = style?.get(property).trim();
    if text.eq_ignore_ascii_case("min-content") {
        Some(super::intrinsic::min_width(document, styles, node, available, fonts).max(0.0))
    } else if text.eq_ignore_ascii_case("max-content") {
        Some(
            super::intrinsic::intrinsic_width(document, styles, node, available, fonts, true)
                .max(0.0),
        )
    } else {
        None
    }
}

/// Clamps a flex item's main size by its keyword and numeric min and max
/// width limits.
pub(super) fn clamp_item_main(
    item: &Item,
    value: f32,
    style: Option<&ComputedStyle<'_>>,
    base: f32,
    edges: f32,
) -> f32 {
    let mut used = clamp_main(value, style, base, edges);
    if let Some(limit) = item.keyword_max {
        used = used.min(limit);
    }
    if let Some(limit) = item.keyword_min {
        used = used.max(limit);
    }
    used
}

/// Reports whether an `aspect-ratio` container with an automatic height must
/// not shrink below its content height (automatic minimum block size).
pub(super) fn aspect_height_floor(style: Option<&ComputedStyle<'_>>) -> bool {
    matches!(length(style, PropertyId::Height), Some(Length::Auto) | None)
        && crate::aspect::read(style).is_some()
        && matches!(
            length(style, PropertyId::MinHeight),
            Some(Length::Auto) | None
        )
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
