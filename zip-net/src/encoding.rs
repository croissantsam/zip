//! HTML byte decoding for the supported encoding subset.

use std::fmt;

/// A text encoding supported by the decoder.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TextEncoding {
    /// UTF-8.
    Utf8,
    /// Windows-1252, which also covers the common ISO-8859-1 and ASCII labels.
    Windows1252,
}

impl TextEncoding {
    /// Returns the encoding name.
    pub fn name(self) -> &'static str {
        match self {
            Self::Utf8 => "utf-8",
            Self::Windows1252 => "windows-1252",
        }
    }

    /// Resolves a supported charset label without allocating.
    pub fn from_label(label: &str) -> Option<Self> {
        if label.eq_ignore_ascii_case("utf-8") || label.eq_ignore_ascii_case("utf8") {
            Some(Self::Utf8)
        } else if [
            "windows-1252",
            "cp1252",
            "iso-8859-1",
            "latin1",
            "us-ascii",
            "ascii",
        ]
        .iter()
        .any(|name| label.eq_ignore_ascii_case(name))
        {
            Some(Self::Windows1252)
        } else {
            None
        }
    }
}

/// Decoded HTML text with the chosen encoding.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DecodedHtml {
    /// Decoded text.
    pub text: String,
    /// Encoding used for decoding.
    pub encoding: TextEncoding,
    /// Whether a UTF-8 byte order mark was removed.
    pub had_bom: bool,
}

/// A decoding failure.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DecodeError {
    /// The input starts with a UTF-16 byte order mark, which is not supported.
    UnsupportedBom,
}

impl fmt::Display for DecodeError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::UnsupportedBom => formatter.write_str("UTF-16 HTML input is not supported"),
        }
    }
}

impl std::error::Error for DecodeError {}

/// Decodes HTML bytes with BOM and `<meta charset>` sniffing.
///
/// The detector reads at most the first 1024 bytes. An unknown charset label is
/// ignored and the Windows-1252 fallback is used.
pub fn decode_html(bytes: &[u8]) -> Result<DecodedHtml, DecodeError> {
    decode_html_with_charset(bytes, None)
}

/// Decodes HTML bytes with an optional transport charset hint.
///
/// A byte order mark wins over the hint, the hint wins over `<meta charset>`,
/// and an unknown hint is ignored. This order follows HTML encoding sniffing.
pub fn decode_html_with_charset(
    bytes: &[u8],
    charset: Option<&str>,
) -> Result<DecodedHtml, DecodeError> {
    let (bytes, had_bom) = if let Some(rest) = bytes.strip_prefix(&[0xef, 0xbb, 0xbf]) {
        (rest, true)
    } else if bytes.starts_with(&[0xff, 0xfe]) || bytes.starts_with(&[0xfe, 0xff]) {
        return Err(DecodeError::UnsupportedBom);
    } else {
        (bytes, false)
    };

    let encoding = if had_bom {
        TextEncoding::Utf8
    } else if let Some(encoding) = charset.and_then(TextEncoding::from_label) {
        encoding
    } else {
        sniff_meta_charset(bytes).unwrap_or(TextEncoding::Windows1252)
    };
    let text = match encoding {
        TextEncoding::Utf8 => String::from_utf8_lossy(bytes).into_owned(),
        TextEncoding::Windows1252 => decode_windows_1252(bytes),
    };
    Ok(DecodedHtml {
        text,
        encoding,
        had_bom,
    })
}

fn sniff_meta_charset(bytes: &[u8]) -> Option<TextEncoding> {
    let end = bytes.len().min(1024);
    let prefix: Vec<u8> = bytes[..end].to_ascii_lowercase();
    let mut index = 0;
    while index < prefix.len() {
        if prefix[index..].starts_with(b"<!--") {
            let comment_end = find_subslice(&prefix[index + 4..], b"-->")?;
            index += 4 + comment_end + 3;
            continue;
        }
        if starts_with_tag(&prefix[index..], b"script") {
            index = skip_element(&prefix, index, b"script");
            continue;
        }
        if starts_with_tag(&prefix[index..], b"style") {
            index = skip_element(&prefix, index, b"style");
            continue;
        }
        if starts_with_tag(&prefix[index..], b"meta") {
            let tag_end = prefix[index..]
                .iter()
                .position(|byte| *byte == b'>')
                .map_or(prefix.len(), |offset| index + offset);
            if let Some(label) = charset_label(&prefix[index..tag_end]) {
                if let Some(encoding) = encoding_from_label(&label) {
                    return Some(encoding);
                }
            }
            index = tag_end.saturating_add(1);
            continue;
        }
        index += 1;
    }
    None
}

fn starts_with_tag(input: &[u8], name: &[u8]) -> bool {
    input
        .strip_prefix(b"<")
        .and_then(|rest| rest.get(..name.len()))
        .is_some_and(|candidate| candidate == name)
}

fn skip_element(input: &[u8], start: usize, name: &[u8]) -> usize {
    let Some(tag_end) = input[start..]
        .iter()
        .position(|byte| *byte == b'>')
        .map(|offset| start + offset)
    else {
        return input.len();
    };
    let mut closing = Vec::with_capacity(name.len() + 2);
    closing.extend_from_slice(b"</");
    closing.extend_from_slice(name);
    let Some(relative) = find_subslice(&input[tag_end + 1..], &closing) else {
        return input.len();
    };
    let closing_start = tag_end + 1 + relative;
    input[closing_start..]
        .iter()
        .position(|byte| *byte == b'>')
        .map_or(input.len(), |offset| closing_start + offset + 1)
}

fn charset_label(tag: &[u8]) -> Option<String> {
    let mut search = 0;
    while let Some(position) = find_subslice(&tag[search..], b"charset") {
        let mut index = search + position + "charset".len();
        while tag
            .get(index)
            .is_some_and(|byte| byte.is_ascii_whitespace())
        {
            index += 1;
        }
        if tag.get(index) != Some(&b'=') {
            search = index;
            continue;
        }
        index += 1;
        while tag
            .get(index)
            .is_some_and(|byte| byte.is_ascii_whitespace())
        {
            index += 1;
        }
        if tag
            .get(index)
            .is_some_and(|byte| *byte == b'"' || *byte == b'\'')
        {
            index += 1;
        }
        let start = index;
        while tag.get(index).is_some_and(|byte| {
            !byte.is_ascii_whitespace() && !matches!(byte, b';' | b'"' | b'\'' | b'>')
        }) {
            index += 1;
        }
        if index > start {
            return Some(String::from_utf8_lossy(&tag[start..index]).into_owned());
        }
        search = start.max(search + 1);
    }
    None
}

fn encoding_from_label(label: &str) -> Option<TextEncoding> {
    TextEncoding::from_label(label)
}

fn find_subslice(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    if needle.is_empty() || haystack.len() < needle.len() {
        return None;
    }
    haystack
        .windows(needle.len())
        .position(|window| window == needle)
}

fn decode_windows_1252(bytes: &[u8]) -> String {
    let mut output = String::with_capacity(bytes.len());
    for &byte in bytes {
        let character = if (0x80..=0x9f).contains(&byte) {
            windows_1252_character(byte)
        } else {
            char::from(byte)
        };
        output.push(character);
    }
    output
}

fn windows_1252_character(byte: u8) -> char {
    match byte {
        0x80 => '\u{20ac}',
        0x82 => '\u{201a}',
        0x83 => '\u{0192}',
        0x84 => '\u{201e}',
        0x85 => '\u{2026}',
        0x86 => '\u{2020}',
        0x87 => '\u{2021}',
        0x88 => '\u{02c6}',
        0x89 => '\u{2030}',
        0x8a => '\u{0160}',
        0x8b => '\u{2039}',
        0x8c => '\u{0152}',
        0x8e => '\u{017d}',
        0x91 => '\u{2018}',
        0x92 => '\u{2019}',
        0x93 => '\u{201c}',
        0x94 => '\u{201d}',
        0x95 => '\u{2022}',
        0x96 => '\u{2013}',
        0x97 => '\u{2014}',
        0x98 => '\u{02dc}',
        0x99 => '\u{2122}',
        0x9a => '\u{0161}',
        0x9b => '\u{203a}',
        0x9c => '\u{0153}',
        0x9e => '\u{017e}',
        0x9f => '\u{0178}',
        _ => char::from(byte),
    }
}

#[cfg(test)]
mod tests {
    use super::{DecodeError, TextEncoding, decode_html, decode_html_with_charset};

    #[test]
    fn strips_utf8_bom() {
        let decoded = decode_html(b"\xef\xbb\xbf<p>caf\xc3\xa9</p>").unwrap();
        assert_eq!(decoded.text, "<p>café</p>");
        assert_eq!(decoded.encoding, TextEncoding::Utf8);
        assert!(decoded.had_bom);
    }

    #[test]
    fn detects_meta_charset() {
        let decoded = decode_html(b"<meta charset=\"UTF-8\"><p>caf\xc3\xa9</p>").unwrap();
        assert_eq!(decoded.text, "<meta charset=\"UTF-8\"><p>café</p>");
        assert_eq!(decoded.encoding, TextEncoding::Utf8);

        let content_type = decode_html(
            b"<meta http-equiv=content-type content=\"text/html; charset=windows-1252\">caf\xe9",
        )
        .unwrap();
        assert_eq!(content_type.encoding, TextEncoding::Windows1252);
        assert!(content_type.text.ends_with("café"));
    }

    #[test]
    fn falls_back_to_windows_1252() {
        let decoded = decode_html(b"caf\xe9 \x80").unwrap();
        assert_eq!(decoded.text, "café €");
        assert_eq!(decoded.encoding, TextEncoding::Windows1252);
        assert!(!decoded.had_bom);
    }

    #[test]
    fn rejects_utf16_bom() {
        assert_eq!(
            decode_html(b"\xff\xfe<\0p\0>\0"),
            Err(DecodeError::UnsupportedBom)
        );
        assert_eq!(
            decode_html(b"\xfe\xff\0<\0p"),
            Err(DecodeError::UnsupportedBom)
        );
    }

    #[test]
    fn unknown_labels_use_fallback() {
        let decoded = decode_html(b"<meta charset=shift_jis>caf\xe9").unwrap();
        assert_eq!(decoded.encoding, TextEncoding::Windows1252);
        assert!(decoded.text.ends_with("café"));
    }

    #[test]
    fn charset_hint_wins_over_fallback_and_meta() {
        let hinted = decode_html_with_charset(b"caf\xc3\xa9", Some("UTF-8")).unwrap();
        assert_eq!(hinted.text, "café");
        assert_eq!(hinted.encoding, TextEncoding::Utf8);

        let meta =
            decode_html_with_charset(b"<meta charset=windows-1252>caf\xc3\xa9", Some("utf-8"))
                .unwrap();
        assert_eq!(meta.encoding, TextEncoding::Utf8);

        let unknown = decode_html_with_charset(b"caf\xe9", Some("shift_jis")).unwrap();
        assert_eq!(unknown.encoding, TextEncoding::Windows1252);
        assert_eq!(unknown.text, "café");
    }

    #[test]
    fn bom_wins_over_charset_hint() {
        let decoded =
            decode_html_with_charset(b"\xef\xbb\xbfcaf\xc3\xa9", Some("windows-1252")).unwrap();
        assert_eq!(decoded.encoding, TextEncoding::Utf8);
        assert_eq!(decoded.text, "café");
    }

    #[test]
    fn ignores_meta_inside_comments_and_scripts() {
        let commented = decode_html(b"<!-- <meta charset=utf-8> -->caf\xe9").unwrap();
        assert_eq!(commented.encoding, TextEncoding::Windows1252);

        let scripted =
            decode_html(b"<script>var x = '<meta charset=utf-8>';</script>caf\xe9").unwrap();
        assert_eq!(scripted.encoding, TextEncoding::Windows1252);
    }
}
