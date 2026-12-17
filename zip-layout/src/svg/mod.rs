//! Layout of a root SVG document into paint shapes.
//!
//! The slice reads a root `<svg>` element of an XML document. It computes the
//! root viewport from `width`, `height`, `viewBox` and `preserveAspectRatio`,
//! walks the element tree, and emits one [`SvgShape`] per basic shape with
//! its outline already in viewport pixels. Paint comes from presentation
//! attributes, simple stylesheet rules and the `style` attribute.
//!
//! The slice covers `rect`, `circle`, `ellipse`, `line`, `polyline`, `polygon`
//! and `path`, groups with transforms, fill and stroke colors with opacity,
//! geometry properties in CSS, percentages and `calc()`. Gradients, patterns,
//! markers, `use`, filters, clipping and text are not painted yet, so a shape
//! that names them keeps only its plain color or paints nothing.

mod length;
mod path;

use crate::color;
use crate::types::{LineCap, LineJoin, SvgShape};
use length::{Matrix, parse_length, parse_numbers, parse_transform};
use path::parse_path;
use std::collections::HashMap;
use zip_base::ViewportSize;
use zip_dom::{Document, Namespace, NodeId};
use zip_style::matches;

/// One declaration block of a `<style>` element.
struct Rule {
    /// Selectors of the rule, split at commas.
    selectors: Vec<String>,
    /// Property names and values in source order.
    declarations: Vec<(String, String)>,
}

/// Lays out a document whose root element is an SVG `svg` element.
///
/// Returns `None` when the document root is not an SVG element, so a caller
/// keeps the HTML layout path.
pub(crate) fn layout_svg_document(
    document: &Document,
    viewport: ViewportSize,
) -> Option<Vec<SvgShape>> {
    let root = document.node(document.root())?;
    let svg_root = root.children().iter().copied().find(|node| {
        document
            .element_name(*node)
            .is_some_and(|name| name == "svg")
            && document.element_namespace(*node) == Some(Namespace::Svg)
    })?;
    let rules = collect_rules(document);
    let root_style = style_of(document, svg_root, &rules, None, None);
    let viewport_width = viewport.width() as f32;
    let viewport_height = viewport.height() as f32;
    let width = root_style
        .get("width")
        .and_then(|value| parse_length(value, viewport_width, 16.0))
        .filter(|value| *value >= 0.0)
        .unwrap_or(viewport_width);
    let height = root_style
        .get("height")
        .and_then(|value| parse_length(value, viewport_height, 16.0))
        .filter(|value| *value >= 0.0)
        .unwrap_or(viewport_height);
    Some(layout_root(
        document,
        &rules,
        svg_root,
        &root_style,
        width,
        height,
        [0.0, 0.0],
    ))
}

/// Lays out an inline `<svg>` element into viewport shapes.
///
/// `origin` is the top-left corner of the SVG content box and `width` and
/// `height` are its content size, both in CSS pixels.
pub(crate) fn layout_inline_svg(
    document: &Document,
    root: NodeId,
    origin: [f32; 2],
    width: f32,
    height: f32,
) -> Vec<SvgShape> {
    let rules = collect_rules(document);
    let style = style_of(document, root, &rules, None, None);
    let mut shapes = layout_root(
        document,
        &rules,
        root,
        &style,
        width.max(0.0),
        height.max(0.0),
        origin,
    );
    let ancestor = ancestor_transform(document, root, &rules);
    if ancestor != Matrix::identity() {
        transform_shapes(&mut shapes, &ancestor);
    }
    shapes
}

/// Returns the combined CSS transform of the HTML ancestors of one `<svg>`.
fn ancestor_transform(document: &Document, root: NodeId, rules: &[Rule]) -> Matrix {
    let mut nodes = Vec::new();
    let mut current = document.node(root).and_then(|node| node.parent());
    while let Some(node) = current {
        if document
            .node(node)
            .and_then(|node| node.data().as_element())
            .is_some()
        {
            nodes.push(node);
        }
        current = document.node(node).and_then(|node| node.parent());
    }
    nodes.reverse();
    let mut matrix = Matrix::identity();
    let mut parent_style: Option<HashMap<String, String>> = None;
    for node in nodes {
        let style = style_of(document, node, rules, parent_style.as_ref(), None);
        let width = style
            .get("width")
            .and_then(|value| parse_length(value, 800.0, 16.0))
            .filter(|value| *value > 0.0)
            .unwrap_or(0.0);
        let height = style
            .get("height")
            .and_then(|value| parse_length(value, 600.0, 16.0))
            .filter(|value| *value > 0.0)
            .unwrap_or(0.0);
        if let Some(text) = style.get("transform")
            && !text.trim().is_empty()
            && !text.trim().eq_ignore_ascii_case("none")
        {
            let raw = parse_transform(text);
            let origin = transform_origin(&style, width, height);
            let local = Matrix::translate(origin[0], origin[1])
                .multiply(&raw)
                .multiply(&Matrix::translate(-origin[0], -origin[1]));
            matrix = matrix.multiply(&local);
        }
        parent_style = Some(style);
    }
    matrix
}

/// Maps every shape through the CSS transform of an HTML ancestor.
fn transform_shapes(shapes: &mut [SvgShape], matrix: &Matrix) {
    let scale = matrix.scale_factor();
    for shape in shapes {
        for point in shape.subpaths.iter_mut().flatten() {
            *point = matrix.apply(*point);
        }
        shape.stroke_width *= scale;
        if let Some([left, top, right, bottom]) = shape.clip {
            let corners = [
                matrix.apply([left, top]),
                matrix.apply([right, top]),
                matrix.apply([right, bottom]),
                matrix.apply([left, bottom]),
            ];
            let mut bounds = [
                f32::INFINITY,
                f32::INFINITY,
                f32::NEG_INFINITY,
                f32::NEG_INFINITY,
            ];
            for corner in corners {
                bounds[0] = bounds[0].min(corner[0]);
                bounds[1] = bounds[1].min(corner[1]);
                bounds[2] = bounds[2].max(corner[0]);
                bounds[3] = bounds[3].max(corner[1]);
            }
            shape.clip = Some(bounds);
        }
    }
}

/// Returns the content size of an inline `<svg>` element.
///
/// CSS `width` and `height` win over the SVG attributes, a viewBox gives the
/// intrinsic ratio when one side is auto, and an element with neither takes
/// the default replaced size of 300 by 150 (or 300 wide with the viewBox
/// ratio).
pub(crate) fn inline_svg_size(
    document: &Document,
    node: NodeId,
    style: Option<&zip_style::ComputedStyle<'_>>,
    base_width: f32,
    base_height: Option<f32>,
    viewport: ViewportSize,
    edges: f32,
) -> (f32, f32) {
    let font = style.map_or(16.0, crate::font_size_px);
    let viewbox = document
        .node(node)
        .and_then(|node| node.data().as_element())
        .and_then(|element| {
            element
                .attributes()
                .iter()
                .find(|attribute| attribute.name().eq_ignore_ascii_case("viewbox"))
                .and_then(|attribute| parse_viewbox(attribute.value()))
        });
    let ratio = viewbox.map(|box_| box_[2] / box_[3].max(f32::EPSILON));
    let attribute_length = |name: &str, basis: f32| -> Option<f32> {
        let element = document.node(node)?.data().as_element()?;
        let value = element
            .attributes()
            .iter()
            .find(|attribute| attribute.name().eq_ignore_ascii_case(name))?
            .value();
        parse_length(value, basis, font).filter(|value| *value >= 0.0)
    };
    let css_width = crate::specified_width(style, base_width, viewport, edges);
    let css_height = crate::specified_height(style, base_height, viewport);
    let attr_width = attribute_length("width", base_width);
    let attr_height = attribute_length("height", base_height.unwrap_or(viewport.height() as f32));
    let width = css_width.or(attr_width);
    let height = css_height.or(attr_height);
    match (width, height) {
        (Some(width), Some(height)) => (width.max(0.0), height.max(0.0)),
        (Some(width), None) => {
            let height = ratio.map_or(150.0, |ratio| width / ratio);
            (width.max(0.0), height.max(0.0))
        }
        (None, Some(height)) => {
            let width = ratio.map_or(300.0, |ratio| height * ratio);
            (width.max(0.0), height.max(0.0))
        }
        (None, None) => match ratio {
            Some(ratio) => (300.0, 300.0 / ratio),
            None => (300.0, 150.0),
        },
    }
}

/// Walks one root or inline `<svg>` element from a viewport size.
fn layout_root(
    document: &Document,
    rules: &[Rule],
    root: NodeId,
    root_style: &HashMap<String, String>,
    width: f32,
    height: f32,
    origin: [f32; 2],
) -> Vec<SvgShape> {
    let viewbox = root_style
        .get("viewbox")
        .and_then(|value| parse_viewbox(value));
    let (view_width, view_height) = viewbox.map_or((width, height), |box_| (box_[2], box_[3]));
    let mapped = viewbox_matrix(
        viewbox,
        width,
        height,
        root_style.get("preserveaspectratio").map(String::as_str),
    );
    let raw_transform = root_style
        .get("transform")
        .map_or_else(Matrix::identity, |text| parse_transform(text));
    let origin_offset = transform_origin(root_style, width, height);
    let pivot = [origin[0] + origin_offset[0], origin[1] + origin_offset[1]];
    let transform_world = Matrix::translate(pivot[0], pivot[1])
        .multiply(&raw_transform)
        .multiply(&Matrix::translate(-pivot[0], -pivot[1]));
    let zoom = root_style
        .get("zoom")
        .and_then(|value| {
            let value = value.trim();
            if let Some(percent) = value.strip_suffix('%') {
                percent.trim().parse::<f32>().ok().map(|v| v / 100.0)
            } else {
                value.parse::<f32>().ok()
            }
        })
        .filter(|value| value.is_finite() && *value > 0.0)
        .unwrap_or(1.0);
    let zoom_world = if (zoom - 1.0).abs() > 1.0e-6 {
        Matrix::translate(origin[0], origin[1])
            .multiply(&Matrix::scale(zoom, zoom))
            .multiply(&Matrix::translate(-origin[0], -origin[1]))
    } else {
        Matrix::identity()
    };
    let root_scale = transform_world.scale_factor() * zoom;
    let placed = Matrix::translate(origin[0], origin[1]);
    let clip_matrix = transform_world.multiply(&zoom_world).multiply(&placed);
    let root_matrix = clip_matrix.multiply(&mapped);
    let diagonal = ((view_width * view_width + view_height * view_height) / 2.0).sqrt();
    let overflow_visible = root_style
        .get("overflow")
        .is_some_and(|value| value.trim().eq_ignore_ascii_case("visible"));
    let clip = if overflow_visible {
        None
    } else {
        Some(clip_bounds(&clip_matrix, width, height))
    };
    let mut walker = Walker {
        document,
        rules,
        view_width,
        view_height,
        diagonal,
        clip,
        root_scale,
        use_depth: 0,
        context_fill: None,
        context_stroke: None,
        shapes: Vec::new(),
    };
    walker.walk(root, None, 16.0, root_matrix, true, None);
    walker.shapes
}

/// Walks the SVG subtree and collects the shapes.
struct Walker<'a> {
    document: &'a Document,
    rules: &'a [Rule],
    view_width: f32,
    view_height: f32,
    diagonal: f32,
    clip: Option<[f32; 4]>,
    root_scale: f32,
    use_depth: usize,
    context_fill: Option<String>,
    context_stroke: Option<String>,
    shapes: Vec<SvgShape>,
}

impl Walker<'_> {
    fn walk(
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
            style
                .get("transform")
                .map_or_else(Matrix::identity, |text| parse_transform(text))
        };
        let matrix = parent_matrix.multiply(&local);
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
    }

    /// Picks the first rendered child of a `<switch>` element.
    fn switch_child(&self, node: NodeId, shadow_root: Option<NodeId>) -> Option<NodeId> {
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

    /// Lays out a `<use>` element that names a local fragment.
    fn use_element(
        &mut self,
        node: NodeId,
        style: &HashMap<String, String>,
        font: f32,
        matrix: Matrix,
    ) {
        if self.use_depth >= 16 {
            return;
        }
        let Some(href) = style
            .get("href")
            .or_else(|| style.get("xlink:href"))
            .map(|value| value.trim())
        else {
            return;
        };
        let Some(fragment) = href.strip_prefix('#') else {
            return;
        };
        let id = percent_decode(fragment);
        let Some(target) = self.document.find_by_id_of(self.document.root(), &id) else {
            return;
        };
        let x = property(style, "x", self.view_width, font).unwrap_or(0.0);
        let y = property(style, "y", self.view_height, font).unwrap_or(0.0);
        let translated = matrix.multiply(&Matrix::translate(x, y));
        let saved_fill = self.context_fill.clone();
        let saved_stroke = self.context_stroke.clone();
        self.context_fill = Some(self.context_paint(style, "fill"));
        self.context_stroke = Some(self.context_paint(style, "stroke"));
        self.use_depth += 1;
        self.use_target(node, target, style, font, translated);
        self.use_depth -= 1;
        self.context_fill = saved_fill;
        self.context_stroke = saved_stroke;
    }

    /// Renders the target element of one `<use>`.
    fn use_target(
        &mut self,
        use_node: NodeId,
        target: NodeId,
        use_style: &HashMap<String, String>,
        font: f32,
        matrix: Matrix,
    ) {
        let Some(element) = self
            .document
            .node(target)
            .and_then(|node| node.data().as_element())
        else {
            return;
        };
        if element.namespace() != Namespace::Svg {
            return;
        }
        let tag = element.name().to_ascii_lowercase();
        let target_style = style_of(
            self.document,
            target,
            self.rules,
            Some(use_style),
            Some(target),
        );
        if target_style
            .get("display")
            .is_some_and(|value| value.trim().eq_ignore_ascii_case("none"))
        {
            return;
        }
        match tag.as_str() {
            "symbol" | "svg" => {
                self.use_viewport(use_node, target, &target_style, font, matrix);
            }
            "switch" => {
                if let Some(child) = self.switch_child(target, Some(target)) {
                    self.walk(
                        child,
                        Some(&target_style),
                        font,
                        matrix,
                        false,
                        Some(target),
                    );
                }
            }
            _ => self.walk(target, Some(use_style), font, matrix, false, Some(target)),
        }
    }

    /// Lays out a referenced `<symbol>` or `<svg>` as a viewport.
    fn use_viewport(
        &mut self,
        use_node: NodeId,
        target: NodeId,
        target_style: &HashMap<String, String>,
        font: f32,
        viewport_world: Matrix,
    ) {
        let use_width = attribute_length(self.document, use_node, "width", self.view_width, font);
        let use_height =
            attribute_length(self.document, use_node, "height", self.view_height, font);
        let target_width = attribute_length(self.document, target, "width", self.view_width, font);
        let target_height =
            attribute_length(self.document, target, "height", self.view_height, font);
        let width = use_width.or(target_width).unwrap_or(self.view_width);
        let height = use_height.or(target_height).unwrap_or(self.view_height);
        if width <= 0.0 || height <= 0.0 {
            return;
        }
        let viewbox = target_style
            .get("viewbox")
            .and_then(|value| parse_viewbox(value));
        let (view_width, view_height) = viewbox.map_or((width, height), |box_| (box_[2], box_[3]));
        let mapped = viewbox_matrix(
            viewbox,
            width,
            height,
            target_style.get("preserveaspectratio").map(String::as_str),
        );
        let matrix = viewport_world.multiply(&mapped);
        let diagonal = ((view_width * view_width + view_height * view_height) / 2.0).sqrt();
        let overflow_visible = target_style
            .get("overflow")
            .is_some_and(|value| value.trim().eq_ignore_ascii_case("visible"));
        let clip = if overflow_visible {
            self.clip
        } else {
            intersect_clip(self.clip, clip_bounds(&viewport_world, width, height))
        };
        let saved = (self.view_width, self.view_height, self.diagonal, self.clip);
        self.view_width = view_width;
        self.view_height = view_height;
        self.diagonal = diagonal;
        self.clip = clip;
        let children = self
            .document
            .node(target)
            .map(|node| node.children().to_vec())
            .unwrap_or_default();
        for child in children {
            self.walk(child, Some(target_style), font, matrix, false, Some(target));
        }
        self.view_width = saved.0;
        self.view_height = saved.1;
        self.diagonal = saved.2;
        self.clip = saved.3;
    }

    /// Lays out a nested `<svg>` element as a new viewport.
    fn nested_svg(
        &mut self,
        node: NodeId,
        style: &HashMap<String, String>,
        font: f32,
        parent_matrix: Matrix,
        shadow_root: Option<NodeId>,
    ) {
        let x = property(style, "x", self.view_width, font).unwrap_or(0.0);
        let y = property(style, "y", self.view_height, font).unwrap_or(0.0);
        let width = property(style, "width", self.view_width, font).unwrap_or(self.view_width);
        let height = property(style, "height", self.view_height, font).unwrap_or(self.view_height);
        if width <= 0.0 || height <= 0.0 {
            return;
        }
        let viewbox = style.get("viewbox").and_then(|value| parse_viewbox(value));
        let (view_width, view_height) = viewbox.map_or((width, height), |box_| (box_[2], box_[3]));
        let mapped = viewbox_matrix(
            viewbox,
            width,
            height,
            style.get("preserveaspectratio").map(String::as_str),
        );
        let raw_transform = style
            .get("transform")
            .map_or_else(Matrix::identity, |text| parse_transform(text));
        let local = if style.contains_key("transform-origin") {
            let offset = transform_origin(style, width, height);
            let pivot = [x + offset[0], y + offset[1]];
            Matrix::translate(pivot[0], pivot[1])
                .multiply(&raw_transform)
                .multiply(&Matrix::translate(-pivot[0], -pivot[1]))
        } else {
            raw_transform
        };
        let viewport_world = parent_matrix
            .multiply(&local)
            .multiply(&Matrix::translate(x, y));
        let matrix = viewport_world.multiply(&mapped);
        let diagonal = ((view_width * view_width + view_height * view_height) / 2.0).sqrt();
        let overflow_visible = style
            .get("overflow")
            .is_some_and(|value| value.trim().eq_ignore_ascii_case("visible"));
        let clip = if overflow_visible {
            self.clip
        } else {
            intersect_clip(self.clip, clip_bounds(&viewport_world, width, height))
        };
        let saved = (self.view_width, self.view_height, self.diagonal, self.clip);
        self.view_width = view_width;
        self.view_height = view_height;
        self.diagonal = diagonal;
        self.clip = clip;
        let children = self
            .document
            .node(node)
            .map(|node| node.children().to_vec())
            .unwrap_or_default();
        for child in children {
            self.walk(child, Some(style), font, matrix, false, shadow_root);
        }
        self.view_width = saved.0;
        self.view_height = saved.1;
        self.diagonal = saved.2;
        self.clip = saved.3;
    }

    fn rect(&mut self, style: &HashMap<String, String>, font: f32, matrix: Matrix) {
        let x = property(style, "x", self.view_width, font).unwrap_or(0.0);
        let y = property(style, "y", self.view_height, font).unwrap_or(0.0);
        let width = property(style, "width", self.view_width, font).unwrap_or(0.0);
        let height = property(style, "height", self.view_height, font).unwrap_or(0.0);
        if width <= 0.0 || height <= 0.0 {
            return;
        }
        let rx = property(style, "rx", self.view_width, font).filter(|value| *value >= 0.0);
        let ry = property(style, "ry", self.view_height, font).filter(|value| *value >= 0.0);
        let (mut rx, mut ry) = match (rx, ry) {
            (Some(rx), Some(ry)) => (rx, ry),
            (Some(rx), None) => (rx, rx),
            (None, Some(ry)) => (ry, ry),
            (None, None) => (0.0, 0.0),
        };
        rx = rx.min(width / 2.0);
        ry = ry.min(height / 2.0);
        if rx <= 0.0 || ry <= 0.0 {
            rx = 0.0;
            ry = 0.0;
        }
        let mut points = Vec::new();
        if rx <= 0.0 || ry <= 0.0 {
            points.extend([
                [x, y],
                [x + width, y],
                [x + width, y + height],
                [x, y + height],
                [x, y],
            ]);
        } else {
            let corners = [
                (x + width - rx, y + ry, -90.0_f32, 0.0_f32),
                (x + width - rx, y + height - ry, 0.0, 90.0),
                (x + rx, y + height - ry, 90.0, 180.0),
                (x + rx, y + ry, 180.0, 270.0),
            ];
            for (cx, cy, from, to) in corners {
                for step in 0..=16 {
                    let angle = (from + (to - from) * step as f32 / 16.0).to_radians();
                    points.push([cx + rx * angle.cos(), cy + ry * angle.sin()]);
                }
            }
            points.push(points[0]);
        }
        let marker_points = points.clone();
        self.push(vec![(points, true)], style, font, matrix);
        self.draw_markers(&marker_points, true, style, font, matrix);
    }

    fn circle(&mut self, style: &HashMap<String, String>, font: f32, matrix: Matrix) {
        let cx = property(style, "cx", self.view_width, font).unwrap_or(0.0);
        let cy = property(style, "cy", self.view_height, font).unwrap_or(0.0);
        let r = property(style, "r", self.diagonal, font).unwrap_or(0.0);
        if r <= 0.0 {
            return;
        }
        self.ellipse_outline(cx, cy, r, r, style, font, matrix);
    }

    fn ellipse(&mut self, style: &HashMap<String, String>, font: f32, matrix: Matrix) {
        let cx = property(style, "cx", self.view_width, font).unwrap_or(0.0);
        let cy = property(style, "cy", self.view_height, font).unwrap_or(0.0);
        let rx = property(style, "rx", self.view_width, font).filter(|value| *value >= 0.0);
        let ry = property(style, "ry", self.view_height, font).filter(|value| *value >= 0.0);
        let (rx, ry) = match (rx, ry) {
            (Some(rx), Some(ry)) => (rx, ry),
            (Some(rx), None) => (rx, rx),
            (None, Some(ry)) => (ry, ry),
            (None, None) => return,
        };
        if rx <= 0.0 || ry <= 0.0 {
            return;
        }
        self.ellipse_outline(cx, cy, rx, ry, style, font, matrix);
    }

    #[allow(clippy::too_many_arguments)]
    fn ellipse_outline(
        &mut self,
        cx: f32,
        cy: f32,
        rx: f32,
        ry: f32,
        style: &HashMap<String, String>,
        font: f32,
        matrix: Matrix,
    ) {
        let mut points = Vec::with_capacity(130);
        points.push([cx + rx, cy]);
        for half in 0..2 {
            for step in 1..=64 {
                let angle =
                    half as f32 * std::f32::consts::PI + std::f32::consts::PI * step as f32 / 64.0;
                points.push([cx + rx * angle.cos(), cy + ry * angle.sin()]);
            }
        }
        self.push(vec![(points, true)], style, font, matrix);
    }

    fn line(&mut self, style: &HashMap<String, String>, font: f32, matrix: Matrix) {
        let x1 = property(style, "x1", self.view_width, font).unwrap_or(0.0);
        let y1 = property(style, "y1", self.view_height, font).unwrap_or(0.0);
        let x2 = property(style, "x2", self.view_width, font).unwrap_or(0.0);
        let y2 = property(style, "y2", self.view_height, font).unwrap_or(0.0);
        let points = vec![[x1, y1], [x2, y2]];
        let marker_points = points.clone();
        self.push(vec![(points, false)], style, font, matrix);
        self.draw_markers(&marker_points, false, style, font, matrix);
    }

    fn polyline(
        &mut self,
        style: &HashMap<String, String>,
        font: f32,
        matrix: Matrix,
        closed: bool,
    ) {
        let Some(text) = style.get("points") else {
            return;
        };
        let numbers = parse_numbers(text);
        let mut points: Vec<[f32; 2]> = numbers
            .chunks_exact(2)
            .map(|pair| [pair[0], pair[1]])
            .collect();
        if points.len() < 2 {
            return;
        }
        let marker_points = points.clone();
        if closed {
            points.push(points[0]);
        }
        self.push(vec![(points, closed)], style, font, matrix);
        self.draw_markers(&marker_points, closed, style, font, matrix);
    }

    fn path(&mut self, style: &HashMap<String, String>, font: f32, matrix: Matrix) {
        let Some(data) = style.get("d") else {
            return;
        };
        let subpaths: Vec<(Vec<[f32; 2]>, bool)> = parse_path(data)
            .into_iter()
            .map(|subpath| (subpath.points, subpath.closed))
            .collect();
        if subpaths.is_empty() {
            return;
        }
        let marker_subpaths = subpaths.clone();
        self.push(subpaths, style, font, matrix);
        for (points, closed) in marker_subpaths {
            self.draw_markers(&points, closed, style, font, matrix);
        }
    }

    /// Reports whether an element names an existing filter with no primitives.
    fn has_empty_filter(&self, style: &HashMap<String, String>) -> bool {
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
    fn context_paint(&self, style: &HashMap<String, String>, property: &str) -> String {
        let declared = style.get(property).map_or(
            if property == "stroke" { "none" } else { "black" },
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

    /// Paints the start, middle and end markers of one subpath.
    fn draw_markers(
        &mut self,
        points: &[[f32; 2]],
        closed: bool,
        style: &HashMap<String, String>,
        font: f32,
        matrix: Matrix,
    ) {
        let start_marker = self.marker_target(style, "marker-start");
        let mid_marker = self.marker_target(style, "marker-mid");
        let end_marker = self.marker_target(style, "marker-end");
        if start_marker.is_none() && mid_marker.is_none() && end_marker.is_none() {
            return;
        }
        let mut clean: Vec<[f32; 2]> = Vec::new();
        for &point in points {
            if clean
                .last()
                .is_none_or(|last| (last[0] - point[0]).hypot(last[1] - point[1]) > 1.0e-4)
            {
                clean.push(point);
            }
        }
        if closed
            && clean.len() > 1
            && (clean[0][0] - clean[clean.len() - 1][0]).hypot(
                clean[0][1] - clean[clean.len() - 1][1],
            ) <= 1.0e-4
        {
            clean.pop();
        }
        let count = clean.len();
        if count == 0 {
            return;
        }
        let direction = |from: [f32; 2], to: [f32; 2]| -> Option<[f32; 2]> {
            let dx = to[0] - from[0];
            let dy = to[1] - from[1];
            let length = dx.hypot(dy);
            (length > 1.0e-5).then_some([dx / length, dy / length])
        };
        let average = |a: Option<[f32; 2]>, b: Option<[f32; 2]>| -> f32 {
            let (mut x, mut y) = (0.0_f32, 0.0_f32);
            for vector in [a, b].into_iter().flatten() {
                x += vector[0];
                y += vector[1];
            }
            if x.hypot(y) <= 1.0e-5 {
                if let Some(vector) = b.or(a) {
                    return vector[1].atan2(vector[0]).to_degrees() + 90.0;
                }
                return 0.0;
            }
            y.atan2(x).to_degrees()
        };
        if let Some(marker) = start_marker {
            let angle = if count >= 2 {
                if closed {
                    average(
                        direction(clean[count - 1], clean[0]),
                        direction(clean[0], clean[1]),
                    )
                } else {
                    average(None, direction(clean[0], clean[1]))
                }
            } else {
                0.0
            };
            self.render_marker(marker, clean[0], angle, true, style, font, matrix);
        }
        if let Some(marker) = mid_marker {
            if count == 1 {
                self.render_marker(marker, clean[0], 0.0, false, style, font, matrix);
            } else if closed {
                for index in 1..count {
                    let prev = index - 1;
                    let next = if index + 1 == count { 0 } else { index + 1 };
                    let angle = average(
                        direction(clean[prev], clean[index]),
                        direction(clean[index], clean[next]),
                    );
                    self.render_marker(marker, clean[index], angle, false, style, font, matrix);
                }
            } else {
                for index in 1..count.saturating_sub(1) {
                    let angle = average(
                        direction(clean[index - 1], clean[index]),
                        direction(clean[index], clean[index + 1]),
                    );
                    self.render_marker(marker, clean[index], angle, false, style, font, matrix);
                }
            }
        }
        if let Some(marker) = end_marker {
            let (point, angle) = if count == 1 {
                (clean[0], 0.0)
            } else if closed {
                (
                    clean[0],
                    average(direction(clean[count - 1], clean[0]), None),
                )
            } else {
                (
                    clean[count - 1],
                    average(direction(clean[count - 2], clean[count - 1]), None),
                )
            };
            self.render_marker(marker, point, angle, false, style, font, matrix);
        }
    }

    /// Looks up one local marker element named by a marker property.
    fn marker_target(
        &self,
        style: &HashMap<String, String>,
        property: &str,
    ) -> Option<NodeId> {
        let value = style
            .get(property)
            .or_else(|| style.get("marker"))?
            .trim();
        if value.eq_ignore_ascii_case("none") {
            return None;
        }
        let (url, _) = url_paint(value)?;
        let fragment = url.strip_prefix('#')?;
        let id = percent_decode(fragment);
        let node = self.document.find_by_id_of(self.document.root(), &id)?;
        let element = self.document.node(node)?.data().as_element()?;
        if element.namespace() != Namespace::Svg || !element.name().eq_ignore_ascii_case("marker") {
            return None;
        }
        Some(node)
    }

    /// Paints one marker instance at a vertex with an automatic orientation.
    #[allow(clippy::too_many_arguments)]
    fn render_marker(
        &mut self,
        marker: NodeId,
        vertex: [f32; 2],
        auto_angle: f32,
        is_start: bool,
        style: &HashMap<String, String>,
        font: f32,
        matrix: Matrix,
    ) {
        if self.use_depth >= 16 {
            return;
        }
        let marker_style = style_of(self.document, marker, self.rules, None, None);
        let marker_width = property(&marker_style, "markerwidth", self.view_width, font)
            .filter(|value| *value > 0.0)
            .unwrap_or(3.0);
        let marker_height = property(&marker_style, "markerheight", self.view_height, font)
            .filter(|value| *value > 0.0)
            .unwrap_or(3.0);
        let ref_x = property(&marker_style, "refx", self.view_width, font).unwrap_or(0.0);
        let ref_y = property(&marker_style, "refy", self.view_height, font).unwrap_or(0.0);
        let user_units = marker_style
            .get("markerunits")
            .is_some_and(|value| value.trim().eq_ignore_ascii_case("userspaceonuse"));
        let stroke_width = property(style, "stroke-width", self.diagonal, font)
            .unwrap_or(1.0)
            .max(0.0);
        let non_scaling = style
            .get("vector-effect")
            .is_some_and(|value| value.trim().eq_ignore_ascii_case("non-scaling-stroke"));
        let marker_scale = if user_units {
            1.0
        } else if non_scaling {
            let scale = matrix.scale_factor();
            if scale > 1.0e-6 {
                stroke_width * self.root_scale / scale
            } else {
                stroke_width
            }
        } else {
            stroke_width
        };
        let orient = marker_style
            .get("orient")
            .map_or("0".to_owned(), |value| value.trim().to_ascii_lowercase());
        let angle = match orient.as_str() {
            "auto" => auto_angle,
            "auto-start-reverse" => {
                if is_start {
                    auto_angle + 180.0
                } else {
                    auto_angle
                }
            }
            _ => parse_marker_angle(&orient).unwrap_or(0.0),
        };
        let placement = Matrix::translate(vertex[0], vertex[1])
            .multiply(&Matrix::rotate(angle, 0.0, 0.0))
            .multiply(&Matrix::scale(marker_scale, marker_scale))
            .multiply(&Matrix::translate(-ref_x, -ref_y));
        let overflow_visible = marker_style
            .get("overflow")
            .is_some_and(|value| value.trim().eq_ignore_ascii_case("visible"));
        let world = matrix.multiply(&placement);
        let clip = if overflow_visible {
            self.clip
        } else {
            let clip_matrix = matrix.multiply(&placement);
            intersect_clip(
                self.clip,
                clip_bounds(&clip_matrix, marker_width, marker_height),
            )
        };
        let viewbox = marker_style
            .get("viewbox")
            .and_then(|value| parse_viewbox(value));
        let (view_width, view_height) = viewbox.map_or((marker_width, marker_height), |box_| {
            (box_[2], box_[3])
        });
        let mapped = viewbox_matrix(
            viewbox,
            marker_width,
            marker_height,
            marker_style.get("preserveaspectratio").map(String::as_str),
        );
        let child_matrix = world.multiply(&mapped);
        let diagonal = ((view_width * view_width + view_height * view_height) / 2.0).sqrt();
        let saved = (
            self.view_width,
            self.view_height,
            self.diagonal,
            self.clip,
        );
        self.view_width = view_width;
        self.view_height = view_height;
        self.diagonal = diagonal;
        self.clip = clip;
        let saved_fill = self.context_fill.clone();
        let saved_stroke = self.context_stroke.clone();
        self.context_fill = Some(self.context_paint(style, "fill"));
        self.context_stroke = Some(self.context_paint(style, "stroke"));
        self.use_depth += 1;
        let children = self
            .document
            .node(marker)
            .map(|node| node.children().to_vec())
            .unwrap_or_default();
        for child in children {
            self.walk(child, Some(&marker_style), font, child_matrix, false, None);
        }
        self.use_depth -= 1;
        self.context_fill = saved_fill;
        self.context_stroke = saved_stroke;
        self.view_width = saved.0;
        self.view_height = saved.1;
        self.diagonal = saved.2;
        self.clip = saved.3;
    }

    fn push(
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
        let mut bounds = [f32::INFINITY, f32::INFINITY, f32::NEG_INFINITY, f32::NEG_INFINITY];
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
        let dash_scale = style
            .get("pathlength")
            .and_then(|value| value.trim().parse::<f32>().ok())
            .filter(|value| value.is_finite() && *value > 0.0 && total_length > 0.0)
            .map_or(scale, |path_length| total_length / path_length);
        let dashes = parse_dashes(
            style.get("stroke-dasharray").map(String::as_str),
            self.diagonal,
            font,
            dash_scale,
        );
        let dash_offset = style
            .get("stroke-dashoffset")
            .and_then(|value| parse_length(value, self.diagonal, font))
            .filter(|value| value.is_finite())
            .unwrap_or(0.0)
            * dash_scale;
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

/// Reads a `stroke-dasharray` value into even dash and gap lengths.
fn parse_dashes(text: Option<&str>, basis: f32, font: f32, scale: f32) -> Vec<f32> {
    let Some(text) = text else {
        return Vec::new();
    };
    let text = text.trim();
    if text.is_empty() || text.eq_ignore_ascii_case("none") {
        return Vec::new();
    }
    let mut values = Vec::new();
    for token in text
        .split([',', ' ', '\t', '\n', '\r'])
        .filter(|token| !token.is_empty())
    {
        let Some(value) = parse_length(token, basis, font) else {
            return Vec::new();
        };
        if !value.is_finite() || value < 0.0 {
            return Vec::new();
        }
        values.push(value * scale);
    }
    if values.is_empty() {
        return Vec::new();
    }
    if values.len() % 2 == 1 {
        let copy = values.clone();
        values.extend(copy);
    }
    if values.iter().sum::<f32>() <= 0.0 {
        return Vec::new();
    }
    values
}

/// Reads one length attribute of an element, relative to `basis`.
fn attribute_length(
    document: &Document,
    node: NodeId,
    name: &str,
    basis: f32,
    font: f32,
) -> Option<f32> {
    let element = document.node(node)?.data().as_element()?;
    let value = element
        .attributes()
        .iter()
        .find(|attribute| attribute.name().eq_ignore_ascii_case(name))?
        .value();
    parse_length(value, basis, font).filter(|value| *value >= 0.0)
}

/// Decodes percent escapes in a URL fragment.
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

/// Returns the world bounds of one rectangle in viewport coordinates.
fn clip_bounds(matrix: &Matrix, width: f32, height: f32) -> [f32; 4] {
    let corners = [
        matrix.apply([0.0, 0.0]),
        matrix.apply([width, 0.0]),
        matrix.apply([width, height]),
        matrix.apply([0.0, height]),
    ];
    let mut bounds = [
        f32::INFINITY,
        f32::INFINITY,
        f32::NEG_INFINITY,
        f32::NEG_INFINITY,
    ];
    for corner in corners {
        bounds[0] = bounds[0].min(corner[0]);
        bounds[1] = bounds[1].min(corner[1]);
        bounds[2] = bounds[2].max(corner[0]);
        bounds[3] = bounds[3].max(corner[1]);
    }
    bounds
}

/// Intersects two clip rectangles, keeping the outer block when there is one.
fn intersect_clip(outer: Option<[f32; 4]>, inner: [f32; 4]) -> Option<[f32; 4]> {
    Some(match outer {
        Some(outer) => [
            outer[0].max(inner[0]),
            outer[1].max(inner[1]),
            outer[2].min(inner[2]),
            outer[3].min(inner[3]),
        ],
        None => inner,
    })
}

/// Reads `transform-origin` against a viewport, defaulting to its centre.
fn transform_origin(style: &HashMap<String, String>, width: f32, height: f32) -> [f32; 2] {
    let Some(text) = style.get("transform-origin") else {
        return [width / 2.0, height / 2.0];
    };
    let words: Vec<&str> = text.split_whitespace().collect();
    if words.is_empty() {
        return [width / 2.0, height / 2.0];
    }
    let coordinate =
        |word: &str, basis: f32, keyword_start: f32, keyword_end: f32| -> Option<f32> {
            let lower = word.to_ascii_lowercase();
            match lower.as_str() {
                "left" | "top" => Some(keyword_start),
                "center" => Some(basis / 2.0),
                "right" | "bottom" => Some(keyword_end),
                _ => {
                    if let Some(percent) = lower.strip_suffix('%') {
                        percent
                            .trim()
                            .parse::<f32>()
                            .ok()
                            .map(|v| v / 100.0 * basis)
                    } else if let Some(px) = lower.strip_suffix("px") {
                        px.trim().parse::<f32>().ok()
                    } else {
                        lower.parse::<f32>().ok()
                    }
                }
            }
        };
    if words.len() == 1 {
        let lower = words[0].to_ascii_lowercase();
        if lower == "top" || lower == "bottom" {
            let y = coordinate(words[0], height, 0.0, height).unwrap_or(height / 2.0);
            return [width / 2.0, y];
        }
        let x = coordinate(words[0], width, 0.0, width).unwrap_or(width / 2.0);
        return [x, height / 2.0];
    }
    let x = coordinate(words[0], width, 0.0, width).unwrap_or(width / 2.0);
    let y = coordinate(words[1], height, 0.0, height).unwrap_or(height / 2.0);
    [x, y]
}

/// Reads one geometry property from the resolved style map.
fn property(style: &HashMap<String, String>, name: &str, basis: f32, font: f32) -> Option<f32> {
    let value = style.get(name)?;
    parse_length(value, basis, font)
}

/// Parses one `viewBox` attribute into its four numbers.
fn parse_viewbox(text: &str) -> Option<[f32; 4]> {
    let numbers = parse_numbers(text);
    if numbers.len() != 4 || numbers[2] <= 0.0 || numbers[3] <= 0.0 {
        return None;
    }
    Some([numbers[0], numbers[1], numbers[2], numbers[3]])
}

/// Builds the matrix that maps viewBox user units to the root viewport.
fn viewbox_matrix(
    viewbox: Option<[f32; 4]>,
    width: f32,
    height: f32,
    preserve: Option<&str>,
) -> Matrix {
    let Some([min_x, min_y, box_width, box_height]) = viewbox else {
        return Matrix::identity();
    };
    let mut none = false;
    let mut slice = false;
    let mut align = String::from("xmidymid");
    if let Some(preserve) = preserve {
        for token in preserve.split_whitespace() {
            let lower = token.to_ascii_lowercase();
            if lower == "none" {
                none = true;
            } else if lower == "slice" {
                slice = true;
            } else if lower.starts_with("xmin")
                || lower.starts_with("xmid")
                || lower.starts_with("xmax")
            {
                align = lower;
            }
        }
    }
    if none {
        let scale_x = width / box_width;
        let scale_y = height / box_height;
        return Matrix {
            a: scale_x,
            b: 0.0,
            c: 0.0,
            d: scale_y,
            e: -min_x * scale_x,
            f: -min_y * scale_y,
        };
    }
    let scale_x = width / box_width;
    let scale_y = height / box_height;
    let scale = if slice {
        scale_x.max(scale_y)
    } else {
        scale_x.min(scale_y)
    };
    let extra_x = width - box_width * scale;
    let extra_y = height - box_height * scale;
    let offset_x = if align.starts_with("xmin") {
        0.0
    } else if align.starts_with("xmax") {
        extra_x
    } else {
        extra_x / 2.0
    };
    let offset_y = if align.ends_with("ymin") {
        0.0
    } else if align.ends_with("ymax") {
        extra_y
    } else {
        extra_y / 2.0
    };
    Matrix {
        a: scale,
        b: 0.0,
        c: 0.0,
        d: scale,
        e: offset_x - min_x * scale,
        f: offset_y - min_y * scale,
    }
}

/// Reads an opacity value, as a number or a percentage, clamped to 0..1.
fn parse_opacity(text: &str) -> Option<f32> {
    let text = text.trim();
    let value = if let Some(percent) = text.strip_suffix('%') {
        percent.trim().parse::<f32>().ok()? / 100.0
    } else {
        text.parse::<f32>().ok()?
    };
    Some(value.clamp(0.0, 1.0))
}

/// Multiplies the alpha of a color by one factor.
fn apply_alpha(color: [u8; 4], factor: f32) -> [u8; 4] {
    if factor >= 1.0 {
        return color;
    }
    let alpha = (f32::from(color[3]) * factor.clamp(0.0, 1.0)).round() as u8;
    [color[0], color[1], color[2], alpha]
}

/// Parses a marker `orient` angle with optional CSS angle units.
fn parse_marker_angle(text: &str) -> Option<f32> {
    let text = text.trim();
    if let Some(value) = text.strip_suffix("deg") {
        value.trim().parse::<f32>().ok()
    } else if let Some(value) = text.strip_suffix("rad") {
        value.trim().parse::<f32>().ok().map(f32::to_degrees)
    } else if let Some(value) = text.strip_suffix("turn") {
        value.trim().parse::<f32>().ok().map(|value| value * 360.0)
    } else if let Some(value) = text.strip_suffix("grad") {
        value
            .trim()
            .parse::<f32>()
            .ok()
            .map(|value| value * 0.9)
    } else {
        text.parse::<f32>().ok()
    }
}

/// Strips whitespace and quotes around the URL of a `url()` paint value.
fn url_paint(text: &str) -> Option<(String, Option<&str>)> {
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
    fn resolve_paint(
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
            if element.namespace() != Namespace::Svg
                || !element.name().eq_ignore_ascii_case("stop")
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
fn parse_paint(text: &str, current: Option<[u8; 4]>) -> Option<[u8; 4]> {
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

/// Collects the style rules of the document's `<style>` elements.
fn collect_rules(document: &Document) -> Vec<Rule> {
    let mut rules = Vec::new();
    let mut stack = vec![document.root()];
    while let Some(node) = stack.pop() {
        let Some(current) = document.node(node) else {
            continue;
        };
        if document
            .element_name(node)
            .is_some_and(|name| name.eq_ignore_ascii_case("style"))
            && let Some(text) = document.text_content(node)
        {
            rules.extend(parse_rules(&text));
        }
        for child in current.children().iter().rev() {
            stack.push(*child);
        }
    }
    rules
}

/// Parses the qualified rules of one stylesheet text.
fn parse_rules(css: &str) -> Vec<Rule> {
    let css = strip_comments(css);
    let bytes = css.as_bytes();
    let mut rules = Vec::new();
    let mut pos = 0;
    while pos < bytes.len() {
        while pos < bytes.len() && bytes[pos].is_ascii_whitespace() {
            pos += 1;
        }
        if pos >= bytes.len() {
            break;
        }
        if bytes[pos] == b'@' {
            if let Some(semicolon) = css[pos..].find(';') {
                let before = css[pos..pos + semicolon].find('{');
                if before.is_none() {
                    pos += semicolon + 1;
                    continue;
                }
            }
        }
        let Some(open) = css[pos..].find('{').map(|offset| pos + offset) else {
            break;
        };
        let prelude = css[pos..open].trim();
        let mut depth = 1;
        let mut cursor = open + 1;
        while cursor < bytes.len() && depth > 0 {
            match bytes[cursor] {
                b'{' => depth += 1,
                b'}' => depth -= 1,
                _ => {}
            }
            cursor += 1;
        }
        let body_end = cursor.saturating_sub(1).max(open + 1);
        let body = &css[open + 1..body_end.min(css.len())];
        pos = cursor;
        if prelude.is_empty() || prelude.starts_with('@') {
            continue;
        }
        let selectors: Vec<String> = prelude
            .split(',')
            .map(|selector| selector.trim().to_owned())
            .filter(|selector| !selector.is_empty())
            .collect();
        let declarations = parse_declarations(body);
        if !selectors.is_empty() && !declarations.is_empty() {
            rules.push(Rule {
                selectors,
                declarations,
            });
        }
    }
    rules
}

/// Removes CSS comments from a stylesheet text.
fn strip_comments(css: &str) -> String {
    let mut out = String::with_capacity(css.len());
    let mut rest = css;
    while let Some(open) = rest.find("/*") {
        out.push_str(&rest[..open]);
        let Some(close) = rest[open + 2..].find("*/") else {
            return out;
        };
        rest = &rest[open + 2 + close + 2..];
    }
    out.push_str(rest);
    out
}

/// Parses one declaration block into lowercased names and trimmed values.
fn parse_declarations(body: &str) -> Vec<(String, String)> {
    let mut declarations = Vec::new();
    for part in body.split(';') {
        let Some((name, value)) = part.split_once(':') else {
            continue;
        };
        let name = name.trim().to_ascii_lowercase();
        let value = value.trim();
        if name.is_empty() || value.is_empty() {
            continue;
        }
        declarations.push((name, value.to_owned()));
    }
    declarations
}

/// Reports whether a selector matches a node, respecting a `<use>` shadow tree.
///
/// No combinator may cross from the shadow tree out to the document, so each
/// ancestor part of the selector must match an element inside the shadow tree.
fn matches_shadow(
    document: &Document,
    node: NodeId,
    selector: &str,
    shadow_root: Option<NodeId>,
) -> Option<bool> {
    let simple = selector.trim();
    if simple.is_empty() {
        return Some(false);
    }
    let Some(root) = shadow_root else {
        return matches(document, node, simple).ok();
    };
    let mut depth = 0_i32;
    let mut combinator = None;
    for (index, character) in simple.char_indices() {
        match character {
            '(' | '[' => depth += 1,
            ')' | ']' => depth -= 1,
            _ if depth == 0
                && (character.is_whitespace() || matches!(character, '>' | '+' | '~')) =>
            {
                combinator = Some(index);
                break;
            }
            _ => {}
        }
    }
    if simple.contains(":nth-child(") || simple.contains(":nth-last-child(") {
        return Some(false);
    }
    let Some(index) = combinator else {
        return matches(document, node, simple).ok();
    };
    if node == root {
        return Some(false);
    }
    let first = simple[..index].trim();
    if first.is_empty() {
        return Some(false);
    }
    let mut inside = false;
    let mut current = document.node(node).and_then(|node| node.parent());
    while let Some(ancestor) = current {
        if matches(document, ancestor, first).unwrap_or(false) {
            inside = true;
            break;
        }
        if ancestor == root {
            break;
        }
        current = document.node(ancestor).and_then(|node| node.parent());
    }
    if !inside {
        return Some(false);
    }
    matches(document, node, simple).ok()
}

/// Resolves the style map of one element from inheritance, attributes, sheets
/// and the `style` attribute, in that order.
fn style_of(
    document: &Document,
    node: NodeId,
    rules: &[Rule],
    parent: Option<&HashMap<String, String>>,
    shadow_root: Option<NodeId>,
) -> HashMap<String, String> {
    const INHERITED: [&str; 17] = [
        "fill",
        "fill-opacity",
        "stroke",
        "stroke-width",
        "stroke-opacity",
        "stroke-linecap",
        "stroke-linejoin",
        "stroke-miterlimit",
        "stroke-dasharray",
        "stroke-dashoffset",
        "font-size",
        "color",
        "visibility",
        "marker",
        "marker-start",
        "marker-mid",
        "marker-end",
    ];
    let mut map = HashMap::new();
    if let Some(parent) = parent {
        for key in INHERITED {
            if let Some(value) = parent.get(key) {
                map.insert(key.to_owned(), value.clone());
            }
        }
    }
    if let Some(element) = document
        .node(node)
        .and_then(|node| node.data().as_element())
    {
        for attribute in element.attributes() {
            let name = attribute.name().to_ascii_lowercase();
            if name == "href"
                && attribute
                    .prefix()
                    .is_some_and(|prefix| prefix.eq_ignore_ascii_case("xlink"))
                && map.contains_key("href")
            {
                continue;
            }
            map.insert(name, attribute.value().to_owned());
        }
    }
    for rule in rules {
        let matched = rule
            .selectors
            .iter()
            .any(|selector| matches_shadow(document, node, selector, shadow_root).unwrap_or(false));
        if matched {
            for (name, value) in &rule.declarations {
                map.insert(name.clone(), value.clone());
            }
        }
    }
    if let Some(inline) = map.get("style").cloned() {
        for (name, value) in parse_declarations(&inline) {
            map.insert(name, value);
        }
    }
    map
}
