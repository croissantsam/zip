//! The horizontal metrics of one block inside a containing block.

use crate::*;
use zip_base::ViewportSize;
use zip_style::{ComputedStyle, PropertyId};

/// The horizontal metrics of one block inside a containing block.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Horizontal {
    /// Used left margin, in CSS pixels.
    pub(crate) margin_left: f32,
    /// Left padding, in CSS pixels.
    pub(crate) padding_left: f32,
    /// Right padding, in CSS pixels.
    pub(crate) padding_right: f32,
    /// Top padding, in CSS pixels.
    pub(crate) padding_top: f32,
    /// Bottom padding, in CSS pixels.
    pub(crate) padding_bottom: f32,
    /// Border width on each side, in CSS pixels.
    pub(crate) border_width: f32,
    /// Border color, when the box paints a border.
    pub(crate) border_color: Option<[u8; 4]>,
    /// Used content width, in CSS pixels.
    pub(crate) content_width: f32,
}

/// Resolves the horizontal metrics of one block without a viewport.
///
/// A viewport unit has no size to resolve against here and counts as `auto`,
/// which is what a caller that cannot name the viewport gets.
pub(crate) fn horizontal(
    style: Option<&ComputedStyle<'_>>,
    base: f32,
    default_margin: f32,
) -> Horizontal {
    horizontal_in(style, base, default_margin, None)
}

/// Resolves the horizontal metrics of one block, with the viewport in reach.
///
/// `base` is the width of the containing block content box: a percentage and
/// the free space of an `auto` margin resolve against it. `default_margin` is
/// the user agent margin of the element, [`BODY_MARGIN`] for the body and zero
/// for a descendant. `viewport` resolves `vw`, `vh`, `vmin` and `vmax`.
pub(crate) fn horizontal_in(
    style: Option<&ComputedStyle<'_>>,
    base: f32,
    default_margin: f32,
    viewport: Option<ViewportSize>,
) -> Horizontal {
    let (border_width, border_color) = border(style);
    let padding_left = length_px_in(style, PropertyId::PaddingLeft, base, viewport).unwrap_or(0.0);
    let padding_right =
        length_px_in(style, PropertyId::PaddingRight, base, viewport).unwrap_or(0.0);
    let padding_top = length_px_in(style, PropertyId::PaddingTop, base, viewport).unwrap_or(0.0);
    let padding_bottom =
        length_px_in(style, PropertyId::PaddingBottom, base, viewport).unwrap_or(0.0);

    let left = margin_in(
        style,
        PropertyId::MarginLeft,
        base,
        default_margin,
        viewport,
    );
    let right = margin_in(
        style,
        PropertyId::MarginRight,
        base,
        default_margin,
        viewport,
    );
    let edges = padding_left + padding_right + 2.0 * border_width;
    let fill = |left: f32, right: f32| (base - left - right - edges).max(0.0);
    let border_box = crate::border_box(style);
    let content_width = match length(style, PropertyId::Width) {
        Some(declared) => declared.resolve_in(base, viewport).map_or_else(
            || fill(left.unwrap_or(0.0), right.unwrap_or(0.0)),
            |value| {
                let width = value.max(0.0);
                if border_box {
                    (width - edges).max(0.0)
                } else {
                    width
                }
            },
        ),
        None => fill(left.unwrap_or(0.0), right.unwrap_or(0.0)),
    };

    // A box whose width is `auto` fills the containing block, so no free space
    // is left and its `auto` margins end up at zero. A box of declared width
    // gives its free space to the `auto` sides, half each when both are `auto`.
    let free = (base - content_width - edges - left.unwrap_or(0.0) - right.unwrap_or(0.0)).max(0.0);
    let margin_left = match (left, right) {
        (Some(left), _) => left,
        (None, Some(_)) => free,
        (None, None) => free / 2.0,
    };
    Horizontal {
        margin_left,
        padding_left,
        padding_right,
        padding_top,
        padding_bottom,
        border_width,
        border_color,
        content_width,
    }
}

/// Returns one horizontal margin, with the viewport in reach.
///
/// A declared zero counts as undeclared, because `zip-style` cannot tell it
/// from the initial value, so the user agent default applies instead.
fn margin_in(
    style: Option<&ComputedStyle<'_>>,
    property: PropertyId,
    base: f32,
    default: f32,
    viewport: Option<ViewportSize>,
) -> Option<f32> {
    match length(style, property) {
        Some(Length::Auto) => None,
        Some(declared) => match declared.resolve_in(base, viewport) {
            Some(value) if value != 0.0 => Some(value),
            _ => Some(default),
        },
        None => Some(default),
    }
}
