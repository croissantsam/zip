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
use crate::shorthand;
use crate::stylesheet::StyleSheet;
use crate::value;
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
        let parts = value::background(value);
        if let Some(color) = parts.color {
            add(PropertyId::BackgroundColor, color, 0);
        }
        if let Some(image) = parts.image {
            add(PropertyId::BackgroundImage, image, 1);
        }
        // A layer names its repeat, its position, its size after the `/`, and
        // its clip area. A part the value omits resets, as the shorthand does.
        let longhands = [
            (PropertyId::BackgroundRepeat, parts.repeat),
            (PropertyId::BackgroundPosition, parts.position),
            (PropertyId::BackgroundSize, parts.size),
            (PropertyId::BackgroundClip, parts.clip),
        ];
        for (offset, (property, part)) in longhands.into_iter().enumerate() {
            add(property, part.unwrap_or(property.initial()), offset + 2);
        }
        return 0;
    }

    if name.eq_ignore_ascii_case("font") {
        // The simple form `[style] [weight] size[/line-height] family` fills
        // the font longhands the crate keeps. The family is dropped: the engine
        // draws Ahem and no other font.
        let parts = shorthand::font(value);
        if let Some(size) = parts.size {
            add(PropertyId::FontSize, size, 0);
            if let Some(line) = parts.line_height {
                add(PropertyId::LineHeight, line, 1);
            }
            if let Some(weight) = parts.weight {
                add(PropertyId::FontWeight, weight, 2);
            }
            if let Some(style) = parts.style {
                add(PropertyId::FontStyle, style, 3);
            }
        }
        return 0;
    }

    if name.eq_ignore_ascii_case("text-decoration") {
        // The shorthand fills the four longhands, and a part it omits takes its
        // initial value, as CSS resets it.
        let parts = value::text_decoration(value);
        let properties = [
            (
                PropertyId::TextDecorationLine,
                parts
                    .line
                    .unwrap_or(PropertyId::TextDecorationLine.initial()),
            ),
            (
                PropertyId::TextDecorationStyle,
                parts
                    .style
                    .unwrap_or(PropertyId::TextDecorationStyle.initial()),
            ),
            (
                PropertyId::TextDecorationColor,
                parts
                    .color
                    .unwrap_or(PropertyId::TextDecorationColor.initial()),
            ),
            (
                PropertyId::TextDecorationThickness,
                parts
                    .thickness
                    .unwrap_or(PropertyId::TextDecorationThickness.initial()),
            ),
        ];
        for (offset, (property, part)) in properties.into_iter().enumerate() {
            add(property, part, offset);
        }
        return 0;
    }

    if name.eq_ignore_ascii_case("outline") {
        // A width, a style and a color in any order; an omitted part resets.
        let parts = value::outline(value);
        let properties = [
            (
                PropertyId::OutlineWidth,
                parts.width.unwrap_or(PropertyId::OutlineWidth.initial()),
            ),
            (
                PropertyId::OutlineStyle,
                parts.style.unwrap_or(PropertyId::OutlineStyle.initial()),
            ),
            (
                PropertyId::OutlineColor,
                parts.color.unwrap_or(PropertyId::OutlineColor.initial()),
            ),
        ];
        for (offset, (property, part)) in properties.into_iter().enumerate() {
            add(property, part, offset);
        }
        return 0;
    }

    if let Some(property) = border_longhand(name) {
        // The computed style holds one uniform value, so the top side wins and
        // the other three are dropped instead of guessed.
        if let Some(value) = value::top_side(value) {
            add(property, value, 0);
        }
        return 0;
    }

    if name.eq_ignore_ascii_case("border-radius") {
        // `border-radius` is a shorthand of four corners; the crate keeps one
        // uniform radius, so the first corner wins.
        if let Some(value) = value::top_side(value) {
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

    if name.eq_ignore_ascii_case("row-rule")
        || name.eq_ignore_ascii_case("column-rule")
        || name.eq_ignore_ascii_case("rule")
    {
        // A gap rule names a width, a style and a color. The computed style
        // holds one rule, so the row and the column share it and the last one
        // written wins.
        push_rule(&mut add, value);
        return 0;
    }

    if name.eq_ignore_ascii_case("flex") {
        // `flex` names a grow, a shrink and a basis. A number fills the grow
        // and then the shrink, and the one word that is not a number is the
        // basis; a missing part takes the initial value of `flex`.
        let (grow, shrink, basis) = if value.eq_ignore_ascii_case("none") {
            ("0", "0", "auto")
        } else if value.eq_ignore_ascii_case("auto") {
            ("1", "1", "auto")
        } else {
            let mut grow = None;
            let mut shrink = None;
            let mut basis = None;
            for word in value.split_whitespace() {
                if let Some(found) = value::number(word) {
                    if grow.is_none() {
                        grow = Some(found);
                    } else if shrink.is_none() {
                        shrink = Some(found);
                    } else {
                        return 1;
                    }
                } else if basis.is_none() {
                    basis = Some(word);
                } else {
                    return 1;
                }
            }
            (
                grow.unwrap_or("1"),
                shrink.unwrap_or("1"),
                basis.unwrap_or("0"),
            )
        };
        add(PropertyId::FlexGrow, grow, 0);
        add(PropertyId::FlexShrink, shrink, 1);
        add(PropertyId::FlexBasis, basis, 2);
        return 0;
    }

    if name.eq_ignore_ascii_case("flex-flow") {
        // `flex-flow` names a direction and a wrap in either order; each part
        // must be readable before either is added.
        let mut direction = None;
        let mut wrap = None;
        for word in value.split_whitespace() {
            if let Some(found) = value::flex_direction(word) {
                if direction.replace(found).is_some() {
                    return 1;
                }
            } else if let Some(found) = value::flex_wrap(word) {
                if wrap.replace(found).is_some() {
                    return 1;
                }
            } else {
                return 1;
            }
        }
        if direction.is_none() && wrap.is_none() {
            return 1;
        }
        if let Some(found) = direction {
            add(PropertyId::FlexDirection, found, 0);
        }
        if let Some(found) = wrap {
            add(PropertyId::FlexWrap, found, 1);
        }
        return 0;
    }

    if name.eq_ignore_ascii_case("gap") {
        // `gap` is `row-gap` then `column-gap`; one value gives both.
        let mut words = value.split_whitespace();
        let (Some(row), column) = (words.next(), words.next()) else {
            return 1;
        };
        if words.next().is_some() {
            return 1;
        }
        add(PropertyId::RowGap, row, 0);
        add(PropertyId::ColumnGap, column.unwrap_or(row), 1);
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

    if let Some(property) = text_property(name) {
        let Some(value) = text_value(property, value) else {
            // The property is known, so an unreadable value is dropped without
            // counting it as an unknown property.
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

/// Returns the text property that a declaration names.
fn text_property(name: &str) -> Option<PropertyId> {
    if name.eq_ignore_ascii_case("line-height") {
        Some(PropertyId::LineHeight)
    } else if name.eq_ignore_ascii_case("letter-spacing") {
        Some(PropertyId::LetterSpacing)
    } else if name.eq_ignore_ascii_case("word-spacing") {
        Some(PropertyId::WordSpacing)
    } else if name.eq_ignore_ascii_case("white-space") {
        Some(PropertyId::WhiteSpace)
    } else if name.eq_ignore_ascii_case("text-align") {
        Some(PropertyId::TextAlign)
    } else if name.eq_ignore_ascii_case("text-indent") {
        Some(PropertyId::TextIndent)
    } else if name.eq_ignore_ascii_case("text-decoration-line") {
        Some(PropertyId::TextDecorationLine)
    } else if name.eq_ignore_ascii_case("text-decoration-color") {
        Some(PropertyId::TextDecorationColor)
    } else if name.eq_ignore_ascii_case("text-decoration-style") {
        Some(PropertyId::TextDecorationStyle)
    } else if name.eq_ignore_ascii_case("text-decoration-thickness") {
        Some(PropertyId::TextDecorationThickness)
    } else if name.eq_ignore_ascii_case("text-shadow") {
        Some(PropertyId::TextShadow)
    } else if name.eq_ignore_ascii_case("outline-width") {
        Some(PropertyId::OutlineWidth)
    } else if name.eq_ignore_ascii_case("outline-style") {
        Some(PropertyId::OutlineStyle)
    } else if name.eq_ignore_ascii_case("outline-color") {
        Some(PropertyId::OutlineColor)
    } else if name.eq_ignore_ascii_case("outline-offset") {
        Some(PropertyId::OutlineOffset)
    } else if name.eq_ignore_ascii_case("box-shadow") {
        Some(PropertyId::BoxShadow)
    } else if name.eq_ignore_ascii_case("overflow-wrap") {
        Some(PropertyId::OverflowWrap)
    } else if name.eq_ignore_ascii_case("word-break") {
        Some(PropertyId::WordBreak)
    } else if name.eq_ignore_ascii_case("text-underline-offset") {
        Some(PropertyId::TextUnderlineOffset)
    } else if name.eq_ignore_ascii_case("text-decoration-inset") {
        Some(PropertyId::TextDecorationInset)
    } else if name.eq_ignore_ascii_case("tab-size") {
        Some(PropertyId::TabSize)
    } else if name.eq_ignore_ascii_case("text-align-last") {
        Some(PropertyId::TextAlignLast)
    } else if name.eq_ignore_ascii_case("background-repeat") {
        Some(PropertyId::BackgroundRepeat)
    } else if name.eq_ignore_ascii_case("background-position") {
        Some(PropertyId::BackgroundPosition)
    } else if name.eq_ignore_ascii_case("background-size") {
        Some(PropertyId::BackgroundSize)
    } else if name.eq_ignore_ascii_case("background-clip") {
        Some(PropertyId::BackgroundClip)
    } else if name.eq_ignore_ascii_case("text-box-trim") {
        Some(PropertyId::TextBoxTrim)
    } else if name.eq_ignore_ascii_case("offset-path") {
        Some(PropertyId::OffsetPath)
    } else if name.eq_ignore_ascii_case("offset-distance") {
        Some(PropertyId::OffsetDistance)
    } else if name.eq_ignore_ascii_case("offset-rotate") {
        Some(PropertyId::OffsetRotate)
    } else if name.eq_ignore_ascii_case("corner-shape") {
        Some(PropertyId::CornerShape)
    } else if name.eq_ignore_ascii_case("flex-wrap") {
        Some(PropertyId::FlexWrap)
    } else if name.eq_ignore_ascii_case("align-content") {
        Some(PropertyId::AlignContent)
    } else if name.eq_ignore_ascii_case("clear") {
        Some(PropertyId::Clear)
    } else if name.eq_ignore_ascii_case("direction") {
        Some(PropertyId::Direction)
    } else {
        None
    }
}

/// Reads the value of one text property, in the forms the text pass resolves.
fn text_value(property: PropertyId, value: &str) -> Option<&str> {
    match property {
        PropertyId::LineHeight => shorthand::line_height(value),
        PropertyId::LetterSpacing | PropertyId::WordSpacing => shorthand::spacing(value),
        PropertyId::WhiteSpace => shorthand::white_space(value),
        PropertyId::TextAlign => shorthand::text_align(value),
        PropertyId::TextDecorationLine => value::decoration_line(value),
        PropertyId::TextDecorationStyle => value::decoration_style(value),
        PropertyId::OutlineStyle => value::outline_style(value),
        PropertyId::OverflowWrap => value::overflow_wrap(value),
        PropertyId::WordBreak => value::word_break(value),
        PropertyId::TextUnderlineOffset => value::text_underline_offset(value),
        PropertyId::TextDecorationInset => value::text_decoration_inset(value),
        PropertyId::TabSize => value::tab_size(value),
        PropertyId::TextAlignLast => value::text_align_last(value),
        PropertyId::BackgroundRepeat => value::background_repeat(value),
        PropertyId::BackgroundPosition => value::background_position(value),
        PropertyId::BackgroundSize => value::background_size(value),
        PropertyId::BackgroundClip => value::background_clip(value),
        PropertyId::TextBoxTrim => value::text_box_trim(value),
        PropertyId::OffsetPath => value::offset_path(value),
        PropertyId::OffsetDistance => value::offset_distance(value),
        PropertyId::OffsetRotate => value::offset_rotate(value),
        PropertyId::CornerShape => value::corner_shape(value),
        // These keep their declared text: layout resolves the lengths, the
        // colors and the shadow list, and `currentcolor` stays as written.
        PropertyId::TextIndent
        | PropertyId::TextDecorationColor
        | PropertyId::TextDecorationThickness
        | PropertyId::TextShadow
        | PropertyId::OutlineWidth
        | PropertyId::OutlineColor
        | PropertyId::OutlineOffset
        | PropertyId::BoxShadow => Some(value),
        _ => None,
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
        PropertyId::FlexWrap => value::flex_wrap(value),
        PropertyId::AlignContent => value::align_content(value),
        PropertyId::Clear => value::clear(value),
        PropertyId::Direction => value::direction(value),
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
    let parts = value::border(value);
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

/// Adds the three parts of a gap rule: width, style and color.
fn push_rule<'a>(add: &mut impl FnMut(PropertyId, &'a str, usize), value: &'a str) {
    let parts = value::border(value);
    add(
        PropertyId::RuleWidth,
        parts.width.unwrap_or(PropertyId::RuleWidth.initial()),
        0,
    );
    add(
        PropertyId::RuleStyle,
        parts.style.unwrap_or(PropertyId::RuleStyle.initial()),
        1,
    );
    add(
        PropertyId::RuleColor,
        parts.color.unwrap_or(PropertyId::RuleColor.initial()),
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
