//! Image resources in layout: background tiles and replaced `img` content.
//!
//! The layout keeps only image URLs and geometry. The decoded pixels stay in
//! the painter, and the size of each decoded resource comes from the host in a
//! map keyed by the URL as written in the document.

use crate::*;
use std::collections::HashMap;
use zip_style::{ComputedStyle, PropertyId};

/// Reads the URL of one layer of an image property list.
///
/// Only a `url()` layer is read here; a gradient layer returns `None` and is
/// painted by the gradient path. `layer` is the zero-based index among the
/// top-level comma separated layers.
pub(crate) fn layer_url(value: &str, layer: usize) -> Option<(String, Vec<(String, String)>)> {
    let mut depth = 0_i32;
    let mut quote: Option<char> = None;
    let mut start = 0_usize;
    let mut index = 0_usize;
    let mut found = None;
    for (offset, character) in value.char_indices() {
        if let Some(open) = quote {
            if character == open {
                quote = None;
            }
            continue;
        }
        match character {
            '\'' | '"' => quote = Some(character),
            '(' => depth += 1,
            ')' => depth -= 1,
            ',' if depth == 0 => {
                if index == layer {
                    found = value.get(start..offset);
                    break;
                }
                index += 1;
                start = offset + 1;
            }
            _ => {}
        }
    }
    if found.is_none() && index == layer {
        found = value.get(start..);
    }
    let part = found?.trim();
    let lower = part.to_ascii_lowercase();
    let open = lower.find("url(")?;
    if open != 0 {
        return None;
    }
    let rest = part.get(4..)?;
    let trimmed = rest.trim_start();
    if let Some(quote) = trimmed.chars().next().filter(|c| *c == '\'' || *c == '"') {
        let inner = trimmed.get(1..)?;
        let close = inner.find(quote)?;
        let url = inner.get(..close)?.trim();
        if url.is_empty() {
            return None;
        }
        let after = inner.get(close + 1..)?.trim();
        let modifiers = after.strip_suffix(')').unwrap_or(after).trim();
        return Some((url.to_owned(), modifier_params(modifiers)));
    }
    let close = trimmed.rfind(')')?;
    let url = trimmed.get(..close)?.trim();
    (!url.is_empty()).then(|| (url.to_owned(), Vec::new()))
}

/// Reads `param(...)` link parameter functions from one text.
fn parse_params_text(text: &str) -> Vec<(String, Option<String>, String)> {
    let lower = text.to_ascii_lowercase();
    let mut params = Vec::new();
    let mut start = 0;
    while let Some(offset) = lower.get(start..).and_then(|rest| rest.find("param(")) {
        let open = start + offset + 5;
        let Some(close) = matching_paren(text, open) else {
            break;
        };
        let inner = text.get(open + 1..close).unwrap_or("").trim();
        if let Some(entry) = parse_param_inner(inner) {
            params.push(entry);
        }
        start = close + 1;
    }
    params
}

/// Reads the name, optional type and value of one `param(...)` body.
fn parse_param_inner(inner: &str) -> Option<(String, Option<String>, String)> {
    let split = inner.find(':')?;
    let head = inner.get(..split)?.trim();
    let value = inner.get(split + 1..)?.trim();
    let mut words = head.split_whitespace();
    let name = words.next()?;
    if !name.starts_with("--") || name.len() <= 2 || value.is_empty() {
        return None;
    }
    let typed = words.collect::<Vec<_>>().join(" ");
    let typed = (!typed.is_empty()).then_some(typed);
    Some((name.to_owned(), typed, value.to_owned()))
}

/// Returns the index of the matching `)` for the `(` at `open`.
fn matching_paren(text: &str, open: usize) -> Option<usize> {
    let mut depth = 0_i32;
    let mut quote: Option<char> = None;
    for (offset, character) in text.get(open..)?.char_indices() {
        if let Some(active) = quote {
            if character == active {
                quote = None;
            }
            continue;
        }
        match character {
            '\'' | '"' => quote = Some(character),
            '(' => depth += 1,
            ')' => {
                depth -= 1;
                if depth == 0 {
                    return Some(open + offset);
                }
            }
            _ => {}
        }
    }
    None
}

/// Reports whether a URL names an SVG image resource.
fn is_svg_url(url: &str) -> bool {
    let path = url.split(['?', '#']).next().unwrap_or(url).trim();
    let lower = path.to_ascii_lowercase();
    lower.ends_with(".svg") || lower.starts_with("data:image/svg+xml")
}

/// Validates and resolves one typed parameter for one linking style.
fn resolve_typed(style: &ComputedStyle<'_>, typed: Option<&str>, value: &str) -> Option<String> {
    let Some(typed) = typed else {
        return Some(value.to_owned());
    };
    if !typed.eq_ignore_ascii_case("<color>") {
        return Some(value.to_owned());
    }
    if !zip_style::is_color(value) {
        return None;
    }
    if value.eq_ignore_ascii_case("currentcolor") {
        let resolved = style.get(PropertyId::Color).trim();
        if !resolved.is_empty() {
            return Some(resolved.to_owned());
        }
    }
    Some(value.to_owned())
}

/// Resolves the valid link parameters of one style for an SVG resource.
fn style_params(style: Option<&ComputedStyle<'_>>) -> Vec<(String, String)> {
    let Some(style) = style else {
        return Vec::new();
    };
    let value = style.get(PropertyId::LinkParameters).trim();
    if value.is_empty() || value.eq_ignore_ascii_case("none") {
        return Vec::new();
    }
    let mut params: Vec<(String, String)> = Vec::new();
    for (name, typed, raw) in parse_params_text(value) {
        let Some(resolved) = resolve_typed(style, typed.as_deref(), &raw) else {
            continue;
        };
        params.retain(|(existing, _)| existing != &name);
        params.push((name, resolved));
    }
    params
}

/// Converts URL function modifiers into untyped parameters.
fn modifier_params(text: &str) -> Vec<(String, String)> {
    let mut params: Vec<(String, String)> = Vec::new();
    for (name, typed, raw) in parse_params_text(text) {
        if typed.is_some() && !resolve_typed_dummy(typed.as_deref(), &raw) {
            continue;
        }
        params.retain(|(existing, _)| existing != &name);
        params.push((name, raw));
    }
    params
}

/// Reports whether a typed modifier value is valid without a linking style.
fn resolve_typed_dummy(typed: Option<&str>, value: &str) -> bool {
    match typed {
        Some(typed) if typed.eq_ignore_ascii_case("<color>") => zip_style::is_color(value),
        _ => true,
    }
}

/// Adds link parameter functions from the style and URL modifiers to one
/// SVG URL, leaving parameters already in the URL fragment in front.
pub(crate) fn augment_svg_url(
    style: Option<&ComputedStyle<'_>>,
    url: &str,
    modifiers: &[(String, String)],
) -> String {
    if !is_svg_url(url) {
        return url.to_owned();
    }
    let existing_directive = url
        .split_once(":~:")
        .map(|(_, directive)| directive)
        .unwrap_or("");
    let mut existing_names = Vec::new();
    for part in existing_directive.split('&') {
        let part = part.trim();
        if let Some(inner) = part.strip_prefix("param(") {
            let inner = inner.strip_suffix(')').unwrap_or(inner);
            if let Some(head) = inner.split(':').next()
                && let Some(name) = head.split_whitespace().next()
            {
                existing_names.push(name.to_owned());
            }
        }
    }
    let modifier_names: Vec<String> = modifiers.iter().map(|(name, _)| name.clone()).collect();
    let mut params = style_params(style);
    params.retain(|(name, _)| !existing_names.contains(name) && !modifier_names.contains(name));
    for (name, value) in modifiers {
        params.retain(|(existing, _)| existing != name);
        params.push((name.clone(), value.clone()));
    }
    if params.is_empty() {
        return url.to_owned();
    }
    let directive = params
        .iter()
        .map(|(name, value)| format!("param({name}: {value})"))
        .collect::<Vec<_>>()
        .join("&");
    if url.contains(":~:") {
        if url.ends_with('&') || url.ends_with(":~:") {
            format!("{url}{directive}")
        } else {
            format!("{url}&{directive}")
        }
    } else {
        format!("{url}#:~:{directive}")
    }
}

/// Registers one URL in the layout URL list and returns its index.
fn register_url(url: String, urls: &mut Vec<String>) -> u32 {
    if let Some(index) = urls.iter().position(|existing| existing == &url) {
        return index as u32;
    }
    urls.push(url);
    (urls.len().saturating_sub(1)) as u32
}

/// The property slots and box geometry of one background image layer.
pub(crate) struct BackgroundLayer {
    /// Property that names the image.
    pub(crate) image: PropertyId,
    /// Property that names the repeat mode.
    pub(crate) repeat: PropertyId,
    /// Property that names the position.
    pub(crate) position: PropertyId,
    /// Property that names the size.
    pub(crate) size: PropertyId,
    /// Property that names the clip area.
    pub(crate) clip: PropertyId,
    /// Left edge of the box.
    pub(crate) x: f32,
    /// Top edge of the box.
    pub(crate) y: f32,
    /// Width of the box.
    pub(crate) width: f32,
    /// Height of the box.
    pub(crate) height: f32,
    /// Frame of the box, as left, top, right, bottom.
    pub(crate) frame: [f32; 4],
    /// Corner radius of the box.
    pub(crate) radius: f32,
    /// Shape of the corners of the box.
    pub(crate) corner_shape: CornerShape,
}

/// Reads one background image layer of a box.
pub(crate) fn background_layer(
    style: Option<&ComputedStyle<'_>>,
    layer: BackgroundLayer,
    image_sizes: &HashMap<String, ImageSize>,
    image_urls: &mut Vec<String>,
) -> Option<ImageLayer> {
    let BackgroundLayer {
        image,
        repeat,
        position,
        size,
        clip,
        x,
        y,
        width,
        height,
        frame,
        radius,
        corner_shape,
    } = layer;
    let style = style?;
    let (url, modifiers) = layer_url(style.get(image), 0)?;
    let intrinsic = image_sizes.get(&url)?;
    if intrinsic.width == 0 || intrinsic.height == 0 {
        return None;
    }
    let url = augment_svg_url(Some(style), &url, &modifiers);
    let resource = register_url(url, image_urls);
    let font = font_size_px(style);
    let (border, _) = border(Some(style));
    let repeat = style.get(repeat).trim();
    let position = style.get(position).trim();
    let size = style.get(size).trim();
    let clip = style.get(clip).trim();
    let area = clip_area(style, x, y, width, height, border, clip);
    let area_width = (area[2] - area[0]).max(0.0);
    let area_height = (area[3] - area[1]).max(0.0);
    let (tile_width, tile_height) = image_tile_size(
        intrinsic.width as f32,
        intrinsic.height as f32,
        size,
        area_width,
        area_height,
        font,
    );
    let (across, down) = tile_offset(
        position,
        area_width - tile_width,
        area_height - tile_height,
        font,
    );
    let (repeat_x, repeat_y) = repeat_axes(repeat);
    Some(ImageLayer {
        resource,
        x: area[0] + across,
        y: area[1] + down,
        width: tile_width,
        height: tile_height,
        repeat_x,
        repeat_y,
        clip: area,
        frame,
        radius,
        corner_shape,
    })
}

/// Returns the tile size of a background image from `background-size`.
fn image_tile_size(
    image_width: f32,
    image_height: f32,
    size: &str,
    area_width: f32,
    area_height: f32,
    font: f32,
) -> (f32, f32) {
    let words: Vec<&str> = size.split_whitespace().collect();
    let first = words.first().copied().unwrap_or("auto");
    let second = words.get(1).copied().unwrap_or("auto");
    if first.eq_ignore_ascii_case("cover") || first.eq_ignore_ascii_case("contain") {
        let across = area_width / image_width.max(1.0);
        let down = area_height / image_height.max(1.0);
        let scale = if first.eq_ignore_ascii_case("cover") {
            across.max(down)
        } else {
            across.min(down)
        };
        return (
            (image_width * scale).max(0.0),
            (image_height * scale).max(0.0),
        );
    }
    let width = image_extent(first, area_width, font);
    let height = image_extent(second, area_height, font);
    match (width, height) {
        (None, None) => (image_width, image_height),
        (Some(width), None) => (width, width * image_height / image_width.max(1.0)),
        (None, Some(height)) => (height * image_width / image_height.max(1.0), height),
        (Some(width), Some(height)) => (width, height),
    }
}

/// Reads one side of `background-size`; `None` is `auto`.
fn image_extent(word: &str, area: f32, font: f32) -> Option<f32> {
    if word.eq_ignore_ascii_case("auto") {
        return None;
    }
    if let Some(percent) = word.strip_suffix('%') {
        return percent
            .trim()
            .parse::<f32>()
            .ok()
            .map(|value| area * value / 100.0);
    }
    if let Some(pixels) = pixel(word) {
        return Some(pixels);
    }
    for (suffix, unit) in [("em", font), ("ch", font), ("rem", 16.0)] {
        if let Some(number) = word.strip_suffix(suffix) {
            return number.trim().parse::<f32>().ok().map(|value| value * unit);
        }
    }
    None
}

/// Reads the URL of an `img` element from its `src` attribute.
pub(crate) fn image_source(document: &Document, node: NodeId) -> Option<String> {
    document
        .node(node)
        .and_then(|current| current.as_element())
        .and_then(|element| {
            element
                .attributes()
                .iter()
                .find(|attribute| attribute.name().eq_ignore_ascii_case("src"))
                .map(|attribute| attribute.value().trim().to_owned())
        })
        .filter(|url| !url.is_empty())
}

/// The image and box of one content image layer.
pub(crate) struct ContentImage {
    /// Content box as left, top, right, bottom.
    pub(crate) content: [f32; 4],
    /// Decoded intrinsic size of the image.
    pub(crate) intrinsic: (u32, u32),
    /// URL of the image.
    pub(crate) url: String,
    /// Frame of the box, as left, top, right, bottom.
    pub(crate) frame: [f32; 4],
    /// Corner radius of the box.
    pub(crate) radius: f32,
    /// Shape of the corners of the box.
    pub(crate) corner_shape: CornerShape,
}

/// Builds the content image layer of an `img` element.
///
/// `content` is the content box, and `intrinsic` is the decoded image size in
/// image pixels. `object-fit` and `object-position` place the image inside it.
pub(crate) fn content_layer(
    style: Option<&ComputedStyle<'_>>,
    image: ContentImage,
    image_urls: &mut Vec<String>,
) -> Option<ImageLayer> {
    let ContentImage {
        content,
        intrinsic,
        url,
        frame,
        radius,
        corner_shape,
    } = image;
    if intrinsic.0 == 0 || intrinsic.1 == 0 {
        return None;
    }
    let url = augment_svg_url(style, &url, &[]);
    let resource = register_url(url, image_urls);
    let [left, top, width, height] = content;
    let width = width.max(0.0);
    let height = height.max(0.0);
    if width <= 0.0 || height <= 0.0 {
        return None;
    }
    let image_width = intrinsic.0 as f32;
    let image_height = intrinsic.1 as f32;
    let fit = object_fit(style);
    let (mut drawn_width, mut drawn_height) = (width, height);
    match fit {
        ObjectFit::Fill => {}
        ObjectFit::Contain => {
            let scale = (width / image_width).min(height / image_height);
            drawn_width = image_width * scale;
            drawn_height = image_height * scale;
        }
        ObjectFit::Cover => {
            let scale = (width / image_width).max(height / image_height);
            drawn_width = image_width * scale;
            drawn_height = image_height * scale;
        }
        ObjectFit::None => {
            drawn_width = image_width;
            drawn_height = image_height;
        }
        ObjectFit::ScaleDown => {
            let scale = (width / image_width).min(height / image_height).min(1.0);
            drawn_width = image_width * scale;
            drawn_height = image_height * scale;
        }
    }
    let (across, down) = object_position(style, width - drawn_width, height - drawn_height);
    Some(ImageLayer {
        resource,
        x: left + across,
        y: top + down,
        width: drawn_width,
        height: drawn_height,
        repeat_x: false,
        repeat_y: false,
        clip: [left, top, left + width, top + height],
        frame,
        radius,
        corner_shape,
    })
}

/// Reads `object-fit`.
fn object_fit(style: Option<&ComputedStyle<'_>>) -> ObjectFit {
    let Some(style) = style else {
        return ObjectFit::Fill;
    };
    let text = style.get(PropertyId::ObjectFit).trim();
    if text.eq_ignore_ascii_case("contain") {
        ObjectFit::Contain
    } else if text.eq_ignore_ascii_case("cover") {
        ObjectFit::Cover
    } else if text.eq_ignore_ascii_case("none") {
        ObjectFit::None
    } else if text.eq_ignore_ascii_case("scale-down") {
        ObjectFit::ScaleDown
    } else {
        ObjectFit::Fill
    }
}

/// One axis of `object-position`: a fraction of the free space and an offset.
#[derive(Clone, Copy, Debug)]
struct Placement {
    fraction: f32,
    offset: f32,
}

impl Placement {
    fn resolve(self, free: f32) -> f32 {
        self.fraction * free + self.offset
    }
}

/// Reads `object-position` for free space `free_x` and `free_y`.
fn object_position(style: Option<&ComputedStyle<'_>>, free_x: f32, free_y: f32) -> (f32, f32) {
    let Some(style) = style else {
        return (free_x / 2.0, free_y / 2.0);
    };
    let text = style.get(PropertyId::ObjectPosition).trim();
    let font = font_size_px(style);
    let mut across: Option<Placement> = None;
    let mut down: Option<Placement> = None;
    let mut pending: Option<(bool, f32)> = None;
    for word in text.split_whitespace() {
        let lower = word.to_ascii_lowercase();
        if lower == "left" || lower == "right" {
            across = Some(Placement {
                fraction: if lower == "left" { 0.0 } else { 1.0 },
                offset: 0.0,
            });
            pending = Some((true, if lower == "left" { 1.0 } else { -1.0 }));
        } else if lower == "top" || lower == "bottom" {
            down = Some(Placement {
                fraction: if lower == "top" { 0.0 } else { 1.0 },
                offset: 0.0,
            });
            pending = Some((false, if lower == "top" { 1.0 } else { -1.0 }));
        } else if lower == "center" {
            if across.is_none() {
                across = Some(Placement {
                    fraction: 0.5,
                    offset: 0.0,
                });
            } else if down.is_none() {
                down = Some(Placement {
                    fraction: 0.5,
                    offset: 0.0,
                });
            }
            pending = None;
        } else if let Some(offset) = {
            let horizontal_slot = pending.map_or(across.is_none(), |(horizontal, _)| horizontal);
            let base = if horizontal_slot { free_x } else { free_y };
            if let Some(percent) = word.strip_suffix('%') {
                percent
                    .trim()
                    .parse::<f32>()
                    .ok()
                    .map(|value| base * value / 100.0)
            } else {
                position_length(word, base, font)
            }
        } {
            if let Some((horizontal, sign)) = pending.take() {
                let placement = if horizontal {
                    across.as_mut()
                } else {
                    down.as_mut()
                };
                if let Some(placement) = placement {
                    placement.offset = offset * sign;
                }
            } else if across.is_none() {
                across = Some(Placement {
                    fraction: 0.0,
                    offset,
                });
            } else if down.is_none() {
                down = Some(Placement {
                    fraction: 0.0,
                    offset,
                });
            }
        }
    }
    let across = across.unwrap_or(Placement {
        fraction: 0.5,
        offset: 0.0,
    });
    let down = down.unwrap_or(Placement {
        fraction: 0.5,
        offset: 0.0,
    });
    (across.resolve(free_x), down.resolve(free_y))
}

/// Reads one length or percentage of `object-position`.
fn position_length(word: &str, base: f32, font: f32) -> Option<f32> {
    if let Some(percent) = word.strip_suffix('%') {
        return percent
            .trim()
            .parse::<f32>()
            .ok()
            .map(|value| base * value / 100.0);
    }
    if let Some(pixels) = pixel(word) {
        return Some(pixels);
    }
    for (suffix, unit) in [("em", font), ("ch", font), ("rem", 16.0)] {
        if let Some(number) = word.strip_suffix(suffix) {
            return number.trim().parse::<f32>().ok().map(|value| value * unit);
        }
    }
    None
}

/// Reports whether a node is an `img` element.
pub(crate) fn is_image_element(document: &Document, node: NodeId) -> bool {
    document
        .node(node)
        .and_then(|current| current.as_element())
        .is_some_and(|element| element.qualified_name().eq_ignore_ascii_case("img"))
}

/// Reports whether a node is an inline SVG `svg` element.
pub(crate) fn is_svg_element(document: &Document, node: NodeId) -> bool {
    document
        .node(node)
        .and_then(|current| current.data().as_element())
        .is_some_and(|element| {
            element.namespace() == zip_dom::Namespace::Svg
                && element.name().eq_ignore_ascii_case("svg")
        })
}

/// Reads one HTML presentational dimension of an `img` element.
pub(crate) fn html_dimension(document: &Document, node: NodeId, name: &str) -> Option<f32> {
    let element = document.node(node)?.as_element()?;
    let text = element
        .attributes()
        .iter()
        .find(|attribute| attribute.name().eq_ignore_ascii_case(name))?
        .value()
        .trim();
    let number: String = text
        .chars()
        .take_while(|character| character.is_ascii_digit() || *character == '.')
        .collect();
    let value = number.parse::<f32>().ok()?;
    value.is_finite().then_some(value.max(0.0))
}

/// Reads the declared content width of an element from its `width` property.
pub(crate) fn specified_width(
    style: Option<&ComputedStyle<'_>>,
    base: f32,
    viewport: ViewportSize,
    edges: f32,
) -> Option<f32> {
    let style = style?;
    match length(Some(style), PropertyId::Width)? {
        Length::Auto => None,
        declared => declared.resolve_in(base, Some(viewport)).map(|value| {
            let value = value.max(0.0);
            if border_box(Some(style)) {
                (value - edges).max(0.0)
            } else {
                value
            }
        }),
    }
}

/// Reads the declared content height of an element from its `height` property.
pub(crate) fn specified_height(
    style: Option<&ComputedStyle<'_>>,
    base: Option<f32>,
    viewport: ViewportSize,
) -> Option<f32> {
    used_height_in(style, base, Some(viewport))
}

/// The containing geometry that sizes a replaced element.
#[derive(Clone, Copy)]
pub(crate) struct ReplacedBox {
    /// Width basis for a percentage width.
    pub(crate) base_width: f32,
    /// Height basis for a percentage height, when definite.
    pub(crate) base_height: Option<f32>,
    /// The viewport that viewport units resolve against.
    pub(crate) viewport: ViewportSize,
    /// Width of the border and padding along the inline axis.
    pub(crate) edges: f32,
}

/// Returns the size of a replaced image element from its styles, attributes
/// and decoded intrinsic image size.
pub(crate) fn replaced_size(
    document: &Document,
    node: NodeId,
    style: Option<&ComputedStyle<'_>>,
    sizing: ReplacedBox,
    image_sizes: &HashMap<String, ImageSize>,
) -> Option<(f32, f32)> {
    let ReplacedBox {
        base_width,
        base_height,
        viewport,
        edges,
    } = sizing;
    let url = image_source(document, node);
    let image_intrinsic = url
        .as_ref()
        .and_then(|url| image_sizes.get(url))
        .map(|size| (size.width as f32, size.height as f32));
    let intrinsic = crate::contain_intrinsic_size(style).or(image_intrinsic);
    let css_width = specified_width(style, base_width, viewport, edges);
    let css_height = specified_height(style, base_height, viewport);
    let attr_width = html_dimension(document, node, "width");
    let attr_height = html_dimension(document, node, "height");
    let width = css_width;
    let height = css_height;
    let natural = image_intrinsic
        .and_then(|(width, height)| (width > 0.0 && height > 0.0).then_some(width / height));
    let aspect = crate::aspect::read(style);
    let content_box = aspect.is_none_or(|aspect| aspect.auto) || !border_box(style);
    let ratio = match aspect {
        Some(aspect) if aspect.auto => natural.or(Some(aspect.ratio)),
        Some(aspect) => Some(aspect.ratio),
        None => natural,
    };
    let edges_y = vertical_edges(style, base_width);
    let (used_width, used_height) = match (width, height) {
        (Some(width), Some(height)) => (width, height),
        (Some(width), None) => {
            let height = ratio.map_or_else(
                || intrinsic.map_or(0.0, |(_, height)| height),
                |ratio| {
                    if content_box {
                        width / ratio
                    } else {
                        ((width + edges) / ratio - edges_y).max(0.0)
                    }
                },
            );
            (width, height)
        }
        (None, Some(height)) => {
            let width = ratio.map_or_else(
                || intrinsic.map_or(0.0, |(width, _)| width),
                |ratio| {
                    if content_box {
                        height * ratio
                    } else {
                        ((height + edges_y) * ratio - edges).max(0.0)
                    }
                },
            );
            (width, height)
        }
        (None, None) => match (attr_width, attr_height) {
            (Some(width), Some(height)) => (width, height),
            (Some(width), None) => {
                let height = ratio.map_or_else(
                    || intrinsic.map_or(0.0, |(_, height)| height),
                    |ratio| width / ratio,
                );
                (width, height)
            }
            (None, Some(height)) => {
                let width = ratio.map_or_else(
                    || intrinsic.map_or(0.0, |(width, _)| width),
                    |ratio| height * ratio,
                );
                (width, height)
            }
            (None, None) => intrinsic.unwrap_or((0.0, 0.0)),
        },
    };
    Some((used_width.max(0.0), used_height.max(0.0)))
}
