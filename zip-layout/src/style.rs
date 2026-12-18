//! The style reads that turn a computed style into a box or a border.
//!
//! These helpers only read `zip-style`: a color, a gradient, a border, a corner
//! radius or the positioning scheme.

use crate::color;
use crate::offset::Place;
use crate::*;
use zip_style::{ComputedStyle, PropertyId};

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

/// One side of a border: its used width and its color when it paints.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub(crate) struct BorderSide {
    /// Width of the side, in CSS pixels. Zero when the side paints nothing.
    pub(crate) width: f32,
    /// Color of the side, when the declaration names one the reader knows.
    pub(crate) color: Option<[u8; 4]>,
}

/// Reads all four border sides in `top`, `right`, `bottom`, `left` order.
///
/// A side is zero when its style is `none` or `hidden`, or when its width is
/// zero. A `currentcolor` side takes the computed `color` of the element.
pub(crate) fn border_sides(style: Option<&ComputedStyle<'_>>) -> [BorderSide; 4] {
    let Some(style) = style else {
        return [BorderSide::default(); 4];
    };
    let sides = [
        (
            PropertyId::BorderTopWidth,
            PropertyId::BorderTopStyle,
            PropertyId::BorderTopColor,
        ),
        (
            PropertyId::BorderRightWidth,
            PropertyId::BorderRightStyle,
            PropertyId::BorderRightColor,
        ),
        (
            PropertyId::BorderBottomWidth,
            PropertyId::BorderBottomStyle,
            PropertyId::BorderBottomColor,
        ),
        (
            PropertyId::BorderLeftWidth,
            PropertyId::BorderLeftStyle,
            PropertyId::BorderLeftColor,
        ),
    ];
    sides.map(|(width, kind, color)| {
        if border_kind_named(style.get(kind)) == BorderStyle::None {
            return BorderSide::default();
        }
        let width = border_width_at(style.get(width), font_size_px(style));
        if width <= 0.0 {
            return BorderSide::default();
        }
        let text = style.get(color);
        let color = if text.trim().eq_ignore_ascii_case("currentcolor") {
            element_color(style)
        } else {
            color::parse_with(text, element_color(style))
        };
        BorderSide { width, color }
    })
}

/// Reads a uniform border when all four sides have the same width and color.
///
/// The style is the top side's style. `None` means the box has no border, or
/// its sides differ and need the four side slots of the box instead.
pub(crate) fn uniform_border(
    style: Option<&ComputedStyle<'_>>,
) -> Option<(f32, [u8; 4], BorderStyle)> {
    let style = style?;
    let sides = border_sides(Some(style));
    let first = sides[0];
    let color = first.color?;
    if first.width <= 0.0 {
        return None;
    }
    if !sides
        .iter()
        .all(|side| side.width == first.width && side.color == Some(color))
    {
        return None;
    }
    let kind = border_kind_named(style.get(PropertyId::BorderTopStyle));
    if kind == BorderStyle::None {
        return None;
    }
    Some((first.width, color, kind))
}

/// Reads the border of a box: a uniform width in CSS pixels and its color.
///
/// The border exists only when the side paints and the width is positive. A
/// box whose sides differ reports its top side here; the block layout reads
/// the four sides with [`border_sides`] instead.
pub(crate) fn border(style: Option<&ComputedStyle<'_>>) -> (f32, Option<[u8; 4]>) {
    let Some(style) = style else {
        return (0.0, None);
    };
    let top = border_sides(Some(style))[0];
    (top.width, top.color)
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
    let across = style.get(PropertyId::Overflow);
    let down = style.get(PropertyId::OverflowY);
    clipping(across) || clipping_strict(down)
}

/// Reports whether a box clips its content vertically.
pub(crate) fn clips_y(style: Option<&ComputedStyle<'_>>) -> bool {
    let Some(style) = style else {
        return false;
    };
    let across = style.get(PropertyId::Overflow);
    let down = style.get(PropertyId::OverflowY);
    clipping(down) || clipping_strict(across)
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

/// Reads a border style keyword; an unknown value paints nothing.
fn border_kind_named(text: &str) -> BorderStyle {
    let text = text.trim();
    if text.is_empty() || text.eq_ignore_ascii_case("none") || text.eq_ignore_ascii_case("hidden") {
        BorderStyle::None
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
        BorderStyle::Solid
    }
}

pub(crate) fn border_kind(style: Option<&ComputedStyle<'_>>) -> BorderStyle {
    let Some(style) = style else {
        return BorderStyle::None;
    };
    let text = style.get(PropertyId::BorderStyle);
    if text.eq_ignore_ascii_case("none") || text.eq_ignore_ascii_case("hidden") {
        return BorderStyle::None;
    }
    if text.eq_ignore_ascii_case("dashed") {
        return BorderStyle::Dashed;
    }
    if text.eq_ignore_ascii_case("dotted") {
        return BorderStyle::Dotted;
    }
    if text.eq_ignore_ascii_case("double") {
        return BorderStyle::Double;
    }
    if text.eq_ignore_ascii_case("groove") {
        return BorderStyle::Groove;
    }
    if text.eq_ignore_ascii_case("ridge") {
        return BorderStyle::Ridge;
    }
    if text.eq_ignore_ascii_case("inset") {
        return BorderStyle::Inset;
    }
    if text.eq_ignore_ascii_case("outset") {
        return BorderStyle::Outset;
    }
    BorderStyle::Solid
}

/// Reads the corner radius of a box of `width` by `height` CSS pixels.
///
/// One uniform radius serves all four corners, as `BlockBox` says, and it is
/// clamped to half of the smaller side, which is the limit of a uniform radius
/// in CSS. A percentage radius needs a plot per corner and stays square for
/// now; so does a form the reader does not know.
pub(crate) fn radius(style: Option<&ComputedStyle<'_>>, width: f32, height: f32) -> f32 {
    let Some(style) = style else {
        return 0.0;
    };
    let value = style.get(PropertyId::BorderRadius);
    let first = value.split_whitespace().next().unwrap_or("0px");
    let Some(pixels) = pixel(first) else {
        return 0.0;
    };
    let limit = width.max(0.0).min(height.max(0.0)) / 2.0;
    pixels.max(0.0).min(limit)
}

/// Reads a border width with the root font size, or one of the three keywords.
pub(crate) fn border_width(value: &str) -> f32 {
    border_width_at(value, ROOT_FONT)
}

/// Reads a border width against one element font size, in CSS pixels.
fn border_width_at(value: &str, font_size: f32) -> f32 {
    let value = value.trim();
    if value.eq_ignore_ascii_case("thin") {
        return 1.0;
    }
    if value.eq_ignore_ascii_case("medium") {
        return 3.0;
    }
    if value.eq_ignore_ascii_case("thick") {
        return 5.0;
    }
    if value.is_empty() || value.eq_ignore_ascii_case("0px") {
        return 0.0;
    }
    match Length::read(value, font_size) {
        Some(Length::Px(width)) if width >= 0.0 => width,
        _ => 3.0,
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

/// Reads the repeated background layer of a box that starts at `x`, `y` and is
/// `width` by `height` CSS pixels.
///
/// The layer is absent when one tile covers the border box, which is what the
/// painter already does: `repeat`, `0% 0%`, `auto` and `border-box` are the
/// initial values, so a page that declares none of them paints as it did. A
/// gradient has no intrinsic size, so `auto`, `cover` and `contain` all fill
/// the area.
/// Returns the intrinsic content width and height of a box with size
/// containment, when `contain: size` and `contain-intrinsic-size` set one.
/// Reports whether `contain` includes inline size containment.
pub(crate) fn contained_inline_size(style: Option<&ComputedStyle<'_>>) -> bool {
    style.is_some_and(|style| {
        style
            .get(PropertyId::Contain)
            .split(|c: char| c.is_whitespace() || c == ',')
            .any(|word| word.eq_ignore_ascii_case("inline-size"))
    })
}

/// Returns the intrinsic content width of a box under inline size containment.
pub(crate) fn contain_inline_width(style: Option<&ComputedStyle<'_>>) -> Option<f32> {
    if !contained_inline_size(style) {
        return None;
    }
    let style = style?;
    let inline = style.get(PropertyId::ContainIntrinsicInlineSize).trim();
    if !inline.is_empty()
        && !inline.eq_ignore_ascii_case("none")
        && !inline.eq_ignore_ascii_case("auto")
    {
        return Some(contain_intrinsic_value(inline));
    }
    let text = style.get(PropertyId::ContainIntrinsicSize).trim();
    let word = text.split_whitespace().next()?;
    Some(contain_intrinsic_value(word))
}

/// Reads one `contain-intrinsic-*` value: a pixel length, or `none`/`auto`
/// which give no intrinsic size.
fn contain_intrinsic_value(word: &str) -> f32 {
    if word.eq_ignore_ascii_case("none") || word.eq_ignore_ascii_case("auto") {
        return 0.0;
    }
    crate::pixel(word).unwrap_or(0.0).max(0.0)
}

/// Reports whether a writing mode runs its inline axis vertically.
fn vertical_writing(style: &ComputedStyle<'_>) -> bool {
    let mode = style.get(PropertyId::WritingMode).trim();
    mode.eq_ignore_ascii_case("vertical-rl")
        || mode.eq_ignore_ascii_case("vertical-lr")
        || mode.eq_ignore_ascii_case("sideways-rl")
        || mode.eq_ignore_ascii_case("sideways-lr")
}

pub(crate) fn contain_intrinsic_size(style: Option<&ComputedStyle<'_>>) -> Option<(f32, f32)> {
    let style = style?;
    let contained = style
        .get(PropertyId::Contain)
        .split(|c: char| c.is_whitespace() || c == ',')
        .any(|word| word.eq_ignore_ascii_case("size"));
    if !contained {
        return None;
    }
    let inline = style.get(PropertyId::ContainIntrinsicInlineSize).trim();
    let block = style.get(PropertyId::ContainIntrinsicBlockSize).trim();
    let declared = |text: &str| {
        !text.is_empty() && !text.eq_ignore_ascii_case("none") && !text.eq_ignore_ascii_case("auto")
    };
    if declared(inline) || declared(block) {
        let inline = contain_intrinsic_value(inline);
        let block = contain_intrinsic_value(block);
        return Some(if vertical_writing(style) {
            (block, inline)
        } else {
            (inline, block)
        });
    }
    let text = style.get(PropertyId::ContainIntrinsicSize).trim();
    let mut values = [None, None];
    let mut count = 0;
    for word in text.split_whitespace() {
        if word.eq_ignore_ascii_case("none") || word.eq_ignore_ascii_case("auto") {
            continue;
        }
        let value = crate::pixel(word)?;
        if count < 2 {
            values[count] = Some(value.max(0.0));
        }
        count += 1;
    }
    match count {
        1 => {
            let width = values[0]?;
            Some((width, width))
        }
        2 => Some((values[0]?, values[1]?)),
        _ => None,
    }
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

pub(crate) fn layer(
    style: Option<&ComputedStyle<'_>>,
    x: f32,
    y: f32,
    width: f32,
    height: f32,
) -> Option<Background> {
    let style = style?;
    layer_from(
        style,
        LayerSource {
            image: style.get(PropertyId::BackgroundImage),
            repeat: style.get(PropertyId::BackgroundRepeat).trim(),
            position: style.get(PropertyId::BackgroundPosition).trim(),
            size: style.get(PropertyId::BackgroundSize).trim(),
            clip: style.get(PropertyId::BackgroundClip).trim(),
            x,
            y,
            width,
            height,
        },
    )
}

/// Reads the repeated background layer of the second gradient.
pub(crate) fn layer2(
    style: Option<&ComputedStyle<'_>>,
    x: f32,
    y: f32,
    width: f32,
    height: f32,
) -> Option<Background> {
    let style = style?;
    layer_from(
        style,
        LayerSource {
            image: style.get(PropertyId::BackgroundImage2),
            repeat: style.get(PropertyId::BackgroundRepeat2).trim(),
            position: style.get(PropertyId::BackgroundPosition2).trim(),
            size: style.get(PropertyId::BackgroundSize2).trim(),
            clip: style.get(PropertyId::BackgroundClip2).trim(),
            x,
            y,
            width,
            height,
        },
    )
}

/// The values and box of one repeated background layer.
struct LayerSource<'a> {
    /// The `background-image` value.
    image: &'a str,
    /// The `background-repeat` value.
    repeat: &'a str,
    /// The `background-position` value.
    position: &'a str,
    /// The `background-size` value.
    size: &'a str,
    /// The `background-clip` value.
    clip: &'a str,
    /// Left edge of the box.
    x: f32,
    /// Top edge of the box.
    y: f32,
    /// Width of the box.
    width: f32,
    /// Height of the box.
    height: f32,
}

/// Reads one repeated background layer from its four layer properties.
fn layer_from(style: &ComputedStyle<'_>, source: LayerSource<'_>) -> Option<Background> {
    let LayerSource {
        image,
        repeat,
        position,
        size,
        clip,
        x,
        y,
        width,
        height,
    } = source;
    color::parse_gradient(image, width, height)?;
    if repeat.eq_ignore_ascii_case("repeat")
        && (position.is_empty() || position == "0% 0%")
        && size.eq_ignore_ascii_case("auto")
        && clip.eq_ignore_ascii_case("border-box")
    {
        return None;
    }
    let font = font_size_px(style);
    let (border, _) = border(Some(style));
    let area = clip_area(style, x, y, width, height, border, clip);
    let area_width = (area[2] - area[0]).max(0.0);
    let area_height = (area[3] - area[1]).max(0.0);
    let (tile_width, tile_height) = tile_size(size, area_width, area_height, font);
    let (across, down) = tile_offset(
        position,
        area_width - tile_width,
        area_height - tile_height,
        font,
    );
    let (repeat_x, repeat_y) = repeat_axes(repeat);
    Some(Background {
        x: area[0] + across,
        y: area[1] + down,
        width: tile_width,
        height: tile_height,
        repeat_x,
        repeat_y,
        clip: area,
    })
}

/// Returns the area that `background-clip` keeps: the border box, the padding
/// box or the content box, as `left`, `top`, `right`, `bottom`.
pub(crate) fn clip_area(
    style: &ComputedStyle<'_>,
    x: f32,
    y: f32,
    width: f32,
    height: f32,
    border: f32,
    clip: &str,
) -> [f32; 4] {
    let padding = |property: PropertyId| length_px(Some(style), property, width).unwrap_or(0.0);
    let inset = if clip.eq_ignore_ascii_case("content-box") {
        [
            border + padding(PropertyId::PaddingLeft),
            border + padding(PropertyId::PaddingTop),
            border + padding(PropertyId::PaddingRight),
            border + padding(PropertyId::PaddingBottom),
        ]
    } else if clip.eq_ignore_ascii_case("padding-box") {
        [border, border, border, border]
    } else {
        [0.0, 0.0, 0.0, 0.0]
    };
    [
        x + inset[0],
        y + inset[1],
        x + width - inset[2],
        y + height - inset[3],
    ]
}

/// Returns the size of one tile from `background-size`.
fn tile_size(size: &str, area_width: f32, area_height: f32, font: f32) -> (f32, f32) {
    let mut words = size.split_whitespace();
    let first = words.next().unwrap_or("auto");
    let second = words.next().unwrap_or("auto");
    let width = extent(first, area_width, font);
    let height = if second.eq_ignore_ascii_case("auto") && first.eq_ignore_ascii_case("auto") {
        area_height
    } else {
        extent(second, area_height, font)
    };
    (width.max(0.0), height.max(0.0))
}

/// Returns one axis of a tile size, where `auto`, `cover` and `contain` fill.
fn extent(word: &str, area: f32, font: f32) -> f32 {
    if let Some(percent) = word.strip_suffix('%') {
        return percent
            .trim()
            .parse::<f32>()
            .map_or(area, |value| area * value / 100.0);
    }
    if let Some(length) = Length::read(word, font) {
        return length.resolve(area).unwrap_or(area);
    }
    area
}

/// Returns the offset of the first tile inside its area, from
/// `background-position`, where a percentage places the free space.
pub(crate) fn tile_offset(position: &str, free_x: f32, free_y: f32, font: f32) -> (f32, f32) {
    let mut words = position.split_whitespace();
    let first = words.next().unwrap_or("0%");
    let second = words.next();
    let vertical = first.eq_ignore_ascii_case("top") || first.eq_ignore_ascii_case("bottom");
    let across = if vertical {
        free_x / 2.0
    } else {
        place(first, free_x, font).unwrap_or(0.0)
    };
    let down = match second {
        Some(word) => place(word, free_y, font).unwrap_or(0.0),
        None if vertical => place(first, free_y, font).unwrap_or(0.0),
        None => free_y / 2.0,
    };
    (across, down)
}

/// Returns one offset of a tile from one `background-position` word.
fn place(word: &str, free: f32, font: f32) -> Option<f32> {
    if word.eq_ignore_ascii_case("left") || word.eq_ignore_ascii_case("top") {
        return Some(0.0);
    }
    if word.eq_ignore_ascii_case("center") {
        return Some(free / 2.0);
    }
    if word.eq_ignore_ascii_case("right") || word.eq_ignore_ascii_case("bottom") {
        return Some(free);
    }
    if let Some(percent) = word.strip_suffix('%') {
        return percent
            .trim()
            .parse::<f32>()
            .ok()
            .map(|value| free * value / 100.0);
    }
    Length::read(word, font).and_then(|length| length.resolve(free))
}

/// Returns whether a tile repeats across and down, from `background-repeat`.
///
/// `space` and `round` repeat like `repeat`: this slice puts the tiles edge to
/// edge and does not spread the leftover space.
pub(crate) fn repeat_axes(repeat: &str) -> (bool, bool) {
    let mut words = repeat.split_whitespace();
    let first = words.next().unwrap_or("repeat");
    let second = words.next();
    if let Some(second) = second {
        return (repeats(first), repeats(second));
    }
    if first.eq_ignore_ascii_case("no-repeat") {
        (false, false)
    } else if first.eq_ignore_ascii_case("repeat-x") {
        (true, false)
    } else if first.eq_ignore_ascii_case("repeat-y") {
        (false, true)
    } else {
        (true, true)
    }
}

/// Reports whether one word of `background-repeat` repeats its axis.
fn repeats(word: &str) -> bool {
    !word.eq_ignore_ascii_case("no-repeat")
}
