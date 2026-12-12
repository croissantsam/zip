//! Raw text and RCDATA element handling.
//!
//! `script` and `style` keep their contents verbatim. `title` and `textarea`
//! keep them as text but decode character references.

/// Raw text scanning state for one open raw text element.
pub(crate) struct RawText {
    pub(crate) name: String,
    pub(crate) decode_references: bool,
    /// `plaintext` has no end tag: it keeps the rest of the input.
    pub(crate) to_end: bool,
}

/// Returns the raw text state for an element name, if it is a raw text element.
///
/// A `noscript` element is a raw text element only when scripting is on. With
/// scripting off its children are markup, which the tree builder parses.
pub(crate) fn raw_text_for(name: &str, scripting: bool) -> Option<RawText> {
    match name {
        "script" | "style" => Some(RawText {
            name: name.to_owned(),
            decode_references: false,
            to_end: false,
        }),
        "plaintext" => Some(RawText {
            name: name.to_owned(),
            decode_references: false,
            to_end: true,
        }),
        "title" | "textarea" => Some(RawText {
            name: name.to_owned(),
            decode_references: true,
            to_end: false,
        }),
        "noscript" if scripting => Some(RawText {
            name: name.to_owned(),
            decode_references: false,
            to_end: false,
        }),
        _ => None,
    }
}

/// Finds the byte offset of the end tag that closes a `script` element.
///
/// A `<!--` switches to the escaped state, and a `<script` there switches to the
/// double escaped state, where `</script` does not close the element. `-->`
/// leaves each of those states again.
pub(crate) fn find_script_end(input: &str) -> Option<usize> {
    let mut index = 0;
    let mut escaped = false;
    let mut double = false;
    while index < input.len() {
        let rest = &input[index..];
        let bytes = rest.as_bytes();
        if !escaped {
            if rest.starts_with("<!--") {
                escaped = true;
                index += 4;
                continue;
            }
            if bytes.len() >= 8
                && bytes[..8].eq_ignore_ascii_case(b"</script")
                && ends_after_name(bytes, 8)
            {
                return Some(index);
            }
        } else if !double {
            if rest.starts_with("-->") {
                escaped = false;
                index += 3;
                continue;
            }
            if bytes.len() >= 8
                && bytes[..8].eq_ignore_ascii_case(b"</script")
                && ends_after_name(bytes, 8)
            {
                return Some(index);
            }
            if bytes.len() >= 7
                && bytes[..7].eq_ignore_ascii_case(b"<script")
                && starts_a_tag(bytes, 7)
            {
                double = true;
                index += 7;
                continue;
            }
        } else {
            if rest.starts_with("-->") {
                escaped = false;
                double = false;
                index += 3;
                continue;
            }
            if bytes.len() >= 8
                && bytes[..8].eq_ignore_ascii_case(b"</script")
                && starts_a_tag(bytes, 8)
            {
                double = false;
                index += 8;
                continue;
            }
        }
        index += rest.chars().next().map_or(1, char::len_utf8);
    }
    None
}

/// Returns `true` when the byte at `at` ends a tag name with whitespace, `/` or
/// `>`.
fn starts_a_tag(bytes: &[u8], at: usize) -> bool {
    bytes
        .get(at)
        .is_some_and(|byte| byte.is_ascii_whitespace() || *byte == b'/' || *byte == b'>')
}

/// Returns `true` when `</script` at `at - 8` closes at a `>` after the name.
fn ends_after_name(bytes: &[u8], at: usize) -> bool {
    if !starts_a_tag(bytes, at) {
        return false;
    }
    match bytes[at..].iter().position(|byte| *byte == b'>') {
        Some(end) => !bytes[at..at + end].contains(&b'<'),
        None => false,
    }
}

/// Finds the byte offset of the end tag that closes `name`.
///
/// The match ignores ASCII case and needs a `>`, after optional whitespace and
/// one `/`, so `</script>`, `</script >` and `</script/>` close it. A tag cut off
/// at end of input, such as `</script`, does not close it and stays text.
pub(crate) fn find_raw_end(input: &str, name: &str) -> Option<usize> {
    let mut search = 0;
    while let Some(relative) = input[search..].find("</") {
        let start = search + relative;
        let after = &input[start + 2..];
        if after.len() >= name.len()
            && after
                .get(..name.len())
                .is_some_and(|candidate| candidate.eq_ignore_ascii_case(name))
        {
            // The name must end there, not continue as `</scriptx>`.
            let tail = &after[name.len()..];
            let boundary = tail.chars().next().is_some_and(|character| {
                character.is_ascii_whitespace() || character == '/' || character == '>'
            });
            // Once the name matches, the tag closes at its `>`; anything before
            // it is attribute text. A tag with no `>` stays text.
            if boundary {
                if let Some(end) = tail.find('>') {
                    if !tail[..end].contains('<') {
                        return Some(start);
                    }
                }
            }
        }
        search = start + 2;
    }
    None
}
