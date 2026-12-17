//! The smallest tree the HTML parser can fill.
//!
//! The runner needs only the elements and their attributes, so this tree keeps
//! every node in a vector and reads nothing back but a name and an attribute.
//! The parser writes into it through `TreeSink` and never sees the runner.

use html5lib_parser::{Namespace, TreeSink};
use zip_dom::{Document, NodeData, NodeId};

/// One node of the probe tree.
#[derive(Debug, Default)]
struct Node {
    name: Option<String>,
    text: Option<String>,
    attributes: Vec<(String, String)>,
    parent: Option<usize>,
    children: Vec<usize>,
    root_element: bool,
}

/// Elements whose text does not belong to the page.
const SILENT: [&str; 6] = ["style", "script", "title", "noscript", "template", "desc"];

/// Elements that need a resource the engine cannot load.
const RESOURCES: [&str; 8] = [
    "img", "image", "canvas", "iframe", "video", "audio", "object", "embed",
];

/// Words of a `font` or `font-family` value that name no family.
///
/// A family name never starts with a digit, so a size, a weight and a line
/// height are told apart by their first character as well.
const FONT_WORDS: [&str; 29] = [
    "normal",
    "italic",
    "oblique",
    "bold",
    "bolder",
    "lighter",
    "small-caps",
    "ultra-condensed",
    "extra-condensed",
    "condensed",
    "semi-condensed",
    "semi-expanded",
    "expanded",
    "extra-expanded",
    "ultra-expanded",
    "serif",
    "sans-serif",
    "monospace",
    "cursive",
    "fantasy",
    "system-ui",
    "ui-serif",
    "ui-sans-serif",
    "ui-monospace",
    "ui-rounded",
    "math",
    "emoji",
    "fangsong",
    "important",
];

/// How the pages of a reftest name their fonts.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Fonts {
    /// The pages name Ahem, and name no other family.
    AhemOnly,
    /// A page names a family other than Ahem, so its glyphs are unknown.
    Other,
    /// The pages name no family at all.
    None,
}

/// A tree with the document at index 0.
#[derive(Debug, Default)]
pub(crate) struct Probe {
    nodes: Vec<Node>,
}

impl Probe {
    /// Creates an empty tree with its document node.
    pub(crate) fn new() -> Self {
        Self {
            nodes: vec![Node::default()],
        }
    }

    /// Builds a probe tree from a well-formed XML document, such as an SVG.
    ///
    /// Returns `None` when the source is not well-formed XML. The root
    /// element is marked, so the runner does not mistake the SVG document
    /// element for an inline `<svg>` that needs painting inside an HTML page.
    pub(crate) fn from_xml(source: &str) -> Option<Self> {
        let document = zip_dom::xml::parse_xml(source)?;
        let mut probe = Self::new();
        add_xml_children(&mut probe, &document, document.root(), 0);
        Some(probe)
    }

    /// Returns the element nodes in document order.
    pub(crate) fn elements(&self) -> Vec<usize> {
        let mut order = Vec::new();
        let mut pending = vec![0];
        while let Some(node) = pending.pop() {
            if self.nodes[node].name.is_some() {
                order.push(node);
            }
            let children = &self.nodes[node].children;
            for &child in children.iter().rev() {
                pending.push(child);
            }
        }
        order
    }

    /// Returns the element name of a node.
    pub(crate) fn name(&self, node: usize) -> Option<&str> {
        self.nodes[node].name.as_deref()
    }

    /// Returns an attribute value, ignoring ASCII case in the name.
    pub(crate) fn attribute(&self, node: usize, name: &str) -> Option<&str> {
        self.nodes[node]
            .attributes
            .iter()
            .find(|attribute| attribute.0.eq_ignore_ascii_case(name))
            .map(|attribute| attribute.1.as_str())
    }

    /// Reports whether the page holds text outside `style`, `script`, `title`,
    /// `noscript` and `template`.
    pub(crate) fn has_text(&self) -> bool {
        let mut pending = vec![0];
        while let Some(node) = pending.pop() {
            let current = &self.nodes[node];
            if current.name.as_deref().is_some_and(|name| {
                SILENT
                    .iter()
                    .any(|silent| name.eq_ignore_ascii_case(silent))
            }) {
                continue;
            }
            if current
                .text
                .as_deref()
                .is_some_and(|text| !text.trim().is_empty())
            {
                return true;
            }
            for &child in &current.children {
                pending.push(child);
            }
        }
        false
    }

    /// Returns the element name and the source of every element that needs a
    /// resource.
    ///
    /// The source is `Some` for an element that names a file, and `None` for
    /// an inline `<svg>` or `<canvas>`, which needs no file. A `src` wins over
    /// a `href`, and `data` covers an `<object>` that carries its document.
    pub(crate) fn resource_sources(&self) -> Vec<(&str, Option<String>)> {
        self.nodes
            .iter()
            .filter_map(|node| {
                let name = local_name(node.name.as_deref()?);
                if node.root_element && name.eq_ignore_ascii_case("svg") {
                    return None;
                }
                if !RESOURCES
                    .iter()
                    .any(|resource| name.eq_ignore_ascii_case(resource))
                {
                    return None;
                }
                let source = ["src", "href", "data"].into_iter().find_map(|wanted| {
                    node.attributes
                        .iter()
                        .find(|(name, _)| name.eq_ignore_ascii_case(wanted))
                        .map(|(_, value)| value.clone())
                });
                Some((name, source))
            })
            .collect()
    }

    /// Reports whether the document holds a `script` element that runs.
    ///
    /// A `script` inside a `template` never runs, so its subtree is skipped.
    /// The parser builds the tree, so the word `script` in a comment, in a
    /// style block or in text is not a script element.
    pub(crate) fn has_script(&self) -> bool {
        let mut pending = vec![0];
        while let Some(node) = pending.pop() {
            let current = &self.nodes[node];
            if let Some(name) = current.name.as_deref().map(local_name) {
                if name.eq_ignore_ascii_case("template") {
                    continue;
                }
                if name.eq_ignore_ascii_case("script") {
                    return true;
                }
            }
            for &child in &current.children {
                pending.push(child);
            }
        }
        false
    }

    /// Reports whether the document holds a `script` element of type
    /// `module`, which the engine realm does not load.
    pub(crate) fn has_module_script(&self) -> bool {
        let mut pending = vec![0];
        while let Some(node) = pending.pop() {
            let current = &self.nodes[node];
            if let Some(name) = current.name.as_deref().map(local_name) {
                if name.eq_ignore_ascii_case("template") {
                    continue;
                }
                if name.eq_ignore_ascii_case("script")
                    && current.attributes.iter().any(|(name, value)| {
                        name.eq_ignore_ascii_case("type")
                            && value.trim().eq_ignore_ascii_case("module")
                    })
                {
                    return true;
                }
            }
            for &child in &current.children {
                pending.push(child);
            }
        }
        false
    }

    /// Returns the CSS text of the page: the content of its `<style>` elements
    /// and the `style` attributes of its elements.
    ///
    /// Comments and visible text are not CSS, so a `url()` or an `@import`
    /// written there is not a resource the page needs.
    pub(crate) fn style_sources(&self) -> Vec<&str> {
        let mut sources = Vec::new();
        for (index, node) in self.nodes.iter().enumerate() {
            if node
                .name
                .as_deref()
                .map(local_name)
                .is_some_and(|name| name.eq_ignore_ascii_case("style"))
            {
                for child in &node.children {
                    if let Some(text) = self.nodes[*child].text.as_deref() {
                        sources.push(text);
                    }
                }
            }
            if let Some(style) = self.attribute(index, "style") {
                sources.push(style);
            }
        }
        sources
    }

    /// Reports whether a `link` element names a stylesheet.
    pub(crate) fn has_stylesheet_link(&self) -> bool {
        self.nodes.iter().any(|node| {
            node.name.as_deref().map(local_name) == Some("link")
                && node.attributes.iter().any(|attribute| {
                    attribute.0.eq_ignore_ascii_case("rel")
                        && attribute
                            .1
                            .split_ascii_whitespace()
                            .any(|token| token.eq_ignore_ascii_case("stylesheet"))
                })
        })
    }

    /// Returns how the page names its fonts.
    ///
    /// Only the `font` and `font-family` declarations of the `<style>` blocks
    /// and of the `style` attributes are read: this probe has no cascade and no
    /// selector matching. A family declared anywhere else, in a class of a
    /// linked sheet for instance, is invisible here, and the page then names no
    /// Ahem and keeps its `text` skip.
    pub(crate) fn fonts(&self) -> Fonts {
        let declared = self.declared_families();
        let mut ahem = false;
        let mut other = false;
        for source in self.style_sources() {
            for_each_family(source, &mut |family| {
                if family.eq_ignore_ascii_case("ahem") {
                    ahem = true;
                } else if !declared
                    .iter()
                    .any(|name| name.eq_ignore_ascii_case(family))
                {
                    other = true;
                }
            });
        }
        match (ahem, other) {
            (_, true) => Fonts::Other,
            (true, false) => Fonts::AhemOnly,
            (false, false) => Fonts::None,
        }
    }

    /// Returns the font families declared by an `@font-face` rule of a style
    /// block. A local `@font-face` is loaded by the runner, so a family it
    /// names is drawable and not an unknown family.
    fn declared_families(&self) -> Vec<String> {
        let mut families = Vec::new();
        for source in self.style_sources() {
            let cleaned = strip_css_comments(source);
            let mut rest = cleaned.as_str();
            while let Some(at) = find_ci(rest, "@font-face") {
                let after = &rest[at + "@font-face".len()..];
                let Some(open) = after.find('{') else {
                    break;
                };
                let body = &after[open + 1..];
                let Some(close) = body.find('}') else {
                    break;
                };
                for part in body[..close].split(';') {
                    let Some((name, value)) = part.split_once(':') else {
                        continue;
                    };
                    if !name.trim().eq_ignore_ascii_case("font-family") {
                        continue;
                    }
                    for family in value.split(['"', '\'', ',', ' ', '\n', '\t', '\r']) {
                        let family = family.trim();
                        if !family.is_empty() {
                            families.push(family.to_owned());
                        }
                    }
                }
                rest = &body[close + 1..];
            }
        }
        families
    }

    /// Returns the first font family the page names other than Ahem, when one
    /// exists.
    pub(crate) fn other_font(&self) -> Option<String> {
        let declared = self.declared_families();
        for source in self.style_sources() {
            let mut found = None;
            for_each_family(source, &mut |family| {
                if found.is_none()
                    && !family.eq_ignore_ascii_case("ahem")
                    && !declared
                        .iter()
                        .any(|name| name.eq_ignore_ascii_case(family))
                {
                    found = Some(family.to_owned());
                }
            });
            if found.is_some() {
                return found;
            }
        }
        None
    }

    fn push(&mut self, node: Node) -> usize {
        self.nodes.push(node);
        self.nodes.len() - 1
    }
}

/// Returns `source` with every CSS comment replaced by a single space.
fn strip_css_comments(source: &str) -> String {
    let mut out = String::with_capacity(source.len());
    let mut rest = source;
    while let Some(at) = rest.find("/*") {
        out.push_str(&rest[..at]);
        out.push(' ');
        match rest[at + 2..].find("*/") {
            Some(end) => rest = &rest[at + 2 + end + 2..],
            None => return out,
        }
    }
    out.push_str(rest);
    out
}

/// Returns the index of `needle` in `haystack`, ignoring ASCII case.
fn find_ci(haystack: &str, needle: &str) -> Option<usize> {
    let lower = haystack.to_ascii_lowercase();
    lower.find(&needle.to_ascii_lowercase())
}

/// Calls `visit` for every font family named by one list of declarations.
///
/// A declaration block is split on `;`, and the selector or the brace in front
/// of a property is dropped, so `div { font: 25px/1 Ahem }` reads as `font`.
fn for_each_family<'a>(declarations: &'a str, visit: &mut impl FnMut(&'a str)) {
    for part in declarations.split(';') {
        let part = part.rsplit_once('{').map_or(part, |(_, rule)| rule);
        let Some((name, value)) = part.split_once(':') else {
            continue;
        };
        let name = name.trim();
        if !name.eq_ignore_ascii_case("font") && !name.eq_ignore_ascii_case("font-family") {
            continue;
        }
        for family in value.split(['"', '\'', ',', ' ', '\n', '\t', '\r']) {
            let family = family.trim();
            if family.is_empty() || names_no_family(family) {
                continue;
            }
            visit(family);
        }
    }
}

/// Reports whether one word of a font value is a size, a weight or a generic
/// family rather than a family name.
fn names_no_family(word: &str) -> bool {
    if FONT_WORDS
        .iter()
        .any(|known| word.eq_ignore_ascii_case(known))
    {
        return true;
    }
    word.chars()
        .next()
        .is_some_and(|first| first.is_ascii_digit() || first == '.' || first == '/')
}

/// Returns the local part of a qualified name, without its prefix.
fn local_name(name: &str) -> &str {
    name.rsplit_once(':').map_or(name, |(_, local)| local)
}

/// Copies the children of one XML node into the probe tree.
fn add_xml_children(probe: &mut Probe, document: &Document, node: NodeId, parent: usize) {
    let Some(current) = document.node(node) else {
        return;
    };
    for child in current.children() {
        let Some(child_node) = document.node(*child) else {
            continue;
        };
        let index = match child_node.data() {
            NodeData::Element(element) => probe.push(Node {
                name: Some(element.name().to_owned()),
                attributes: element
                    .attributes()
                    .iter()
                    .map(|attribute| (attribute.name().to_owned(), attribute.value().to_owned()))
                    .collect(),
                parent: Some(parent),
                root_element: node == document.root(),
                ..Node::default()
            }),
            NodeData::Text(text) | NodeData::Cdata(text) => probe.push(Node {
                text: Some(text.clone()),
                parent: Some(parent),
                ..Node::default()
            }),
            _ => probe.push(Node {
                parent: Some(parent),
                ..Node::default()
            }),
        };
        probe.nodes[parent].children.push(index);
        add_xml_children(probe, document, *child, index);
    }
}

impl TreeSink for Probe {
    type Node = usize;

    fn root(&self) -> Self::Node {
        0
    }

    fn create_element(&mut self, _namespace: Namespace, name: &str) -> Self::Node {
        self.push(Node {
            name: Some(name.to_owned()),
            ..Node::default()
        })
    }

    fn create_text(&mut self, text: &str) -> Self::Node {
        self.push(Node {
            text: Some(text.to_owned()),
            ..Node::default()
        })
    }

    fn create_comment(&mut self, _text: &str) -> Self::Node {
        self.push(Node::default())
    }

    fn create_doctype(
        &mut self,
        _name: &str,
        _public_id: Option<&str>,
        _system_id: Option<&str>,
    ) -> Self::Node {
        self.push(Node::default())
    }

    fn create_processing_instruction(&mut self, _target: &str, _data: &str) -> Self::Node {
        self.push(Node::default())
    }

    fn create_contents(&mut self) -> Self::Node {
        self.push(Node::default())
    }

    fn append_child(&mut self, parent: Self::Node, child: Self::Node) -> bool {
        if self.nodes[child].parent.is_some() {
            return false;
        }
        self.nodes[child].parent = Some(parent);
        self.nodes[parent].children.push(child);
        true
    }

    fn append_text(&mut self, parent: Self::Node, text: &str) -> Option<Self::Node> {
        let last = self.nodes[parent].children.last().copied();
        if let Some(last) = last {
            if let Some(existing) = self.nodes[last].text.as_mut() {
                existing.push_str(text);
                return Some(last);
            }
        }
        let child = self.push(Node {
            text: Some(text.to_owned()),
            ..Node::default()
        });
        self.append_child(parent, child).then_some(child)
    }

    fn insert_before(
        &mut self,
        parent: Self::Node,
        child: Self::Node,
        reference: Option<Self::Node>,
    ) -> bool {
        let Some(reference) = reference else {
            return self.append_child(parent, child);
        };
        let Some(position) = self.nodes[parent]
            .children
            .iter()
            .position(|candidate| *candidate == reference)
        else {
            return false;
        };
        self.nodes[child].parent = Some(parent);
        self.nodes[parent].children.insert(position, child);
        true
    }

    fn remove_child(&mut self, parent: Self::Node, child: Self::Node) -> bool {
        let Some(position) = self.nodes[parent]
            .children
            .iter()
            .position(|candidate| *candidate == child)
        else {
            return false;
        };
        self.nodes[parent].children.remove(position);
        self.nodes[child].parent = None;
        true
    }

    fn set_attribute(
        &mut self,
        node: Self::Node,
        _prefix: Option<&str>,
        name: &str,
        value: &str,
    ) -> bool {
        let attributes = &mut self.nodes[node].attributes;
        match attributes.iter_mut().find(|attribute| attribute.0 == name) {
            Some(attribute) => attribute.1 = value.to_owned(),
            None => attributes.push((name.to_owned(), value.to_owned())),
        }
        true
    }

    fn parent(&self, node: Self::Node) -> Option<Self::Node> {
        self.nodes[node].parent
    }

    fn children(&self, node: Self::Node) -> Vec<Self::Node> {
        self.nodes[node].children.clone()
    }

    fn element_name(&self, node: Self::Node) -> Option<&str> {
        self.nodes[node].name.as_deref()
    }

    fn element_namespace(&self, _node: Self::Node) -> Option<Namespace> {
        None
    }

    fn attribute(&self, node: Self::Node, name: &str) -> Option<&str> {
        self.nodes[node]
            .attributes
            .iter()
            .find(|attribute| attribute.0.eq_ignore_ascii_case(name))
            .map(|attribute| attribute.1.as_str())
    }

    fn attributes(&self, node: Self::Node) -> Vec<(Option<&str>, &str, &str)> {
        self.nodes[node]
            .attributes
            .iter()
            .map(|attribute| (None, attribute.0.as_str(), attribute.1.as_str()))
            .collect()
    }

    fn text(&self, node: Self::Node) -> Option<&str> {
        self.nodes[node].text.as_deref()
    }

    fn is_doctype(&self, _node: Self::Node) -> bool {
        false
    }

    fn is_contents(&self, _node: Self::Node) -> bool {
        false
    }
}
