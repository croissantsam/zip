//! The style reads that turn a computed style into a box or a border.
//!
//! These helpers only read `zip-style`: a color, a gradient, a border, a corner
//! radius or the positioning scheme.

use crate::color;
use crate::offset::Place;
use crate::*;
use zip_style::{ComputedStyle, PropertyId};

mod borders;
mod contain;
mod layers;

pub(crate) use borders::{border, border_kind, border_sides, border_width, radius, uniform_border};
pub(crate) use contain::{contain_inline_width, contain_intrinsic_size};
pub(crate) use layers::{clip_area, layer, layer2, repeat_axes, tile_offset};

/// How one box takes part in the flow of its containing block.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Scheme {
    /// In the flow, at its static position.
    Flow,
    /// In the flow, then shifted by its offsets.
    Relative,
    /// Out of the flow, placed against its containing block.
    Absolute,
}

/// Reads the `z-index` of a box. `auto` and an unreadable value give zero,
/// which paints in document order.
pub(crate) fn z_index(style: Option<&ComputedStyle<'_>>) -> i32 {
    style
        .and_then(|style| style.get(PropertyId::ZIndex).trim().parse().ok())
        .unwrap_or(0)
}

/// Reads the positioning scheme of a box.
///
/// `fixed` is absolute against the viewport, and `sticky` behaves as `static`
/// until a scroll moves it, which this slice does not have.
pub(crate) fn scheme(style: Option<&ComputedStyle<'_>>) -> Scheme {
    let Some(style) = style else {
        return Scheme::Flow;
    };
    let position = style.get(PropertyId::Position);
    if position.eq_ignore_ascii_case("relative") {
        Scheme::Relative
    } else if position.eq_ignore_ascii_case("absolute") || position.eq_ignore_ascii_case("fixed") {
        Scheme::Absolute
    } else {
        Scheme::Flow
    }
}

/// Reads the border style of a box, in the three forms the painter draws.
///
/// A style the painter does not draw yet, such as `double`, `groove` or
/// `inset`, keeps painting solid: the border box is right and the frame is an
/// approximation. `none` and `hidden` paint nothing, and `border` gives them a
/// zero width already.
pub(crate) fn clips(style: Option<&ComputedStyle<'_>>) -> bool {
    let Some(style) = style else {
        return false;
    };
    if !overflow_applies(style) {
        return false;
    }
    let across = style.get(PropertyId::Overflow);
    let down = style.get(PropertyId::OverflowY);
    clipping(across) || clipping_strict(down)
}

/// Reports whether a box clips its content vertically.
pub(crate) fn clips_y(style: Option<&ComputedStyle<'_>>) -> bool {
    let Some(style) = style else {
        return false;
    };
    if !overflow_applies(style) {
        return false;
    }
    let across = style.get(PropertyId::Overflow);
    let down = style.get(PropertyId::OverflowY);
    clipping(down) || clipping_strict(across)
}

/// Reports whether `overflow` applies to the box of this display value.
///
/// `overflow` does not apply to non-replaced inline boxes or to the internal
/// boxes of a table, so a declaration there changes nothing.
fn overflow_applies(style: &ComputedStyle<'_>) -> bool {
    let display = style.get(PropertyId::Display).trim();
    ![
        "inline",
        "table-column",
        "table-column-group",
        "table-row-group",
        "table-header-group",
        "table-footer-group",
        "table-row",
    ]
    .iter()
    .any(|name| display.eq_ignore_ascii_case(name))
}

/// Reports whether an overflow value turns the other axis into `auto`.
///
/// A non-visible value other than `clip` computes a visible value on the other
/// axis to `auto`, so that axis clips too; `clip` leaves the other axis alone.
fn clipping(text: &str) -> bool {
    !(text.is_empty() || text.eq_ignore_ascii_case("visible"))
}

/// Reports whether the value is `clip`, which does not force the other axis.
fn clipping_as_clip(text: &str) -> bool {
    text.trim().eq_ignore_ascii_case("clip")
}

/// Reports whether the value forces the other axis to `auto`.
fn clipping_strict(text: &str) -> bool {
    clipping(text) && !clipping_as_clip(text)
}

/// How `overflow-clip-margin` moves the clip edge of a box.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum ClipMargin {
    /// Clip at the padding box.
    PaddingBox,
    /// Clip at the border box.
    BorderBox,
    /// Clip at the content box.
    ContentBox,
    /// Clip at the padding box, expanded outward by a length.
    Length(f32),
}

/// Reads the visual box and length of `overflow-clip-margin`.
pub(crate) fn clip_margin(style: Option<&ComputedStyle<'_>>) -> ClipMargin {
    let Some(style) = style else {
        return ClipMargin::PaddingBox;
    };
    // A scroll container clips at its padding box; the margin does not apply.
    let scroll =
        |text: &str| text.eq_ignore_ascii_case("scroll") || text.eq_ignore_ascii_case("auto");
    if scroll(style.get(PropertyId::Overflow)) || scroll(style.get(PropertyId::OverflowY)) {
        return ClipMargin::PaddingBox;
    }
    let text = style.get(PropertyId::OverflowClipMargin);
    let mut margin = ClipMargin::PaddingBox;
    for word in text.split_whitespace() {
        if word.eq_ignore_ascii_case("border-box") {
            margin = ClipMargin::BorderBox;
        } else if word.eq_ignore_ascii_case("content-box") {
            margin = ClipMargin::ContentBox;
        } else if word.eq_ignore_ascii_case("padding-box") {
            margin = ClipMargin::PaddingBox;
        } else if let Some(pixels) = pixel(word) {
            margin = ClipMargin::Length(pixels);
        }
    }
    margin
}

/// The box whose clip rectangle is built.
pub(crate) struct ClipBox {
    /// Left edge of the box.
    pub(crate) x: f32,
    /// Top edge of the box.
    pub(crate) y: f32,
    /// Width of the box.
    pub(crate) width: f32,
    /// Height of the box.
    pub(crate) height: f32,
    /// Border widths: top, right, bottom, left.
    pub(crate) border: [f32; 4],
    /// Padding widths: top, right, bottom, left.
    pub(crate) padding: [f32; 4],
}

/// Returns the clip rectangle of a box, in viewport pixels.
pub(crate) fn clip_box(style: Option<&ComputedStyle<'_>>, area: ClipBox) -> [f32; 4] {
    let ClipBox {
        x,
        y,
        width,
        height,
        border,
        padding,
    } = area;
    let [padding_top, padding_right, padding_bottom, padding_left] = padding;
    let [border_top, border_right, border_bottom, border_left] = border;
    match clip_margin(style) {
        ClipMargin::BorderBox => [x, y, x + width, y + height],
        ClipMargin::ContentBox => [
            x + border_left + padding_left,
            y + border_top + padding_top,
            x + width - border_right - padding_right,
            y + height - border_bottom - padding_bottom,
        ],
        ClipMargin::PaddingBox => [
            x + border_left,
            y + border_top,
            x + width - border_right,
            y + height - border_bottom,
        ],
        ClipMargin::Length(length) => [
            x + border_left - length,
            y + border_top - length,
            x + width - border_right + length,
            y + height - border_bottom + length,
        ],
    }
}

/// Reads the 2D transform of a box at one place.
///
/// The matrix of `transform` is in `transform.rs` and the matrix of
/// `offset-path` is in `offset.rs`; CSS applies the offset first, so this
/// helper composes the two into the one matrix the painter applies.
pub(crate) fn transform(style: Option<&ComputedStyle<'_>>, place: Place) -> Option<Transform> {
    let style = style?;
    let base = crate::transform::of(Some(style), place.width, place.height);
    let moved = crate::offset::of(style, place);
    match (base, moved) {
        (None, None) => None,
        (Some(base), None) => Some(base),
        (None, Some(moved)) => Some(moved),
        (Some(base), Some(moved)) => Some(compose(base, moved)),
    }
}

/// Returns `outer` after `inner`, both with their pivots already applied.
///
/// Two matrices pivoted on the same point compose as the pivot of their
/// product, which is what CSS asks for when a box carries a `transform` and an
/// `offset-path` together.
fn compose(outer: Transform, inner: Transform) -> Transform {
    Transform {
        a: outer.a * inner.a + outer.c * inner.b,
        b: outer.b * inner.a + outer.d * inner.b,
        c: outer.a * inner.c + outer.c * inner.d,
        d: outer.b * inner.c + outer.d * inner.d,
        e: outer.a * inner.e + outer.c * inner.f + outer.e,
        f: outer.b * inner.e + outer.d * inner.f + outer.f,
        origin: outer.origin,
    }
}

/// Reads `color` of the element, the value `currentcolor` stands for.
///
/// The cascade keeps declarations as written, so a `color-mix()` or a relative
/// color that names `currentcolor` is resolved here against the `color` of the
/// element that carries the property, not the one that declared it.
fn element_color(style: &ComputedStyle<'_>) -> Option<[u8; 4]> {
    color::parse(style.get(PropertyId::Color))
}

/// Reads the declared background color of a box.
pub(crate) fn background(style: Option<&ComputedStyle<'_>>) -> Option<[u8; 4]> {
    let style = style?;
    color::parse_with(style.get(PropertyId::BackgroundColor), element_color(style))
}

/// Reads the background gradient of a box that is `width` by `height` CSS
/// pixels.
pub(crate) fn gradient(
    style: Option<&ComputedStyle<'_>>,
    width: f32,
    height: f32,
) -> Option<Gradient> {
    color::parse_gradient(style?.get(PropertyId::BackgroundImage), width, height)
}

/// Reads the second background gradient of a box, when the shorthand names two
/// layers.
pub(crate) fn gradient2(
    style: Option<&ComputedStyle<'_>>,
    width: f32,
    height: f32,
) -> Option<Gradient> {
    color::parse_gradient(style?.get(PropertyId::BackgroundImage2), width, height)
}

/// Returns a width keyword when a box asks for an intrinsic width.
pub(crate) fn width_keyword(style: Option<&ComputedStyle<'_>>) -> Option<&'static str> {
    let text = style?.get(PropertyId::Width).trim();
    ["min-content", "max-content", "fit-content"]
        .into_iter()
        .find(|word| text.eq_ignore_ascii_case(word))
}

/// Reports whether a box clips its background to its text.
pub(crate) fn background_clip_text(style: Option<&ComputedStyle<'_>>) -> bool {
    style.is_some_and(|style| {
        let clip = style.get(PropertyId::BackgroundClip);
        let has_text = clip
            .split(|c: char| c == ',' || c.is_whitespace())
            .any(|word| word.eq_ignore_ascii_case("text"));
        let image = style.get(PropertyId::BackgroundImage);
        let interpolated = image.to_ascii_lowercase().contains("var(")
            || image
                .split(|c: char| c == ',' || c == '(' || c == ')' || c.is_whitespace())
                .any(|word| word.eq_ignore_ascii_case("in"));
        let transparent =
            color::parse(style.get(PropertyId::Color)).is_some_and(|color| color[3] == 0);
        has_text && !interpolated && transparent
    })
}
