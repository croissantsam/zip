//! Compound selectors, the simple selectors they hold and specificity.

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
}

impl SimpleSelector {
    /// Returns the specificity this simple selector adds.
    pub fn specificity(&self) -> Specificity {
        match self {
            Self::Universal => Specificity::new(0, 0, 0),
            Self::Type(_) => Specificity::new(0, 0, 1),
            Self::Id(_) => Specificity::new(1, 0, 0),
            Self::Class(_) | Self::Attribute(_) => Specificity::new(0, 1, 0),
        }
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
