//! Orders the items of one line from left to right with the bidi algorithm.
//!
//! The slice keeps the strong directions of letters, lets neutral runs follow
//! their neighbours or the paragraph direction, and applies the level
//! reordering of UAX #9. It is enough for mixed left-to-right and right-to-left
//! text in the reftests this pass covers; it does not read explicit embedding
//! controls or numbers as a separate class.

use super::lines::Placed;
use super::style::{WhiteSpace, is_rtl_character};

/// The strong direction of one item.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Class {
    /// Left-to-right.
    Ltr,
    /// Right-to-left.
    Rtl,
    /// Neutral.
    Neutral,
}

/// Returns the indices of `placed` in visual left-to-right order.
///
/// `rtl` is the paragraph direction of the line.
pub(super) fn visual_order(placed: &[Placed], rtl: bool, override_dir: bool) -> Vec<usize> {
    let mut order: Vec<usize> = (0..placed.len()).collect();
    if placed.len() <= 1 {
        return order;
    }
    let base = if rtl { Class::Rtl } else { Class::Ltr };
    if override_dir {
        let level = if rtl { 1 } else { 0 };
        if level == 1 {
            order.reverse();
        }
        return order;
    }
    let mut classes: Vec<Option<Class>> = placed
        .iter()
        .map(|item| {
            item.character.map(|character| {
                if is_rtl_character(character) {
                    Class::Rtl
                } else if character.is_alphabetic() || character.is_ascii_digit() {
                    Class::Ltr
                } else {
                    Class::Neutral
                }
            })
        })
        .collect();
    if classes.iter().all(|class| class.is_none()) {
        classes.fill(Some(base));
        return order;
    }
    let mut index = 0;
    while index < placed.len() {
        if classes[index].is_some() {
            index += 1;
            continue;
        }
        let start = index;
        while index < placed.len() && classes[index].is_none() {
            index += 1;
        }
        let end = index;
        let before = (0..start).rev().find_map(|position| classes[position]);
        let after = (end..placed.len()).find_map(|position| classes[position]);
        // A `break-spaces` space at the end of a line keeps the direction of
        // the text before it; other trailing white space takes the paragraph
        // direction, as UAX #9 resets it.
        let trailing_break_spaces = end == placed.len()
            && placed
                .last()
                .is_some_and(|placed| placed.style.white_space == WhiteSpace::BreakSpaces);
        let resolved = match (before, after) {
            (Some(a), Some(b)) if a == b => a,
            (Some(a), None) if trailing_break_spaces => a,
            _ => base,
        };
        for class in &mut classes[start..end] {
            *class = Some(resolved);
        }
    }
    let level_of = |class: Class| match (class, rtl) {
        (Class::Ltr, false) => 0_u8,
        (Class::Ltr, true) => 2,
        (Class::Rtl, _) => 1,
        (Class::Neutral, true) => 1,
        (Class::Neutral, false) => 0,
    };
    let levels: Vec<u8> = classes
        .iter()
        .map(|class| level_of(class.unwrap_or(base)))
        .collect();
    let highest = levels.iter().copied().max().unwrap_or(0);
    for level in (1..=highest).rev() {
        let mut position = 0;
        while position < order.len() {
            if levels[order[position]] >= level {
                let start = position;
                while position < order.len() && levels[order[position]] >= level {
                    position += 1;
                }
                order[start..position].reverse();
            } else {
                position += 1;
            }
        }
    }
    order
}
