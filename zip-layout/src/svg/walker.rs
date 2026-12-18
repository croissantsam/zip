//! The SVG element walker and shape emission.

mod markers;
mod paint;
mod shapes;
mod use_chain;

use super::Walker;
use super::gradient::parse_paint;
use super::length::{Matrix, parse_length, parse_transform};
use super::rules::style_of;
use super::values::{
    apply_alpha, intersect_clip, origin_in_box, parse_dashes, parse_opacity, property,
};
use crate::types::{LineCap, LineJoin, SvgShape};
use std::collections::HashMap;
use zip_dom::{Namespace, NodeId};

impl Walker<'_> {
    pub(super) fn walk(
        &mut self,
        node: NodeId,
        parent_style: Option<&HashMap<String, String>>,
        parent_font: f32,
        parent_matrix: Matrix,
        outer: bool,
        shadow_root: Option<NodeId>,
    ) {
        let Some(element) = self
            .document
            .node(node)
            .and_then(|node| node.data().as_element())
        else {
            return;
        };
        if element.namespace() != Namespace::Svg {
            return;
        }
        let tag = element.name().to_ascii_lowercase();
        let style = style_of(self.document, node, self.rules, parent_style, shadow_root);
        if style
            .get("display")
            .is_some_and(|value| value.trim().eq_ignore_ascii_case("none"))
        {
            return;
        }
        if style
            .get("requiredextensions")
            .is_some_and(|value| value.trim().is_empty())
        {
            return;
        }
        if self.has_empty_filter(&style) {
            return;
        }
        let font = style
            .get("font-size")
            .and_then(|value| parse_length(value, parent_font, parent_font))
            .filter(|value| *value > 0.0)
            .unwrap_or(parent_font);
        if tag == "svg" && !outer {
            self.nested_svg(node, &style, font, parent_matrix, shadow_root);
            return;
        }
        let local = if outer {
            Matrix::identity()
        } else {
            let raw = style
                .get("transform")
                .map_or_else(Matrix::identity, |text| parse_transform(text));
            if style.contains_key("transform-origin") {
                let fill_box = style.get("transform-box").is_some_and(|value| {
                    let value = value.trim().to_ascii_lowercase();
                    value == "fill-box" || value == "content-box" || value == "border-box"
                });
                let box_ = if fill_box {
                    self.element_box(&tag, &style, font)
                } else {
                    [0.0, 0.0, self.view_width, self.view_height]
                };
                let origin = origin_in_box(
                    style.get("transform-origin").map(String::as_str),
                    box_,
                    font,
                );
                Matrix::translate(origin[0], origin[1])
                    .multiply(&raw)
                    .multiply(&Matrix::translate(-origin[0], -origin[1]))
            } else {
                raw
            }
        };
        let matrix = parent_matrix.multiply(&local);
        let saved_clip = self.clip;
        if let Some(bounds) = self.clip_path_bounds(&style, &matrix, font) {
            self.clip = intersect_clip(self.clip, bounds);
        }
        let shape_start = self.shapes.len();
        match tag.as_str() {
            "svg" | "g" | "a" => {
                let children = self
                    .document
                    .node(node)
                    .map(|node| node.children().to_vec())
                    .unwrap_or_default();
                for child in children {
                    self.walk(child, Some(&style), font, matrix, false, shadow_root);
                }
            }
            "switch" => {
                if let Some(child) = self.switch_child(node, shadow_root) {
                    self.walk(child, Some(&style), font, matrix, false, shadow_root);
                }
            }
            "use" => self.use_element(node, &style, font, matrix),
            "rect" => self.rect(&style, font, matrix),
            "circle" => self.circle(&style, font, matrix),
            "ellipse" => self.ellipse(&style, font, matrix),
            "line" => self.line(&style, font, matrix),
            "polyline" => self.polyline(&style, font, matrix, false),
            "polygon" => self.polyline(&style, font, matrix, true),
            "path" => self.path(&style, font, matrix),
            _ => {}
        }
        let z_index = style
            .get("z-index")
            .and_then(|value| value.trim().parse::<i32>().ok())
            .filter(|value| *value != 0);
        if let Some(z_index) = z_index
            && self.shapes.len() > shape_start
        {
            let group = self.shapes.split_off(shape_start);
            if z_index < 0 {
                self.behind.push((z_index, group));
            } else {
                self.ahead.push((z_index, group));
            }
        }
        self.clip = saved_clip;
    }

    /// Picks the first rendered child of a `<switch>` element.
    pub(super) fn switch_child(&self, node: NodeId, shadow_root: Option<NodeId>) -> Option<NodeId> {
        let children = self.document.node(node)?.children().to_vec();
        for child in children {
            let Some(element) = self
                .document
                .node(child)
                .and_then(|current| current.data().as_element())
            else {
                continue;
            };
            if element.namespace() != Namespace::Svg {
                continue;
            }
            let child_style = style_of(self.document, child, self.rules, None, shadow_root);
            if child_style
                .get("requiredextensions")
                .is_some_and(|value| value.trim().is_empty())
            {
                continue;
            }
            if child_style
                .get("display")
                .is_some_and(|value| value.trim().eq_ignore_ascii_case("none"))
            {
                continue;
            }
            return Some(child);
        }
        None
    }

    pub(super) fn push(
        &mut self,
        subpaths: Vec<(Vec<[f32; 2]>, bool)>,
        style: &HashMap<String, String>,
        font: f32,
        matrix: Matrix,
    ) {
        let mut transformed = Vec::with_capacity(subpaths.len());
        let mut closed = Vec::with_capacity(subpaths.len());
        for (subpath, is_closed) in subpaths {
            let mut points: Vec<[f32; 2]> = subpath
                .into_iter()
                .map(|point| matrix.apply(point))
                .collect();
            if points.len() > 1 {
                if is_closed && points.len() > 2 {
                    let first = points[0];
                    while points.len() > 2 {
                        let last = points[points.len() - 1];
                        if (last[0] - first[0]).hypot(last[1] - first[1]) <= 1.0e-2 {
                            points.pop();
                        } else {
                            break;
                        }
                    }
                    points.push(first);
                }
                transformed.push(points);
                closed.push(is_closed);
            }
        }
        if transformed.is_empty() {
            return;
        }
        let current = style
            .get("color")
            .and_then(|value| parse_paint(value, Some([0, 0, 0, 255])))
            .or(Some([0, 0, 0, 255]));
        let mut bounds = [
            f32::INFINITY,
            f32::INFINITY,
            f32::NEG_INFINITY,
            f32::NEG_INFINITY,
        ];
        for point in transformed.iter().flatten() {
            bounds[0] = bounds[0].min(point[0]);
            bounds[1] = bounds[1].min(point[1]);
            bounds[2] = bounds[2].max(point[0]);
            bounds[3] = bounds[3].max(point[1]);
        }
        let fill_paint = self.context_paint(style, "fill");
        let stroke_paint = self.context_paint(style, "stroke");
        let fill = self.resolve_paint(&fill_paint, current, bounds);
        let stroke = self.resolve_paint(&stroke_paint, current, bounds);
        if fill.is_none() && stroke.is_none() {
            return;
        }
        let opacity = style
            .get("opacity")
            .and_then(|value| parse_opacity(value))
            .unwrap_or(1.0);
        let fill_opacity = style
            .get("fill-opacity")
            .and_then(|value| parse_opacity(value))
            .unwrap_or(1.0);
        let stroke_opacity = style
            .get("stroke-opacity")
            .and_then(|value| parse_opacity(value))
            .unwrap_or(1.0);
        let hidden = style.get("visibility").is_some_and(|value| {
            let value = value.trim();
            value.eq_ignore_ascii_case("hidden") || value.eq_ignore_ascii_case("collapse")
        });
        if hidden {
            return;
        }
        let fill = fill
            .map(|color| apply_alpha(color, opacity * fill_opacity))
            .filter(|color| color[3] > 0);
        let non_scaling = style
            .get("vector-effect")
            .is_some_and(|value| value.trim().eq_ignore_ascii_case("non-scaling-stroke"));
        let stroke_scale = if non_scaling {
            self.root_scale
        } else {
            matrix.scale_factor()
        };
        let stroke_width = property(style, "stroke-width", self.diagonal, font)
            .unwrap_or(1.0)
            .max(0.0)
            * stroke_scale;
        let stroke = if stroke_width <= 0.0 {
            None
        } else {
            stroke
                .map(|color| apply_alpha(color, opacity * stroke_opacity))
                .filter(|color| color[3] > 0)
        };
        if fill.is_none() && stroke.is_none() {
            return;
        }
        let linecap = match style
            .get("stroke-linecap")
            .map(|value| value.trim().to_ascii_lowercase())
            .as_deref()
        {
            Some("round") => LineCap::Round,
            Some("square") => LineCap::Square,
            _ => LineCap::Butt,
        };
        let linejoin = match style
            .get("stroke-linejoin")
            .map(|value| value.trim().to_ascii_lowercase())
            .as_deref()
        {
            Some("round") => LineJoin::Round,
            Some("bevel") => LineJoin::Bevel,
            _ => LineJoin::Miter,
        };
        let miter_limit = style
            .get("stroke-miterlimit")
            .and_then(|value| value.trim().parse::<f32>().ok())
            .filter(|value| value.is_finite() && *value >= 1.0)
            .unwrap_or(4.0);
        let scale = matrix.scale_factor();
        let total_length: f32 = transformed
            .iter()
            .flat_map(|subpath| subpath.windows(2))
            .map(|pair| (pair[1][0] - pair[0][0]).hypot(pair[1][1] - pair[0][1]))
            .sum();
        let path_length = style
            .get("path-length")
            .or_else(|| style.get("pathlength"))
            .and_then(|value| {
                let value = value.trim();
                parse_length(value, 1.0, font).or_else(|| value.parse::<f32>().ok())
            })
            .filter(|value| value.is_finite());
        let dash_scale = match path_length {
            Some(value) if value < 0.0 => Some(scale),
            Some(0.0) => None,
            Some(value) if total_length > 0.0 => Some(total_length / value),
            _ => Some(scale),
        };
        let dashes = dash_scale.map_or_else(Vec::new, |dash_scale| {
            parse_dashes(
                style.get("stroke-dasharray").map(String::as_str),
                self.diagonal,
                font,
                dash_scale,
            )
        });
        let dash_offset = style
            .get("stroke-dashoffset")
            .and_then(|value| parse_length(value, self.diagonal, font))
            .filter(|value| value.is_finite())
            .unwrap_or(0.0)
            * dash_scale.unwrap_or(0.0);
        self.shapes.push(SvgShape {
            subpaths: transformed,
            closed,
            fill,
            stroke,
            stroke_width,
            linecap,
            linejoin,
            miter_limit,
            dashes,
            dash_offset,
            clip: self.clip,
        });
    }
}
