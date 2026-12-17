//! Matching a parsed selector against element facts.
//!
//! The matching walks the compounds from right to left, as browsers do: the
//! rightmost compound must match the element, then the combinators decide which
//! ancestors or siblings must match the compounds to its left.

use crate::selector::simple::{CompoundSelector, Namespace, PseudoClass, SimpleSelector};
use crate::selector::{Combinator, Selector, SelectorList};

/// The namespace of the `xml:lang` attribute.
const XML_NAMESPACE: &str = "http://www.w3.org/XML/1998/namespace";

/// The namespace of an element of an HTML document.
const HTML_NAMESPACE: &str = "http://www.w3.org/1999/xhtml";

/// Returns true when `namespace` is the HTML namespace.
///
/// An empty URI is the HTML namespace too, because `createElement` gives one to
/// the elements it makes.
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

    /// Returns the element namespace URI, or `None` when the element has none
    /// or the node is not an element.
    fn namespace_uri(&self, node: Self::Node) -> Option<&str>;

    /// Returns true when the names of `node` compare ignoring ASCII case.
    ///
    /// Only an element in the HTML namespace of an HTML document does.
    fn is_html_element(&self, node: Self::Node) -> bool {
        let namespace = self.namespace_uri(node);
        namespace.is_none_or(|uri| uri.is_empty() || uri == HTML_NAMESPACE)
    }

    /// Returns an attribute value by namespace and local name.
    ///
    /// `namespace` is `None` for an attribute with no namespace. The name
    /// compares ignoring ASCII case in an HTML document and exactly otherwise.
    fn attribute_in(
        &self,
        node: Self::Node,
        namespace: Option<&str>,
        local_name: &str,
    ) -> Option<&str>;

    /// Returns an attribute value by local name, in any namespace.
    fn attribute_any_namespace(&self, node: Self::Node, local_name: &str) -> Option<&str>;

    /// Returns the first element child, or `None` when there is none.
    fn first_child(&self, node: Self::Node) -> Option<Self::Node>;

    /// Returns true when `node` is the document element, so `:root` matches.
    fn is_document_element(&self, node: Self::Node) -> bool;

    /// Returns true when `node` is the host of the queried shadow tree, so
    /// `:host` matches.
    fn is_shadow_host(&self, _node: Self::Node) -> bool {
        false
    }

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

    /// Returns true when `node` is the target of the URL fragment of its
    /// document, so `:target` matches it.
    fn is_target(&self, _node: Self::Node) -> bool {
        false
    }

    /// Returns true when the directionality of `node` is right-to-left.
    ///
    /// The default reads the `dir` attribute of the element and its ancestors,
    /// which is enough for any tree that carries no HTML algorithms.
    fn is_rtl(&self, node: Self::Node) -> bool {
        let mut current = Some(node);
        while let Some(element) = current {
            if let Some(value) = self.attribute(element, "dir") {
                let value = value.trim();
                if value.eq_ignore_ascii_case("rtl") {
                    return true;
                }
                if value.eq_ignore_ascii_case("ltr") {
                    return false;
                }
            }
            current = self.parent(element);
        }
        false
    }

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
    match_from(facts, node, compounds, combinators, last, scope, None)
}

/// Matches the compound at `index` and then the compounds to its left.
fn match_from<F: ElementFacts>(
    facts: &F,
    node: F::Node,
    compounds: &[CompoundSelector],
    combinators: &[Combinator],
    index: usize,
    scope: Option<F::Node>,
    anchor: Option<F::Node>,
) -> bool {
    if !matches_compound(facts, node, &compounds[index], scope, anchor) {
        return false;
    }
    if index == 0 {
        return true;
    }
    let previous = index - 1;
    match combinators[previous] {
        Combinator::Child => facts.parent(node).is_some_and(|parent| {
            match_from(
                facts,
                parent,
                compounds,
                combinators,
                previous,
                scope,
                anchor,
            )
        }),
        Combinator::Descendant => {
            let mut ancestor = facts.parent(node);
            while let Some(parent) = ancestor {
                if match_from(
                    facts,
                    parent,
                    compounds,
                    combinators,
                    previous,
                    scope,
                    anchor,
                ) {
                    return true;
                }
                ancestor = facts.parent(parent);
            }
            false
        }
        Combinator::NextSibling => facts.previous_sibling(node).is_some_and(|sibling| {
            match_from(
                facts,
                sibling,
                compounds,
                combinators,
                previous,
                scope,
                anchor,
            )
        }),
        Combinator::SubsequentSibling => {
            let mut sibling = facts.previous_sibling(node);
            while let Some(current) = sibling {
                if match_from(
                    facts,
                    current,
                    compounds,
                    combinators,
                    previous,
                    scope,
                    anchor,
                ) {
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
    anchor: Option<F::Node>,
) -> bool {
    compound
        .simples()
        .iter()
        .all(|simple| matches_simple(facts, node, simple, scope, anchor))
}

/// Returns true when one simple selector matches `node`.
fn matches_simple<F: ElementFacts>(
    facts: &F,
    node: F::Node,
    simple: &SimpleSelector,
    scope: Option<F::Node>,
    anchor: Option<F::Node>,
) -> bool {
    match simple {
        // A type selector matches an element of the namespace it names. `*`
        // names no type, so it matches every element of that namespace, and a
        // node that is not an element matches nothing. A type name compares
        // ignoring ASCII case for an HTML element only, as Selectors Level 4
        // says, so an `svg` element keeps `linearGradient` and
        // `lineargradient` apart.
        SimpleSelector::Type(selector) => facts.local_name(node).is_some_and(|name| {
            let namespace = facts.namespace_uri(node);
            selector.namespace().matches(namespace)
                && selector.local_name().is_none_or(|expected| {
                    if facts.is_html_element(node) {
                        name.eq_ignore_ascii_case(expected)
                    } else {
                        name == expected
                    }
                })
        }),
        SimpleSelector::Id(id) => facts.id(node) == Some(id.as_str()),
        SimpleSelector::Class(class) => facts.has_class(node, class),
        SimpleSelector::Attribute(attribute) => {
            let value = match attribute.namespace() {
                Namespace::Any => facts.attribute_any_namespace(node, attribute.name()),
                Namespace::None => facts.attribute_in(node, None, attribute.name()),
                Namespace::Named(uri) => facts.attribute_in(node, Some(uri), attribute.name()),
                // An unprefixed attribute selector means the default namespace,
                // which Zip never declares, so the name alone decides.
                Namespace::Default => facts.attribute(node, attribute.name()),
            };
            value.is_some_and(|value| attribute.matches(value))
        }
        SimpleSelector::Pseudo(pseudo) => pseudo.matches_node(facts, node, scope, anchor),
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
        anchor: Option<F::Node>,
    ) -> bool {
        match self {
            Self::Is(list) | Self::Where(list) => list.matches_with_scope(facts, node, scope),
            Self::Not(list) => !list.matches_with_scope(facts, node, scope),
            Self::Scope => match scope {
                Some(scope) => node == scope,
                None => facts.local_name(node).is_some() && facts.parent(node).is_none(),
            },
            Self::HasAnchor => anchor == Some(node),
            Self::Invalid => is_invalid(facts, node),
            Self::FirstChild => facts.element_index(node) == Some(1),
            Self::LastChild => {
                facts.local_name(node).is_some() && facts.next_sibling(node).is_none()
            }
            Self::NthChild(an_plus_b, of) => nth_index(facts, node, of.as_ref(), scope)
                .is_some_and(|index| an_plus_b.matches(index)),
            Self::NthOfType(an_plus_b) => facts
                .same_type_index(node)
                .is_some_and(|index| an_plus_b.matches(index)),
            Self::NthLastChild(an_plus_b, of) => nth_last_index(facts, node, of.as_ref(), scope)
                .is_some_and(|index| an_plus_b.matches(index)),
            Self::NthLastOfType(an_plus_b) => {
                reverse_type_index(facts, node).is_some_and(|index| an_plus_b.matches(index))
            }
            Self::FirstOfType => facts.same_type_index(node) == Some(1),
            Self::LastOfType => {
                facts.local_name(node).is_some() && !has_same_type_after(facts, node)
            }
            Self::OnlyChild => {
                facts.element_index(node) == Some(1) && facts.next_sibling(node).is_none()
            }
            Self::OnlyOfType => {
                facts.same_type_index(node) == Some(1) && !has_same_type_after(facts, node)
            }
            Self::Enabled => is_form_control(facts, node) && !is_disabled(facts, node),
            Self::Disabled => is_disabled(facts, node),
            Self::Checked => is_checked(facts, node),
            Self::Empty => facts.is_empty(node),
            Self::Root => facts.is_document_element(node),
            Self::Host => facts.is_shadow_host(node),
            Self::Link => {
                facts.local_name(node).is_some_and(|name| {
                    name.eq_ignore_ascii_case("a") || name.eq_ignore_ascii_case("area")
                }) && facts.attribute(node, "href").is_some()
            }
            // Zip keeps no browsing history, so `:visited` cannot match here.
            Self::Visited => false,
            Self::Target => facts.is_target(node),
            Self::Dir(direction) => match direction.as_str() {
                "ltr" => !facts.is_rtl(node),
                "rtl" => facts.is_rtl(node),
                _ => false,
            },
            Self::Lang(languages) => language_of(facts, node).is_some_and(|value| {
                languages
                    .iter()
                    .any(|language| language_matches(value, language))
            }),
            Self::PseudoElement => false,
            Self::Has(has) => has
                .selectors()
                .iter()
                .any(|selector| matches_in_subtree(facts, node, selector, scope, Some(node))),
            Self::Never => false,
        }
    }
}

/// Returns the language of an element, from its nearest `lang` ancestor.
///
/// The `lang` attribute and its `xml:lang` form both count, and the nearest one
/// wins, as Selectors Level 4 says.
fn language_of<F: ElementFacts>(facts: &F, node: F::Node) -> Option<&str> {
    let mut current = Some(node);
    while let Some(element) = current {
        if let Some(value) = facts
            .attribute(element, "lang")
            .or_else(|| facts.attribute_in(element, Some(XML_NAMESPACE), "lang"))
        {
            return Some(value);
        }
        current = facts.parent(element);
    }
    None
}

/// Returns true when a `lang` value fits one argument of `:lang()`.
///
/// The value matches when it is the language, or when it starts with it and a
/// dash, so `:lang(en)` matches `en-US`.
fn language_matches(value: &str, language: &str) -> bool {
    value.eq_ignore_ascii_case(language)
        || (value.len() > language.len()
            && value.as_bytes()[..language.len()].eq_ignore_ascii_case(language.as_bytes())
            && value.as_bytes()[language.len()] == b'-')
}

/// Returns true when an anchored selector of `:has()` matches beside `subject`.
///
/// A descendant of the subject and a following sibling can start the match, so
/// `:has(> a)`, `:has(a)` and `:has(+ a)` all resolve. The anchored `:scope`
/// compound decides the relationship when the matcher walks back.
fn matches_in_subtree<F: ElementFacts>(
    facts: &F,
    subject: F::Node,
    selector: &Selector,
    scope: Option<F::Node>,
    anchor: Option<F::Node>,
) -> bool {
    let mut sibling = facts.next_sibling(subject);
    while let Some(current) = sibling {
        if matches_at(facts, current, selector, scope, anchor) {
            return true;
        }
        sibling = facts.next_sibling(current);
    }
    let mut child = facts.first_child(subject);
    while let Some(current) = child {
        if matches_at(facts, current, selector, scope, anchor) {
            return true;
        }
        child = facts.next_sibling(current);
    }
    false
}

/// Returns true when `node` or one of its descendants matches `selector`.
fn matches_at<F: ElementFacts>(
    facts: &F,
    node: F::Node,
    selector: &Selector,
    scope: Option<F::Node>,
    anchor: Option<F::Node>,
) -> bool {
    let compounds = selector.compounds();
    let Some(last) = compounds.len().checked_sub(1) else {
        return false;
    };
    if match_from(
        facts,
        node,
        compounds,
        selector.combinators(),
        last,
        scope,
        anchor,
    ) {
        return true;
    }
    let mut child = facts.first_child(node);
    while let Some(current) = child {
        if matches_at(facts, current, selector, scope, anchor) {
            return true;
        }
        child = facts.next_sibling(current);
    }
    false
}

/// Returns the position of `node` among its element siblings, counted from the
/// last one.
///
/// `element_index` counts from the first one; the two agree for an element with
/// no parent, as a browser does for a detached element.
fn nth_index<F: ElementFacts>(
    facts: &F,
    node: F::Node,
    of: Option<&SelectorList>,
    scope: Option<F::Node>,
) -> Option<u32> {
    facts.local_name(node)?;
    let Some(list) = of else {
        return facts.element_index(node);
    };
    if !list.matches_with_scope(facts, node, scope) {
        return None;
    }
    let mut index = 1;
    let mut sibling = facts.previous_sibling(node);
    while let Some(current) = sibling {
        if list.matches_with_scope(facts, current, scope) {
            index += 1;
        }
        sibling = facts.previous_sibling(current);
    }
    Some(index)
}

fn nth_last_index<F: ElementFacts>(
    facts: &F,
    node: F::Node,
    of: Option<&SelectorList>,
    scope: Option<F::Node>,
) -> Option<u32> {
    facts.local_name(node)?;
    let Some(list) = of else {
        let mut index = 1;
        let mut sibling = facts.next_sibling(node);
        while let Some(current) = sibling {
            index += 1;
            sibling = facts.next_sibling(current);
        }
        return Some(index);
    };
    if !list.matches_with_scope(facts, node, scope) {
        return None;
    }
    let mut index = 1;
    let mut sibling = facts.next_sibling(node);
    while let Some(current) = sibling {
        if list.matches_with_scope(facts, current, scope) {
            index += 1;
        }
        sibling = facts.next_sibling(current);
    }
    Some(index)
}

/// Returns the position of `node` among the siblings of its type, counted from
/// the last one.
fn reverse_type_index<F: ElementFacts>(facts: &F, node: F::Node) -> Option<u32> {
    let name = facts.local_name(node)?.to_owned();
    let mut index = 1;
    let mut sibling = facts.next_sibling(node);
    while let Some(current) = sibling {
        if facts
            .local_name(current)
            .is_some_and(|known| known.eq_ignore_ascii_case(&name))
        {
            index += 1;
        }
        sibling = facts.next_sibling(current);
    }
    Some(index)
}

/// Returns true when a later sibling carries the same type as `node`.
///
/// The suffix is kept because matching is ASCII case-insensitive on type names.
fn has_same_type_after<F: ElementFacts>(facts: &F, node: F::Node) -> bool {
    let Some(name) = facts.local_name(node) else {
        return false;
    };
    let name = name.to_owned();
    let mut sibling = facts.next_sibling(node);
    while let Some(current) = sibling {
        if facts
            .local_name(current)
            .is_some_and(|known| known.eq_ignore_ascii_case(&name))
        {
            return true;
        }
        sibling = facts.next_sibling(current);
    }
    false
}

/// Returns true when the element fails constraint validation, for `:invalid`.
fn is_invalid<F: ElementFacts>(facts: &F, node: F::Node) -> bool {
    let Some(name) = facts.local_name(node).map(str::to_ascii_lowercase) else {
        return false;
    };
    match name.as_str() {
        "fieldset" | "form" => {
            let mut child = facts.first_child(node);
            while let Some(current) = child {
                if is_invalid_descendant(facts, current) {
                    return true;
                }
                child = facts.next_sibling(current);
            }
            false
        }
        "input" | "select" | "textarea" => {
            !is_disabled(facts, node) && invalid_control(facts, node, &name)
        }
        _ => false,
    }
}

/// Returns true when `node` or one of its descendants is an invalid control.
fn is_invalid_descendant<F: ElementFacts>(facts: &F, node: F::Node) -> bool {
    if let Some(name) = facts.local_name(node).map(str::to_ascii_lowercase)
        && matches!(name.as_str(), "input" | "select" | "textarea")
        && !is_disabled(facts, node)
        && invalid_control(facts, node, &name)
    {
        return true;
    }
    let mut child = facts.first_child(node);
    while let Some(current) = child {
        if is_invalid_descendant(facts, current) {
            return true;
        }
        child = facts.next_sibling(current);
    }
    false
}

/// Returns true when one form control fails its constraints.
fn invalid_control<F: ElementFacts>(facts: &F, node: F::Node, name: &str) -> bool {
    if facts.attribute(node, "required").is_none() {
        return false;
    }
    match name {
        "input" => {
            let kind = facts
                .attribute(node, "type")
                .unwrap_or("text")
                .to_ascii_lowercase();
            match kind.as_str() {
                "hidden" | "submit" | "reset" | "button" | "image" => false,
                "checkbox" | "radio" => !is_checked(facts, node),
                _ => facts.attribute(node, "value").unwrap_or("").is_empty(),
            }
        }
        "select" => {
            let mut child = facts.first_child(node);
            while let Some(current) = child {
                if facts
                    .local_name(current)
                    .is_some_and(|local| local.eq_ignore_ascii_case("option"))
                    && facts.attribute(current, "selected").is_some()
                {
                    return false;
                }
                if let Some(option) = first_option_descendant(facts, current)
                    && facts.attribute(option, "selected").is_some()
                {
                    return false;
                }
                child = facts.next_sibling(current);
            }
            true
        }
        "textarea" => facts.is_empty(node),
        _ => false,
    }
}

/// Returns the first `option` descendant of `node`.
fn first_option_descendant<F: ElementFacts>(facts: &F, node: F::Node) -> Option<F::Node> {
    if facts
        .local_name(node)
        .is_some_and(|name| name.eq_ignore_ascii_case("option"))
    {
        return Some(node);
    }
    let mut child = facts.first_child(node);
    while let Some(current) = child {
        if let Some(found) = first_option_descendant(facts, current) {
            return Some(found);
        }
        child = facts.next_sibling(current);
    }
    None
}

/// Returns true when the element is a control that knows `:disabled`.
///
/// The set is the one of the HTML standard for the disabled state: `button`,
/// `input`, `select`, `textarea`, `optgroup`, `option` and `fieldset`.
fn is_form_control<F: ElementFacts>(facts: &F, node: F::Node) -> bool {
    facts.local_name(node).is_some_and(|name| {
        matches!(
            name.to_ascii_lowercase().as_str(),
            "button" | "input" | "select" | "textarea" | "optgroup" | "option" | "fieldset"
        )
    })
}

/// Returns true when the element is disabled.
///
/// A control is disabled by its own `disabled` attribute, by a disabled
/// `fieldset` ancestor, or by a disabled `optgroup` parent for an `option`. A
/// control inside the first `legend` child of a disabled fieldset escapes it,
/// as the HTML standard says.
fn is_disabled<F: ElementFacts>(facts: &F, node: F::Node) -> bool {
    if !is_form_control(facts, node) {
        return false;
    }
    if facts.attribute(node, "disabled").is_some() {
        return true;
    }
    if facts
        .local_name(node)
        .is_some_and(|name| name.eq_ignore_ascii_case("option"))
        && facts.parent(node).is_some_and(|parent| {
            facts
                .local_name(parent)
                .is_some_and(|name| name.eq_ignore_ascii_case("optgroup"))
                && facts.attribute(parent, "disabled").is_some()
        })
    {
        return true;
    }
    let mut ancestor = facts.parent(node);
    while let Some(current) = ancestor {
        let is_disabled_fieldset = facts
            .local_name(current)
            .is_some_and(|name| name.eq_ignore_ascii_case("fieldset"))
            && facts.attribute(current, "disabled").is_some();
        if is_disabled_fieldset && !inside_first_legend(facts, node, current) {
            return true;
        }
        ancestor = facts.parent(current);
    }
    false
}

/// Returns true when `node` sits inside the first `legend` child of `fieldset`.
fn inside_first_legend<F: ElementFacts>(facts: &F, node: F::Node, fieldset: F::Node) -> bool {
    let mut current = node;
    let mut child = None;
    while let Some(parent) = facts.parent(current) {
        if parent == fieldset {
            child = Some(current);
            break;
        }
        current = parent;
    }
    let Some(child) = child else {
        return false;
    };
    if !facts
        .local_name(child)
        .is_some_and(|name| name.eq_ignore_ascii_case("legend"))
    {
        return false;
    }
    let mut sibling = facts.previous_sibling(child);
    while let Some(previous) = sibling {
        if facts
            .local_name(previous)
            .is_some_and(|name| name.eq_ignore_ascii_case("legend"))
        {
            return false;
        }
        sibling = facts.previous_sibling(previous);
    }
    true
}

/// Returns true when the element is a checked `input` or a selected `option`.
fn is_checked<F: ElementFacts>(facts: &F, node: F::Node) -> bool {
    match facts
        .local_name(node)
        .map(str::to_ascii_lowercase)
        .as_deref()
    {
        Some("input") => facts.attribute(node, "checked").is_some(),
        Some("option") => facts.attribute(node, "selected").is_some(),
        _ => false,
    }
}
