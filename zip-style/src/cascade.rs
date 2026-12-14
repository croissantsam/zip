//! Ordering the declarations that apply to one element.
//!
//! This is the cascade as far as Zip implements it: declarations come from the
//! author sheets and from the `style` attribute of the element. The weight of a
//! declaration is `!important`, then the inline style, then specificity, then
//! sheet order, then rule order, then declaration order. The winner is the last
//! declaration written.
//!
//! The `margin`, `padding`, `background` and `border` shorthands are expanded
//! here, so the rest of the crate sees one declaration per longhand.
//!
//! The computed style keeps one uniform value per border longhand: a four sided
//! value whose sides differ, or a `border-top` style shorthand, cannot be
//! represented yet. The first case applies nothing, the second sets the uniform
//! value.

use crate::computed::ComputedStyle;
use crate::property::PropertyId;
use crate::selector::DomFacts;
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
        let Some(parts) = sides(value) else {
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
        if let Some(color) = background_color(value) {
            add(PropertyId::BackgroundColor, color, 0);
        }
        return 0;
    }

    if let Some(property) = border_longhand(name) {
        // The computed style holds one uniform value, so four sides that
        // differ are dropped instead of guessed.
        if let Some(value) = uniform(value) {
            add(property, value, 0);
        }
        return 0;
    }

    if name.eq_ignore_ascii_case("border")
        || BORDER_SIDES
            .iter()
            .any(|side| name.eq_ignore_ascii_case(side))
    {
        push_border(&mut add, value);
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

/// The four shorthands that name one side of the border box.
const BORDER_SIDES: [&str; 4] = ["border-top", "border-right", "border-bottom", "border-left"];

/// The border styles that a `border` shorthand accepts.
const BORDER_STYLES: [&str; 10] = [
    "none", "hidden", "dotted", "dashed", "solid", "double", "groove", "ridge", "inset", "outset",
];

/// Adds the three longhands of a `border` or `border-<side>` shorthand.
///
/// The parts come in any order: one width, one style and one color. A part the
/// value omits takes its initial value, as CSS resets it. A side shorthand
/// sets the uniform value, which is exact only when the four sides agree.
fn push_border<'a>(add: &mut impl FnMut(PropertyId, &'a str, usize), value: &'a str) {
    let mut width = None;
    let mut style = None;
    let mut color = None;
    for token in value.split_whitespace() {
        if BORDER_STYLES
            .iter()
            .any(|candidate| candidate.eq_ignore_ascii_case(token))
        {
            style = Some(token);
        } else if is_border_width(token) {
            width = Some(token);
        } else {
            color = Some(token);
        }
    }
    add(
        PropertyId::BorderWidth,
        width.unwrap_or_else(|| PropertyId::BorderWidth.initial()),
        0,
    );
    add(
        PropertyId::BorderStyle,
        style.unwrap_or_else(|| PropertyId::BorderStyle.initial()),
        1,
    );
    add(
        PropertyId::BorderColor,
        color.unwrap_or_else(|| PropertyId::BorderColor.initial()),
        2,
    );
}

/// Reports whether a word of a `border` value is a width.
fn is_border_width(token: &str) -> bool {
    token == "0"
        || token.eq_ignore_ascii_case("thin")
        || token.eq_ignore_ascii_case("medium")
        || token.eq_ignore_ascii_case("thick")
        || token
            .strip_suffix("px")
            .or_else(|| token.strip_suffix("PX"))
            .is_some_and(|number| number.trim().parse::<f32>().is_ok())
}

/// Returns the value of a one to four part declaration when every part agrees.
fn uniform(value: &str) -> Option<&str> {
    let parts = sides(value)?;
    let first = parts[0];
    parts
        .iter()
        .all(|part| part.eq_ignore_ascii_case(first))
        .then_some(first)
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

/// Splits a `margin` or `padding` value into the four sides.
///
/// One to four whitespace separated parts follow the CSS rule: one value for
/// every side, two for vertical and horizontal, three for top, horizontal and
/// bottom, four for top, right, bottom and left.
fn sides(value: &str) -> Option<[&str; 4]> {
    let mut parts = value.split_whitespace();
    let first = parts.next()?;
    let second = parts.next();
    let third = parts.next();
    let fourth = parts.next();
    if parts.next().is_some() {
        return None;
    }
    Some(match (second, third, fourth) {
        (None, _, _) => [first, first, first, first],
        (Some(second), None, _) => [first, second, first, second],
        (Some(second), Some(third), None) => [first, second, third, second],
        (Some(second), Some(third), Some(fourth)) => [first, second, third, fourth],
    })
}

/// Words of `background` that never name a color.
const BACKGROUND_WORDS: [&str; 27] = [
    "no-repeat",
    "repeat",
    "repeat-x",
    "repeat-y",
    "space",
    "round",
    "scroll",
    "fixed",
    "local",
    "center",
    "top",
    "bottom",
    "left",
    "right",
    "cover",
    "contain",
    "auto",
    "none",
    "border-box",
    "padding-box",
    "content-box",
    "text",
    "initial",
    "inherit",
    "unset",
    "revert",
    "revert-layer",
];

/// Reads the color part of a `background` shorthand.
///
/// The slice is only expanded to `background-color`: an image, a position or a
/// repeat mode keeps its default. A word that names no color and no background
/// keyword is not read, so a value this crate cannot understand paints nothing.
fn background_color(value: &str) -> Option<&str> {
    value.split_whitespace().find(|part| {
        !part.contains('(')
            && !BACKGROUND_WORDS
                .iter()
                .any(|word| word.eq_ignore_ascii_case(part))
            && looks_like_color(part)
    })
}

/// Reports whether one word of a `background` value can name a color.
fn looks_like_color(part: &str) -> bool {
    part.starts_with('#')
        || part.eq_ignore_ascii_case("transparent")
        || part.eq_ignore_ascii_case("currentcolor")
        || (!part.is_empty()
            && part
                .chars()
                .all(|character| character.is_ascii_alphabetic()))
}
