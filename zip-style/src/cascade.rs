//! Ordering the declarations that apply to one element.
//!
//! This is the cascade as far as Zip implements it: declarations come from the
//! author sheets and from the `style` attribute of the element. The weight of a
//! declaration is `!important`, then the inline style, then specificity, then
//! sheet order, then rule order, then declaration order. The winner is the last
//! declaration written.
//!
//! The `margin`, `padding`, `background`, `border`, `border-radius`,
//! `border-<side>`, `text-decoration` and `outline` shorthands are expanded
//! here, so the rest of the crate sees one declaration per longhand. The value
//! reads live in [`crate::shorthand`].
//!
//! The computed style keeps one uniform value per border longhand, so a value
//! that names four sides that differ is reduced to its top side, and a
//! `border-<side>` shorthand other than `border-top` applies nothing.
//!
//! The properties that place a box in the flow — `position`, the four offsets,
//! `float` and `overflow` — are read here too, with `inset` and
//! `overflow-x`/`overflow-y` as shorthands. Their readers live in
//! [`crate::shorthand`], so a value the layout cannot resolve is dropped before
//! it reaches the computed style.
//!
//! The text properties — `line-height`, `letter-spacing`, `word-spacing`,
//! `white-space`, `text-align`, `text-indent`, `text-decoration-*`,
//! `text-shadow`, `outline-*`, `box-shadow`, `overflow-wrap` and `word-break` —
//! pass the same gate, and the simple form of `font` fills the size, the line
//! height, the weight and the style. `text-decoration` and `outline` expand to
//! their longhands, with the initial value of a part they omit.

use crate::computed::ComputedStyle;
use crate::property::PropertyId;
use crate::selector::DomFacts;
use crate::stylesheet::StyleSheet;
use crate::variables::{self, CustomMap};
use std::borrow::Cow;
use zip_css::{Declaration, PseudoElement, Specificity};
use zip_dom::NodeId;

mod attr;
mod color;
mod expand;
mod push;

pub use color::is_color;

use push::push;

/// How one declaration weighs in the cascade.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Weight {
    pub(crate) specificity: Specificity,
    pub(crate) inline: bool,
    pub(crate) sheet: usize,
    pub(crate) order: usize,
}

/// One declaration that applies to an element, before expansion.
#[derive(Clone, Copy, Debug)]
pub(crate) struct RawDeclaration<'a> {
    pub(crate) important: bool,
    pub(crate) weight: Weight,
    pub(crate) index: usize,
    pub(crate) name: &'a str,
    pub(crate) value: &'a str,
}

/// One expanded longhand that applies to an element, with its cascade weight.
#[derive(Clone, Debug)]
pub(crate) struct Candidate<'a> {
    important: bool,
    weight: Weight,
    index: usize,
    property: PropertyId,
    value: Cow<'a, str>,
}

/// Collects the declarations of the sheets that apply to `node` into `out`.
pub(crate) fn collect<'a>(
    facts: &DomFacts<'a>,
    node: NodeId,
    sheets: &[&StyleSheet<'a>],
    out: &mut Vec<RawDeclaration<'a>>,
) {
    out.clear();
    for (sheet, stylesheet) in sheets.iter().enumerate() {
        for rule in stylesheet.rules() {
            let Some(specificity) = rule.selectors().matching_specificity(facts, node) else {
                continue;
            };
            let weight = Weight {
                specificity,
                inline: false,
                sheet,
                order: rule.order(),
            };
            for (index, declaration) in rule.declarations().iter().enumerate() {
                out.push(RawDeclaration {
                    important: declaration.is_important(),
                    weight,
                    index,
                    name: declaration.name(),
                    value: declaration.value(),
                });
            }
        }
    }
}

/// Collects the declarations of the sheets that name `pseudo` on `node` into
/// `out`.
pub(crate) fn collect_pseudo<'a>(
    facts: &DomFacts<'a>,
    node: NodeId,
    sheets: &[&StyleSheet<'a>],
    pseudo: PseudoElement,
    out: &mut Vec<RawDeclaration<'a>>,
) {
    out.clear();
    for (sheet, stylesheet) in sheets.iter().enumerate() {
        for rule in stylesheet.rules() {
            let Some(specificity) = rule
                .selectors()
                .matching_specificity_with_pseudo(facts, node, pseudo)
            else {
                continue;
            };
            let weight = Weight {
                specificity,
                inline: false,
                sheet,
                order: rule.order(),
            };
            for (index, declaration) in rule.declarations().iter().enumerate() {
                out.push(RawDeclaration {
                    important: declaration.is_important(),
                    weight,
                    index,
                    name: declaration.name(),
                    value: declaration.value(),
                });
            }
        }
    }
}

/// Adds the declarations of an element's `style` attribute to `out`.
pub(crate) fn collect_inline<'a>(
    declarations: &[Declaration<'a>],
    out: &mut Vec<RawDeclaration<'a>>,
) {
    let weight = Weight {
        specificity: Specificity::default(),
        inline: true,
        sheet: 0,
        order: 0,
    };
    for (index, declaration) in declarations.iter().enumerate() {
        out.push(RawDeclaration {
            important: declaration.is_important(),
            weight,
            index,
            name: declaration.name(),
            value: declaration.value(),
        });
    }
}

/// Expands the declarations of one element into longhand candidates.
///
/// Custom property declarations are skipped: they feed the custom map, whose
/// values resolve every `var()` reference before a declaration is expanded.
/// Returns how often a declaration named a property the crate does not know.
pub(crate) fn expand<'a>(
    declarations: &[RawDeclaration<'a>],
    custom: &CustomMap<'a>,
    facts: &DomFacts<'a>,
    node: NodeId,
    inherited_writing: &str,
    out: &mut Vec<Candidate<'a>>,
) -> usize {
    let mut writing = LogicalWriting::read(inherited_writing);
    for declaration in declarations {
        if declaration.name.eq_ignore_ascii_case("writing-mode") {
            let value = declaration.value.trim();
            if !["inherit", "initial", "unset", "revert"]
                .iter()
                .any(|keyword| value.eq_ignore_ascii_case(keyword))
            {
                writing = LogicalWriting::read(value);
            }
        }
    }
    let mut ignored = 0;
    for declaration in declarations {
        if variables::is_custom(declaration.name) {
            continue;
        }
        ignored += push(out, declaration, custom, facts, node, writing);
    }
    ignored
}

/// The axis mapping of logical properties for the writing mode of a box.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum LogicalWriting {
    Horizontal,
    VerticalRl,
    VerticalLr,
}

impl LogicalWriting {
    fn read(text: &str) -> Self {
        let text = text.trim();
        if text.eq_ignore_ascii_case("vertical-rl") || text.eq_ignore_ascii_case("sideways-rl") {
            Self::VerticalRl
        } else if text.eq_ignore_ascii_case("vertical-lr")
            || text.eq_ignore_ascii_case("sideways-lr")
        {
            Self::VerticalLr
        } else {
            Self::Horizontal
        }
    }
}

/// Writes the winning value of every property into `style`.
pub(crate) fn apply<'a>(
    candidates: &mut [Candidate<'a>],
    style: &mut ComputedStyle<'a>,
    inherited: &ComputedStyle<'a>,
) {
    candidates.sort_by_key(|candidate| {
        (
            candidate.important,
            candidate.weight.inline,
            candidate.weight.specificity,
            candidate.weight.sheet,
            candidate.weight.order,
            candidate.index,
        )
    });
    for candidate in candidates.iter() {
        let trimmed = candidate.value.trim();
        let value = if trimmed.eq_ignore_ascii_case("inherit") {
            inherited.value(candidate.property)
        } else if trimmed.eq_ignore_ascii_case("unset") || trimmed.eq_ignore_ascii_case("revert") {
            if candidate.property.is_inherited() {
                inherited.value(candidate.property)
            } else {
                Cow::Borrowed(candidate.property.initial())
            }
        } else if trimmed.eq_ignore_ascii_case("initial") {
            Cow::Borrowed(candidate.property.initial())
        } else {
            candidate.value.clone()
        };
        style.set(candidate.property, value);
    }
}
