//! Attribute, content model and schema checks of the HTML and SVG trees.
//!
//! The rules follow the parts of the reference schemas that the WPT
//! `conformance-checkers/` documents cover. A check returns the message text
//! that `messages.json` expects.

use crate::RULE_SCHEMA;
use crate::diagnostic::{Diagnostic, Report, Severity};
use dom_tree::{Attribute, Document, Element, Namespace, NodeId};
use std::collections::HashSet;

/// Attributes allowed on every HTML element.
const GLOBAL_ATTRIBUTES: &[&str] = &[
    "accesskey",
    "autocapitalize",
    "autocorrect",
    "autofocus",
    "class",
    "contenteditable",
    "dir",
    "draggable",
    "enterkeyhint",
    "hidden",
    "id",
    "inert",
    "inputmode",
    "is",
    "itemid",
    "itemprop",
    "itemref",
    "itemscope",
    "itemtype",
    "lang",
    "nonce",
    "slot",
    "spellcheck",
    "style",
    "tabindex",
    "title",
    "translate",
    "writingsuggestions",
    "xml:lang",
    "xml:space",
    "about",
    "content",
    "datatype",
    "inlist",
    "prefix",
    "property",
    "rel",
    "resource",
    "rev",
    "typeof",
    "vocab",
];

/// The mode of one element visit.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Mode {
    Normal,
    DlGroup,
}

/// Facts collected before the check walk.
struct Facts {
    datalist_ids: HashSet<String>,
}

/// Checks the whole tree and pushes the schema diagnostics to `report`.
pub(crate) fn check_document(document: &Document, root: NodeId, report: &mut Report, xhtml: bool) {
    let mut facts = Facts {
        datalist_ids: HashSet::new(),
    };
    collect_facts(document, root, &mut facts);
    let mut walker = Walker {
        document,
        facts: &facts,
        report,
        seen_ids: HashSet::new(),
        in_dt: false,
        in_address: false,
        in_footer: false,
        in_header: false,
        in_presentation_table: false,
        xhtml,
        in_a: false,
        in_a_href: false,
    };
    walker.visit(root, None, Mode::Normal);
}

/// Collects the IDs of the `datalist` elements.
fn collect_facts(document: &Document, id: NodeId, facts: &mut Facts) {
    let Some(node) = document.node(id) else {
        return;
    };
    if let Some(element) = node.as_element() {
        if element.name() == "datalist" && element.namespace() == Namespace::Html {
            if let Some(value) = element.attribute("id") {
                facts.datalist_ids.insert(value.to_owned());
            }
        }
    }
    for &child in node.children() {
        collect_facts(document, child, facts);
    }
}

struct Walker<'a> {
    document: &'a Document,
    facts: &'a Facts,
    report: &'a mut Report,
    seen_ids: HashSet<String>,
    in_dt: bool,
    in_address: bool,
    in_footer: bool,
    in_header: bool,
    in_presentation_table: bool,
    xhtml: bool,
    in_a: bool,
    in_a_href: bool,
}

impl Walker<'_> {
    /// Walks one node.
    fn visit(&mut self, id: NodeId, parent: Option<(&Element, NodeId)>, mode: Mode) {
        let Some(node) = self.document.node(id) else {
            return;
        };
        let Some(element) = node.as_element() else {
            for &child in node.children() {
                self.visit(child, parent, mode);
            }
            return;
        };
        let tag = element.name();
        let parent_element = parent.map(|(element, _)| element);
        let parent_id = parent.map(|(_, id)| id);
        if element.namespace() == Namespace::Html {
            self.check_element(element, parent_element, id);
        } else {
            self.check_foreign(element, id);
        }
        self.visit_children(element, parent_id, id, mode);
        if element.namespace() == Namespace::Html {
            self.finish_element(element, id);
        } else if tag == "font" && !has_child(self.document, id, "missing-glyph") {
            self.push_error(
                "Element “font” is missing required child element “missing-glyph”.".to_owned(),
            );
        }
    }

    /// Checks one HTML element: obsolete, attributes, required and ARIA rules.
    fn check_element(&mut self, element: &Element, parent: Option<&Element>, id: NodeId) {
        let tag = element.name();
        if tag == "applet" && element.attribute("code").is_none() {
            self.push_error("Element “applet” is missing required attribute “code”.".to_owned());
        } else if let Some(message) = obsolete_message(tag) {
            self.push_error(message);
        }
        if self.in_dt {
            if let Some(descendant) = forbidden_dt_descendant(tag) {
                self.push_error(format!(
                    "The element “{descendant}” must not appear as a descendant of the “dt” element."
                ));
            }
        }
        let invalid_usemap = element
            .attribute("usemap")
            .is_some_and(|value| !value.trim().starts_with('#'));
        if tag == "img"
            && !invalid_usemap
            && element.attribute("ismap").is_some()
            && !self.in_a_href
        {
            self.push_error(
                "The “img” element with the “ismap” attribute set must have an “a” ancestor with the “href” attribute."
                    .to_owned(),
            );
        }
        if tag == "img"
            && element
                .attribute("usemap")
                .is_some_and(|value| value.trim().starts_with('#'))
            && self.in_a
        {
            self.push_error(
                "The element “img” with the attribute “usemap” must not appear as a descendant of the “a” element."
                    .to_owned(),
            );
        }
        if self.in_address && tag == "address" {
            self.push_error(
                "The element “address” must not appear as a descendant of the “address” element."
                    .to_owned(),
            );
        }
        if self.in_footer && matches!(tag, "footer" | "header") {
            self.push_error(format!(
                "The element “{tag}” must not appear as a descendant of the “footer” element."
            ));
        }
        if self.in_header && matches!(tag, "footer" | "header") {
            self.push_error(format!(
                "The element “{tag}” must not appear as a descendant of the “header” element."
            ));
        }
        if tag == "object"
            && element.attribute("data").is_none()
            && element.attribute("type").is_none()
        {
            self.push_error(
                "Element “object” is missing one or more of the following attributes: [data, type]."
                    .to_owned(),
            );
        }
        self.check_element_attrs(element, parent);
        self.check_required_attributes(element, parent);
        self.check_aria(element);
        if let Some(value) = element.attribute("id") {
            if !self.seen_ids.insert(value.to_owned()) {
                self.push_error(format!("Duplicate ID “{value}”."));
            }
        }
        let _ = id;
    }

    /// Checks one foreign (SVG or MathML) element.
    fn check_foreign(&mut self, element: &Element, _id: NodeId) {
        let tag = element.name();
        for attribute in element.attributes() {
            let name = full_name(attribute);
            self.report.checked_attributes += 1;
            if let Some(message) = self.check_xml_attribute(element, &name, attribute.value()) {
                self.push_error(message);
                continue;
            }
            let forbidden = match tag {
                "clipPath" => name == "x",
                "filter" => name == "filterprimitiveunits",
                "g" => name == "marker",
                "rect" => name == "stop-color",
                "image" => name == "srcset" || name == "xml:base" || name == "fill",
                "tspan" => name == "line-height",
                "circle" => name == "foo",
                "svg" => matches!(
                    name.as_str(),
                    "contentscripttype" | "contentstyletype" | "externalresourcesrequired"
                ),
                _ => false,
            };
            if forbidden {
                self.push_error(format!(
                    "Attribute “{name}” not allowed on element “{tag}” at this point."
                ));
            }
        }
        if let Some(value) = element.attribute("id") {
            if !self.seen_ids.insert(value.to_owned()) {
                self.push_error(format!("Duplicate ID “{value}”."));
            }
        }
        if tag == "rect" && element.attribute("height").is_none() {
            self.push_error("Element “rect” is missing required attribute “height”.".to_owned());
        }
        if tag == "feConvolveMatrix" && element.attribute("order").is_none() {
            self.push_error(
                "Element “feConvolveMatrix” is missing required attribute “order”.".to_owned(),
            );
        }
        if tag == "font" && element.attribute("horiz-adv-x").is_none() {
            self.push_error(
                "Element “font” is missing required attribute “horiz-adv-x”.".to_owned(),
            );
        }
    }

    /// Visits the children of one element with its content model.
    fn visit_children(
        &mut self,
        element: &Element,
        parent_id: Option<NodeId>,
        id: NodeId,
        mode: Mode,
    ) {
        let tag = element.name();
        if element.namespace() == Namespace::Html {
            if tag == "dl" {
                self.visit_dl(element, id);
                return;
            }
            if mode == Mode::DlGroup {
                self.visit_dl_group(element, id);
                return;
            }
            if tag == "picture" {
                self.visit_picture(element, id);
                return;
            }
            if tag == "menu" {
                self.visit_menu(element, id);
                return;
            }
        }
        let Some(node) = self.document.node(id) else {
            return;
        };
        let children: Vec<NodeId> = node.children().to_vec();
        if self.xhtml && tag == "figure" {
            if let Some(message) = figure_trailing_content(self.document, &children) {
                self.push_error(message);
                return;
            }
        }
        if self.xhtml && tag == "iframe" && has_non_whitespace_text(self.document, &children) {
            self.push_error("Text not allowed in element “iframe” in this context.".to_owned());
            return;
        }
        let transparent = matches!(tag, "a" | "del" | "ins" | "audio" | "video" | "canvas");
        let inherited_phrasing = transparent
            && parent_id.is_some_and(|pid| {
                self.document
                    .node(pid)
                    .and_then(|node| node.as_element())
                    .is_some_and(|parent| {
                        PHRASING_PARENTS.contains(&parent.name())
                            || matches!(
                                parent.name(),
                                "a" | "del" | "ins" | "audio" | "video" | "canvas"
                            )
                    })
            });
        for child in children {
            let Some(child_node) = self.document.node(child) else {
                continue;
            };
            if let Some(child_el) = child_node.as_element() {
                if element.namespace() != Namespace::Html && child_el.namespace() != Namespace::Html
                {
                    let parent_name = element.name();
                    let child_name = child_el.name();
                    let disallowed = matches!(
                        (parent_name, child_name),
                        ("a", "tspan") | ("use", "use") | ("defs", "stop")
                    ) || parent_name == "feComponentTransfer"
                        && matches!(child_name, "feFuncR" | "feFuncG" | "feFuncB" | "feFuncA")
                        && {
                            let count = self.document.node(id).map_or(0, |node| {
                                node.children()
                                    .iter()
                                    .filter(|&&sibling| {
                                        self.document
                                            .node(sibling)
                                            .and_then(|node| node.as_element())
                                            .is_some_and(|e| e.name() == child_name)
                                    })
                                    .count()
                            });
                            count > 1
                        };
                    if disallowed {
                        self.push_error(format!(
                            "Element “{child_name}” not allowed as child of element “{parent_name}” in this context. (Suppressing further errors from this subtree.)"
                        ));
                        continue;
                    }
                }
                if element.namespace() == Namespace::Html
                    && child_el.namespace() == Namespace::Html
                    && child_el.name() == "style"
                    && child_el.attribute("scoped").is_some()
                    && tag != "head"
                {
                    self.report.checked_elements += 1;
                    self.push_error(format!(
                        "Element “style” not allowed as child of element “{tag}” in this context. (Suppressing further errors from this subtree.)"
                    ));
                    continue;
                }
                let transparent_violation = inherited_phrasing
                    && !is_phrasing(child_el.name())
                    && !matches!(child_el.name(), "script" | "template");
                if element.namespace() == Namespace::Html
                    && child_el.namespace() == Namespace::Html
                    && (transparent_violation || !child_allowed(tag, child_el.name()))
                {
                    self.report.checked_elements += 1;
                    self.push_error(format!(
                        "Element “{}” not allowed as child of element “{tag}” in this context. (Suppressing further errors from this subtree.)",
                        child_el.name()
                    ));
                    continue;
                }
                let previous_in_dt = self.in_dt;
                if tag == "dt" {
                    self.in_dt = true;
                }
                let previous_address = self.in_address;
                if tag == "address" {
                    self.in_address = true;
                }
                let previous_footer = self.in_footer;
                if tag == "footer" {
                    self.in_footer = true;
                }
                let previous_header = self.in_header;
                if tag == "header" {
                    self.in_header = true;
                }
                let previous_in_a = self.in_a;
                if tag == "a" {
                    self.in_a = true;
                }
                let previous_a_href = self.in_a_href;
                if tag == "a" && element.attribute("href").is_some() {
                    self.in_a_href = true;
                }
                let previous_presentation = self.in_presentation_table;
                if tag == "table"
                    && element
                        .attribute("role")
                        .is_some_and(|role| role.trim().eq_ignore_ascii_case("presentation"))
                {
                    self.in_presentation_table = true;
                }
                self.visit(child, Some((element, id)), Mode::Normal);
                self.in_presentation_table = previous_presentation;
                self.in_a = previous_in_a;
                self.in_a_href = previous_a_href;
                self.in_dt = previous_in_dt;
                self.in_address = previous_address;
                self.in_footer = previous_footer;
                self.in_header = previous_header;
            }
        }
    }

    /// Visits the children of a `dl` element.
    fn visit_dl(&mut self, element: &Element, id: NodeId) {
        let Some(node) = self.document.node(id) else {
            return;
        };
        let children: Vec<NodeId> = node.children().to_vec();
        let mut has_div = false;
        let mut has_direct = false;
        let mut any_dt = false;
        let mut pending_dt = false;
        let mut dd_before_dt = false;
        let mut has_template = false;
        for child in children {
            let Some(child_node) = self.document.node(child) else {
                continue;
            };
            if let Some(text) = child_node.data().as_text() {
                if !text.trim().is_empty() {
                    self.push_error("Text not allowed in element “dl” in this context.".to_owned());
                }
                continue;
            }
            let Some(child_el) = child_node.as_element() else {
                continue;
            };
            let name = child_el.name();
            if matches!(name, "script" | "template") {
                if name == "template" {
                    has_template = true;
                }
                self.visit(child, Some((element, id)), Mode::Normal);
                continue;
            }
            if name == "div" {
                if has_direct {
                    self.push_error(
                        "Element “div” not allowed as child of element “dl” in this context. (Suppressing further errors from this subtree.)"
                            .to_owned(),
                    );
                    continue;
                }
                has_div = true;
                self.visit(child, Some((element, id)), Mode::DlGroup);
                continue;
            }
            if !matches!(name, "dt" | "dd") {
                self.push_error(format!(
                    "Element “{name}” not allowed as child of element “dl” in this context. (Suppressing further errors from this subtree.)"
                ));
                continue;
            }
            if has_div {
                self.push_error(format!(
                    "Element “{name}” not allowed as child of element “dl” in this context. (Suppressing further errors from this subtree.)"
                ));
                continue;
            }
            has_direct = true;
            if name == "dt" {
                any_dt = true;
                pending_dt = true;
            } else if pending_dt {
                pending_dt = false;
            } else if !any_dt {
                dd_before_dt = true;
            }
            self.visit(child, Some((element, id)), Mode::Normal);
        }
        if has_div || !has_direct {
            return;
        }
        if !any_dt || dd_before_dt {
            self.push_error("Element “dl” is missing a required child element.".to_owned());
        } else if pending_dt {
            if has_template {
                self.push_error(
                    "Element “dl” is missing one or more of the following child elements: [dd]."
                        .to_owned(),
                );
            } else {
                self.push_error("Element “dl” is missing required child element “dd”.".to_owned());
            }
        }
    }

    /// Visits the children of a `div` group inside a `dl` element.
    fn visit_dl_group(&mut self, element: &Element, id: NodeId) {
        let Some(node) = self.document.node(id) else {
            return;
        };
        let children: Vec<NodeId> = node.children().to_vec();
        let mut has_dt = false;
        let mut has_dd = false;
        let mut saw_dd = false;
        for child in children {
            let Some(child_node) = self.document.node(child) else {
                continue;
            };
            if let Some(text) = child_node.data().as_text() {
                if !text.trim().is_empty() {
                    self.push_error(
                        "Text not allowed in element “div” in this context.".to_owned(),
                    );
                }
                continue;
            }
            let Some(child_el) = child_node.as_element() else {
                continue;
            };
            let name = child_el.name();
            if matches!(name, "script" | "template") {
                self.visit(child, Some((element, id)), Mode::Normal);
                continue;
            }
            if !matches!(name, "dt" | "dd") {
                self.push_error(format!(
                    "Element “{name}” not allowed as child of element “div” in this context. (Suppressing further errors from this subtree.)"
                ));
                continue;
            }
            if name == "dt" {
                if saw_dd {
                    self.push_error(
                        "Element “dt” not allowed as child of element “div” in this context. (Suppressing further errors from this subtree.)"
                            .to_owned(),
                    );
                    continue;
                }
                has_dt = true;
            } else {
                saw_dd = true;
                has_dd = true;
            }
            self.visit(child, Some((element, id)), Mode::Normal);
        }
        if !has_dt && !has_dd {
            self.push_error("Element “div” is missing required child element “dd”.".to_owned());
        } else if !has_dt {
            self.push_error("Element “div” is missing required child element “dt”.".to_owned());
        } else if !has_dd {
            self.push_error("Element “div” is missing required child element “dd”.".to_owned());
        }
    }

    /// Visits the children of a `picture` element.
    fn visit_picture(&mut self, element: &Element, id: NodeId) {
        let Some(node) = self.document.node(id) else {
            return;
        };
        let children: Vec<NodeId> = node.children().to_vec();
        let mut pre_img = false;
        for &child in &children {
            let Some(child_el) = self.document.node(child).and_then(|node| node.as_element())
            else {
                continue;
            };
            if child_el.name() == "img" {
                pre_img = true;
            } else if child_el.name() == "source" && pre_img {
                self.push_error(
                    "Element “source” not allowed as child of element “picture” in this context. (Suppressing further errors from this subtree.)"
                        .to_owned(),
                );
                return;
            }
        }
        let mut img_count = 0usize;
        let mut seen_img = false;
        for (position, child) in children.iter().enumerate() {
            let child = *child;
            let Some(child_node) = self.document.node(child) else {
                continue;
            };
            if let Some(text) = child_node.data().as_text() {
                if !text.trim().is_empty() {
                    self.push_error(
                        "Text not allowed in element “picture” in this context.".to_owned(),
                    );
                }
                continue;
            }
            let Some(child_el) = child_node.as_element() else {
                continue;
            };
            let name = child_el.name();
            if !matches!(name, "source" | "img" | "script" | "template") {
                self.push_error(format!(
                    "Element “{name}” not allowed as child of element “picture” in this context. (Suppressing further errors from this subtree.)"
                ));
                continue;
            }
            if name == "source" && seen_img {
                self.push_error(
                    "Element “source” not allowed as child of element “picture” in this context. (Suppressing further errors from this subtree.)"
                        .to_owned(),
                );
                continue;
            }
            if name == "source" && self.source_has_following_candidate(&children[position + 1..]) {
                let media = child_el.attribute("media");
                let has_type = child_el.attribute("type").is_some();
                if media.is_none() && !has_type {
                    self.push_error(
                        "A “source” element that has a following sibling “source” element or “img” element with a “srcset” attribute must have a “media” attribute and/or “type” attribute."
                            .to_owned(),
                    );
                    continue;
                }
                if let Some(media) = media {
                    let trimmed = media.trim();
                    if trimmed.is_empty() {
                        self.push_error(
                            "Value of “media” attribute here must not be empty.".to_owned(),
                        );
                        continue;
                    }
                    if trimmed.eq_ignore_ascii_case("all") {
                        self.push_error(
                            "Value of “media” attribute here must not be “all”.".to_owned(),
                        );
                        continue;
                    }
                }
            }
            if name == "img" {
                seen_img = true;
                img_count += 1;
                if img_count > 1 {
                    self.push_error(
                        "Element “img” not allowed as child of element “picture” in this context. (Suppressing further errors from this subtree.)"
                            .to_owned(),
                    );
                    continue;
                }
            }
            self.visit(child, Some((element, id)), Mode::Normal);
        }
    }

    /// Returns true when a later sibling is a `source` or an `img` with `srcset`.
    fn source_has_following_candidate(&self, siblings: &[NodeId]) -> bool {
        for &sibling in siblings {
            let Some(node) = self.document.node(sibling) else {
                continue;
            };
            let Some(element) = node.as_element() else {
                continue;
            };
            if element.name() == "source" {
                return true;
            }
            if element.name() == "img" && element.attribute("srcset").is_some() {
                return true;
            }
        }
        false
    }

    /// Visits the children of a `menu` element.
    fn visit_menu(&mut self, element: &Element, id: NodeId) {
        let Some(node) = self.document.node(id) else {
            return;
        };
        let children: Vec<NodeId> = node.children().to_vec();
        for child in children {
            let Some(child_node) = self.document.node(child) else {
                continue;
            };
            if let Some(text) = child_node.data().as_text() {
                if !text.trim().is_empty() {
                    self.push_error(
                        "Text not allowed in element “menu” in this context.".to_owned(),
                    );
                }
                continue;
            }
            let Some(child_el) = child_node.as_element() else {
                continue;
            };
            let name = child_el.name();
            if matches!(name, "li" | "script" | "template") {
                self.visit(child, Some((element, id)), Mode::Normal);
            } else {
                self.push_error(format!(
                    "Element “{name}” not allowed as child of element “menu” in this context. (Suppressing further errors from this subtree.)"
                ));
            }
        }
    }

    /// Checks the attributes of one HTML element.
    fn check_element_attrs(&mut self, element: &Element, parent: Option<&Element>) {
        let tag = element.name();
        let parent_tag = parent
            .filter(|p| p.namespace() == Namespace::Html)
            .map(Element::name);
        for attribute in element.attributes() {
            let name = full_name(attribute);
            self.report.checked_attributes += 1;
            if let Some(message) = self.obsolete_attribute(tag, &name) {
                self.push_error(message);
                continue;
            }
            if let Some(message) = self.check_xml_attribute(element, &name, attribute.value()) {
                self.push_error(message);
                continue;
            }
            if name == "xmlns" || name.starts_with("xmlns:") {
                continue;
            }
            if name.starts_with("data-") {
                if let Some(message) = self.check_data_attribute(tag, &name) {
                    self.push_error(message);
                }
                continue;
            }
            if tag == "area"
                && name == "coords"
                && element
                    .attribute("shape")
                    .is_some_and(|shape| shape.trim().eq_ignore_ascii_case("default"))
            {
                self.push_error(
                    "Attribute “coords” not allowed on element “area” at this point.".to_owned(),
                );
                continue;
            }
            // `contextmenu` is not global; on `embed` it is allowed as an
            // unknown attribute.
            if name == "contextmenu" && tag != "embed" {
                self.push_error(format!(
                    "Attribute “contextmenu” not allowed on element “{tag}” at this point."
                ));
                continue;
            }
            if self.xhtml && tag == "menu" && name == "type" {
                self.push_error(
                    "Attribute “type” not allowed on element “menu” at this point.".to_owned(),
                );
                continue;
            }
            if name == "xml:lang" {
                if !self.xhtml && element.attribute("lang") != Some(attribute.value()) {
                    self.push_error(
                        "When the attribute “xml:lang” in no namespace is specified, the element must also have the attribute “lang” present with the same value."
                            .to_owned(),
                    );
                }
                continue;
            }
            if name == "lang" {
                let value = attribute.value().trim();
                if value == "mo" {
                    self.push_warning(
                        "Bad value “mo” for attribute “lang” on element “body”: Bad language tag: The language subtag “mo” is deprecated. Use “ro” instead."
                            .to_owned(),
                    );
                    continue;
                }
                if value == "bat-smg" {
                    self.push_error(
                        "Bad value “bat-smg” for attribute “lang” on element “body”: Bad language tag: Bad extlang subtag “smg”."
                            .to_owned(),
                    );
                    continue;
                }
                continue;
            }
            if name == "prefix" {
                if let Some(message) = check_prefix_attribute(attribute.value()) {
                    let suffix = if message.is_empty() {
                        String::new()
                    } else {
                        format!(" {message}")
                    };
                    self.push_error(format!(
                        "Bad value “{}” for attribute “prefix” on element “{tag}”.{suffix}",
                        attribute.value()
                    ));
                }
                continue;
            }
            if name == "role" {
                if !role_allowed(tag) {
                    self.push_error(format!(
                        "Attribute “role” not allowed on element “{tag}” at this point."
                    ));
                    continue;
                }
                if let Some(message) = check_role_value(tag, attribute.value()) {
                    self.push_error(message);
                }
                continue;
            }
            if let Some(message) = self.check_attr_value(tag, &name, attribute.value()) {
                self.push_error(message);
                continue;
            }
            if name.starts_with("aria-") || name.starts_with("on") || is_global(&name) {
                continue;
            }
            if name == "href" && !matches!(tag, "a" | "area" | "base" | "link") {
                self.push_error(format!(
                    "Attribute “href” not allowed on element “{tag}” at this point."
                ));
                continue;
            }
            if name == "src"
                && !matches!(
                    tag,
                    "audio"
                        | "embed"
                        | "iframe"
                        | "img"
                        | "input"
                        | "script"
                        | "source"
                        | "track"
                        | "video"
                )
            {
                self.push_error(format!(
                    "Attribute “src” not allowed on element “{tag}” at this point."
                ));
                continue;
            }
            if let Some(allowed) = element_allowed_attributes(tag, parent_tag) {
                if !allowed.contains(&name.as_str()) {
                    self.push_error(format!(
                        "Attribute “{name}” not allowed on element “{tag}” at this point."
                    ));
                }
            }
        }
    }

    /// Checks an obsolete attribute and returns its message.
    fn obsolete_attribute(&self, tag: &str, attr: &str) -> Option<String> {
        match (tag, attr) {
            ("head", "profile") => Some("The “profile” attribute on the “head” element is obsolete. To declare which “meta” terms are used in the document, instead register the names as meta extensions. To trigger specific UA behaviors, use a “link” element instead.".to_owned()),
            ("script", "language") => Some("The “language” attribute on the “script” element is obsolete. Use the “type” attribute instead.".to_owned()),
            ("iframe", "frameborder") => Some("The “frameborder” attribute on the “iframe” element is obsolete. Use CSS instead.".to_owned()),
            ("table", "align") => Some("The “align” attribute on the “table” element is obsolete. Use CSS instead.".to_owned()),
            _ => None,
        }
    }

    /// Checks the `xmlns` and `xml` namespace attributes.
    fn check_xml_attribute(&self, element: &Element, name: &str, value: &str) -> Option<String> {
        if name == "xml:id" || name == "xml:base" {
            return Some(format!(
                "Attribute “{name}” not allowed on element “{}” at this point.",
                element.name()
            ));
        }
        if name == "xmlns" {
            if element.namespace() == Namespace::Svg {
                if value != "http://www.w3.org/2000/svg" {
                    return Some(format!(
                        "Bad value “{value}” for the attribute “xmlns” (only “http://www.w3.org/2000/svg” permitted here)."
                    ));
                }
                return None;
            }
            if value != "http://www.w3.org/1999/xhtml" {
                return Some("Attribute “xmlns” not allowed here.".to_owned());
            }
            return None;
        }
        if let Some(prefix) = name.strip_prefix("xmlns:") {
            if element.namespace() == Namespace::Svg {
                if prefix == "xlink" {
                    if value != "http://www.w3.org/1999/xlink" {
                        return Some(format!(
                            "Bad value “{value}” for the attribute “xmlns:link” (only “http://www.w3.org/1999/xlink” permitted here)."
                        ));
                    }
                    return None;
                }
                return Some(format!("Attribute “xmlns:{prefix}” not allowed here."));
            }
            return Some(format!("Attribute “xmlns:{prefix}” not allowed here."));
        }
        None
    }

    /// Checks a `data-*` attribute name.
    fn check_data_attribute(&self, tag: &str, name: &str) -> Option<String> {
        let rest = name.strip_prefix("data-")?;
        if rest.is_empty() {
            return Some(format!(
                "Attribute “data-” not allowed on element “{tag}” at this point."
            ));
        }
        if rest.chars().any(|c| c.is_ascii_uppercase()) {
            if self.xhtml {
                return Some(
                    "“data-*” attributes must not have characters from the range “A”…“Z” in the name."
                        .to_owned(),
                );
            }
            return Some(
                "“data-*” attribute names must be XML 1.0 4th ed. plus Namespaces NCNames."
                    .to_owned(),
            );
        }
        if rest.contains(':') {
            return Some(
                "“data-*” attribute names must be XML 1.0 4th ed. plus Namespaces NCNames."
                    .to_owned(),
            );
        }
        None
    }

    /// Checks the value of an attribute with a specific datatype.
    fn check_attr_value(&self, tag: &str, attr: &str, value: &str) -> Option<String> {
        if attr == "xml:lang" {
            return None;
        }
        if attr == "accesskey" {
            if let Some(message) = check_key_labels(value) {
                return Some(format!(
                    "Bad value “{value}” for attribute “accesskey” on element “{tag}”: Bad key label list: {message}"
                ));
            }
        }
        if tag == "embed" && attr == "type" {
            if let Some(message) = crate::mime::check_mime_type(value) {
                return Some(format!(
                    "Bad value “{value}” for attribute “type” on element “embed”: Bad MIME type: {message}"
                ));
            }
        }
        if attr == "spellcheck" {
            let lower = value.to_ascii_lowercase();
            if !matches!(lower.as_str(), "true" | "false" | "") {
                return Some(format!(
                    "Bad value “{value}” for attribute “spellcheck” on element “{tag}”."
                ));
            }
        }
        if tag == "a" && attr == "name" {
            if value.is_empty() {
                return Some(format!(
                    "Bad value “{value}” for attribute “name” on element “a”: Bad id: An ID must not be the empty string."
                ));
            }
            if value
                .chars()
                .any(|c| matches!(c, ' ' | '\t' | '\n' | '\x0C' | '\r'))
            {
                return Some(format!(
                    "Bad value “{value}” for attribute “name” on element “a”: Bad id: An ID must not contain whitespace."
                ));
            }
        }
        if tag == "img" && attr == "usemap" {
            if let Some(message) = check_hash_name(value) {
                return Some(format!(
                    "Bad value “{value}” for attribute “usemap” on element “img”: Bad hash-name reference: {message}"
                ));
            }
        }
        if matches!(
            (tag, attr),
            ("img", "width" | "height") | ("embed", "width" | "height")
        ) {
            if let Some(message) = check_non_negative_integer(value) {
                return Some(format!(
                    "Bad value “{value}” for attribute “{attr}” on element “{tag}”: Bad non-negative integer: {message}"
                ));
            }
        }
        if tag == "option" && attr == "label" && value.is_empty() {
            return Some(
                "Bad value “” for attribute “label” on element “option”: Bad non-empty string: Must not be empty."
                    .to_owned(),
            );
        }
        None
    }

    /// Checks the required attributes of one HTML element.
    fn check_required_attributes(&mut self, element: &Element, parent: Option<&Element>) {
        let tag = element.name();
        if tag == "img" && element.attribute("src").is_none() {
            self.push_error("Element “img” is missing required attribute “src”.".to_owned());
        }
        if tag == "img" && element.attribute("alt").is_none() {
            self.push_error(
                "An “img” element must have an “alt” attribute, except under certain conditions. For details, consult guidance on providing text alternatives for images."
                    .to_owned(),
            );
        }
        if tag == "source"
            && parent.is_some_and(|p| p.name() == "picture")
            && element.attribute("srcset").is_none()
        {
            self.push_error("Element “source” is missing required attribute “srcset”.".to_owned());
        }
        if tag == "a"
            && element.attribute("download").is_some()
            && element.attribute("href").is_none()
        {
            self.push_error("Element “a” is missing required attribute “href”.".to_owned());
        }
        if tag == "bdo" && element.attribute("dir").is_none() {
            self.push_error("Element “bdo” must have attribute “dir”.".to_owned());
        }
        if tag == "link" {
            if element.attribute("imagesizes").is_some()
                && element.attribute("imagesrcset").is_none()
            {
                self.push_error(
                    "The “imagesizes” attribute may be specified only if the “imagesrcset” attribute is also present."
                        .to_owned(),
                );
            }
            if element.attribute("imagesrcset").is_some() {
                let rel = element.attribute("rel").unwrap_or("");
                if !rel
                    .split_whitespace()
                    .any(|t| t.eq_ignore_ascii_case("preload"))
                {
                    self.push_error(
                        "A “link” element with an “imagesrcset” attribute must have a “rel” attribute that contains the value “preload”."
                            .to_owned(),
                    );
                } else if element.attribute("as") != Some("image") {
                    self.push_error(
                        "A “link” element with an “imagesrcset” attribute must have an “as” attribute with value “image”."
                            .to_owned(),
                    );
                }
            }
        }
        if tag == "map" {
            if let (Some(id), Some(name)) = (element.attribute("id"), element.attribute("name")) {
                if id != name {
                    self.push_error(
                        "The “id” attribute on a “map” element must have an the same value as the “name” attribute."
                            .to_owned(),
                    );
                }
            }
        }
        if tag == "meter" && element.attribute("value").is_none() {
            self.push_error("Element “meter” is missing required attribute “value”.".to_owned());
        }
        if tag == "meter" {
            if let (Some(min), Some(value)) = (
                attribute_number(element, "min"),
                attribute_number(element, "value"),
            ) {
                if min > value {
                    self.push_error(
                        "The value of the “min” attribute must be less than or equal to the value of the “value” attribute."
                            .to_owned(),
                    );
                }
            }
            if let (Some(value), Some(max)) = (
                attribute_number(element, "value"),
                attribute_number(element, "max"),
            ) {
                if value > max {
                    self.push_error(
                        "The value of the “value” attribute must be less than or equal to the value of the “max” attribute."
                            .to_owned(),
                    );
                }
            }
        }
        if tag == "progress" {
            if let Some(value) = attribute_number(element, "value") {
                match attribute_number(element, "max") {
                    None if value > 1.0 => self.push_error(
                        "The value of the  “value” attribute must be less than or equal to one when the “max” attribute is absent."
                            .to_owned(),
                    ),
                    Some(max) if value > max => self.push_error(
                        "The value of the  “value” attribute must be less than or equal to the value of the “max” attribute."
                            .to_owned(),
                    ),
                    _ => {}
                }
            }
        }
        if tag == "style" {
            if let Some(value) = element.attribute("type") {
                if value != "text/css" {
                    self.push_error("The only allowed value for the “type” attribute for the “style” element is “text/css” (with no parameters). (But the attribute is not needed and should be omitted altogether.)".to_owned());
                }
            }
        }
        if tag == "input" {
            if let Some(list) = element.attribute("list") {
                if !self.facts.datalist_ids.contains(list) {
                    self.push_error(
                        "The “list” attribute of the “input” element must refer to a “datalist” element."
                            .to_owned(),
                    );
                }
            }
        }
    }

    /// Checks the ARIA rules of one HTML element.
    fn check_aria(&mut self, element: &Element) {
        if element.name() == "img"
            && element.attribute("alt") == Some("")
            && element.attribute("role").is_some()
        {
            self.push_error(
                "An “img” element which has an “alt” attribute whose value is the empty string must not have a “role” attribute."
                    .to_owned(),
            );
            return;
        }
        let role = element
            .attribute("role")
            .map(|r| r.trim().to_ascii_lowercase());
        if element.name() == "input" {
            let kind = element
                .attribute("type")
                .unwrap_or("text")
                .trim()
                .to_ascii_lowercase();
            if role.as_deref() == Some("textbox")
                && kind == "text"
                && element.attribute("list").is_none()
            {
                self.push_warning(
                    "The “textbox” role is unnecessary for an “input” element that has no “list” attribute and whose type is “text”."
                        .to_owned(),
                );
            }
            if kind == "checkbox" && element.attribute("aria-checked").is_some() {
                self.push_warning(
                    "The “aria-checked” attribute should not be used on an “input” element which has a “type” attribute whose value is “checkbox”."
                        .to_owned(),
                );
            }
        }
        if let Some(label) = element.attribute("aria-label") {
            if !label.trim().is_empty()
                && (element.name() == "div" && role.is_none()
                    || self.in_presentation_table
                        && matches!(element.name(), "td" | "th")
                        && role.is_none())
            {
                self.push_warning(
                    "Possible misuse of “aria-label”. (If you disagree with this warning, file an issue report or send e-mail to www-validator@w3.org.)"
                        .to_owned(),
                );
            }
        }
    }

    /// Checks the children that one element requires.
    fn finish_element(&mut self, element: &Element, id: NodeId) {
        let tag = element.name();
        if tag == "picture" && !has_child(self.document, id, "img") {
            self.push_error(
                "Element “picture” is missing required child element “img”.".to_owned(),
            );
        }
        if tag == "option"
            && element.attribute("label").is_none()
            && self
                .document
                .text_content(id)
                .is_none_or(|text| text.trim().is_empty())
        {
            self.push_error(
                "Element “option” without attribute “label” must not be empty.".to_owned(),
            );
        }
        if tag == "table" && table_cells_overlap(self.document, id) {
            self.push_error("Table cell is overlapped by later table cell.".to_owned());
        }
        if self.xhtml && tag == "table" {
            for message in xhtml_table_messages(self.document, id) {
                self.push_error(message);
            }
        }
        if tag == "head" && !has_child(self.document, id, "title") {
            self.push_error("Element “head” is missing required child element “title”.".to_owned());
        }
        if tag == "title"
            && self
                .document
                .text_content(id)
                .is_none_or(|text| text.trim().is_empty())
        {
            self.push_error("Element “title” must not be empty.".to_owned());
        }
        if tag == "label" {
            let descendants = self.descendant_elements(id);
            let labelable = descendants
                .iter()
                .filter(|(name, _)| {
                    matches!(
                        name.as_str(),
                        "button"
                            | "input"
                            | "meter"
                            | "output"
                            | "progress"
                            | "select"
                            | "textarea"
                    )
                })
                .count();
            if labelable > 1 {
                self.push_error(
                    "The “label” element may contain at most one “button”, “input”, “meter”, “output”, “progress”, “select”, or “textarea” descendant."
                        .to_owned(),
                );
            }
            if let Some(target) = element.attribute("for") {
                for (name, id) in &descendants {
                    if name == "input" && id.as_deref() != Some(target) {
                        self.push_error(
                            "Any “input” descendant of a “label” element with a “for” attribute must have an ID value that matches that “for” attribute."
                                .to_owned(),
                        );
                        break;
                    }
                }
            }
        }
        if tag == "ruby" {
            let has_rt = has_child(self.document, id, "rt");
            let has_rtc = has_child(self.document, id, "rtc");
            let has_rp = has_child(self.document, id, "rp");
            let empty_rt = self.document.node(id).is_some_and(|node| {
                node.children().iter().any(|&child| {
                    self.document
                        .node(child)
                        .and_then(|node| node.as_element())
                        .is_some_and(|e| e.name() == "rt")
                        && self
                            .document
                            .node(child)
                            .is_some_and(|rt| rt.children().is_empty())
                })
            });
            if !(has_rt || has_rtc) || (has_rp && empty_rt) {
                if has_rp {
                    self.push_error(
                        "Element “ruby” is missing one or more of the following child elements: [rt, rtc]."
                            .to_owned(),
                    );
                } else {
                    self.push_error(
                        "Element “ruby” is missing one or more of the following child elements: [rp, rt, rtc]."
                            .to_owned(),
                    );
                }
            }
        }
    }

    /// Collects the names and IDs of the descendant elements of one node.
    fn descendant_elements(&self, id: NodeId) -> Vec<(String, Option<String>)> {
        let mut result = Vec::new();
        let Some(node) = self.document.node(id) else {
            return result;
        };
        let mut stack: Vec<NodeId> = node.children().to_vec();
        while let Some(child) = stack.pop() {
            let Some(child_node) = self.document.node(child) else {
                continue;
            };
            if let Some(element) = child_node.as_element() {
                result.push((
                    element.name().to_owned(),
                    element.attribute("id").map(str::to_owned),
                ));
            }
            stack.extend(child_node.children().iter().copied());
        }
        result
    }

    /// Pushes one error diagnostic.
    fn push_error(&mut self, message: String) {
        self.report.diagnostics.push(Diagnostic {
            severity: Severity::Error,
            rule: RULE_SCHEMA,
            message,
        });
    }

    /// Pushes one warning diagnostic.
    fn push_warning(&mut self, message: String) {
        self.report.diagnostics.push(Diagnostic {
            severity: Severity::Warning,
            rule: RULE_SCHEMA,
            message,
        });
    }
}

/// Obsolete elements and their replacement text.
fn obsolete_element(name: &str) -> Option<&'static str> {
    match name {
        "acronym" => Some("The “acronym” element is obsolete. Use the “abbr” element instead."),
        "applet" => Some("The “applet” element is obsolete. Use the “object” element instead."),
        "basefont" | "big" | "center" | "font" | "strike" | "tt" => {
            Some("is obsolete. Use CSS instead.")
        }
        "dir" => Some("The “dir” element is obsolete. Use the “ul” element instead."),
        "frameset" | "noframes" => Some(
            "is obsolete. Use the “iframe” element and CSS instead, or use server-side includes.",
        ),
        "keygen" => Some("The “keygen” element is obsolete."),
        _ => None,
    }
}

/// Formats the obsolete message of an element.
fn obsolete_message(name: &str) -> Option<String> {
    let text = obsolete_element(name)?;
    if text == "The “keygen” element is obsolete." || text.starts_with("The “") {
        Some(text.to_owned())
    } else {
        Some(format!("The “{name}” element {text}"))
    }
}

/// Returns the qualified name of one attribute.
fn full_name(attribute: &Attribute) -> String {
    match attribute.prefix() {
        Some(prefix) => format!("{prefix}:{}", attribute.name()),
        None => attribute.name().to_owned(),
    }
}

/// Returns true for a global attribute name.
fn is_global(name: &str) -> bool {
    GLOBAL_ATTRIBUTES.contains(&name)
}

/// Returns true when the `role` attribute is allowed on one HTML element.
fn role_allowed(tag: &str) -> bool {
    !matches!(
        tag,
        "picture"
            | "source"
            | "head"
            | "html"
            | "base"
            | "meta"
            | "link"
            | "style"
            | "title"
            | "script"
            | "param"
            | "track"
    )
}

/// Returns the attribute list of one HTML element, when it is strict.
fn element_allowed_attributes(tag: &str, parent: Option<&str>) -> Option<&'static [&'static str]> {
    Some(match tag {
        "picture" => &[],
        "source" => match parent {
            Some("picture") => &["srcset", "sizes", "media", "type", "width", "height"],
            _ => &["src", "type"],
        },
        "img" => &[
            "alt",
            "src",
            "srcset",
            "sizes",
            "crossorigin",
            "decoding",
            "height",
            "width",
            "ismap",
            "loading",
            "referrerpolicy",
            "usemap",
            "fetchpriority",
            "controls",
        ],
        "audio" => &[
            "src",
            "crossorigin",
            "preload",
            "autoplay",
            "loop",
            "mediagroup",
            "muted",
            "controls",
        ],
        "video" => &[
            "src",
            "crossorigin",
            "preload",
            "autoplay",
            "loop",
            "mediagroup",
            "muted",
            "controls",
            "poster",
            "width",
            "height",
            "playsinline",
            "loading",
        ],
        "track" => &["kind", "src", "srclang", "label", "default"],
        "object" => &[
            "data",
            "type",
            "name",
            "form",
            "width",
            "height",
            "usemap",
            "typemustmatch",
        ],
        "embed" => &[
            "src",
            "type",
            "width",
            "height",
            "name",
            "srcset",
            "sizes",
            "contextmenu",
        ],
        "input" => &[
            "accept",
            "alt",
            "autocomplete",
            "checked",
            "dirname",
            "disabled",
            "form",
            "formaction",
            "formenctype",
            "formmethod",
            "formnovalidate",
            "formtarget",
            "height",
            "list",
            "max",
            "maxlength",
            "min",
            "minlength",
            "multiple",
            "name",
            "pattern",
            "placeholder",
            "readonly",
            "required",
            "size",
            "src",
            "step",
            "type",
            "value",
            "width",
            "popovertarget",
            "popovertargetaction",
        ],
        "link" => &[
            "href",
            "crossorigin",
            "rel",
            "media",
            "integrity",
            "hreflang",
            "type",
            "referrerpolicy",
            "sizes",
            "imagesrcset",
            "imagesizes",
            "as",
            "color",
            "disabled",
            "fetchpriority",
            "blocking",
        ],
        "script" => &[
            "src",
            "type",
            "async",
            "defer",
            "crossorigin",
            "integrity",
            "nomodule",
            "referrerpolicy",
            "fetchpriority",
            "blocking",
        ],
        "iframe" => &[
            "src",
            "srcdoc",
            "name",
            "sandbox",
            "allow",
            "allowfullscreen",
            "width",
            "height",
            "referrerpolicy",
            "loading",
        ],
        "style" => &["media", "type", "blocking"],
        "option" => &["disabled", "label", "selected", "value"],
        "a" => &[
            "href",
            "target",
            "download",
            "ping",
            "rel",
            "hreflang",
            "type",
            "referrerpolicy",
            "name",
        ],
        "area" => &[
            "alt",
            "coords",
            "shape",
            "href",
            "target",
            "download",
            "ping",
            "rel",
            "referrerpolicy",
        ],
        "time" => &["datetime"],
        "label" => &["for", "form"],
        "meta" => &["name", "http-equiv", "content", "charset", "media"],
        "base" => &["href", "target"],
        "form" => &[
            "action",
            "method",
            "enctype",
            "name",
            "accept-charset",
            "autocomplete",
            "novalidate",
            "target",
            "rel",
        ],
        "button" => &[
            "type",
            "name",
            "value",
            "disabled",
            "form",
            "action",
            "formaction",
            "formenctype",
            "formmethod",
            "formnovalidate",
            "formtarget",
            "autofocus",
            "popovertarget",
            "popovertargetaction",
        ],
        "html" => &["manifest"],
        _ => return None,
    })
}

/// Returns the forbidden descendant element of `dt`.
fn forbidden_dt_descendant(tag: &str) -> Option<&'static str> {
    match tag {
        "h1" => Some("h1"),
        "h2" => Some("h2"),
        "h3" => Some("h3"),
        "h4" => Some("h4"),
        "h5" => Some("h5"),
        "h6" => Some("h6"),
        "header" => Some("header"),
        "footer" => Some("footer"),
        "hgroup" => Some("hgroup"),
        "article" => Some("article"),
        "nav" => Some("nav"),
        "section" => Some("section"),
        "address" => Some("address"),
        _ => None,
    }
}

/// Returns true when a child element is allowed in a phrasing parent.
fn child_allowed(parent: &str, child: &str) -> bool {
    if matches!(child, "script" | "template") {
        return true;
    }
    if matches!(parent, "audio" | "video") && matches!(child, "source" | "track") {
        return true;
    }
    if PHRASING_PARENTS.contains(&parent) {
        return is_phrasing(child);
    }
    if matches!(child, "dt" | "dd") && !matches!(parent, "dl" | "div") {
        return false;
    }
    if child == "param" && parent != "object" {
        return false;
    }
    if matches!(parent, "ul" | "ol") {
        return child == "li";
    }
    if parent == "hgroup" {
        return matches!(child, "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "p");
    }
    if parent == "rp" {
        return false;
    }
    if parent == "table" {
        return matches!(
            child,
            "caption" | "colgroup" | "thead" | "tbody" | "tfoot" | "tr"
        );
    }
    true
}

/// Parents whose children must be phrasing content.
const PHRASING_PARENTS: &[&str] = &[
    "p", "span", "strong", "em", "b", "i", "u", "s", "small", "code", "kbd", "samp", "var", "sub",
    "sup", "mark", "q", "cite", "dfn", "abbr", "label", "button", "legend", "summary", "output",
    "time", "data", "bdi", "bdo", "h1", "h2", "h3", "h4", "h5", "h6",
];

/// Elements that count as phrasing content.
fn is_phrasing(tag: &str) -> bool {
    matches!(
        tag,
        "a" | "abbr"
            | "acronym"
            | "applet"
            | "area"
            | "audio"
            | "b"
            | "bdi"
            | "bdo"
            | "br"
            | "button"
            | "canvas"
            | "cite"
            | "code"
            | "data"
            | "datalist"
            | "del"
            | "dfn"
            | "em"
            | "embed"
            | "font"
            | "i"
            | "iframe"
            | "img"
            | "input"
            | "ins"
            | "kbd"
            | "keygen"
            | "label"
            | "link"
            | "map"
            | "mark"
            | "meta"
            | "meter"
            | "noscript"
            | "object"
            | "output"
            | "picture"
            | "progress"
            | "q"
            | "ruby"
            | "s"
            | "samp"
            | "strike"
            | "tt"
            | "script"
            | "select"
            | "small"
            | "span"
            | "strong"
            | "sub"
            | "sup"
            | "svg"
            | "template"
            | "textarea"
            | "time"
            | "u"
            | "var"
            | "video"
            | "wbr"
    )
}

/// Returns true when an element has a child with the given name.
fn has_child(document: &Document, id: NodeId, name: &str) -> bool {
    let Some(node) = document.node(id) else {
        return false;
    };
    node.children().iter().any(|&child| {
        document
            .node(child)
            .and_then(|node| node.as_element())
            .is_some_and(|e| e.name() == name)
    })
}

/// Checks an RDFa prefix attribute value. Returns a detail suffix when bad.
fn check_prefix_attribute(value: &str) -> Option<String> {
    let mut tokens = value.split_whitespace();
    while let Some(token) = tokens.next() {
        let Some(prefix) = token.strip_suffix(':') else {
            return Some(String::new());
        };
        let mut chars = prefix.chars();
        let valid = chars
            .next()
            .is_some_and(|c| c.is_ascii_alphabetic() || c == '_')
            && chars.all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'));
        if !valid {
            return Some(String::new());
        }
        let Some(iri) = tokens.next() else {
            return Some(String::new());
        };
        if iri.ends_with(':') && !iri.contains('/') {
            // A bare prefix-like token instead of an IRI.
            return Some(String::new());
        }
    }
    None
}

/// Returns the valid ARIA non-abstract roles.
const VALID_ROLES: &[&str] = &[
    "alert",
    "alertdialog",
    "application",
    "article",
    "banner",
    "blockquote",
    "button",
    "caption",
    "cell",
    "checkbox",
    "code",
    "columnheader",
    "combobox",
    "complementary",
    "contentinfo",
    "definition",
    "deletion",
    "dialog",
    "directory",
    "document",
    "emphasis",
    "feed",
    "figure",
    "form",
    "generic",
    "grid",
    "gridcell",
    "group",
    "heading",
    "img",
    "insertion",
    "link",
    "list",
    "listbox",
    "listitem",
    "log",
    "main",
    "marquee",
    "math",
    "menu",
    "menubar",
    "menuitem",
    "menuitemcheckbox",
    "menuitemradio",
    "meter",
    "navigation",
    "none",
    "note",
    "option",
    "paragraph",
    "presentation",
    "progressbar",
    "radio",
    "radiogroup",
    "region",
    "row",
    "rowgroup",
    "rowheader",
    "scrollbar",
    "search",
    "searchbox",
    "separator",
    "slider",
    "spinbutton",
    "status",
    "strong",
    "subscript",
    "suggestion",
    "superscript",
    "switch",
    "tab",
    "table",
    "tablist",
    "tabpanel",
    "term",
    "textbox",
    "time",
    "timer",
    "toolbar",
    "tooltip",
    "tree",
    "treegrid",
    "treeitem",
    "comment",
    "mark",
];

/// Checks the tokens of a `role` attribute. Returns an error message when bad.
fn check_role_value(tag: &str, value: &str) -> Option<String> {
    let tokens: Vec<&str> = value.split_whitespace().collect();
    if tokens.is_empty() {
        return None;
    }
    let valid: Vec<&str> = tokens
        .iter()
        .copied()
        .filter(|token| VALID_ROLES.contains(&token.to_ascii_lowercase().as_str()))
        .collect();
    if valid.len() == tokens.len() {
        return None;
    }
    if valid.is_empty() {
        return Some(format!(
            "Bad value “{value}” for attribute “role” on element “{tag}”."
        ));
    }
    let bad = tokens
        .iter()
        .find(|token| !VALID_ROLES.contains(&token.to_ascii_lowercase().as_str()))?;
    Some(format!(
        "Discarding unrecognized token “{bad}” from value of attribute “role”. Browsers ignore any token that is not a defined ARIA non-abstract role."
    ))
}

/// Checks a list of key labels.
fn check_key_labels(value: &str) -> Option<&'static str> {
    let mut seen: Vec<Vec<char>> = Vec::new();
    for label in value.split_whitespace() {
        let chars: Vec<char> = label.chars().collect();
        if chars.len() > 1 {
            return Some(
                "Key label has multiple characters. Each key label must be a single character.",
            );
        }
        if seen.contains(&chars) {
            return Some("Duplicate key label. Each key label must be unique.");
        }
        seen.push(chars);
    }
    None
}

/// Checks a hash-name reference.
fn check_hash_name(value: &str) -> Option<&'static str> {
    if value.is_empty() {
        return Some("The empty string is not a valid hash-name reference.");
    }
    if !value.starts_with('#') {
        return Some("A hash-name reference must start with “#”.");
    }
    if value.len() == 1 {
        return Some("A hash-name reference must have at least one character after “#”.");
    }
    None
}

/// Checks a non-negative integer.
fn check_non_negative_integer(value: &str) -> Option<String> {
    if value.is_empty() {
        return Some("The empty string is not a valid non-negative integer.".to_owned());
    }
    for c in value.chars() {
        if !c.is_ascii_digit() {
            return Some(format!("Expected a digit but saw “{c}” instead."));
        }
    }
    None
}

/// Reads a numeric attribute value, when it parses as a number.
fn attribute_number(element: &Element, name: &str) -> Option<f64> {
    element
        .attribute(name)
        .and_then(|value| value.trim().parse::<f64>().ok())
}

/// Reads a positive table cell span attribute, defaulting to one.
fn cell_span(cell: &Element, name: &str) -> usize {
    cell.attribute(name)
        .and_then(|value| value.trim().parse::<usize>().ok())
        .filter(|&value| value > 0)
        .unwrap_or(1)
}

/// Returns true when two table cells of one table cover the same grid slot.
fn table_cells_overlap(document: &Document, id: NodeId) -> bool {
    let mut rows: Vec<Vec<&Element>> = Vec::new();
    fn collect_rows<'a>(document: &'a Document, id: NodeId, rows: &mut Vec<Vec<&'a Element>>) {
        let Some(node) = document.node(id) else {
            return;
        };
        for &child in node.children() {
            let Some(element) = document.node(child).and_then(|node| node.as_element()) else {
                continue;
            };
            match element.name() {
                "tr" => {
                    let mut row = Vec::new();
                    if let Some(row_node) = document.node(child) {
                        for &cell in row_node.children() {
                            if let Some(cell_el) =
                                document.node(cell).and_then(|node| node.as_element())
                            {
                                if matches!(cell_el.name(), "td" | "th") {
                                    row.push(cell_el);
                                }
                            }
                        }
                    }
                    rows.push(row);
                }
                "thead" | "tbody" | "tfoot" => collect_rows(document, child, rows),
                _ => {}
            }
        }
    }
    collect_rows(document, id, &mut rows);
    let mut occupied: Vec<(usize, usize)> = Vec::new();
    for (row_index, row) in rows.iter().enumerate() {
        let mut col = 0usize;
        for cell in row {
            while occupied.contains(&(row_index, col)) {
                col += 1;
            }
            let rowspan = cell_span(cell, "rowspan");
            let colspan = cell_span(cell, "colspan");
            for r in row_index..row_index + rowspan {
                for c in col..col + colspan {
                    if occupied.contains(&(r, c)) {
                        return true;
                    }
                    occupied.push((r, c));
                }
            }
            col += colspan;
        }
    }
    false
}

/// Returns the error for content that follows a `figcaption` in `figure`.
fn figure_trailing_content(document: &Document, children: &[NodeId]) -> Option<String> {
    let mut after_caption = false;
    for &child in children {
        let Some(node) = document.node(child) else {
            continue;
        };
        if let Some(element) = node.as_element() {
            if element.name() == "figcaption" {
                after_caption = true;
            } else if after_caption {
                return Some(format!(
                    "Element “{}” not allowed as child of element “figure” in this context. (Suppressing further errors from this subtree.)",
                    element.name()
                ));
            }
        } else if let Some(text) = node.data().as_text() {
            if after_caption && !text.trim().is_empty() {
                return Some("Text not allowed in element “figure” in this context.".to_owned());
            }
        }
    }
    None
}

/// Returns true when one of the children has non-whitespace text.
fn has_non_whitespace_text(document: &Document, children: &[NodeId]) -> bool {
    children.iter().any(|&child| {
        document.node(child).is_some_and(|node| {
            node.data()
                .as_text()
                .is_some_and(|text| !text.trim().is_empty())
        })
    })
}

/// Returns the XHTML table structure messages for one table.
fn xhtml_table_messages(document: &Document, id: NodeId) -> Vec<String> {
    let mut messages = Vec::new();
    let Some(node) = document.node(id) else {
        return messages;
    };
    // Collect row groups: (name, rows, implicit).
    let mut groups: Vec<(String, Vec<NodeId>, bool)> = Vec::new();
    let direct: Vec<NodeId> = node
        .children()
        .iter()
        .copied()
        .filter(|&child| {
            document
                .node(child)
                .and_then(|node| node.as_element())
                .is_some_and(|element| element.name() == "tr")
        })
        .collect();
    if !direct.is_empty() {
        groups.push(("tbody".to_owned(), direct, true));
    }
    for &child in node.children() {
        if let Some(element) = document.node(child).and_then(|node| node.as_element()) {
            if matches!(element.name(), "thead" | "tbody" | "tfoot") {
                let rows = document
                    .node(child)
                    .map(|group| {
                        group
                            .children()
                            .iter()
                            .copied()
                            .filter(|&row| {
                                document
                                    .node(row)
                                    .and_then(|node| node.as_element())
                                    .is_some_and(|e| e.name() == "tr")
                            })
                            .collect()
                    })
                    .unwrap_or_default();
                groups.push((element.name().to_owned(), rows, false));
            }
        }
    }
    let mut all_columns: Vec<bool> = Vec::new();
    for (group_name, rows, implicit) in &groups {
        let mut occupied: Vec<(usize, usize)> = Vec::new();
        let mut clipped = false;
        for (row_index, &row_id) in rows.iter().enumerate() {
            let cells = row_cells(document, row_id);
            if cells.is_empty() && *implicit && rows.len() > 1 {
                messages.push(format!(
                    "Row {} of an implicit row group has no cells beginning on it.",
                    row_index + 1
                ));
            }
            let mut col = 0usize;
            for cell in cells {
                while occupied.contains(&(row_index, col)) {
                    col += 1;
                }
                if all_columns.len() <= col {
                    all_columns.resize(col + 1, false);
                }
                all_columns[col] = true;
                let rowspan = cell_span(cell, "rowspan");
                let colspan = cell_span(cell, "colspan");
                if row_index + rowspan > rows.len() {
                    clipped = true;
                }
                for r in row_index..(row_index + rowspan).min(rows.len()) {
                    for c in col..col + colspan {
                        occupied.push((r, c));
                    }
                }
                col += colspan;
            }
        }
        if clipped {
            messages.push(format!(
                "Table cell spans past the end of its row group established by a “{group_name}” element; clipped to the end of the row group."
            ));
        }
    }
    if all_columns.iter().any(|&began| !began) {
        let column = all_columns.iter().position(|&began| !began).unwrap_or(0) + 1;
        messages.push(format!(
            "Table column {column} established by element “td” has no cells beginning in it."
        ));
    }
    messages
}

/// Returns the direct `td` and `th` children of one row.
fn row_cells(document: &Document, row: NodeId) -> Vec<&Element> {
    let mut cells = Vec::new();
    if let Some(node) = document.node(row) {
        for &child in node.children() {
            if let Some(element) = document.node(child).and_then(|node| node.as_element()) {
                if matches!(element.name(), "td" | "th") {
                    cells.push(element);
                }
            }
        }
    }
    cells
}
