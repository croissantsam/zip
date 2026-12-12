//! The computed values of one element.

use crate::property::PropertyId;

/// Computed values of one element.
///
/// Every property holds the text that won the cascade, or its initial value.
/// The struct is one fixed array of borrowed strings: it allocates nothing, it
/// costs `PropertyId::COUNT` fat pointers, and the values live as long as the
/// stylesheet text.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ComputedStyle<'a> {
    values: [&'a str; PropertyId::COUNT],
}

impl<'a> ComputedStyle<'a> {
    /// Returns a style in which every property holds its initial value.
    pub fn initial() -> Self {
        let mut style = Self {
            values: [""; PropertyId::COUNT],
        };
        for property in PropertyId::ALL {
            style.set(property, property.initial());
        }
        style
    }

    /// Returns the computed value of one property.
    pub fn get(&self, property: PropertyId) -> &'a str {
        self.values[property.index()]
    }

    /// Sets the computed value of one property.
    pub(crate) fn set(&mut self, property: PropertyId, value: &'a str) {
        self.values[property.index()] = value;
    }
}
