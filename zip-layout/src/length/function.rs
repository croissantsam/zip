//! The `min()`, `max()` and `clamp()` length functions.
//!
//! Every argument is kept as a pixel part plus a percentage part, because a
//! percentage inside the list resolves against the base of the caller, and the
//! comparison needs that base. Four arguments fit; a longer list is not read.

use super::Length;
use super::calc::{Sum, arguments, expression};

/// The three length functions that compare their arguments.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Function {
    /// The smallest of the arguments.
    Min,
    /// The largest of the arguments.
    Max,
    /// The middle argument, kept between the other two.
    Clamp,
}

/// Reads a `min()`, `max()` or `clamp()` into a length.
///
/// `min()` and `max()` take at least two arguments and `clamp()` takes three,
/// as CSS says; a longer list than this reader holds gives nothing.
pub(super) fn read(kind: &str, inside: &str, font_size: f32) -> Option<Length> {
    let mut text = [""; 4];
    let count = arguments(inside, &mut text)?;
    let fewest = if kind == "clamp" { 3 } else { 2 };
    if count < fewest || (kind == "clamp" && count != 3) {
        return None;
    }
    let mut args = [Sum::default(); 4];
    for (slot, argument) in args.iter_mut().take(count).zip(text) {
        *slot = expression(argument, font_size)?;
    }
    let kind = match kind {
        "min" => Function::Min,
        "max" => Function::Max,
        _ => Function::Clamp,
    };
    Some(Length::Function {
        kind,
        count: u8::try_from(count).ok()?,
        args,
    })
}

/// Picks one value out of the arguments of a length function.
///
/// `clamp()` keeps the middle argument between the other two, and a low bound
/// above the high one wins, as CSS says.
pub(super) fn resolve(kind: Function, count: u8, args: &[Sum; 4], base: f32) -> Option<f32> {
    let mut values = [0.0; 4];
    for (index, value) in values.iter_mut().enumerate().take(usize::from(count)) {
        let argument = args.get(index)?;
        let resolved = argument.px + base * argument.percent;
        if !resolved.is_finite() {
            return None;
        }
        *value = resolved;
    }
    let count = usize::from(count);
    let first = *values.first()?;
    let result = match kind {
        Function::Min => values[..count].iter().copied().fold(first, f32::min),
        Function::Max => values[..count].iter().copied().fold(first, f32::max),
        Function::Clamp => {
            let middle = *values.get(1)?;
            let high = *values.get(2)?;
            if middle < first {
                first
            } else if middle > high {
                high
            } else {
                middle
            }
        }
    };
    result.is_finite().then_some(result)
}
