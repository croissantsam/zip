//! Counter style formatting.

pub(super) fn known_style(style: &str) -> bool {
    matches!(
        style.trim().to_ascii_lowercase().as_str(),
        "decimal"
            | "decimal-leading-zero"
            | "lower-roman"
            | "upper-roman"
            | "lower-latin"
            | "lower-alpha"
            | "upper-latin"
            | "upper-alpha"
            | "lower-greek"
            | "disc"
            | "circle"
            | "square"
    )
}

/// Formats a counter value in one counter style.
pub(super) fn format_counter(value: i32, style: &str) -> String {
    let style = style.trim().to_ascii_lowercase();
    match style.as_str() {
        "decimal-leading-zero" => {
            if value < 0 {
                format!("-{:02}", value.unsigned_abs())
            } else {
                format!("{:02}", value)
            }
        }
        "lower-roman" => roman(value, false),
        "upper-roman" => roman(value, true),
        "lower-latin" | "lower-alpha" => alphabetic(value, "abcdefghijklmnopqrstuvwxyz"),
        "upper-latin" | "upper-alpha" => alphabetic(value, "ABCDEFGHIJKLMNOPQRSTUVWXYZ"),
        "lower-greek" => alphabetic(value, "αβγδεζηθικλμνξοπρστυφχψω"),
        "disc" => "•".to_owned(),
        "circle" => "◦".to_owned(),
        "square" => "▪".to_owned(),
        _ => value.to_string(),
    }
}

/// Formats a positive number as lower or upper Roman numerals.
pub(super) fn roman(value: i32, upper: bool) -> String {
    if value <= 0 || value >= 4000 {
        return value.to_string();
    }
    let mut value = value;
    let table = [
        (1000, "m"),
        (900, "cm"),
        (500, "d"),
        (400, "cd"),
        (100, "c"),
        (90, "xc"),
        (50, "l"),
        (40, "xl"),
        (10, "x"),
        (9, "ix"),
        (5, "v"),
        (4, "iv"),
        (1, "i"),
    ];
    let mut out = String::new();
    for (amount, text) in table {
        while value >= amount {
            out.push_str(text);
            value -= amount;
        }
    }
    if upper { out.to_ascii_uppercase() } else { out }
}

/// Formats a positive number with a bijective alphabet.
pub(super) fn alphabetic(value: i32, alphabet: &str) -> String {
    if value <= 0 {
        return value.to_string();
    }
    let characters: Vec<char> = alphabet.chars().collect();
    if characters.is_empty() {
        return value.to_string();
    }
    let mut value = value;
    let mut out = Vec::new();
    while value > 0 {
        value -= 1;
        let index = usize::try_from(value % characters.len() as i32).unwrap_or(0);
        if let Some(character) = characters.get(index) {
            out.push(*character);
        }
        value /= characters.len() as i32;
    }
    out.iter().rev().collect()
}
