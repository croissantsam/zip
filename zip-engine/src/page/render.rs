//! Page rendering and the resources that rendering reads.

use super::Page;
use std::collections::HashMap;
use zip_base::ViewportSize;
use zip_dom::{Document, NodeId};
use zip_layout::{FontSet, Layout};
use zip_paint::RgbaImage;

/// The largest canvas height, in pixels, that [`Page::render_full`] allocates.
///
/// The cap bounds memory: a 900 pixel wide page at this height takes about
/// 59 MiB. A page taller than this scrolls only up to the cap.
pub const MAX_FULL_HEIGHT: u32 = 16_384;

impl Page {
    /// Renders the page into a new image at the current viewport size.
    ///
    /// The image comes from `zip-paint`: it paints the white canvas, the
    /// background of the root element or of the body, which CSS propagates, and
    /// the background and border frame of each box. The document stays private;
    /// only pixels leave. Returns `None` when the viewport has a zero side or
    /// the buffer does not fit.
    #[must_use]
    pub fn render(&self) -> Option<RgbaImage> {
        let (layout, fonts, images) = self.layout_and_images();
        zip_paint::paint_with_images(&layout, self.viewport, &fonts, &images)
    }

    /// Renders the whole page, not only the viewport.
    ///
    /// The image is as wide as the viewport and as tall as the page content,
    /// at least the viewport height and at most [`MAX_FULL_HEIGHT`] pixels. A
    /// host shows a window on this image and scrolls it. Returns `None` when
    /// the viewport has a zero side or the buffer does not fit.
    #[must_use]
    pub fn render_full(&self) -> Option<RgbaImage> {
        let (layout, fonts, images) = self.layout_and_images();
        let height = layout
            .content_height(self.viewport.height())
            .min(MAX_FULL_HEIGHT);
        let size = ViewportSize::new(self.viewport.width(), height);
        zip_paint::paint_with_images(&layout, size, &fonts, &images)
    }

    /// Lays out the page and loads the fonts and images that painting reads.
    fn layout_and_images(&self) -> (Layout, FontSet, HashMap<String, RgbaImage>) {
        let mut fonts = self.fonts.borrow().clone();
        let mut images = HashMap::new();
        let mut sizes = HashMap::new();
        let mut svg_sources: HashMap<String, Vec<u8>> = HashMap::new();
        let mut resolved = None;
        let layout = match self.document.as_ref() {
            Some(original) => {
                let document = if let Some(loader) = self.resource_loader.as_ref()
                    && crate::svg_resources::has_external_svg_reference(original)
                {
                    let mut copy = original.clone();
                    let load = |url: &str| (loader.0)(url);
                    crate::svg_resources::inline_external_svg_resources(&mut copy, &load);
                    &*resolved.insert(copy)
                } else {
                    original
                };
                if let Some(loader) = self.resource_loader.as_ref() {
                    let mut urls = Vec::new();
                    let mut styles = Vec::new();
                    collect_resources(document, document.root(), &mut urls, &mut styles);
                    for css in &styles {
                        for (family, url, weight, italic, oblique) in font_faces(css) {
                            let requested = resolve_resource(self.url.as_deref(), &url);
                            if let Some(bytes) = (loader.0)(&requested) {
                                fonts.add_face_styled(&family, &bytes, weight, italic, oblique);
                            }
                        }
                        urls.extend(css_urls(css));
                    }
                    for url in urls {
                        if images.contains_key(&url) {
                            continue;
                        }
                        let requested = resolve_resource(self.url.as_deref(), &url);
                        let Some(bytes) = (loader.0)(&requested) else {
                            continue;
                        };
                        let load = |resource: &str| {
                            (loader.0)(&resolve_resource(Some(&requested), resource))
                        };
                        let mut decoded = zip_paint::decode_image(&bytes);
                        let is_svg =
                            decoded.is_none() && crate::svg_image::looks_like_svg_bytes(&bytes);
                        if is_svg {
                            decoded = crate::svg_image::decode_svg_image(&bytes, &url, &load, None);
                        }
                        let Some(decoded) = decoded else {
                            continue;
                        };
                        let descriptor = if is_svg {
                            crate::svg_image::intrinsic_descriptor(&bytes, &url)
                        } else {
                            None
                        };
                        let (width_auto, height_auto, ratio) = descriptor.unwrap_or((
                            false,
                            false,
                            (decoded.width() > 0 && decoded.height() > 0)
                                .then(|| decoded.width() as f32 / decoded.height() as f32),
                        ));
                        sizes.insert(
                            url.clone(),
                            zip_layout::ImageSize {
                                width: decoded.width(),
                                height: decoded.height(),
                                width_auto,
                                height_auto,
                                ratio,
                            },
                        );
                        if is_svg {
                            svg_sources.insert(url.clone(), bytes);
                        }
                        images.insert(url, decoded);
                    }
                }
                zip_layout::layout_page_with_images(document, self.viewport, &fonts, &sizes)
            }
            None => zip_layout::Layout::default(),
        };
        if !svg_sources.is_empty()
            && let Some(loader) = self.resource_loader.as_ref()
        {
            let targets = image_targets(&layout);
            for (url, (width, height)) in targets {
                let loaded;
                let requested = resolve_resource(self.url.as_deref(), &url);
                let bytes = if let Some(bytes) = svg_sources.get(&url) {
                    bytes.as_slice()
                } else {
                    let Some(bytes) = (loader.0)(&requested) else {
                        continue;
                    };
                    loaded = bytes;
                    loaded.as_slice()
                };
                let load =
                    |resource: &str| (loader.0)(&resolve_resource(Some(&requested), resource));
                if !svg_sources.contains_key(&url) && !crate::svg_image::looks_like_svg_bytes(bytes)
                {
                    continue;
                }
                if let Some(image) =
                    crate::svg_image::decode_svg_image(bytes, &url, &load, Some((width, height)))
                {
                    images.insert(url, image);
                }
            }
        }
        (layout, fonts, images)
    }
}

/// Resolves one resource URL against the page URL when it is relative.
fn resolve_resource(base: Option<&str>, raw: &str) -> String {
    let raw = raw.trim();
    if raw.starts_with("data:") {
        return raw.to_owned();
    }
    let Some(base) = base.filter(|base| !base.is_empty()) else {
        return raw.to_owned();
    };
    zip_net::Url::parse_with_base(Some(base), raw)
        .map_or_else(|_| raw.to_owned(), |url| url.as_str().to_owned())
}

/// Returns the painted pixel size of each image URL in one layout.
fn image_targets(layout: &zip_layout::Layout) -> HashMap<String, (u32, u32)> {
    let urls = layout.image_urls();
    let mut targets: HashMap<String, (u32, u32)> = HashMap::new();
    fn record(
        layer: Option<&zip_layout::ImageLayer>,
        urls: &[String],
        targets: &mut HashMap<String, (u32, u32)>,
    ) {
        let Some(layer) = layer else {
            return;
        };
        let Some(url) = urls.get(layer.resource as usize) else {
            return;
        };
        let width = layer.width.ceil().clamp(1.0, 8192.0) as u32;
        let height = layer.height.ceil().clamp(1.0, 8192.0) as u32;
        let entry = targets.entry(url.clone()).or_insert((width, height));
        if u64::from(width) * u64::from(height) > u64::from(entry.0) * u64::from(entry.1) {
            *entry = (width, height);
        }
    }
    if let Some(root) = layout.root().as_ref() {
        record(root.background_image.as_ref(), urls, &mut targets);
        record(root.background_image2.as_ref(), urls, &mut targets);
        record(root.content_image.as_ref(), urls, &mut targets);
    }
    if let Some(body) = layout.body().as_ref() {
        record(body.background_image.as_ref(), urls, &mut targets);
        record(body.background_image2.as_ref(), urls, &mut targets);
        record(body.content_image.as_ref(), urls, &mut targets);
    }
    for block in layout.children() {
        record(block.background_image.as_ref(), urls, &mut targets);
        record(block.background_image2.as_ref(), urls, &mut targets);
        record(block.content_image.as_ref(), urls, &mut targets);
    }
    targets
}

/// Collects the image URLs and CSS texts of one document subtree.
fn collect_resources(
    document: &Document,
    node: NodeId,
    urls: &mut Vec<String>,
    styles: &mut Vec<String>,
) {
    let Some(current) = document.node(node) else {
        return;
    };
    if let Some(element) = current.as_element() {
        let tag = element.qualified_name();
        let is_image = tag.eq_ignore_ascii_case("img");
        let is_style = tag.eq_ignore_ascii_case("style");
        for attribute in element.attributes() {
            if is_image && attribute.name().eq_ignore_ascii_case("src") {
                let value = attribute.value().trim();
                if !value.is_empty() {
                    urls.push(value.to_owned());
                }
            }
            if attribute.name().eq_ignore_ascii_case("style") {
                styles.push(attribute.value().to_owned());
            }
        }
        if is_style {
            let mut text = String::new();
            for child in current.children() {
                if let Some(data) = document.node(*child).and_then(|node| node.data().as_text()) {
                    text.push_str(data);
                }
            }
            styles.push(text);
        }
    }
    let children: Vec<NodeId> = current.children().to_vec();
    for child in children {
        collect_resources(document, child, urls, styles);
    }
}

/// Returns every URL written in CSS `url()` functions, in source order.
fn css_urls(css: &str) -> Vec<String> {
    let lower = css.to_ascii_lowercase();
    let mut urls = Vec::new();
    let mut start = 0;
    while let Some(offset) = lower.get(start..).and_then(|rest| rest.find("url(")) {
        let open = start + offset + 4;
        let Some(rest) = css.get(open..) else {
            break;
        };
        let trimmed = rest.trim_start();
        let consumed = rest.len() - trimmed.len();
        let (url, length) = match trimmed.chars().next() {
            Some(quote @ ('\'' | '"')) => {
                let inner = &trimmed[1..];
                match inner.find(quote) {
                    Some(close) => (&inner[..close], 1 + close + 1),
                    None => (inner, 1 + inner.len()),
                }
            }
            _ => match trimmed.find(')') {
                Some(close) => (&trimmed[..close], close),
                None => (trimmed, trimmed.len()),
            },
        };
        let url = url.trim();
        if !url.is_empty() {
            urls.push(url.to_owned());
        }
        start = open + consumed + length + 1;
        if start >= css.len() {
            break;
        }
    }
    urls
}

/// Returns the family name, URL and descriptors of each `@font-face` rule.
#[allow(clippy::type_complexity)]
fn font_faces(css: &str) -> Vec<(String, String, Option<u16>, Option<bool>, Option<bool>)> {
    let lower = css.to_ascii_lowercase();
    let mut faces = Vec::new();
    let mut start = 0;
    while let Some(offset) = lower.get(start..).and_then(|rest| rest.find("@font-face")) {
        let at = start + offset;
        let Some(open) = lower
            .get(at..)
            .and_then(|rest| rest.find('{'))
            .map(|i| at + i)
        else {
            break;
        };
        let mut depth = 0_i32;
        let mut end = None;
        for (index, character) in lower[open..].char_indices() {
            match character {
                '{' => depth += 1,
                '}' => {
                    depth -= 1;
                    if depth == 0 {
                        end = Some(open + index);
                        break;
                    }
                }
                _ => {}
            }
        }
        let Some(end) = end else {
            break;
        };
        let body = css.get(open + 1..end).unwrap_or("");
        let body_lower = body.to_ascii_lowercase();
        if let Some(family_at) = body_lower.find("font-family") {
            let rest = body.get(family_at + "font-family".len()..).unwrap_or("");
            if let Some((_, value)) = rest.split_once(':') {
                let family = value
                    .split([';', '}'])
                    .next()
                    .unwrap_or("")
                    .trim()
                    .trim_matches(['"', '\''])
                    .trim()
                    .to_owned();
                if let Some(url) = css_urls(body).into_iter().next() {
                    let weight = parse_font_weight_descriptor(body);
                    let (italic, oblique) = parse_font_style_descriptor(body);
                    faces.push((family, url, weight, italic, oblique));
                }
            }
        }
        start = end + 1;
        if start >= css.len() {
            break;
        }
    }
    faces
}

/// Parses a `font-weight` descriptor from an `@font-face` body.
fn parse_font_weight_descriptor(body: &str) -> Option<u16> {
    let lower = body.to_ascii_lowercase();
    let at = lower.find("font-weight")?;
    let rest = body.get(at + "font-weight".len()..)?;
    let value = rest.split_once(':')?.1;
    let value = value.split([';', '}']).next()?.trim();
    if value.eq_ignore_ascii_case("bold") {
        return Some(700);
    }
    if value.eq_ignore_ascii_case("normal") {
        return Some(400);
    }
    value.split_whitespace().next()?.parse::<u16>().ok()
}

/// Parses a `font-style` descriptor from an `@font-face` body.
fn parse_font_style_descriptor(body: &str) -> (Option<bool>, Option<bool>) {
    let lower = body.to_ascii_lowercase();
    let Some(at) = lower.find("font-style") else {
        return (None, None);
    };
    let Some(rest) = body.get(at + "font-style".len()..) else {
        return (None, None);
    };
    let Some((_, value)) = rest.split_once(':') else {
        return (None, None);
    };
    let value = value
        .split([';', '}'])
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    if value.starts_with("italic") {
        (Some(true), Some(false))
    } else if value.starts_with("oblique") {
        (Some(false), Some(true))
    } else if value.starts_with("normal") {
        (Some(false), Some(false))
    } else {
        (None, None)
    }
}
