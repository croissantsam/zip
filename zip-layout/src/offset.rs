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
struct Along {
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
    let along = if let Some(ray) = ray(declared, place) {
        let angle = rotate_angle(rotate, ray.angle)?;
        let travelled = travel(distance, ray.length, place, false)?;
        Along {
            x: travelled * angle.cos(),
            y: travelled * angle.sin(),
            angle,
        }
    } else {
        let points = polyline(declared)?;
        let point = point_on(&points, distance, place)?;
        let angle = rotate_angle(rotate, point.angle)?;
        Along {
            x: point.x,
            y: point.y,
            angle,
        }
    };
    Some(pivot(along, origin(style, place.width, place.height)))
}

/// Builds the matrix that puts the box at `along`, turned to its angle, and
/// pivots it on `origin`.
fn pivot(along: Along, origin: [f32; 2]) -> Transform {
    let (sin, cos) = along.angle.sin_cos();
    let (a, b, c, d) = (cos, sin, -sin, cos);
    // The point of the path is applied inside the rotation, so the box lands on
    // it and turns around its own transform-origin.
    let e = a * along.x + c * along.y;
    let f = b * along.x + d * along.y;
    let (x, y) = (origin[0], origin[1]);
    Transform {
        a,
        b,
        c,
        d,
        e: e + x - (a * x + c * y),
        f: f + y - (b * x + d * y),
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
        across.filter(|value| value.is_finite()).unwrap_or(width / 2.0),
        down.filter(|value| value.is_finite()).unwrap_or(height / 2.0),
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
fn travel(text: &str, length: f32, place: Place, closed: bool) -> Option<f32> {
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

/// One point of a polyline and its tangent.
#[derive(Clone, Copy, Debug)]
struct Step {
    /// Offset across, from the top left of the box.
    x: f32,
    /// Offset down.
    y: f32,
    /// Tangent at that point.
    angle: f32,
    /// Distance from the start of the path.
    length: f32,
}

/// Returns the point of a polyline at one `offset-distance`.
fn point_on(points: &[Step], distance: &str, place: Place) -> Option<Along> {
    let total = points.last()?.length;
    let travelled = travel(distance, total, place, closes(points))?;
    let mut previous = *points.first()?;
    for step in points.iter().skip(1) {
        if travelled <= step.length + 1.0e-4 {
            let span = step.length - previous.length;
            let share = if span > 0.0 {
                ((travelled - previous.length) / span).clamp(0.0, 1.0)
            } else {
                0.0
            };
            return Some(Along {
                x: previous.x + (step.x - previous.x) * share,
                y: previous.y + (step.y - previous.y) * share,
                angle: step.angle,
            });
        }
        previous = *step;
    }
    Some(Along {
        x: previous.x,
        y: previous.y,
        angle: previous.angle,
    })
}

/// Reports whether a path ends on its first point, which makes it closed.
fn closes(points: &[Step]) -> bool {
    match (points.first(), points.last()) {
        (Some(first), Some(last)) => {
            points.len() > 2
                && (first.x - last.x).abs() < 1.0e-4
                && (first.y - last.y).abs() < 1.0e-4
        }
        _ => false,
    }
}

/// Reads a `path("…")` into its vertices.
///
/// Only the line commands are read: `M`, `L`, `H`, `V` and their relative
/// forms, plus `Z`. A path that holds a curve gives nothing.
fn polyline(text: &str) -> Option<Vec<Step>> {
    let inner = text.strip_prefix("path(")?.strip_suffix(')')?;
    let inner = inner
        .trim()
        .trim_matches(|character| character == '"' || character == '\'');
    let mut steps: Vec<Step> = Vec::new();
    let mut cursor = [0.0_f32, 0.0_f32];
    let mut start = cursor;
    let mut length = 0.0_f32;
    let mut current: Option<char> = None;
    let mut numbers: Vec<f32> = Vec::new();
    for token in tokens(inner)? {
        match token {
            Token::Command(command) => {
                if let Some(previous) = current {
                    run(
                        previous,
                        &numbers,
                        &mut cursor,
                        &mut start,
                        &mut length,
                        &mut steps,
                    )?;
                }
                numbers.clear();
                current = Some(command);
            }
            Token::Number(number) => numbers.push(number),
        }
    }
    if let Some(previous) = current {
        run(
            previous,
            &numbers,
            &mut cursor,
            &mut start,
            &mut length,
            &mut steps,
        )?;
    }
    (steps.len() >= 2).then_some(steps)
}

/// One token of a path: a command letter or a number.
enum Token {
    /// A path command, upper case.
    Command(char),
    /// One number of the command.
    Number(f32),
}

/// Splits a path into commands and numbers.
fn tokens(text: &str) -> Option<Vec<Token>> {
    let mut result = Vec::new();
    let bytes = text.as_bytes();
    let mut index = 0;
    while index < bytes.len() {
        let byte = bytes[index];
        if byte.is_ascii_whitespace() || byte == b',' {
            index += 1;
        } else if byte.is_ascii_alphabetic() {
            result.push(Token::Command(byte.to_ascii_uppercase() as char));
            index += 1;
        } else {
            let start = index;
            if byte == b'-' || byte == b'+' {
                index += 1;
            }
            while index < bytes.len() && (bytes[index].is_ascii_digit() || bytes[index] == b'.') {
                index += 1;
            }
            let number = text.get(start..index)?.parse::<f32>().ok()?;
            result.push(Token::Number(number));
        }
    }
    Some(result)
}

/// Applies one command with its numbers.
fn run(
    command: char,
    numbers: &[f32],
    cursor: &mut [f32; 2],
    start: &mut [f32; 2],
    length: &mut f32,
    steps: &mut Vec<Step>,
) -> Option<()> {
    let relative = command.is_ascii_lowercase();
    let command = command.to_ascii_uppercase();
    let mut index = 0;
    match command {
        'M' => {
            let first = [
                numbers.first()? + if relative { cursor[0] } else { 0.0 },
                *numbers.get(1)? + if relative { cursor[1] } else { 0.0 },
            ];
            *cursor = first;
            *start = first;
            steps.push(Step {
                x: first[0],
                y: first[1],
                angle: 0.0,
                length: *length,
            });
            index = 2;
            while index + 1 < numbers.len() {
                let next = [
                    numbers[index] + if relative { cursor[0] } else { 0.0 },
                    numbers[index + 1] + if relative { cursor[1] } else { 0.0 },
                ];
                let from = *cursor;
                *cursor = next;
                push(steps, next, from, length);
                index += 2;
            }
        }
        'L' | 'H' | 'V' => {
            while index < numbers.len() {
                let next = match command {
                    'H' => [
                        numbers[index] + if relative { cursor[0] } else { 0.0 },
                        cursor[1],
                    ],
                    'V' => [
                        cursor[0],
                        numbers[index] + if relative { cursor[1] } else { 0.0 },
                    ],
                    _ => [
                        numbers[index] + if relative { cursor[0] } else { 0.0 },
                        *numbers.get(index + 1)? + if relative { cursor[1] } else { 0.0 },
                    ],
                };
                let from = *cursor;
                *cursor = next;
                push(steps, next, from, length);
                index += match command {
                    'L' => 2,
                    _ => 1,
                };
            }
        }
        'Z' => {
            let from = *cursor;
            *cursor = *start;
            if (from[0] - start[0]).abs() > 1.0e-4 || (from[1] - start[1]).abs() > 1.0e-4 {
                push(steps, *start, from, length);
            }
        }
        _ => return None,
    }
    Some(())
}

/// Appends one vertex and the length of its segment.
fn push(steps: &mut Vec<Step>, at: [f32; 2], from: [f32; 2], length: &mut f32) {
    let dx = at[0] - from[0];
    let dy = at[1] - from[1];
    *length += (dx * dx + dy * dy).sqrt();
    steps.push(Step {
        x: at[0],
        y: at[1],
        angle: dy.atan2(dx),
        length: *length,
    });
}
