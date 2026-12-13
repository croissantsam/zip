//! Compound selectors, the simple selectors they hold and specificity.

use crate::selector::{Selector, SelectorList};

/// A simple selector: the smallest selector that matches on its own.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum SimpleSelector {
    /// `*`, which matches every element.
    Universal,
    /// A type name such as `p`, compared ignoring ASCII case.
    Type(String),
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
            Self::Universal => Specificity::new(0, 0, 0),
            Self::Type(_) => Specificity::new(0, 0, 1),
            Self::Id(_) => Specificity::new(1, 0, 0),
            Self::Class(_) | Self::Attribute(_) => Specificity::new(0, 1, 0),
            Self::Pseudo(pseudo) => pseudo.specificity(),
        }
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
    /// `:nth-child(An+B)`: its position among the element children.
    NthChild(AnPlusB),
    /// `:nth-of-type(An+B)`: its position among the siblings of its type.
    NthOfType(AnPlusB),
    /// `:empty`: no element child and no text with data.
    Empty,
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
/// Values are compared byte for byte. The case-insensitive `i` flag is not
/// supported: a selector that uses one is invalid here.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AttributeSelector {
    name: String,
    operator: AttributeOperator,
    value: String,
}

impl AttributeSelector {
    pub(crate) fn new(name: String, operator: AttributeOperator, value: String) -> Self {
        Self {
            name,
            operator,
            value,
        }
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
            AttributeOperator::Equals => actual == expected,
            AttributeOperator::Includes => {
                !expected.is_empty()
                    && !expected.contains(char::is_whitespace)
                    && actual.split_ascii_whitespace().any(|word| word == expected)
            }
            AttributeOperator::DashMatch => {
                actual == expected
                    || actual
                        .strip_prefix(expected)
                        .is_some_and(|rest| rest.starts_with('-'))
            }
            AttributeOperator::Prefix => !expected.is_empty() && actual.starts_with(expected),
            AttributeOperator::Suffix => !expected.is_empty() && actual.ends_with(expected),
            AttributeOperator::Substring => !expected.is_empty() && actual.contains(expected),
        }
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
