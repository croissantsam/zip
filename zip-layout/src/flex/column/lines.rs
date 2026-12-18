//! Line breaking for a wrapping column container.

use crate::flex::items::{Item, vertical_outer};
use zip_style::ComputedStyles;

/// Breaks the items into lines from their measured heights.
///
/// A line takes an item when its height and the row gap still fit the content
/// height. Without a height there is nothing to break against.
pub(super) fn break_lines(
    items: &[Item],
    styles: &ComputedStyles<'_>,
    base: f32,
    available: Option<f32>,
    gap: f32,
) -> Vec<Vec<usize>> {
    let Some(available) = available else {
        return vec![(0..items.len()).collect()];
    };
    let mut groups: Vec<Vec<usize>> = Vec::new();
    let mut used = 0.0f32;
    for (index, item) in items.iter().enumerate() {
        let outer = vertical_outer(styles.get(item.node), item, base);
        let overflows = match groups.last() {
            Some(group) => !group.is_empty() && used + gap + outer > available + 0.01,
            None => false,
        };
        if let Some(group) = groups.last_mut() {
            if overflows {
                groups.push(vec![index]);
                used = outer;
            } else {
                if !group.is_empty() {
                    used += gap;
                }
                group.push(index);
                used += outer;
            }
        } else {
            groups.push(vec![index]);
            used = outer;
        }
    }
    groups
}

/// Splits the items into the fewest lines with the smallest maximum height.
///
/// `balance` asks the lines to be similar in height rather than packed full.
/// Every candidate line count gets an even split of the items; the first split
/// whose lines fit the content height wins.
pub(super) fn balance_lines(
    items: &[Item],
    styles: &ComputedStyles<'_>,
    base: f32,
    available: f32,
    gap: f32,
) -> Vec<Vec<usize>> {
    let count = items.len();
    if count == 0 {
        return Vec::new();
    }
    let height = |index: usize| vertical_outer(styles.get(items[index].node), &items[index], base);
    for lines in 1..=count {
        let share = count.div_ceil(lines);
        let mut groups: Vec<Vec<usize>> = Vec::new();
        let mut fits = true;
        for group in (0..count).collect::<Vec<_>>().chunks(share) {
            let used: f32 = group.iter().map(|&index| height(index)).sum::<f32>()
                + gap * group.len().saturating_sub(1) as f32;
            if used > available + 0.01 {
                fits = false;
                break;
            }
            groups.push(group.to_vec());
        }
        if fits {
            return groups;
        }
    }
    vec![(0..count).collect()]
}
