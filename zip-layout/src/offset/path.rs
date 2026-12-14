//! The polyline of a `path()` value of `offset-path`.
//!
//! Only the line commands are read. A curve gives nothing, because a flattened
//! curve that is a pixel off is a wrong page, and the suite has no case that
//! needs one yet.

use super::{Along, Place, travel};

/// One point of a polyline and its tangent.
#[derive(Clone, Copy, Debug)]
pub(super) struct Step {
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
pub(super) fn point_on(points: &[Step], distance: &str, place: Place) -> Option<Along> {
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
pub(super) fn polyline(text: &str) -> Option<Vec<Step>> {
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
    /// A path command, as written: `M` is absolute and `m` is relative.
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
            // The case tells an absolute command from a relative one, so it is
            // kept here and read in `run`.
            result.push(Token::Command(byte as char));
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
