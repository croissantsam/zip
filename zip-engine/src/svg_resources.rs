//! Inlines external SVG resources into a document before layout.
//!
//! The engine has no network or SVG subresource loader in its layout path.
//! External `use` targets, paint servers, and markers are copied from the
//! resource document into a local `<defs>` element, and the references are
//! rewritten to local fragments. Data SVG URLs are decoded directly.

use std::collections::{HashMap, VecDeque};
use zip_dom::{Attribute, Document, Namespace, NodeData, NodeId};
use zip_net::{DataUrl, Url};

/// Reports whether a document names an external SVG resource.
pub(crate) fn has_external_svg_reference(document: &Document) -> bool {
    let mut stack = vec![document.root()];
    while let Some(node) = stack.pop() {
        if let Some(element) = document.node(node).and_then(|node| node.data().as_element())
        {
            let is_use = element.name().eq_ignore_ascii_case("use");
            for attribute in element.attributes() {
                let name = attribute.name();
                let value = attribute.value().trim();
                if is_use
                    && name.eq_ignore_ascii_case("href")
                    && !value.is_empty()
                    && !value.starts_with('#')
                {
                    return true;
                }
                if has_external_url(value) {
                    return true;
                }
            }
        }
        if let Some(current) = document.node(node) {
            for child in current.children() {
                stack.push(*child);
            }
        }
    }
    false
}

/// Reports whether a value holds a `url()` that names an external resource.
fn has_external_url(value: &str) -> bool {
    let lower = value.to_ascii_lowercase();
    let mut start = 0;
    while let Some(offset) = lower.get(start..).and_then(|rest| rest.find("url(")) {
        let open = start + offset + 4;
        let Some((inner, _)) = url_argument(value, open) else {
            return false;
        };
        let target = unquote(inner.trim()).trim();
        if !target.is_empty() && !target.starts_with('#') && !target.starts_with("http:") {
            if !target.starts_with("https:") && !target.starts_with("//") {
                return true;
            }
        }
        start = open + inner.len() + 1;
    }
    false
}

/// Copies external SVG resources of a document into a local `<defs>`.
pub(crate) fn inline_external_svg_resources(
    document: &mut Document,
    loader: &dyn Fn(&str) -> Option<Vec<u8>>,
) {
    let mut inliner = Inliner {
        document,
        loader,
        externals: HashMap::new(),
        copied: HashMap::new(),
        counter: 0,
        defs: None,
        pending: VecDeque::new(),
    };
    inliner.pending.push_back((inliner.document.root(), String::new()));
    inliner.run();
}

struct Inliner<'a> {
    document: &'a mut Document,
    loader: &'a dyn Fn(&str) -> Option<Vec<u8>>,
    externals: HashMap<String, Document>,
    copied: HashMap<String, String>,
    counter: usize,
    defs: Option<NodeId>,
    pending: VecDeque<(NodeId, String)>,
}

impl Inliner<'_> {
    fn run(&mut self) {
        while let Some((start, base)) = self.pending.pop_front() {
            let mut stack = vec![start];
            while let Some(node) = stack.pop() {
                let element = self
                    .document
                    .node(node)
                    .and_then(|node| node.data().as_element())
                    .map(|element| {
                        (
                            element.name().to_ascii_lowercase(),
                            element.attributes().to_vec(),
                        )
                    });
                if let Some((tag, attributes)) = element {
                    let is_use = tag == "use";
                    let is_image = tag == "image";
                    let mut image_target = None;
                    for attribute in &attributes {
                        if !(is_use || is_image) || !attribute.name().eq_ignore_ascii_case("href") {
                            continue;
                        }
                        let trimmed = attribute.value().trim();
                        if trimmed.is_empty()
                            || trimmed.starts_with('#')
                            || trimmed.starts_with("data:")
                        {
                            continue;
                        }
                        if let Some(id) = self.external_id(&base, trimmed) {
                            if is_image {
                                image_target = Some(id);
                            } else {
                                let replacement = format!("#{id}");
                                set_attribute(self.document, node, attribute, &replacement);
                            }
                        }
                    }
                    if let Some(id) = image_target {
                        if let Some(parent) = self.document.node(node).and_then(|node| node.parent())
                        {
                            let use_node = self.document.create_element_ns(
                                Namespace::Svg.uri(),
                                None,
                                "use",
                            );
                            for attribute in &attributes {
                                if attribute.name().eq_ignore_ascii_case("href") {
                                    continue;
                                }
                                if let Some(namespace) = attribute.namespace() {
                                    let _ = self.document.set_attribute_ns(
                                        use_node,
                                        namespace,
                                        attribute.prefix(),
                                        attribute.name(),
                                        attribute.value(),
                                    );
                                } else if let Some(prefix) = attribute.prefix() {
                                    let _ = self.document.set_attribute_with_prefix(
                                        use_node,
                                        prefix,
                                        attribute.name(),
                                        attribute.value(),
                                    );
                                } else {
                                    let _ = self.document.set_attribute_preserving_case(
                                        use_node,
                                        attribute.name(),
                                        attribute.value(),
                                    );
                                }
                            }
                            let _ = self.document.set_attribute_preserving_case(
                                use_node,
                                "href",
                                &format!("#{id}"),
                            );
                            let _ = self.document.replace_child(parent, use_node, node);
                            self.pending.push_back((use_node, base.clone()));
                        }
                        continue;
                    }
                    for attribute in attributes {
                        let name = attribute.name();
                        let value = attribute.value();
                        if is_use && name.eq_ignore_ascii_case("href") {
                            continue;
                        }
                        if value.to_ascii_lowercase().contains("url(")
                            && let Some(replacement) = self.rewrite_urls(&base, value)
                        {
                            set_attribute(self.document, node, &attribute, &replacement);
                        }
                    }
                }
                if let Some(current) = self.document.node(node) {
                    let children: Vec<NodeId> = current.children().to_vec();
                    for child in children.into_iter().rev() {
                        stack.push(child);
                    }
                }
            }
        }
    }

    /// Replaces each external `url()` in a value with a local fragment.
    fn rewrite_urls(&mut self, base: &str, value: &str) -> Option<String> {
        let lower = value.to_ascii_lowercase();
        let mut out = String::with_capacity(value.len());
        let mut pos = 0;
        let mut changed = false;
        while let Some(offset) = lower.get(pos..).and_then(|rest| rest.find("url(")) {
            let start = pos + offset;
            let open = start + 4;
            let Some((inner, end)) = url_argument(value, open) else {
                break;
            };
            out.push_str(&value[pos..start]);
            let target = unquote(inner.trim()).trim();
            if !target.is_empty() && !target.starts_with('#') {
                if let Some(id) = self.external_id(base, target) {
                    out.push_str(&format!("url(#{id})"));
                    changed = true;
                    pos = end;
                    continue;
                }
            }
            out.push_str(&value[start..end]);
            pos = end;
        }
        out.push_str(&value[pos..]);
        changed.then_some(out)
    }

    /// Copies one external target into the local definitions and returns its id.
    fn external_id(&mut self, base: &str, reference: &str) -> Option<String> {
        let trimmed = reference.trim();
        if trimmed.starts_with("data:") {
            return self.data_id(base, trimmed);
        }
        if trimmed.contains("://") || trimmed.starts_with("//") || trimmed.starts_with('/') {
            return None;
        }
        let (path, fragment) = split_fragment(trimmed);
        if path.is_empty() {
            return None;
        }
        let resolved = join_path(base, path);
        let key = if fragment.is_empty() {
            resolved.clone()
        } else {
            format!("{resolved}#{fragment}")
        };
        if let Some(id) = self.copied.get(&key) {
            return Some(id.clone());
        }
        let target = {
            let doc = self.external_document(&resolved)?;
            if fragment.is_empty() {
                doc.document_element_of(doc.root())?
            } else {
                doc.find_by_id_of(doc.root(), &percent_decode(fragment))?
            }
        };
        let id = self.store_target(&resolved, target, &resolved)?;
        self.copied.insert(key, id.clone());
        Some(id)
    }

    /// Decodes a data SVG URL and copies its target.
    fn data_id(&mut self, _base: &str, reference: &str) -> Option<String> {
        let (path, fragment) = split_fragment(reference);
        let key = if fragment.is_empty() {
            path.to_owned()
        } else {
            format!("{path}#{fragment}")
        };
        if let Some(id) = self.copied.get(&key) {
            return Some(id.clone());
        }
        if !self.externals.contains_key(&key) {
            let parsed = Url::parse(path).ok()?;
            let data = DataUrl::parse(&parsed).ok()??;
            let text = String::from_utf8_lossy(data.bytes()).into_owned();
            let doc = zip_dom::xml::parse_xml(&text)?;
            self.externals.insert(key.clone(), doc);
        }
        let target = {
            let doc = self.externals.get(&key)?;
            if fragment.is_empty() {
                doc.document_element_of(doc.root())?
            } else {
                doc.find_by_id_of(doc.root(), &percent_decode(fragment))?
            }
        };
        let id = self.store_target(&key, target, "")?;
        self.copied.insert(key, id.clone());
        Some(id)
    }

    /// Copies a target node into the local `<defs>` and returns the new id.
    fn store_target(&mut self, source_key: &str, target: NodeId, base: &str) -> Option<String> {
        let id = format!("__zip_ext_{}", self.counter);
        self.counter += 1;
        let definitions = self.ensure_defs();
        let (copied, declarations) = {
            let source = self.externals.get(source_key)?;
            let declarations = target_declarations(source, target);
            let copied = copy_node(source, target, self.document);
            (copied, declarations)
        };
        let _ = self
            .document
            .set_attribute_preserving_case(copied, "id", &id);
        if !declarations.is_empty() {
            let style = declarations.join("; ");
            let _ = self
                .document
                .set_attribute_preserving_case(copied, "style", &style);
        }
        let _ = self.document.append_child(definitions, copied);
        if !base.is_empty() {
            self.pending.push_back((copied, base.to_owned()));
        }
        Some(id)
    }

    /// Returns the local `<defs>` element, creating it when absent.
    fn ensure_defs(&mut self) -> NodeId {
        if let Some(node) = self.defs {
            return node;
        }
        let svg = find_svg(self.document, self.document.root()).unwrap_or_else(|| {
            self.document
                .node(self.document.root())
                .and_then(|root| root.children().first().copied())
                .unwrap_or_else(|| self.document.root())
        });
        let defs = self
            .document
            .create_element_ns(Namespace::Svg.uri(), None, "defs");
        let _ = self.document.append_child(svg, defs);
        self.defs = Some(defs);
        defs
    }

    /// Loads and parses one external resource document, with a cache.
    fn external_document(&mut self, resolved: &str) -> Option<&Document> {
        if !self.externals.contains_key(resolved) {
            let bytes = (self.loader)(resolved)?;
            let text = String::from_utf8_lossy(&bytes).into_owned();
            let path = resolved
                .split(['?', '#'])
                .next()
                .unwrap_or(resolved)
                .to_ascii_lowercase();
            let document = if path.ends_with(".html") || path.ends_with(".htm") {
                zip_dom::parse_document(&text)
            } else {
                zip_dom::xml::parse_xml(&text)
                    .unwrap_or_else(|| zip_dom::parse_document(&text))
            };
            self.externals.insert(resolved.to_owned(), document);
        }
        self.externals.get(resolved)
    }
}

/// Returns the declarations of external `:target` rules for one target.
fn target_declarations(document: &Document, _target: NodeId) -> Vec<String> {
    let mut declarations = Vec::new();
    let mut stack = vec![document.root()];
    while let Some(node) = stack.pop() {
        if document
            .element_name(node)
            .is_some_and(|name| name.eq_ignore_ascii_case("style"))
            && let Some(text) = document.text_content(node)
        {
            for block in text.split('}') {
                let Some((prelude, body)) = block.split_once('{') else {
                    continue;
                };
                if !prelude
                    .split(',')
                    .any(|selector| selector.trim().eq_ignore_ascii_case(":target"))
                {
                    continue;
                }
                for declaration in body.split(';') {
                    let Some((name, value)) = declaration.split_once(':') else {
                        continue;
                    };
                    let name = name.trim().to_ascii_lowercase();
                    let value = value.trim();
                    if !name.is_empty() && !value.is_empty() {
                        declarations.push(format!("{name}: {value}"));
                    }
                }
            }
        }
        if let Some(current) = document.node(node) {
            for child in current.children() {
                stack.push(*child);
            }
        }
    }
    declarations
}

/// Copies one node from a source document into the destination document.
fn copy_node(source: &Document, node: NodeId, destination: &mut Document) -> NodeId {
    let Some(current) = source.node(node) else {
        return destination.create_text("");
    };
    let copy = match current.data() {
        NodeData::Element(element) => {
            let copy = destination.create_element_ns(
                element.namespace_uri(),
                element.prefix(),
                element.name(),
            );
            for attribute in element.attributes() {
                if let Some(namespace) = attribute.namespace() {
                    let _ = destination.set_attribute_ns(
                        copy,
                        namespace,
                        attribute.prefix(),
                        attribute.name(),
                        attribute.value(),
                    );
                } else if let Some(prefix) = attribute.prefix() {
                    let _ = destination.set_attribute_with_prefix(
                        copy,
                        prefix,
                        attribute.name(),
                        attribute.value(),
                    );
                } else {
                    let _ = destination.set_attribute_preserving_case(
                        copy,
                        attribute.name(),
                        attribute.value(),
                    );
                }
            }
            copy
        }
        NodeData::Text(text) => destination.create_text(text),
        NodeData::Cdata(text) => destination.create_cdata(text),
        NodeData::Comment(text) => destination.create_comment(text),
        NodeData::ProcessingInstruction(instruction) => destination
            .create_processing_instruction(instruction.target(), instruction.data()),
        NodeData::Doctype(doctype) => destination.create_doctype(doctype.clone()),
        NodeData::Document | NodeData::TemplateContents => destination.create_text(""),
    };
    for child in current.children() {
        let child_copy = copy_node(source, *child, destination);
        let _ = destination.append_child(copy, child_copy);
    }
    copy
}

/// Sets one attribute back on a node, keeping its namespace and prefix.
fn set_attribute(document: &mut Document, node: NodeId, attribute: &Attribute, value: &str) {
    if let Some(namespace) = attribute.namespace() {
        let _ = document.set_attribute_ns(
            node,
            namespace,
            attribute.prefix(),
            attribute.name(),
            value,
        );
    } else if let Some(prefix) = attribute.prefix() {
        let _ = document.set_attribute_with_prefix(node, prefix, attribute.name(), value);
    } else {
        let _ = document.set_attribute_preserving_case(node, attribute.name(), value);
    }
}

/// Finds the first SVG element in a tree.
fn find_svg(document: &Document, node: NodeId) -> Option<NodeId> {
    let Some(current) = document.node(node) else {
        return None;
    };
    if document.element_name(node).is_some_and(|name| name == "svg")
        && document.element_namespace(node) == Some(Namespace::Svg)
    {
        return Some(node);
    }
    for child in current.children() {
        if let Some(found) = find_svg(document, *child) {
            return Some(found);
        }
    }
    None
}

/// Splits a URL at its fragment.
fn split_fragment(reference: &str) -> (&str, &str) {
    match reference.split_once('#') {
        Some((path, fragment)) => (path.trim(), fragment),
        None => (reference.trim(), ""),
    }
}

/// Resolves one relative URL against the base resource path.
fn join_path(base: &str, reference: &str) -> String {
    let mut parts: Vec<&str> = Vec::new();
    if !reference.starts_with('/') {
        let directory = base.rsplit_once('/').map_or("", |(directory, _)| directory);
        for part in directory.split('/') {
            if !part.is_empty() {
                parts.push(part);
            }
        }
    }
    for part in reference.trim_start_matches('/').split('/') {
        match part {
            "" | "." => {}
            ".." => {
                parts.pop();
            }
            part => parts.push(part),
        }
    }
    parts.join("/")
}

/// Returns the text inside one `url(...)` and the index after the `)`.
fn url_argument(value: &str, open: usize) -> Option<(&str, usize)> {
    let rest = value.get(open..)?;
    let trimmed = rest.trim_start();
    let leading = rest.len() - trimmed.len();
    if let Some(quote) = trimmed.chars().next().filter(|character| *character == '\'' || *character == '"')
    {
        let inner = &trimmed[1..];
        let close = inner.find(quote)?;
        let after = &inner[close + 1..];
        let extra = after.trim_start();
        if !extra.starts_with(')') {
            return None;
        }
        let end = open + leading + 1 + close + 1 + (after.len() - extra.len()) + 1;
        Some((&inner[..close], end))
    } else {
        let close = trimmed.find(')')?;
        let end = open + leading + close + 1;
        Some((&trimmed[..close], end))
    }
}

/// Removes matching quotes around one URL argument.
fn unquote(text: &str) -> &str {
    if text.len() >= 2
        && ((text.starts_with('\'') && text.ends_with('\''))
            || (text.starts_with('"') && text.ends_with('"')))
    {
        &text[1..text.len() - 1]
    } else {
        text
    }
}

/// Percent-decodes one fragment identifier.
fn percent_decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%'
            && index + 2 < bytes.len()
            && let (Some(high), Some(low)) = (
                hex_value(bytes[index + 1]),
                hex_value(bytes[index + 2]),
            )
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
