//! Reading of the flex properties of the container and of one item.

use crate::*;
use zip_style::{ComputedStyle, PropertyId};

/// Reports whether direction runs from right to left.
pub(crate) fn rtl(style: Option<&ComputedStyle<'_>>) -> bool {
    style.is_some_and(|style| {
        style
            .get(PropertyId::Direction)
            .trim()
            .eq_ignore_ascii_case("rtl")
    })
}

/// The axis the items follow.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Axis {
    /// Left to right.
    Row,
    /// Right to left.
    RowReverse,
    /// Top to bottom.
    Column,
    /// Bottom to top.
    ColumnReverse,
}

impl Axis {
    /// Reads `flex-direction`; an unknown value is `row`.
    pub(crate) fn read(style: Option<&ComputedStyle<'_>>) -> Self {
        let Some(style) = style else {
            return Self::Row;
        };
        let text = style.get(PropertyId::FlexDirection);
        if text.eq_ignore_ascii_case("row-reverse") {
            Self::RowReverse
        } else if text.eq_ignore_ascii_case("column") {
            Self::Column
        } else if text.eq_ignore_ascii_case("column-reverse") {
            Self::ColumnReverse
        } else {
            Self::Row
        }
    }

    /// True when the main axis is horizontal.
    pub(crate) fn is_row(self) -> bool {
        matches!(self, Self::Row | Self::RowReverse)
    }

    /// True when the items are placed in the reverse direction.
    pub(crate) fn reversed(self) -> bool {
        matches!(self, Self::RowReverse | Self::ColumnReverse)
    }
}

/// How `justify-content` places the items on the main axis.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Justify {
    /// Packed at the start.
    Start,
    /// Packed at the end.
    End,
    /// Packed in the middle.
    Center,
    /// Equal space between the items.
    Between,
    /// Equal space around each item.
    Around,
    /// Equal space around and between.
    Evenly,
}

/// Reads `justify-content`; `normal` packs at the start.
pub(crate) fn justify(style: Option<&ComputedStyle<'_>>) -> Justify {
    let Some(style) = style else {
        return Justify::Start;
    };
    let text = style.get(PropertyId::JustifyContent);
    if text.eq_ignore_ascii_case("flex-end") || text.eq_ignore_ascii_case("end") {
        Justify::End
    } else if text.eq_ignore_ascii_case("center") {
        Justify::Center
    } else if text.eq_ignore_ascii_case("space-between") {
        Justify::Between
    } else if text.eq_ignore_ascii_case("space-around") {
        Justify::Around
    } else if text.eq_ignore_ascii_case("space-evenly") {
        Justify::Evenly
    } else {
        Justify::Start
    }
}

/// Returns the offset of the first item and the space between two items.
pub(crate) fn share(justify: Justify, free: f32, count: usize) -> (f32, f32) {
    let gaps = count.saturating_sub(1) as f32;
    match justify {
        Justify::Start => (0.0, 0.0),
        Justify::End => (free, 0.0),
        Justify::Center => (free / 2.0, 0.0),
        Justify::Between => (0.0, if gaps > 0.0 { free / gaps } else { 0.0 }),
        Justify::Around => {
            let unit = free / count as f32;
            (unit / 2.0, unit)
        }
        Justify::Evenly => {
            let unit = free / (count + 1) as f32;
            (unit, unit)
        }
    }
}

/// How `align-items` places an item on the cross axis.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Align {
    /// At the start of the line.
    Start,
    /// In the middle of the line.
    Center,
    /// At the end of the line.
    End,
    /// Grown to the line.
    Stretch,
}

/// Reads `align-items`; `normal` and `stretch` grow the item.
pub(crate) fn align(style: Option<&ComputedStyle<'_>>) -> Align {
    let Some(style) = style else {
        return Align::Stretch;
    };
    read_align(style.get(PropertyId::AlignItems), Align::Stretch)
}

/// Reads `align-self` of one item; `auto` keeps the align of the container.
pub(crate) fn align_self(style: Option<&ComputedStyle<'_>>, container: Align) -> Align {
    let Some(style) = style else {
        return container;
    };
    read_align(style.get(PropertyId::AlignSelf), container)
}

/// Reads one align keyword, with `fallback` for a value it does not know.
fn read_align(text: &str, fallback: Align) -> Align {
    if text.eq_ignore_ascii_case("flex-start") || text.eq_ignore_ascii_case("start") {
        Align::Start
    } else if text.eq_ignore_ascii_case("center") {
        Align::Center
    } else if text.eq_ignore_ascii_case("flex-end") || text.eq_ignore_ascii_case("end") {
        Align::End
    } else if text.eq_ignore_ascii_case("normal") || text.eq_ignore_ascii_case("stretch") {
        Align::Stretch
    } else {
        fallback
    }
}

/// Reads one gap property: `normal` or a length.
pub(crate) fn gap(
    style: Option<&ComputedStyle<'_>>,
    horizontal: bool,
    width: f32,
    height: Option<f32>,
) -> f32 {
    let Some(style) = style else {
        return 0.0;
    };
    let property = if horizontal {
        PropertyId::ColumnGap
    } else {
        PropertyId::RowGap
    };
    let base = if horizontal {
        width
    } else {
        height.unwrap_or(0.0)
    };
    length(Some(style), property)
        .and_then(|length| length.resolve(base))
        .map_or(0.0, |value| value.max(0.0))
}

/// Reads a number, such as `flex-grow`.
pub(crate) fn number(style: Option<&ComputedStyle<'_>>, property: PropertyId) -> f32 {
    let Some(style) = style else {
        return 0.0;
    };
    style
        .get(property)
        .trim()
        .parse::<f32>()
        .ok()
        .filter(|value| value.is_finite() && *value > 0.0)
        .unwrap_or(0.0)
}

/// Returns the right margin of an item in CSS pixels.
pub(crate) fn right_margin(style: Option<&ComputedStyle<'_>>, base: f32) -> f32 {
    match length(style, PropertyId::MarginRight) {
        Some(Length::Auto) | None => 0.0,
        Some(declared) => declared.resolve(base).map_or(0.0, |value| value.max(0.0)),
    }
}

/// Reports whether the item is collapsed by `visibility: collapse`.
pub(crate) fn collapsed(style: Option<&ComputedStyle<'_>>) -> bool {
    style.is_some_and(|style| {
        style
            .get(PropertyId::Visibility)
            .eq_ignore_ascii_case("collapse")
    })
}

/// One inset value of a gap rule.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum RuleInset {
    /// A fixed length in CSS pixels.
    Fixed(f32),
    /// A fraction of the perpendicular gap size at a junction.
    Percent(f32),
    /// The rule joins the perpendicular rule at a junction.
    OverlapJoin,
}

impl RuleInset {
    /// Resolves the inset in pixels against the perpendicular gap size.
    pub(crate) fn resolve(self, gap: Option<f32>) -> f32 {
        match self {
            Self::Fixed(value) => value,
            Self::Percent(fraction) => gap.map_or(0.0, |size| fraction * size),
            Self::OverlapJoin => 0.0,
        }
    }
}

/// The rule painted in the gaps of one axis of a flex container.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct GapRule {
    /// Thicknesses of the line, in CSS pixels, in assignment order.
    pub(crate) widths: Vec<f32>,
    /// Colors of the fixed list, as 8-bit sRGB with straight alpha.
    pub(crate) colors: Vec<[u8; 4]>,
    /// Colors of the `repeat(auto, ...)` list, when one is declared.
    pub(crate) auto_colors: Vec<[u8; 4]>,
    /// Number of fixed colors before the `repeat(auto, ...)` list.
    pub(crate) auto_at: usize,
    /// Style of the line.
    pub(crate) style: BorderStyle,
    /// True when `rule-break` is `intersection`.
    pub(crate) break_intersection: bool,
    /// Inset at the start cap endpoint.
    pub(crate) cap_start: RuleInset,
    /// Inset at the end cap endpoint.
    pub(crate) cap_end: RuleInset,
    /// Inset at the start junction endpoint.
    pub(crate) junction_start: RuleInset,
    /// Inset at the end junction endpoint.
    pub(crate) junction_end: RuleInset,
}

impl GapRule {
    /// Returns the thickness assigned to one gap of the list.
    pub(crate) fn width_for(&self, index: usize, _total: usize) -> f32 {
        self.widths[index % self.widths.len().max(1)]
    }

    /// Returns the color assigned to one gap of the list.
    pub(crate) fn color_for(&self, index: usize, total: usize) -> [u8; 4] {
        let fixed = &self.colors;
        let auto_colors = &self.auto_colors;
        if auto_colors.is_empty() {
            return fixed[index % fixed.len().max(1)];
        }
        if fixed.is_empty() {
            return auto_colors[index % auto_colors.len()];
        }
        let lead = self.auto_at.min(fixed.len());
        let trail = fixed.len() - lead;
        if total <= fixed.len() {
            return fixed[index.min(fixed.len() - 1)];
        }
        let auto_len = total - fixed.len();
        if index < lead {
            return fixed[index];
        }
        if index < lead + auto_len {
            return auto_colors[(index - lead) % auto_colors.len()];
        }
        if trail == 0 {
            return fixed[lead.saturating_sub(1)];
        }
        fixed[lead + (index - lead - auto_len) % trail]
    }

    /// Reports whether the rule joins the perpendicular rules at junctions.
    pub(crate) fn overlap_join(&self) -> bool {
        self.junction_start == RuleInset::OverlapJoin || self.junction_end == RuleInset::OverlapJoin
    }
}

/// Reads the gap rule of one axis: `row-rule-*` between lines when `horizontal`
/// is true, `column-rule-*` between items otherwise.
///
/// The axis-specific properties win when the cascade knows them, and the shared
/// `rule-*` properties are the fallback. A rule whose style is `none`, whose
/// width is zero or whose color does not parse paints nothing.
pub(crate) fn rule(style: Option<&ComputedStyle<'_>>, horizontal: bool) -> Option<GapRule> {
    let style = style?;
    let (width_name, style_name, color_name) = if horizontal {
        ("row-rule-width", "row-rule-style", "row-rule-color")
    } else {
        (
            "column-rule-width",
            "column-rule-style",
            "column-rule-color",
        )
    };
    let named = |name: &str, fallback: PropertyId| PropertyId::from_name(name).unwrap_or(fallback);
    let width_property = named(width_name, PropertyId::RuleWidth);
    let style_property = named(style_name, PropertyId::RuleStyle);
    let color_property = named(color_name, PropertyId::RuleColor);
    let axis_or = |property: PropertyId, shared: PropertyId| {
        let value = style.get(property);
        if value == property.initial() {
            style.get(shared)
        } else {
            value
        }
    };
    let kind = rule_kind(axis_or(style_property, PropertyId::RuleStyle));
    if kind == BorderStyle::None {
        return None;
    }
    let widths = width_list(axis_or(width_property, PropertyId::RuleWidth));
    if widths.is_empty() {
        return None;
    }
    let current = crate::color::parse(style.get(PropertyId::Color));
    let declared = axis_or(color_property, PropertyId::RuleColor);
    let (colors, auto_colors, auto_at) = color_list(declared, current)?;
    let break_property = if horizontal {
        PropertyId::RowRuleBreak
    } else {
        PropertyId::ColumnRuleBreak
    };
    let break_intersection = axis_or(break_property, PropertyId::RuleBreak)
        .trim()
        .eq_ignore_ascii_case("intersection");
    let (cap_start, cap_end, junction_start, junction_end) = if horizontal {
        (
            PropertyId::RowRuleInsetCapStart,
            PropertyId::RowRuleInsetCapEnd,
            PropertyId::RowRuleInsetJunctionStart,
            PropertyId::RowRuleInsetJunctionEnd,
        )
    } else {
        (
            PropertyId::ColumnRuleInsetCapStart,
            PropertyId::ColumnRuleInsetCapEnd,
            PropertyId::ColumnRuleInsetJunctionStart,
            PropertyId::ColumnRuleInsetJunctionEnd,
        )
    };
    let inset = |property| inset_value(style.get(property));
    let (start_name, end_name) = if horizontal {
        (PropertyId::RowRuleInsetStart, PropertyId::RowRuleInsetEnd)
    } else {
        (
            PropertyId::ColumnRuleInsetStart,
            PropertyId::ColumnRuleInsetEnd,
        )
    };
    let mut logical_start = inset(start_name);
    let mut logical_end = inset(end_name);
    if horizontal
        && style
            .get(PropertyId::Direction)
            .trim()
            .eq_ignore_ascii_case("rtl")
    {
        std::mem::swap(&mut logical_start, &mut logical_end);
    }
    let mut cap_start = inset(cap_start);
    let mut cap_end = inset(cap_end);
    let mut junction_start = inset(junction_start);
    let mut junction_end = inset(junction_end);
    if logical_start != RuleInset::Fixed(0.0) {
        cap_start = logical_start;
        junction_start = logical_start;
    }
    if logical_end != RuleInset::Fixed(0.0) {
        cap_end = logical_end;
        junction_end = logical_end;
    }
    Some(GapRule {
        widths,
        colors,
        auto_colors,
        auto_at,
        style: kind,
        break_intersection,
        cap_start,
        cap_end,
        junction_start,
        junction_end,
    })
}

/// Splits a comma list at the top level, keeping parenthesized commas intact.
fn split_list(text: &str) -> Vec<&str> {
    let mut parts = Vec::new();
    let mut start = 0;
    let mut depth = 0_i32;
    for (index, character) in text.char_indices() {
        match character {
            '(' => depth += 1,
            ')' => depth -= 1,
            ',' if depth == 0 => {
                parts.push(text[start..index].trim());
                start = index + 1;
            }
            _ => {}
        }
    }
    parts.push(text[start..].trim());
    parts
}

/// The fixed and auto-repeater colors of one rule color list.
type ColorList = (Vec<[u8; 4]>, Vec<[u8; 4]>, usize);

/// Parses a rule width list; a missing or zero width paints nothing.
fn width_list(text: &str) -> Vec<f32> {
    let mut widths = Vec::new();
    for token in split_list(text.trim()) {
        if token.is_empty() {
            continue;
        }
        let width = border_width(token);
        if width > 0.0 {
            widths.push(width);
        }
    }
    widths
}

/// Parses a rule color list with optional integer and auto repeaters.
fn color_list(text: &str, current: Option<[u8; 4]>) -> Option<ColorList> {
    let mut fixed = Vec::new();
    let mut auto_colors = Vec::new();
    let mut auto_at = 0;
    for token in split_list(text.trim()) {
        if token.is_empty() {
            continue;
        }
        let trimmed = token.trim();
        if let Some(inner) = trimmed
            .strip_prefix("repeat(")
            .and_then(|rest| rest.strip_suffix(')'))
        {
            let parts = split_list(inner);
            let first = parts.first().copied().unwrap_or_default();
            let mut parsed = Vec::new();
            for part in parts.iter().skip(1) {
                if let Some(color) = crate::color::parse_with(part, current) {
                    parsed.push(color);
                }
            }
            if parsed.is_empty() {
                continue;
            }
            if first.eq_ignore_ascii_case("auto") {
                auto_colors = parsed;
                auto_at = fixed.len();
            } else if let Ok(count) = first.parse::<usize>() {
                for _ in 0..count.min(256) {
                    fixed.extend_from_slice(&parsed);
                }
            }
            continue;
        }
        if let Some(color) = crate::color::parse_with(trimmed, current) {
            fixed.push(color);
        }
    }
    if fixed.is_empty() && auto_colors.is_empty() {
        None
    } else {
        Some((fixed, auto_colors, auto_at))
    }
}

/// Parses one rule inset value.
fn inset_value(text: &str) -> RuleInset {
    let text = text.trim();
    if text.eq_ignore_ascii_case("overlap-join") {
        return RuleInset::OverlapJoin;
    }
    if let Some(percent) = text.strip_suffix('%') {
        if let Ok(value) = percent.trim().parse::<f32>() {
            if value.is_finite() {
                return RuleInset::Percent(value / 100.0);
            }
        }
    }
    RuleInset::Fixed(pixel(text).unwrap_or(0.0))
}

/// Reads a rule style keyword; an unknown value paints nothing.
fn rule_kind(text: &str) -> BorderStyle {
    let text = text.trim();
    if text.eq_ignore_ascii_case("solid") {
        BorderStyle::Solid
    } else if text.eq_ignore_ascii_case("dashed") {
        BorderStyle::Dashed
    } else if text.eq_ignore_ascii_case("dotted") {
        BorderStyle::Dotted
    } else if text.eq_ignore_ascii_case("double") {
        BorderStyle::Double
    } else if text.eq_ignore_ascii_case("groove") {
        BorderStyle::Groove
    } else if text.eq_ignore_ascii_case("ridge") {
        BorderStyle::Ridge
    } else if text.eq_ignore_ascii_case("inset") {
        BorderStyle::Inset
    } else if text.eq_ignore_ascii_case("outset") {
        BorderStyle::Outset
    } else {
        BorderStyle::None
    }
}

/// Reports whether the content of this box is a flex line.
pub(crate) fn is_flex(style: Option<&ComputedStyle<'_>>) -> bool {
    let Some(style) = style else {
        return false;
    };
    let text = style.get(PropertyId::Display);
    text.eq_ignore_ascii_case("flex") || text.eq_ignore_ascii_case("inline-flex")
}

/// How `flex-wrap` breaks a row container into lines.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Wrap {
    /// True when the container can hold more than one line.
    lines: bool,
    /// True when the cross axis runs from the end to the start.
    reverse: bool,
    /// True when `balance` asks for lines of similar length.
    balance: bool,
}

impl Wrap {
    /// Reads `flex-wrap`; an unknown value is `nowrap`.
    pub(crate) fn read(style: Option<&ComputedStyle<'_>>) -> Self {
        let mut wrap = Self {
            lines: false,
            reverse: false,
            balance: false,
        };
        let Some(style) = style else {
            return wrap;
        };
        for token in style.get(PropertyId::FlexWrap).split_whitespace() {
            if token.eq_ignore_ascii_case("wrap") {
                wrap.lines = true;
            } else if token.eq_ignore_ascii_case("wrap-reverse") {
                wrap.lines = true;
                wrap.reverse = true;
            } else if token.eq_ignore_ascii_case("balance") {
                wrap.lines = true;
                wrap.balance = true;
            }
        }
        wrap
    }

    /// True when the container can hold more than one line.
    pub(crate) fn wraps(self) -> bool {
        self.lines
    }

    /// True when the cross axis runs from the end to the start.
    pub(crate) fn reversed(self) -> bool {
        self.reverse
    }

    /// True when `balance` asks for lines of similar length.
    pub(crate) fn balanced(self) -> bool {
        self.balance
    }
}

/// How `align-content` places the lines of a wrapping container.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Lines {
    /// Packed at the start of the cross axis.
    Start,
    /// Packed at the end of the cross axis.
    End,
    /// Packed in the middle of the cross axis.
    Center,
    /// Grown to fill the cross axis.
    Stretch,
    /// Equal space between the lines.
    Between,
    /// Equal space around each line.
    Around,
    /// Equal space around and between the lines.
    Evenly,
}

/// Reads `align-content`; `normal` stretches the lines.
pub(crate) fn lines(style: Option<&ComputedStyle<'_>>) -> Lines {
    let Some(style) = style else {
        return Lines::Stretch;
    };
    let text = style.get(PropertyId::AlignContent);
    if text.eq_ignore_ascii_case("start") || text.eq_ignore_ascii_case("flex-start") {
        Lines::Start
    } else if text.eq_ignore_ascii_case("end") || text.eq_ignore_ascii_case("flex-end") {
        Lines::End
    } else if text.eq_ignore_ascii_case("center") {
        Lines::Center
    } else if text.eq_ignore_ascii_case("space-between") {
        Lines::Between
    } else if text.eq_ignore_ascii_case("space-around") {
        Lines::Around
    } else if text.eq_ignore_ascii_case("space-evenly") {
        Lines::Evenly
    } else {
        Lines::Stretch
    }
}

/// Returns the offset of the first line and the extra space between two lines.
pub(crate) fn line_share(align: Lines, free: f32, count: usize) -> (f32, f32) {
    let gaps = count.saturating_sub(1) as f32;
    match align {
        Lines::Start | Lines::Stretch => (0.0, 0.0),
        Lines::End => (free, 0.0),
        Lines::Center => (free / 2.0, 0.0),
        Lines::Between => (0.0, if gaps > 0.0 { free / gaps } else { 0.0 }),
        Lines::Around => {
            let unit = free / count as f32;
            (unit / 2.0, unit)
        }
        Lines::Evenly => {
            let unit = free / (count + 1) as f32;
            (unit, unit)
        }
    }
}
