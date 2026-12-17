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
use crate::variables::{self, CustomMap};
use std::borrow::Cow;
use zip_css::{Declaration, Specificity};
use zip_dom::NodeId;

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
        if text.eq_ignore_ascii_case("vertical-rl")
            || text.eq_ignore_ascii_case("sideways-rl")
        {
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

/// Adds one declaration, resolving its `var()` references and expanding the
/// shorthands this crate knows.
fn push<'a>(
    out: &mut Vec<Candidate<'a>>,
    declaration: &RawDeclaration<'a>,
    custom: &CustomMap<'a>,
    facts: &DomFacts<'a>,
    node: NodeId,
    writing: LogicalWriting,
) -> usize {
    let important = declaration.important;
    let weight = declaration.weight;
    let index = declaration.index;
    let name = declaration.name;
    let resolved = match variables::resolve_value(declaration.value, custom) {
        Some(value) => value,
        None => Cow::Borrowed("unset"),
    };
    let substituted = matches!(resolved, Cow::Owned(_));
    let resolved: Cow<'a, str> = match resolved {
        Cow::Borrowed(text) => match resolve_attr(text, facts, node) {
            AttrText::Kept => Cow::Borrowed(text),
            AttrText::Value(found) => Cow::Borrowed(found),
            // The declaration is known but its `attr()` cannot be read, so it is
            // dropped like any unreadable value.
            AttrText::Invalid => return 0,
        },
        Cow::Owned(text) => Cow::Owned(text),
    };
    let trimmed = resolved.trim();
    let wide_keyword = ["inherit", "initial", "unset", "revert"]
        .iter()
        .any(|keyword| trimmed.eq_ignore_ascii_case(keyword));
    let resolved = if substituted && is_color_property(name) && !wide_keyword && !is_color(trimmed)
    {
        Cow::Borrowed("unset")
    } else {
        resolved
    };
    match resolved {
        Cow::Borrowed(value) => {
            let mut add = |property: PropertyId, value: &'a str, offset: usize| {
                out.push(Candidate {
                    important,
                    weight,
                    index: index * 8 + offset,
                    property,
                    value: Cow::Borrowed(value),
                });
            };
            expand_properties(name, value, writing, &mut add)
        }
        Cow::Owned(text) => {
            let mut add = |property: PropertyId, value: &str, offset: usize| {
                out.push(Candidate {
                    important,
                    weight,
                    index: index * 8 + offset,
                    property,
                    value: Cow::Owned(value.to_owned()),
                });
            };
            expand_properties(name, &text, writing, &mut add)
        }
    }
}

/// Reports whether a property takes a single color value.
fn is_color_property(name: &str) -> bool {
    [
        "color",
        "-webkit-text-fill-color",
        "background-color",
        "outline-color",
        "text-decoration-color",
        "border-color",
        "border-top-color",
        "border-right-color",
        "border-bottom-color",
        "border-left-color",
        "border-block-color",
        "border-inline-color",
        "column-rule-color",
        "row-rule-color",
        "rule-color",
        "fill",
        "stroke",
        "caret-color",
        "accent-color",
        "flood-color",
        "lighting-color",
        "stop-color",
    ]
    .iter()
    .any(|property| name.eq_ignore_ascii_case(property))
}

/// Expands one declaration into the longhands of `out`.
fn expand_properties<'v>(
    name: &str,
    value: &'v str,
    writing: LogicalWriting,
    mut add: impl FnMut(PropertyId, &'v str, usize),
) -> usize {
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
        let layers = value::background_layers(value);
        let parts = layers.first().copied().unwrap_or_default();
        let second = layers.get(1).copied().unwrap_or_default();
        let named = parts.color.is_some()
            || parts.image.is_some()
            || parts.repeat.is_some()
            || parts.position.is_some()
            || parts.size.is_some()
            || parts.clip.is_some()
            || second.image.is_some();
        let all_none = value.split(',').all(|layer| {
            let layer = layer.trim();
            layer.is_empty() || layer.eq_ignore_ascii_case("none")
        });
        if !named && !all_none {
            // A value that names no part the reader knows is not a background:
            // it must not reset anything.
            return 0;
        }
        // A part the value omits resets, as the shorthand does: `background:
        // none` clears the color, and `background: red` clears the image.
        add(
            PropertyId::BackgroundColor,
            parts.color.unwrap_or(PropertyId::BackgroundColor.initial()),
            0,
        );
        add(
            PropertyId::BackgroundImage,
            parts.image.unwrap_or(PropertyId::BackgroundImage.initial()),
            1,
        );
        // A layer names its repeat, its position, its size after the `/`, and
        // its clip area. A part the value omits resets, as the shorthand does.
        let longhands = [
            (PropertyId::BackgroundRepeat, parts.repeat),
            (PropertyId::BackgroundPosition, parts.position),
            (PropertyId::BackgroundSize, parts.size),
            (PropertyId::BackgroundClip, parts.clip),
            (PropertyId::BackgroundImage2, second.image),
            (PropertyId::BackgroundRepeat2, second.repeat),
            (PropertyId::BackgroundPosition2, second.position),
            (PropertyId::BackgroundSize2, second.size),
            (PropertyId::BackgroundClip2, second.clip),
        ];
        for (offset, (property, part)) in longhands.into_iter().enumerate() {
            add(property, part.unwrap_or(property.initial()), offset + 2);
        }
        return 0;
    }

    if name.eq_ignore_ascii_case("font") {
        // The simple form `[style] [weight] size[/line-height] family` fills
        // the font longhands the crate keeps.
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
            if let Some(family) = parts.family {
                add(PropertyId::FontFamily, family, 4);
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
        // slot means, so only `border-top` sets it. The left and right sides
        // keep their own width and style for hanging punctuation.
        if name.eq_ignore_ascii_case("border-top") {
            push_border(&mut add, value);
        } else if name.eq_ignore_ascii_case("border-left") {
            push_side(
                &mut add,
                value,
                PropertyId::BorderLeftWidth,
                PropertyId::BorderLeftStyle,
                PropertyId::BorderLeftColor,
            );
        } else if name.eq_ignore_ascii_case("border-bottom") {
            push_side(
                &mut add,
                value,
                PropertyId::BorderBottomWidth,
                PropertyId::BorderBottomStyle,
                PropertyId::BorderBottomColor,
            );
        } else if name.eq_ignore_ascii_case("border-right") {
            push_side(
                &mut add,
                value,
                PropertyId::BorderRightWidth,
                PropertyId::BorderRightStyle,
                PropertyId::BorderColor,
            );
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

    if name.eq_ignore_ascii_case("overflow") {
        let Some((across, down)) = shorthand::overflow_axes(value) else {
            return 1;
        };
        add(PropertyId::Overflow, across, 0);
        add(PropertyId::OverflowY, down, 1);
        return 0;
    }

    if name.eq_ignore_ascii_case("overflow-x") || name.eq_ignore_ascii_case("overflow-y") {
        let Some(value) = shorthand::overflow(value) else {
            return 1;
        };
        let property = if name.eq_ignore_ascii_case("overflow-x") {
            PropertyId::Overflow
        } else {
            PropertyId::OverflowY
        };
        add(property, value, 0);
        return 0;
    }

    if name.eq_ignore_ascii_case("rule-break")
        || name.eq_ignore_ascii_case("row-rule-break")
        || name.eq_ignore_ascii_case("column-rule-break")
    {
        let value = value.trim();
        let valid = value.eq_ignore_ascii_case("normal")
            || value.eq_ignore_ascii_case("intersection")
            || value.eq_ignore_ascii_case("none");
        if !valid {
            return 1;
        }
        if name.eq_ignore_ascii_case("rule-break") {
            add(PropertyId::RuleBreak, value, 0);
        } else if name.eq_ignore_ascii_case("row-rule-break") {
            add(PropertyId::RowRuleBreak, value, 0);
        } else {
            add(PropertyId::ColumnRuleBreak, value, 0);
        }
        return 0;
    }

    if name.eq_ignore_ascii_case("rule-inset")
        || name.eq_ignore_ascii_case("row-rule-inset")
        || name.eq_ignore_ascii_case("column-rule-inset")
    {
        let parts: Vec<&str> = value.split_whitespace().collect();
        if parts.is_empty() || parts.len() > 4 {
            return 1;
        }
        let (cap_start, cap_end, junction_start, junction_end) = match parts.as_slice() {
            [all] => (*all, *all, *all, *all),
            [block, inline] => (*block, *block, *inline, *inline),
            [first, second, third] => (*first, *second, *third, *second),
            [a, b, c, d] => (*a, *b, *c, *d),
            _ => return 1,
        };
        let mut offset = 0;
        if name.eq_ignore_ascii_case("rule-inset") || name.eq_ignore_ascii_case("row-rule-inset") {
            add(PropertyId::RowRuleInsetCapStart, cap_start, offset);
            add(PropertyId::RowRuleInsetCapEnd, cap_end, offset + 1);
            add(
                PropertyId::RowRuleInsetJunctionStart,
                junction_start,
                offset + 2,
            );
            add(
                PropertyId::RowRuleInsetJunctionEnd,
                junction_end,
                offset + 3,
            );
            offset += 4;
        }
        if name.eq_ignore_ascii_case("rule-inset") || name.eq_ignore_ascii_case("column-rule-inset")
        {
            add(PropertyId::ColumnRuleInsetCapStart, cap_start, offset);
            add(PropertyId::ColumnRuleInsetCapEnd, cap_end, offset + 1);
            add(
                PropertyId::ColumnRuleInsetJunctionStart,
                junction_start,
                offset + 2,
            );
            add(
                PropertyId::ColumnRuleInsetJunctionEnd,
                junction_end,
                offset + 3,
            );
        }
        return 0;
    }

    if name.eq_ignore_ascii_case("row-rule")
        || name.eq_ignore_ascii_case("column-rule")
        || name.eq_ignore_ascii_case("rule")
    {
        // A gap rule names a width, a style and a color. Row and column rules
        // keep separate slots; `rule` writes both axes.
        if name.eq_ignore_ascii_case("row-rule") || name.eq_ignore_ascii_case("rule") {
            push_rule(
                &mut add,
                value,
                PropertyId::RowRuleWidth,
                PropertyId::RowRuleStyle,
                PropertyId::RowRuleColor,
            );
        }
        if name.eq_ignore_ascii_case("column-rule") || name.eq_ignore_ascii_case("rule") {
            push_rule(
                &mut add,
                value,
                PropertyId::ColumnRuleWidth,
                PropertyId::ColumnRuleStyle,
                PropertyId::ColumnRuleColor,
            );
        }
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
        // A part the value omits resets, as the shorthand does.
        add(
            PropertyId::FlexDirection,
            direction.unwrap_or(PropertyId::FlexDirection.initial()),
            0,
        );
        add(
            PropertyId::FlexWrap,
            wrap.unwrap_or(PropertyId::FlexWrap.initial()),
            1,
        );
        return 0;
    }

    if name.eq_ignore_ascii_case("columns") {
        // `columns` names a column count and a column width, in either order.
        // `auto` leaves the matching longhand at its initial value.
        let mut count = "auto";
        let mut width = "auto";
        let mut valid = true;
        let mut seen = 0;
        for word in value.split_whitespace() {
            seen += 1;
            if word.eq_ignore_ascii_case("auto") {
                continue;
            }
            if word.chars().all(|ch| ch.is_ascii_digit()) {
                count = word;
            } else if is_length(word) {
                width = word;
            } else {
                valid = false;
            }
        }
        if !valid || seen == 0 || seen > 2 {
            return 1;
        }
        add(PropertyId::ColumnCount, count, 0);
        add(PropertyId::ColumnWidth, width, 1);
        return 0;
    }

    if name.eq_ignore_ascii_case("grid-row-gap") {
        // The old name of `row-gap`.
        add(PropertyId::RowGap, value, 0);
        return 0;
    }

    if name.eq_ignore_ascii_case("grid-column-gap") {
        // The old name of `column-gap`.
        add(PropertyId::ColumnGap, value, 0);
        return 0;
    }

    if name.eq_ignore_ascii_case("gap") || name.eq_ignore_ascii_case("grid-gap") {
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

    if name.eq_ignore_ascii_case("grid-column") || name.eq_ignore_ascii_case("grid-row") {
        // `grid-column` and `grid-row` name a start line and an end line,
        // separated by a slash. An omitted end is `auto`.
        let Some(parts) = slash_parts(value) else {
            return 1;
        };
        if parts.is_empty() || parts.len() > 2 {
            return 1;
        }
        let start = parts.first().copied().unwrap_or("auto").trim();
        // A missing end line takes the start name when that name is a custom
        // identifier, as the shorthand rule says.
        let end = match parts.get(1) {
            Some(end) => end.trim(),
            None if is_grid_ident(start) => start,
            None => "auto",
        };
        let (start_property, end_property) = if name.eq_ignore_ascii_case("grid-column") {
            (PropertyId::GridColumnStart, PropertyId::GridColumnEnd)
        } else {
            (PropertyId::GridRowStart, PropertyId::GridRowEnd)
        };
        add(start_property, start, 0);
        add(end_property, end, 1);
        return 0;
    }

    if name.eq_ignore_ascii_case("grid-area") {
        // `grid-area` names a row start, a column start, a row end and a
        // column end, separated by slashes. An omitted part is `auto`.
        let Some(parts) = slash_parts(value) else {
            return 1;
        };
        if parts.is_empty() || parts.len() > 4 {
            return 1;
        }
        let row_start = parts.first().map_or("auto", |part| part.trim());
        let col_start = match parts.get(1) {
            Some(part) => part.trim(),
            None if is_grid_ident(row_start) => row_start,
            None => "auto",
        };
        let row_end = match parts.get(2) {
            Some(part) => part.trim(),
            None if is_grid_ident(row_start) => row_start,
            None => "auto",
        };
        let col_end = match parts.get(3) {
            Some(part) => part.trim(),
            None if is_grid_ident(col_start) => col_start,
            None => "auto",
        };
        add(PropertyId::GridRowStart, row_start, 0);
        add(PropertyId::GridColumnStart, col_start, 1);
        add(PropertyId::GridRowEnd, row_end, 2);
        add(PropertyId::GridColumnEnd, col_end, 3);
        return 0;
    }

    if name.eq_ignore_ascii_case("place-items")
        || name.eq_ignore_ascii_case("place-self")
        || name.eq_ignore_ascii_case("place-content")
    {
        // `place-*` sets an align value and a justify value; one value gives
        // both.
        let mut words = value.split_whitespace();
        let (Some(align), justify) = (words.next(), words.next()) else {
            return 1;
        };
        if words.next().is_some() {
            return 1;
        }
        let (align_property, justify_property) = if name.eq_ignore_ascii_case("place-items") {
            (PropertyId::AlignItems, PropertyId::JustifyItems)
        } else if name.eq_ignore_ascii_case("place-self") {
            (PropertyId::AlignSelf, PropertyId::JustifySelf)
        } else {
            (PropertyId::AlignContent, PropertyId::JustifyContent)
        };
        add(align_property, align, 0);
        add(justify_property, justify.unwrap_or(align), 1);
        return 0;
    }

    if name.eq_ignore_ascii_case("grid-template") {
        // The simple form names rows then columns, separated by a slash. A
        // template with area strings is left out.
        if value.trim().eq_ignore_ascii_case("none") {
            add(PropertyId::GridTemplateRows, "none", 0);
            add(PropertyId::GridTemplateColumns, "none", 1);
            add(PropertyId::GridTemplateAreas, "none", 2);
            return 0;
        }
        if value.contains('"') || value.contains('\'') {
            return 0;
        }
        let Some(parts) = slash_parts(value) else {
            return 1;
        };
        if parts.len() != 2 {
            return 1;
        }
        add(PropertyId::GridTemplateRows, parts[0].trim(), 0);
        add(PropertyId::GridTemplateColumns, parts[1].trim(), 1);
        add(PropertyId::GridTemplateAreas, "none", 2);
        return 0;
    }

    if name.eq_ignore_ascii_case("grid") {
        // The simple form of `grid` matches `grid-template`.
        if value.trim().eq_ignore_ascii_case("none") {
            add(PropertyId::GridTemplateRows, "none", 0);
            add(PropertyId::GridTemplateColumns, "none", 1);
            add(PropertyId::GridTemplateAreas, "none", 2);
            add(PropertyId::GridAutoFlow, "row", 3);
            add(PropertyId::GridAutoRows, "auto", 4);
            add(PropertyId::GridAutoColumns, "auto", 5);
            return 0;
        }
        if value.contains('"') || value.contains('\'') || value.contains("auto-flow") {
            return 0;
        }
        let Some(parts) = slash_parts(value) else {
            return 1;
        };
        if parts.len() != 2 {
            return 1;
        }
        add(PropertyId::GridTemplateRows, parts[0].trim(), 0);
        add(PropertyId::GridTemplateColumns, parts[1].trim(), 1);
        add(PropertyId::GridTemplateAreas, "none", 2);
        add(PropertyId::GridAutoFlow, "row", 3);
        add(PropertyId::GridAutoRows, "auto", 4);
        add(PropertyId::GridAutoColumns, "auto", 5);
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

    let logical = match writing {
        LogicalWriting::Horizontal => [
            ("inline-size", PropertyId::Width),
            ("block-size", PropertyId::Height),
            ("min-inline-size", PropertyId::MinWidth),
            ("min-block-size", PropertyId::MinHeight),
            ("max-inline-size", PropertyId::MaxWidth),
            ("max-block-size", PropertyId::MaxHeight),
            ("margin-inline-start", PropertyId::MarginLeft),
            ("margin-inline-end", PropertyId::MarginRight),
            ("margin-block-start", PropertyId::MarginTop),
            ("margin-block-end", PropertyId::MarginBottom),
            ("padding-inline-start", PropertyId::PaddingLeft),
            ("padding-inline-end", PropertyId::PaddingRight),
            ("padding-block-start", PropertyId::PaddingTop),
            ("padding-block-end", PropertyId::PaddingBottom),
            ("inset-inline-start", PropertyId::Left),
            ("inset-inline-end", PropertyId::Right),
            ("inset-block-start", PropertyId::Top),
            ("inset-block-end", PropertyId::Bottom),
        ],
        LogicalWriting::VerticalRl => [
            ("inline-size", PropertyId::Height),
            ("block-size", PropertyId::Width),
            ("min-inline-size", PropertyId::MinHeight),
            ("min-block-size", PropertyId::MinWidth),
            ("max-inline-size", PropertyId::MaxHeight),
            ("max-block-size", PropertyId::MaxWidth),
            ("margin-inline-start", PropertyId::MarginTop),
            ("margin-inline-end", PropertyId::MarginBottom),
            ("margin-block-start", PropertyId::MarginRight),
            ("margin-block-end", PropertyId::MarginLeft),
            ("padding-inline-start", PropertyId::PaddingTop),
            ("padding-inline-end", PropertyId::PaddingBottom),
            ("padding-block-start", PropertyId::PaddingRight),
            ("padding-block-end", PropertyId::PaddingLeft),
            ("inset-inline-start", PropertyId::Top),
            ("inset-inline-end", PropertyId::Bottom),
            ("inset-block-start", PropertyId::Right),
            ("inset-block-end", PropertyId::Left),
        ],
        LogicalWriting::VerticalLr => [
            ("inline-size", PropertyId::Height),
            ("block-size", PropertyId::Width),
            ("min-inline-size", PropertyId::MinHeight),
            ("min-block-size", PropertyId::MinWidth),
            ("max-inline-size", PropertyId::MaxHeight),
            ("max-block-size", PropertyId::MaxWidth),
            ("margin-inline-start", PropertyId::MarginTop),
            ("margin-inline-end", PropertyId::MarginBottom),
            ("margin-block-start", PropertyId::MarginLeft),
            ("margin-block-end", PropertyId::MarginRight),
            ("padding-inline-start", PropertyId::PaddingTop),
            ("padding-inline-end", PropertyId::PaddingBottom),
            ("padding-block-start", PropertyId::PaddingLeft),
            ("padding-block-end", PropertyId::PaddingRight),
            ("inset-inline-start", PropertyId::Top),
            ("inset-inline-end", PropertyId::Bottom),
            ("inset-block-start", PropertyId::Left),
            ("inset-block-end", PropertyId::Right),
        ],
    };
    if let Some((_, property)) = logical
        .iter()
        .find(|(logical, _)| name.eq_ignore_ascii_case(logical))
    {
        let value = value.trim();
        if !value.is_empty() {
            add(*property, value, 0);
        }
        return 0;
    }

    if name.eq_ignore_ascii_case("-webkit-text-fill-color") {
        add(PropertyId::Color, value, 0);
        return 0;
    }

    if name.eq_ignore_ascii_case("aspect-ratio") {
        if let Some(value) = value::aspect_ratio(value) {
            add(PropertyId::AspectRatio, value, 0);
        }
        return 0;
    }

    if name.eq_ignore_ascii_case("box-sizing") {
        // A value the reader does not know is dropped, so layout never sees a
        // box model it cannot honour.
        let Some(value) = value::box_sizing(value) else {
            return 0;
        };
        add(PropertyId::BoxSizing, value, 0);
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
    } else if name.eq_ignore_ascii_case("overflow-wrap") || name.eq_ignore_ascii_case("word-wrap") {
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
    } else if name.eq_ignore_ascii_case("text-wrap") {
        Some(PropertyId::TextWrap)
    } else if name.eq_ignore_ascii_case("unicode-bidi") {
        Some(PropertyId::UnicodeBidi)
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
        PropertyId::TextWrap => value::text_wrap(value),
        PropertyId::UnicodeBidi => value::unicode_bidi(value),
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
        PropertyId::Overflow | PropertyId::OverflowY => shorthand::overflow(value),
        PropertyId::FlexWrap => value::flex_wrap_longhand(value),
        PropertyId::AlignContent => value::align_content(value),
        PropertyId::Clear => value::clear(value),
        PropertyId::Direction => value::direction(value),
        _ => None,
    }
}

/// Reports whether a grid line value is a custom identifier, such as an area
/// name.
fn is_grid_ident(text: &str) -> bool {
    let text = text.trim();
    !text.is_empty()
        && !text.eq_ignore_ascii_case("auto")
        && !text.eq_ignore_ascii_case("span")
        && !text.chars().any(char::is_whitespace)
        && text.chars().next().is_some_and(|character| {
            character.is_ascii_alphabetic() || character == '_' || character == '-'
        })
}

/// Splits a value on its top-level slashes.
///
/// A slash inside parentheses or quotes does not split, so a `calc()` or a
/// quoted area string stays whole. Returns `None` when a parenthesis or quote
/// is not closed.
fn slash_parts(value: &str) -> Option<Vec<&str>> {
    let mut parts = Vec::new();
    let mut start = 0;
    let mut depth = 0_i32;
    let mut quote: Option<char> = None;
    for (index, character) in value.char_indices() {
        if let Some(open) = quote {
            if character == open {
                quote = None;
            }
            continue;
        }
        match character {
            '\'' | '"' => quote = Some(character),
            '(' => depth += 1,
            ')' => {
                depth -= 1;
                if depth < 0 {
                    return None;
                }
            }
            '/' if depth == 0 => {
                parts.push(value.get(start..index)?);
                start = index + 1;
            }
            _ => {}
        }
    }
    if depth != 0 || quote.is_some() {
        return None;
    }
    parts.push(value.get(start..)?);
    Some(parts)
}

/// The four shorthands that name one side of the border box.
const BORDER_SIDES: [&str; 4] = ["border-top", "border-right", "border-bottom", "border-left"];

/// Adds the three longhands of a `border` or `border-top` shorthand.
///
/// The parts come in any order: one width, one style and one color. A part the
/// value omits takes its initial value, as CSS resets it.
fn push_border<'a>(add: &mut impl FnMut(PropertyId, &'a str, usize), value: &'a str) {
    let parts = value::border(value);
    add(PropertyId::BorderWidth, parts.width.unwrap_or("medium"), 0);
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

/// Adds the width and style of one side of a border shorthand.
fn push_side<'a>(
    add: &mut impl FnMut(PropertyId, &'a str, usize),
    value: &'a str,
    width: PropertyId,
    style: PropertyId,
    color: PropertyId,
) {
    let parts = value::border(value);
    add(width, parts.width.unwrap_or(width.initial()), 0);
    add(style, parts.style.unwrap_or(style.initial()), 1);
    add(color, parts.color.unwrap_or(color.initial()), 2);
}

/// Adds the three parts of a gap rule: width, style and color.
fn push_rule<'a>(
    add: &mut impl FnMut(PropertyId, &'a str, usize),
    value: &'a str,
    width: PropertyId,
    style: PropertyId,
    color: PropertyId,
) {
    let parts = value::border(value);
    add(width, parts.width.unwrap_or(width.initial()), 0);
    add(style, parts.style.unwrap_or(style.initial()), 1);
    add(color, parts.color.unwrap_or(color.initial()), 2);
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

/// The text an `attr()` declaration resolves to.
enum AttrText<'a> {
    /// The declaration has no `attr()` at its top: keep it as written.
    Kept,
    /// The declaration resolved to text borrowed from the element or the sheet.
    Value(&'a str),
    /// The `attr()` cannot be read: the declaration is dropped.
    Invalid,
}

/// Resolves a declaration whose whole value is `attr(...)` or `max(attr(...))`.
///
/// The attribute value borrows the document and a fallback borrows the sheet,
/// so both live as long as the computed style. An `attr()` buried in a larger
/// expression is not rewritten: a computed style borrows its text and cannot
/// own the new string that a rewrite would need.
fn resolve_attr<'a>(value: &'a str, facts: &DomFacts<'a>, node: NodeId) -> AttrText<'a> {
    let value = value.trim();
    let inner = if let Some(inner) = strip_call(value, "attr") {
        inner
    } else if let Some(outer) = strip_call(value, "max") {
        // `max(attr(...))` with one argument is that argument.
        let outer = outer.trim();
        if split_top_comma(outer).is_none_or(|(_, tail)| tail.is_some()) {
            return AttrText::Kept;
        }
        match strip_call(outer, "attr") {
            Some(inner) => inner,
            None => return AttrText::Kept,
        }
    } else {
        return AttrText::Kept;
    };
    match cast_attr(inner, facts, node) {
        Some(text) => AttrText::Value(text),
        None => AttrText::Invalid,
    }
}

/// Resolves the inside of `attr()`: the cast of the attribute and its fallback.
fn cast_attr<'a>(inner: &'a str, facts: &DomFacts<'a>, node: NodeId) -> Option<&'a str> {
    let (head, fallback) = split_top_comma(inner)?;
    let head = head.trim();
    let name_end = head.find(char::is_whitespace).unwrap_or(head.len());
    let name = head.get(..name_end)?;
    if name.is_empty() {
        return None;
    }
    let kind = strip_call(head.get(name_end..)?.trim(), "type")?.trim();
    let kind = kind.strip_prefix('<')?.strip_suffix('>')?.trim();
    let attribute = facts.attribute_value(node, name).map(str::trim);
    let valid = attribute.is_some_and(|text| {
        if kind.eq_ignore_ascii_case("length") {
            is_length(text)
        } else if kind.eq_ignore_ascii_case("color") {
            is_color(text)
        } else {
            false
        }
    });
    match (valid, fallback.map(str::trim)) {
        (true, _) => attribute,
        (false, Some(text)) if !text.is_empty() => Some(text),
        _ => None,
    }
}

/// Splits a call `function(...)` into its arguments, when the parentheses
/// match.
fn strip_call<'a>(text: &'a str, function: &str) -> Option<&'a str> {
    let text = text.trim();
    if !text
        .get(..function.len())
        .is_some_and(|head| head.eq_ignore_ascii_case(function))
    {
        return None;
    }
    let inner = text.get(function.len()..)?.trim_start().strip_prefix('(')?;
    let inner = inner.strip_suffix(')')?;
    let mut depth = 1_i32;
    for character in inner.chars() {
        match character {
            '(' => depth += 1,
            ')' => {
                depth -= 1;
                if depth == 0 {
                    return None;
                }
            }
            _ => {}
        }
    }
    (depth == 1).then_some(inner)
}

/// Splits text on the first comma outside parentheses.
fn split_top_comma(text: &str) -> Option<(&str, Option<&str>)> {
    let mut depth = 0_i32;
    for (index, character) in text.char_indices() {
        match character {
            '(' => depth += 1,
            ')' => {
                if depth == 0 {
                    return None;
                }
                depth -= 1;
            }
            ',' if depth == 0 => {
                return Some((text.get(..index)?, text.get(index + 1..)));
            }
            _ => {}
        }
    }
    Some((text, None))
}

/// Reports whether a word is a length, as `attr(x type(<length>))` casts it.
fn is_length(text: &str) -> bool {
    let text = text.trim();
    if text == "0" {
        return true;
    }
    let digits = text.trim_start_matches(['+', '-']);
    let end = digits
        .find(|character: char| !character.is_ascii_digit() && character != '.')
        .unwrap_or(digits.len());
    if end == 0 {
        return false;
    }
    let unit = digits.get(end..).unwrap_or("");
    matches!(
        unit.to_ascii_lowercase().as_str(),
        "px" | "em"
            | "rem"
            | "ex"
            | "ch"
            | "in"
            | "cm"
            | "mm"
            | "pt"
            | "pc"
            | "q"
            | "vw"
            | "vh"
            | "vmin"
            | "vmax"
            | "%"
    )
}

/// Reports whether a word is a color, as `attr(x type(<color>))` casts it.
///
/// Hexadecimal colors, the `rgb()` and `hsl()` functions and the named colors
/// count; a value the reader does not know falls back.
fn is_color(text: &str) -> bool {
    let text = text.trim();
    if let Some(hex) = text.strip_prefix('#') {
        return matches!(hex.len(), 3 | 4 | 6 | 8)
            && hex.chars().all(|character| character.is_ascii_hexdigit());
    }
    if let Some(open) = text.find('(') {
        let name = text.get(..open).unwrap_or("").trim();
        return text.ends_with(')')
            && ["rgb", "rgba", "hsl", "hsla"]
                .iter()
                .any(|function| name.eq_ignore_ascii_case(function));
    }
    COLOR_NAMES
        .split_whitespace()
        .any(|name| name.eq_ignore_ascii_case(text))
}

/// The named colors of CSS Color 4, plus `transparent` and `currentcolor`.
///
/// The list mirrors the table of `zip-layout::color`, which reads colors for
/// the painter; `zip-style` cannot depend on that crate.
const COLOR_NAMES: &str = "aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen transparent currentcolor";
