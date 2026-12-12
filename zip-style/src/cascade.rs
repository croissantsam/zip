//! Ordering the declarations that apply to one element.
//!
//! This is the cascade as far as Zip implements it: declarations come from
//! author sheets only, and the weight of a declaration is `!important`, then
//! specificity, then sheet order, then rule order, then declaration order. The
//! winner is the last declaration written.

use crate::computed::ComputedStyle;
use crate::property::PropertyId;
use crate::selector::DomFacts;
use crate::stylesheet::StyleSheet;
use zip_css::Specificity;
use zip_dom::NodeId;

/// One declaration that applies to an element, with its cascade weight.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Candidate<'a> {
    important: bool,
    specificity: Specificity,
    sheet: usize,
    order: usize,
    index: usize,
    property: PropertyId,
    value: &'a str,
}

/// Collects the declarations that apply to `node` into `out`.
///
/// Returns how often a matched declaration named a property the crate does not
/// know, so the caller can report it.
pub(crate) fn collect<'a>(
    facts: &DomFacts<'_>,
    node: NodeId,
    sheets: &[&StyleSheet<'a>],
    out: &mut Vec<Candidate<'a>>,
) -> usize {
    out.clear();
    let mut ignored = 0;
    for (sheet, stylesheet) in sheets.iter().enumerate() {
        for rule in stylesheet.rules() {
            let Some(specificity) = rule.selectors().matching_specificity(facts, node) else {
                continue;
            };
            for (index, declaration) in rule.declarations().iter().enumerate() {
                let Some(property) = PropertyId::from_name(declaration.name()) else {
                    ignored += 1;
                    continue;
                };
                out.push(Candidate {
                    important: declaration.is_important(),
                    specificity,
                    sheet,
                    order: rule.order(),
                    index,
                    property,
                    value: declaration.value(),
                });
            }
        }
    }
    ignored
}

/// Writes the winning value of every property into `style`.
pub(crate) fn apply<'a>(candidates: &mut [Candidate<'a>], style: &mut ComputedStyle<'a>) {
    candidates.sort_by_key(|candidate| {
        (
            candidate.important,
            candidate.specificity,
            candidate.sheet,
            candidate.order,
            candidate.index,
        )
    });
    for candidate in candidates.iter() {
        style.set(candidate.property, candidate.value);
    }
}
