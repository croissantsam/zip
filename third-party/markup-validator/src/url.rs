//! Strict URL checking for URL-valued HTML attributes.
//!
//! The rules follow the checker that the WPT `conformance-checkers/`
//! documents expect: a reference is parsed with the URL error handler in
//! strict mode, so the first parse error is reported with the message text
//! that `messages.json` at pin `3d7a5a5` expects.

use crate::data_uri;

/// One rejected URL value.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Failure {
    /// Message after `Bad URL: `, with its final period.
    pub(crate) message: String,
    /// True when the checker reports a warning instead of an error.
    pub(crate) warning: bool,
}

/// Checks one URL attribute value.
///
/// `allow_empty` is true for an attribute whose datatype allows an empty or
/// whitespace-only value, as `href` on `a` does. Returns the first failure, or
/// `None` when the value passes.
pub(crate) fn check_iri_ref(value: &str, allow_empty: bool) -> Option<Failure> {
    if value.trim_matches(is_html_space).is_empty() {
        if allow_empty {
            return None;
        }
        return Some(Failure {
            message: "Must be non-empty.".to_owned(),
            warning: false,
        });
    }
    let trimmed = value.trim_matches(char::is_whitespace);
    if let Some((scheme, tail_start)) = split_scheme(trimmed) {
        return check_with_scheme(&scheme, &trimmed[tail_start..]);
    }
    check_relative(trimmed).err()
}

/// Checks one value whose datatype is an absolute URL.
///
/// No relative reference passes. `allow_empty` is true for attributes whose
/// datatype accepts an empty value, as `value` on an `input` of type `url`
/// does.
pub(crate) fn check_absolute(value: &str, allow_empty: bool) -> Option<Failure> {
    if value.trim_matches(is_html_space).is_empty() {
        if allow_empty {
            return None;
        }
        return Some(Failure {
            message: format!("The string “{}” is not an absolute URL.", value),
            warning: false,
        });
    }
    let trimmed = value.trim_matches(char::is_whitespace);
    if let Some((scheme, tail_start)) = split_scheme(trimmed) {
        return check_with_scheme(&scheme, &trimmed[tail_start..]);
    }
    Some(Failure {
        message: format!("The string “{trimmed}” is not an absolute URL."),
        warning: false,
    })
}

/// Checks the rest of a value after its scheme.
fn check_with_scheme(scheme: &str, tail: &str) -> Option<Failure> {
    let result = match scheme {
        "javascript" => Ok(()),
        "data" => check_data(tail),
        "http" | "https" | "ftp" => check_authority_url(tail),
        "file" => check_file(tail),
        "feed" | "webcal" => check_authority_url(tail),
        _ => check_scheme_data_url(tail),
    };
    result.err()
}

/// Returns true for an HTML space character.
fn is_html_space(c: char) -> bool {
    matches!(c, ' ' | '\t' | '\n' | '\x0C' | '\r')
}

/// Splits a leading scheme from a value.
///
/// Returns the lowercase scheme and the byte offset just after the colon.
/// Leading HTML spaces are skipped before the scheme, as the reference checker
/// does.
fn split_scheme(value: &str) -> Option<(String, usize)> {
    let mut scheme = String::new();
    let mut started = false;
    for (index, c) in value.char_indices() {
        if !started {
            if is_html_space(c) {
                continue;
            }
            if c.is_ascii_alphabetic() {
                started = true;
                scheme.push(c.to_ascii_lowercase());
                continue;
            }
            return None;
        }
        if c == ':' {
            return Some((scheme, index + 1));
        }
        if c.is_ascii_alphanumeric() || matches!(c, '+' | '-' | '.') {
            scheme.push(c.to_ascii_lowercase());
        } else {
            return None;
        }
    }
    None
}

/// Builds a parse failure whose message takes a final period.
fn error(message: impl Into<String>) -> Failure {
    Failure {
        message: format!("{}.", message.into()),
        warning: false,
    }
}

/// Builds a host failure. `inner` keeps its own final period when it has one.
fn host_error(inner: &str) -> Failure {
    Failure {
        message: format!("Invalid host: {inner}."),
        warning: false,
    }
}

/// Describes an illegal character for a component message.
fn describe(c: char) -> String {
    match c {
        ' ' => "space is not allowed".to_owned(),
        '\t' => "tab is not allowed".to_owned(),
        '\n' => "line break is not allowed".to_owned(),
        '\r' => "carriage return is not allowed".to_owned(),
        other => format!("“{other}” is not allowed"),
    }
}

/// Returns true when `c` is a URL code point.
fn is_url_code_point(c: char) -> bool {
    if c.is_ascii_alphanumeric() {
        return true;
    }
    if matches!(
        c,
        '!' | '$'
            | '&'
            | '\''
            | '('
            | ')'
            | '*'
            | '+'
            | ','
            | '-'
            | '.'
            | '/'
            | ':'
            | ';'
            | '='
            | '?'
            | '@'
            | '_'
            | '~'
    ) {
        return true;
    }
    let cp = u32::from(c);
    (0xA0..=0xD7FF).contains(&cp)
        || (0xE000..=0xFDCF).contains(&cp)
        || (0xFDF0..=0xFFEF).contains(&cp)
        || ((0x10000..=0x10FFFD).contains(&cp) && (cp & 0xFFFF) <= 0xFFFD)
}

/// Checks the two hexadecimal digits after a percent sign.
fn check_percent(chars: &[char], index: usize) -> Result<(), Failure> {
    let first = chars.get(index + 1).is_some_and(|c| c.is_ascii_hexdigit());
    let second = chars.get(index + 2).is_some_and(|c| c.is_ascii_hexdigit());
    if first && second {
        Ok(())
    } else {
        Err(error(
            "Percentage (\"%\") is not followed by two hexadecimal digits",
        ))
    }
}

/// Scans a path from `index` until the end.
fn scan_path(chars: &[char], mut index: usize) -> Result<(), Failure> {
    while index < chars.len() {
        let c = chars[index];
        match c {
            '\\' => return Err(error("Backslash (\"\\\") used as path segment delimiter")),
            '?' => return scan_query(chars, index + 1),
            '#' => return scan_fragment(chars, index + 1),
            '\t' | '\n' | '\r' => {
                return Err(error("Tab, new line or carriage return found"));
            }
            '%' => {
                check_percent(chars, index)?;
                index += 3;
                continue;
            }
            other if !is_url_code_point(other) => {
                return Err(error(format!(
                    "Illegal character in path segment: {}",
                    describe(other)
                )));
            }
            _ => {}
        }
        index += 1;
    }
    Ok(())
}

/// Scans a query from `index` until the end or a fragment.
fn scan_query(chars: &[char], mut index: usize) -> Result<(), Failure> {
    while index < chars.len() {
        let c = chars[index];
        match c {
            '#' => return scan_fragment(chars, index + 1),
            '\t' | '\n' | '\r' => {
                return Err(error("Tab, new line or carriage return found"));
            }
            '%' => {
                check_percent(chars, index)?;
                index += 3;
                continue;
            }
            other if !is_url_code_point(other) => {
                return Err(error(format!(
                    "Illegal character in query: {}",
                    describe(other)
                )));
            }
            _ => {}
        }
        index += 1;
    }
    Ok(())
}

/// Scans a fragment from `index` until the end.
fn scan_fragment(chars: &[char], mut index: usize) -> Result<(), Failure> {
    while index < chars.len() {
        let c = chars[index];
        match c {
            '\t' | '\n' | '\r' => {
                return Err(error("Tab, new line or carriage return found"));
            }
            '%' => {
                check_percent(chars, index)?;
                index += 3;
                continue;
            }
            other if !is_url_code_point(other) => {
                return Err(error(format!(
                    "Illegal character in fragment: {}",
                    describe(other)
                )));
            }
            _ => {}
        }
        index += 1;
    }
    Ok(())
}

/// Scans the scheme data of a non-special scheme.
fn scan_scheme_data(chars: &[char], mut index: usize) -> Result<(), Failure> {
    while index < chars.len() {
        let c = chars[index];
        match c {
            '?' => return scan_query(chars, index + 1),
            '#' => return scan_fragment(chars, index + 1),
            '%' => {
                check_percent(chars, index)?;
                index += 3;
                continue;
            }
            other if !is_url_code_point(other) => {
                return Err(error(format!(
                    "Illegal character in scheme data: {}",
                    describe(other)
                )));
            }
            _ => {}
        }
        index += 1;
    }
    Ok(())
}

/// Checks a value with an arbitrary non-special scheme.
fn check_scheme_data_url(tail: &str) -> Result<(), Failure> {
    let chars: Vec<char> = tail.chars().collect();
    scan_scheme_data(&chars, 0)
}

/// Checks a value with a scheme that takes an authority.
///
/// `tail` starts just after the colon.
fn check_authority_url(tail: &str) -> Result<(), Failure> {
    let chars: Vec<char> = tail.chars().collect();
    if chars.first() != Some(&'/') || chars.get(1) != Some(&'/') {
        return Err(error("Expected a slash (\"/\")"));
    }
    check_authority_and_rest(&chars, 2, false)
}

/// Parses the authority that starts at `start`, then the rest of the value.
fn check_authority_and_rest(chars: &[char], start: usize, is_file: bool) -> Result<(), Failure> {
    let mut at_flag = false;
    let mut buffer: Vec<char> = Vec::new();
    let mut index = start;
    while index < chars.len() {
        let c = chars[index];
        if matches!(c, '\t' | '\n' | '\r') {
            return Err(error("Tab, new line or carriage return found"));
        }
        if c == '@' {
            if at_flag {
                return Err(error(
                    "User or password contains an at symbol (\"@\") not percent-encoded",
                ));
            }
            check_userinfo(&buffer)?;
            at_flag = true;
            buffer.clear();
            index += 1;
            continue;
        }
        if matches!(c, '/' | '\\' | '?' | '#') {
            break;
        }
        buffer.push(c);
        index += 1;
    }
    let host_port: String = buffer.iter().collect();
    let (host, port) = split_host_port(&host_port);
    validate_host(host, is_file)?;
    check_port(port)?;
    if index >= chars.len() {
        return Ok(());
    }
    match chars[index] {
        '\\' => Err(error("Backslash (\"\\\") used as path segment delimiter")),
        '?' => scan_query(chars, index + 1),
        '#' => scan_fragment(chars, index + 1),
        _ => scan_path(chars, index),
    }
}

/// Checks the user or password part of an authority.
fn check_userinfo(chars: &[char]) -> Result<(), Failure> {
    let mut index = 0;
    while index < chars.len() {
        let c = chars[index];
        if matches!(c, '\t' | '\n' | '\r') {
            return Err(error("Tab, new line or carriage return found"));
        }
        if c == '%' {
            check_percent(chars, index)?;
            index += 3;
            continue;
        }
        // The pinned checker rejects every non-BMP character here: its
        // UTF-16 loop reads a surrogate code unit instead of the code point.
        if u32::from(c) > 0xFFFF || !is_url_code_point(c) {
            return Err(error(format!(
                "Illegal character in user or password: {}",
                describe(c)
            )));
        }
        index += 1;
    }
    Ok(())
}

/// Splits an authority into its host and port parts.
fn split_host_port(input: &str) -> (&str, &str) {
    let mut in_brackets = false;
    for (index, c) in input.char_indices() {
        match c {
            '[' => in_brackets = true,
            ']' => in_brackets = false,
            ':' if !in_brackets => return (&input[..index], &input[index + 1..]),
            _ => {}
        }
    }
    (input, "")
}

/// Checks the port part of an authority.
fn check_port(port: &str) -> Result<(), Failure> {
    if port.is_empty() {
        return Ok(());
    }
    if let Some(bad) = port.chars().find(|c| !c.is_ascii_digit()) {
        return Err(error(format!(
            "Illegal character in port: “{bad}” is not allowed"
        )));
    }
    let trimmed = port.trim_start_matches('0');
    if trimmed.len() > 5 {
        return Err(error("Port number must be less than 65536"));
    }
    let value: u32 = if trimmed.is_empty() {
        0
    } else {
        trimmed.parse().unwrap_or(65536)
    };
    if value > 65535 {
        return Err(error("Port number must be less than 65536"));
    }
    Ok(())
}

/// Checks a host name, an IPv6 address in brackets, or an empty host.
fn validate_host(host: &str, allow_empty: bool) -> Result<(), Failure> {
    if host.starts_with('[') {
        if !host.ends_with(']') {
            return Err(host_error("Illegal character"));
        }
        let inner = &host[1..host.len() - 1];
        if !is_ipv6(inner) {
            return Err(host_error("Illegal character"));
        }
        return Ok(());
    }
    if host.is_empty() {
        if allow_empty {
            return Ok(());
        }
        return Err(host_error("empty host"));
    }
    let decoded = percent_decode(host);
    let mapped = uts46_map(&decoded);
    for c in mapped.chars() {
        if is_idna_disallowed(c) {
            return Err(host_error(
                "A label or domain name contains disallowed characters.",
            ));
        }
    }
    for c in mapped.chars() {
        if matches!(
            c,
            '\0' | '\t'
                | '\n'
                | '\r'
                | ' '
                | '#'
                | '%'
                | '/'
                | ':'
                | '<'
                | '>'
                | '?'
                | '@'
                | '['
                | '\\'
                | ']'
                | '^'
                | '|'
        ) {
            let description = match c {
                ' ' => "space is not allowed".to_owned(),
                '\t' => "tab is not allowed".to_owned(),
                '\n' => "line break is not allowed".to_owned(),
                '\r' => "carriage return is not allowed".to_owned(),
                other => format!("“{other}” is not allowed"),
            };
            return Err(host_error(&format!(
                "Illegal character in domain: {description}"
            )));
        }
    }
    Ok(())
}

/// Returns true when `c` is a code point that IDNA disallows in a domain.
fn is_idna_disallowed(c: char) -> bool {
    let cp = u32::from(c);
    if (0xFDD0..=0xFDEF).contains(&cp) {
        return true;
    }
    if cp >= 0xFFFE && (cp & 0xFFFE) == 0xFFFE {
        return true;
    }
    cp < 0x20 || cp == 0x7F || (0x80..=0x9F).contains(&cp)
}

/// Decodes the percent-encoded bytes of a host name.
fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%'
            && index + 2 < bytes.len()
            && bytes[index + 1].is_ascii_hexdigit()
            && bytes[index + 2].is_ascii_hexdigit()
        {
            let high = hex_value(bytes[index + 1]);
            let low = hex_value(bytes[index + 2]);
            out.push((high << 4) | low);
            index += 3;
        } else {
            out.push(bytes[index]);
            index += 1;
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Applies the UTS 46 mapping that changes the shape of a domain.
fn uts46_map(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for c in input.chars() {
        let cp = u32::from(c);
        match c {
            '\u{3002}' | '\u{FF0E}' | '\u{FF61}' => out.push('.'),
            '\u{FF01}'..='\u{FF5E}' => out.push(char::from_u32(cp - 0xFEE0).unwrap_or(c)),
            '\u{00AD}' | '\u{200B}' | '\u{200C}' | '\u{200D}' | '\u{2060}' | '\u{FEFF}' => {}
            other => out.push(other),
        }
    }
    out
}

/// Returns the value of one ASCII hex digit.
fn hex_value(byte: u8) -> u8 {
    match byte {
        b'0'..=b'9' => byte - b'0',
        b'a'..=b'f' => byte - b'a' + 10,
        _ => byte - b'A' + 10,
    }
}

/// Returns true when `input` is an IPv6 address without its brackets.
fn is_ipv6(input: &str) -> bool {
    let (head, tail) = match input.split_once("::") {
        Some((head, tail)) => {
            if tail.contains("::") {
                return false;
            }
            (head, Some(tail))
        }
        None => (input, None),
    };
    match tail {
        Some(tail) => match (
            count_ipv6_groups(head, false),
            count_ipv6_groups(tail, true),
        ) {
            (Some(left), Some(right)) => left + right < 8,
            _ => false,
        },
        None => count_ipv6_groups(head, true) == Some(8),
    }
}

/// Counts the 16-bit groups of one side of an IPv6 address.
fn count_ipv6_groups(side: &str, allow_ipv4: bool) -> Option<usize> {
    if side.is_empty() {
        return Some(0);
    }
    let parts: Vec<&str> = side.split(':').collect();
    let mut count = 0;
    for (index, part) in parts.iter().enumerate() {
        if part.is_empty() {
            return None;
        }
        if part.contains('.') {
            if !allow_ipv4 || index != parts.len() - 1 || !is_ipv4(part) {
                return None;
            }
            count += 2;
        } else {
            if part.len() > 4 || !part.chars().all(|c| c.is_ascii_hexdigit()) {
                return None;
            }
            count += 1;
        }
    }
    Some(count)
}

/// Returns true when `input` is a dotted IPv4 address.
fn is_ipv4(input: &str) -> bool {
    let parts: Vec<&str> = input.split('.').collect();
    parts.len() == 4
        && parts.iter().all(|part| {
            !part.is_empty() && part.len() <= 3 && part.chars().all(|c| c.is_ascii_digit())
        })
}

/// Checks a value with the `file:` scheme.
fn check_file(tail: &str) -> Result<(), Failure> {
    let chars: Vec<char> = tail.chars().collect();
    let Some(&first) = chars.first() else {
        return Ok(());
    };
    if first == '/' || first == '\\' {
        if first == '\\' {
            return Err(error("Backslash (\"\\\") used as path segment delimiter"));
        }
        match chars.get(1) {
            Some('/') => return check_file_host(&chars, 2),
            Some('\\') => {
                return Err(error("Backslash (\"\\\") used as path segment delimiter"));
            }
            _ => return scan_path(&chars, 1),
        }
    }
    if first == '?' {
        return scan_query(&chars, 1);
    }
    if first == '#' {
        return scan_fragment(&chars, 1);
    }
    scan_path(&chars, 0)
}

/// Checks the host of a `file:` URL and the path that follows it.
fn check_file_host(chars: &[char], start: usize) -> Result<(), Failure> {
    let mut buffer: Vec<char> = Vec::new();
    let mut index = start;
    while index < chars.len() {
        let c = chars[index];
        if matches!(c, '\t' | '\n' | '\r') {
            return Err(error("Tab, new line or carriage return found"));
        }
        if matches!(c, '/' | '\\' | '?' | '#') {
            break;
        }
        buffer.push(c);
        index += 1;
    }
    let host: String = buffer.iter().collect();
    let mut host_chars = host.chars();
    let first = host_chars.next();
    let second = host_chars.next();
    let is_drive = host_chars.next().is_none()
        && first.is_some_and(|c| c.is_ascii_alphabetic())
        && matches!(second, Some(':') | Some('|'));
    if !is_drive {
        validate_host(&host, true)?;
    }
    if index >= chars.len() {
        return Ok(());
    }
    match chars[index] {
        '\\' => Err(error("Backslash (\"\\\") used as path segment delimiter")),
        '?' => scan_query(chars, index + 1),
        '#' => scan_fragment(chars, index + 1),
        _ => scan_path(chars, index),
    }
}

/// Checks a reference without a scheme against the base URL.
fn check_relative(value: &str) -> Result<(), Failure> {
    let chars: Vec<char> = value.chars().collect();
    let Some(&first) = chars.first() else {
        return Ok(());
    };
    match first {
        '\\' => Err(error("Backslash (\"\\\") used as path segment delimiter")),
        '/' => match chars.get(1) {
            Some('/') => check_authority_and_rest(&chars, 2, false),
            Some('\\') => Err(error("Backslash (\"\\\") used as path segment delimiter")),
            _ => scan_path(&chars, 1),
        },
        '?' => scan_query(&chars, 1),
        '#' => scan_fragment(&chars, 1),
        _ => scan_path(&chars, 0),
    }
}

/// Checks a `data:` URL, whose tail starts after the colon.
fn check_data(tail: &str) -> Result<(), Failure> {
    let chars: Vec<char> = tail.chars().collect();
    scan_scheme_data(&chars, 0)?;
    if chars.contains(&'#') {
        return Err(Failure {
            message: "Fragment is not allowed for data: URIs according to RFC 2397.".to_owned(),
            warning: true,
        });
    }
    let end = chars.iter().position(|&c| c == '?').unwrap_or(chars.len());
    let scheme_data: String = chars[..end].iter().collect();
    data_uri::check(&scheme_data).map_err(|message| Failure {
        message,
        warning: false,
    })
}
