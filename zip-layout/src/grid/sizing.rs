//! Sizing the column and row tracks of a grid.

use super::tracks::{share_free, span_size};
use crate::grid_style::Track;

/// Sizes the columns of the grid and returns their used widths.
pub(super) fn size_columns(
    tracks: &[Track],
    available: f32,
    gap: f32,
    intrinsics: &[(usize, usize, f32, f32)],
    definite: bool,
    stretch: bool,
) -> Vec<f32> {
    let mut sizes: Vec<f32> = tracks
        .iter()
        .map(|track| match *track {
            Track::Px(value) => value,
            Track::Flex { min, .. } => min,
            Track::Auto { min, .. } => min,
        })
        .collect();
    let mut limits: Vec<Option<f32>> = sizes.iter().map(|size| Some(*size)).collect();
    // An `auto` track takes the minimum contribution of the single-span items
    // as its base size, and their maximum contribution as its growth limit.
    for &(col, span, min, max) in intrinsics {
        if span != 1 {
            continue;
        }
        let Some(track) = tracks.get(col) else {
            continue;
        };
        if matches!(track, Track::Auto { .. }) {
            sizes[col] = sizes[col].max(min);
            let limit = limits[col].unwrap_or(sizes[col]);
            limits[col] = Some(limit.max(max).max(sizes[col]));
        }
    }
    // An item spanning several tracks adds its deficit to the auto tracks of
    // its span, first for its minimum and then for its maximum contribution.
    for &(col, span, min, max) in intrinsics {
        if span <= 1 {
            continue;
        }
        let autos: Vec<usize> = (col..(col + span).min(tracks.len()))
            .filter(|index| matches!(tracks.get(*index), Some(Track::Auto { .. })))
            .collect();
        if autos.is_empty() {
            continue;
        }
        let current = span_size(&sizes, col, span, gap);
        if min > current {
            let share = (min - current) / autos.len() as f32;
            for &index in &autos {
                sizes[index] += share;
            }
        }
        let current_limit: f32 = (col..(col + span).min(tracks.len()))
            .map(|index| limits[index].unwrap_or(sizes[index]))
            .sum::<f32>()
            + gap * (span.saturating_sub(1)) as f32;
        if max > current_limit {
            let share = (max - current_limit) / autos.len() as f32;
            for &index in &autos {
                let limit = limits[index].unwrap_or(sizes[index]);
                limits[index] = Some(limit + share);
            }
        }
    }
    for (index, track) in tracks.iter().enumerate() {
        if let Track::Auto { max: Some(cap), .. } = track {
            let limit = limits[index].unwrap_or(sizes[index]);
            limits[index] = Some(limit.min(*cap).max(sizes[index]));
            sizes[index] = sizes[index].min(*cap);
        }
    }
    if !definite {
        for (index, track) in tracks.iter().enumerate() {
            if matches!(track, Track::Auto { .. }) {
                sizes[index] = limits[index].unwrap_or(sizes[index]);
            }
        }
    }
    let total_gap = gap * (tracks.len().saturating_sub(1)) as f32;
    if definite {
        let free = (available - total_gap - sizes.iter().sum::<f32>()).max(0.0);
        let autos: Vec<usize> = tracks
            .iter()
            .enumerate()
            .filter(|(_, track)| matches!(track, Track::Auto { .. }))
            .map(|(index, _)| index)
            .collect();
        share_free(&autos, &limits, &mut sizes, free);
    }
    let free = (available - total_gap - sizes.iter().sum::<f32>()).max(0.0);
    let total_fr: f32 = tracks
        .iter()
        .map(|track| match *track {
            Track::Flex { fr, .. } => fr,
            _ => 0.0,
        })
        .sum();
    if total_fr > 0.0 && free > 0.0 {
        for (track, size) in tracks.iter().zip(sizes.iter_mut()) {
            if let Track::Flex { fr, .. } = *track {
                if total_fr >= 1.0 {
                    *size += free * fr / total_fr;
                } else {
                    *size += free * fr;
                }
            }
        }
    } else if stretch && free > 0.0 {
        // Auto tracks share the leftover space, up to a `fit-content()` cap.
        let autos: Vec<usize> = tracks
            .iter()
            .enumerate()
            .filter(|(_, track)| matches!(track, Track::Auto { .. }))
            .map(|(index, _)| index)
            .collect();
        let caps: Vec<Option<f32>> = tracks
            .iter()
            .map(|track| match track {
                Track::Auto { max, .. } => *max,
                _ => Some(f32::NEG_INFINITY),
            })
            .collect();
        share_free(&autos, &caps, &mut sizes, free);
    }
    sizes
}

/// Sizes the rows of the grid and returns their used heights.
pub(super) fn size_rows(
    tracks: &[Track],
    gap: f32,
    intrinsics: &[(usize, usize, f32, f32)],
    definite: Option<f32>,
    stretch: bool,
) -> Vec<f32> {
    let mut sizes: Vec<f32> = tracks
        .iter()
        .map(|track| match *track {
            Track::Px(value) => value,
            Track::Flex { .. } | Track::Auto { .. } => 0.0,
        })
        .collect();
    let mut limits: Vec<Option<f32>> = tracks
        .iter()
        .zip(sizes.iter())
        .map(|(track, size)| match track {
            Track::Auto { max, .. } => Some(max.map_or(*size, |cap| cap.max(*size))),
            _ => Some(*size),
        })
        .collect();
    // Content tracks take the minimum contribution of their items, and the
    // auto tracks record the maximum contribution as their growth limit.
    for &(row, span, min, _max) in intrinsics {
        if span == 0 {
            continue;
        }
        let current = span_size(&sizes, row, span, gap);
        if min <= current {
            continue;
        }
        let content_tracks: Vec<usize> = (row..(row + span).min(tracks.len()))
            .filter(|index| {
                matches!(
                    tracks.get(*index),
                    Some(Track::Auto { .. } | Track::Flex { .. })
                )
            })
            .collect();
        if content_tracks.is_empty() {
            continue;
        }
        let share = (min - current) / content_tracks.len() as f32;
        for index in content_tracks {
            sizes[index] += share;
        }
    }
    for &(row, span, _min, max) in intrinsics {
        if span == 0 {
            continue;
        }
        let autos: Vec<usize> = (row..(row + span).min(tracks.len()))
            .filter(|index| matches!(tracks.get(*index), Some(Track::Auto { .. })))
            .collect();
        if autos.is_empty() {
            continue;
        }
        let current_limit: f32 = (row..(row + span).min(tracks.len()))
            .map(|index| limits[index].unwrap_or(sizes[index]))
            .sum::<f32>()
            + gap * (span.saturating_sub(1)) as f32;
        if max > current_limit {
            let share = (max - current_limit) / autos.len() as f32;
            for index in autos {
                let limit = limits[index].unwrap_or(sizes[index]);
                limits[index] = Some(limit + share);
            }
        }
    }
    for (index, track) in tracks.iter().enumerate() {
        if let Track::Auto { max: Some(cap), .. } = track {
            let limit = limits[index].unwrap_or(sizes[index]);
            limits[index] = Some(limit.min(*cap).max(sizes[index]));
            sizes[index] = sizes[index].min(*cap);
        }
    }
    if definite.is_none() {
        for (index, track) in tracks.iter().enumerate() {
            if matches!(track, Track::Auto { .. } | Track::Flex { .. }) {
                sizes[index] = limits[index].unwrap_or(sizes[index]).max(sizes[index]);
            }
        }
    }
    if let Some(height) = definite {
        let total_gap = gap * (tracks.len().saturating_sub(1)) as f32;
        let free = (height - total_gap - sizes.iter().sum::<f32>()).max(0.0);
        let autos: Vec<usize> = tracks
            .iter()
            .enumerate()
            .filter(|(_, track)| matches!(track, Track::Auto { .. }))
            .map(|(index, _)| index)
            .collect();
        share_free(&autos, &limits, &mut sizes, free);
        let free = (height - total_gap - sizes.iter().sum::<f32>()).max(0.0);
        let total_fr: f32 = tracks
            .iter()
            .map(|track| match *track {
                Track::Flex { fr, .. } => fr,
                _ => 0.0,
            })
            .sum();
        if free > 0.0 && total_fr > 0.0 {
            for (track, size) in tracks.iter().zip(sizes.iter_mut()) {
                if let Track::Flex { fr, .. } = *track {
                    if total_fr >= 1.0 {
                        *size += free * fr / total_fr;
                    } else {
                        *size += free * fr;
                    }
                }
            }
        } else if stretch && free > 0.0 {
            let caps: Vec<Option<f32>> = tracks
                .iter()
                .map(|track| match track {
                    Track::Auto { max, .. } => *max,
                    _ => Some(f32::NEG_INFINITY),
                })
                .collect();
            share_free(&autos, &caps, &mut sizes, free);
        }
    }
    sizes
}
