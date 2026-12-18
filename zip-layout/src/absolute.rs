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

/// Reports whether a box lets its content overflow visually.
fn overflow_visible(style: Option<&zip_style::ComputedStyle<'_>>) -> bool {
    style.is_none_or(|computed| {
        computed
            .get(PropertyId::Overflow)
            .trim()
            .eq_ignore_ascii_case("visible")
            && computed
                .get(PropertyId::OverflowY)
                .trim()
                .eq_ignore_ascii_case("visible")
    })
}

/// Reads a min or max size constraint, ignoring `auto` and unresolved
/// percentages.
fn constraint(
    style: Option<&zip_style::ComputedStyle<'_>>,
    property: PropertyId,
    base: Option<f32>,
    viewport: Option<zip_base::ViewportSize>,
) -> Option<f32> {
    if let Some(base) = base {
        return length_px_in(style, property, base, viewport);
    }
    match length(style, property)? {
        Length::Px(value) => value.is_finite().then_some(value.max(0.0)),
        Length::Calc { px, percent: 0.0 } => Some(px.max(0.0)),
        _ => None,
    }
}

/// The value and constraints that size one axis of an absolutely positioned box.
struct Dimension {
    /// The size before constraints.
    value: f32,
    /// Property that names the minimum size.
    minimum: PropertyId,
    /// Property that names the maximum size.
    maximum: PropertyId,
    /// Basis of a percentage size, when definite.
    base: Option<f32>,
    /// Width of the border and padding along this axis.
    edges: f32,
    /// The viewport that viewport units resolve against.
    viewport: Option<zip_base::ViewportSize>,
    /// True when the declared sizes include the border and padding.
    border_box: bool,
}

/// Clamps one content size by its min and max constraints.
fn clamp_dimension(style: Option<&zip_style::ComputedStyle<'_>>, dimension: Dimension) -> f32 {
    let Dimension {
        value,
        minimum,
        maximum,
        base,
        edges,
        viewport,
        border_box,
    } = dimension;
    let adjust = |declared: f32| {
        if border_box {
            (declared - edges).max(0.0)
        } else {
            declared
        }
    };
    let mut used = value;
    if let Some(maximum) = constraint(style, maximum, base, viewport) {
        used = used.min(adjust(maximum));
    }
    if let Some(minimum) = constraint(style, minimum, base, viewport) {
        used = used.max(adjust(minimum));
    }
    used.max(0.0)
}

/// Lays out one absolutely positioned box and its descendants.
///
/// The box is laid out first at its static position, where the flow would put
/// it, and it is placed against its containing block after that. The whole
/// subtree then moves by the same shift, so a descendant keeps its place inside
/// the box. The box takes no place in the flow: the caller does not advance.
pub(crate) fn layout_absolute(
    document: &Document,
    node: NodeId,
    styles: &ComputedStyles<'_>,
    static_top: f32,
    parent: ContentRect,
    containing: Containing,
    flow: &mut Flow<'_>,
) {
    let style = styles.get(node);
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
    let offsets = offsets(style, base, containing.height);

    // `width: auto` fills the containing block between a `left` and a `right`;
    // otherwise it shrinks to fit its content, as CSS says for a positioned
    // box with an automatic width.
    let declared_width = match length(style, PropertyId::Width) {
        Some(Length::Auto) | None => None,
        Some(declared) => declared.resolve_in(base, viewport).map(|value| {
            let value = value.max(0.0);
            if border_box(style) {
                (value - edges_x).max(0.0)
            } else {
                value
            }
        }),
    };
    let mut content_width = match declared_width {
        Some(declared) => declared,
        None => match (offsets.left, offsets.right) {
            (Some(left), Some(right)) => {
                (containing.width - left - right - edges_x - margin_left - margin_right).max(0.0)
            }
            _ => {
                let available = (containing.width
                    - edges_x
                    - margin_left
                    - margin_right
                    - offsets.left.unwrap_or(0.0)
                    - offsets.right.unwrap_or(0.0))
                .max(0.0);
                let preferred =
                    text::max_content_width(document, styles, node, available, flow.fonts);
                let minimum =
                    text::min_content_width(document, styles, node, available, flow.fonts);
                minimum.max(available).min(preferred)
            }
        },
    };
    let user_height_declared = used_height_in(style, containing.height, viewport).is_some();
    let mut declared_height = used_height_in(style, containing.height, viewport);
    let mut aspect_height_derived = false;
    if let Some(aspect) = aspect
        && !is_image
        && !is_svg
    {
        let border = border_box(style);
        let height_auto = !user_height_declared;
        let width_auto = declared_width.is_none();
        let width_inset = offsets.left.is_some() && offsets.right.is_some();
        let height_inset = matches!(
            (offsets.top, offsets.bottom, containing.height),
            (Some(_), Some(_), Some(_))
        );
        let clamp_width = |value: f32| {
            clamp_dimension(
                style,
                Dimension {
                    value,
                    minimum: PropertyId::MinWidth,
                    maximum: PropertyId::MaxWidth,
                    base: Some(base),
                    edges: edges_x,
                    viewport,
                    border_box: border,
                },
            )
        };
        let clamp_height = |value: f32| {
            clamp_dimension(
                style,
                Dimension {
                    value,
                    minimum: PropertyId::MinHeight,
                    maximum: PropertyId::MaxHeight,
                    base: containing.height,
                    edges: edges_y,
                    viewport,
                    border_box: border,
                },
            )
        };
        let automatic_width = style.is_none_or(|computed| {
            let text = computed.get(PropertyId::MinWidth).trim();
            text.is_empty() || text.eq_ignore_ascii_case("auto")
        });
        if !width_auto && height_auto {
            content_width = clamp_width(content_width);
            let height =
                clamp_height(aspect.height_for_width(content_width, edges_x, edges_y, border));
            declared_height = Some(height);
            aspect_height_derived = true;
        } else if width_auto && !height_auto {
            let height = clamp_height(declared_height.unwrap_or(0.0));
            let mut width = aspect.width_for_height(height, edges_x, edges_y, border);
            if automatic_width && overflow_visible(style) {
                let minimum = text::min_content_width(document, styles, node, base, flow.fonts);
                width = width.max(minimum.max(0.0));
            }
            content_width = clamp_width(width);
            declared_height = Some(height);
        } else if width_auto && height_auto {
            if width_inset {
                content_width = clamp_width(content_width);
                let height =
                    clamp_height(aspect.height_for_width(content_width, edges_x, edges_y, border));
                content_width =
                    clamp_width(aspect.width_for_height(height, edges_x, edges_y, border));
                declared_height = Some(clamp_height(aspect.height_for_width(
                    content_width,
                    edges_x,
                    edges_y,
                    border,
                )));
                aspect_height_derived = true;
            } else if height_inset {
                let height = clamp_height(
                    (containing.height.unwrap_or(0.0)
                        - offsets.top.unwrap_or(0.0)
                        - offsets.bottom.unwrap_or(0.0)
                        - edges_y
                        - margin_top
                        - margin_bottom)
                        .max(0.0),
                );
                content_width =
                    clamp_width(aspect.width_for_height(height, edges_x, edges_y, border));
                declared_height = Some(clamp_height(aspect.height_for_width(
                    content_width,
                    edges_x,
                    edges_y,
                    border,
                )));
                aspect_height_derived = true;
            } else {
                content_width = clamp_width(content_width);
                let height =
                    clamp_height(aspect.height_for_width(content_width, edges_x, edges_y, border));
                content_width =
                    clamp_width(aspect.width_for_height(height, edges_x, edges_y, border));
                declared_height = Some(clamp_height(aspect.height_for_width(
                    content_width,
                    edges_x,
                    edges_y,
                    border,
                )));
                aspect_height_derived = true;
            }
        }
    }
    if is_image {
        if let Some((used_width, used_height)) = replaced_size(
            document,
            node,
            style,
            crate::image::ReplacedBox {
                base_width: containing.width,
                base_height: containing.height,
                viewport: flow.viewport,
                edges: edges_x,
            },
            flow.image_sizes,
        ) {
            let fills_width =
                declared_width.is_none() && (offsets.left.is_some() || offsets.right.is_some());
            if !fills_width {
                content_width = used_width;
            }
            let fills_height =
                matches!(length(style, PropertyId::Height), Some(Length::Auto) | None)
                    && (offsets.top.is_some() || offsets.bottom.is_some());
            if !fills_height {
                declared_height = Some(used_height);
            }
        }
    }
    if is_svg {
        let (used_width, used_height) = crate::svg::inline_svg_size(
            document,
            node,
            style,
            containing.width,
            containing.height,
            flow.viewport,
            edges_x,
        );
        let fills_width =
            declared_width.is_none() && offsets.left.is_some() && offsets.right.is_some();
        if fills_width {
            if !user_height_declared {
                declared_height = Some(
                    crate::svg::inline_svg_ratio(document, node)
                        .map_or(used_height, |ratio| content_width / ratio),
                );
            }
        } else {
            content_width = used_width;
            declared_height = Some(used_height);
        }
    }
    let box_width = content_width + edges_x;

    let index = flow.boxes.len();
    let run_start = flow.runs.len();
    let (paint_z, transformed_ancestor) = crate::flow::stacking_info(document, styles, node);
    flow.boxes.push(BlockBox {
        x: parent.x + margin_left,
        y: static_top,
        width: box_width,
        height: 0.0,
        background: background(style),
        border_width,
        border_color,
        border_style,
        border_radius: 0.0,
        corner_shape: CornerShape::Round,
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
        x: parent.x + margin_left + left_width,
        y: static_top + top_width,
        width: content_width + padding_left + padding_right,
        height: None,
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
        let children_height = layout_children(document, node, styles, content, false, inside, flow);
        let text_height = text::layout_inline(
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
        );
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
    let height = match declared_height {
        Some(value) => {
            let value = if aspect_height_derived && overflow_visible(style) && automatic_height {
                value.max(natural_content_height)
            } else {
                value
            };
            value + edges_y
        }
        None if height_keyword => natural_content_height + edges_y,
        None => match (offsets.top, offsets.bottom, containing.height) {
            (Some(top), Some(bottom), Some(base)) => {
                (base - top - bottom - edges_y - margin_top - margin_bottom).max(0.0)
            }
            _ => natural_content_height + edges_y,
        },
    };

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
                    let rtl = style.is_some_and(|computed| {
                        computed
                            .get(PropertyId::Direction)
                            .trim()
                            .eq_ignore_ascii_case("rtl")
                    });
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
                if free >= 0.0 {
                    margin_top = free / 2.0;
                    margin_bottom = free / 2.0;
                } else {
                    margin_top = 0.0;
                    margin_bottom = free;
                }
            }
            (true, false) => margin_top = free,
            (false, true) => margin_bottom = free,
            (false, false) => {}
        }
    }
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
    let content_height = (height - edges_y).max(0.0);
    if is_svg {
        let shapes = crate::svg::layout_inline_svg(
            document,
            node,
            [x + left_width + padding_left, y + top_width + padding_top],
            content_width,
            content_height,
        );
        flow.svg.extend(shapes);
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
