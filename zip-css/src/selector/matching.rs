//! Matching a parsed selector against element facts.
//!
//! The matching walks the compounds from right to left, as browsers do: the
//! rightmost compound must match the element, then the combinators decide which
//! ancestors or siblings must match the compounds to its left.

use crate::selector::simple::{CompoundSelector, PseudoClass, SimpleSelector};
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

    /// Returns the next element sibling.
    fn next_sibling(&self, node: Self::Node) -> Option<Self::Node>;

    /// Returns the one-based position among the element siblings.
    ///
    /// Only elements count, so a text node between two elements changes
    /// nothing. An element with no parent node reports 1, as a browser does for
    /// a detached element. Returns `None` for a node that is not an element.
    fn element_index(&self, node: Self::Node) -> Option<u32>;

    /// Returns the one-based position among the siblings with the same local
    /// name, or `None` for a node that is not an element.
    fn same_type_index(&self, node: Self::Node) -> Option<u32>;

    /// Returns true when the element holds no child that affects emptiness.
    ///
    /// A comment, a processing instruction and an empty text node leave the
    /// element empty. An element child or a text node with data does not.
    fn is_empty(&self, node: Self::Node) -> bool;

    /// Returns true when the `class` attribute of the element holds `class`.
    ///
    /// Whitespace separates class names and comparison is byte for byte.
    fn has_class(&self, node: Self::Node, class: &str) -> bool {
        self.attribute(node, "class")
            .is_some_and(|value| value.split_ascii_whitespace().any(|known| known == class))
    }
}

/// Returns true when `selector` matches `node`.
///
/// `scope` is the element that `:scope` stands for. `None` makes `:scope`
/// stand for the root element, which is what a stylesheet wants.
pub(crate) fn matches<F: ElementFacts>(
    facts: &F,
    node: F::Node,
    selector: &Selector,
    scope: Option<F::Node>,
) -> bool {
    let compounds = selector.compounds();
    let combinators = selector.combinators();
    let Some(last) = compounds.len().checked_sub(1) else {
        return false;
    };
    match_from(facts, node, compounds, combinators, last, scope)
}

/// Matches the compound at `index` and then the compounds to its left.
fn match_from<F: ElementFacts>(
    facts: &F,
    node: F::Node,
    compounds: &[CompoundSelector],
    combinators: &[Combinator],
    index: usize,
    scope: Option<F::Node>,
) -> bool {
    if !matches_compound(facts, node, &compounds[index], scope) {
        return false;
    }
    if index == 0 {
        return true;
    }
    let previous = index - 1;
    match combinators[previous] {
        Combinator::Child => facts.parent(node).is_some_and(|parent| {
            match_from(facts, parent, compounds, combinators, previous, scope)
        }),
        Combinator::Descendant => {
            let mut ancestor = facts.parent(node);
            while let Some(parent) = ancestor {
                if match_from(facts, parent, compounds, combinators, previous, scope) {
                    return true;
                }
                ancestor = facts.parent(parent);
            }
            false
        }
        Combinator::NextSibling => facts.previous_sibling(node).is_some_and(|sibling| {
            match_from(facts, sibling, compounds, combinators, previous, scope)
        }),
        Combinator::SubsequentSibling => {
            let mut sibling = facts.previous_sibling(node);
            while let Some(current) = sibling {
                if match_from(facts, current, compounds, combinators, previous, scope) {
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
    scope: Option<F::Node>,
) -> bool {
    compound
        .simples()
        .iter()
        .all(|simple| matches_simple(facts, node, simple, scope))
}

/// Returns true when one simple selector matches `node`.
fn matches_simple<F: ElementFacts>(
    facts: &F,
    node: F::Node,
    simple: &SimpleSelector,
    scope: Option<F::Node>,
) -> bool {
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
        SimpleSelector::Pseudo(pseudo) => pseudo.matches_node(facts, node, scope),
    }
}

impl PseudoClass {
    /// Returns true when this pseudo-class matches `node`.
    ///
    /// The arguments of `:is()` and friends are full selectors, so `:is(.a .b)`
    /// matches an element whose ancestor carries the class.
    pub(crate) fn matches_node<F: ElementFacts>(
        &self,
        facts: &F,
        node: F::Node,
        scope: Option<F::Node>,
    ) -> bool {
        match self {
            Self::Is(list) | Self::Where(list) => list.matches_with_scope(facts, node, scope),
            Self::Not(list) => !list.matches_with_scope(facts, node, scope),
            Self::Scope => match scope {
                Some(scope) => node == scope,
                None => facts.local_name(node).is_some() && facts.parent(node).is_none(),
            },
            Self::FirstChild => facts.element_index(node) == Some(1),
            Self::LastChild => {
                facts.local_name(node).is_some() && facts.next_sibling(node).is_none()
            }
            Self::NthChild(an_plus_b) => facts
                .element_index(node)
                .is_some_and(|index| an_plus_b.matches(index)),
            Self::NthOfType(an_plus_b) => facts
                .same_type_index(node)
                .is_some_and(|index| an_plus_b.matches(index)),
            Self::Empty => facts.is_empty(node),
            Self::Never => false,
        }
    }
}
