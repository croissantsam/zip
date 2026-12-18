//! Gap and grid shorthands and their helpers.

use crate::property::PropertyId;

pub(super) fn expand<'v>(
    name: &str,
    value: &'v str,
    add: &mut impl FnMut(PropertyId, &'v str, usize),
) -> Option<usize> {
    if name.eq_ignore_ascii_case("grid-row-gap") {
        // The old name of `row-gap`.
        add(PropertyId::RowGap, value, 0);
        return Some(0);
    }

    if name.eq_ignore_ascii_case("grid-column-gap") {
        // The old name of `column-gap`.
        add(PropertyId::ColumnGap, value, 0);
        return Some(0);
    }

    if name.eq_ignore_ascii_case("gap") || name.eq_ignore_ascii_case("grid-gap") {
        // `gap` is `row-gap` then `column-gap`; one value gives both.
        let mut words = value.split_whitespace();
        let (Some(row), column) = (words.next(), words.next()) else {
            return Some(1);
        };
        if words.next().is_some() {
            return Some(1);
        }
        add(PropertyId::RowGap, row, 0);
        add(PropertyId::ColumnGap, column.unwrap_or(row), 1);
        return Some(0);
    }

    if name.eq_ignore_ascii_case("grid-column") || name.eq_ignore_ascii_case("grid-row") {
        // `grid-column` and `grid-row` name a start line and an end line,
        // separated by a slash. An omitted end is `auto`.
        let Some(parts) = slash_parts(value) else {
            return Some(1);
        };
        if parts.is_empty() || parts.len() > 2 {
            return Some(1);
        }
        let start = parts.first().copied().unwrap_or("auto").trim();
        // A missing end line takes the start name when that name is a custom
        // identifier, as the shorthand rule says.
        let end = match parts.get(1) {
            Some(end) => end.trim(),
            None if is_grid_ident(start) => start,
            None => "auto",
        };
        let (start_property, end_property) = if name.eq_ignore_ascii_case("grid-column") {
            (PropertyId::GridColumnStart, PropertyId::GridColumnEnd)
        } else {
            (PropertyId::GridRowStart, PropertyId::GridRowEnd)
        };
        add(start_property, start, 0);
        add(end_property, end, 1);
        return Some(0);
    }

    if name.eq_ignore_ascii_case("grid-area") {
        // `grid-area` names a row start, a column start, a row end and a
        // column end, separated by slashes. An omitted part is `auto`.
        let Some(parts) = slash_parts(value) else {
            return Some(1);
        };
        if parts.is_empty() || parts.len() > 4 {
            return Some(1);
        }
        let row_start = parts.first().map_or("auto", |part| part.trim());
        let col_start = match parts.get(1) {
            Some(part) => part.trim(),
            None if is_grid_ident(row_start) => row_start,
            None => "auto",
        };
        let row_end = match parts.get(2) {
            Some(part) => part.trim(),
            None if is_grid_ident(row_start) => row_start,
            None => "auto",
        };
        let col_end = match parts.get(3) {
            Some(part) => part.trim(),
            None if is_grid_ident(col_start) => col_start,
            None => "auto",
        };
        add(PropertyId::GridRowStart, row_start, 0);
        add(PropertyId::GridColumnStart, col_start, 1);
        add(PropertyId::GridRowEnd, row_end, 2);
        add(PropertyId::GridColumnEnd, col_end, 3);
        return Some(0);
    }

    if name.eq_ignore_ascii_case("place-items")
        || name.eq_ignore_ascii_case("place-self")
        || name.eq_ignore_ascii_case("place-content")
    {
        // `place-*` sets an align value and a justify value; one value gives
        // both.
        let mut words = value.split_whitespace();
        let (Some(align), justify) = (words.next(), words.next()) else {
            return Some(1);
        };
        if words.next().is_some() {
            return Some(1);
        }
        let (align_property, justify_property) = if name.eq_ignore_ascii_case("place-items") {
            (PropertyId::AlignItems, PropertyId::JustifyItems)
        } else if name.eq_ignore_ascii_case("place-self") {
            (PropertyId::AlignSelf, PropertyId::JustifySelf)
        } else {
            (PropertyId::AlignContent, PropertyId::JustifyContent)
        };
        add(align_property, align, 0);
        add(justify_property, justify.unwrap_or(align), 1);
        return Some(0);
    }

    if name.eq_ignore_ascii_case("grid-template") {
        // The simple form names rows then columns, separated by a slash. A
        // template with area strings is left out.
        if value.trim().eq_ignore_ascii_case("none") {
            add(PropertyId::GridTemplateRows, "none", 0);
            add(PropertyId::GridTemplateColumns, "none", 1);
            add(PropertyId::GridTemplateAreas, "none", 2);
            return Some(0);
        }
        if value.contains('"') || value.contains('\'') {
            return Some(0);
        }
        let Some(parts) = slash_parts(value) else {
            return Some(1);
        };
        if parts.len() != 2 {
            return Some(1);
        }
        add(PropertyId::GridTemplateRows, parts[0].trim(), 0);
        add(PropertyId::GridTemplateColumns, parts[1].trim(), 1);
        add(PropertyId::GridTemplateAreas, "none", 2);
        return Some(0);
    }

    if name.eq_ignore_ascii_case("grid") {
        // The simple form of `grid` matches `grid-template`.
        if value.trim().eq_ignore_ascii_case("none") {
            add(PropertyId::GridTemplateRows, "none", 0);
            add(PropertyId::GridTemplateColumns, "none", 1);
            add(PropertyId::GridTemplateAreas, "none", 2);
            add(PropertyId::GridAutoFlow, "row", 3);
            add(PropertyId::GridAutoRows, "auto", 4);
            add(PropertyId::GridAutoColumns, "auto", 5);
            return Some(0);
        }
        if value.contains('"') || value.contains('\'') || value.contains("auto-flow") {
            return Some(0);
        }
        let Some(parts) = slash_parts(value) else {
            return Some(1);
        };
        if parts.len() != 2 {
            return Some(1);
        }
        add(PropertyId::GridTemplateRows, parts[0].trim(), 0);
        add(PropertyId::GridTemplateColumns, parts[1].trim(), 1);
        add(PropertyId::GridTemplateAreas, "none", 2);
        add(PropertyId::GridAutoFlow, "row", 3);
        add(PropertyId::GridAutoRows, "auto", 4);
        add(PropertyId::GridAutoColumns, "auto", 5);
        return Some(0);
    }
    None
}

/// Reports whether a grid line value is a custom identifier, such as an area
/// name.
fn is_grid_ident(text: &str) -> bool {
    let text = text.trim();
    !text.is_empty()
        && !text.eq_ignore_ascii_case("auto")
        && !text.eq_ignore_ascii_case("span")
        && !text.chars().any(char::is_whitespace)
        && text.chars().next().is_some_and(|character| {
            character.is_ascii_alphabetic() || character == '_' || character == '-'
        })
}

/// Splits a value on its top-level slashes.
///
/// A slash inside parentheses or quotes does not split, so a `calc()` or a
/// quoted area string stays whole. Returns `None` when a parenthesis or quote
/// is not closed.
fn slash_parts(value: &str) -> Option<Vec<&str>> {
    let mut parts = Vec::new();
    let mut start = 0;
    let mut depth = 0_i32;
    let mut quote: Option<char> = None;
    for (index, character) in value.char_indices() {
        if let Some(open) = quote {
            if character == open {
                quote = None;
            }
            continue;
        }
        match character {
            '\'' | '"' => quote = Some(character),
            '(' => depth += 1,
            ')' => {
                depth -= 1;
                if depth < 0 {
                    return None;
                }
            }
            '/' if depth == 0 => {
                parts.push(value.get(start..index)?);
                start = index + 1;
            }
            _ => {}
        }
    }
    if depth != 0 || quote.is_some() {
        return None;
    }
    parts.push(value.get(start..)?);
    Some(parts)
}
