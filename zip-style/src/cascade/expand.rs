//! Expansion of one declaration into its longhand candidates.

use super::LogicalWriting;
use crate::property::PropertyId;
use crate::value;

mod border;
mod flow;
mod grid;
mod parts;
mod radius;
mod rule;
mod text;

/// Expands one declaration into the longhands of `out`.
pub(super) fn expand_properties<'v>(
    name: &str,
    value: &'v str,
    writing: LogicalWriting,
    legacy_box: bool,
    add: &mut impl FnMut(PropertyId, &'v str, usize),
) -> usize {
    let wide = ["inherit", "initial", "unset", "revert"]
        .iter()
        .any(|keyword| value.trim().eq_ignore_ascii_case(keyword));
    if name.eq_ignore_ascii_case("all") {
        if wide {
            for property in PropertyId::ALL {
                if property != PropertyId::Direction
                    && property != PropertyId::UnicodeBidi
                    && !property.is_internal()
                {
                    add(property, value.trim(), 0);
                }
            }
        }
        return 0;
    }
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
    if let Some(ignored) = radius::expand(name, value, add) {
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
    if let Some(ignored) = super::logical::shorthand(name, value, writing.0, add) {
        return ignored;
    }
    if let Some(property) = super::logical::longhand(name, writing.0) {
        let value = value.trim();
        if !value.is_empty() {
            add(property, value, 0);
        }
        return 0;
    }

    if name.eq_ignore_ascii_case("-webkit-box-orient")
        || name.eq_ignore_ascii_case("-webkit-box-direction")
        || name.eq_ignore_ascii_case("-webkit-box-align")
        || name.eq_ignore_ascii_case("-webkit-box-pack")
        || name.eq_ignore_ascii_case("-webkit-box-flex")
    {
        return 0;
    }

    if name.eq_ignore_ascii_case("display") {
        let word = value.trim();
        let mapped = if word.eq_ignore_ascii_case("-webkit-box") {
            "block"
        } else if word.eq_ignore_ascii_case("-webkit-inline-box") {
            "inline-block"
        } else {
            word
        };
        if !mapped.is_empty() {
            add(PropertyId::Display, mapped, 0);
        }
        return 0;
    }

    if name.eq_ignore_ascii_case("corner-shape") {
        let value = value.trim();
        if !value.is_empty() {
            add(PropertyId::CornerShape, value, 0);
            add(PropertyId::CornerTopLeftShape, value, 1);
            add(PropertyId::CornerTopRightShape, value, 2);
            add(PropertyId::CornerBottomRightShape, value, 3);
            add(PropertyId::CornerBottomLeftShape, value, 4);
        }
        return 0;
    }

    if name.eq_ignore_ascii_case("-webkit-line-clamp") {
        if legacy_box {
            add(PropertyId::LineClamp, value, 0);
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
