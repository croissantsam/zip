//! Matching a parsed selector against element facts.
//!
//! The matching walks the compounds from right to left, as browsers do: the
//! rightmost compound must match the element, then the combinators decide which
//! ancestors or siblings must match the compounds to its left.

use crate::selector::simple::{CompoundSelector, SimpleSelector};
use crate::selector::{Combinator, Selector};

/// Element facts that selector matching needs.
///
/// `zip-css` never reads a document. A caller implements this trait over its
/// own tree; `zip-style` does so for `zip-dom`. Every method answers for one
/// node of that tree.
pub trait ElementFacts {
    /// Handle of one node in the caller's tree.
    type Node: Copy + Eq;

    /// Returns the local element name, or `None` when the node is not an element.
    fn local_name(&self, node: Self::Node) -> Option<&str>;

    /// Returns the `id` attribute value.
    fn id(&self, node: Self::Node) -> Option<&str>;

    /// Returns an attribute value by name, comparing names ignoring ASCII case.
    fn attribute(&self, node: Self::Node, name: &str) -> Option<&str>;

    /// Returns the parent element, or `None` for an element at the tree root.
    fn parent(&self, node: Self::Node) -> Option<Self::Node>;

    /// Returns the element immediately before this one under the same parent.
    fn previous_sibling(&self, node: Self::Node) -> Option<Self::Node>;

    /// Returns true when the `class` attribute of the element holds `class`.
    ///
    /// Whitespace separates class names and comparison is byte for byte.
    fn has_class(&self, node: Self::Node, class: &str) -> bool {
        self.attribute(node, "class")
            .is_some_and(|value| value.split_ascii_whitespace().any(|known| known == class))
    }
}

/// Returns true when `selector` matches `node`.
pub(crate) fn matches<F: ElementFacts>(facts: &F, node: F::Node, selector: &Selector) -> bool {
    let compounds = selector.compounds();
    let combinators = selector.combinators();
    let Some(last) = compounds.len().checked_sub(1) else {
        return false;
    };
    match_from(facts, node, compounds, combinators, last)
}

/// Matches the compound at `index` and then the compounds to its left.
fn match_from<F: ElementFacts>(
    facts: &F,
    node: F::Node,
    compounds: &[CompoundSelector],
    combinators: &[Combinator],
    index: usize,
) -> bool {
    if !matches_compound(facts, node, &compounds[index]) {
        return false;
    }
    if index == 0 {
        return true;
    }
    let previous = index - 1;
    match combinators[previous] {
        Combinator::Child => facts
            .parent(node)
            .is_some_and(|parent| match_from(facts, parent, compounds, combinators, previous)),
        Combinator::Descendant => {
            let mut ancestor = facts.parent(node);
            while let Some(parent) = ancestor {
                if match_from(facts, parent, compounds, combinators, previous) {
                    return true;
                }
                ancestor = facts.parent(parent);
            }
            false
        }
        Combinator::NextSibling => facts
            .previous_sibling(node)
            .is_some_and(|sibling| match_from(facts, sibling, compounds, combinators, previous)),
        Combinator::SubsequentSibling => {
            let mut sibling = facts.previous_sibling(node);
            while let Some(current) = sibling {
                if match_from(facts, current, compounds, combinators, previous) {
                    return true;
                }
                sibling = facts.previous_sibling(current);
            }
            false
        }
    }
}

/// Returns true when every simple selector of `compound` matches `node`.
fn matches_compound<F: ElementFacts>(
    facts: &F,
    node: F::Node,
    compound: &CompoundSelector,
) -> bool {
    compound
        .simples()
        .iter()
        .all(|simple| matches_simple(facts, node, simple))
}

/// Returns true when one simple selector matches `node`.
fn matches_simple<F: ElementFacts>(facts: &F, node: F::Node, simple: &SimpleSelector) -> bool {
    match simple {
        // `*` matches every element, so a node that is not an element matches nothing.
        SimpleSelector::Universal => facts.local_name(node).is_some(),
        SimpleSelector::Type(name) => facts
            .local_name(node)
            .is_some_and(|known| known.eq_ignore_ascii_case(name)),
        SimpleSelector::Id(id) => facts.id(node) == Some(id.as_str()),
        SimpleSelector::Class(class) => facts.has_class(node, class),
        SimpleSelector::Attribute(attribute) => facts
            .attribute(node, attribute.name())
            .is_some_and(|value| attribute.matches(value)),
    }
}
