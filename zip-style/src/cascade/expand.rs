//! Expansion of one declaration into its longhand candidates.

use super::LogicalWriting;
use crate::property::PropertyId;
use crate::value;

mod border;
mod flow;
mod grid;
mod parts;
mod rule;
mod text;

/// Expands one declaration into the longhands of `out`.
pub(super) fn expand_properties<'v>(
    name: &str,
    value: &'v str,
    writing: LogicalWriting,
    add: &mut impl FnMut(PropertyId, &'v str, usize),
) -> usize {
    let wide = ["inherit", "initial", "unset", "revert"]
        .iter()
        .any(|keyword| value.trim().eq_ignore_ascii_case(keyword));
    if wide {
        if let Some(property) = PropertyId::from_name(name) {
            add(property, value, 0);
            let sides: &[(usize, PropertyId)] = match property {
                PropertyId::BorderWidth => &[
                    (1, PropertyId::BorderTopWidth),
                    (2, PropertyId::BorderRightWidth),
                    (3, PropertyId::BorderBottomWidth),
                    (4, PropertyId::BorderLeftWidth),
                ],
                PropertyId::BorderStyle => &[
                    (1, PropertyId::BorderTopStyle),
                    (2, PropertyId::BorderRightStyle),
                    (3, PropertyId::BorderBottomStyle),
                    (4, PropertyId::BorderLeftStyle),
                ],
                PropertyId::BorderColor => &[
                    (1, PropertyId::BorderTopColor),
                    (2, PropertyId::BorderRightColor),
                    (3, PropertyId::BorderBottomColor),
                    (4, PropertyId::BorderLeftColor),
                ],
                _ => &[],
            };
            for &(offset, longhand) in sides {
                add(longhand, value, offset);
            }
            return 0;
        }
        let lower = name.to_ascii_lowercase();
        let longhands: &[PropertyId] = match lower.as_str() {
            "border" => &[
                PropertyId::BorderWidth,
                PropertyId::BorderStyle,
                PropertyId::BorderColor,
                PropertyId::BorderTopWidth,
                PropertyId::BorderRightWidth,
                PropertyId::BorderBottomWidth,
                PropertyId::BorderLeftWidth,
                PropertyId::BorderTopStyle,
                PropertyId::BorderRightStyle,
                PropertyId::BorderBottomStyle,
                PropertyId::BorderLeftStyle,
                PropertyId::BorderTopColor,
                PropertyId::BorderRightColor,
                PropertyId::BorderBottomColor,
                PropertyId::BorderLeftColor,
            ],
            "border-top" => &[
                PropertyId::BorderTopWidth,
                PropertyId::BorderTopStyle,
                PropertyId::BorderTopColor,
            ],
            "border-right" => &[
                PropertyId::BorderRightWidth,
                PropertyId::BorderRightStyle,
                PropertyId::BorderRightColor,
            ],
            "border-bottom" => &[
                PropertyId::BorderBottomWidth,
                PropertyId::BorderBottomStyle,
                PropertyId::BorderBottomColor,
            ],
            "border-left" => &[
                PropertyId::BorderLeftWidth,
                PropertyId::BorderLeftStyle,
                PropertyId::BorderLeftColor,
            ],
            "margin" => &[
                PropertyId::MarginTop,
                PropertyId::MarginRight,
                PropertyId::MarginBottom,
                PropertyId::MarginLeft,
            ],
            "padding" => &[
                PropertyId::PaddingTop,
                PropertyId::PaddingRight,
                PropertyId::PaddingBottom,
                PropertyId::PaddingLeft,
            ],
            "background" => &[
                PropertyId::BackgroundColor,
                PropertyId::BackgroundImage,
                PropertyId::BackgroundRepeat,
                PropertyId::BackgroundPosition,
                PropertyId::BackgroundSize,
                PropertyId::BackgroundClip,
                PropertyId::BackgroundOrigin,
                PropertyId::BackgroundAttachment,
                PropertyId::BackgroundImage2,
                PropertyId::BackgroundRepeat2,
                PropertyId::BackgroundPosition2,
                PropertyId::BackgroundSize2,
                PropertyId::BackgroundClip2,
                PropertyId::BackgroundOrigin2,
                PropertyId::BackgroundAttachment2,
            ],
            "font" => &[
                PropertyId::FontStyle,
                PropertyId::FontWeight,
                PropertyId::FontSize,
                PropertyId::LineHeight,
                PropertyId::FontFamily,
            ],
            "text-decoration" => &[
                PropertyId::TextDecorationLine,
                PropertyId::TextDecorationStyle,
                PropertyId::TextDecorationColor,
                PropertyId::TextDecorationThickness,
            ],
            "outline" => &[
                PropertyId::OutlineWidth,
                PropertyId::OutlineStyle,
                PropertyId::OutlineColor,
            ],
            _ => &[],
        };
        if !longhands.is_empty() {
            for (offset, &longhand) in longhands.iter().enumerate() {
                add(longhand, value, offset);
            }
            return 0;
        }
    }
    if let Some(ignored) = parts::expand(name, value, add) {
        return ignored;
    }
    if let Some(ignored) = border::expand(name, value, add) {
        return ignored;
    }
    if let Some(ignored) = rule::expand(name, value, add) {
        return ignored;
    }
    if let Some(ignored) = flow::expand(name, value, add) {
        return ignored;
    }
    if let Some(ignored) = grid::expand(name, value, add) {
        return ignored;
    }
    if let Some(ignored) = flow::expand_property(name, value, add) {
        return ignored;
    }
    if let Some(ignored) = text::expand(name, value, add) {
        return ignored;
    }
    let logical = if writing == LogicalWriting::Horizontal {
        &[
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
        ][..]
    } else {
        &[][..]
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
