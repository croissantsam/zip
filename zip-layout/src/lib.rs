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

mod absolute;
mod aspect;
mod clip;
mod color;
mod corner;
mod flex;
mod flex_style;
mod float;
mod flow;
mod font;
mod grid;
mod grid_style;
mod image;
mod length;
mod margin;
mod multicol;
mod offset;
mod shadow;
mod shift;
mod style;
mod svg;
mod text;
mod transform;
mod types;
mod woff;

pub use color::Gradient;
pub use font::FontSet;
pub use types::{
    BODY_MARGIN, Background, BlockBox, BorderStyle, BoxShadow, Clip, ContainingBlock, CornerShape,
    Decoration, Glyph, ImageLayer, Layout, LineCap, LineJoin, MAX_CLIP_POINTS, ObjectFit, Outline,
    Rule, SvgShape, TextRun, Transform,
};

pub(crate) use absolute::layout_absolute;
pub(crate) use clip::clip_path;
pub(crate) use corner::corner_shape;
pub(crate) use flow::*;
pub(crate) use image::*;
pub(crate) use length::*;
pub(crate) use margin::*;
pub(crate) use offset::Place;
pub(crate) use shift::{clip_runs, relative_delta, shift, shift_runs};
pub(crate) use style::*;

use std::collections::HashMap;
use zip_base::ViewportSize;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyle, ComputedStyles, PropertyId, StyleSheet};

/// The decoded size of one image resource, in image pixels.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ImageSize {
    /// Width of the image in pixels.
    pub width: u32,
    /// Height of the image in pixels.
    pub height: u32,
}

/// Lays out one document for a viewport.
///
/// The `body` element is a block box. A declared pixel length wins over the
/// user agent default, and an 8 pixel margin insets the box when the cascade
/// declares no margin. Each block child starts below the box before it, inside
/// the content box of its parent, and the first child margin collapses with the
/// body top margin when the body has no border and no top padding.
#[must_use]
pub fn layout_page(document: &Document, viewport: ViewportSize, fonts: &FontSet) -> Layout {
    let image_sizes = HashMap::new();
    layout_page_with_images(document, viewport, fonts, &image_sizes)
}

/// Lays out one document with the sizes of its decoded image resources.
///
/// The map keys are the image URLs as written in the document and its style
/// sheets. An image whose URL is absent keeps no content and no background
/// tile, which is what a load failure paints.
#[must_use]
pub fn layout_page_with_images(
    document: &Document,
    viewport: ViewportSize,
    fonts: &FontSet,
    image_sizes: &HashMap<String, ImageSize>,
) -> Layout {
    if let Some(shapes) = svg::layout_svg_document(document, viewport) {
        return Layout {
            svg: shapes,
            ..Layout::default()
        };
    }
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
    let display = |style: Option<&ComputedStyle<'_>>| {
        style
            .map(|style| style.get(PropertyId::Display).trim().to_ascii_lowercase())
            .unwrap_or_default()
    };
    let html = find_element(document, "html");
    let html_style = html.and_then(|node| styles.get(node));
    if display(body_style) == "none" || display(html_style) == "none" {
        return Layout::default();
    }
    let body_contents = display(body_style) == "contents";
    let viewport_width = viewport.width() as f32;
    let viewport_height = viewport.height() as f32;
    let metrics = horizontal_in(body_style, viewport_width, BODY_MARGIN, Some(viewport));
    let margin_top = body_outer_top_margin(document, body, &styles, viewport_width);
    let body_height = used_height_in(body_style, Some(viewport_height), Some(viewport));

    let collapse_first = metrics.border_top == 0.0 && metrics.padding_top == 0.0;
    // An absolutely positioned descendant places itself against the body
    // padding box when the body is positioned, and against the viewport
    // otherwise.
    let containing = match scheme(body_style) {
        Scheme::Flow => Containing {
            x: 0.0,
            y: 0.0,
            width: viewport_width,
            height: Some(viewport_height),
            owner: ContainingBlock::Viewport,
        },
        Scheme::Relative | Scheme::Absolute => Containing {
            x: metrics.margin_left + metrics.border_left,
            y: margin_top + metrics.border_top,
            width: (metrics.content_width + metrics.padding_left + metrics.padding_right).max(0.0),
            height: None,
            owner: ContainingBlock::Viewport,
        },
    };
    let mut children = Vec::new();
    let content = ContentRect {
        x: metrics.margin_left + metrics.border_left + metrics.padding_left,
        y: margin_top + metrics.border_top + metrics.padding_top,
        width: metrics.content_width,
        height: body_height,
    };
    let mut runs = Vec::new();
    let mut rules = Vec::new();
    let mut image_urls = Vec::new();
    let mut svg_shapes = Vec::new();
    let has_grid = {
        let mut stack = vec![document.root()];
        let mut found = false;
        while let Some(node) = stack.pop() {
            if grid::is_grid(styles.get(node)) {
                found = true;
                break;
            }
            if let Some(current) = document.node(node) {
                stack.extend(current.children().iter().copied());
            }
        }
        found
    };
    let has_multicol = texts.iter().any(|text| {
        let text = text.to_ascii_lowercase();
        text.contains("column-count") || text.contains("column-width") || text.contains("columns:")
    });
    // The inline content of the body follows its block children. A page that
    // mixes the two keeps the text after the blocks, which is exact only when
    // a block starts every content group.
    let (children_height, text_height) = {
        let mut flow = Flow {
            boxes: &mut children,
            runs: &mut runs,
            rules: &mut rules,
            side_borders: !has_grid && !has_multicol,
            defer_absolute: true,
            viewport,
            fonts,
            image_sizes,
            image_urls: &mut image_urls,
            svg: &mut svg_shapes,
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
        let empty = float::Floats::new();
        let text_height = text::layout_inline_in(
            text::InlineContent {
                document,
                styles: &styles,
                node: body,
                x: content.x,
                y: content.y + children_height,
                width: content.width,
                fonts: flow.fonts,
                images: Some(flow.image_sizes),
            },
            containing,
            &empty,
            &empty,
            None,
            &mut flow,
        );
        (children_height, text_height)
    };
    let content_height = body_height.unwrap_or(children_height + text_height);

    let box_width = metrics.content_width + metrics.horizontal_edges();
    let box_height = content_height + metrics.vertical_edges();
    let body_frame = [
        metrics.margin_left,
        margin_top,
        metrics.margin_left + box_width,
        margin_top + box_height,
    ];
    let body_radius = radius(body_style, box_width, box_height);
    let body_shape = corner_shape(body_style);
    let body_background_image = if body_contents {
        None
    } else {
        background_layer(
            body_style,
            crate::image::BackgroundLayer {
                image: PropertyId::BackgroundImage,
                repeat: PropertyId::BackgroundRepeat,
                position: PropertyId::BackgroundPosition,
                size: PropertyId::BackgroundSize,
                clip: PropertyId::BackgroundClip,
                x: metrics.margin_left,
                y: margin_top,
                width: box_width,
                height: box_height,
                frame: body_frame,
                radius: body_radius,
                corner_shape: body_shape,
            },
            image_sizes,
            &mut image_urls,
        )
    };
    let body_background_image2 = if body_contents {
        None
    } else {
        background_layer(
            body_style,
            crate::image::BackgroundLayer {
                image: PropertyId::BackgroundImage2,
                repeat: PropertyId::BackgroundRepeat2,
                position: PropertyId::BackgroundPosition2,
                size: PropertyId::BackgroundSize2,
                clip: PropertyId::BackgroundClip2,
                x: metrics.margin_left,
                y: margin_top,
                width: box_width,
                height: box_height,
                frame: body_frame,
                radius: body_radius,
                corner_shape: body_shape,
            },
            image_sizes,
            &mut image_urls,
        )
    };
    let uniform = uniform_border(body_style);
    let border_width = uniform.map_or(0.0, |(width, _, _)| width);
    let border_color = uniform.map(|(_, color, _)| color);
    let border_style = uniform.map_or(BorderStyle::None, |(_, _, kind)| kind);
    let body_sides = border_sides(body_style);
    let body_side_slot = |index: usize| {
        if uniform.is_some() {
            return None;
        }
        let side = body_sides[index];
        (side.width > 0.0)
            .then(|| side.color.map(|color| (side.width, color)))
            .flatten()
    };
    let body_border_left = body_side_slot(3);
    let body_border_right = body_side_slot(1);
    let body_border_top = body_side_slot(0);
    let body_border_bottom = body_side_slot(2);
    let body_box = BlockBox {
        x: metrics.margin_left,
        y: margin_top,
        width: box_width,
        height: box_height,
        background: if body_contents {
            None
        } else {
            background(body_style)
        },
        border_width,
        border_color,
        border_style,
        border_radius: radius(body_style, box_width, box_height),
        corner_shape: corner_shape(body_style),
        clip_path: clip_path(body_style, box_width, box_height),
        gradient: if body_contents {
            None
        } else {
            gradient(body_style, box_width, box_height)
        },
        gradient2: if body_contents {
            None
        } else {
            gradient2(body_style, box_width, box_height)
        },
        layer: if body_contents {
            None
        } else {
            layer(
                body_style,
                metrics.margin_left,
                margin_top,
                box_width,
                box_height,
            )
        },
        layer2: if body_contents {
            None
        } else {
            layer2(
                body_style,
                metrics.margin_left,
                margin_top,
                box_width,
                box_height,
            )
        },
        background_clip_text: background_clip_text(body_style),
        shadow: shadow::box_shadow(body_style),
        outline: shadow::outline(body_style),
        clip: None,
        clips: clips(body_style),
        clips_y: clips_y(body_style),
        transform: transform(
            body_style,
            Place {
                x: metrics.margin_left,
                y: margin_top,
                width: box_width,
                height: box_height,
                font: body_style.map_or(16.0, font_size_px),
                containing: Some([0.0, 0.0, viewport_width, viewport_height]),
            },
        ),
        z_index: z_index(body_style),
        transformed_ancestor: false,
        containing_block: ContainingBlock::Flow,
        overflow_clip: None,
        border_left: body_border_left,
        border_right: body_border_right,
        border_top: body_border_top,
        border_bottom: body_border_bottom,
        background_image: body_background_image,
        background_image2: body_background_image2,
        content_image: None,
    };

    let root = html.map(|root| {
        html_box(
            styles.get(root),
            viewport,
            body_box,
            image_sizes,
            &mut image_urls,
        )
    });

    // A box whose `overflow` is not `visible` clips its content to its padding
    // box, so the descendants and the runs that lie inside it carry the clip.
    if body_box.clips || body_box.clips_y {
        let left = body_box
            .border_left
            .map_or(body_box.border_width, |(width, _)| width)
            .max(0.0);
        let right = body_box
            .border_right
            .map_or(body_box.border_width, |(width, _)| width)
            .max(0.0);
        let top = body_box
            .border_top
            .map_or(body_box.border_width, |(width, _)| width)
            .max(0.0);
        let bottom = body_box
            .border_bottom
            .map_or(body_box.border_width, |(width, _)| width)
            .max(0.0);
        let area = [
            if body_box.clips {
                body_box.x + left
            } else {
                -1.0e7
            },
            if body_box.clips_y {
                body_box.y + top
            } else {
                -1.0e7
            },
            if body_box.clips {
                body_box.x + body_box.width - right
            } else {
                1.0e7
            },
            if body_box.clips_y {
                body_box.y + body_box.height - bottom
            } else {
                1.0e7
            },
        ];
        clip::restrict(area, None, &mut children, &mut runs);
    }
    clip::apply(&mut children, &mut runs);

    Layout {
        root,
        body: Some(body_box),
        children,
        text: runs,
        rules,
        svg: svg_shapes,
        image_urls,
    }
}

/// Builds the box of the root `html` element.
///
/// The user agent gives the root no margin, so it starts at the viewport
/// origin. Its `height: auto` covers the body box, and its `width: auto` the
/// viewport.
fn html_box(
    style: Option<&ComputedStyle<'_>>,
    viewport: ViewportSize,
    body: BlockBox,
    image_sizes: &HashMap<String, ImageSize>,
    image_urls: &mut Vec<String>,
) -> BlockBox {
    let viewport_width = viewport.width() as f32;
    let viewport_height = viewport.height() as f32;
    let width = length_px_in(style, PropertyId::Width, viewport_width, Some(viewport))
        .unwrap_or(viewport_width);
    let height = used_height_in(style, Some(viewport_height), Some(viewport))
        .unwrap_or((body.y + body.height).max(0.0));
    let uniform = uniform_border(style);
    let (border_width, border_color) =
        uniform.map_or((0.0, None), |(width, color, _)| (width, Some(color)));
    let frame = [0.0, 0.0, width, height];
    let box_radius = radius(style, width, height);
    let shape = corner_shape(style);
    let background_image = background_layer(
        style,
        crate::image::BackgroundLayer {
            image: PropertyId::BackgroundImage,
            repeat: PropertyId::BackgroundRepeat,
            position: PropertyId::BackgroundPosition,
            size: PropertyId::BackgroundSize,
            clip: PropertyId::BackgroundClip,
            x: 0.0,
            y: 0.0,
            width,
            height,
            frame,
            radius: box_radius,
            corner_shape: shape,
        },
        image_sizes,
        image_urls,
    );
    let background_image2 = background_layer(
        style,
        crate::image::BackgroundLayer {
            image: PropertyId::BackgroundImage2,
            repeat: PropertyId::BackgroundRepeat2,
            position: PropertyId::BackgroundPosition2,
            size: PropertyId::BackgroundSize2,
            clip: PropertyId::BackgroundClip2,
            x: 0.0,
            y: 0.0,
            width,
            height,
            frame,
            radius: box_radius,
            corner_shape: shape,
        },
        image_sizes,
        image_urls,
    );
    BlockBox {
        x: 0.0,
        y: 0.0,
        width,
        height,
        background: background(style),
        border_width,
        border_color,
        border_style: border_kind(style),
        border_radius: box_radius,
        corner_shape: corner_shape(style),
        clip_path: clip_path(style, width, height),
        gradient: gradient(style, width, height),
        gradient2: gradient2(style, width, height),
        layer: layer(style, 0.0, 0.0, width, height),
        layer2: layer2(style, 0.0, 0.0, width, height),
        background_clip_text: background_clip_text(style),
        shadow: shadow::box_shadow(style),
        outline: shadow::outline(style),
        clip: None,
        clips: clips(style),
        clips_y: clips_y(style),
        transform: transform(
            style,
            Place {
                x: 0.0,
                y: 0.0,
                width,
                height,
                font: style.map_or(16.0, font_size_px),
                containing: Some([0.0, 0.0, viewport_width, viewport_height]),
            },
        ),
        z_index: z_index(style),
        transformed_ancestor: false,
        containing_block: ContainingBlock::Flow,
        overflow_clip: None,
        border_left: None,
        border_right: None,
        border_top: None,
        border_bottom: None,
        background_image,
        background_image2,
        content_image: None,
    }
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
