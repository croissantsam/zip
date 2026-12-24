//! Page rendering and the resources that rendering reads.

use super::{Page, elapsed_us};
use std::collections::HashMap;
use std::sync::Arc;
use std::time::Instant;
use zip_base::ViewportSize;
use zip_dom::{Document, NodeId};
use zip_layout::{FontSet, Layout};
use zip_paint::{ApngAnimation, AvifAnimation, GifAnimation, RgbaImage};

/// One animated image of a page, selected by the paint time.
#[derive(Clone)]
enum ImageAnimation {
    Gif(Arc<GifAnimation>),
    Avif(Arc<AvifAnimation>),
    Png(Arc<ApngAnimation>),
}

impl ImageAnimation {
    /// Returns the frame shown at one page time.
    fn frame_at(&self, milliseconds: u64) -> Option<RgbaImage> {
        match self {
            Self::Gif(animation) => animation.frame_at(milliseconds),
            Self::Avif(animation) => animation.frame_at(milliseconds),
            Self::Png(animation) => animation.frame_at(milliseconds),
        }
    }
}

/// One SVG image resource that carries SMIL animations.
///
/// The image is re-decoded at the page time of each render, so a `<set>` or
/// `<animate>` inside the SVG advances with the page clock.
#[derive(Clone)]
struct AnimatedSvg {
    bytes: Vec<u8>,
    url: String,
    requested: String,
    width: u32,
    height: u32,
    preserve: Option<String>,
}

/// Returns true when SVG bytes hold at least one SMIL animation element.
fn has_svg_animation(bytes: &[u8]) -> bool {
    let text = String::from_utf8_lossy(bytes);
    text.contains("<set") || text.contains("<animate")
}

/// The layout, fonts, still images and animations of one render.
type RenderInputs = (
    Layout,
    FontSet,
    HashMap<String, Arc<RgbaImage>>,
    HashMap<String, ImageAnimation>,
    HashMap<String, AnimatedSvg>,
);

/// The layout and decoded resources of the last render of a page.
pub(crate) struct RenderCache {
    pub(crate) fingerprint: u64,
    pub(crate) viewport: ViewportSize,
    pub(crate) device_scale: f32,
    pub(crate) fonts_revision: u64,
    pub(crate) layout: Layout,
    pub(crate) fonts: FontSet,
    pub(crate) images: HashMap<String, Arc<RgbaImage>>,
    animations: HashMap<String, ImageAnimation>,
    animated_svgs: HashMap<String, AnimatedSvg>,
}

/// The largest canvas height, in device pixels, that [`Page::render_full`]
/// allocates.
///
/// The cap bounds memory: a 900 pixel wide page at this height takes about
/// 59 MiB at scale 1. A page taller than this scrolls only up to the cap.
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
        self.render_at(0)
    }

    /// Renders the page at one page time, in milliseconds.
    ///
    /// The image of an animated GIF is the frame shown at that time; a still
    /// image ignores the time. [`Page::render`] is `render_at(0)`. The time is
    /// page time, not wall-clock time: the host chooses it.
    #[must_use]
    pub fn render_at(&self, milliseconds: u64) -> Option<RgbaImage> {
        let (mut layout, fonts, mut images, animations, animated_svgs) = self.render_inputs();
        for (url, animation) in &animations {
            if let Some(frame) = animation.frame_at(milliseconds) {
                images.insert(url.clone(), Arc::new(frame));
            }
        }
        // An animated SVG image follows the page clock. Re-decode each one at
        // this time; the still image in the cache stays the base frame.
        if let Some(loader) = self.resource_loader.as_ref() {
            for (lookup, svg) in &animated_svgs {
                let load = |resource: &str| {
                    self.load_resource_cached(
                        loader,
                        &resolve_resource(Some(&svg.requested), resource),
                    )
                };
                if let Some(image) = crate::svg_image::decode_svg_image(
                    &svg.bytes,
                    &svg.url,
                    &load,
                    Some((svg.width, svg.height)),
                    svg.preserve.as_deref(),
                    Some(milliseconds as f64 / 1000.0),
                ) {
                    images.insert(lookup.clone(), Arc::new(image));
                }
            }
        }
        let scale = self.device_scale;
        layout.scale(scale);
        let size = ViewportSize::new(
            scaled_dim(self.viewport.width(), scale),
            scaled_dim(self.viewport.height(), scale),
        );
        let started = Instant::now();
        let painted = zip_paint::paint_with_images(&layout, size, &fonts, &images);
        self.metrics.borrow_mut().paint_us = elapsed_us(started.elapsed());
        painted
    }

    /// Renders the whole page, not only the viewport.
    ///
    /// The image is as wide as the viewport and as tall as the page content,
    /// at least the viewport height and at most [`MAX_FULL_HEIGHT`] pixels. A
    /// host shows a window on this image and scrolls it. Returns `None` when
    /// the viewport has a zero side or the buffer does not fit.
    #[must_use]
    pub fn render_full(&self) -> Option<RgbaImage> {
        let (mut layout, fonts, images, _animations, _animated_svgs) = self.render_inputs();
        let scale = self.device_scale;
        let height =
            scaled_dim(layout.content_height(self.viewport.height()), scale).min(MAX_FULL_HEIGHT);
        layout.scale(scale);
        let size = ViewportSize::new(scaled_dim(self.viewport.width(), scale), height);
        let started = Instant::now();
        let painted = zip_paint::paint_with_images(&layout, size, &fonts, &images);
        self.metrics.borrow_mut().paint_us = elapsed_us(started.elapsed());
        painted
    }

    /// Returns the layout, fonts and images of the page, from the render cache
    /// when the document, viewport, device scale and fonts did not change.
    fn render_inputs(&self) -> RenderInputs {
        let fingerprint = self
            .document
            .as_ref()
            .map(document_fingerprint)
            .unwrap_or(0)
            ^ self
                .svg_animations_revision
                .wrapping_mul(0x9e37_79b9_7f4a_7c15)
            ^ self.webvtt_revision.wrapping_mul(0x517c_c1b7_2722_0a95);
        if let Some(cached) = self.render_cache.borrow().as_ref()
            && cached.fingerprint == fingerprint
            && cached.viewport == self.viewport
            && cached.device_scale == self.device_scale
            && cached.fonts_revision == self.fonts_revision
        {
            return (
                cached.layout.clone(),
                cached.fonts.clone(),
                cached.images.clone(),
                cached.animations.clone(),
                cached.animated_svgs.clone(),
            );
        }
        let started = Instant::now();
        let (layout, fonts, images, animations, animated_svgs) = self.layout_and_images();
        self.metrics.borrow_mut().style_layout_us = elapsed_us(started.elapsed());
        *self.render_cache.borrow_mut() = Some(RenderCache {
            fingerprint,
            viewport: self.viewport,
            device_scale: self.device_scale,
            fonts_revision: self.fonts_revision,
            layout: layout.clone(),
            fonts: fonts.clone(),
            images: images.clone(),
            animations: animations.clone(),
            animated_svgs: animated_svgs.clone(),
        });
        (layout, fonts, images, animations, animated_svgs)
    }

    /// Lays out the page and loads the fonts and images that painting reads.
    fn layout_and_images(&self) -> RenderInputs {
        let mut fonts = self.fonts.borrow().clone();
        let mut images = HashMap::new();
        let mut animations: HashMap<String, ImageAnimation> = HashMap::new();
        let mut sizes = HashMap::new();
        let mut svg_sources: HashMap<String, Vec<u8>> = HashMap::new();
        let mut animated_svgs: HashMap<String, AnimatedSvg> = HashMap::new();
        let mut resolved = None;
        let mut densities: HashMap<String, f32> = HashMap::new();
        let mut layout = match self.document.as_ref() {
            Some(original) => {
                let external_svg = crate::svg_resources::has_external_svg_reference(original)
                    && self.resource_loader.is_some();
                let srcset = uses_srcset(original);
                let webvtt = self.webvtt_snapshot.borrow().clone();
                let has_cues = !webvtt.cues.is_empty();
                let document = if external_svg || srcset || has_cues {
                    let mut copy = original.clone();
                    if has_cues {
                        crate::webvtt_render::decorate(&mut copy, &webvtt);
                    }
                    if external_svg && let Some(loader) = self.resource_loader.as_ref() {
                        let load = |url: &str| (loader.0)(url);
                        crate::svg_resources::inline_external_svg_resources(&mut copy, &load);
                    }
                    if srcset {
                        apply_srcset(
                            &mut copy,
                            self.device_scale,
                            self.viewport.width(),
                            &mut densities,
                        );
                    }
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
                            if let Some(bytes) = self.load_resource_cached(loader, &requested) {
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
                        let Some(bytes) = self.load_resource_cached(loader, &requested) else {
                            continue;
                        };
                        let load = |resource: &str| {
                            self.load_resource_cached(
                                loader,
                                &resolve_resource(Some(&requested), resource),
                            )
                        };
                        let content = content_hash(&bytes);
                        let animation =
                            if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
                                zip_paint::decode_gif_animation(&bytes)
                                    .map(|animation| ImageAnimation::Gif(Arc::new(animation)))
                            } else if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
                                zip_paint::decode_apng_animation(&bytes)
                                    .map(|animation| ImageAnimation::Png(Arc::new(animation)))
                            } else {
                                zip_paint::decode_avif_animation(&bytes)
                                    .map(|animation| ImageAnimation::Avif(Arc::new(animation)))
                            };
                        let svg_key = format!("s:{url}#{content:016x}");
                        let bitmap_key = format!("b:{url}#{content:016x}");
                        let cached_svg = self.image_cache.borrow().get(&svg_key);
                        let cached_bitmap = if cached_svg.is_none() {
                            self.image_cache.borrow().get(&bitmap_key)
                        } else {
                            None
                        };
                        if let Some(decoded) = cached_svg.as_ref().or(cached_bitmap.as_ref()) {
                            let is_svg = cached_svg.is_some();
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
                            let density = densities.get(&url).copied().unwrap_or(1.0);
                            sizes.insert(
                                url.clone(),
                                zip_layout::ImageSize {
                                    width: css_size(decoded.width(), density),
                                    height: css_size(decoded.height(), density),
                                    width_auto,
                                    height_auto,
                                    ratio,
                                },
                            );
                            if is_svg {
                                svg_sources.insert(url.clone(), bytes);
                            }
                            if let Some(animation) = animation {
                                animations.insert(url.clone(), animation);
                            }
                            images.insert(url, Arc::clone(decoded));
                            continue;
                        }
                        let mut decoded = match &animation {
                            Some(animation) => animation.frame_at(0),
                            None => zip_paint::decode_image(&bytes),
                        };
                        let is_svg =
                            decoded.is_none() && crate::svg_image::looks_like_svg_bytes(&bytes);
                        if is_svg {
                            decoded = crate::svg_image::decode_svg_image(
                                &bytes, &url, &load, None, None, None,
                            );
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
                        let density = densities.get(&url).copied().unwrap_or(1.0);
                        sizes.insert(
                            url.clone(),
                            zip_layout::ImageSize {
                                width: css_size(decoded.width(), density),
                                height: css_size(decoded.height(), density),
                                width_auto,
                                height_auto,
                                ratio,
                            },
                        );
                        let shared = Arc::new(decoded);
                        let key = if is_svg {
                            svg_sources.insert(url.clone(), bytes);
                            svg_key
                        } else {
                            bitmap_key
                        };
                        self.image_cache
                            .borrow_mut()
                            .insert(key, Arc::clone(&shared));
                        if let Some(animation) = animation {
                            animations.insert(url.clone(), animation);
                        }
                        images.insert(url, shared);
                    }
                }
                zip_layout::layout_page_with_animations(
                    document,
                    self.viewport,
                    &fonts,
                    &sizes,
                    &self.svg_animations.borrow(),
                )
            }
            None => zip_layout::Layout::default(),
        };
        // Bitmaps stay decoded at their native size: the painter samples them
        // into the device-pixel rectangle, so one copy serves every render and
        // every scale. SVG shapes have no native pixels, so each is rasterized
        // at the size it paints at in device pixels.
        let scale = self.device_scale;
        if !svg_sources.is_empty()
            && let Some(loader) = self.resource_loader.as_ref()
        {
            for target in image_targets(&mut layout, scale) {
                let loaded;
                let requested = resolve_resource(self.url.as_deref(), &target.url);
                let bytes = if let Some(bytes) = svg_sources.get(&target.url) {
                    bytes.as_slice()
                } else {
                    let Some(bytes) = self.load_resource_cached(loader, &requested) else {
                        if let Some(original) = images.get(&target.url).cloned() {
                            images.insert(target.lookup.clone(), original);
                        }
                        continue;
                    };
                    loaded = bytes;
                    loaded.as_slice()
                };
                let preserve_key = target.preserve.as_deref().unwrap_or("");
                let key = format!(
                    "s:{}#{:016x}@{}x{}@{preserve_key}",
                    target.url,
                    content_hash(bytes),
                    target.width,
                    target.height
                );
                if let Some(cached) = self.image_cache.borrow().get(&key) {
                    images.insert(target.lookup.clone(), cached);
                    continue;
                }
                let load = |resource: &str| {
                    self.load_resource_cached(loader, &resolve_resource(Some(&requested), resource))
                };
                if !svg_sources.contains_key(&target.url)
                    && !crate::svg_image::looks_like_svg_bytes(bytes)
                {
                    if let Some(original) = images.get(&target.url).cloned() {
                        images.insert(target.lookup.clone(), original);
                    }
                    continue;
                }
                if has_svg_animation(bytes) {
                    animated_svgs.insert(
                        target.lookup.clone(),
                        AnimatedSvg {
                            bytes: bytes.to_vec(),
                            url: target.url.clone(),
                            requested: requested.clone(),
                            width: target.width,
                            height: target.height,
                            preserve: target.preserve.clone(),
                        },
                    );
                }
                if let Some(image) = crate::svg_image::decode_svg_image(
                    bytes,
                    &target.url,
                    &load,
                    Some((target.width, target.height)),
                    target.preserve.as_deref(),
                    None,
                ) {
                    let shared = Arc::new(image);
                    self.image_cache
                        .borrow_mut()
                        .insert(key, Arc::clone(&shared));
                    images.insert(target.lookup, shared);
                } else if let Some(original) = images.get(&target.url).cloned() {
                    images.insert(target.lookup.clone(), original);
                }
            }
        }
        (layout, fonts, images, animations, animated_svgs)
    }
}

/// Returns a CSS pixel length in device pixels, rounded to a whole pixel.
fn scaled_dim(length: u32, scale: f32) -> u32 {
    ((length as f32) * scale).round().max(1.0) as u32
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

/// Returns the painted pixel size of each SVG image URL in one layout, in
/// device pixels.
/// One SVG image rasterization target.
///
/// `url` is the source URL of the resource. `lookup` is the key the painter
/// uses in the image map: the URL itself for a block image, and a key that
/// includes the size and `preserveAspectRatio` for an SVG `<image>` shape, so
/// two shapes of the same resource with different fit settings do not share
/// one raster.
struct ImageTarget {
    url: String,
    lookup: String,
    width: u32,
    height: u32,
    preserve: Option<String>,
}

fn image_targets(layout: &mut Layout, scale: f32) -> Vec<ImageTarget> {
    let urls = layout.image_urls();
    let mut blocks: HashMap<String, (u32, u32)> = HashMap::new();
    let record = |layer: Option<&zip_layout::ImageLayer>,
                  urls: &[String],
                  targets: &mut HashMap<String, (u32, u32)>| {
        let Some(layer) = layer else {
            return;
        };
        let Some(url) = urls.get(layer.resource as usize) else {
            return;
        };
        let width = (layer.width * scale).ceil().clamp(1.0, 8192.0) as u32;
        let height = (layer.height * scale).ceil().clamp(1.0, 8192.0) as u32;
        let entry = targets.entry(url.clone()).or_insert((width, height));
        if u64::from(width) * u64::from(height) > u64::from(entry.0) * u64::from(entry.1) {
            *entry = (width, height);
        }
    };
    if let Some(root) = layout.root().as_ref() {
        record(root.background_image.as_ref(), urls, &mut blocks);
        record(root.background_image2.as_ref(), urls, &mut blocks);
        record(root.content_image.as_ref(), urls, &mut blocks);
    }
    if let Some(body) = layout.body().as_ref() {
        record(body.background_image.as_ref(), urls, &mut blocks);
        record(body.background_image2.as_ref(), urls, &mut blocks);
        record(body.content_image.as_ref(), urls, &mut blocks);
    }
    for block in layout.children() {
        record(block.background_image.as_ref(), urls, &mut blocks);
        record(block.background_image2.as_ref(), urls, &mut blocks);
        record(block.content_image.as_ref(), urls, &mut blocks);
    }
    let mut out: Vec<ImageTarget> = blocks
        .into_iter()
        .map(|(url, (width, height))| ImageTarget {
            lookup: url.clone(),
            url,
            width,
            height,
            preserve: None,
        })
        .collect();
    let mut seen: HashMap<String, ()> = HashMap::new();
    let mut registered: Vec<String> = Vec::new();
    for shape in layout.svg_shapes_mut() {
        let Some(image) = &mut shape.image else {
            continue;
        };
        let mut min = [f32::INFINITY, f32::INFINITY];
        let mut max = [f32::NEG_INFINITY, f32::NEG_INFINITY];
        for corner in &image.corners {
            min[0] = min[0].min(corner[0]);
            min[1] = min[1].min(corner[1]);
            max[0] = max[0].max(corner[0]);
            max[1] = max[1].max(corner[1]);
        }
        if max[0] <= min[0] || max[1] <= min[1] {
            continue;
        }
        let width = ((max[0] - min[0]) * scale).ceil().clamp(1.0, 8192.0) as u32;
        let height = ((max[1] - min[1]) * scale).ceil().clamp(1.0, 8192.0) as u32;
        let url = image.url.clone();
        let preserve = image.preserve.clone();
        let lookup = format!("{url}#{width}x{height}@{preserve}");
        image.url = lookup.clone();
        if seen.insert(lookup.clone(), ()).is_none() {
            registered.push(lookup.clone());
            out.push(ImageTarget {
                url,
                lookup,
                width,
                height,
                preserve: Some(preserve),
            });
        }
    }
    // The painter finds an embedded image by its variant key in the image URL
    // list, so register every key that a shape now names.
    for lookup in registered {
        layout.register_image_url(&lookup);
    }
    out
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
        let is_svg_image = tag.eq_ignore_ascii_case("image");
        let is_style = tag.eq_ignore_ascii_case("style");
        for attribute in element.attributes() {
            if is_image && attribute.name().eq_ignore_ascii_case("src") {
                let value = attribute.value().trim();
                if !value.is_empty() {
                    urls.push(value.to_owned());
                }
            }
            if is_svg_image && attribute.name().eq_ignore_ascii_case("href") {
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

/// Converts a decoded pixel size to CSS pixels for a density.
fn css_size(pixels: u32, density: f32) -> u32 {
    let scaled = (pixels as f32 / density).round();
    if scaled.is_finite() && scaled >= 1.0 {
        scaled as u32
    } else {
        pixels.max(1)
    }
}

/// A 64-bit content hash (FNV-1a) used as the shared image cache key.
fn content_hash(bytes: &[u8]) -> u64 {
    let mut hash = 0xcbf2_9ce4_8422_2325_u64;
    for byte in bytes {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    hash
}

/// Hashes the structure, text and attributes of the document.
fn document_fingerprint(document: &Document) -> u64 {
    let mut hash = 0xcbf2_9ce4_8422_2325_u64;
    hash_node(document, document.root(), &mut hash);
    hash
}

fn hash_bytes(hash: &mut u64, bytes: &[u8]) {
    for byte in bytes {
        *hash ^= u64::from(*byte);
        *hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
}

fn hash_byte(hash: &mut u64, byte: u8) {
    hash_bytes(hash, &[byte]);
}

fn hash_node(document: &Document, node: NodeId, hash: &mut u64) {
    let Some(current) = document.node(node) else {
        return;
    };
    if let Some(element) = current.as_element() {
        hash_byte(hash, 1);
        hash_bytes(hash, element.qualified_name().as_bytes());
        for attribute in element.attributes() {
            hash_byte(hash, 2);
            hash_bytes(hash, attribute.name().as_bytes());
            hash_byte(hash, 3);
            hash_bytes(hash, attribute.value().as_bytes());
        }
    } else if let Some(text) = current.data().as_text() {
        hash_byte(hash, 4);
        hash_bytes(hash, text.as_bytes());
    } else {
        hash_byte(hash, 5);
    }
    let children = current.children();
    hash_bytes(hash, &(children.len() as u64).to_le_bytes());
    for child in children {
        hash_node(document, *child, hash);
    }
}

/// Reports whether the document has an `img` with a `srcset` attribute.
fn uses_srcset(document: &Document) -> bool {
    let mut stack = vec![document.root()];
    while let Some(node) = stack.pop() {
        let Some(current) = document.node(node) else {
            continue;
        };
        if let Some(element) = current.as_element()
            && element.qualified_name().eq_ignore_ascii_case("img")
            && element.attributes().iter().any(|attribute| {
                attribute.name().eq_ignore_ascii_case("srcset")
                    && !attribute.value().trim().is_empty()
            })
        {
            return true;
        }
        stack.extend(current.children().iter().copied());
    }
    false
}

/// Chooses the `srcset` candidate of every `img` at the device scale, writes it
/// into the copied document's `src` attribute, and records its density.
fn apply_srcset(
    document: &mut Document,
    scale: f32,
    viewport_width: u32,
    densities: &mut HashMap<String, f32>,
) {
    let mut images = Vec::new();
    let mut stack = vec![document.root()];
    while let Some(node) = stack.pop() {
        let Some(current) = document.node(node) else {
            continue;
        };
        if let Some(element) = current.as_element()
            && element.qualified_name().eq_ignore_ascii_case("img")
        {
            let mut src = None;
            let mut srcset = None;
            let mut sizes = None;
            for attribute in element.attributes() {
                let name = attribute.name();
                if name.eq_ignore_ascii_case("src") {
                    src = Some(attribute.value().trim().to_owned());
                } else if name.eq_ignore_ascii_case("srcset") {
                    srcset = Some(attribute.value().to_owned());
                } else if name.eq_ignore_ascii_case("sizes") {
                    sizes = Some(attribute.value().to_owned());
                }
            }
            images.push((node, src, srcset, sizes));
        }
        stack.extend(current.children().iter().copied());
    }
    for (node, src, srcset, sizes) in images {
        let Some(srcset) = srcset.as_deref() else {
            continue;
        };
        if srcset.trim().is_empty() {
            continue;
        }
        if let Some((url, density)) = choose_source(
            src.as_deref(),
            srcset,
            sizes.as_deref(),
            scale,
            viewport_width,
        ) {
            let _ = document.set_attribute_preserving_case(node, "src", &url);
            densities.insert(url, density);
        }
    }
}

/// One parsed `srcset` candidate.
struct Candidate {
    url: String,
    density: Option<f32>,
    width: Option<u32>,
}

/// Parses `srcset` entries with `x` or `w` descriptors.
fn parse_srcset(text: &str) -> Vec<Candidate> {
    let mut candidates = Vec::new();
    for entry in text.split(',') {
        let mut words = entry.split_whitespace();
        let Some(url) = words.next() else {
            continue;
        };
        let descriptor = words.next();
        let mut candidate = Candidate {
            url: url.to_owned(),
            density: None,
            width: None,
        };
        match descriptor {
            None => candidate.density = Some(1.0),
            Some(value) => {
                let lower = value.to_ascii_lowercase();
                if let Some(number) = lower.strip_suffix('x') {
                    match number.trim().parse::<f32>() {
                        Ok(density) if density > 0.0 => candidate.density = Some(density),
                        _ => continue,
                    }
                } else if let Some(number) = lower.strip_suffix('w') {
                    match number.trim().parse::<u32>() {
                        Ok(width) if width > 0 => candidate.width = Some(width),
                        _ => continue,
                    }
                } else {
                    continue;
                }
            }
        }
        candidates.push(candidate);
    }
    candidates
}

/// Picks the candidate that best fits the device scale.
fn choose_source(
    src: Option<&str>,
    srcset: &str,
    sizes: Option<&str>,
    scale: f32,
    viewport_width: u32,
) -> Option<(String, f32)> {
    let candidates = parse_srcset(srcset);
    if candidates.is_empty() {
        return src.map(|url| (url.to_owned(), 1.0));
    }
    let has_widths = candidates.iter().any(|candidate| candidate.width.is_some());
    if has_widths {
        let slot = sizes
            .and_then(|value| pick_size(value, viewport_width))
            .unwrap_or(viewport_width as f32)
            .max(1.0);
        let target = slot * scale.max(0.5);
        let mut best: Option<&Candidate> = None;
        for candidate in candidates
            .iter()
            .filter(|candidate| candidate.width.is_some())
        {
            let width = candidate.width.unwrap_or(0) as f32;
            match best {
                None => best = Some(candidate),
                Some(current) => {
                    let current_width = current.width.unwrap_or(0) as f32;
                    let better = if current_width >= target {
                        width >= target && width < current_width
                    } else {
                        width > current_width
                    };
                    if better {
                        best = Some(candidate);
                    }
                }
            }
        }
        if let Some(candidate) = best {
            let width = candidate.width.unwrap_or(1) as f32;
            return Some((candidate.url.clone(), (width / slot).max(0.01)));
        }
    }
    let mut best: Option<&Candidate> = None;
    for candidate in candidates
        .iter()
        .filter(|candidate| candidate.density.is_some())
    {
        let density = candidate.density.unwrap_or(1.0);
        match best {
            None => best = Some(candidate),
            Some(current) => {
                let current_density = current.density.unwrap_or(1.0);
                let better = if current_density >= scale {
                    density >= scale && density < current_density
                } else {
                    density > current_density
                };
                if better {
                    best = Some(candidate);
                }
            }
        }
    }
    if let Some(candidate) = best {
        return Some((candidate.url.clone(), candidate.density.unwrap_or(1.0)));
    }
    src.map(|url| (url.to_owned(), 1.0))
}

/// Picks the `sizes` slot width in CSS pixels for a viewport width.
fn pick_size(sizes: &str, viewport_width: u32) -> Option<f32> {
    let viewport = viewport_width as f32;
    let mut fallback = None;
    for entry in sizes.split(',') {
        let entry = entry.trim();
        if entry.is_empty() {
            continue;
        }
        let (condition, value) = if let Some(rest) = entry.strip_prefix('(') {
            let Some(close) = rest.find(')') else {
                continue;
            };
            let condition = &rest[..close];
            let value = rest[close + 1..].trim();
            (Some(condition), value)
        } else {
            (None, entry)
        };
        let length = value.split_whitespace().next().unwrap_or("").trim();
        let lower = length.to_ascii_lowercase();
        let slot = if let Some(px) = lower.strip_suffix("px") {
            px.trim().parse::<f32>().ok()
        } else if let Some(vw) = lower.strip_suffix("vw") {
            vw.trim()
                .parse::<f32>()
                .ok()
                .map(|value| value * viewport / 100.0)
        } else {
            None
        };
        let Some(slot) = slot else {
            continue;
        };
        match condition {
            None => {
                fallback = Some(slot);
                break;
            }
            Some(condition) if media_matches(condition, viewport) => return Some(slot),
            Some(_) => {}
        }
    }
    fallback
}

/// Evaluates the simple `(min-width: Npx)` and `(max-width: Npx)` queries.
fn media_matches(condition: &str, viewport: f32) -> bool {
    let lower = condition.to_ascii_lowercase();
    let Some((name, value)) = lower.split_once(':') else {
        return true;
    };
    let value = value.trim();
    let Some(px) = value.strip_suffix("px") else {
        return true;
    };
    let Ok(limit) = px.trim().parse::<f32>() else {
        return true;
    };
    match name.trim() {
        "min-width" => viewport >= limit,
        "max-width" => viewport <= limit,
        _ => true,
    }
}
