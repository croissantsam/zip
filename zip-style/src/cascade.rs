//! Ordering the declarations that apply to one element.
//!
//! This is the cascade as far as Zip implements it: declarations come from the
//! author sheets and from the `style` attribute of the element. The weight of a
//! declaration is `!important`, then the inline style, then specificity, then
//! sheet order, then rule order, then declaration order. The winner is the last
//! declaration written.
//!
//! The `margin`, `padding`, `background`, `border`, `border-radius` and
//! `border-<side>` shorthands are expanded here, so the rest of the crate sees
//! one declaration per longhand. The value reads live in [`crate::shorthand`].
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

use crate::computed::ComputedStyle;
use crate::property::PropertyId;
use crate::selector::DomFacts;
use crate::shorthand;
use crate::stylesheet::StyleSheet;
use zip_css::{Declaration, Specificity};
use zip_dom::NodeId;

/// How one declaration weighs in the cascade.
#[derive(Clone, Copy, Debug)]
struct Weight {
    specificity: Specificity,
    inline: bool,
    sheet: usize,
    order: usize,
}

/// One declaration that applies to an element, with its cascade weight.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Candidate<'a> {
    important: bool,
    weight: Weight,
    index: usize,
    property: PropertyId,
    value: &'a str,
}

/// Collects the declarations of the sheets that apply to `node` into `out`.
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
            let weight = Weight {
                specificity,
                inline: false,
                sheet,
                order: rule.order(),
            };
            for (index, declaration) in rule.declarations().iter().enumerate() {
                ignored += push(out, weight, index, declaration);
            }
        }
    }
    ignored
}

/// Adds the declarations of an element's `style` attribute to `out`.
///
/// The inline style beats every selector and every sheet, so it is applied
/// after [`collect`]. Returns how often one of its declarations named an
/// unsupported property.
pub(crate) fn collect_inline<'a>(
    declarations: &[Declaration<'a>],
    out: &mut Vec<Candidate<'a>>,
) -> usize {
    let weight = Weight {
        specificity: Specificity::default(),
        inline: true,
        sheet: 0,
        order: 0,
    };
    let mut ignored = 0;
    for (index, declaration) in declarations.iter().enumerate() {
        ignored += push(out, weight, index, declaration);
    }
    ignored
}

/// Adds one declaration, expanding the shorthands this crate knows.
///
/// Returns one when the declaration names a property the crate does not
/// support, and zero otherwise.
fn push<'a>(
    out: &mut Vec<Candidate<'a>>,
    weight: Weight,
    index: usize,
    declaration: &Declaration<'a>,
) -> usize {
    let important = declaration.is_important();
    let name = declaration.name();
    let value = declaration.value();
    let mut add = |property: PropertyId, value: &'a str, offset: usize| {
        out.push(Candidate {
            important,
            weight,
            index: index * 8 + offset,
            property,
            value,
        });
    };

    if name.eq_ignore_ascii_case("margin") || name.eq_ignore_ascii_case("padding") {
        let Some(parts) = shorthand::sides(value) else {
            return 1;
        };
        let properties = if name.eq_ignore_ascii_case("margin") {
            [
                PropertyId::MarginTop,
                PropertyId::MarginRight,
                PropertyId::MarginBottom,
                PropertyId::MarginLeft,
            ]
        } else {
            [
                PropertyId::PaddingTop,
                PropertyId::PaddingRight,
                PropertyId::PaddingBottom,
                PropertyId::PaddingLeft,
            ]
        };
        for (offset, (property, part)) in properties.into_iter().zip(parts).enumerate() {
            add(property, part, offset);
        }
        return 0;
    }

    if name.eq_ignore_ascii_case("background") {
        let parts = shorthand::background(value);
        if let Some(color) = parts.color {
            add(PropertyId::BackgroundColor, color, 0);
        }
        if let Some(image) = parts.image {
            add(PropertyId::BackgroundImage, image, 1);
        }
        return 0;
    }

    if let Some(property) = border_longhand(name) {
        // The computed style holds one uniform value, so the top side wins and
        // the other three are dropped instead of guessed.
        if let Some(value) = shorthand::top_side(value) {
            add(property, value, 0);
        }
        return 0;
    }

    if name.eq_ignore_ascii_case("border-radius") {
        // `border-radius` is a shorthand of four corners; the crate keeps one
        // uniform radius, so the first corner wins.
        if let Some(value) = shorthand::top_side(value) {
            add(PropertyId::BorderRadius, value, 0);
        }
        return 0;
    }

    if name.eq_ignore_ascii_case("border") {
        push_border(&mut add, value);
        return 0;
    }

    if BORDER_SIDES
        .iter()
        .any(|side| name.eq_ignore_ascii_case(side))
    {
        // One uniform slot cannot hold one side. The top side is the one that
        // slot means, so only `border-top` sets it and the other three sides
        // apply nothing.
        if name.eq_ignore_ascii_case("border-top") {
            push_border(&mut add, value);
        }
        return 0;
    }

    if name.eq_ignore_ascii_case("inset") {
        // `inset` names the four offsets with the margin rule: top, right,
        // bottom and left. Every part is read before any is added, so an
        // unreadable part adds nothing at all.
        let Some(parts) = shorthand::sides(value) else {
            return 1;
        };
        let mut kept = [""; 4];
        for (index, part) in parts.iter().enumerate() {
            let Some(offset) = shorthand::offset(part) else {
                return 1;
            };
            kept[index] = offset;
        }
        let properties = [
            PropertyId::Top,
            PropertyId::Right,
            PropertyId::Bottom,
            PropertyId::Left,
        ];
        for (offset, (property, part)) in properties.into_iter().zip(kept).enumerate() {
            add(property, part, offset);
        }
        return 0;
    }

    if name.eq_ignore_ascii_case("overflow-x") || name.eq_ignore_ascii_case("overflow-y") {
        // The computed style keeps one overflow value, so the horizontal and the
        // vertical declaration share a slot and the last one written wins.
        let Some(value) = shorthand::overflow(value) else {
            return 1;
        };
        add(PropertyId::Overflow, value, 0);
        return 0;
    }

    if let Some(property) = flow_property(name) {
        let Some(value) = flow_value(property, value) else {
            // The property is known, so a value in a form the layout cannot
            // read is dropped without counting it as an unknown property.
            return 0;
        };
        add(property, value, 0);
        return 0;
    }

    match PropertyId::from_name(name) {
        Some(property) => {
            add(property, value, 0);
            0
        }
        None => 1,
    }
}

/// Returns the longhand that a `border-width`, `border-style` or `border-color`
/// declaration names.
fn border_longhand(name: &str) -> Option<PropertyId> {
    if name.eq_ignore_ascii_case("border-width") {
        Some(PropertyId::BorderWidth)
    } else if name.eq_ignore_ascii_case("border-style") {
        Some(PropertyId::BorderStyle)
    } else if name.eq_ignore_ascii_case("border-color") {
        Some(PropertyId::BorderColor)
    } else {
        None
    }
}

/// Returns the flow property that a `position`, offset, `float` or `overflow`
/// declaration names.
fn flow_property(name: &str) -> Option<PropertyId> {
    if name.eq_ignore_ascii_case("position") {
        Some(PropertyId::Position)
    } else if name.eq_ignore_ascii_case("top") {
        Some(PropertyId::Top)
    } else if name.eq_ignore_ascii_case("right") {
        Some(PropertyId::Right)
    } else if name.eq_ignore_ascii_case("bottom") {
        Some(PropertyId::Bottom)
    } else if name.eq_ignore_ascii_case("left") {
        Some(PropertyId::Left)
    } else if name.eq_ignore_ascii_case("float") {
        Some(PropertyId::Float)
    } else if name.eq_ignore_ascii_case("overflow") {
        Some(PropertyId::Overflow)
    } else {
        None
    }
}

/// Reads the value of one flow property, in the forms the layout can resolve.
fn flow_value(property: PropertyId, value: &str) -> Option<&str> {
    match property {
        PropertyId::Position => shorthand::position(value),
        PropertyId::Top | PropertyId::Right | PropertyId::Bottom | PropertyId::Left => {
            shorthand::offset(value)
        }
        PropertyId::Float => shorthand::float(value),
        PropertyId::Overflow => shorthand::overflow(value),
        _ => None,
    }
}

/// The four shorthands that name one side of the border box.
const BORDER_SIDES: [&str; 4] = ["border-top", "border-right", "border-bottom", "border-left"];

/// Adds the three longhands of a `border` or `border-top` shorthand.
///
/// The parts come in any order: one width, one style and one color. A part the
/// value omits takes its initial value, as CSS resets it.
fn push_border<'a>(add: &mut impl FnMut(PropertyId, &'a str, usize), value: &'a str) {
    let parts = shorthand::border(value);
    add(
        PropertyId::BorderWidth,
        parts.width.unwrap_or(PropertyId::BorderWidth.initial()),
        0,
    );
    add(
        PropertyId::BorderStyle,
        parts.style.unwrap_or(PropertyId::BorderStyle.initial()),
        1,
    );
    add(
        PropertyId::BorderColor,
        parts.color.unwrap_or(PropertyId::BorderColor.initial()),
        2,
    );
}

/// Writes the winning value of every property into `style`.
pub(crate) fn apply<'a>(candidates: &mut [Candidate<'a>], style: &mut ComputedStyle<'a>) {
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
        style.set(candidate.property, candidate.value);
    }
}
