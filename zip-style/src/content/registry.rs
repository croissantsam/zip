//! Parsed `@counter-style` rules of the current document.
//!
//! The custom styles are kept in a thread-local list because the cascade and
//! layout read them while they format markers and `counter()` values. The list
//! is rebuilt from the `<style>` elements at the start of each document walk.

use std::cell::RefCell;

/// One `@counter-style` definition as written, with descriptors parsed.
#[derive(Clone, Debug, Default)]
pub(super) struct CustomStyle {
    /// The counter style name, in lower case.
    pub(super) name: String,
    /// The `system` keyword and its argument, when declared.
    pub(super) system: Option<CustomSystem>,
    /// The `symbols` list, when declared.
    pub(super) symbols: Option<Vec<String>>,
    /// The `additive-symbols` tuples, when declared.
    pub(super) additive: Option<Vec<(i32, String)>>,
    /// The `range` list, when declared.
    pub(super) range: Option<Vec<(i32, i32)>>,
    /// The `negative` prefix and suffix, when declared.
    pub(super) negative: Option<(String, String)>,
    /// The `fallback` name, when declared.
    pub(super) fallback: Option<String>,
    /// The `pad` width and symbol, when declared.
    pub(super) pad: Option<(u32, String)>,
    /// The `prefix` text, when declared.
    pub(super) prefix: Option<String>,
    /// The `suffix` text, when declared.
    pub(super) suffix: Option<String>,
}

/// The `system` descriptor of one custom counter style.
#[derive(Clone, Debug)]
pub(super) enum CustomSystem {
    /// `cyclic`
    Cyclic,
    /// `fixed`, with its start value.
    Fixed(i32),
    /// `symbolic`
    Symbolic,
    /// `alphabetic`
    Alphabetic,
    /// `numeric`
    Numeric,
    /// `additive`
    Additive,
    /// `extends`, with the parent style name.
    Extends(String),
}

thread_local! {
    static STYLES: RefCell<Vec<CustomStyle>> = const { RefCell::new(Vec::new()) };
    static MARKER_RULES: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// Reports whether the document style sheets have a `::marker` rule.
pub(super) fn has_marker_rules() -> bool {
    MARKER_RULES.with(|flag| flag.get())
}

/// Removes all custom styles of the previous document.
pub(super) fn clear() {
    STYLES.with(|styles| styles.borrow_mut().clear());
    MARKER_RULES.with(|flag| flag.set(false));
}

/// Adds one parsed custom style, replacing an earlier style of the same name.
pub(super) fn define(style: CustomStyle) {
    STYLES.with(|styles| {
        let mut styles = styles.borrow_mut();
        if let Some(existing) = styles.iter_mut().find(|entry| entry.name == style.name) {
            *existing = style;
        } else {
            styles.push(style);
        }
    });
}

/// Returns one custom style by name, ignoring ASCII case.
pub(super) fn lookup(name: &str) -> Option<CustomStyle> {
    let lower = name.trim().to_ascii_lowercase();
    STYLES.with(|styles| {
        styles
            .borrow()
            .iter()
            .find(|style| style.name == lower)
            .cloned()
    })
}

/// Reads the text of every `<style>` child of a node.
fn style_text(document: &zip_dom::Document, node: zip_dom::NodeId, out: &mut String) {
    let Some(current) = document.node(node) else {
        return;
    };
    if let Some(element) = current.as_element()
        && !element.qualified_name().eq_ignore_ascii_case("style")
    {
        return;
    }
    if let Some(text) = current
        .data()
        .as_text()
        .or_else(|| current.data().as_cdata())
    {
        out.push_str(text);
        return;
    }
    for child in current.children() {
        style_text(document, *child, out);
    }
}

/// Rebuilds the custom style list from the `<style>` elements of `document`.
pub(super) fn scan_document(document: &zip_dom::Document) {
    clear();
    let mut stack = vec![document.root()];
    while let Some(node) = stack.pop() {
        let Some(current) = document.node(node) else {
            continue;
        };
        if let Some(element) = current.as_element() {
            if element.qualified_name().eq_ignore_ascii_case("style") {
                let mut text = String::new();
                style_text(document, node, &mut text);
                if text.to_ascii_lowercase().contains("::marker") {
                    MARKER_RULES.with(|flag| flag.set(true));
                }
                parse_stylesheet(&text);
                continue;
            }
        }
        for child in current.children() {
            stack.push(*child);
        }
    }
}

/// Parses every `@counter-style` rule in one style sheet text.
fn parse_stylesheet(text: &str) {
    let lower = text.to_ascii_lowercase();
    let needle = "@counter-style";
    let mut index = 0;
    while let Some(offset) = lower[index..].find(needle) {
        let start = index + offset + needle.len();
        let Some((name, after_name)) = read_ident(text, start) else {
            index = start;
            continue;
        };
        let Some(open) = text[after_name..].find('{').map(|at| after_name + at) else {
            break;
        };
        let Some(close) = block_end(text, open) else {
            break;
        };
        let block = &text[open + 1..close];
        define(parse_rule(&name, block));
        index = close + 1;
    }
}

/// Parses the descriptor block of one `@counter-style` rule.
fn parse_rule(name: &str, block: &str) -> CustomStyle {
    let mut style = CustomStyle {
        name: name.trim().to_ascii_lowercase(),
        ..CustomStyle::default()
    };
    for declaration in split_declarations(block) {
        let Some(colon) = declaration.find(':') else {
            continue;
        };
        let descriptor = declaration[..colon].trim().to_ascii_lowercase();
        let value = declaration[colon + 1..].trim();
        match descriptor.as_str() {
            "system" => style.system = parse_system(value),
            "symbols" => {
                let list = parse_symbols(value);
                if !list.is_empty() {
                    style.symbols = Some(list);
                }
            }
            "additive-symbols" => {
                let list = parse_additive(value);
                if !list.is_empty() {
                    style.additive = Some(list);
                }
            }
            "range" => style.range = Some(parse_range(value)),
            "negative" => {
                let list = parse_symbols(value);
                let first = list.first().cloned().unwrap_or_else(|| "-".to_owned());
                let second = list.get(1).cloned().unwrap_or_default();
                style.negative = Some((first, second));
            }
            "fallback" => {
                if let Some((name, _)) = read_ident(value, 0) {
                    style.fallback = Some(name.to_ascii_lowercase());
                }
            }
            "pad" => style.pad = parse_pad(value),
            "prefix" => {
                let list = parse_symbols(value);
                style.prefix = Some(list.into_iter().next().unwrap_or_default());
            }
            "suffix" => {
                let list = parse_symbols(value);
                style.suffix = Some(list.into_iter().next().unwrap_or_default());
            }
            _ => {}
        }
    }
    style
}

/// Reads the `system` value.
fn parse_system(value: &str) -> Option<CustomSystem> {
    let mut words = value.split_ascii_whitespace();
    let first = words.next()?.to_ascii_lowercase();
    Some(match first.as_str() {
        "cyclic" => CustomSystem::Cyclic,
        "symbolic" => CustomSystem::Symbolic,
        "alphabetic" => CustomSystem::Alphabetic,
        "numeric" => CustomSystem::Numeric,
        "additive" => CustomSystem::Additive,
        "fixed" => {
            let start = words
                .next()
                .and_then(|word| word.parse::<i32>().ok())
                .unwrap_or(1);
            CustomSystem::Fixed(start)
        }
        "extends" => {
            let parent = words.next()?.trim().to_ascii_lowercase();
            CustomSystem::Extends(parent)
        }
        _ => return None,
    })
}

/// Splits a descriptor block at top-level semicolons.
fn split_declarations(block: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut start = 0;
    let mut depth = 0usize;
    let mut quote: Option<char> = None;
    let mut chars = block.char_indices().peekable();
    while let Some((index, character)) = chars.next() {
        if let Some(current) = quote {
            if character == '\\' {
                chars.next();
            } else if character == current {
                quote = None;
            }
            continue;
        }
        match character {
            '"' | '\'' => quote = Some(character),
            '(' | '[' | '{' => depth += 1,
            ')' | ']' | '}' => depth = depth.saturating_sub(1),
            ';' if depth == 0 => {
                out.push(block[start..index].to_owned());
                start = index + 1;
            }
            _ => {}
        }
    }
    let tail = block[start..].trim();
    if !tail.is_empty() {
        out.push(tail.to_owned());
    }
    out
}

/// Returns the index of the brace that closes the block opened at `open`.
fn block_end(text: &str, open: usize) -> Option<usize> {
    let mut depth = 0usize;
    let mut quote: Option<char> = None;
    let mut chars = text[open..].char_indices().peekable();
    while let Some((offset, character)) = chars.next() {
        if let Some(current) = quote {
            if character == '\\' {
                chars.next();
            } else if character == current {
                quote = None;
            }
            continue;
        }
        match character {
            '"' | '\'' => quote = Some(character),
            '{' => depth += 1,
            '}' => {
                depth = depth.saturating_sub(1);
                if depth == 0 {
                    return Some(open + offset);
                }
            }
            _ => {}
        }
    }
    None
}

/// Reads one identifier at `start` and returns it with the next position.
fn read_ident(text: &str, start: usize) -> Option<(String, usize)> {
    let bytes = text.as_bytes();
    let mut index = start;
    while index < bytes.len() && bytes[index].is_ascii_whitespace() {
        index += 1;
    }
    let begin = index;
    while index < bytes.len() {
        let byte = bytes[index];
        if byte == b'\\' {
            index += 1;
            let mut count = 0;
            while index < bytes.len() && bytes[index].is_ascii_hexdigit() && count < 6 {
                index += 1;
                count += 1;
            }
            if count == 0 {
                if index < bytes.len() {
                    index += 1;
                }
            } else if index < bytes.len() && bytes[index].is_ascii_whitespace() {
                index += 1;
            }
            continue;
        }
        if byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_' || byte >= 0x80 {
            index += 1;
        } else {
            break;
        }
    }
    if index == begin {
        return None;
    }
    Some((unescape_css(&text[begin..index]), index))
}

/// Unescapes CSS backslash escapes in one identifier or string body.
fn unescape_css(text: &str) -> String {
    let mut out = String::new();
    let mut chars = text.chars().peekable();
    while let Some(character) = chars.next() {
        if character != '\\' {
            out.push(character);
            continue;
        }
        let mut hex = String::new();
        while hex.len() < 6 && chars.peek().is_some_and(|next| next.is_ascii_hexdigit()) {
            if let Some(next) = chars.next() {
                hex.push(next);
            }
        }
        if !hex.is_empty() {
            if let Ok(value) = u32::from_str_radix(&hex, 16)
                && let Some(decoded) = char::from_u32(value)
            {
                out.push(decoded);
            }
            if chars.peek().is_some_and(|next| next.is_whitespace()) {
                chars.next();
            }
        } else if let Some(escaped) = chars.next() {
            out.push(escaped);
        }
    }
    out
}

/// Parses a whitespace-separated list of symbols, quoted or as identifiers.
pub(super) fn parse_symbols(value: &str) -> Vec<String> {
    let mut out = Vec::new();
    let bytes = value.as_bytes();
    let mut index = 0;
    while index < bytes.len() {
        while index < bytes.len() && bytes[index].is_ascii_whitespace() {
            index += 1;
        }
        if index >= bytes.len() {
            break;
        }
        let byte = bytes[index];
        if byte == b'"' || byte == b'\'' {
            let quote = byte;
            let mut end = index + 1;
            while end < bytes.len() {
                if bytes[end] == b'\\' {
                    end += 2;
                    continue;
                }
                if bytes[end] == quote {
                    break;
                }
                end += 1;
            }
            let body = value
                .get(index + 1..end.min(bytes.len()))
                .unwrap_or_default();
            out.push(unescape_css(body));
            index = (end + 1).min(bytes.len());
        } else if let Some((word, next)) = read_ident(value, index) {
            out.push(word);
            index = next;
        } else {
            index += 1;
        }
    }
    out
}

/// Parses an `additive-symbols` value into amount and symbol pairs.
fn parse_additive(value: &str) -> Vec<(i32, String)> {
    let mut out = Vec::new();
    let bytes = value.as_bytes();
    let mut index = 0;
    while index < bytes.len() {
        while index < bytes.len() && (bytes[index].is_ascii_whitespace() || bytes[index] == b',') {
            index += 1;
        }
        if index >= bytes.len() {
            break;
        }
        let begin = index;
        while index < bytes.len() && bytes[index].is_ascii_digit() {
            index += 1;
        }
        let Ok(amount) = value[begin..index].parse::<i32>() else {
            break;
        };
        while index < bytes.len() && bytes[index].is_ascii_whitespace() {
            index += 1;
        }
        let symbol = if index < bytes.len() && (bytes[index] == b'"' || bytes[index] == b'\'') {
            let quote = bytes[index];
            let mut end = index + 1;
            while end < bytes.len() {
                if bytes[end] == b'\\' {
                    end += 2;
                    continue;
                }
                if bytes[end] == quote {
                    break;
                }
                end += 1;
            }
            let body = value
                .get(index + 1..end.min(bytes.len()))
                .unwrap_or_default();
            index = (end + 1).min(bytes.len());
            unescape_css(body)
        } else if let Some((word, next)) = read_ident(value, index) {
            index = next;
            word
        } else {
            break;
        };
        out.push((amount, symbol));
    }
    out.sort_by_key(|pair| std::cmp::Reverse(pair.0));
    out
}

/// Parses a `range` value into low and high pairs.
fn parse_range(value: &str) -> Vec<(i32, i32)> {
    let mut out = Vec::new();
    for part in value.split(',') {
        let mut words = part.split_ascii_whitespace();
        let Some(low_word) = words.next() else {
            continue;
        };
        let low = bound(low_word);
        let high = words.next().map(bound).unwrap_or(low);
        out.push((low, high));
    }
    out
}

/// Reads one range bound, where `infinite` is the largest range bound.
fn bound(word: &str) -> i32 {
    if word.eq_ignore_ascii_case("infinite") {
        super::styles::INFINITE
    } else {
        word.parse::<i32>().unwrap_or(super::styles::INFINITE)
    }
}

/// Parses a `pad` value: a width and one symbol.
fn parse_pad(value: &str) -> Option<(u32, String)> {
    let mut words = value.splitn(2, char::is_whitespace);
    let width = words.next()?.trim().parse::<u32>().ok()?;
    let rest = words.next().unwrap_or("");
    let symbol = parse_symbols(rest).into_iter().next().unwrap_or_default();
    Some((width, symbol))
}
