//! Character reference decoding for text and attribute values.
//!
//! Only a subset of the named references is supported, plus numeric decimal and
//! hexadecimal references. An unknown reference is kept literally.

/// Replaces supported character references in `value` with characters.
pub(crate) fn decode_character_references(value: &str) -> String {
    if !value.contains('&') {
        return value.to_owned();
    }
    let mut output = String::with_capacity(value.len());
    let mut rest = value;
    while let Some(index) = rest.find('&') {
        output.push_str(&rest[..index]);
        let after = &rest[index + 1..];
        let Some(end) = after.find(';') else {
            output.push('&');
            rest = after;
            continue;
        };
        if end > 32 {
            output.push('&');
            rest = after;
            continue;
        }
        match decode_entity(&after[..end]) {
            Some(character) => {
                output.push(character);
                rest = &after[end + 1..];
            }
            None => {
                output.push('&');
                rest = after;
            }
        }
    }
    output.push_str(rest);
    output
}

fn decode_entity(entity: &str) -> Option<char> {
    let named = match entity {
        "amp" => '&',
        "lt" => '<',
        "gt" => '>',
        "quot" => '"',
        "apos" => '\'',
        "nbsp" => '\u{a0}',
        "copy" => '\u{a9}',
        "reg" => '\u{ae}',
        "hellip" => '\u{2026}',
        "mdash" => '\u{2014}',
        "ndash" => '\u{2013}',
        "laquo" => '\u{ab}',
        "raquo" => '\u{bb}',
        "larr" => '\u{2190}',
        "rarr" => '\u{2192}',
        "times" => '\u{d7}',
        "divide" => '\u{f7}',
        _ => return decode_numeric_entity(entity),
    };
    Some(named)
}

fn decode_numeric_entity(entity: &str) -> Option<char> {
    let (digits, radix) = if let Some(hex) = entity
        .strip_prefix("#x")
        .or_else(|| entity.strip_prefix("#X"))
    {
        (hex, 16)
    } else {
        (entity.strip_prefix('#')?, 10)
    };
    if digits.is_empty() {
        return None;
    }
    let value = u32::from_str_radix(digits, radix).ok()?;
    Some(char::from_u32(value).unwrap_or('\u{fffd}'))
}
