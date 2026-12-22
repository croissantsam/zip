//! Rendering of SVG images used as resources by `img` and CSS backgrounds.
//!
//! An SVG resource is parsed with the XML parser, its fragment identifier is
//! applied to the document, and the shapes are painted onto a transparent
//! canvas at the image's intrinsic size. The fragment may select a view with
//! `svgView(...)`, a `<view>` element by id, a media fragment spatial clipping
//! region with `xywh=`, or a fragment directive of link parameters.

mod crop;
mod fragment;
mod params;

use crop::crop_image;
use fragment::apply_fragment;
use params::{substitute_env, substitute_target};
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

/// Returns the intrinsic sizing facts of one SVG resource.
///
/// The tuple is `(width_auto, height_auto, ratio)`. A missing or percentage
/// root dimension gives an automatic axis. The ratio comes from the pixel
/// dimensions when both exist, or from a positive `viewBox`.
pub(crate) fn intrinsic_descriptor(bytes: &[u8], url: &str) -> Option<(bool, bool, Option<f32>)> {
    let source = String::from_utf8_lossy(bytes);
    let source = source.strip_prefix('\u{feff}').unwrap_or(&source);
    let mut document = zip_dom::xml::parse_xml(source)?;
    let root = document.document_element_of(document.root())?;
    let width = attr_length(&document, root, "width");
    let height = attr_length(&document, root, "height");
    let fragment = url
        .split_once('#')
        .map(|(_, fragment)| percent_decode(fragment))
        .unwrap_or_default();
    let _ = apply_fragment(&mut document, root, &fragment);
    let viewbox = attr(&document, root, "viewBox")
        .and_then(|value| parse_viewbox(&value))
        .filter(|box_| box_[2] > 0.0 && box_[3] > 0.0);
    let ratio = match (width, height) {
        (Some(width), Some(height)) if width > 0.0 && height > 0.0 => Some(width / height),
        _ => viewbox.map(|box_| box_[2] / box_[3]),
    };
    Some((width.is_none(), height.is_none(), ratio))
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
    preserve: Option<&str>,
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
    if let Some(preserve) = preserve
        && target.is_some()
    {
        set_attr(&mut document, root, "preserveAspectRatio", preserve);
    }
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
    let animations = match effects.time {
        Some(time) => snapshot_animations(&document, time),
        None => zip_layout::SvgAnimations::default(),
    };
    let layout = zip_layout::layout_page_with_animations(
        &document,
        viewport,
        &fonts,
        &std::collections::HashMap::new(),
        &animations,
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

/// Computes the animated values of one SVG image at a fixed timeline time.
///
/// The SMIL engine of the script realm owns the timing model, so the image is
/// paused at `time` in a small realm and its values are copied back.
fn snapshot_animations(document: &Document, time: f64) -> zip_layout::SvgAnimations {
    struct Host {
        document: Option<Document>,
        animations: zip_layout::SvgAnimations,
    }
    impl zip_js::ScriptHost for Host {
        fn take_document(&mut self) -> Option<Document> {
            self.document.take()
        }
        fn restore_document(&mut self, document: Document) {
            self.document = Some(document);
        }
        fn set_svg_animations(&mut self, values: Vec<(u32, String, String)>) {
            let mut animations = zip_layout::SvgAnimations::default();
            for (node, name, value) in values {
                animations.insert(node, &name, value);
            }
            self.animations = animations;
        }
    }
    let mut host = Host {
        document: Some(document.clone()),
        animations: zip_layout::SvgAnimations::default(),
    };
    if let Ok(mut realm) = zip_js::ScriptRealm::open(&mut host) {
        let script = format!(
            "(function () {{\n  var root = document.documentElement;\n  if (!root || typeof root.pauseAnimations !== 'function') return;\n  root.pauseAnimations();\n  root.setCurrentTime({time});\n}})()"
        );
        let _ = realm.eval(&script);
    }
    host.animations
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
