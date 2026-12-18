//! Painting of layout boxes into pixels.
//!
//! The painter reads a [`Layout`] from `zip-layout` and writes an image. It
//! needs no document, no cascade and no page: a box carries its geometry, its
//! background, its border, its corner radius and its gradient. That keeps the
//! paint step testable on its own.
//!
//! Composite steps that paint styles, images and a real font, and the display
//! list that orders them, arrive with later milestones. This slice paints the
//! background, the background gradient, the border and the text of each box,
//! with the corner radius of the box clipping the three box layers. The text is
//! Ahem, the test font of WPT, whose glyphs are filled squares.
//!
//! What layout fills decides what a box paints: a zero radius is square, no
//! gradient keeps the color, and a border style of `none` paints nothing. A
//! border style the painter does not draw yet, such as `double` or `inset`,
//! paints solid.

#![forbid(unsafe_code)]

mod asset;
mod border;
mod clip;
mod corner;
mod decode;
mod decor;
mod font;
mod gap;
mod gradient;
mod image;
mod outline;
mod rect;
mod shadow;
mod svg;
mod text;
mod tile;
mod transform;

pub use decode::decode_image;
pub use image::RgbaImage;

use rect::Rect;
use std::collections::HashMap;
use zip_base::ViewportSize;
use zip_layout::{FontSet, Layout};

/// Paints one laid-out page into a new canvas.
///
/// The canvas is white, then takes the background of the root box over the
/// whole canvas, or the body background when the root box has none, which is
/// what CSS propagates. Each box then paints its background color, its
/// gradient, linear or radial, and its border frame, in that order, in
/// `border_width` pixels, and a translucent color blends over what is below
/// it.
///
/// A corner radius clips the background, the gradient and the border of its
/// box. A `dashed` or a `dotted` border paints its pattern along each side; a
/// solid one fills its four bands. The text runs of the page paint last, after
/// every box: Ahem, the test font, draws each glyph as a filled square. Images
/// are not painted. Returns `None` when the viewport has a zero side or the
/// buffer does not fit in memory.
#[must_use]
pub fn paint(layout: &Layout, viewport: ViewportSize, fonts: &FontSet) -> Option<RgbaImage> {
    let images = HashMap::new();
    paint_with_assets(
        layout,
        viewport,
        fonts,
        &asset::Assets {
            urls: layout.image_urls(),
            images: &images,
        },
    )
}

/// Paints the shapes of one SVG document onto a transparent canvas.
///
/// Unlike [`paint`], the canvas starts transparent, so an SVG image used as a
/// resource keeps its empty background and blends over what is behind it.
#[must_use]
pub fn paint_svg_image(layout: &Layout, viewport: ViewportSize) -> Option<RgbaImage> {
    let mut image = RgbaImage::new(viewport.width(), viewport.height())?;
    svg::paint(&mut image, layout.svg_shapes());
    Some(image)
}

/// Paints one laid-out page with its decoded image resources.
///
/// `images` maps each URL that the layout names to its decoded RGBA canvas.
/// A URL that is absent paints nothing, which is what a failed image load
/// does. The rest of the painting is the same as [`paint`].
#[must_use]
pub fn paint_with_images(
    layout: &Layout,
    viewport: ViewportSize,
    fonts: &FontSet,
    images: &HashMap<String, RgbaImage>,
) -> Option<RgbaImage> {
    paint_with_assets(
        layout,
        viewport,
        fonts,
        &asset::Assets {
            urls: layout.image_urls(),
            images,
        },
    )
}

/// Paints one laid-out page with the decoded images in `assets`.
fn paint_with_assets(
    layout: &Layout,
    viewport: ViewportSize,
    fonts: &FontSet,
    assets: &asset::Assets<'_>,
) -> Option<RgbaImage> {
    let mut image = RgbaImage::filled(viewport.width(), viewport.height(), RgbaImage::WHITE)?;

    let canvas = Rect {
        x: 0,
        y: 0,
        width: image.width(),
        height: image.height(),
    };

    // A `clip-path` on the root element masks the canvas background and every
    // descendant.
    let root_mask = layout
        .root()
        .filter(|root| root.clip_path.is_some())
        .and_then(|root| clip::Polygon::of(&root));
    let canvas_saved = root_mask.as_ref().map(|_| clip::save(&image, canvas));

    // CSS paints the background of the root element over the whole canvas.
    // With no root background, the body one reaches the canvas, and the body
    // box does not paint it a second time. The color and the gradient of the
    // same box propagate together.
    let root_background = visible(
        layout
            .root()
            .filter(|root| !root.background_clip_text)
            .and_then(|root| root.background),
    );
    let body_background = visible(
        layout
            .body()
            .filter(|body| !body.background_clip_text)
            .and_then(|body| body.background),
    );
    if let Some(background) = root_background.or(body_background) {
        rect::paint(&mut image, canvas, background);
    }
    let root_gradient = layout
        .root()
        .filter(|root| !root.background_clip_text)
        .and_then(|root| root.gradient.map(|image| (image, root)));
    let body_gradient = layout
        .body()
        .filter(|body| !body.background_clip_text)
        .and_then(|body| body.gradient.map(|image| (image, body)));
    if let Some((gradient, source)) = root_gradient.or(body_gradient) {
        gradient::paint_canvas(&mut image, canvas, Rect::of_box(&source), &gradient);
    }
    let root_image = layout
        .root()
        .filter(|root| !root.background_clip_text)
        .and_then(|root| root.background_image);
    let body_image = layout
        .body()
        .filter(|body| !body.background_clip_text)
        .and_then(|body| body.background_image);
    if let Some(layer) = root_image.or(body_image) {
        asset::paint_canvas(&mut image, &layer, canvas, assets);
    }
    if let (Some(mask), Some(saved)) = (&root_mask, canvas_saved) {
        clip::restore(&mut image, canvas, mask, &saved);
    }

    // Ancestors in paint order, so a descendant meets the `clip-path` of every
    // box that holds it.
    let mut ancestors: Vec<zip_layout::BlockBox> = Vec::new();
    if let Some(root) = layout.root() {
        ancestors.push(root);
    }
    if let Some(body) = layout.body() {
        let masks = ancestor_masks(&ancestors, &body);
        if root_background.is_some() || body.background_clip_text {
            paint_box_masked(&mut image, &body, &masks, assets);
        } else {
            // The body background reached the canvas, so its box does not paint a
            // second time; its shadow still belongs to the page.
            paint_shadow(&mut image, &body);
        }
        ancestors.push(body);
    }
    if let Some(root) = layout.root() {
        // The root background reached the canvas too, so only its shadow paints.
        paint_shadow(&mut image, &root);
    }
    let children = layout.children();
    // A box in a positive layer paints above the normal flow. Its descendants
    // share the layer, so its whole stacking context moves together.
    let mut raised = Vec::new();
    let mut recessed = Vec::new();
    let mut in_flow = Vec::new();
    for child in children {
        let masks = ancestor_masks(&ancestors, child);
        if child.z_index > 0 {
            raised.push((*child, masks));
        } else if child.z_index < 0 {
            recessed.push((*child, masks));
        } else {
            in_flow.push((*child, masks));
        }
        ancestors.push(*child);
    }
    let mut boxes = Vec::new();
    if let Some(body) = layout.body() {
        boxes.push(body);
    }
    boxes.extend_from_slice(children);
    let runs = transform::runs(layout.text(), &boxes);
    let (negative, non_negative): (Vec<_>, Vec<_>) =
        runs.iter().copied().partition(|run| run.z_index < 0);
    let (normal, mut positive): (Vec<_>, Vec<_>) =
        non_negative.into_iter().partition(|run| run.z_index <= 0);
    // A negative `z-index` paints its boxes and text before the normal flow,
    // so a red reference layer behind a green page stays hidden. Boxes with
    // the same layer keep document order.
    for (block, masks) in &recessed {
        paint_box_masked(&mut image, block, masks, assets);
    }
    paint_text(&mut image, &negative, &boxes, layout.root(), fonts);
    for (block, masks) in &in_flow {
        paint_box_masked(&mut image, block, masks, assets);
    }
    paint_clip_text(&mut image, &runs, &boxes, layout.root(), assets);
    paint_text(&mut image, &normal, &boxes, layout.root(), fonts);
    // Stable sorting keeps document order for boxes with the same layer.
    raised.sort_by_key(|(block, _)| block.z_index);
    positive.sort_by_key(|run| run.z_index);
    let mut box_index = 0;
    let mut run_index = 0;
    while box_index < raised.len() || run_index < positive.len() {
        let next_z = match (raised.get(box_index), positive.get(run_index)) {
            (Some((block, _)), Some(run)) => block.z_index.min(run.z_index),
            (Some((block, _)), None) => block.z_index,
            (None, Some(run)) => run.z_index,
            (None, None) => break,
        };
        while box_index < raised.len() && raised[box_index].0.z_index == next_z {
            let (block, masks) = &raised[box_index];
            paint_box_masked(&mut image, block, masks, assets);
            box_index += 1;
        }
        let start = run_index;
        while run_index < positive.len() && positive[run_index].z_index == next_z {
            run_index += 1;
        }
        if start < run_index {
            paint_text(
                &mut image,
                &positive[start..run_index],
                &boxes,
                layout.root(),
                fonts,
            );
        }
    }
    gap::paint(&mut image, layout);
    svg::paint(&mut image, layout.svg_shapes());
    Some(image)
}

/// Paints the background of each `background-clip: text` box under the glyphs
/// of the runs it holds.
///
/// The background paints into a temporary canvas, then only the pixels of the
/// runs inside the box copy onto the page. That keeps gradients in the box
/// geometry and clips each line to its glyphs.
fn paint_clip_text(
    image: &mut RgbaImage,
    runs: &[zip_layout::TextRun],
    boxes: &[zip_layout::BlockBox],
    root: Option<zip_layout::BlockBox>,
    assets: &asset::Assets<'_>,
) {
    let mut clip_boxes = Vec::new();
    if let Some(root) = root
        && root.background_clip_text
    {
        clip_boxes.push(root);
    }
    clip_boxes.extend(
        boxes
            .iter()
            .copied()
            .filter(|block| block.background_clip_text),
    );
    for block in clip_boxes {
        if block.background.is_none()
            && block.gradient.is_none()
            && block.gradient2.is_none()
            && block.background_image.is_none()
            && block.background_image2.is_none()
        {
            continue;
        }
        let holds_run = |run: &zip_layout::TextRun| {
            let x = run.x + run.width / 2.0;
            let y = run.y + run.height / 2.0;
            x >= block.x
                && y >= block.y
                && x <= block.x + block.width
                && y <= block.y + block.height
        };
        if !runs.iter().any(&holds_run) {
            continue;
        }
        let Some(mut layer_image) = RgbaImage::new(image.width(), image.height()) else {
            continue;
        };
        let frame = Rect::of_box(&block);
        let radius = frame.radius(block.border_radius);
        paint_background(&mut layer_image, &block, frame, radius, assets);
        for run in runs.iter().filter(|run| holds_run(run)) {
            let area = Rect {
                x: run.x.round() as i32,
                y: run.y.round() as i32,
                width: run.width.max(0.0).round() as u32,
                height: run.height.max(0.0).round() as u32,
            }
            .clip(run.clip)
            .clip(block.clip);
            if area.is_empty() {
                continue;
            }
            for y in area.y..area.y + area.height as i32 {
                for x in area.x..area.x + area.width as i32 {
                    if x < 0 || y < 0 {
                        continue;
                    }
                    let offset = ((y as u32 * layer_image.width() + x as u32) * 4) as usize;
                    let Some(pixel) = layer_image.pixels().get(offset..offset + 4) else {
                        continue;
                    };
                    if pixel[3] == 0 {
                        continue;
                    }
                    image.set_pixel(x as u32, y as u32, [pixel[0], pixel[1], pixel[2], pixel[3]]);
                }
            }
        }
    }
}

/// Paints text runs, with the `clip-path` of every box that holds them.
fn paint_text(
    image: &mut RgbaImage,
    runs: &[zip_layout::TextRun],
    boxes: &[zip_layout::BlockBox],
    root: Option<zip_layout::BlockBox>,
    fonts: &FontSet,
) {
    // A `clip-path` of a box masks its text too. Save the pixels of each masked
    // box that holds a run before the text paints, then put back what the shape
    // rejects.
    let mut text_masks = Vec::new();
    let mut masked_boxes: Vec<zip_layout::BlockBox> = Vec::new();
    if let Some(root) = root {
        masked_boxes.push(root);
    }
    masked_boxes.extend_from_slice(boxes);
    for block in &masked_boxes {
        if block.clip_path.is_none() || block.transform.is_some() {
            continue;
        }
        let area = Rect::of_box(block).clip(block.clip);
        if area.is_empty() {
            continue;
        }
        let centre = |run: &zip_layout::TextRun| {
            let x = run.x + run.width / 2.0;
            let y = run.y + run.height / 2.0;
            x >= block.x
                && y >= block.y
                && x <= block.x + block.width
                && y <= block.y + block.height
        };
        if !runs.iter().any(centre) {
            continue;
        }
        let Some(polygon) = clip::Polygon::of(block) else {
            continue;
        };
        let saved = clip::save(image, area);
        text_masks.push((area, polygon, saved));
    }
    text::paint(image, runs, fonts);
    for (area, polygon, saved) in &text_masks {
        clip::restore(image, *area, polygon, saved);
    }
}

/// Returns the `clip-path` masks of every ancestor that holds `block`.
fn ancestor_masks(
    ancestors: &[zip_layout::BlockBox],
    block: &zip_layout::BlockBox,
) -> Vec<clip::Polygon> {
    let mut masks = Vec::new();
    for ancestor in ancestors {
        if !holds(ancestor, block) {
            continue;
        }
        if ancestor.clip_path.is_some()
            && let Some(mask) = clip::Polygon::of(ancestor)
        {
            masks.push(mask);
        }
        if (ancestor.clips || ancestor.clips_y)
            && let Some(mask) = clip::Polygon::rounded(ancestor)
        {
            masks.push(mask);
        }
    }
    masks
}

/// Reports whether a point of a box lies in the border box of an ancestor.
///
/// The boxes of the page are flat, so ancestry is taken from geometry, as the
/// overflow clip does: the top left corner or the centre of the box must lie
/// in the ancestor.
fn holds(ancestor: &zip_layout::BlockBox, block: &zip_layout::BlockBox) -> bool {
    let points = [
        (block.x, block.y),
        (block.x + block.width / 2.0, block.y + block.height / 2.0),
    ];
    points.iter().any(|&(x, y)| {
        x >= ancestor.x - 0.5
            && y >= ancestor.y - 0.5
            && x <= ancestor.x + ancestor.width + 0.5
            && y <= ancestor.y + ancestor.height + 0.5
    })
}

/// Paints one box, then puts back the pixels its ancestor masks reject.
fn paint_box_masked(
    image: &mut RgbaImage,
    block: &zip_layout::BlockBox,
    masks: &[clip::Polygon],
    assets: &asset::Assets<'_>,
) {
    if masks.is_empty() {
        paint_box(image, block, assets);
        return;
    }
    let frame = Rect::of_box(block).clip(block.clip);
    if frame.is_empty() {
        return;
    }
    let mut area = clip::region(block, frame);
    if let Some(matrix) = block.transform {
        if let Some(mapped) = transform::mapped(frame, &matrix) {
            area = union(area, mapped);
        } else if let Some(bounds) = transform::bounds(frame, &matrix) {
            area = union(area, bounds);
        }
    }
    let saved = clip::save(image, area);
    paint_box(image, block, assets);
    clip::restore_masks(image, area, masks, &saved);
}

/// Returns the smallest rectangle that holds both `first` and `second`.
fn union(first: Rect, second: Rect) -> Rect {
    let left = first.x.min(second.x);
    let top = first.y.min(second.y);
    let right = (first.x + first.width as i32).max(second.x + second.width as i32);
    let bottom = (first.y + first.height as i32).max(second.y + second.height as i32);
    Rect {
        x: left,
        y: top,
        width: (right - left).max(0) as u32,
        height: (bottom - top).max(0) as u32,
    }
}

/// Returns the color when it paints something, so a transparent one is absent.
fn visible(color: Option<[u8; 4]>) -> Option<[u8; 4]> {
    color.filter(|color| color[3] > 0)
}

/// Paints one block box: its background, its gradient, then its border.
///
/// A transparent background paints nothing, so what is below shows through. The
/// initial value of `background-color` is transparent. The background and the
/// gradient cover the whole border box, which is what `background-clip:
/// border-box` means, and the border frame paints over them.
fn paint_box(image: &mut RgbaImage, block: &zip_layout::BlockBox, assets: &asset::Assets<'_>) {
    // A box inside a clipping ancestor paints only the part of itself that the
    // clip keeps; a box that clips its own content is not clipped by itself.
    let bounds = Rect::of_box(block);
    let frame = bounds.clip(block.clip);
    if frame.is_empty() && block.outline.is_none() && block.shadow.is_none() {
        return;
    }
    if let Some(matrix) = block.transform {
        match transform::mapped(bounds, &matrix).map(|mapped| mapped.clip(block.clip)) {
            Some(mapped) if !mapped.is_empty() => {
                let mut scaled = *block;
                let factor = matrix.a.abs().min(matrix.d.abs());
                scaled.border_width *= factor;
                scaled.border_radius *= factor;
                scaled.clip = None;
                paint_layers(image, &scaled, mapped, assets);
            }
            Some(_) => {}
            None => transform::paint(image, block, frame, &matrix),
        }
        return;
    }
    paint_layers(image, block, frame, assets);
}

/// Paints the background, the gradient, the border and the outline of a box in
/// the rectangle it occupies.
fn paint_layers(
    image: &mut RgbaImage,
    block: &zip_layout::BlockBox,
    frame: Rect,
    assets: &asset::Assets<'_>,
) {
    let radius = frame.radius(block.border_radius);
    // A `clip-path` keeps the layers of this box inside its polygon: the pixels
    // of the frame are saved first, and the ones the path rejects come back
    // after the box paints. A shadow or an outline that reaches past the frame
    // is not masked.
    let mask = clip::Polygon::of(block);
    let mask_area = if mask.is_some() {
        clip::region(block, frame)
    } else {
        frame
    };
    let saved = mask.as_ref().map(|_| clip::save(image, mask_area));

    if let Some(shadow) = block.shadow {
        shadow::paint(image, frame, radius, &shadow, block.corner_shape);
    }
    if !block.background_clip_text {
        paint_background(image, block, frame, radius, assets);
    }
    if let Some(layer) = block.content_image {
        asset::paint(image, &layer, assets, Some(frame));
    }
    if let Some(color) = visible(block.border_color) {
        border::paint(
            image,
            frame,
            block.border_width,
            color,
            block.border_style,
            radius,
            block.corner_shape,
        );
    }
    paint_side_border(image, frame, block.border_left, true);
    paint_side_border(image, frame, block.border_right, false);
    paint_horizontal_border(image, frame, block.border_top, true);
    paint_horizontal_border(image, frame, block.border_bottom, false);
    if let Some(outline) = block.outline {
        outline::paint(image, frame, &outline);
    }
    if let (Some(polygon), Some(saved)) = (&mask, saved) {
        clip::restore(image, mask_area, polygon, &saved);
    }
}

/// Paints a horizontal side border band at the top or bottom edge of a box.
fn paint_horizontal_border(
    image: &mut RgbaImage,
    frame: Rect,
    border: Option<(f32, [u8; 4])>,
    top: bool,
) {
    let Some((width, color)) = border else {
        return;
    };
    if color[3] == 0 {
        return;
    }
    let band = width.max(0.0).round().min(frame.height as f32) as u32;
    if band == 0 {
        return;
    }
    let y = if top {
        frame.y
    } else {
        frame.y + (frame.height - band) as i32
    };
    crate::rect::paint(
        image,
        Rect {
            y,
            height: band,
            ..frame
        },
        color,
    );
}

/// Paints a vertical side border band at the left or right edge of a box.
fn paint_side_border(
    image: &mut RgbaImage,
    frame: Rect,
    border: Option<(f32, [u8; 4])>,
    left: bool,
) {
    let Some((width, color)) = border else {
        return;
    };
    if color[3] == 0 {
        return;
    }
    let band = width.max(0.0).round().min(frame.width as f32) as u32;
    if band == 0 {
        return;
    }
    let x = if left {
        frame.x
    } else {
        frame.x + (frame.width - band) as i32
    };
    crate::rect::paint(
        image,
        Rect {
            x,
            width: band,
            ..frame
        },
        color,
    );
}

/// Paints the background color and the gradient of a box into `frame`.
fn paint_background(
    image: &mut RgbaImage,
    block: &zip_layout::BlockBox,
    frame: Rect,
    radius: f32,
    assets: &asset::Assets<'_>,
) {
    if let Some(background) = visible(block.background) {
        rect::fill_shaped(image, frame, frame, background, radius, block.corner_shape);
    }
    let bounds = Rect::of_box(block);
    if let Some(gradient) = block.gradient2 {
        match block.layer2 {
            Some(layer) => tile::paint(image, &layer, &gradient),
            None => gradient::paint_in(image, frame, bounds, &gradient, radius, block.corner_shape),
        }
    }
    if let Some(gradient) = block.gradient {
        // A layer repeats one tile across the area `background-clip` keeps; a
        // box with no layer paints its gradient once over the border box.
        match block.layer {
            Some(layer) => tile::paint(image, &layer, &gradient),
            None => gradient::paint_in(image, frame, bounds, &gradient, radius, block.corner_shape),
        }
    }
    if let Some(layer) = block.background_image2 {
        asset::paint(image, &layer, assets, Some(frame));
    }
    if let Some(layer) = block.background_image {
        asset::paint(image, &layer, assets, Some(frame));
    }
}

/// Paints only the shadow of one box, for a box whose background reached the
/// canvas and therefore does not paint itself.
fn paint_shadow(image: &mut RgbaImage, block: &zip_layout::BlockBox) {
    let frame = Rect::of_box(block).clip(block.clip);
    if let Some(shadow) = block.shadow {
        shadow::paint(
            image,
            frame,
            frame.radius(block.border_radius),
            &shadow,
            block.corner_shape,
        );
    }
}
