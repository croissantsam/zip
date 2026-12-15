//! Computing a style for every node of a document.

use crate::cascade;
use crate::computed::ComputedStyle;
use crate::property::PropertyId;
use crate::selector::DomFacts;
use crate::stylesheet::StyleSheet;
use zip_css::{Declaration, parse_declarations};
use zip_dom::{Document, NodeId};

/// Computed styles of one document, indexed by node.
///
/// The values borrow the stylesheet text, so a `ComputedStyles` lives no longer
/// than the sheets it was computed from. Non-element nodes keep the initial
/// style: they are stored only so lookup stays a slot access.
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
        let mut candidates = Vec::new();
        let mut elements = 0;
        let mut ignored = 0;

        let mut stack = vec![document.root()];
        while let Some(node) = stack.pop() {
            let parent = document.node(node).and_then(|current| current.parent());
            let mut style = parent
                .and_then(slot)
                .and_then(|index| values.get(index).copied())
                .unwrap_or_else(ComputedStyle::initial);
            // The parent style is kept for the `inherit` keyword: a
            // non-inherited property reset below still takes the parent value
            // when the declaration asks for it.
            let inherited = style;
            for property in PropertyId::ALL {
                if !property.is_inherited() {
                    style.set(property, property.initial());
                }
            }

            let is_element = document
                .node(node)
                .is_some_and(|current| current.as_element().is_some());
            if is_element {
                ignored +=                 cascade::collect(&facts, node, sheets, &mut candidates);
                let inline = inline_declarations(document, node);
                ignored += cascade::collect_inline(&inline, &facts, node, &mut candidates);
                // The user agent gives the body an 8 pixel margin. Putting it
                // in the style before the cascade lets an author `margin: 0`
                // win instead of looking like the initial value.
                if document
                    .element_name(node)
                    .is_some_and(|name| name.eq_ignore_ascii_case("body"))
                {
                    style.set(PropertyId::MarginTop, "8px");
                    style.set(PropertyId::MarginRight, "8px");
                    style.set(PropertyId::MarginBottom, "8px");
                    style.set(PropertyId::MarginLeft, "8px");
                }
                cascade::apply(&mut candidates, &mut style, &inherited);
                resolve_current_color(&mut style);
                elements += 1;
            }
            if let Some(entry) = slot(node).and_then(|index| values.get_mut(index)) {
                *entry = style;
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

/// Replaces `currentcolor` in `border-color`, `background-color`,
/// `text-decoration-color` and `outline-color` with the computed `color` of the
/// same element.
///
/// CSS resolves the keyword where the value is used, so an inherited `color`
/// reaches the border and the background of every descendant.
fn resolve_current_color(style: &mut ComputedStyle<'_>) {
    let color = style.get(PropertyId::Color);
    let color = if color.eq_ignore_ascii_case("currentcolor") {
        PropertyId::Color.initial()
    } else {
        color
    };
    for property in [
        PropertyId::BorderColor,
        PropertyId::BackgroundColor,
        PropertyId::TextDecorationColor,
        PropertyId::OutlineColor,
    ] {
        if style.get(property).eq_ignore_ascii_case("currentcolor") {
            style.set(property, color);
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
