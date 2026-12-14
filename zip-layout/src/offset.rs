//! Reading `offset-path` into the matrix that moves a box along it.
//!
//! The reader turns `offset-path`, `offset-distance` and `offset-rotate` into
//! the affine map that the painter already applies: the box goes to the point
//! of the path at that distance, and turns to the tangent of the path there.
//! CSS applies this map before `transform`, so `style.rs` composes the two.
//!
//! Two shapes are read: a ray, `ray(<angle> [closest-side|farthest-side|sides]
//! [contain])`, and a polyline, `path("M … L … H … V … Z")`. A curve command
//! (`C`, `S`, `Q`, `T`, `A`), a basic shape (`circle`, `ellipse`, `inset`,
//! `xywh`) and an `url()` give no matrix at all, never a partial one, because a
//! wrong matrix paints a wrong page.
//!
//! The ray is measured from the top left of the box, which is what a page that
//! declares `offset-position: normal` gets, and its size keywords measure the
//! distance to the sides of the containing block, which is what the WPT cases
//! expect.

use crate::types::Transform;
use crate::{ROOT_FONT, pixel};
mod path;

use path::{point_on, polyline};
use zip_style::{ComputedStyle, PropertyId};

/// Where a box sits, so a percentage of a path can resolve.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Place {
    /// Left edge of the border box, in viewport pixels.
    pub(crate) x: f32,
    /// Top edge of the border box, in viewport pixels.
    pub(crate) y: f32,
    /// Width of the border box, in CSS pixels.
    pub(crate) width: f32,
    /// Height of the border box, in CSS pixels.
    pub(crate) height: f32,
    /// Font size of the element, for `em` and `ch`.
    pub(crate) font: f32,
    /// The containing block as `left`, `top`, `width`, `height`, when known.
    pub(crate) containing: Option<[f32; 4]>,
}

/// One point of a path and the direction of the path there.
#[derive(Clone, Copy, Debug)]
pub(super) struct Along {
    /// Offset from the top left of the box, across.
    x: f32,
    /// Offset from the top left of the box, down.
    y: f32,
    /// Tangent of the path at that point, clockwise from the `x` axis.
    angle: f32,
}

/// Returns the matrix of a box that follows an offset path, with its pivot
/// already applied, or `None` when the page declares no path this reader can
/// use.
pub(crate) fn of(style: &ComputedStyle<'_>, place: Place) -> Option<Transform> {
    let declared = style.get(PropertyId::OffsetPath).trim();
    if declared.is_empty() || declared.eq_ignore_ascii_case("none") {
        return None;
    }
    let distance = style.get(PropertyId::OffsetDistance).trim();
    let rotate = style.get(PropertyId::OffsetRotate).trim();
    // The point is on the path; the angle only turns the box around it, so an
    // `offset-rotate` that overrides the tangent keeps the point on the path.
    let along = if let Some(ray) = ray(declared, place) {
        let travelled = travel(distance, ray.length, place, false)?;
        Along {
            x: travelled * ray.angle.cos(),
            y: travelled * ray.angle.sin(),
            angle: ray.angle,
        }
    } else {
        let points = polyline(declared)?;
        point_on(&points, distance, place)?
    };
    let angle = rotate_angle(rotate, along.angle)?;
    Some(pivot(
        along,
        angle,
        origin(style, place.width, place.height),
    ))
}

/// Builds the matrix that puts the box at `along` and turns it to `angle`
/// around `origin`.
///
/// The box rotates about its own origin, which sits on the point of the path,
/// so the point itself is not turned: it is added after the rotation.
fn pivot(along: Along, angle: f32, origin: [f32; 2]) -> Transform {
    let (sin, cos) = angle.sin_cos();
    let (a, b, c, d) = (cos, sin, -sin, cos);
    let (x, y) = (origin[0], origin[1]);
    Transform {
        a,
        b,
        c,
        d,
        e: along.x + x - (a * x + c * y),
        f: along.y + y - (b * x + d * y),
        origin,
    }
}

/// Reads `transform-origin`, in CSS pixels from the top left of the box.
///
/// This repeats the reading of `transform.rs`: the offset matrix needs the
/// pivot even when the page declares no `transform`, and a `Transform` keeps
/// only the pivoted matrix.
fn origin(style: &ComputedStyle<'_>, width: f32, height: f32) -> [f32; 2] {
    let text = style.get(PropertyId::TransformOrigin);
    let mut words = text.split_whitespace();
    let first = words.next().unwrap_or("50%");
    let second = words.next();
    let vertical = first.eq_ignore_ascii_case("top") || first.eq_ignore_ascii_case("bottom");
    let across = match second {
        Some(second) if vertical => place(second, width),
        Some(second) => place(first, width).or_else(|| place(second, width)),
        None if vertical => Some(width / 2.0),
        None => place(first, width),
    };
    let down = match second {
        Some(_) if vertical => place(first, height),
        Some(second) => place(second, height),
        None if vertical => place(first, height),
        None => Some(height / 2.0),
    };
    [
        across
            .filter(|value| value.is_finite())
            .unwrap_or(width / 2.0),
        down.filter(|value| value.is_finite())
            .unwrap_or(height / 2.0),
    ]
}

/// Returns one coordinate of `transform-origin`.
fn place(word: &str, extent: f32) -> Option<f32> {
    if word.eq_ignore_ascii_case("left") || word.eq_ignore_ascii_case("top") {
        return Some(0.0);
    }
    if word.eq_ignore_ascii_case("center") {
        return Some(extent / 2.0);
    }
    if word.eq_ignore_ascii_case("right") || word.eq_ignore_ascii_case("bottom") {
        return Some(extent);
    }
    if let Some(percent) = word.strip_suffix('%') {
        return percent
            .trim()
            .parse::<f32>()
            .ok()
            .map(|value| extent * value / 100.0);
    }
    pixel(word)
}

/// A ray: its angle and its length in pixels.
struct Ray {
    /// Direction of the ray, clockwise from the `x` axis.
    angle: f32,
    /// Length of the ray in pixels, infinite when the ray leaves the containing
    /// block or when no containing block is known.
    length: f32,
}

/// Reads `ray(<angle> [<size>] [contain])`.
fn ray(text: &str, place: Place) -> Option<Ray> {
    let inner = text.strip_prefix("ray(")?.strip_suffix(')')?;
    let mut words = inner.split_whitespace();
    let angle = angle(words.next()?)? - std::f32::consts::FRAC_PI_2;
    let mut size = None;
    for word in words {
        if word.eq_ignore_ascii_case("contain") {
            continue;
        }
        size = Some(word.to_ascii_lowercase());
    }
    let length = match size.as_deref() {
        Some("closest-side") => {
            place.containing?;
            edge(place).into_iter().fold(f32::INFINITY, f32::min)
        }
        Some("farthest-side") => {
            place.containing?;
            edge(place).into_iter().fold(0.0, f32::max)
        }
        Some("closest-corner") => corner(place).into_iter().fold(f32::INFINITY, f32::min),
        Some("farthest-corner") => corner(place).into_iter().fold(0.0, f32::max),
        Some("sides") | None => side(place, angle),
        Some(_) => return None,
    };
    Some(Ray { angle, length })
}

/// Returns the four distances from the top left of the box to the sides of its
/// containing block: left, top, right, bottom.
fn edge(place: Place) -> [f32; 4] {
    match place.containing {
        Some([x, y, width, height]) => [
            (place.x - x).max(0.0),
            (place.y - y).max(0.0),
            (x + width - place.x).max(0.0),
            (y + height - place.y).max(0.0),
        ],
        None => [f32::INFINITY; 4],
    }
}

/// Returns the four distances from the top left of the box to the corners of
/// its containing block.
fn corner(place: Place) -> [f32; 4] {
    let [left, top, right, bottom] = edge(place);
    [
        (left * left + top * top).sqrt(),
        (right * right + top * top).sqrt(),
        (left * left + bottom * bottom).sqrt(),
        (right * right + bottom * bottom).sqrt(),
    ]
}

/// Returns where a ray of that direction leaves the containing block.
fn side(place: Place, angle: f32) -> f32 {
    let [left, top, right, bottom] = edge(place);
    let (cos, sin) = (angle.cos(), angle.sin());
    let mut best = f32::INFINITY;
    for (distance, direction) in [(left, -cos), (right, cos), (top, -sin), (bottom, sin)] {
        if direction > 1.0e-6 {
            best = best.min(distance / direction);
        }
    }
    best
}

/// Reads `offset-distance` as a distance in pixels along the path.
///
/// A percentage of the path length is wrapped on a closed path and clamped on
/// an open one, as CSS says.
pub(super) fn travel(text: &str, length: f32, place: Place, closed: bool) -> Option<f32> {
    let word = text.trim();
    let value = if word.is_empty() || word.eq_ignore_ascii_case("auto") {
        0.0
    } else if let Some(percent) = word.strip_suffix('%') {
        percent.trim().parse::<f32>().ok()? / 100.0 * length
    } else {
        length_of(word, place)?
    };
    if !value.is_finite() {
        return None;
    }
    if length <= 0.0 {
        return Some(0.0);
    }
    if closed {
        Some(value.rem_euclid(length))
    } else {
        Some(value.clamp(0.0, length))
    }
}

/// Returns one length in CSS pixels, against the font size of the element.
fn length_of(word: &str, place: Place) -> Option<f32> {
    let word = word.trim();
    if let Some(pixels) = pixel(word) {
        return Some(pixels);
    }
    for (suffix, unit) in [("rem", ROOT_FONT), ("em", place.font), ("ch", place.font)] {
        if let Some(number) = word.strip_suffix(suffix) {
            return number.trim().parse::<f32>().ok().map(|value| value * unit);
        }
    }
    None
}

/// Reads `offset-rotate` against the tangent of the path.
///
/// `auto` turns the box to the tangent, `reverse` turns it the other way, a
/// bare angle replaces the tangent and `auto <angle>` adds to it.
fn rotate_angle(text: &str, tangent: f32) -> Option<f32> {
    let text = text.trim();
    if text.is_empty() || text.eq_ignore_ascii_case("auto") {
        return Some(tangent);
    }
    if text.eq_ignore_ascii_case("reverse") {
        return Some(tangent + std::f32::consts::PI);
    }
    if let Some(rest) = text
        .strip_prefix("auto")
        .or_else(|| text.strip_prefix("AUTO"))
    {
        let extra = angle(rest.trim())?;
        return Some(tangent + extra);
    }
    angle(text)
}

/// Reads an angle in radians: `deg`, `rad`, `grad` or `turn`, or a bare zero.
fn angle(word: &str) -> Option<f32> {
    let word = word.trim();
    if word == "0" || word == "0.0" {
        return Some(0.0);
    }
    for (suffix, factor) in [
        ("deg", std::f32::consts::PI / 180.0),
        ("grad", std::f32::consts::PI / 200.0),
        ("turn", std::f32::consts::TAU),
        ("rad", 1.0),
    ] {
        if let Some(value) = word.strip_suffix(suffix) {
            return value.trim().parse::<f32>().ok().map(|value| value * factor);
        }
    }
    None
}
