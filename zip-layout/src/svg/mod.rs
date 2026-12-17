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
    let root_style = style_of(document, svg_root, &rules, None, false);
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
    let style = style_of(document, root, &rules, None, false);
    layout_root(
        document,
        &rules,
        root,
        &style,
        width.max(0.0),
        height.max(0.0),
        origin,
    )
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
    let placed = Matrix::translate(origin[0], origin[1]);
    let clip_matrix = transform_world.multiply(&placed);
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
        use_depth: 0,
        shapes: Vec::new(),
    };
    walker.walk(root, None, 16.0, root_matrix, true, false);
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
    use_depth: usize,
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
        shadow: bool,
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
        let style = style_of(self.document, node, self.rules, parent_style, shadow);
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
        let font = style
            .get("font-size")
            .and_then(|value| parse_length(value, parent_font, parent_font))
            .filter(|value| *value > 0.0)
            .unwrap_or(parent_font);
        let local = if outer {
            Matrix::identity()
        } else {
            style
                .get("transform")
                .map_or_else(Matrix::identity, |text| parse_transform(text))
        };
        let matrix = parent_matrix.multiply(&local);
        if tag == "svg" && !outer {
            self.nested_svg(node, &style, font, matrix, shadow);
            return;
        }
        match tag.as_str() {
            "svg" | "g" | "a" => {
                let children = self
                    .document
                    .node(node)
                    .map(|node| node.children().to_vec())
                    .unwrap_or_default();
                for child in children {
                    self.walk(child, Some(&style), font, matrix, false, shadow);
                }
            }
            "switch" => {
                if let Some(child) = self.switch_child(node, &style) {
                    self.walk(child, Some(&style), font, matrix, false, shadow);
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
    fn switch_child(
        &self,
        node: NodeId,
        _style: &HashMap<String, String>,
    ) -> Option<NodeId> {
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
            let child_style = style_of(self.document, child, self.rules, None, false);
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
        self.use_depth += 1;
        self.use_target(node, target, style, font, translated);
        self.use_depth -= 1;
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
        let target_style = style_of(self.document, target, self.rules, Some(use_style), true);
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
                if let Some(child) = self.switch_child(target, &target_style) {
                    self.walk(child, Some(&target_style), font, matrix, false, true);
                }
            }
            _ => self.walk(target, Some(use_style), font, matrix, false, true),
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
        let use_height = attribute_length(self.document, use_node, "height", self.view_height, font);
        let target_width = attribute_length(self.document, target, "width", self.view_width, font);
        let target_height = attribute_length(self.document, target, "height", self.view_height, font);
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
            self.walk(child, Some(target_style), font, matrix, false, true);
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
        shadow: bool,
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
        let viewport_world = parent_matrix.multiply(&Matrix::translate(x, y));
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
            self.walk(child, Some(style), font, matrix, false, shadow);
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
        self.push(vec![points], style, font, matrix);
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
        for step in 0..=128 {
            let angle = std::f32::consts::TAU * step as f32 / 128.0;
            points.push([cx + rx * angle.cos(), cy + ry * angle.sin()]);
        }
        self.push(vec![points], style, font, matrix);
    }

    fn line(&mut self, style: &HashMap<String, String>, font: f32, matrix: Matrix) {
        let x1 = property(style, "x1", self.view_width, font).unwrap_or(0.0);
        let y1 = property(style, "y1", self.view_height, font).unwrap_or(0.0);
        let x2 = property(style, "x2", self.view_width, font).unwrap_or(0.0);
        let y2 = property(style, "y2", self.view_height, font).unwrap_or(0.0);
        self.push(vec![vec![[x1, y1], [x2, y2]]], style, font, matrix);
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
        if closed {
            points.push(points[0]);
        }
        self.push(vec![points], style, font, matrix);
    }

    fn path(&mut self, style: &HashMap<String, String>, font: f32, matrix: Matrix) {
        let Some(data) = style.get("d") else {
            return;
        };
        let subpaths = parse_path(data);
        if subpaths.is_empty() {
            return;
        }
        self.push(subpaths, style, font, matrix);
    }

    fn push(
        &mut self,
        subpaths: Vec<Vec<[f32; 2]>>,
        style: &HashMap<String, String>,
        font: f32,
        matrix: Matrix,
    ) {
        let mut transformed = Vec::with_capacity(subpaths.len());
        for subpath in subpaths {
            let points: Vec<[f32; 2]> = subpath
                .into_iter()
                .map(|point| matrix.apply(point))
                .collect();
            if points.len() > 1 {
                transformed.push(points);
            }
        }
        if transformed.is_empty() {
            return;
        }
        let current = style
            .get("color")
            .and_then(|value| parse_paint(value, Some([0, 0, 0, 255])))
            .or(Some([0, 0, 0, 255]));
        let fill = parse_paint(style.get("fill").map_or("black", String::as_str), current);
        let stroke = parse_paint(style.get("stroke").map_or("none", String::as_str), current);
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
        let stroke_width = property(style, "stroke-width", self.diagonal, font)
            .unwrap_or(1.0)
            .max(0.0)
            * matrix.scale_factor();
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
        let dashes = parse_dashes(
            style.get("stroke-dasharray").map(String::as_str),
            self.diagonal,
            font,
            scale,
        );
        let dash_offset = style
            .get("stroke-dashoffset")
            .and_then(|value| parse_length(value, self.diagonal, font))
            .filter(|value| value.is_finite())
            .unwrap_or(0.0)
            * scale;
        self.shapes.push(SvgShape {
            subpaths: transformed,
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
fn parse_dashes(
    text: Option<&str>,
    basis: f32,
    font: f32,
    scale: f32,
) -> Vec<f32> {
    let Some(text) = text else {
        return Vec::new();
    };
    let text = text.trim();
    if text.is_empty() || text.eq_ignore_ascii_case("none") {
        return Vec::new();
    }
    let mut values = Vec::new();
    for token in text.split([',', ' ', '\t', '\n', '\r']).filter(|token| !token.is_empty()) {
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
            && let (Some(high), Some(low)) = (hex_value(bytes[index + 1]), hex_value(bytes[index + 2]))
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
    let mut bounds = [f32::INFINITY, f32::INFINITY, f32::NEG_INFINITY, f32::NEG_INFINITY];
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
    let coordinate = |word: &str, basis: f32, keyword_start: f32, keyword_end: f32| -> Option<f32> {
        let lower = word.to_ascii_lowercase();
        match lower.as_str() {
            "left" | "top" => Some(keyword_start),
            "center" => Some(basis / 2.0),
            "right" | "bottom" => Some(keyword_end),
            _ => {
                if let Some(percent) = lower.strip_suffix('%') {
                    percent.trim().parse::<f32>().ok().map(|v| v / 100.0 * basis)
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

/// Resolves the style map of one element from inheritance, attributes, sheets
/// and the `style` attribute, in that order.
fn style_of(
    document: &Document,
    node: NodeId,
    rules: &[Rule],
    parent: Option<&HashMap<String, String>>,
    shadow: bool,
) -> HashMap<String, String> {
    const INHERITED: [&str; 13] = [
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
            map.insert(
                attribute.name().to_ascii_lowercase(),
                attribute.value().to_owned(),
            );
        }
    }
    for rule in rules {
        let matched = rule.selectors.iter().any(|selector| {
            let simple = selector.trim();
            if shadow
                && simple.chars().any(|character| {
                    character.is_whitespace() || matches!(character, '>' | '+' | '~')
                })
            {
                return false;
            }
            matches(document, node, selector).unwrap_or(false)
        });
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
