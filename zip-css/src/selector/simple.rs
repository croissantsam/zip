//! Compound selectors, the simple selectors they hold and specificity.

use crate::selector::{Selector, SelectorList};

/// A simple selector: the smallest selector that matches on its own.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum SimpleSelector {
    /// A type selector: `p`, `*`, `ns|div`, `*|div` or `|div`.
    Type(TypeSelector),
    /// `#id`, compared byte for byte.
    Id(String),
    /// `.class`, compared byte for byte.
    Class(String),
    /// `[attr]` and its comparison forms.
    Attribute(AttributeSelector),
    /// `:is()`, `:not()` or `:where()`.
    Pseudo(PseudoClass),
}

impl SimpleSelector {
    /// Returns the specificity this simple selector adds.
    pub fn specificity(&self) -> Specificity {
        match self {
            Self::Type(selector) => {
                if selector.local_name().is_some() {
                    Specificity::new(0, 0, 1)
                } else {
                    Specificity::new(0, 0, 0)
                }
            }
            Self::Id(_) => Specificity::new(1, 0, 0),
            Self::Class(_) | Self::Attribute(_) => Specificity::new(0, 1, 0),
            Self::Pseudo(pseudo) => pseudo.specificity(),
        }
    }
}

/// A namespace qualifier on a type or attribute selector.
///
/// Zip declares no namespace prefix, so a parser builds only the three bare
/// forms. [`Namespace::Named`] is here for a caller that resolves a declared
/// prefix itself.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub enum Namespace {
    /// No prefix. A type selector then follows any namespace, because Zip
    /// declares no default namespace; an attribute selector then means an
    /// attribute with no namespace.
    #[default]
    Default,
    /// `*|`: any namespace.
    Any,
    /// `|`: no namespace.
    None,
    /// `prefix|`: the namespace a caller declares for that prefix.
    Named(String),
}

impl Namespace {
    /// Returns true when an element or attribute namespace fits this qualifier.
    ///
    /// `uri` is `None` when the item has no namespace.
    pub fn matches(&self, uri: Option<&str>) -> bool {
        match self {
            Self::Default | Self::Any => true,
            Self::None => uri.is_none_or(str::is_empty),
            Self::Named(name) => uri == Some(name.as_str()),
        }
    }

    /// Returns true when the qualifier is written without a prefix.
    pub fn is_default(&self) -> bool {
        matches!(self, Self::Default)
    }
}

/// A type selector and its namespace qualifier.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TypeSelector {
    namespace: Namespace,
    local_name: Option<String>,
}

impl TypeSelector {
    pub(crate) fn new(namespace: Namespace, local_name: Option<String>) -> Self {
        Self {
            namespace,
            local_name,
        }
    }

    /// Returns the namespace qualifier.
    pub fn namespace(&self) -> &Namespace {
        &self.namespace
    }

    /// Returns the type name, or `None` for `*`.
    pub fn local_name(&self) -> Option<&str> {
        self.local_name.as_deref()
    }

    /// Returns true when the name is `*`.
    pub fn is_universal(&self) -> bool {
        self.local_name.is_none()
    }
}

/// The argument of `:has()`: relative selectors, anchored to the subject.
///
/// Each selector starts with an implicit or explicit `:scope` compound, so the
/// matcher can run it over the subtree of the subject with the usual engine.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct HasSelector {
    selectors: Vec<Selector>,
    specificity: Specificity,
}

impl HasSelector {
    pub(crate) fn new(selectors: Vec<Selector>, specificity: Specificity) -> Self {
        Self {
            selectors,
            specificity,
        }
    }

    /// Returns the anchored selectors, in source order.
    pub fn selectors(&self) -> &[Selector] {
        &self.selectors
    }
}

/// A pseudo-class this matcher understands.
///
/// `:is()`, `:not()` and `:where()` hold a selector list. The structural forms
/// look at the position of the element among its siblings or at its content.
/// Every other pseudo-class and every pseudo-element stays a parse error.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum PseudoClass {
    /// `:is(...)`: any argument matches.
    Is(SelectorList),
    /// `:not(...)`: no argument matches.
    Not(SelectorList),
    /// `:where(...)`: any argument matches and adds no specificity.
    Where(SelectorList),
    /// `:first-child`: the first element child of its parent.
    FirstChild,
    /// `:last-child`: the last element child of its parent.
    LastChild,
    /// `:nth-child(An+B of S)`: its position among the element children that
    /// match `S`, or among all element children when `S` is absent.
    NthChild(AnPlusB, Option<SelectorList>),
    /// `:nth-of-type(An+B)`: its position among the siblings of its type.
    NthOfType(AnPlusB),
    /// `:nth-last-child(An+B of S)`: its position counted from the last sibling
    /// that matches `S`, or from the last sibling when `S` is absent.
    NthLastChild(AnPlusB, Option<SelectorList>),
    /// `:nth-last-of-type(An+B)`: its position among the siblings of its type,
    /// counted from the last one.
    NthLastOfType(AnPlusB),
    /// `:first-of-type`: the first sibling with the same type.
    FirstOfType,
    /// `:last-of-type`: the last sibling with the same type.
    LastOfType,
    /// `:only-child`: the only element child of its parent.
    OnlyChild,
    /// `:only-of-type`: the only sibling with the same type.
    OnlyOfType,
    /// `:enabled`: a form control that is not disabled.
    Enabled,
    /// `:disabled`: a form control that is disabled, directly or through a
    /// disabled `fieldset` ancestor.
    Disabled,
    /// `:checked`: a checked `input` or a selected `option`.
    Checked,
    /// `:root`: the document element.
    Root,
    /// `:host`: the element that hosts the shadow tree of the query scope.
    Host,
    /// `:link`: an `a` or `area` with an `href` attribute.
    Link,
    /// `:visited`: no page has a browsing history, so it never matches.
    Visited,
    /// `:target`: the page has no URL fragment, so it never matches.
    Target,
    /// `:dir(ltr)`: the directionality of the element, as a lowercase word.
    Dir(String),
    /// `:lang(en)`: the element language, from the nearest `lang` ancestor.
    Lang(Vec<String>),
    /// A pseudo-element such as `::before`: it selects no element.
    PseudoElement,
    /// `:has(...)`: a relative selector matches inside the element.
    Has(HasSelector),
    /// `:empty`: no element child and no text with data.
    Empty,
    /// `:invalid`: a form control that fails constraint validation, or a
    /// `fieldset` with an invalid descendant.
    Invalid,
    /// The internal `:scope` anchor that `:has()` puts in front of its
    /// relative selector. It compares with the `:has()` subject, not with the
    /// scope of the surrounding query.
    HasAnchor,
    /// `:scope`: the element the selector is scoped to.
    Scope,
    /// A state pseudo-class that never matches yet: `:hover`, `:active` and
    /// `:focus`. There is no input or focus yet, so the honest answer is no.
    Never,
}

impl PseudoClass {
    /// Returns the selector list of a logical pseudo-class.
    pub fn selectors(&self) -> Option<&SelectorList> {
        match self {
            Self::Is(list) | Self::Not(list) | Self::Where(list) => Some(list),
            _ => None,
        }
    }

    /// Returns the specificity this pseudo-class adds.
    ///
    /// It is the highest specificity among the arguments for `:is()` and
    /// `:not()`, and zero for `:where()`, as Selectors Level 4 requires. Every
    /// other pseudo-class counts once, like a class.
    pub fn specificity(&self) -> Specificity {
        match self {
            Self::Where(_) => Specificity::new(0, 0, 0),
            Self::Is(list) | Self::Not(list) => list
                .selectors()
                .iter()
                .map(Selector::specificity)
                .max()
                .unwrap_or_default(),
            Self::Has(has) => has.specificity,
            Self::NthChild(_, Some(list)) | Self::NthLastChild(_, Some(list)) => {
                let inner = list
                    .selectors()
                    .iter()
                    .map(Selector::specificity)
                    .max()
                    .unwrap_or_default();
                Specificity::new(0, 1, 0).add(inner)
            }
            Self::PseudoElement => Specificity::new(0, 0, 1),
            _ => Specificity::new(0, 1, 0),
        }
    }
}

/// The `An+B` microsyntax of `:nth-child()` and `:nth-of-type()`.
///
/// `a` is the step and `b` the offset, so `2n+1` is `a = 2, b = 1`, `odd` is
/// `a = 2, b = 1` and `3` is `a = 0, b = 3`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct AnPlusB {
    a: i64,
    b: i64,
}

impl AnPlusB {
    /// Parses an `An+B` value, or returns `None` when it is invalid.
    ///
    /// It accepts `odd`, `even`, an integer, `n`, `2n`, `2n+1`, `-n+3` and
    /// `-2n-1`, with whitespace around the sign between the two parts.
    pub fn parse(input: &str) -> Option<Self> {
        let text = input.trim().to_ascii_lowercase();
        if text.is_empty() {
            return None;
        }
        match text.as_str() {
            "odd" => return Some(Self { a: 2, b: 1 }),
            "even" => return Some(Self { a: 2, b: 0 }),
            _ => {}
        }
        let Some(at) = text.find('n') else {
            return Some(Self {
                a: 0,
                b: parse_integer(&text)?,
            });
        };
        let a = parse_coefficient(&text[..at])?;
        let rest = text[at + 1..].trim_start();
        if rest.is_empty() {
            return Some(Self { a, b: 0 });
        }
        let sign = rest.as_bytes()[0];
        if sign != b'+' && sign != b'-' {
            return None;
        }
        let value = parse_integer(rest[1..].trim_start())?;
        Some(Self {
            a,
            b: if sign == b'-' { -value } else { value },
        })
    }

    /// Returns the step and the offset.
    pub fn coefficients(self) -> (i64, i64) {
        (self.a, self.b)
    }

    /// Returns true when the one-based `index` satisfies `An+B`.
    ///
    /// The step must divide the distance from the offset, and the result must
    /// be a non-negative `n`.
    pub fn matches(self, index: u32) -> bool {
        let index = i64::from(index);
        if self.a == 0 {
            return index == self.b;
        }
        let distance = index - self.b;
        distance % self.a == 0 && distance / self.a >= 0
    }
}

/// Parses an optionally signed run of ASCII digits.
fn parse_integer(text: &str) -> Option<i64> {
    let digits = text
        .strip_prefix('+')
        .or_else(|| text.strip_prefix('-'))
        .unwrap_or(text);
    if digits.is_empty() || !digits.bytes().all(|byte| byte.is_ascii_digit()) {
        return None;
    }
    text.parse().ok()
}

/// Parses the `A` of `An`, where an empty text means 1.
fn parse_coefficient(text: &str) -> Option<i64> {
    match text {
        "" | "+" => Some(1),
        "-" => Some(-1),
        _ => parse_integer(text),
    }
}

/// How an attribute selector compares the attribute value.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AttributeOperator {
    /// `[attr]`: the attribute is present.
    Exists,
    /// `[attr=value]`: the value is equal.
    Equals,
    /// `[attr~=value]`: one space separated word is equal.
    Includes,
    /// `[attr|=value]`: the value is equal, or starts with it and a dash.
    DashMatch,
    /// `[attr^=value]`: the value starts with it.
    Prefix,
    /// `[attr$=value]`: the value ends with it.
    Suffix,
    /// `[attr*=value]`: the value contains it.
    Substring,
}

/// An attribute selector, such as `[type=text]`.
///
/// Values are compared byte for byte unless the `i` flag asks for a comparison
/// that ignores ASCII case. The `s` flag spells the default out.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AttributeSelector {
    namespace: Namespace,
    name: String,
    operator: AttributeOperator,
    value: String,
    ignore_case: bool,
}

impl AttributeSelector {
    pub(crate) fn with_case(
        namespace: Namespace,
        name: String,
        operator: AttributeOperator,
        value: String,
        ignore_case: bool,
    ) -> Self {
        Self {
            namespace,
            name,
            operator,
            value,
            ignore_case,
        }
    }

    /// Returns the namespace qualifier.
    pub fn namespace(&self) -> &Namespace {
        &self.namespace
    }

    /// Returns true when the `i` flag asks for a comparison that ignores case.
    pub fn ignores_case(&self) -> bool {
        self.ignore_case
    }

    /// Returns the attribute name without brackets, as written.
    pub fn name(&self) -> &str {
        &self.name
    }

    /// Returns the comparison operator.
    pub fn operator(&self) -> AttributeOperator {
        self.operator
    }

    /// Returns the comparison value, or an empty string for `Exists`.
    pub fn value(&self) -> &str {
        &self.value
    }

    /// Returns true when `actual` satisfies this attribute selector.
    ///
    /// An empty value never matches for the substring, prefix and suffix forms,
    /// as Selectors Level 4 requires.
    pub fn matches(&self, actual: &str) -> bool {
        let expected = self.value.as_str();
        match self.operator {
            AttributeOperator::Exists => true,
            AttributeOperator::Equals => equal(actual, expected, self.ignore_case),
            AttributeOperator::Includes => {
                !expected.is_empty()
                    && !expected.contains(char::is_whitespace)
                    && actual
                        .split_ascii_whitespace()
                        .any(|word| equal(word, expected, self.ignore_case))
            }
            AttributeOperator::DashMatch => dash_match(actual, expected, self.ignore_case),
            AttributeOperator::Prefix => {
                !expected.is_empty() && prefix(actual, expected, self.ignore_case)
            }
            AttributeOperator::Suffix => {
                !expected.is_empty() && suffix(actual, expected, self.ignore_case)
            }
            AttributeOperator::Substring => {
                !expected.is_empty() && substring(actual, expected, self.ignore_case)
            }
        }
    }
}

/// Compares two values, ignoring ASCII case when the selector asks for it.
fn equal(actual: &str, expected: &str, ignore_case: bool) -> bool {
    if ignore_case {
        actual.eq_ignore_ascii_case(expected)
    } else {
        actual == expected
    }
}

/// `[attr|=value]`: equal, or the value and a dash at the start.
fn dash_match(actual: &str, expected: &str, ignore_case: bool) -> bool {
    if equal(actual, expected, ignore_case) {
        return true;
    }
    if ignore_case {
        let actual = actual.as_bytes();
        let expected = expected.as_bytes();
        actual.len() > expected.len()
            && actual[..expected.len()].eq_ignore_ascii_case(expected)
            && actual[expected.len()] == b'-'
    } else {
        actual
            .strip_prefix(expected)
            .is_some_and(|rest| rest.starts_with('-'))
    }
}

/// `[attr^=value]`: starts with the value.
fn prefix(actual: &str, expected: &str, ignore_case: bool) -> bool {
    if ignore_case {
        actual.len() >= expected.len()
            && actual.as_bytes()[..expected.len()].eq_ignore_ascii_case(expected.as_bytes())
    } else {
        actual.starts_with(expected)
    }
}

/// `[attr$=value]`: ends with the value.
fn suffix(actual: &str, expected: &str, ignore_case: bool) -> bool {
    if ignore_case {
        actual.len() >= expected.len()
            && actual.as_bytes()[actual.len() - expected.len()..]
                .eq_ignore_ascii_case(expected.as_bytes())
    } else {
        actual.ends_with(expected)
    }
}

/// `[attr*=value]`: contains the value.
fn substring(actual: &str, expected: &str, ignore_case: bool) -> bool {
    if ignore_case {
        actual
            .as_bytes()
            .windows(expected.len())
            .any(|window| window.eq_ignore_ascii_case(expected.as_bytes()))
    } else {
        actual.contains(expected)
    }
}

/// A compound selector: simple selectors that must all match the same element.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CompoundSelector {
    simples: Vec<SimpleSelector>,
    specificity: Specificity,
}

impl CompoundSelector {
    pub(crate) fn new(simples: Vec<SimpleSelector>) -> Self {
        let mut specificity = Specificity::default();
        for simple in &simples {
            specificity = specificity.add(simple.specificity());
        }
        Self {
            simples,
            specificity,
        }
    }

    /// Returns the simple selectors in source order.
    pub fn simples(&self) -> &[SimpleSelector] {
        &self.simples
    }

    /// Returns the summed specificity of the simple selectors.
    pub fn specificity(&self) -> Specificity {
        self.specificity
    }
}

/// Selector specificity as the counts of ids, classes and type names.
///
/// The ordering is lexicographic: ids first, then classes and attributes, then
/// types. A larger value wins the cascade.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord)]
pub struct Specificity {
    ids: u32,
    classes: u32,
    types: u32,
}

impl Specificity {
    /// Creates a specificity from its three counts.
    pub const fn new(ids: u32, classes: u32, types: u32) -> Self {
        Self {
            ids,
            classes,
            types,
        }
    }

    /// Returns the number of id selectors.
    pub const fn ids(self) -> u32 {
        self.ids
    }

    /// Returns the number of class and attribute selectors.
    pub const fn classes(self) -> u32 {
        self.classes
    }

    /// Returns the number of type selectors.
    pub const fn types(self) -> u32 {
        self.types
    }

    /// Returns the sum of two specificities.
    pub const fn add(self, other: Self) -> Self {
        Self {
            ids: self.ids + other.ids,
            classes: self.classes + other.classes,
            types: self.types + other.types,
        }
    }
}
