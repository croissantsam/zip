//! Reading of the flex properties of the container and of one item.

use crate::*;
use zip_style::{ComputedStyle, PropertyId};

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
pub(crate) enum Wrap {
    /// One line.
    Nowrap,
    /// Lines follow the cross axis.
    Lines,
    /// Lines follow the cross axis, the first line at the cross end.
    Reverse,
}

impl Wrap {
    /// Reads `flex-wrap`; an unknown value is `nowrap`.
    pub(crate) fn read(style: Option<&ComputedStyle<'_>>) -> Self {
        let Some(style) = style else {
            return Self::Nowrap;
        };
        let text = style.get(PropertyId::FlexWrap);
        if text.eq_ignore_ascii_case("wrap") {
            Self::Lines
        } else if text.eq_ignore_ascii_case("wrap-reverse") {
            Self::Reverse
        } else {
            Self::Nowrap
        }
    }

    /// True when the container can hold more than one line.
    pub(crate) fn wraps(self) -> bool {
        !matches!(self, Self::Nowrap)
    }

    /// True when the cross axis runs from the end to the start.
    pub(crate) fn reversed(self) -> bool {
        matches!(self, Self::Reverse)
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
