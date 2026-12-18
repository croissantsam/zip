//! Computing a style for every node of a document.

use crate::cascade;
use crate::computed::ComputedStyle;
use crate::content;
use crate::property::PropertyId;
use crate::selector::DomFacts;
use crate::stylesheet::StyleSheet;
use crate::variables::{self, CustomMap};
use zip_css::PseudoElement;
use zip_dom::{Document, NodeId};

/// Computed styles of one document, indexed by node.
///
/// The values borrow the stylesheet text when they can, so a `ComputedStyles`
/// lives no longer than the sheets it was computed from. Non-element nodes
/// keep the initial style: they are stored only so lookup stays a slot access.
#[derive(Clone, Debug)]
pub struct ComputedStyles<'a> {
    values: Vec<ComputedStyle<'a>>,
    first_letter: Vec<Option<Box<ComputedStyle<'a>>>>,
    before: Vec<Option<Box<ComputedStyle<'a>>>>,
    after: Vec<Option<Box<ComputedStyle<'a>>>>,
    before_text: Vec<Option<String>>,
    after_text: Vec<Option<String>>,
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
        let mut first_letter = vec![None; document.node_count()];
        let mut before = vec![None; document.node_count()];
        let mut after = vec![None; document.node_count()];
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
                for pseudo_kind in [
                    PseudoElement::Before,
                    PseudoElement::After,
                    PseudoElement::FirstLetter,
                ] {
                    cascade::collect_pseudo(&facts, node, sheets, pseudo_kind, &mut declarations);
                    if declarations.is_empty() {
                        continue;
                    }
                    let mut pseudo = style.clone();
                    for property in PropertyId::ALL {
                        if !property.is_inherited() {
                            pseudo.set_borrowed(property, property.initial());
                        }
                    }
                    candidates.clear();
                    let pseudo_writing = pseudo.get(PropertyId::WritingMode).trim().to_owned();
                    ignored += cascade::expand(
                        &declarations,
                        custom,
                        &facts,
                        node,
                        &pseudo_writing,
                        &mut candidates,
                    );
                    cascade::apply(&mut candidates, &mut pseudo, &style);
                    resolve_current_color(&mut pseudo);
                    let display = pseudo.get(PropertyId::Display).trim().to_ascii_lowercase();
                    if matches!(
                        display.as_str(),
                        "none" | "table-column" | "table-column-group"
                    ) {
                        continue;
                    }
                    let Some(index) = slot(node) else {
                        continue;
                    };
                    let target = match pseudo_kind {
                        PseudoElement::Before => &mut before,
                        PseudoElement::After => &mut after,
                        _ => &mut first_letter,
                    };
                    if let Some(entry) = target.get_mut(index) {
                        *entry = Some(Box::new(pseudo));
                    }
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

        let (before_text, after_text) = content::resolve(document, &values, &before, &after);
        Self {
            values,
            first_letter,
            before,
            after,
            before_text,
            after_text,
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

    /// Returns the computed style of the `::first-letter` of one element.
    ///
    /// `None` means no rule named `::first-letter` on the element, or the node
    /// is not in this document.
    pub fn first_letter(&self, node: NodeId) -> Option<&ComputedStyle<'a>> {
        self.first_letter.get(slot(node)?)?.as_deref()
    }

    /// Returns the resolved text that the `::before` of one element generates.
    pub fn before_text(&self, node: NodeId) -> Option<&str> {
        self.before_text.get(slot(node)?)?.as_deref()
    }

    /// Returns the resolved text that the `::after` of one element generates.
    pub fn after_text(&self, node: NodeId) -> Option<&str> {
        self.after_text.get(slot(node)?)?.as_deref()
    }

    /// Returns the computed style of the `::before` of one element.
    pub fn before(&self, node: NodeId) -> Option<&ComputedStyle<'a>> {
        self.before.get(slot(node)?)?.as_deref()
    }

    /// Returns the computed style of the `::after` of one element.
    pub fn after(&self, node: NodeId) -> Option<&ComputedStyle<'a>> {
        self.after.get(slot(node)?)?.as_deref()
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

mod helpers;
mod mathml_hints;
mod mathml_metrics;
mod mathml_space;

use helpers::{auto_direction, inline_declarations, resolve_current_color, slot};
use mathml_hints::{MATHML_NAMESPACE, mathml_hints};
use mathml_space::mathml_post_hints;
