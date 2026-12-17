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
                let custom = custom_maps.get(custom_index).unwrap_or(&custom_maps[0]);
                candidates.clear();
                let inherited_writing = style
                    .get(PropertyId::WritingMode)
                    .trim()
                    .to_owned();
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

/// Returns the slot of a node identifier in the style vector.
fn slot(node: NodeId) -> Option<usize> {
    usize::try_from(node.get().checked_sub(1)?).ok()
}
