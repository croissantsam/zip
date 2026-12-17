//! A stylesheet with parsed selectors, ready for the cascade.

use crate::supports;
use zip_css::{
    AtRule, Declaration, ParseError, SelectorList, parse_selector_list, parse_stylesheet,
};

/// Depth of nested `@media` blocks that this crate flattens.
const MAX_MEDIA_DEPTH: usize = 4;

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
/// [`StyleSheet::skipped_rules`]. An `@media` block whose query applies to a
/// screen render of any size is flattened, so its rules reach the cascade.
/// The flattened rules come after the top-level rules, because the CSS parser
/// reports at-rules apart from the qualified rules. Other at-rules are kept
/// but not applied and counted in [`StyleSheet::at_rules`].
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
        let mut sheet = Self::default();
        sheet.add_stylesheet(text, 0)?;
        Ok(sheet)
    }

    /// Adds the qualified rules of one sheet and flattens the `@media` blocks
    /// that apply unconditionally.
    fn add_stylesheet(&mut self, text: &'a str, depth: usize) -> Result<(), ParseError> {
        let parsed = parse_stylesheet(text)?;
        for rule in parsed.rules() {
            let Ok(selectors) = parse_selector_list(rule.prelude()) else {
                self.skipped_rules += 1;
                continue;
            };
            let order = self.rules.len();
            self.rules.push(StyleRule {
                selectors,
                declarations: rule.declarations().to_vec(),
                order,
            });
        }
        for at_rule in parsed.at_rules() {
            if !self.flatten_media(at_rule, depth)? {
                self.at_rules += 1;
            }
        }
        Ok(())
    }

    /// Flattens one at-rule when it is an `@media` block that applies to the
    /// screen, an `@supports` block whose condition holds, and reports whether
    /// it did.
    fn flatten_media(&mut self, at_rule: &AtRule<'a>, depth: usize) -> Result<bool, ParseError> {
        if depth >= MAX_MEDIA_DEPTH {
            return Ok(false);
        }
        let applies = if at_rule.name().eq_ignore_ascii_case("media") {
            media_applies(at_rule.prelude())
        } else if at_rule.name().eq_ignore_ascii_case("supports") {
            supports::condition_applies(at_rule.prelude())
        } else {
            false
        };
        if !applies {
            return Ok(false);
        }
        let Some(block) = at_rule.block() else {
            return Ok(false);
        };
        self.add_stylesheet(block, depth + 1)?;
        Ok(true)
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

/// Reports whether a media query list applies to an 800 by 600 screen.
///
/// Only the forms that depend on nothing are decided: `all`, `screen` and
/// `not print` apply, `print` and `not screen` do not, and a list applies when
/// one of its queries applies. A query with a condition stays out, because
/// the stylesheet has no viewport to evaluate it against.
fn media_applies(prelude: &str) -> bool {
    let prelude = prelude.trim();
    if prelude.is_empty() {
        return false;
    }
    prelude.split(',').any(|query| {
        matches!(
            query.trim().to_ascii_lowercase().as_str(),
            "all" | "screen" | "not print"
        )
    })
}
