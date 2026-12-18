//! Paint server resolution for SVG: gradients, patterns and paint values.

use super::Walker;
use super::length::{Matrix, parse_length, parse_transform};
use super::rules::style_of;
use super::values::{parse_opacity, parse_viewbox, percent_decode};
use crate::color;
use std::collections::HashMap;
use zip_dom::{Document, Namespace, NodeId};

/// Strips whitespace and quotes around the URL of a `url()` paint value.
pub(super) fn url_paint(text: &str) -> Option<(String, Option<&str>)> {
    let trimmed = text.trim();
    if trimmed.len() < 4 || !trimmed[..4].eq_ignore_ascii_case("url(") {
        return None;
    }
    let close = trimmed[4..].find(')')? + 4;
    let inside = trimmed[4..close].trim();
    let unquoted = if inside.len() >= 2
        && ((inside.starts_with('\'') && inside.ends_with('\''))
            || (inside.starts_with('"') && inside.ends_with('"')))
    {
        &inside[1..inside.len() - 1]
    } else {
        inside
    };
    let rest = trimmed[close + 1..].trim();
    Some((
        unquoted.trim().to_owned(),
        (!rest.is_empty()).then_some(rest),
    ))
}

/// One resolved gradient paint server.
struct Gradient {
    radial: bool,
    attrs: HashMap<String, String>,
    stops: Vec<(f32, [u8; 4])>,
    matrix: Matrix,
}

/// Reads one paint value, resolving local gradients and URL fallbacks.
impl Walker<'_> {
    pub(super) fn resolve_paint(
        &self,
        text: &str,
        current: Option<[u8; 4]>,
        bounds: [f32; 4],
    ) -> Option<[u8; 4]> {
        let Some((url, fallback)) = url_paint(text) else {
            return parse_paint(text, current);
        };
        if let Some(fragment) = url.strip_prefix('#') {
            let id = percent_decode(fragment);
            if let Some(node) = self.document.find_by_id_of(self.document.root(), &id) {
                let tag = self
                    .document
                    .element_name(node)
                    .unwrap_or_default()
                    .to_ascii_lowercase();
                if tag == "pattern" {
                    if let Some(color) = self.pattern_color(node, current, 0) {
                        return Some(color);
                    }
                } else if let Some(gradient) = self.gradient(node, current, 0) {
                    if gradient.matrix.determinant().abs() <= 1.0e-6 {
                        return fallback.and_then(|text| parse_paint(text, current));
                    }
                    if gradient.stops.is_empty() {
                        return None;
                    }
                    let first = gradient.stops[0].1;
                    if gradient.stops.iter().all(|(_, color)| *color == first) {
                        return Some(first);
                    }
                    if bounds[2] <= bounds[0] || bounds[3] <= bounds[1] {
                        return Some(gradient.stop_color(0.0));
                    }
                    let t = gradient.parameter([0.5, 0.5]);
                    return Some(gradient.stop_color(t));
                }
            }
        }
        fallback.and_then(|text| parse_paint(text, current))
    }

    /// Resolves one gradient element and its `href` template chain.
    fn gradient(&self, node: NodeId, current: Option<[u8; 4]>, depth: usize) -> Option<Gradient> {
        if depth > 16 {
            return None;
        }
        let element = self.document.node(node)?.data().as_element()?;
        if element.namespace() != Namespace::Svg {
            return None;
        }
        let tag = element.name().to_ascii_lowercase();
        let radial = match tag.as_str() {
            "lineargradient" => false,
            "radialgradient" => true,
            _ => return None,
        };
        if in_text_context(self.document, node) {
            return None;
        }
        let style = style_of(self.document, node, self.rules, None, None);
        let mut attrs = HashMap::new();
        let mut stops = Vec::new();
        if let Some(href) = style.get("href").or_else(|| style.get("xlink:href")) {
            let href = href.trim();
            if let Some(fragment) = href.strip_prefix('#') {
                let id = percent_decode(fragment);
                if let Some(parent) = self.document.find_by_id_of(self.document.root(), &id)
                    && parent != node
                    && let Some(inherited) = self.gradient(parent, current, depth + 1)
                {
                    attrs = inherited.attrs;
                    stops = inherited.stops;
                }
            }
        }
        for key in [
            "gradientunits",
            "gradienttransform",
            "x1",
            "y1",
            "x2",
            "y2",
            "cx",
            "cy",
            "r",
            "fx",
            "fy",
            "fr",
        ] {
            if let Some(value) = style.get(key)
                && !value.trim().is_empty()
            {
                attrs.insert(key.to_owned(), value.trim().to_owned());
            }
        }
        let own_stops = self.gradient_stops(node, current);
        if !own_stops.is_empty() {
            stops = own_stops;
        }
        let matrix = attrs
            .get("gradienttransform")
            .map_or_else(Matrix::identity, |text| parse_transform(text));
        Some(Gradient {
            radial,
            attrs,
            stops,
            matrix,
        })
    }

    /// Resolves one pattern element to the solid color its content paints.
    fn pattern_color(
        &self,
        node: NodeId,
        current: Option<[u8; 4]>,
        depth: usize,
    ) -> Option<[u8; 4]> {
        if depth > 8 || in_text_context(self.document, node) {
            return None;
        }
        let style = style_of(self.document, node, self.rules, None, None);
        if style
            .get("viewbox")
            .and_then(|value| parse_viewbox(value))
            .is_some_and(|box_| box_[2] <= 0.0 || box_[3] <= 0.0)
        {
            return None;
        }
        if let Some(transform) = style.get("patterntransform")
            && !transform.trim().is_empty()
            && parse_transform(transform).determinant().abs() <= 1.0e-6
        {
            return None;
        }
        let children = self
            .document
            .node(node)
            .map(|node| node.children().to_vec())
            .unwrap_or_default();
        for child in children.into_iter().rev() {
            let Some(element) = self
                .document
                .node(child)
                .and_then(|node| node.data().as_element())
            else {
                continue;
            };
            if element.namespace() != Namespace::Svg {
                continue;
            }
            if !element.name().eq_ignore_ascii_case("rect") {
                continue;
            }
            let child_style = style_of(self.document, child, self.rules, None, None);
            if let Some(color) = self.resolve_paint(
                child_style.get("fill").map_or("black", String::as_str),
                current,
                [0.0, 0.0, 1.0, 1.0],
            ) {
                return Some(color);
            }
        }
        if let Some(href) = style.get("href").or_else(|| style.get("xlink:href")) {
            let href = href.trim();
            if let Some(fragment) = href.strip_prefix('#') {
                let id = percent_decode(fragment);
                if let Some(parent) = self.document.find_by_id_of(self.document.root(), &id)
                    && parent != node
                {
                    return self.pattern_color(parent, current, depth + 1);
                }
            }
        }
        None
    }

    /// Reads the `<stop>` children of one gradient element.
    fn gradient_stops(&self, node: NodeId, current: Option<[u8; 4]>) -> Vec<(f32, [u8; 4])> {
        let mut stops = Vec::new();
        let children = self
            .document
            .node(node)
            .map(|node| node.children().to_vec())
            .unwrap_or_default();
        for child in children {
            let Some(element) = self
                .document
                .node(child)
                .and_then(|node| node.data().as_element())
            else {
                continue;
            };
            if element.namespace() != Namespace::Svg || !element.name().eq_ignore_ascii_case("stop")
            {
                continue;
            }
            let style = style_of(self.document, child, self.rules, None, None);
            let offset = style
                .get("offset")
                .and_then(|value| {
                    let value = value.trim();
                    if let Some(percent) = value.strip_suffix('%') {
                        percent.trim().parse::<f32>().ok().map(|v| v / 100.0)
                    } else {
                        value.parse::<f32>().ok()
                    }
                })
                .unwrap_or(0.0)
                .clamp(0.0, 1.0);
            let mut color = parse_paint(
                style.get("stop-color").map_or("black", String::as_str),
                current.or(Some([0, 0, 0, 255])),
            )
            .unwrap_or([0, 0, 0, 255]);
            let opacity = style
                .get("stop-opacity")
                .and_then(|value| parse_opacity(value))
                .unwrap_or(1.0);
            color[3] = (f32::from(color[3]) * opacity).round().clamp(0.0, 255.0) as u8;
            stops.push((offset, color));
        }
        stops.sort_by(|left, right| left.0.total_cmp(&right.0));
        stops
    }
}

/// Reports whether a paint server sits inside a `<text>` element.
fn in_text_context(document: &Document, node: NodeId) -> bool {
    let mut current = document.node(node).and_then(|node| node.parent());
    while let Some(id) = current {
        if document
            .element_name(id)
            .is_some_and(|name| name.eq_ignore_ascii_case("text"))
        {
            return true;
        }
        current = document.node(id).and_then(|node| node.parent());
    }
    false
}

impl Gradient {
    /// Returns the stop color at one gradient parameter, interpolating stops.
    fn stop_color(&self, t: f32) -> [u8; 4] {
        if self.stops.is_empty() {
            return [0, 0, 0, 0];
        }
        if t <= self.stops[0].0 {
            return self.stops[0].1;
        }
        for pair in self.stops.windows(2) {
            let (start, left) = pair[0];
            let (end, right) = pair[1];
            if t <= end {
                let span = end - start;
                let mix = if span <= 1.0e-6 {
                    0.0
                } else {
                    ((t - start) / span).clamp(0.0, 1.0)
                };
                let mut color = [0_u8; 4];
                for channel in 0..4 {
                    let a = f32::from(left[channel]);
                    let b = f32::from(right[channel]);
                    color[channel] = (a + (b - a) * mix).round().clamp(0.0, 255.0) as u8;
                }
                return color;
            }
        }
        self.stops[self.stops.len() - 1].1
    }

    /// Returns the gradient parameter of a point in unit bounding-box space.
    fn parameter(&self, point: [f32; 2]) -> f32 {
        let Some(inverse) = self.matrix.inverse() else {
            return 0.0;
        };
        let local = inverse.apply(point);
        let number = |key: &str, default: f32| -> f32 {
            self.attrs.get(key).map_or(default, |value| {
                parse_length(value, 1.0, 16.0).unwrap_or(default)
            })
        };
        if self.radial {
            let cx = number("cx", 0.5);
            let cy = number("cy", 0.5);
            let r = number("r", 0.5).max(1.0e-6);
            ((local[0] - cx).powi(2) + (local[1] - cy).powi(2)).sqrt() / r
        } else {
            let x1 = number("x1", 0.0);
            let y1 = number("y1", 0.0);
            let x2 = number("x2", 1.0);
            let y2 = number("y2", 0.0);
            let dx = x2 - x1;
            let dy = y2 - y1;
            let length = dx * dx + dy * dy;
            if length <= 1.0e-12 {
                0.0
            } else {
                ((local[0] - x1) * dx + (local[1] - y1) * dy) / length
            }
        }
    }
}

/// Reads a paint value: `none`, a color, `currentColor`, or a `url()` with an
/// optional fallback color after it.
pub(super) fn parse_paint(text: &str, current: Option<[u8; 4]>) -> Option<[u8; 4]> {
    let text = text.trim();
    if text.eq_ignore_ascii_case("none") {
        return None;
    }
    if text.eq_ignore_ascii_case("currentcolor") {
        return current;
    }
    if text.len() >= 4 && text[..4].eq_ignore_ascii_case("url(") {
        let close = text.find(')')?;
        let fallback = text[close + 1..].trim();
        if fallback.is_empty() {
            return None;
        }
        return parse_paint(fallback, current);
    }
    color::parse(text)
}
