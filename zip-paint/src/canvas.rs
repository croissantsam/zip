//! The painting of one page canvas: its background, its boxes and their
//! text, in layer order.

use super::box_layers::{paint_box, paint_shadow};
use super::clip_text::{paint_clip_text, paint_text};
use crate::RgbaImage;
use crate::asset;
use crate::rect::{self, Rect};
use crate::{clip, gap, gradient, svg, transform};
use zip_base::ViewportSize;
use zip_layout::{FontSet, Layout};

/// Paints one laid-out page with the decoded images in `assets`.
pub(super) fn paint_with_assets(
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
pub(super) fn visible(color: Option<[u8; 4]>) -> Option<[u8; 4]> {
    color.filter(|color| color[3] > 0)
}
