//! A stylesheet with parsed selectors, ready for the cascade.

use zip_css::{Declaration, ParseError, SelectorList, parse_selector_list, parse_stylesheet};

/// One style rule: its selector list and the declarations of its block.
#[derive(Clone, Debug)]
pub struct StyleRule<'a> {
    selectors: SelectorList,
    declarations: Vec<Declaration<'a>>,
    order: usize,
}

impl<'a> StyleRule<'a> {
    /// Returns the parsed selector list.
    pub fn selectors(&self) -> &SelectorList {
        &self.selectors
    }

    /// Returns the declarations in source order.
    pub fn declarations(&self) -> &[Declaration<'a>] {
        &self.declarations
    }

    /// Returns the position of the rule in its sheet, counting from zero.
    pub fn order(&self) -> usize {
        self.order
    }
}

/// A parsed stylesheet that can be cascaded.
///
/// A rule whose selector list is invalid is dropped and counted in
/// [`StyleSheet::skipped_rules`]. At-rules are kept but not applied.
#[derive(Clone, Debug, Default)]
pub struct StyleSheet<'a> {
    rules: Vec<StyleRule<'a>>,
    skipped_rules: usize,
    at_rules: usize,
}

impl<'a> StyleSheet<'a> {
    /// Parses CSS text into a stylesheet.
    ///
    /// Returns the fatal parse error of `zip_css::parse_stylesheet`; ordinary
    /// CSS errors, including invalid selectors, are recovered from.
    pub fn parse(text: &'a str) -> Result<Self, ParseError> {
        let parsed = parse_stylesheet(text)?;
        let mut rules = Vec::with_capacity(parsed.rules().len());
        let mut skipped_rules = 0;
        for rule in parsed.rules() {
            let Ok(selectors) = parse_selector_list(rule.prelude()) else {
                skipped_rules += 1;
                continue;
            };
            let order = rules.len();
            rules.push(StyleRule {
                selectors,
                declarations: rule.declarations().to_vec(),
                order,
            });
        }
        Ok(Self {
            rules,
            skipped_rules,
            at_rules: parsed.at_rules().len(),
        })
    }

    /// Returns the rules that the cascade uses, in source order.
    pub fn rules(&self) -> &[StyleRule<'a>] {
        &self.rules
    }

    /// Returns the number of rules dropped because their selector is invalid.
    pub fn skipped_rules(&self) -> usize {
        self.skipped_rules
    }

    /// Returns the number of at-rules that are not applied.
    pub fn at_rules(&self) -> usize {
        self.at_rules
    }

    /// Returns true when the sheet holds no usable rule.
    pub fn is_empty(&self) -> bool {
        self.rules.is_empty()
    }
}
