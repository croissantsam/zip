//! Reading the grid properties from the computed style.
//!
//! The grid pass reads the track templates, the placement of one item, the
//! auto-placement flow, the gaps and the alignment here. Each value is parsed
//! against the content box of the container, which a percentage, an `em` or a
//! `calc()` needs.

use crate::*;
use zip_style::{ComputedStyle, PropertyId};

/// One track of the grid, after its size expression is read.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Track {
    /// A fixed size, in CSS pixels.
    Px(f32),
    /// A flexible track: a minimum in pixels and an `fr` factor.
    Flex {
        /// The minimum size, in CSS pixels.
        min: f32,
        /// The flex factor.
        fr: f32,
    },
    /// A content-sized track: a minimum and an optional maximum.
    Auto {
        /// The minimum size, in CSS pixels.
        min: f32,
        /// The maximum size, when the template names one.
        max: Option<f32>,
    },
}

/// One line of a `grid-row` or `grid-column` placement.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Line {
    /// `auto`, or a named line this slice does not know.
    Auto,
    /// An explicit line number, which may be negative.
    Number(i32),
    /// `span n`: a count of tracks.
    Span(u32),
}

/// How `grid-auto-flow` places an item without a definite position.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Flow {
    /// True when the flow advances in columns and grows new columns.
    pub(crate) column: bool,
    /// True when `dense` packs later items into earlier holes.
    pub(crate) dense: bool,
}

/// How one item sits inside its grid area.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Align {
    /// At the start edge.
    Start,
    /// In the middle.
    Center,
    /// At the end edge.
    End,
    /// Filled to the area.
    Stretch,
}

/// How the tracks sit inside the grid container.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ContentAlign {
    /// Packed at the start; `normal` stretches the auto tracks first.
    Start,
    /// Packed at the end.
    End,
    /// Packed in the middle.
    Center,
    /// Stretched to the container.
    Stretch,
    /// Equal space between the tracks.
    Between,
    /// Equal space around each track.
    Around,
    /// Equal space around and between the tracks.
    Evenly,
}

/// Reports whether the content of this box is a grid.
pub(crate) fn is_grid(style: Option<&ComputedStyle<'_>>) -> bool {
    let Some(style) = style else {
        return false;
    };
    let text = style.get(PropertyId::Display);
    let text = text.trim();
    text.eq_ignore_ascii_case("grid")
        || text.eq_ignore_ascii_case("inline-grid")
        || text.eq_ignore_ascii_case("inline grid")
        || text.eq_ignore_ascii_case("grid-lanes")
        || text.eq_ignore_ascii_case("inline-grid-lanes")
        || text.eq_ignore_ascii_case("inline grid-lanes")
}

/// Returns the intrinsic content width of a grid container when every column
/// track is a fixed size, for a float or positioned box that shrinks to fit.
pub(crate) fn intrinsic_width(style: Option<&ComputedStyle<'_>>, available: f32) -> Option<f32> {
    let gap = gap(style, true, available, None);
    let (tracks, fit) = marked_tracks(style, PropertyId::GridTemplateColumns, available, true, gap);
    if tracks.is_empty() || fit.iter().any(|eligible| *eligible) {
        return None;
    }
    let mut total = 0.0;
    for track in &tracks {
        match track {
            Track::Px(size) => total += size,
            _ => return None,
        }
    }
    Some(total + gap * (tracks.len().saturating_sub(1)) as f32)
}

/// Reads one placement line from its declared text.
pub(crate) fn line_text(text: &str) -> Line {
    let text = text.trim();
    if text.is_empty() || text.eq_ignore_ascii_case("auto") {
        return Line::Auto;
    }
    let mut words = text.split_whitespace();
    let first = words.next().unwrap_or("");
    if first.eq_ignore_ascii_case("span") {
        let count = words
            .next()
            .and_then(|word| word.parse::<u32>().ok())
            .unwrap_or(1);
        return Line::Span(count.max(1));
    }
    if let Ok(number) = first.parse::<i32>() {
        return if number == 0 {
            Line::Auto
        } else {
            Line::Number(number)
        };
    }
    // A named line without an area falls back to `auto`.
    Line::Auto
}

/// One area named by `grid-template-areas`, in track coordinates.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Area {
    /// Start row track, zero based.
    pub(crate) row: usize,
    /// Number of rows the area spans.
    pub(crate) row_span: usize,
    /// Start column track, zero based.
    pub(crate) col: usize,
    /// Number of columns the area spans.
    pub(crate) col_span: usize,
}

/// Reads `grid-template-areas` into a map from area name to its rectangle.
pub(crate) fn areas(style: Option<&ComputedStyle<'_>>) -> std::collections::HashMap<String, Area> {
    let Some(style) = style else {
        return std::collections::HashMap::new();
    };
    let text = style.get(PropertyId::GridTemplateAreas);
    if text.trim().is_empty() || text.trim().eq_ignore_ascii_case("none") {
        return std::collections::HashMap::new();
    }
    let rows = quoted_rows(text);
    let mut map: std::collections::HashMap<String, Area> = std::collections::HashMap::new();
    for (row_index, row) in rows.iter().enumerate() {
        for (col_index, name) in row.iter().enumerate() {
            if name == "." || name.is_empty() {
                continue;
            }
            map.entry(name.clone())
                .and_modify(|area| {
                    area.row = area.row.min(row_index);
                    area.col = area.col.min(col_index);
                    let row_end = (row_index + 1).max(area.row + area.row_span);
                    let col_end = (col_index + 1).max(area.col + area.col_span);
                    area.row_span = row_end - area.row;
                    area.col_span = col_end - area.col;
                })
                .or_insert(Area {
                    row: row_index,
                    row_span: 1,
                    col: col_index,
                    col_span: 1,
                });
        }
    }
    map
}

/// Splits the quoted strings of `grid-template-areas` into rows of names.
fn quoted_rows(text: &str) -> Vec<Vec<String>> {
    let mut rows = Vec::new();
    let chars: Vec<char> = text.chars().collect();
    let mut index = 0;
    while index < chars.len() {
        let character = chars[index];
        index += 1;
        if character != '"' && character != '\'' {
            continue;
        }
        let quote = character;
        let mut content = String::new();
        while index < chars.len() {
            let next = chars[index];
            index += 1;
            if next == quote {
                break;
            }
            content.push(next);
        }
        let row: Vec<String> = content
            .split_whitespace()
            .map(|word| word.to_owned())
            .collect();
        rows.push(row);
    }
    rows
}

/// Reads `grid-auto-flow`.
pub(crate) fn flow(style: Option<&ComputedStyle<'_>>) -> Flow {
    let mut flow = Flow {
        column: false,
        dense: false,
    };
    let Some(style) = style else {
        return flow;
    };
    for word in style.get(PropertyId::GridAutoFlow).split_whitespace() {
        if word.eq_ignore_ascii_case("column") {
            flow.column = true;
        } else if word.eq_ignore_ascii_case("dense") {
            flow.dense = true;
        }
    }
    flow
}

/// Reads one gap: `normal` or a length.
pub(crate) fn gap(
    style: Option<&ComputedStyle<'_>>,
    horizontal: bool,
    width: f32,
    height: Option<f32>,
) -> f32 {
    let Some(style) = style else {
        return 0.0;
    };
    let property = if horizontal {
        PropertyId::ColumnGap
    } else {
        PropertyId::RowGap
    };
    let base = if horizontal {
        width
    } else {
        height.unwrap_or(0.0)
    };
    length(Some(style), property)
        .and_then(|length| length.resolve(base))
        .map_or(0.0, |value| value.max(0.0))
}

/// One alignment keyword and its `safe` overflow behavior.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Alignment {
    /// Where the box or the tracks sit along the axis.
    pub(crate) align: Align,
    /// True for `safe`: an overflowing box falls back to the start edge.
    pub(crate) safe: bool,
}

/// Reads one alignment value of an item or of the container's items.
fn align_keyword(text: &str) -> Alignment {
    let mut words = text.split_whitespace();
    let first = words.next().unwrap_or("");
    let (safe, word) = if first.eq_ignore_ascii_case("safe") {
        (true, words.last().unwrap_or(""))
    } else if first.eq_ignore_ascii_case("unsafe") {
        (false, words.last().unwrap_or(""))
    } else {
        let mut word = first;
        for next in words {
            word = next;
        }
        (false, word)
    };
    let align = if word.eq_ignore_ascii_case("start")
        || word.eq_ignore_ascii_case("self-start")
        || word.eq_ignore_ascii_case("flex-start")
        || word.eq_ignore_ascii_case("left")
        || word.eq_ignore_ascii_case("baseline")
        || word.eq_ignore_ascii_case("first")
        || word.eq_ignore_ascii_case("last")
    {
        Align::Start
    } else if word.eq_ignore_ascii_case("end")
        || word.eq_ignore_ascii_case("self-end")
        || word.eq_ignore_ascii_case("flex-end")
        || word.eq_ignore_ascii_case("right")
    {
        Align::End
    } else if word.eq_ignore_ascii_case("center") {
        Align::Center
    } else {
        Align::Stretch
    };
    Alignment { align, safe }
}

/// Reads `align-items`; `normal` stretches the items.
pub(crate) fn align_items(style: Option<&ComputedStyle<'_>>) -> Alignment {
    style.map_or(
        Alignment {
            align: Align::Stretch,
            safe: false,
        },
        |style| align_keyword(style.get(PropertyId::AlignItems)),
    )
}

/// Reads `align-self` of one item; `auto` keeps the container value.
pub(crate) fn align_self(style: Option<&ComputedStyle<'_>>, container: Alignment) -> Alignment {
    let Some(style) = style else {
        return container;
    };
    let text = style.get(PropertyId::AlignSelf).trim();
    if text.is_empty() || text.eq_ignore_ascii_case("auto") {
        return container;
    }
    align_keyword(text)
}

/// Reads `justify-items`; `normal` stretches the items.
pub(crate) fn justify_items(style: Option<&ComputedStyle<'_>>) -> Alignment {
    style.map_or(
        Alignment {
            align: Align::Stretch,
            safe: false,
        },
        |style| align_keyword(style.get(PropertyId::JustifyItems)),
    )
}

/// Reads `justify-self` of one item; `auto` keeps the container value.
pub(crate) fn justify_self(style: Option<&ComputedStyle<'_>>, container: Alignment) -> Alignment {
    let Some(style) = style else {
        return container;
    };
    let text = style.get(PropertyId::JustifySelf).trim();
    if text.is_empty() || text.eq_ignore_ascii_case("auto") {
        return container;
    }
    align_keyword(text)
}

/// Reads one content distribution keyword.
fn content_keyword(text: &str) -> ContentAlign {
    let word = text.split_whitespace().last().unwrap_or("");
    if word.eq_ignore_ascii_case("start")
        || word.eq_ignore_ascii_case("flex-start")
        || word.eq_ignore_ascii_case("left")
    {
        ContentAlign::Start
    } else if word.eq_ignore_ascii_case("end")
        || word.eq_ignore_ascii_case("flex-end")
        || word.eq_ignore_ascii_case("right")
    {
        ContentAlign::End
    } else if word.eq_ignore_ascii_case("center") {
        ContentAlign::Center
    } else if word.eq_ignore_ascii_case("space-between") {
        ContentAlign::Between
    } else if word.eq_ignore_ascii_case("space-around") {
        ContentAlign::Around
    } else if word.eq_ignore_ascii_case("space-evenly") {
        ContentAlign::Evenly
    } else {
        ContentAlign::Stretch
    }
}

/// Reads `justify-content`; `normal` stretches the auto tracks.
pub(crate) fn justify_content(style: Option<&ComputedStyle<'_>>) -> ContentAlign {
    style.map_or(ContentAlign::Stretch, |style| {
        content_keyword(style.get(PropertyId::JustifyContent))
    })
}

/// Reads `align-content`; `normal` stretches the auto tracks.
pub(crate) fn align_content(style: Option<&ComputedStyle<'_>>) -> ContentAlign {
    style.map_or(ContentAlign::Stretch, |style| {
        content_keyword(style.get(PropertyId::AlignContent))
    })
}

/// Returns the offset of the first track and the extra space between tracks.
pub(crate) fn share(align: ContentAlign, free: f32, count: usize) -> (f32, f32) {
    let gaps = count.saturating_sub(1) as f32;
    let free = free.max(0.0);
    match align {
        ContentAlign::Start | ContentAlign::Stretch => (0.0, 0.0),
        ContentAlign::End => (free, 0.0),
        ContentAlign::Center => (free / 2.0, 0.0),
        ContentAlign::Between => (0.0, if gaps > 0.0 { free / gaps } else { 0.0 }),
        ContentAlign::Around => {
            let unit = if count > 0 { free / count as f32 } else { 0.0 };
            (unit / 2.0, unit)
        }
        ContentAlign::Evenly => {
            let unit = free / (count + 1) as f32;
            (unit, unit)
        }
    }
}

/// Reads the track list of one property against a base size.
///
/// `gap` is the gap of the axis, which an `auto-fill` or `auto-fit` repeat
/// needs to count its repetitions. Returns an empty list for `none` or a form
/// the reader does not know.
pub(crate) fn tracks(
    style: Option<&ComputedStyle<'_>>,
    property: PropertyId,
    base: f32,
    definite: bool,
    gap: f32,
) -> Vec<Track> {
    let Some(style) = style else {
        return Vec::new();
    };
    let font = font_size_px(style);
    parse_tracks(style.get(property), base, font, definite, gap)
}

/// Reads the track list of one property and marks the tracks that come from
/// an `auto-fit` repeat, which collapse when no item touches them.
pub(crate) fn marked_tracks(
    style: Option<&ComputedStyle<'_>>,
    property: PropertyId,
    base: f32,
    definite: bool,
    gap: f32,
) -> (Vec<Track>, Vec<bool>) {
    let Some(style) = style else {
        return (Vec::new(), Vec::new());
    };
    let font = font_size_px(style);
    let template = parse_template(style.get(property), base, font, definite, gap);
    template.into_tracks()
}

/// Reads one track template with its line names.
///
/// The result holds the tracks, the `auto-fit` marks, and one list of line
/// names for every grid line, from the line before the first track to the line
/// after the last one.
pub(crate) fn named_tracks(
    style: Option<&ComputedStyle<'_>>,
    property: PropertyId,
    base: f32,
    definite: bool,
    gap: f32,
) -> (Vec<Track>, Vec<bool>, Vec<Vec<String>>) {
    let Some(style) = style else {
        return (Vec::new(), Vec::new(), Vec::new());
    };
    let font = font_size_px(style);
    let template = parse_template(style.get(property), base, font, definite, gap);
    let lines = template.lines.clone();
    let (tracks, fit) = template.into_tracks();
    (tracks, fit, lines)
}

/// Parses a track list against a base size.
///
/// When `definite` is false, a percentage track has no base to resolve against
/// and counts as `auto`, as CSS says for a percentage row in an auto-height
/// grid.
pub(crate) fn parse_tracks(
    value: &str,
    base: f32,
    font: f32,
    definite: bool,
    gap: f32,
) -> Vec<Track> {
    parse_template(value, base, font, definite, gap).into_tracks().0
}

/// One parsed track template, with its line names.
#[derive(Clone, Debug)]
struct Template {
    /// Each track and whether it comes from an `auto-fit` repeat.
    tracks: Vec<(Track, bool)>,
    /// Line names of each grid line; length is tracks length plus one.
    lines: Vec<Vec<String>>,
}

impl Template {
    /// Starts an empty template with one unnamed line.
    fn new() -> Self {
        Self {
            tracks: Vec::new(),
            lines: vec![Vec::new()],
        }
    }

    /// Adds names to the last line, without duplicates.
    fn add_names(&mut self, names: &[String]) {
        let Some(line) = self.lines.last_mut() else {
            return;
        };
        for name in names {
            if !line.iter().any(|existing| existing.eq_ignore_ascii_case(name)) {
                line.push(name.clone());
            }
        }
    }

    /// Adds one track and the new line after it.
    fn add_track(&mut self, track: Track, fit: bool, force_fit: bool) {
        self.tracks.push((track, fit || force_fit));
        self.lines.push(Vec::new());
    }

    /// Appends another template, optionally marking all its tracks `auto-fit`.
    fn append(&mut self, inner: &Template, force_fit: bool) {
        if let Some(first) = inner.lines.first() {
            self.add_names(first);
        }
        for (index, (track, fit)) in inner.tracks.iter().enumerate() {
            self.add_track(*track, *fit, force_fit);
            if let Some(names) = inner.lines.get(index + 1) {
                self.add_names(names);
            }
        }
    }

    /// Splits the tracks from the `auto-fit` marks.
    fn into_tracks(self) -> (Vec<Track>, Vec<bool>) {
        let mut tracks = Vec::with_capacity(self.tracks.len());
        let mut fit = Vec::with_capacity(self.tracks.len());
        for (track, is_fit) in self.tracks {
            tracks.push(track);
            fit.push(is_fit);
        }
        (tracks, fit)
    }
}

/// One top-level part of a track template.
enum Part<'a> {
    /// Names in brackets, attached to the current line.
    Names(Vec<String>),
    /// A track token.
    Token(&'a str),
}

/// Splits a track template into bracket names and top-level tokens.
fn template_parts(value: &str) -> Vec<Part<'_>> {
    let mut parts = Vec::new();
    let mut rest = value;
    loop {
        rest = rest.trim_start();
        if rest.is_empty() {
            break;
        }
        if let Some(after) = rest.strip_prefix('[') {
            let Some(end) = after.find(']') else {
                break;
            };
            let names = after[..end]
                .split_whitespace()
                .map(str::to_owned)
                .collect::<Vec<_>>();
            if !names.is_empty() {
                parts.push(Part::Names(names));
            }
            rest = &after[end + 1..];
            continue;
        }
        let mut depth = 0_i32;
        let mut quote: Option<char> = None;
        let mut end = rest.len();
        for (index, character) in rest.char_indices() {
            if let Some(open) = quote {
                if character == open {
                    quote = None;
                }
                continue;
            }
            match character {
                '\'' | '"' => quote = Some(character),
                '(' => depth += 1,
                ')' => depth -= 1,
                other if other.is_ascii_whitespace() && depth == 0 => {
                    end = index;
                    break;
                }
                _ => {}
            }
        }
        parts.push(Part::Token(&rest[..end]));
        rest = &rest[end..];
    }
    parts
}

/// Parses one track template with line names, `repeat()` and auto repeats.
fn parse_template(value: &str, base: f32, font: f32, definite: bool, gap: f32) -> Template {
    let text = value.trim();
    if text.is_empty() || text.eq_ignore_ascii_case("none") {
        return Template::new();
    }
    let parts = template_parts(text);
    // The count of an auto repeat depends on the other tracks of the list,
    // because their sizes and the gutters leave room for fewer repetitions.
    let mut fixed_total = 0.0;
    let mut fixed_count = 0usize;
    for part in &parts {
        let Part::Token(token) = part else {
            continue;
        };
        if auto_repeat(token).is_some() {
            continue;
        }
        let mut fixed = Vec::new();
        push_track(token, base, font, definite, gap, &mut fixed);
        for (track, _) in fixed {
            fixed_total += track_min(track);
            fixed_count += 1;
        }
    }
    let mut template = Template::new();
    for part in parts {
        match part {
            Part::Names(names) => template.add_names(&names),
            Part::Token(token) => {
                if let Some((fit, rest)) = auto_repeat(token) {
                    let inner = parse_template(rest, base, font, definite, gap);
                    let inner_tracks: Vec<Track> = inner.tracks.iter().map(|(track, _)| *track).collect();
                    if inner_tracks.is_empty() {
                        continue;
                    }
                    let repetitions = auto_repeat_count(
                        &inner_tracks,
                        base,
                        gap,
                        fixed_total,
                        fixed_count,
                    );
                    for _ in 0..repetitions {
                        template.append(&inner, fit);
                    }
                    continue;
                }
                let lower = token.to_ascii_lowercase();
                if let Some(inner_text) = call_inside(&lower, token, "repeat") {
                    if let Some((count, rest)) = split_once_top(inner_text, ',') {
                        let inner = parse_template(rest, base, font, definite, gap);
                        if !inner.tracks.is_empty() {
                            let repetitions = count
                                .trim()
                                .parse::<usize>()
                                .map_or(0, |count| count.min(64));
                            for _ in 0..repetitions {
                                template.append(&inner, false);
                            }
                            continue;
                        }
                    }
                }
                if let Some(track) = single_track(token, base, font, definite) {
                    template.add_track(track, false, false);
                }
            }
        }
    }
    template
}

/// Adds the tracks of one token to `out`.
fn push_track(
    token: &str,
    base: f32,
    font: f32,
    definite: bool,
    gap: f32,
    out: &mut Vec<(Track, bool)>,
) {
    let lower = token.to_ascii_lowercase();
    if let Some(inner) = call_inside(&lower, token, "repeat") {
        push_repeat(inner, base, font, definite, gap, out);
        return;
    }
    if let Some(track) = single_track(token, base, font, definite) {
        out.push((track, false));
    }
}

/// Splits a `repeat(auto-fill|auto-fit, ...)` token into whether it is
/// `auto-fit` and the repeated track list, or returns `None` for any other
/// token.
fn auto_repeat(token: &str) -> Option<(bool, &str)> {
    let open = token.find('(')?;
    if !token.get(..open)?.trim().eq_ignore_ascii_case("repeat") {
        return None;
    }
    let inner = token.get(open + 1..)?.strip_suffix(')')?.trim();
    let (count, rest) = split_once_top(inner, ',')?;
    let kind = count.trim();
    if kind.eq_ignore_ascii_case("auto-fill") {
        Some((false, rest))
    } else if kind.eq_ignore_ascii_case("auto-fit") {
        Some((true, rest))
    } else {
        None
    }
}

/// Expands one `repeat()` token with an integer count.
fn push_repeat(
    inner: &str,
    base: f32,
    font: f32,
    definite: bool,
    gap: f32,
    out: &mut Vec<(Track, bool)>,
) {
    let Some((count, rest)) = split_once_top(inner, ',') else {
        return;
    };
    let count = count.trim();
    let inner_tracks = parse_tracks(rest, base, font, definite, gap);
    if inner_tracks.is_empty() {
        return;
    }
    let repetitions = count.parse::<usize>().map_or(0, |count| count.min(64));
    for _ in 0..repetitions {
        for track in &inner_tracks {
            out.push((*track, false));
        }
    }
}

/// Returns the minimum size contribution of one track.
fn track_min(track: Track) -> f32 {
    match track {
        Track::Px(value) => value,
        Track::Flex { min, .. } => min,
        Track::Auto { min, .. } => min,
    }
}

/// Returns how many repetitions of an `auto-fill` or `auto-fit` repeat fit in
/// `base`, with the other tracks of the list and their gutters taken out.
fn auto_repeat_count(
    tracks: &[Track],
    base: f32,
    gap: f32,
    fixed_total: f32,
    fixed_count: usize,
) -> usize {
    let mut minimum = 0.0;
    for track in tracks {
        minimum += track_min(*track);
    }
    let unit = minimum + gap * tracks.len() as f32;
    let fixed_gaps = if fixed_count > 0 {
        fixed_count as f32 - 1.0
    } else {
        -1.0
    };
    let available = base - fixed_total - gap * fixed_gaps;
    if unit <= 0.0 || available <= 0.0 {
        return 1;
    }
    let count = (available / unit).floor();
    if count.is_finite() && count >= 1.0 {
        count.min(64.0) as usize
    } else {
        1
    }
}

/// Parses one track expression: a length, an `fr`, `minmax()`, `fit-content()`
/// or a content keyword.
fn single_track(token: &str, base: f32, font: f32, definite: bool) -> Option<Track> {
    let lower = token.to_ascii_lowercase();
    if lower == "auto" || lower == "min-content" || lower == "max-content" {
        return Some(Track::Auto {
            min: 0.0,
            max: None,
        });
    }
    if !definite && token.contains('%') {
        return Some(Track::Auto {
            min: 0.0,
            max: None,
        });
    }
    if let Some(inner) = call_inside(&lower, token, "minmax") {
        let (min_text, max_text) = split_once_top(inner, ',')?;
        let min = length_or_zero(min_text, base, font);
        let max_lower = max_text.trim().to_ascii_lowercase();
        if max_lower.ends_with("fr") {
            let fr = max_lower
                .trim_end_matches("fr")
                .trim()
                .parse::<f32>()
                .ok()?;
            return Some(Track::Flex {
                min,
                fr: fr.max(0.0),
            });
        }
        if max_lower == "auto" || max_lower == "min-content" || max_lower == "max-content" {
            return Some(Track::Auto { min, max: None });
        }
        let max = length_or_zero(max_text, base, font);
        return Some(Track::Px(min.max(max)));
    }
    if let Some(inner) = call_inside(&lower, token, "fit-content") {
        let max = length_or_zero(inner, base, font);
        return Some(Track::Auto {
            min: 0.0,
            max: Some(max),
        });
    }
    if let Some(fr) = lower.trim().strip_suffix("fr") {
        let fr = fr.trim().parse::<f32>().ok()?.max(0.0);
        return Some(Track::Flex { min: 0.0, fr });
    }
    let length = Length::read(token, font)?;
    let px = length.resolve(base)?.max(0.0);
    Some(Track::Px(px))
}

/// Reads a length token against a base, with zero for a form that does not
/// resolve.
fn length_or_zero(token: &str, base: f32, font: f32) -> f32 {
    Length::read(token.trim(), font)
        .and_then(|length| match length {
            Length::Auto => Some(0.0),
            other => other.resolve(base),
        })
        .map_or(0.0, |value| value.max(0.0))
}

/// Returns the inside of `name(...)`, when `token` is that call.
fn call_inside<'a>(lower: &'a str, token: &'a str, name: &str) -> Option<&'a str> {
    if !lower.starts_with(name) {
        return None;
    }
    let rest = token.get(name.len()..)?;
    let rest = rest.trim_start().strip_prefix('(')?;
    rest.strip_suffix(')').map(str::trim)
}

/// Splits `text` on the first top-level comma.
pub(crate) fn split_once_top(text: &str, separator: char) -> Option<(&str, &str)> {
    let mut depth = 0_i32;
    let mut quote: Option<char> = None;
    for (index, character) in text.char_indices() {
        if let Some(open) = quote {
            if character == open {
                quote = None;
            }
            continue;
        }
        match character {
            '\'' | '"' => quote = Some(character),
            '(' => depth += 1,
            ')' => depth -= 1,
            other if other == separator && depth == 0 => {
                return Some((&text[..index], &text[index + character.len_utf8()..]));
            }
            _ => {}
        }
    }
    None
}

/// Splits a track list into top-level tokens, dropping `[...]` line names.
pub(crate) fn tokens(value: &str) -> Vec<&str> {
    let mut out = Vec::new();
    let mut rest = value;
    loop {
        rest = rest.trim_start();
        if rest.is_empty() {
            break;
        }
        if rest.starts_with('[') {
            if let Some(end) = rest.find(']') {
                rest = &rest[end + 1..];
                continue;
            }
            break;
        }
        let mut depth = 0_i32;
        let mut quote: Option<char> = None;
        let mut end = rest.len();
        for (index, character) in rest.char_indices() {
            if let Some(open) = quote {
                if character == open {
                    quote = None;
                }
                continue;
            }
            match character {
                '\'' | '"' => quote = Some(character),
                '(' => depth += 1,
                ')' => depth -= 1,
                other if other.is_ascii_whitespace() && depth == 0 => {
                    end = index;
                    break;
                }
                _ => {}
            }
        }
        out.push(&rest[..end]);
        rest = &rest[end..];
    }
    out
}

/// Reads the tracks of `grid-auto-columns` or `grid-auto-rows`, falling back
/// to one `auto` track.
pub(crate) fn auto_tracks(
    style: Option<&ComputedStyle<'_>>,
    property: PropertyId,
    base: f32,
) -> Vec<Track> {
    let tracks = tracks(style, property, base, true, 0.0);
    if tracks.is_empty() {
        vec![Track::Auto {
            min: 0.0,
            max: None,
        }]
    } else {
        tracks
    }
}
