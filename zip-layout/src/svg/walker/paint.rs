//! Paint resolution and element geometry helpers of the walker.

use super::super::Walker;
use super::super::gradient::url_paint;
use super::super::length::{Matrix, parse_numbers};
use super::super::rules::style_of;
use super::super::values::{clip_bounds, percent_decode, property};
use std::collections::HashMap;
use zip_dom::{Namespace, NodeId};

impl Walker<'_> {
    /// Reports whether an element names an existing filter with no primitives.
    pub(super) fn has_empty_filter(&self, style: &HashMap<String, String>) -> bool {
        let Some(value) = style.get("filter") else {
            return false;
        };
        let Some((url, _)) = url_paint(value) else {
            return false;
        };
        let Some(fragment) = url.strip_prefix('#') else {
            return false;
        };
        let id = percent_decode(fragment);
        let Some(node) = self.document.find_by_id_of(self.document.root(), &id) else {
            return false;
        };
        if !self
            .document
            .element_name(node)
            .is_some_and(|name| name.eq_ignore_ascii_case("filter"))
        {
            return false;
        }
        !self.document.node(node).is_some_and(|current| {
            current.children().iter().any(|child| {
                self.document
                    .node(*child)
                    .and_then(|node| node.data().as_element())
                    .is_some()
            })
        })
    }

    /// Resolves one paint property against the current context paints.
    pub(super) fn context_paint(&self, style: &HashMap<String, String>, property: &str) -> String {
        let declared = style.get(property).map_or(
            if property == "stroke" {
                "none"
            } else {
                "black"
            },
            String::as_str,
        );
        let value = declared.trim();
        if value.eq_ignore_ascii_case("context-fill") {
            return self
                .context_fill
                .clone()
                .unwrap_or_else(|| "none".to_owned());
        }
        if value.eq_ignore_ascii_case("context-stroke") {
            return self
                .context_stroke
                .clone()
                .unwrap_or_else(|| "none".to_owned());
        }
        value.to_owned()
    }

    /// Returns the object bounding box of one basic shape in local user units.
    pub(super) fn element_box(
        &self,
        tag: &str,
        style: &HashMap<String, String>,
        font: f32,
    ) -> [f32; 4] {
        let x = property(style, "x", self.view_width, font).unwrap_or(0.0);
        let y = property(style, "y", self.view_height, font).unwrap_or(0.0);
        match tag {
            "rect" => {
                let width = property(style, "width", self.view_width, font).unwrap_or(0.0);
                let height = property(style, "height", self.view_height, font).unwrap_or(0.0);
                [x, y, width, height]
            }
            "circle" => {
                let cx = property(style, "cx", self.view_width, font).unwrap_or(0.0);
                let cy = property(style, "cy", self.view_height, font).unwrap_or(0.0);
                let r = property(style, "r", self.diagonal, font).unwrap_or(0.0);
                [cx - r, cy - r, 2.0 * r, 2.0 * r]
            }
            "ellipse" => {
                let cx = property(style, "cx", self.view_width, font).unwrap_or(0.0);
                let cy = property(style, "cy", self.view_height, font).unwrap_or(0.0);
                let rx = property(style, "rx", self.view_width, font).unwrap_or(0.0);
                let ry = property(style, "ry", self.view_height, font).unwrap_or(0.0);
                [cx - rx, cy - ry, 2.0 * rx, 2.0 * ry]
            }
            "line" => {
                let x1 = property(style, "x1", self.view_width, font).unwrap_or(0.0);
                let y1 = property(style, "y1", self.view_height, font).unwrap_or(0.0);
                let x2 = property(style, "x2", self.view_width, font).unwrap_or(0.0);
                let y2 = property(style, "y2", self.view_height, font).unwrap_or(0.0);
                [x1.min(x2), y1.min(y2), (x2 - x1).abs(), (y2 - y1).abs()]
            }
            "polyline" | "polygon" => {
                let points = style
                    .get("points")
                    .map(|text| parse_numbers(text))
                    .unwrap_or_default();
                let mut bounds = [
                    f32::INFINITY,
                    f32::INFINITY,
                    f32::NEG_INFINITY,
                    f32::NEG_INFINITY,
                ];
                for pair in points.chunks_exact(2) {
                    bounds[0] = bounds[0].min(pair[0]);
                    bounds[1] = bounds[1].min(pair[1]);
                    bounds[2] = bounds[2].max(pair[0]);
                    bounds[3] = bounds[3].max(pair[1]);
                }
                if bounds[0] > bounds[2] {
                    [0.0, 0.0, 0.0, 0.0]
                } else {
                    [
                        bounds[0],
                        bounds[1],
                        bounds[2] - bounds[0],
                        bounds[3] - bounds[1],
                    ]
                }
            }
            _ => [0.0, 0.0, self.view_width, self.view_height],
        }
    }

    /// Returns the world bounds of a rectangular `clip-path` reference, if any.
    pub(super) fn clip_path_bounds(
        &self,
        style: &HashMap<String, String>,
        matrix: &Matrix,
        font: f32,
    ) -> Option<[f32; 4]> {
        let value = style.get("clip-path")?.trim();
        let url = value.strip_prefix("url(")?.strip_suffix(')')?.trim();
        let fragment = url.strip_prefix('#')?;
        let id = percent_decode(fragment);
        let node = self.document.find_by_id_of(self.document.root(), &id)?;
        let element = self.document.node(node)?.data().as_element()?;
        if element.namespace() != Namespace::Svg || !element.name().eq_ignore_ascii_case("clippath")
        {
            return None;
        }
        let clip_style = style_of(self.document, node, self.rules, None, None);
        if clip_style
            .get("clippathunits")
            .is_some_and(|units| units.trim().eq_ignore_ascii_case("objectBoundingBox"))
        {
            return None;
        }
        let children = self
            .document
            .node(node)
            .map(|node| node.children().to_vec())
            .unwrap_or_default();
        let mut bounds: Option<[f32; 4]> = None;
        for child in children {
            let Some(child_element) = self
                .document
                .node(child)
                .and_then(|node| node.data().as_element())
            else {
                continue;
            };
            if child_element.namespace() != Namespace::Svg
                || !child_element.name().eq_ignore_ascii_case("rect")
            {
                continue;
            }
            let rect_style = style_of(self.document, child, self.rules, None, None);
            if rect_style.contains_key("clip-path") {
                continue;
            }
            let x = property(&rect_style, "x", self.view_width, font).unwrap_or(0.0);
            let y = property(&rect_style, "y", self.view_height, font).unwrap_or(0.0);
            let width = property(&rect_style, "width", self.view_width, font).unwrap_or(0.0);
            let height = property(&rect_style, "height", self.view_height, font).unwrap_or(0.0);
            if width <= 0.0 || height <= 0.0 {
                continue;
            }
            let rect_bounds = clip_bounds(matrix, width, height);
            let rect_bounds = if x != 0.0 || y != 0.0 {
                let shifted = Matrix::translate(x, y);
                let world = matrix.multiply(&shifted);
                clip_bounds(&world, width, height)
            } else {
                rect_bounds
            };
            bounds = Some(match bounds {
                Some(old) => [
                    old[0].min(rect_bounds[0]),
                    old[1].min(rect_bounds[1]),
                    old[2].max(rect_bounds[2]),
                    old[3].max(rect_bounds[3]),
                ],
                None => rect_bounds,
            });
        }
        bounds
    }

    /// Computes the style of a node from the styles of its ancestor elements.
    pub(super) fn inherited_style(&self, node: NodeId) -> HashMap<String, String> {
        let mut ancestors = Vec::new();
        let mut parent = self.document.node(node).and_then(|node| node.parent());
        while let Some(current) = parent {
            if self
                .document
                .node(current)
                .is_some_and(|node| node.data().as_element().is_some())
            {
                ancestors.push(current);
            }
            parent = self.document.node(current).and_then(|node| node.parent());
        }
        ancestors.reverse();
        let mut inherited: Option<HashMap<String, String>> = None;
        for ancestor in ancestors {
            let computed = style_of(
                self.document,
                ancestor,
                self.rules,
                inherited.as_ref(),
                None,
            );
            inherited = Some(computed);
        }
        style_of(self.document, node, self.rules, inherited.as_ref(), None)
    }
}
