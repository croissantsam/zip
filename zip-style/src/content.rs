//! Resolved `::before` and `::after` generated text, with CSS counters.

use crate::computed::ComputedStyle;
use crate::property::PropertyId;
use zip_dom::{Document, NodeId};

/// A stack of CSS counter scopes, outer scope first.
#[derive(Default)]
struct Counters {
    scopes: Vec<Vec<(String, i32)>>,
}

impl Counters {
    /// Adds one element or pseudo-element scope.
    fn push(&mut self) {
        self.scopes.push(Vec::new());
    }

    /// Removes the innermost scope.
    fn pop(&mut self) {
        self.scopes.pop();
    }

    /// Applies a `counter-reset` value to the innermost scope.
    fn reset(&mut self, value: &str) {
        for (name, amount) in pairs(value, 0) {
            let scope = self.scopes.last_mut();
            let Some(scope) = scope else {
                continue;
            };
            if let Some(entry) = scope.iter_mut().find(|(known, _)| *known == name) {
                entry.1 = amount;
            } else {
                scope.push((name, amount));
            }
        }
    }

    /// Applies a `counter-increment` value to the nearest counter.
    fn increment(&mut self, value: &str) {
        for (name, amount) in pairs(value, 1) {
            let found = self.scopes.iter_mut().rev().find_map(|scope| {
                scope
                    .iter_mut()
                    .find(|(known, _)| *known == name)
                    .map(|entry| {
                        entry.1 = entry.1.saturating_add(amount);
                    })
            });
            if found.is_none()
                && let Some(scope) = self.scopes.last_mut()
            {
                scope.push((name, amount));
            }
        }
    }

    /// Returns the innermost value of one counter, or zero when absent.
    fn value(&self, name: &str) -> i32 {
        self.scopes
            .iter()
            .rev()
            .find_map(|scope| {
                scope
                    .iter()
                    .find(|(known, _)| known == name)
                    .map(|(_, value)| *value)
            })
            .unwrap_or(0)
    }

    /// Returns every value of one counter, from the outermost scope inward.
    fn all(&self, name: &str) -> Vec<i32> {
        self.scopes
            .iter()
            .filter_map(|scope| {
                scope
                    .iter()
                    .find(|(known, _)| known == name)
                    .map(|(_, value)| *value)
            })
            .collect()
    }
}

/// Splits a counter declaration into name and amount pairs.
fn pairs(value: &str, default: i32) -> Vec<(String, i32)> {
    let mut out = Vec::new();
    let mut words = value.split_ascii_whitespace().peekable();
    while let Some(name) = words.next() {
        if name.eq_ignore_ascii_case("none") {
            continue;
        }
        let amount = words
            .peek()
            .and_then(|word| word.parse::<i32>().ok())
            .inspect(|_| {
                words.next();
            })
            .unwrap_or(default);
        out.push((name.to_owned(), amount));
    }
    out
}

/// Resolves the before and after text of every node of a document.
pub(crate) fn resolve(
    document: &Document,
    styles: &[ComputedStyle<'_>],
    before: &[Option<Box<ComputedStyle<'_>>>],
    after: &[Option<Box<ComputedStyle<'_>>>],
) -> (Vec<Option<String>>, Vec<Option<String>>) {
    let mut before_text = vec![None; styles.len()];
    let mut after_text = vec![None; styles.len()];
    let mut counters = Counters::default();
    walk(
        document,
        document.root(),
        styles,
        before,
        after,
        &mut counters,
        &mut before_text,
        &mut after_text,
    );
    (before_text, after_text)
}

/// Walks one node in document order, with its counter scope.
#[allow(clippy::too_many_arguments)]
fn walk(
    document: &Document,
    node: NodeId,
    styles: &[ComputedStyle<'_>],
    before: &[Option<Box<ComputedStyle<'_>>>],
    after: &[Option<Box<ComputedStyle<'_>>>],
    counters: &mut Counters,
    before_text: &mut [Option<String>],
    after_text: &mut [Option<String>],
) {
    let Some(current) = document.node(node) else {
        return;
    };
    let index = usize::try_from(node.get().saturating_sub(1)).ok();
    let is_element = current.as_element().is_some();
    if is_element {
        counters.push();
        if let Some(style) = index.and_then(|index| styles.get(index)) {
            counters.reset(style.get(PropertyId::CounterReset));
            counters.increment(style.get(PropertyId::CounterIncrement));
        }
        if let Some(pseudo) = index
            .and_then(|index| before.get(index))
            .and_then(|p| p.as_deref())
        {
            let isolated = node == document.root();
            if isolated {
                counters.push();
            }
            counters.reset(pseudo.get(PropertyId::CounterReset));
            counters.increment(pseudo.get(PropertyId::CounterIncrement));
            if let Some(index) = index {
                if let Some(entry) = before_text.get_mut(index) {
                    *entry = content_text(document, node, pseudo, counters);
                }
            }
            if isolated {
                counters.pop();
            }
        }
    }
    for child in current.children() {
        walk(
            document,
            *child,
            styles,
            before,
            after,
            counters,
            before_text,
            after_text,
        );
    }
    if is_element {
        if let Some(pseudo) = index
            .and_then(|index| after.get(index))
            .and_then(|p| p.as_deref())
        {
            let isolated = node == document.root();
            if isolated {
                counters.push();
            }
            counters.reset(pseudo.get(PropertyId::CounterReset));
            counters.increment(pseudo.get(PropertyId::CounterIncrement));
            if let Some(index) = index {
                if let Some(entry) = after_text.get_mut(index) {
                    *entry = content_text(document, node, pseudo, counters);
                }
            }
            if isolated {
                counters.pop();
            }
        }
        counters.pop();
    }
}

/// Turns one `content` value into text for an element and its counters.
fn content_text(
    document: &Document,
    node: NodeId,
    style: &ComputedStyle<'_>,
    counters: &Counters,
) -> Option<String> {
    let value = style.get(PropertyId::Content).trim();
    if value.is_empty()
        || value.eq_ignore_ascii_case("normal")
        || value.eq_ignore_ascii_case("none")
    {
        return None;
    }
    let mut text = String::new();
    let mut index = 0;
    let mut any = false;
    while index < value.len() {
        let rest = &value[index..];
        let bytes = rest.as_bytes();
        if bytes.first().is_some_and(u8::is_ascii_whitespace) {
            index += 1;
            continue;
        }
        if bytes[0] == b'"' || bytes[0] == b'\'' {
            let (decoded, next) = read_string(value, index)?;
            text.push_str(&decoded);
            index = next;
            any = true;
            continue;
        }
        if starts_with_ci(rest, "attr(") {
            let (inner, next) = read_call(value, index, "attr(")?;
            let name = inner.split(',').next()?.trim();
            if let Some(attribute) = attribute(document, node, name) {
                text.push_str(attribute);
            }
            index = next;
            any = true;
            continue;
        }
        if starts_with_ci(rest, "counter(") || starts_with_ci(rest, "counters(") {
            let many = starts_with_ci(rest, "counters(");
            let head = if many { "counters(" } else { "counter(" };
            let (inner, next) = read_call(value, index, head)?;
            let parts = split_arguments(&inner);
            let limit = if many { 3 } else { 2 };
            if parts.len() > limit {
                return None;
            }
            let name = parts.first()?.trim();
            let (separator, style_name) = if many {
                let separator = parts.get(1).map_or("", |part| part.trim());
                let separator =
                    read_whole_string(separator).unwrap_or_else(|| separator.to_owned());
                (Some(separator), parts.get(2).map(|part| part.trim()))
            } else {
                (None, parts.get(1).map(|part| part.trim()))
            };
            let style_name = style_name.unwrap_or("decimal");
            if !known_style(style_name) {
                return None;
            }
            if let Some(separator) = separator {
                let values = counters.all(name);
                if values.is_empty() {
                    text.push_str(&format_counter(0, style_name));
                } else {
                    let pieces: Vec<String> = values
                        .into_iter()
                        .map(|value| format_counter(value, style_name))
                        .collect();
                    text.push_str(&pieces.join(&separator));
                }
            } else {
                text.push_str(&format_counter(counters.value(name), style_name));
            }
            index = next;
            any = true;
            continue;
        }
        return None;
    }
    any.then_some(text)
}

/// Reads one CSS string at `start`, with CSS escapes decoded.
fn read_string(text: &str, start: usize) -> Option<(String, usize)> {
    let quote = text.as_bytes()[start];
    let mut out = String::new();
    let mut index = start + 1;
    while index < text.len() {
        let character = text[index..].chars().next()?;
        let size = character.len_utf8();
        if character as u32 == quote as u32 {
            return Some((out, index + size));
        }
        if character == '\\' {
            index += size;
            if index >= text.len() {
                break;
            }
            let next = text[index..].chars().next()?;
            let next_size = next.len_utf8();
            if next == '\n' || next == '\r' || next == '\u{000C}' {
                index += next_size;
                if next == '\r' && text[index..].starts_with('\n') {
                    index += 1;
                }
                continue;
            }
            if next.is_ascii_hexdigit() {
                let mut value = 0_u32;
                let mut digits = 0;
                while index < text.len() && digits < 6 {
                    let digit = text.as_bytes()[index] as char;
                    let Some(hex) = digit.to_digit(16) else {
                        break;
                    };
                    value = value * 16 + hex;
                    index += 1;
                    digits += 1;
                }
                if index < text.len()
                    && matches!(text.as_bytes()[index], b' ' | b'\t' | b'\n' | b'\r' | 0x0C)
                {
                    if text.as_bytes()[index] == b'\r' && text[index..].starts_with("\r\n") {
                        index += 1;
                    }
                    index += 1;
                }
                out.push(char::from_u32(value).unwrap_or('\u{FFFD}'));
                continue;
            }
            out.push(next);
            index += next_size;
            continue;
        }
        out.push(character);
        index += size;
    }
    None
}

/// Reads a whole CSS string value, or returns `None` when it is not one.
fn read_whole_string(value: &str) -> Option<String> {
    if !value.starts_with(['"', '\'']) {
        return None;
    }
    let (decoded, end) = read_string(value, 0)?;
    (end == value.len()).then_some(decoded)
}

/// Reads a function call `name(...)` at `start` and returns its inside text.
fn read_call(text: &str, start: usize, name: &str) -> Option<(String, usize)> {
    let mut index = start + name.len();
    let mut depth = 1_i32;
    let mut quote = None;
    let body_start = index;
    while index < text.len() {
        let character = text[index..].chars().next()?;
        let size = character.len_utf8();
        if let Some(active) = quote {
            if character == '\\' {
                index += size;
                if index < text.len() {
                    index += text[index..].chars().next()?.len_utf8();
                }
                continue;
            }
            if character == active {
                quote = None;
            }
            index += size;
            continue;
        }
        match character {
            '"' | '\'' => quote = Some(character),
            '(' => depth += 1,
            ')' => {
                depth -= 1;
                if depth == 0 {
                    return Some((text[body_start..index].to_owned(), index + size));
                }
            }
            _ => {}
        }
        index += size;
    }
    None
}

/// Splits function arguments at top-level commas.
fn split_arguments(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut start = 0;
    let mut depth = 0_i32;
    let mut quote = None;
    let mut index = 0;
    while index < text.len() {
        let Some(character) = text[index..].chars().next() else {
            break;
        };
        let size = character.len_utf8();
        if let Some(active) = quote {
            if character == '\\' {
                index += size;
                if index < text.len() && text[index..].chars().next().is_some() {
                    index += text[index..].chars().next().map_or(0, char::len_utf8);
                }
                continue;
            }
            if character == active {
                quote = None;
            }
            index += size;
            continue;
        }
        match character {
            '"' | '\'' => quote = Some(character),
            '(' => depth += 1,
            ')' => depth -= 1,
            ',' if depth == 0 => {
                out.push(text[start..index].to_owned());
                start = index + size;
            }
            _ => {}
        }
        index += size;
    }
    out.push(text[start..].to_owned());
    out
}

/// Reports whether `text` starts with `prefix`, ignoring ASCII case.
fn starts_with_ci(text: &str, prefix: &str) -> bool {
    text.len() >= prefix.len()
        && text
            .as_bytes()
            .get(..prefix.len())
            .is_some_and(|head| head.eq_ignore_ascii_case(prefix.as_bytes()))
}

/// Reads one attribute of an element, ignoring ASCII case.
fn attribute<'a>(document: &'a Document, node: NodeId, name: &str) -> Option<&'a str> {
    let element = document.node(node)?.as_element()?;
    let ignore_case = document
        .root_of(node)
        .is_some_and(|root| document.is_html_document(root));
    element
        .attributes()
        .iter()
        .find(|attribute| {
            if ignore_case {
                attribute.name().eq_ignore_ascii_case(name)
            } else {
                attribute.name() == name
            }
        })
        .map(|attribute| attribute.value())
}

/// Reports whether a counter style name is one the reader formats.
fn known_style(style: &str) -> bool {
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
fn format_counter(value: i32, style: &str) -> String {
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
fn roman(value: i32, upper: bool) -> String {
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
fn alphabetic(value: i32, alphabet: &str) -> String {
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
