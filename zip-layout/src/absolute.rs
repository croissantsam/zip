//! Absolutely positioned boxes: out of the flow, placed against a containing
//! block.
//!
//! The box is laid out first at its static position, then the whole subtree
//! moves to the place its offsets give. A `bottom` offset needs a definite
//! containing block height, so a page that only has `bottom` keeps the static
//! position.

use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyles, PropertyId};

mod anchor;
mod constraints;
mod sizing;

use constraints::{Dimension, clamp_dimension, overflow_visible};
use sizing::{Dimensions, resolve_dimensions};

/// Lays out one absolutely positioned box and its descendants.
///
/// The box is laid out first at its static position, where the flow would put
/// it, and it is placed against its containing block after that. The whole
/// subtree then moves by the same shift, so a descendant keeps its place inside
/// Reports whether an element makes the containing block of a fixed
/// descendant.
fn creates_fixed_containing_block(computed: &zip_style::ComputedStyle<'_>) -> bool {
    for (property, keyword) in [
        (PropertyId::Transform, "none"),
        (PropertyId::Filter, "none"),
        (PropertyId::BackdropFilter, "none"),
    ] {
        let value = computed.get(property).trim();
        if !value.is_empty() && !value.eq_ignore_ascii_case(keyword) {
            return true;
        }
    }
    let contain = computed.get(PropertyId::Contain);
    if contain.split_whitespace().any(|word| {
        word.eq_ignore_ascii_case("paint")
            || word.eq_ignore_ascii_case("layout")
            || word.eq_ignore_ascii_case("strict")
            || word.eq_ignore_ascii_case("content")
    }) {
        return true;
    }
    let will_change = computed.get(PropertyId::WillChange);
    will_change
        .split([',', ' ', '\t', '\n'])
        .map(str::trim)
        .any(|word| {
            word.eq_ignore_ascii_case("transform")
                || word.eq_ignore_ascii_case("filter")
                || word.eq_ignore_ascii_case("backdrop-filter")
                || word.eq_ignore_ascii_case("perspective")
                || word.eq_ignore_ascii_case("contain")
        })
}

/// The containing block a positioned box uses, with the viewport for a fixed
/// box unless an ancestor creates a fixed-position containing block.
fn used_containing(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    containing: Containing,
    flow: &Flow<'_>,
) -> Containing {
    let style = styles.get(node);
    // A fixed box takes the viewport as its containing block, unless an
    // ancestor creates a fixed-position containing block: a transform, a
    // filter, containment, or `will-change` on one of them.
    let fixed_positioned_ancestor = document.node(node).and_then(|current| {
        let mut parent = current.parent();
        while let Some(ancestor) = parent {
            let computed = styles.get(ancestor)?;
            if creates_fixed_containing_block(computed) {
                return Some(true);
            }
            parent = document.node(ancestor).and_then(|node| node.parent());
        }
        Some(false)
    });
    if style.is_some_and(|computed| {
        computed
            .get(PropertyId::Position)
            .trim()
            .eq_ignore_ascii_case("fixed")
    }) && !fixed_positioned_ancestor.unwrap_or(false)
    {
        Containing {
            x: 0.0,
            y: 0.0,
            width: flow.viewport.width() as f32,
            height: Some(flow.viewport.height() as f32),
            owner: ContainingBlock::Viewport,
        }
    } else {
        containing
    }
}

/// the box. The box takes no place in the flow: the caller does not advance.
#[allow(clippy::too_many_arguments)]
pub(crate) fn layout_absolute(
    document: &Document,
    node: NodeId,
    parent_node: NodeId,
    styles: &ComputedStyles<'_>,
    static_top: f32,
    parent: ContentRect,
    containing: Containing,
    flow: &mut Flow<'_>,
) {
    let static_position = flow
        .static_positions
        .iter()
        .rev()
        .find(|entry| entry.0 == node)
        .map(|entry| (entry.1, entry.2));
    let saved = (
        flow.boxes.len(),
        flow.runs.len(),
        flow.rules.len(),
        flow.image_urls.len(),
        flow.svg.len(),
    );
    layout_absolute_styled(
        document,
        node,
        parent_node,
        styles,
        static_top,
        parent,
        containing,
        static_position,
        None,
        flow,
    );
    let Some(base_style) = styles.get(node) else {
        return;
    };
    let fallbacks = base_style.get(PropertyId::PositionTryFallbacks).to_owned();
    if fallbacks.trim().is_empty() || fallbacks.trim().eq_ignore_ascii_case("none") {
        return;
    }
    let used = used_containing(document, node, styles, containing, flow);
    let fits = |flow: &Flow<'_>| -> bool {
        let Some(block) = flow.boxes.get(saved.0) else {
            return true;
        };
        let Some(height) = used.height else {
            return true;
        };
        let epsilon = 0.5;
        block.x >= used.x - epsilon
            && block.y >= used.y - epsilon
            && block.x + block.width <= used.x + used.width + epsilon
            && block.y + block.height <= used.y + height + epsilon
    };
    if fits(flow) {
        return;
    }
    // Try each named `@position-try` option in order and keep the first that
    // does not overflow the containing block; keep the last trial otherwise.
    for option in fallbacks.split(',') {
        let Some(name) = option
            .split_whitespace()
            .find(|word| word.starts_with("--"))
        else {
            continue;
        };
        let Some(trial) = styles.position_try_style(node, name) else {
            continue;
        };
        flow.boxes.truncate(saved.0);
        flow.runs.truncate(saved.1);
        flow.rules.truncate(saved.2);
        flow.image_urls.truncate(saved.3);
        flow.svg.truncate(saved.4);
        layout_absolute_styled(
            document,
            node,
            parent_node,
            styles,
            static_top,
            parent,
            containing,
            static_position,
            Some(&trial),
            flow,
        );
        if fits(flow) {
            return;
        }
    }
}

/// Lays out one absolutely positioned box, with an optional `@position-try`
/// style that overrides the cascaded one.
#[allow(clippy::too_many_arguments)]
fn layout_absolute_styled(
    document: &Document,
    node: NodeId,
    parent_node: NodeId,
    styles: &ComputedStyles<'_>,
    static_top: f32,
    parent: ContentRect,
    containing: Containing,
    static_position: Option<(f32, f32)>,
    forced_style: Option<&zip_style::ComputedStyle<'_>>,
    flow: &mut Flow<'_>,
) {
    let static_x = static_position.map(|position| position.0);
    let static_y = static_position.map_or(static_top, |position| position.1);
    let style = forced_style.or_else(|| styles.get(node));
    let containing = used_containing(document, node, styles, containing, flow);
    let is_image = is_image_element(document, node);
    let is_svg = is_svg_element(document, node);
    let aspect = crate::aspect::read(style);
    let base = containing.width;
    let uniform = uniform_border(style);
    let border_width = uniform.map_or(0.0, |(width, _, _)| width);
    let border_color = uniform.map(|(_, color, _)| color);
    let border_style = uniform.map_or(BorderStyle::None, |(_, _, kind)| kind);
    let sides = border_sides(style);
    let left_width = sides[3].width;
    let right_width = sides[1].width;
    let top_width = sides[0].width;
    let bottom_width = sides[2].width;
    let side = |index: usize| {
        if uniform.is_some() || !flow.side_borders {
            return None;
        }
        let side = sides[index];
        if side.width <= 0.0 {
            return None;
        }
        side.color.map(|color| (side.width, color))
    };
    let border_left = side(3);
    let border_right = side(1);
    let border_top = side(0);
    let border_bottom = side(2);
    let viewport = Some(flow.viewport);
    let padding_left = length_px_in(style, PropertyId::PaddingLeft, base, viewport).unwrap_or(0.0);
    let padding_right =
        length_px_in(style, PropertyId::PaddingRight, base, viewport).unwrap_or(0.0);
    let padding_top = length_px_in(style, PropertyId::PaddingTop, base, viewport).unwrap_or(0.0);
    let padding_bottom =
        length_px_in(style, PropertyId::PaddingBottom, base, viewport).unwrap_or(0.0);
    let mut margin_left = margin_px(style, PropertyId::MarginLeft, base);
    let mut margin_right = margin_px(style, PropertyId::MarginRight, base);
    let mut margin_top = margin_px(style, PropertyId::MarginTop, base);
    let mut margin_bottom = margin_px(style, PropertyId::MarginBottom, base);
    let margin_left_auto = matches!(length(style, PropertyId::MarginLeft), Some(Length::Auto));
    let margin_right_auto = matches!(length(style, PropertyId::MarginRight), Some(Length::Auto));
    let margin_top_auto = matches!(length(style, PropertyId::MarginTop), Some(Length::Auto));
    let margin_bottom_auto = matches!(length(style, PropertyId::MarginBottom), Some(Length::Auto));
    let edges_x = padding_left + padding_right + left_width + right_width;
    let edges_y = padding_top + padding_bottom + top_width + bottom_width;
    let area = anchor::area_for(
        document,
        styles,
        flow,
        node,
        parent_node,
        parent,
        containing,
    );
    let raw_containing = containing;
    let containing = area.map_or(containing, |area| Containing {
        x: area.region_x(),
        y: area.region_y(),
        width: area.region_width(),
        height: Some(area.region_height()),
        owner: raw_containing.owner,
    });
    let base = containing.width;
    let mut offsets = offsets(style, base, containing.height);
    for (property, slot) in [
        (PropertyId::Left, &mut offsets.left),
        (PropertyId::Right, &mut offsets.right),
        (PropertyId::Top, &mut offsets.top),
        (PropertyId::Bottom, &mut offsets.bottom),
    ] {
        if anchor::inset_uses_anchor(style, property) {
            let rect = anchor::anchor_for_property(
                document,
                styles,
                flow,
                node,
                parent_node,
                parent,
                containing,
                property,
            );
            if let Some(value) = anchor::inset(style, property, rect, containing) {
                *slot = Some(value);
            }
        }
    }
    let width_auto = matches!(length(style, PropertyId::Width), Some(Length::Auto) | None);
    // Static position and over-constrained offsets follow the containing
    // block's direction, not the direction of the positioned box itself.
    let rtl = styles.get(parent_node).is_some_and(|computed| {
        computed
            .get(PropertyId::Direction)
            .trim()
            .eq_ignore_ascii_case("rtl")
    });

    let Dimensions {
        content_width,
        declared_height,
        aspect_height_derived,
    } = resolve_dimensions(
        document,
        node,
        parent_node,
        parent,
        styles,
        style,
        flow,
        containing,
        base,
        viewport,
        is_image,
        is_svg,
        aspect,
        edges_x,
        edges_y,
        offsets,
        margin_left,
        margin_right,
        margin_top,
        margin_bottom,
    );
    let box_width = content_width + edges_x;

    let index = flow.boxes.len();
    let run_start = flow.runs.len();
    let (paint_z, transformed_ancestor) = crate::flow::stacking_info(document, styles, node);
    let stacking_context = crate::flow::creates_stacking_context(document, styles, node);
    flow.boxes.push(BlockBox {
        x: static_x.unwrap_or(parent.x) + margin_left,
        y: static_y,
        width: box_width,
        height: 0.0,
        floating: false,
        background: background(style),
        border_width,
        border_color,
        border_style,
        border_radius: 0.0,
        corner_shape: CornerShape::Round,
        border_radii: [[0.0; 2]; 4],
        filter: [FilterOp::None; 4],
        backdrop_filter: [FilterOp::None; 4],
        blend_mode: BlendMode::Normal,
        opacity: 1.0,
        transform_box: TransformBox::ViewBox,
        mask_gradient: None,
        mask_layer: None,
        mask_luminance: false,
        clip_path: None,
        gradient: None,
        gradient2: None,
        layer: None,
        layer2: None,
        background_clip_text: background_clip_text(style),
        shadow: shadow::box_shadow(style),
        outline: shadow::outline(style),
        clip: None,
        clips: clips(style),
        clips_y: clips_y(style),
        transform: None,
        z_index: paint_z,
        transformed_ancestor,
        positioned: true,
        stacking_context,
        svg_range: (0, 0),
        containing_block: containing.owner,
        overflow_clip: None,
        border_left,
        border_right,
        border_top,
        border_bottom,
        background_image: None,
        background_image2: None,
        content_image: None,
    });

    let inside = Containing {
        x: static_x.unwrap_or(parent.x) + margin_left + left_width,
        y: static_y + top_width,
        width: content_width + padding_left + padding_right,
        height: declared_height.map(|height| height + padding_top + padding_bottom),
        owner: ContainingBlock::Box(index),
    };
    let content = ContentRect {
        x: inside.x + padding_left,
        y: inside.y + padding_top,
        width: content_width,
        height: declared_height,
    };
    let (children_height, text_height) = if is_svg {
        (0.0, 0.0)
    } else {
        let children_height = crate::flow::layout_children_contained(
            document, node, styles, content, false, inside, flow,
        );
        let text_height = if crate::multicol::handles_inline(document, node, styles) {
            // The multi-column pass already laid out the inline content.
            0.0
        } else {
            text::layout_inline(
                text::InlineContent {
                    document,
                    styles,
                    node,
                    x: content.x,
                    y: content.y + children_height,
                    width: content.width,
                    fonts: flow.fonts,
                    images: Some(flow.image_sizes),
                },
                flow.runs,
            )
        };
        (children_height, text_height)
    };
    let natural_content_height = children_height + text_height;
    let automatic_height = style.is_none_or(|computed| {
        let text = computed.get(PropertyId::MinHeight).trim();
        text.is_empty() || text.eq_ignore_ascii_case("auto")
    });
    let height_keyword = style.is_some_and(|computed| {
        let height = computed.get(PropertyId::Height).trim();
        height.eq_ignore_ascii_case("min-content")
            || height.eq_ignore_ascii_case("max-content")
            || height.eq_ignore_ascii_case("fit-content")
    });
    let raw_height = match declared_height {
        Some(value) => {
            if aspect_height_derived && overflow_visible(style) && automatic_height {
                value.max(natural_content_height)
            } else {
                value
            }
        }
        None if height_keyword => natural_content_height,
        None => match (offsets.top, offsets.bottom, containing.height) {
            (Some(top), Some(bottom), Some(base)) if !crate::table::is_table(style) => {
                (base - top - bottom - edges_y - margin_top - margin_bottom).max(0.0)
            }
            _ => natural_content_height,
        },
    };
    let height = clamp_dimension(
        style,
        Dimension {
            value: raw_height,
            minimum: PropertyId::MinHeight,
            maximum: PropertyId::MaxHeight,
            base: containing.height,
            edges: edges_y,
            viewport: Some(flow.viewport),
            border_box: border_box(style),
            content: Some(natural_content_height),
        },
    ) + edges_y;

    // An absolutely positioned box solves its `auto` margins against the
    // containing block when both offsets and the box size are definite. Two
    // `auto` margins share the free space; one takes all of it.
    if let (Some(left), Some(right)) = (offsets.left, offsets.right) {
        let free = containing.width - left - right - box_width - margin_left - margin_right;
        match (margin_left_auto, margin_right_auto) {
            (true, true) => {
                if free >= 0.0 {
                    margin_left = free / 2.0;
                    margin_right = free / 2.0;
                } else {
                    if rtl {
                        margin_right = 0.0;
                        margin_left = free;
                    } else {
                        margin_left = 0.0;
                        margin_right = free;
                    }
                }
            }
            (true, false) => margin_left = free,
            (false, true) => margin_right = free,
            (false, false) => {}
        }
    }
    if let (Some(top), Some(bottom), Some(base)) = (offsets.top, offsets.bottom, containing.height)
    {
        let free = base - top - bottom - height - margin_top - margin_bottom;
        match (margin_top_auto, margin_bottom_auto) {
            (true, true) => {
                margin_top = free / 2.0;
                margin_bottom = free / 2.0;
            }
            (true, false) => margin_top = free,
            (false, true) => margin_bottom = free,
            (false, false) => {}
        }
    }
    let mut x = match (offsets.left, offsets.right) {
        (Some(_), Some(right)) if !width_auto && rtl => {
            containing.x + containing.width - right - margin_right - box_width
        }
        (Some(left), _) => containing.x + left + margin_left,
        (None, Some(right)) => containing.x + containing.width - right - margin_right - box_width,
        (None, None) if static_x.is_some() => static_x.unwrap_or(parent.x) + margin_left,
        (None, None) if rtl => parent.x + parent.width - margin_right - box_width,
        (None, None) => parent.x + margin_left,
    };
    let mut y = match (offsets.top, offsets.bottom) {
        (Some(top), _) => containing.y + top + margin_top,
        (None, Some(bottom)) => match containing.height {
            Some(base) => containing.y + base - bottom - margin_bottom - height,
            None => static_y,
        },
        (None, None) => static_y,
    };
    if let Some(area) = area
        && offsets.left.is_none()
        && offsets.right.is_none()
        && offsets.top.is_none()
        && offsets.bottom.is_none()
    {
        let (placed_x, placed_y) = area.place(
            style,
            box_width,
            height,
            [margin_left, margin_top, margin_right, margin_bottom],
        );
        x = placed_x;
        y = placed_y;
    }
    // A simple `flip-block` / `flip-inline` fallback moves a box that
    // overflows its containing block to the other side of its anchor.
    let fallback = style.map_or_else(String::new, |computed| {
        computed.get(PropertyId::PositionTryFallbacks).to_owned()
    });
    if (fallback.contains("flip-block") || fallback.contains("flip-inline"))
        && let Some(rect) = anchor::anchor_rect(
            document,
            styles,
            flow,
            node,
            parent_node,
            parent,
            containing,
        )
    {
        if fallback.contains("flip-block")
            && let Some(extent) = containing.height
        {
            let bottom = containing.y + extent;
            if offsets.top.is_some() && y + height > bottom {
                y = rect.y - height - margin_bottom;
            } else if offsets.bottom.is_some() && y < containing.y {
                y = rect.y + rect.height + margin_top;
            }
        }
        if fallback.contains("flip-inline") {
            let right = containing.x + containing.width;
            if offsets.left.is_some() && x + box_width > right {
                x = rect.x - box_width - margin_right;
            } else if offsets.right.is_some() && x < containing.x {
                x = rect.x + rect.width + margin_left;
            }
        }
    }
    let anchor_center = |property: PropertyId| {
        style.is_some_and(|computed| {
            computed
                .get(property)
                .split_whitespace()
                .last()
                .is_some_and(|word| word.eq_ignore_ascii_case("anchor-center"))
        })
    };
    let center_like = |property: PropertyId| {
        style.is_some_and(|computed| {
            computed
                .get(property)
                .split_whitespace()
                .last()
                .is_some_and(|word| {
                    word.eq_ignore_ascii_case("anchor-center")
                        || word.eq_ignore_ascii_case("center")
                })
        })
    };
    // Grid and flex containers place an absolutely positioned child in its
    // grid area or flex line, with its own alignment; a plain containing block
    // uses the child's `align-self` and `justify-self` here.
    let parent_places = styles.get(parent_node).is_some_and(|computed| {
        crate::grid::is_grid(Some(computed)) || crate::flex_style::is_flex(Some(computed))
    });
    if anchor_center(PropertyId::JustifySelf)
        || anchor_center(PropertyId::AlignSelf)
        || (!parent_places
            && (center_like(PropertyId::JustifySelf) || center_like(PropertyId::AlignSelf)))
    {
        let rect = anchor::anchor_rect(
            document,
            styles,
            flow,
            node,
            parent_node,
            parent,
            containing,
        );
        let vertical = style.is_some_and(|computed| {
            let mode = computed.get(PropertyId::WritingMode);
            mode.contains("vertical") || mode.contains("sideways")
        });
        let horizontal_self = if vertical {
            PropertyId::AlignSelf
        } else {
            PropertyId::JustifySelf
        };
        let vertical_self = if vertical {
            PropertyId::JustifySelf
        } else {
            PropertyId::AlignSelf
        };
        let horizontal_centre = anchor_center(horizontal_self)
            || (rect.is_none()
                && center_like(horizontal_self)
                && offsets.left.is_none()
                && offsets.right.is_none());
        if horizontal_centre {
            let centred = rect.map_or(f32::NAN, |rect| {
                rect.x + rect.width / 2.0 - (box_width + margin_left + margin_right) / 2.0
                    + margin_left
            });
            let left = offsets.left.unwrap_or(0.0);
            let right = offsets.right.unwrap_or(0.0);
            let low = containing.x + left + margin_left;
            let high = containing.x + containing.width - right - margin_right - box_width;
            x = if low <= high {
                if centred.is_finite() {
                    centred.clamp(low, high)
                } else {
                    (low + high) / 2.0
                }
            } else {
                centred
            };
        }
        let vertical_centre = anchor_center(vertical_self)
            || (rect.is_none()
                && center_like(vertical_self)
                && offsets.top.is_none()
                && offsets.bottom.is_none());
        if vertical_centre && let Some(extent) = containing.height {
            let centred = rect.map_or(f32::NAN, |rect| {
                rect.y + rect.height / 2.0 - (height + margin_top + margin_bottom) / 2.0
                    + margin_top
            });
            let top = offsets.top.unwrap_or(0.0);
            let bottom = offsets.bottom.unwrap_or(0.0);
            let low = containing.y + top + margin_top;
            let high = containing.y + extent - bottom - margin_bottom - height;
            y = if low <= high {
                if centred.is_finite() {
                    centred.clamp(low, high)
                } else {
                    (low + high) / 2.0
                }
            } else {
                centred
            };
        }
    }

    // `position-visibility: no-overflow` hides the box when it overflows its
    // containing block. The opacity group hides its descendants as well.
    let hidden = style.is_some_and(|computed| {
        computed
            .get(PropertyId::PositionVisibility)
            .split_whitespace()
            .any(|word| word.eq_ignore_ascii_case("no-overflow"))
    }) && raw_containing.height.is_some_and(|extent| {
        let epsilon = 0.5;
        x < raw_containing.x - epsilon
            || y < raw_containing.y - epsilon
            || x + box_width > raw_containing.x + raw_containing.width + epsilon
            || y + height > raw_containing.y + extent + epsilon
    });
    let provisional = flow
        .boxes
        .get(index)
        .map_or((x, y), |block| (block.x, block.y));
    let block_radius = radius(style, box_width, height);
    let block_shape = corner_shape(style);
    let frame = [x, y, x + box_width, y + height];
    let background_image = background_layer(
        style,
        crate::image::BackgroundLayer {
            image: PropertyId::BackgroundImage,
            repeat: PropertyId::BackgroundRepeat,
            position: PropertyId::BackgroundPosition,
            size: PropertyId::BackgroundSize,
            clip: PropertyId::BackgroundClip,
            origin: PropertyId::BackgroundOrigin,
            attachment: Some(PropertyId::BackgroundAttachment),
            x,
            y,
            width: box_width,
            height,
            frame,
            radius: block_radius,
            corner_shape: block_shape,
        },
        flow.image_sizes,
        flow.image_urls,
    );
    let background_image2 = background_layer(
        style,
        crate::image::BackgroundLayer {
            image: PropertyId::BackgroundImage2,
            repeat: PropertyId::BackgroundRepeat2,
            position: PropertyId::BackgroundPosition2,
            size: PropertyId::BackgroundSize2,
            clip: PropertyId::BackgroundClip2,
            origin: PropertyId::BackgroundOrigin2,
            attachment: Some(PropertyId::BackgroundAttachment2),
            x,
            y,
            width: box_width,
            height,
            frame,
            radius: block_radius,
            corner_shape: block_shape,
        },
        flow.image_sizes,
        flow.image_urls,
    );
    let mask_layer = background_layer(
        style,
        crate::image::BackgroundLayer {
            image: PropertyId::MaskImage,
            repeat: PropertyId::MaskRepeat,
            position: PropertyId::MaskPosition,
            size: PropertyId::MaskSize,
            clip: PropertyId::MaskClip,
            origin: PropertyId::MaskOrigin,
            attachment: None,
            x,
            y,
            width: box_width,
            height,
            frame,
            radius: block_radius,
            corner_shape: block_shape,
        },
        flow.image_sizes,
        flow.image_urls,
    );
    let mask_luminance = crate::style::mask_luminance(style);
    let content_height = (height - edges_y).max(0.0);
    let mut svg_paint: Option<(usize, usize, bool)> = None;
    if is_svg {
        let (shapes, foreign, grouped) = crate::svg::layout_inline_svg(
            document,
            node,
            [x + left_width + padding_left, y + top_width + padding_top],
            content_width,
            content_height,
            style.map(|style| style.get(PropertyId::Color)),
        );
        let viewport = flow.viewport;
        let fonts = flow.fonts;
        let image_sizes = flow.image_sizes;
        let start = flow.svg.len();
        flow.svg.extend(shapes);
        let count = flow.svg.len() - start;
        crate::svg::fill_foreign(
            document,
            styles,
            &mut flow.svg[start..],
            &foreign,
            viewport,
            fonts,
            image_sizes,
            flow.image_urls,
        );
        svg_paint = Some((start, count, grouped));
    }
    let content_image = if is_image {
        image_source(document, node).and_then(|url| {
            let intrinsic = flow.image_sizes.get(&url)?;
            content_layer(
                style,
                crate::image::ContentImage {
                    content: [
                        x + left_width + padding_left,
                        y + top_width + padding_top,
                        content_width,
                        content_height,
                    ],
                    intrinsic: (intrinsic.width, intrinsic.height),
                    url,
                    frame,
                    radius: block_radius,
                    corner_shape: block_shape,
                },
                flow.image_urls,
            )
        })
    } else {
        None
    };
    if let Some(block) = flow.boxes.get_mut(index) {
        block.x = x;
        block.y = y;
        block.width = box_width;
        block.height = height;
        block.gradient = gradient(style, box_width, height);
        block.gradient2 = gradient2(style, box_width, height);
        block.border_left = border_left;
        block.border_right = border_right;
        block.border_top = border_top;
        block.border_bottom = border_bottom;
        block.border_radius = radius(style, box_width, height);
        block.corner_shape = corner_shape(style);
        block.clip_path = clip_path(style, box_width, height);
        block.layer = layer(style, x, y, box_width, height);
        block.layer2 = layer2(style, x, y, box_width, height);
        block.border_radius = block_radius;
        block.corner_shape = block_shape;
        block.background_image = background_image;
        block.background_image2 = background_image2;
        block.content_image = content_image;
        block.mask_layer = mask_layer;
        block.mask_luminance = mask_luminance;
        set_paint_fields(block, style, box_width, height);
        if let Some((start, count, grouped)) = svg_paint {
            block.svg_range = (start as u32, count as u32);
            if grouped {
                block.stacking_context = true;
            }
        }
        if hidden {
            block.opacity = 0.0;
        }
        block.transform = transform(
            style,
            Place {
                x,
                y,
                width: box_width,
                height,
                font: style.map_or(16.0, font_size_px),
                containing: containing
                    .height
                    .map(|h| [containing.x, containing.y, containing.width, h]),
            },
        );
    }
    if let Some(area) = crate::clip::css_clip(style, x, y, box_width, height) {
        for block in &mut flow.boxes[index..] {
            block.clip = Some(crate::clip::meet(block.clip, area));
        }
        for run in &mut flow.runs[run_start..] {
            run.clip = Some(crate::clip::meet(run.clip, area));
        }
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
