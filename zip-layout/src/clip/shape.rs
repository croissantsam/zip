//! Readers for the `clip-path` shape functions.

use crate::types::{Clip, MAX_CLIP_POINTS};

/// A clip shape with no pixel, for a `rect()` with reversed edges.
fn empty_clip() -> Clip {
    Clip::Polygon {
        points: [[0.0, 0.0]; MAX_CLIP_POINTS],
        count: 3,
    }
}

/// Reads one shape function in the coordinates of its reference box.
pub(super) fn parse_shape(text: &str, width: f32, height: f32, font: f32) -> Option<Clip> {
    let open = text.find('(')?;
    let name = text.get(..open)?.trim();
    let close = text.rfind(')')?;
    let inside = text.get(open + 1..close)?.trim();
    if name.eq_ignore_ascii_case("polygon") {
        polygon_clip(inside, width, height, font)
    } else if name.eq_ignore_ascii_case("circle") {
        circle_clip(inside, width, height, font)
    } else if name.eq_ignore_ascii_case("ellipse") {
        ellipse_clip(inside, width, height, font)
    } else if name.eq_ignore_ascii_case("inset") {
        inset_clip(inside, width, height, font)
    } else if name.eq_ignore_ascii_case("rect") {
        rect_clip(inside, width, height, font)
    } else if name.eq_ignore_ascii_case("xywh") {
        xywh_clip(inside, width, height, font)
    } else if name.eq_ignore_ascii_case("shape") {
        shape_clip(inside, width, height, font)
    } else {
        None
    }
}

/// Reads the straight-line part of `shape()`: `from`, `hline`, `vline`, `line`
/// and `close`, with the box keywords `left`, `center`, `right`, `top` and
/// `bottom`. An arc or curve gives no clip, never a guessed outline.
fn shape_clip(inside: &str, width: f32, height: f32, font: f32) -> Option<Clip> {
    let mut points = [[0.0; 2]; MAX_CLIP_POINTS];
    let mut count = 0;
    let mut current = [0.0_f32; 2];
    for (index, command) in inside.split(',').enumerate() {
        let words: Vec<&str> = command.split_whitespace().collect();
        let head = words.first().copied().unwrap_or("");
        if index == 0 {
            if !head.eq_ignore_ascii_case("from") || words.len() != 3 {
                return None;
            }
            current = [
                shape_coordinate(words[1], width, font)?,
                shape_coordinate(words[2], height, font)?,
            ];
        } else if head.eq_ignore_ascii_case("close") {
            break;
        } else if head.eq_ignore_ascii_case("hline") {
            if words.len() != 3 || !words[1].eq_ignore_ascii_case("to") {
                return None;
            }
            current = [shape_coordinate(words[2], width, font)?, current[1]];
        } else if head.eq_ignore_ascii_case("vline") {
            if words.len() != 3 || !words[1].eq_ignore_ascii_case("to") {
                return None;
            }
            current = [current[0], shape_coordinate(words[2], height, font)?];
        } else if head.eq_ignore_ascii_case("line") {
            if words.len() != 4 || !words[1].eq_ignore_ascii_case("to") {
                return None;
            }
            current = [
                shape_coordinate(words[2], width, font)?,
                shape_coordinate(words[3], height, font)?,
            ];
        } else {
            return None;
        }
        *points.get_mut(count)? = current;
        count += 1;
    }
    if count < 3 {
        return None;
    }
    Some(Clip::Polygon { points, count })
}

/// Reads one coordinate of `shape()`, where a box keyword names an edge or the
/// centre of the reference box.
fn shape_coordinate(text: &str, base: f32, font: f32) -> Option<f32> {
    if text.eq_ignore_ascii_case("left") || text.eq_ignore_ascii_case("top") {
        Some(0.0)
    } else if text.eq_ignore_ascii_case("center") {
        Some(base * 0.5)
    } else if text.eq_ignore_ascii_case("right") || text.eq_ignore_ascii_case("bottom") {
        Some(base)
    } else {
        coordinate(text, base, font)
    }
}

/// Splits a shape at the `at` keyword: the sizes first, the centre after.
fn split_at(text: &str) -> (&str, &str) {
    match text.split_once(" at ") {
        Some((sizes, at)) => (sizes, at),
        None => (text, ""),
    }
}

/// Reads the centre of a circle or an ellipse: `center` when empty.
fn centre(text: &str, width: f32, height: f32, font: f32) -> Option<[f32; 2]> {
    let text = text.trim();
    if text.is_empty() || text.eq_ignore_ascii_case("center") {
        return Some([width * 0.5, height * 0.5]);
    }
    let mut words = text.split_whitespace();
    let across = words.next()?;
    let down = words.next()?;
    if words.next().is_some() {
        return None;
    }
    Some([
        coordinate(across, width, font)?,
        coordinate(down, height, font)?,
    ])
}

/// Reads `circle(radius at center)`.
///
/// A percentage radius is taken against the smaller side of the box, which is
/// the `closest-side` radius of a centred circle.
fn circle_clip(inside: &str, width: f32, height: f32, font: f32) -> Option<Clip> {
    let (radius, at) = split_at(inside);
    let center = centre(at, width, height, font)?;
    let radius = match radius.trim() {
        "" | "closest-side" => width.min(height) * 0.5,
        "farthest-side" => width.max(height) * 0.5,
        "closest-corner" | "farthest-corner" => (width * 0.5).hypot(height * 0.5),
        text => coordinate(text, width.min(height), font)?,
    };
    Some(Clip::Circle { center, radius })
}

/// Reads `ellipse(rx ry at center)`; a missing radius is `closest-side`.
fn ellipse_clip(inside: &str, width: f32, height: f32, font: f32) -> Option<Clip> {
    let (radii, at) = split_at(inside);
    let center = centre(at, width, height, font)?;
    let mut words = radii.split_whitespace();
    let across = words.next().unwrap_or("closest-side");
    let down = words.next().unwrap_or("closest-side");
    if words.next().is_some() {
        return None;
    }
    let across = match across {
        "closest-side" => width * 0.5,
        text => coordinate(text, width, font)?,
    };
    let down = match down {
        "closest-side" => height * 0.5,
        text => coordinate(text, height, font)?,
    };
    Some(Clip::Ellipse {
        center,
        radii: [across, down],
    })
}

/// Reads `inset(top right bottom left)`, with the margin rule for one to four
/// values and the optional `round` corner radius.
fn inset_clip(inside: &str, width: f32, height: f32, font: f32) -> Option<Clip> {
    let (head, round) = match inside.split_once(" round ") {
        Some((head, radius)) => (head, Some(radius.trim())),
        None => (inside, None),
    };
    let radius = match round {
        Some(text) => coordinate(
            text.split_whitespace().next().unwrap_or("0"),
            width.min(height),
            font,
        )?
        .max(0.0),
        None => 0.0,
    };
    let words: Vec<&str> = head.split_whitespace().collect();
    let sides: [&str; 4] = match words.as_slice() {
        [one] => [one, one, one, one],
        [across, down] => [across, down, across, down],
        [top, across, bottom] => [top, across, bottom, across],
        [top, right, bottom, left] => [top, right, bottom, left],
        _ => return None,
    };
    let top = coordinate(sides[0], height, font)?;
    let right = coordinate(sides[1], width, font)?;
    let bottom = coordinate(sides[2], height, font)?;
    let left = coordinate(sides[3], width, font)?;
    Some(Clip::Inset {
        left,
        top,
        right,
        bottom,
        radius,
    })
}

/// Reads `rect(top right bottom left)`, whose edges are coordinates from the
/// top left of the reference box. `auto` takes the opposite edge.
fn rect_clip(inside: &str, width: f32, height: f32, font: f32) -> Option<Clip> {
    let head = inside.split(" round ").next().unwrap_or(inside);
    let words: Vec<&str> = head.split_whitespace().collect();
    let [top, right, bottom, left] = words.as_slice() else {
        return None;
    };
    let top = edge(top, height, 0.0, font)?;
    let right = edge(right, width, width, font)?;
    let bottom = edge(bottom, height, height, font)?;
    let left = edge(left, width, 0.0, font)?;
    if right <= left || bottom <= top {
        return Some(empty_clip());
    }
    Some(Clip::Inset {
        left,
        top,
        right: width - right,
        bottom: height - bottom,

        radius: 0.0,
    })
}

/// Reads `xywh(x y width height)`, with its origin at the reference box top
/// left. A `round` part is dropped as `rect()` does.
fn xywh_clip(inside: &str, width: f32, height: f32, font: f32) -> Option<Clip> {
    let head = inside.split(" round ").next().unwrap_or(inside);
    let words: Vec<&str> = head.split_whitespace().collect();
    let [x, y, w, h] = words.as_slice() else {
        return None;
    };
    let x = coordinate(x, width, font)?;
    let y = coordinate(y, height, font)?;
    let w = coordinate(w, width, font)?;
    let h = coordinate(h, height, font)?;
    if w <= 0.0 || h <= 0.0 {
        return Some(empty_clip());
    }
    Some(Clip::Inset {
        left: x,
        top: y,
        right: width - x - w,
        bottom: height - y - h,

        radius: 0.0,
    })
}

/// Reads one edge of `rect()`: a coordinate or `auto`.
fn edge(word: &str, base: f32, automatic: f32, font: f32) -> Option<f32> {
    if word.eq_ignore_ascii_case("auto") {
        Some(automatic)
    } else {
        coordinate(word, base, font)
    }
}

/// Reads `polygon(...)`: its corners in path order.
fn polygon_clip(inside: &str, width: f32, height: f32, font: f32) -> Option<Clip> {
    let mut points = [[0.0; 2]; MAX_CLIP_POINTS];
    let mut count = 0;
    for part in inside.split(',') {
        let mut words = part.split_whitespace();
        let (Some(across), Some(down)) = (words.next(), words.next()) else {
            // A fill rule such as `evenodd` is one word, and it names no point.
            continue;
        };
        let x = coordinate(across, width, font)?;
        let y = coordinate(down, height, font)?;
        *points.get_mut(count)? = [x, y];
        count += 1;
    }
    if count < 3 {
        return None;
    }
    Some(Clip::Polygon { points, count })
}

/// Reads one coordinate of a polygon or shape: a length, a percentage, a
/// font-relative length, zero or a math function.
fn coordinate(text: &str, base: f32, font: f32) -> Option<f32> {
    crate::color::calc::eval_px(text, base as f64, font as f64, font as f64 * 1.2)
        .map(|value| value as f32)
}
