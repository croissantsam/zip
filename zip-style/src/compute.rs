//! Computing a style for every node of a document.

use crate::cascade;
use crate::computed::ComputedStyle;
use crate::property::PropertyId;
use crate::selector::DomFacts;
use crate::stylesheet::StyleSheet;
use crate::variables::{self, CustomMap};
use std::borrow::Cow;
use zip_css::{Declaration, parse_declarations};
use zip_dom::{Document, NodeId};

/// Computed styles of one document, indexed by node.
///
/// The values borrow the stylesheet text when they can, so a `ComputedStyles`
/// lives no longer than the sheets it was computed from. Non-element nodes
/// keep the initial style: they are stored only so lookup stays a slot access.
#[derive(Clone, Debug)]
pub struct ComputedStyles<'a> {
    values: Vec<ComputedStyle<'a>>,
    elements: usize,
    ignored: usize,
}

impl<'a> ComputedStyles<'a> {
    /// Computes the style of every node in `document`.
    ///
    /// Sheets are in document order: a later sheet wins a tie against an
    /// earlier one, as a later `<style>` element does. The `style` attribute of
    /// an element is applied after every sheet. The tree is walked once from
    /// the root, so a parent is always computed before its children and
    /// inheritance needs no second pass.
    ///
    /// The values borrow the sheet text and the document text, so both must
    /// live as long as the result.
    pub fn compute(document: &'a Document, sheets: &[&StyleSheet<'a>]) -> Self {
        let mut values = vec![ComputedStyle::initial(); document.node_count()];
        let facts = DomFacts::new(document);
        let mut declarations = Vec::new();
        let mut candidates = Vec::new();
        let mut elements = 0;
        let mut ignored = 0;

        // One slot holds the empty custom map; every other slot holds the map
        // of an element that declares custom properties. Nodes share the slot
        // of their nearest ancestor with a map.
        let mut custom_maps: Vec<CustomMap<'a>> = vec![Vec::new()];
        let mut node_custom: Vec<usize> = vec![0; document.node_count()];

        let mut stack = vec![document.root()];
        while let Some(node) = stack.pop() {
            let parent = document.node(node).and_then(|current| current.parent());
            let parent_slot = parent.and_then(slot);
            let mut style = parent_slot
                .and_then(|index| values.get(index).cloned())
                .unwrap_or_else(ComputedStyle::initial);
            // The parent style is kept for the `inherit` keyword: a
            // non-inherited property reset below still takes the parent value
            // when the declaration asks for it.
            let inherited = style.clone();
            for property in PropertyId::ALL {
                if !property.is_inherited() {
                    style.set_borrowed(property, property.initial());
                }
            }

            let parent_custom = parent_slot
                .and_then(|index| node_custom.get(index).copied())
                .unwrap_or(0);
            let mut custom_index = parent_custom;
            let is_element = document
                .node(node)
                .is_some_and(|current| current.as_element().is_some());
            if is_element {
                cascade::collect(&facts, node, sheets, &mut declarations);
                let inline = inline_declarations(document, node);
                cascade::collect_inline(&inline, &mut declarations);
                let new_map = custom_maps
                    .get(parent_custom)
                    .and_then(|map| variables::apply(&mut declarations, map));
                if let Some(map) = new_map {
                    custom_maps.push(map);
                    custom_index = custom_maps.len() - 1;
                }
                // The user agent gives the body an 8 pixel margin. Putting it
                // in the style before the cascade lets an author `margin: 0`
                // win instead of looking like the initial value.
                if document
                    .element_name(node)
                    .is_some_and(|name| name.eq_ignore_ascii_case("body"))
                {
                    style.set_borrowed(PropertyId::MarginTop, "8px");
                    style.set_borrowed(PropertyId::MarginRight, "8px");
                    style.set_borrowed(PropertyId::MarginBottom, "8px");
                    style.set_borrowed(PropertyId::MarginLeft, "8px");
                }
                // The HTML `dir` attribute is a presentational hint for the
                // `direction` property. Set it before the cascade so a declared
                // `direction` wins and descendants inherit the attribute.
                if let Some(dir) = document
                    .node(node)
                    .and_then(|current| current.data().as_element())
                    .and_then(|element| {
                        element
                            .attributes()
                            .iter()
                            .find(|attribute| attribute.name().eq_ignore_ascii_case("dir"))
                    })
                    .map(|attribute| attribute.value())
                {
                    if dir.eq_ignore_ascii_case("rtl") {
                        style.set_borrowed(PropertyId::Direction, "rtl");
                    } else if dir.eq_ignore_ascii_case("ltr") {
                        style.set_borrowed(PropertyId::Direction, "ltr");
                    } else if dir.eq_ignore_ascii_case("auto") {
                        style.set_borrowed(
                            PropertyId::Direction,
                            auto_direction(document, node).unwrap_or("ltr"),
                        );
                    }
                }
                if document.element_namespace_uri(node) == Some(MATHML_NAMESPACE) {
                    mathml_hints(document, node, &mut style);
                }
                let custom = custom_maps.get(custom_index).unwrap_or(&custom_maps[0]);
                candidates.clear();
                let inherited_writing = style.get(PropertyId::WritingMode).trim().to_owned();
                ignored += cascade::expand(
                    &declarations,
                    custom,
                    &facts,
                    node,
                    &inherited_writing,
                    &mut candidates,
                );
                cascade::apply(&mut candidates, &mut style, &inherited);
                resolve_current_color(&mut style);
                if document.element_namespace_uri(node) == Some(MATHML_NAMESPACE) {
                    mathml_post_hints(document, node, &mut style);
                }
                elements += 1;
            }
            if let Some(entry) = slot(node).and_then(|index| values.get_mut(index)) {
                *entry = style;
            }
            if let Some(entry) = slot(node).and_then(|index| node_custom.get_mut(index)) {
                *entry = custom_index;
            }
            let Some(current) = document.node(node) else {
                continue;
            };
            for child in current.children().iter().rev() {
                stack.push(*child);
            }
        }

        Self {
            values,
            elements,
            ignored,
        }
    }

    /// Returns the computed style of one node.
    ///
    /// `None` means the node is not in this document.
    pub fn get(&self, node: NodeId) -> Option<&ComputedStyle<'a>> {
        self.values.get(slot(node)?)
    }

    /// Returns the number of nodes that hold a style.
    pub fn len(&self) -> usize {
        self.values.len()
    }

    /// Returns true when the document had no node.
    pub fn is_empty(&self) -> bool {
        self.values.is_empty()
    }

    /// Returns the number of element nodes that were cascaded.
    pub fn element_count(&self) -> usize {
        self.elements
    }

    /// Returns how often a matched declaration named an unsupported property.
    pub fn ignored_properties(&self) -> usize {
        self.ignored
    }
}

/// Finds the direction of the first strong character in the descendants of
/// `node`, for the HTML `dir=auto` presentational hint.
fn auto_direction(document: &Document, node: NodeId) -> Option<&'static str> {
    let current = document.node(node)?;
    for child in current.children() {
        let Some(child_node) = document.node(*child) else {
            continue;
        };
        if let Some(text) = child_node
            .data()
            .as_text()
            .or_else(|| child_node.data().as_cdata())
        {
            for character in text.chars() {
                if character == '\u{200F}' || is_rtl_strong(character) {
                    return Some("rtl");
                }
                if character == '\u{200E}'
                    || (character.is_alphabetic() && !is_rtl_strong(character))
                {
                    return Some("ltr");
                }
            }
            continue;
        }
        let Some(element) = child_node.as_element() else {
            continue;
        };
        let name = element.name();
        if name.eq_ignore_ascii_case("script")
            || name.eq_ignore_ascii_case("style")
            || name.eq_ignore_ascii_case("template")
        {
            continue;
        }
        if element.attribute("dir").is_some() {
            continue;
        }
        if let Some(direction) = auto_direction(document, *child) {
            return Some(direction);
        }
    }
    None
}

fn is_rtl_strong(character: char) -> bool {
    matches!(
        character as u32,
        0x0590..=0x08FF
            | 0xFB1D..=0xFDFF
            | 0xFE70..=0xFEFF
            | 0x10800..=0x10FFF
            | 0x1E800..=0x1EFFF
    )
}

/// Replaces `currentcolor` in `border-color`, `background-color`,
/// `text-decoration-color` and `outline-color` with the computed `color` of the
/// same element.
///
/// CSS resolves the keyword where the value is used, so an inherited `color`
/// reaches the border and the background of every descendant.
fn resolve_current_color<'a>(style: &mut ComputedStyle<'a>) {
    let color = if style
        .get(PropertyId::Color)
        .eq_ignore_ascii_case("currentcolor")
    {
        Cow::Borrowed(PropertyId::Color.initial())
    } else {
        style.value(PropertyId::Color)
    };
    for property in [
        PropertyId::BorderColor,
        PropertyId::BackgroundColor,
        PropertyId::TextDecorationColor,
        PropertyId::OutlineColor,
    ] {
        if style.get(property).eq_ignore_ascii_case("currentcolor") {
            style.set(property, color.clone());
        }
    }
}

/// Parses the declarations of one element's `style` attribute.
///
/// Returns an empty list when the element has no such attribute. The returned
/// declarations borrow the attribute text, which the document owns.
fn inline_declarations<'a>(document: &'a Document, node: NodeId) -> Vec<Declaration<'a>> {
    let value = document
        .node(node)
        .and_then(|current| current.data().as_element())
        .and_then(|element| {
            element
                .attributes()
                .iter()
                .find(|attribute| attribute.name().eq_ignore_ascii_case("style"))
        })
        .map(|attribute| attribute.value());
    value.map(parse_declarations).unwrap_or_default()
}

/// The namespace URI of a MathML element.
const MATHML_NAMESPACE: &str = "http://www.w3.org/1998/Math/MathML";

/// Applies the MathML presentational hints of one element before the cascade.
///
/// The hints set the style only when the element declares the attribute, so an
/// author declaration still wins over them. `annotation` and `annotation-xml`
/// are hidden, and `semantics` shows only its first child.
fn mathml_hints<'a>(document: &'a Document, node: NodeId, style: &mut ComputedStyle<'a>) {
    let Some(element) = document
        .node(node)
        .and_then(|current| current.data().as_element())
    else {
        return;
    };
    let name = element.name();
    if name.eq_ignore_ascii_case("a")
        && element.attributes().iter().any(|attribute| {
            attribute.name().eq_ignore_ascii_case("href") && !attribute.value().trim().is_empty()
        })
    {
        style.set_borrowed(PropertyId::Color, "#0000ee");
    }
    if name.eq_ignore_ascii_case("annotation") || name.eq_ignore_ascii_case("annotation-xml") {
        style.set_borrowed(PropertyId::Display, "none");
    }
    if let Some(parent) = document.node(node).and_then(|current| current.parent())
        && document
            .element_name(parent)
            .is_some_and(|parent| parent.eq_ignore_ascii_case("mspace"))
    {
        style.set_borrowed(PropertyId::Display, "none");
    }
    if name.eq_ignore_ascii_case("mfrac") {
        style.set_borrowed(PropertyId::PaddingLeft, "1px");
        style.set_borrowed(PropertyId::PaddingRight, "1px");
        style.set_borrowed(PropertyId::TextAlign, "center");
    }
    if ["munder", "mover", "munderover"]
        .iter()
        .any(|tag| name.eq_ignore_ascii_case(tag))
    {
        style.set_borrowed(PropertyId::TextAlign, "center");
    }
    if name.eq_ignore_ascii_case("merror") {
        style.set_borrowed(PropertyId::BorderStyle, "solid");
        style.set_borrowed(PropertyId::BorderWidth, "1px");
        style.set_borrowed(PropertyId::BorderColor, "red");
        style.set_borrowed(PropertyId::BorderLeftStyle, "solid");
        style.set_borrowed(PropertyId::BorderLeftWidth, "1px");
        style.set_borrowed(PropertyId::BorderLeftColor, "red");
        style.set_borrowed(PropertyId::BorderRightStyle, "none");
        style.set_borrowed(PropertyId::BorderBottomStyle, "none");
    }
    if name.eq_ignore_ascii_case("mpadded") {
        mpadded_hints(element, document, node, style);
    }
    if name.eq_ignore_ascii_case("math")
        && let Some(display) = element
            .attributes()
            .iter()
            .find(|attribute| attribute.name().eq_ignore_ascii_case("display"))
            .map(|attribute| attribute.value().trim())
        && display.eq_ignore_ascii_case("block")
    {
        style.set_borrowed(PropertyId::Display, "block");
    }
    if let Some(parent) = document.node(node).and_then(|current| current.parent()) {
        let parent_name = document.element_name(parent).unwrap_or("");
        if parent_name.eq_ignore_ascii_case("semantics") {
            let first_element = document.node(parent).and_then(|current| {
                current
                    .children()
                    .iter()
                    .copied()
                    .find(|child| document.node(*child).and_then(|n| n.as_element()).is_some())
            });
            if first_element != Some(node) {
                style.set_borrowed(PropertyId::Display, "none");
            }
        }
        if parent_name.eq_ignore_ascii_case("maction") {
            let selection = document
                .node(parent)
                .and_then(|current| current.data().as_element())
                .and_then(|parent| {
                    parent
                        .attributes()
                        .iter()
                        .find(|attribute| attribute.name().eq_ignore_ascii_case("selection"))
                })
                .and_then(|attribute| attribute.value().trim().parse::<usize>().ok())
                .unwrap_or(1);
            let selected = document.node(parent).and_then(|current| {
                current
                    .children()
                    .iter()
                    .copied()
                    .filter(|child| document.node(*child).and_then(|n| n.as_element()).is_some())
                    .nth(selection.saturating_sub(1))
            });
            if selected != Some(node) {
                style.set_borrowed(PropertyId::Display, "none");
            }
        }
    }
    let attribute = |wanted: &str| {
        element
            .attributes()
            .iter()
            .find(|attribute| attribute.name().eq_ignore_ascii_case(wanted))
            .map(|attribute| attribute.value())
    };
    if let Some(color) = attribute("mathcolor").filter(|value| cascade::is_color(value)) {
        style.set_borrowed(PropertyId::Color, color);
    }
    if let Some(background) = attribute("mathbackground").filter(|value| cascade::is_color(value)) {
        style.set_borrowed(PropertyId::BackgroundColor, background);
    }
    if name.eq_ignore_ascii_case("mo") {
        let mut text = String::new();
        if let Some(current) = document.node(node) {
            for child in current.children() {
                if let Some(value) = document
                    .node(*child)
                    .and_then(|child| child.data().as_text())
                {
                    text.push_str(value);
                }
            }
        }
        let symbol = text.trim();
        let recognized = matches!(
            symbol,
            "+" | "-" | "\u{2212}" | "\u{00B1}" | "\u{2213}" | "\u{2202}"
        );
        if recognized {
            let form = attribute("form").map(|value| value.trim().to_ascii_lowercase());
            let form = form.unwrap_or_else(|| {
                let (before, after) =
                    document.node(node).and_then(|current| current.parent()).map_or(
                        (false, false),
                        |parent| {
                            let mut before = false;
                            let mut after = false;
                            let mut seen = false;
                            if let Some(parent) = document.node(parent) {
                                for child in parent.children() {
                                    if *child == node {
                                        seen = true;
                                        continue;
                                    }
                                    let significant = document.node(*child).is_some_and(|entry| {
                                        entry.as_element().is_some()
                                            || entry
                                                .data()
                                                .as_text()
                                                .is_some_and(|text| !text.trim().is_empty())
                                    });
                                    if significant {
                                        if seen {
                                            after = true;
                                        } else {
                                            before = true;
                                        }
                                    }
                                }
                            }
                            (before, after)
                        },
                    );
                match (before, after) {
                    (false, true) => "prefix".to_owned(),
                    (true, false) => "postfix".to_owned(),
                    _ => "infix".to_owned(),
                }
            });
            let derivative = symbol == "\u{2202}";
            let (default_left, default_right) = if derivative {
                if form == "prefix" {
                    ("0.16666666666666666em", "0em")
                } else {
                    ("0.2777777777777778em", "0.2777777777777778em")
                }
            } else if form == "prefix" {
                ("0em", "0em")
            } else if form == "postfix" {
                ("0.22222em", "0em")
            } else {
                ("0.22222em", "0.22222em")
            };
            let lspace = attribute("lspace")
                .filter(|value| is_mathml_length(value.trim(), true))
                .map(|value| value.trim())
                .unwrap_or(default_left);
            let rspace = attribute("rspace")
                .filter(|value| is_mathml_length(value.trim(), true))
                .map(|value| value.trim())
                .unwrap_or(default_right);
            style.set_borrowed(PropertyId::MarginLeft, lspace);
            style.set_borrowed(PropertyId::MarginRight, rspace);
        }
    }
    if name.eq_ignore_ascii_case("mi") {
        let variant = attribute("mathvariant").map(|value| value.trim().to_ascii_lowercase());
        let auto = matches!(variant.as_deref(), None | Some("auto"));
        if auto && single_text_character(document, node) {
            style.set_borrowed(PropertyId::TextTransform, "math-auto");
        }
    }
    if let Some(size) = attribute("mathsize") {
        let size = size.trim();
        if size.eq_ignore_ascii_case("normal") {
            style.set_borrowed(PropertyId::FontSize, "100%");
        } else if is_mathml_length(size, true) {
            style.set_borrowed(PropertyId::FontSize, size);
        }
    }
}

/// Applies the MathML hints that depend on the cascade result.
///
/// A painted `mspace` is a box sized by its `width`, `height` and `depth`
/// attributes. `vertical-align` does not move an `mspace`, so the depth fixes
/// its alignment below the baseline.
fn mathml_post_hints<'a>(document: &'a Document, node: NodeId, style: &mut ComputedStyle<'a>) {
    let Some(element) = document
        .node(node)
        .and_then(|current| current.data().as_element())
    else {
        return;
    };
    let name = element.name();
    let mut ancestor = document.node(node).and_then(|current| current.parent());
    let mut in_table = false;
    while let Some(current) = ancestor {
        if document
            .element_name(current)
            .is_some_and(|name| name.eq_ignore_ascii_case("mtable"))
        {
            in_table = true;
            break;
        }
        ancestor = document.node(current).and_then(|entry| entry.parent());
    }
    if !name.eq_ignore_ascii_case("mspace") {
        if !in_table
            && style
                .get(PropertyId::Display)
                .trim()
                .eq_ignore_ascii_case("inline")
        {
            let frac = name.eq_ignore_ascii_case("mfrac");
            let size = |property| {
                let value = style.get(property).trim();
                !value.eq_ignore_ascii_case("auto") && length_nonzero(value)
            };
            let padding: Vec<PropertyId> = if frac {
                Vec::new()
            } else {
                vec![
                    PropertyId::PaddingTop,
                    PropertyId::PaddingRight,
                    PropertyId::PaddingBottom,
                    PropertyId::PaddingLeft,
                ]
            };
            let token = ["mi", "mn", "mo", "ms", "mspace", "mtext"]
                .iter()
                .any(|token| name.eq_ignore_ascii_case(token));
            let rtl_scope = !token
                && element.attributes().iter().any(|attribute| {
                    attribute.name().eq_ignore_ascii_case("dir")
                        && attribute.value().trim().eq_ignore_ascii_case("rtl")
                });
            if rtl_scope
                || size(PropertyId::Width)
                || size(PropertyId::Height)
                || padding
                    .into_iter()
                    .any(|property| length_nonzero(style.get(property).trim()))
                || [
                    PropertyId::MarginTop,
                    PropertyId::MarginRight,
                    PropertyId::MarginBottom,
                    PropertyId::MarginLeft,
                    PropertyId::BorderWidth,
                ]
                .into_iter()
                .any(|property| length_nonzero(style.get(property).trim()))
            {
                style.set_borrowed(PropertyId::Display, "inline-block");
            }
        }
        return;
    }
    if in_table {
        return;
    }
    let mut ancestor = document.node(node).and_then(|current| current.parent());
    while let Some(current) = ancestor {
        if let Some(name) = document.element_name(current)
            && (name.eq_ignore_ascii_case("msup")
                || name.eq_ignore_ascii_case("msub")
                || name.eq_ignore_ascii_case("msubsup")
                || name.eq_ignore_ascii_case("mmultiscripts")
                || name.eq_ignore_ascii_case("munder")
                || name.eq_ignore_ascii_case("mover")
                || name.eq_ignore_ascii_case("munderover")
                || name.eq_ignore_ascii_case("mroot")
                || name.eq_ignore_ascii_case("msqrt"))
        {
            return;
        }
        ancestor = document.node(current).and_then(|entry| entry.parent());
    }
    let read = |wanted: &str| {
        element
            .attributes()
            .iter()
            .find(|attribute| attribute.name().eq_ignore_ascii_case(wanted))
            .map(|attribute| attribute.value().trim())
            .filter(|value| is_mathml_length(value, false))
    };
    let width = read("width");
    let height = read("height");
    let depth = read("depth");
    if width.is_none() && height.is_none() && depth.is_none() {
        return;
    }
    let display = style.get(PropertyId::Display).trim();
    if display.eq_ignore_ascii_case("inline") || display.eq_ignore_ascii_case("math") {
        style.set_borrowed(PropertyId::Display, "inline-block");
    }
    if style
        .get(PropertyId::Width)
        .trim()
        .eq_ignore_ascii_case("auto")
    {
        style.set_borrowed(PropertyId::Width, width.unwrap_or("0px"));
    }
    if style
        .get(PropertyId::Height)
        .trim()
        .eq_ignore_ascii_case("auto")
    {
        let total = sum_lengths(height, depth).unwrap_or_else(|| "0px".to_owned());
        style.set(PropertyId::Height, Cow::Owned(total));
    }
    if let Some(depth) = depth {
        style.set(
            PropertyId::VerticalAlign,
            Cow::Owned(format!("-{}", depth.trim())),
        );
    } else {
        style.set_borrowed(PropertyId::VerticalAlign, "0px");
    }
}

/// Applies the box geometry hints of one `mpadded` element.
///
/// `width`, `height` and `depth` size the box, and an `mpadded` child shifts
/// right by the parent `lspace` and to the baseline offset that `height` and
/// `voffset` give.
fn mpadded_hints<'a>(
    element: &'a zip_dom::Element,
    document: &'a Document,
    node: NodeId,
    style: &mut ComputedStyle<'a>,
) {
    let mut ancestor = document.node(node).and_then(|current| current.parent());
    while let Some(current) = ancestor {
        if document
            .element_name(current)
            .is_some_and(|name| name.eq_ignore_ascii_case("mtable"))
        {
            return;
        }
        ancestor = document.node(current).and_then(|entry| entry.parent());
    }
    let read = |wanted: &str| {
        element
            .attributes()
            .iter()
            .find(|attribute| attribute.name().eq_ignore_ascii_case(wanted))
            .map(|attribute| attribute.value().trim())
            .filter(|value| is_mathml_length(value, false))
    };
    style.set_borrowed(PropertyId::Display, "inline-block");
    if style
        .get(PropertyId::Direction)
        .trim()
        .eq_ignore_ascii_case("rtl")
        && read("width").is_some()
        && read("lspace").is_some()
    {
        style.set_borrowed(PropertyId::TextAlign, "left");
    }
    if let Some(width) = read("width") {
        style.set_borrowed(PropertyId::Width, width);
    }
    if let Some(total) = sum_lengths(read("height"), read("depth")) {
        style.set(PropertyId::Height, Cow::Owned(total));
    }
    let Some(parent) = document
        .node(node)
        .and_then(|current| current.parent())
        .and_then(|parent| document.node(parent))
        .and_then(|current| current.data().as_element())
    else {
        return;
    };
    if !document
        .node(node)
        .and_then(|current| current.parent())
        .and_then(|parent| document.element_name(parent))
        .is_some_and(|name| name.eq_ignore_ascii_case("mpadded"))
    {
        return;
    }
    let parent_read = |wanted: &str| {
        parent
            .attributes()
            .iter()
            .find(|attribute| attribute.name().eq_ignore_ascii_case(wanted))
            .map(|attribute| attribute.value().trim())
            .filter(|value| is_mathml_length(value, false))
    };
    if let Some(lspace) = parent_read("lspace") {
        style.set_borrowed(PropertyId::MarginLeft, lspace);
    }
    if let Some(top) = mpadded_top(
        parent_read("height"),
        parent_read("voffset"),
        read("height"),
    ) {
        style.set(PropertyId::MarginTop, Cow::Owned(top));
    }
}

/// Reports whether a computed CSS length is non-zero.
fn length_nonzero(text: &str) -> bool {
    let end = text
        .find(|character: char| {
            !(character.is_ascii_digit()
                || character == '.'
                || character == '-'
                || character == '+')
        })
        .unwrap_or(text.len());
    match text[..end].parse::<f32>() {
        Ok(value) => value != 0.0,
        Err(_) => !text.is_empty() && !text.eq_ignore_ascii_case("none"),
    }
}

/// Reports whether `text` is a MathML length, with an optional percentage.
fn is_mathml_length(text: &str, allow_percentage: bool) -> bool {
    let Some(start) =
        text.find(|c: char| !(c.is_ascii_digit() || c == '.' || c == '+' || c == '-'))
    else {
        return text.parse::<f32>().is_ok();
    };
    let (number, unit) = text.split_at(start);
    if number.is_empty() || number.parse::<f32>().is_err() {
        return false;
    }
    let unit = unit.to_ascii_lowercase();
    if unit == "%" {
        return allow_percentage;
    }
    matches!(
        unit.as_str(),
        "" | "px"
            | "em"
            | "ex"
            | "rem"
            | "ch"
            | "cap"
            | "ic"
            | "lh"
            | "rlh"
            | "vw"
            | "vh"
            | "vi"
            | "vb"
            | "vmin"
            | "vmax"
            | "cm"
            | "mm"
            | "q"
            | "in"
            | "pt"
            | "pc"
    )
}

/// Computes the top margin of a child `mpadded` from the parent geometry.
fn mpadded_top(
    parent_height: Option<&str>,
    voffset: Option<&str>,
    child_height: Option<&str>,
) -> Option<String> {
    let parse = |value: Option<&str>| -> Option<(f32, String)> {
        let text = value?.trim();
        let split = text
            .find(|c: char| !(c.is_ascii_digit() || c == '.' || c == '-' || c == '+'))
            .unwrap_or(text.len());
        let number = text[..split].parse::<f32>().ok()?;
        Some((number, text[split..].to_owned()))
    };
    let (height, unit) = parse(parent_height)?;
    let (child, child_unit) = parse(child_height).unwrap_or((0.0, unit.clone()));
    let (offset, offset_unit) = parse(voffset).unwrap_or((0.0, unit.clone()));
    if !unit.eq_ignore_ascii_case(&child_unit) || !unit.eq_ignore_ascii_case(&offset_unit) {
        return None;
    }
    Some(format!("{}{}", height - offset - child, unit))
}

/// Adds two MathML length attributes, keeping the unit of the first.
///
/// A missing or empty attribute counts as zero. Two values with different
/// units are added in pixels when both are plain numbers or pixels, and the
/// first value wins otherwise.
fn sum_lengths(first: Option<&str>, second: Option<&str>) -> Option<String> {
    let parse = |value: Option<&str>| -> Option<(f32, String)> {
        let text = value?.trim();
        let split = text
            .find(|c: char| !(c.is_ascii_digit() || c == '.' || c == '-' || c == '+'))
            .unwrap_or(text.len());
        let number = text[..split].parse::<f32>().ok()?;
        Some((number, text[split..].to_owned()))
    };
    match (parse(first), parse(second)) {
        (Some((x, u)), Some((y, v))) => {
            if u.eq_ignore_ascii_case(&v) {
                Some(format!("{}{}", x + y, u))
            } else if (u.is_empty() || u.eq_ignore_ascii_case("px"))
                && (v.is_empty() || v.eq_ignore_ascii_case("px"))
            {
                Some(format!("{}px", x + y))
            } else {
                Some(format!("{x}{u}"))
            }
        }
        (Some((x, u)), None) => Some(format!("{x}{u}")),
        (None, Some((y, v))) => Some(format!("{y}{v}")),
        (None, None) => None,
    }
}

/// Reports whether the text content of `node` is a single non-space character.
fn single_text_character(document: &Document, node: NodeId) -> bool {
    fn gather(document: &Document, node: NodeId, out: &mut String) {
        let Some(current) = document.node(node) else {
            return;
        };
        if let Some(text) = current
            .data()
            .as_text()
            .or_else(|| current.data().as_cdata())
        {
            out.push_str(text);
            return;
        }
        for child in current.children() {
            gather(document, *child, out);
        }
    }
    let mut text = String::new();
    gather(document, node, &mut text);
    let trimmed = text.trim();
    trimmed.chars().count() == 1 && !trimmed.chars().next().is_some_and(char::is_whitespace)
}

/// Returns the slot of a node identifier in the style vector.
fn slot(node: NodeId) -> Option<usize> {
    usize::try_from(node.get().checked_sub(1)?).ok()
}
