//! Rendering of SVG images used as resources by `img` and CSS backgrounds.
//!
//! An SVG resource is parsed with the XML parser, its fragment identifier is
//! applied to the document, and the shapes are painted onto a transparent
//! canvas at the image's intrinsic size. The fragment may select a view with
//! `svgView(...)`, a `<view>` element by id, a media fragment spatial clipping
//! region with `xywh=`, or a fragment directive of link parameters.

use std::collections::HashMap;
use zip_base::ViewportSize;
use zip_dom::{Document, Namespace, NodeId};
use zip_paint::RgbaImage;

/// One media fragment spatial clipping region.
enum Crop {
    /// A region in image pixels.
    Pixel([f32; 4]),
    /// A region as percentages of the image size.
    Percent([f32; 4]),
}

/// Reports whether bytes look like an XML SVG document.
pub(crate) fn looks_like_svg_bytes(bytes: &[u8]) -> bool {
    let source = String::from_utf8_lossy(bytes);
    let source = source.strip_prefix('\u{feff}').unwrap_or(&source);
    looks_like_svg(source)
}

/// Decodes one SVG resource, applying its URL fragment.
///
/// `target` is the size in pixels the layout paints the image at. Without one
/// the image renders at its intrinsic size. Returns `None` when the bytes are
/// not a well-formed SVG image.
pub(crate) fn decode_svg_image(
    bytes: &[u8],
    url: &str,
    loader: &dyn Fn(&str) -> Option<Vec<u8>>,
    target: Option<(u32, u32)>,
) -> Option<RgbaImage> {
    let source = String::from_utf8_lossy(bytes);
    let source = source.strip_prefix('\u{feff}').unwrap_or(&source);
    if !looks_like_svg(source) {
        return None;
    }
    let mut document = zip_dom::xml::parse_xml(source)?;
    let root = document.document_element_of(document.root())?;
    let root_element = document.node(root)?.data().as_element()?;
    if root_element.namespace() != Namespace::Svg
        || !root_element.name().eq_ignore_ascii_case("svg")
    {
        return None;
    }
    let original_width = attr_length(&document, root, "width");
    let original_height = attr_length(&document, root, "height");
    let had_viewbox =
        attr(&document, root, "viewBox").is_some_and(|value| parse_viewbox(&value).is_some());
    let fragment = url
        .split_once('#')
        .map(|(_, fragment)| percent_decode(fragment))
        .unwrap_or_default();
    let effects = apply_fragment(&mut document, root, &fragment);
    let crop = effects.crop;
    substitute_env(&mut document, &effects.params);
    if let Some(target) = effects.target.as_deref() {
        substitute_target(&mut document, target);
    }
    let has_viewbox = had_viewbox
        || attr(&document, root, "viewBox").is_some_and(|value| parse_viewbox(&value).is_some());
    if !has_viewbox
        && let (Some(width), Some(height)) = (original_width, original_height)
        && width > 0.0
        && height > 0.0
    {
        set_attr(
            &mut document,
            root,
            "viewBox",
            &format!("0 0 {width} {height}"),
        );
    }
    let (width, height) = intrinsic_size(&document, root);
    let _ = loader;

    let render_width = target.map_or(width, |(width, _)| width).max(1);
    let render_height = target.map_or(height, |(_, height)| height).max(1);
    if target.is_some() && crop.is_none() {
        set_attr(&mut document, root, "width", &render_width.to_string());
        set_attr(&mut document, root, "height", &render_height.to_string());
    }
    let render_size = if crop.is_some() {
        (width.max(1), height.max(1))
    } else {
        (render_width, render_height)
    };
    let viewport = ViewportSize::new(render_size.0, render_size.1);
    let fonts = zip_layout::FontSet::new();
    let layout = zip_layout::layout_page_with_images(
        &document,
        viewport,
        &fonts,
        &std::collections::HashMap::new(),
    );
    let image = zip_paint::paint_svg_image(&layout, viewport)?;
    match crop {
        Some(crop) => Some(crop_image(
            &image,
            &crop,
            width.max(1),
            height.max(1),
            render_width,
            render_height,
        )),
        None => Some(image),
    }
}

/// Reports whether a text looks like an XML SVG document.
fn looks_like_svg(text: &str) -> bool {
    let trimmed = text.trim_start();
    if trimmed.starts_with("<html") {
        return false;
    }
    trimmed.contains("<svg")
}

/// Returns the intrinsic pixel size of one SVG root element.
fn intrinsic_size(document: &Document, root: NodeId) -> (u32, u32) {
    let width = attr_length(document, root, "width");
    let height = attr_length(document, root, "height");
    let viewbox = attr(document, root, "viewBox").and_then(|text| parse_viewbox(&text));
    let ratio = viewbox
        .filter(|box_| box_[2] > 0.0 && box_[3] > 0.0)
        .map(|box_| box_[2] / box_[3]);
    let (width, height) = match (width, height) {
        (Some(width), Some(height)) => (width, height),
        (Some(width), None) => {
            let height = ratio.map_or(150.0, |ratio| width / ratio);
            (width, height)
        }
        (None, Some(height)) => {
            let width = ratio.map_or(300.0, |ratio| height * ratio);
            (width, height)
        }
        (None, None) => match viewbox {
            Some(box_) if box_[2] > 0.0 && box_[3] > 0.0 => (box_[2], box_[3]),
            _ => (300.0, 150.0),
        },
    };
    (round_size(width), round_size(height))
}

/// Rounds one positive size up to a whole number of pixels.
fn round_size(value: f32) -> u32 {
    if !value.is_finite() || value <= 0.0 {
        return 1;
    }
    (value.ceil() as u64).clamp(1, u64::from(u32::MAX)) as u32
}

/// Reads one numeric length attribute, ignoring percentage values.
fn attr_length(document: &Document, node: NodeId, name: &str) -> Option<f32> {
    let text = attr(document, node, name)?;
    let text = text.trim();
    if text.ends_with('%') {
        return None;
    }
    let text = text.strip_suffix("px").unwrap_or(text).trim();
    text.parse::<f32>()
        .ok()
        .filter(|value| value.is_finite() && *value >= 0.0)
}

/// Returns one attribute of a node, ignoring ASCII case in the name.
fn attr(document: &Document, node: NodeId, name: &str) -> Option<String> {
    let element = document.node(node)?.data().as_element()?;
    element
        .attributes()
        .iter()
        .find(|attribute| attribute.name().eq_ignore_ascii_case(name))
        .map(|attribute| attribute.value().to_owned())
}

/// Sets one attribute on a node, replacing an earlier one with any case.
fn set_attr(document: &mut Document, node: NodeId, name: &str, value: &str) {
    let existing = document
        .node(node)
        .and_then(|node| node.data().as_element())
        .and_then(|element| {
            element
                .attributes()
                .iter()
                .find(|attribute| attribute.name().eq_ignore_ascii_case(name))
                .map(|attribute| attribute.name().to_owned())
        });
    let _ =
        document.set_attribute_preserving_case(node, existing.as_deref().unwrap_or(name), value);
}

/// The effects of one decoded URL fragment on an SVG image document.
#[derive(Default)]
struct Effects {
    /// Media fragment spatial clipping region, when one applies.
    crop: Option<Crop>,
    /// Element id named by a fragment identifier.
    target: Option<String>,
    /// Link parameters of a fragment directive.
    params: HashMap<String, String>,
}

/// Applies one decoded URL fragment to the document.
fn apply_fragment(document: &mut Document, root: NodeId, fragment: &str) -> Effects {
    let mut effects = Effects::default();
    if fragment.is_empty() {
        return effects;
    }
    let (before, directive) = fragment.split_once(":~:").unwrap_or((fragment, ""));
    for part in directive.split('&') {
        if let Some((name, value)) = parse_param(part) {
            effects.params.insert(name, value);
        }
    }
    if before.is_empty() {
        return effects;
    }
    if before.starts_with("svgView(") {
        let open = "svgView(".len();
        let Some(close) = matching_paren(before, open - 1) else {
            return effects;
        };
        let rest = &before[close + 1..];
        if !rest.is_empty() {
            let Some(time) = rest.strip_prefix('&') else {
                return effects;
            };
            if time.split('&').any(|part| !part.starts_with("t=")) {
                return effects;
            }
        }
        let spec = &before[open..close];
        if !has_space_outside_parens(spec) {
            apply_svg_view(document, root, spec);
        }
        return effects;
    }
    let is_media = before
        .split('&')
        .any(|part| part.starts_with("xywh=") || part.starts_with("t="));
    if is_media {
        let mut crop = None;
        for part in before.split('&') {
            if part.is_empty() {
                effects.crop = None;
                return effects;
            }
            if part.starts_with("t=") {
                continue;
            }
            let Some(value) = part.strip_prefix("xywh=") else {
                // A bare name cannot be combined with a space segment.
                effects.crop = None;
                return effects;
            };
            crop = parse_xywh(value);
        }
        effects.crop = crop;
        return effects;
    }
    // A view name may be followed by a time segment.
    let mut name = before;
    if let Some((first, rest)) = before.split_once('&') {
        if rest
            .split('&')
            .any(|part| !part.is_empty() && !part.starts_with("t="))
        {
            return effects;
        }
        if first.starts_with("t=") {
            return effects;
        }
        name = first;
    }
    effects.target = Some(name.to_owned());
    if let Some(target) = document.find_by_id_of(document.root(), name) {
        let tag = document
            .element_name(target)
            .unwrap_or_default()
            .to_ascii_lowercase();
        if tag == "view" {
            if let Some(viewbox) = attr(document, target, "viewBox")
                && parse_viewbox(&viewbox).is_some()
            {
                set_attr(document, root, "viewBox", &viewbox);
            }
            if let Some(par) = attr(document, target, "preserveAspectRatio") {
                set_attr(document, root, "preserveAspectRatio", &par);
            }
        }
    }
    effects
}

/// Applies the parameters of one `svgView(...)` specification.
fn apply_svg_view(document: &mut Document, root: NodeId, inner: &str) {
    for item in split_arguments(inner, ';') {
        let item = item.trim();
        let Some(open) = item.find('(') else {
            continue;
        };
        let Some(close) = item.rfind(')') else {
            continue;
        };
        let name = item[..open].trim();
        let value = item[open + 1..close].trim();
        if name.eq_ignore_ascii_case("viewBox") {
            if parse_viewbox(value).is_some() {
                set_attr(document, root, "viewBox", value);
            }
        } else if name.eq_ignore_ascii_case("preserveAspectRatio") {
            if !value.is_empty() {
                set_attr(document, root, "preserveAspectRatio", value);
            }
        } else if name.eq_ignore_ascii_case("transform") && !value.is_empty() {
            set_attr(document, root, "transform", value);
            set_attr(document, root, "transform-origin", "0 0");
        }
    }
}

/// Reads one `param(...)` link parameter.
fn parse_param(text: &str) -> Option<(String, String)> {
    let text = text.trim();
    let inner = text.strip_prefix("param(")?.strip_suffix(')')?.trim();
    let split = inner.find([':', ','])?;
    let head = inner[..split].trim();
    let value = inner[split + 1..].trim();
    let name = head.split_whitespace().next()?;
    if !name.starts_with("--") || value.is_empty() {
        return None;
    }
    let typed = head[name.len()..].trim();
    let value = if typed.starts_with('<') && typed.ends_with('>') {
        typed_valid_value(typed, value)?
    } else {
        value.to_owned()
    };
    Some((name.to_owned(), value))
}

/// Validates a typed link parameter value and resolves `currentcolor`.
fn typed_valid_value(typed: &str, value: &str) -> Option<String> {
    match typed.to_ascii_lowercase().as_str() {
        "<color>" => {
            let lower = value.to_ascii_lowercase();
            if lower == "currentcolor" {
                return Some(value.to_owned());
            }
            if value.starts_with('#')
                || lower.starts_with("rgb(")
                || lower.starts_with("rgba(")
                || lower.starts_with("hsl(")
                || lower.starts_with("hsla(")
            {
                return Some(value.to_owned());
            }
            // Named colors contain only letters and are not empty.
            let named = !value.is_empty()
                && value
                    .chars()
                    .all(|character| character.is_ascii_alphabetic());
            named.then(|| value.to_owned())
        }
        _ => Some(value.to_owned()),
    }
}

/// Replaces every `env()` function in attributes and style text.
fn substitute_env(document: &mut Document, params: &HashMap<String, String>) {
    let mut stack = vec![document.root()];
    let mut attribute_updates = Vec::new();
    let mut text_updates = Vec::new();
    while let Some(node) = stack.pop() {
        let (children, element) = match document.node(node) {
            Some(current) => (
                current.children().to_vec(),
                current.data().as_element().map(|element| {
                    element
                        .attributes()
                        .iter()
                        .map(|attribute| {
                            (attribute.name().to_owned(), attribute.value().to_owned())
                        })
                        .collect::<Vec<_>>()
                }),
            ),
            None => continue,
        };
        if let Some(attributes) = element {
            for (name, value) in attributes {
                if value.contains("env(")
                    && let Some(replaced) = resolve_env(&value, params)
                {
                    attribute_updates.push((node, name, replaced));
                }
            }
        }
        for child in &children {
            let Some(current) = document.node(*child) else {
                continue;
            };
            let Some(text) = current.data().as_text() else {
                continue;
            };
            if !text.contains("env(") {
                continue;
            }
            let in_style = current
                .parent()
                .and_then(|parent| document.element_name(parent))
                .is_some_and(|name| name.eq_ignore_ascii_case("style"));
            if in_style && let Some(replaced) = resolve_env(text, params) {
                text_updates.push((*child, replaced));
            }
        }
        stack.extend(children);
    }
    for (node, name, value) in attribute_updates {
        let _ = document.set_attribute_preserving_case(node, &name, &value);
    }
    for (node, value) in text_updates {
        let _ = document.set_character_data(node, &value);
    }
}

/// Resolves every `env()` function of one property value.
fn resolve_env(text: &str, params: &HashMap<String, String>) -> Option<String> {
    let mut out = String::with_capacity(text.len());
    let mut pos = 0;
    let mut changed = false;
    while let Some(offset) = text[pos..].find("env(") {
        let start = pos + offset;
        let open = start + 3;
        let close = matching_paren(text, open)?;
        out.push_str(&text[pos..start]);
        let inner = &text[open + 1..close];
        let (name, fallback) = inner.split_once(',').unwrap_or((inner, ""));
        let name = name.trim();
        let value = if let Some(value) = params.get(name) {
            value.clone()
        } else {
            fallback.trim().to_owned()
        };
        out.push_str(&value);
        changed = true;
        pos = close + 1;
    }
    out.push_str(&text[pos..]);
    changed.then_some(out)
}

/// Rewrites `:target` selectors to match the named fragment element.
fn substitute_target(document: &mut Document, target: &str) {
    let selector = format!("#{}", escape_identifier(target));
    let mut updates = Vec::new();
    let mut stack = vec![document.root()];
    while let Some(node) = stack.pop() {
        let Some(current) = document.node(node) else {
            continue;
        };
        let children = current.children().to_vec();
        if let Some(text) = current.data().as_text()
            && current
                .parent()
                .and_then(|parent| document.element_name(parent))
                .is_some_and(|name| name.eq_ignore_ascii_case("style"))
            && text.contains(":target")
        {
            updates.push((node, text.replace(":target", &selector)));
        }
        stack.extend(children);
    }
    for (node, value) in updates {
        let _ = document.set_character_data(node, &value);
    }
}

/// Escapes one id for a `#id` selector.
fn escape_identifier(id: &str) -> String {
    let mut out = String::with_capacity(id.len());
    for (index, character) in id.chars().enumerate() {
        if character.is_ascii_alphanumeric() || character == '-' || character == '_' {
            out.push(character);
        } else if index == 0 && character.is_ascii_digit() {
            out.push_str(&format!("\\3{} ", character));
        } else {
            out.push_str(&format!("\\{}", character as u32));
        }
    }
    out
}

/// Reports whether whitespace occurs outside the nested parentheses.
fn has_space_outside_parens(text: &str) -> bool {
    let mut depth = 0_i32;
    for character in text.chars() {
        match character {
            '(' => depth += 1,
            ')' => depth -= 1,
            _ if depth == 0 && character.is_whitespace() => return true,
            _ => {}
        }
    }
    false
}

/// Splits one argument list at a separator outside parentheses.
fn split_arguments(text: &str, separator: char) -> Vec<&str> {
    let mut parts = Vec::new();
    let mut depth = 0_i32;
    let mut start = 0;
    for (index, character) in text.char_indices() {
        match character {
            '(' => depth += 1,
            ')' => depth -= 1,
            _ if character == separator && depth == 0 => {
                parts.push(&text[start..index]);
                start = index + character.len_utf8();
            }
            _ => {}
        }
    }
    parts.push(&text[start..]);
    parts
}

/// Returns the index of the `)` that closes the `(` at `open`.
fn matching_paren(text: &str, open: usize) -> Option<usize> {
    let mut depth = 0_i32;
    for (offset, character) in text[open..].char_indices() {
        match character {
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

/// Parses the four numbers of one `viewBox` value.
///
/// Zero width or height is valid and disables rendering; a negative size or a
/// wrong number of values is invalid.
fn parse_viewbox(text: &str) -> Option<[f32; 4]> {
    let numbers = numbers(text)?;
    if numbers.len() != 4 || numbers[2] < 0.0 || numbers[3] < 0.0 {
        return None;
    }
    Some([numbers[0], numbers[1], numbers[2], numbers[3]])
}

/// Parses a comma or space separated list of finite numbers.
fn numbers(text: &str) -> Option<Vec<f32>> {
    let mut values = Vec::new();
    for token in text
        .split(|character: char| character.is_whitespace() || character == ',')
        .filter(|token| !token.is_empty())
    {
        let value = token.parse::<f32>().ok()?;
        if !value.is_finite() {
            return None;
        }
        values.push(value);
    }
    Some(values)
}

/// Parses one `xywh=` media fragment spatial value.
fn parse_xywh(value: &str) -> Option<Crop> {
    let (percent, numbers_text) = if let Some(rest) = value.strip_prefix("percent:") {
        (true, rest)
    } else if let Some(rest) = value.strip_prefix("pixel:") {
        (false, rest)
    } else {
        (false, value)
    };
    let parts: Vec<&str> = numbers_text.split(',').collect();
    if parts.len() != 4 {
        return None;
    }
    let mut values = [0.0_f32; 4];
    for (index, part) in parts.iter().enumerate() {
        if part.is_empty() || !part.chars().all(|character| character.is_ascii_digit()) {
            return None;
        }
        let value = part.parse::<f32>().ok()?;
        if !value.is_finite() || value < 0.0 {
            return None;
        }
        values[index] = value;
    }
    let [x, y, width, height] = values;
    if width <= 0.0 || height <= 0.0 {
        return None;
    }
    if percent {
        if x + width > 100.0 || y + height > 100.0 {
            return None;
        }
        Some(Crop::Percent(values))
    } else {
        Some(Crop::Pixel(values))
    }
}

/// Crops one rendered image to a valid spatial region.
///
/// The selected region keeps the intrinsic size of the whole image in CSS, so
/// the cropped pixels stretch back to the full intrinsic dimensions.
fn crop_image(
    image: &RgbaImage,
    crop: &Crop,
    intrinsic_width: u32,
    intrinsic_height: u32,
    target_width: u32,
    target_height: u32,
) -> RgbaImage {
    let width = image.width() as f32;
    let height = image.height() as f32;
    let (left, top, right, bottom) = match crop {
        Crop::Percent([x, y, w, h]) => (
            x / 100.0 * width,
            y / 100.0 * height,
            (x + w) / 100.0 * width,
            (y + h) / 100.0 * height,
        ),
        Crop::Pixel([x, y, w, h]) => {
            if *x >= width || *y >= height {
                return image.clone();
            }
            (*x, *y, (*x + *w).min(width), (*y + *h).min(height))
        }
    };
    let left = left.round().clamp(0.0, width) as u32;
    let top = top.round().clamp(0.0, height) as u32;
    let right = right.round().clamp(left as f32, width) as u32;
    let bottom = bottom.round().clamp(top as f32, height) as u32;
    if right <= left || bottom <= top {
        return image.clone();
    }
    let crop_width = right - left;
    let crop_height = bottom - top;
    let Some(cropped) = image.crop(left, top, crop_width, crop_height) else {
        return image.clone();
    };
    let _ = (intrinsic_width, intrinsic_height);
    if crop_width == target_width && crop_height == target_height {
        cropped
    } else {
        cropped
            .scaled_nearest(target_width, target_height)
            .unwrap_or(cropped)
    }
}

/// Decodes percent escapes in one fragment identifier.
fn percent_decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%'
            && index + 2 < bytes.len()
            && let (Some(high), Some(low)) =
                (hex_value(bytes[index + 1]), hex_value(bytes[index + 2]))
        {
            out.push(high * 16 + low);
            index += 3;
            continue;
        }
        out.push(bytes[index]);
        index += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Reads one hexadecimal digit.
fn hex_value(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}
