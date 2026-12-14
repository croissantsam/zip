//! Data URL decoding.
//!
//! A payload is either percent-decoded or, after a `;base64` flag, decoded by
//! the forgiving-base64 algorithm of the Infra standard. `+` is kept literally,
//! as required for data URLs.

use std::fmt;
use whatwg_url_parser::Url;

/// A decoded `data:` URL.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DataUrl {
    mime_type: String,
    charset: Option<String>,
    bytes: Vec<u8>,
}

impl DataUrl {
    /// Decodes a URL when its scheme is `data`.
    ///
    /// Returns `Ok(None)` for other schemes.
    pub fn parse(url: &Url) -> Result<Option<Self>, DataUrlError> {
        if url.scheme() != "data" {
            return Ok(None);
        }
        let (metadata, payload) = url
            .path()
            .split_once(',')
            .ok_or(DataUrlError::MissingComma)?;
        let mut parts: Vec<&str> = metadata.split(';').collect();
        let media_type = parts.first().copied().unwrap_or_default();
        let mime_type = if media_type.trim().is_empty() {
            "text/plain".to_owned()
        } else {
            media_type.trim().to_ascii_lowercase()
        };
        // The standard gives the flag to the last parameter only, so
        // `data:text/plain;x=base64;base64,` is base64 and `data:;base64=x,`
        // is not.
        let base64 = parts
            .last()
            .is_some_and(|parameter| parameter.trim().eq_ignore_ascii_case("base64"));
        if base64 {
            parts.pop();
        }
        let mut charset = None;
        for parameter in parts.into_iter().skip(1) {
            let Some((name, value)) = parameter.split_once('=') else {
                continue;
            };
            if !name.trim().eq_ignore_ascii_case("charset") {
                continue;
            }
            let value = value
                .trim()
                .trim_matches(|character| character == '"' || character == '\'');
            if !value.is_empty() {
                charset = Some(value.to_ascii_lowercase());
            }
        }
        let bytes = if base64 {
            decode_base64(payload)?
        } else {
            percent_decode(payload)?
        };
        Ok(Some(Self {
            mime_type,
            charset,
            bytes,
        }))
    }

    /// Returns the lowercase media type without parameters.
    pub fn mime_type(&self) -> &str {
        &self.mime_type
    }

    /// Returns the lowercase `charset` parameter, when one is present.
    pub fn charset(&self) -> Option<&str> {
        self.charset.as_deref()
    }

    /// Returns the decoded payload bytes.
    pub fn bytes(&self) -> &[u8] {
        &self.bytes
    }

    /// Returns `true` for `text/html` payloads.
    pub fn is_html(&self) -> bool {
        self.mime_type == "text/html"
    }
}

/// A data URL decoding failure.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DataUrlError {
    /// The data URL has no comma that separates metadata from data.
    MissingComma,
    /// A base64 payload has a character outside the alphabet or a bad length.
    InvalidBase64,
    /// A percent escape is incomplete or not hexadecimal.
    InvalidPercentEncoding,
}

impl fmt::Display for DataUrlError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        let message = match self {
            Self::MissingComma => "data URL has no comma",
            Self::InvalidBase64 => "data URL has an invalid base64 payload",
            Self::InvalidPercentEncoding => "data URL has invalid percent encoding",
        };
        formatter.write_str(message)
    }
}

impl std::error::Error for DataUrlError {}

/// Decodes a base64 payload with the forgiving-base64 algorithm.
///
/// ASCII whitespace is removed. When the cleaned length is a multiple of four,
/// one or two trailing `=` are removed. A length with remainder one fails, and
/// so does any character outside the alphabet, `-` and `_` included.
fn decode_base64(payload: &str) -> Result<Vec<u8>, DataUrlError> {
    let mut cleaned: Vec<u8> = payload
        .bytes()
        .filter(|byte| !byte.is_ascii_whitespace())
        .collect();
    if cleaned.len() % 4 == 0 {
        if cleaned.last() == Some(&b'=') {
            cleaned.pop();
        }
        if cleaned.last() == Some(&b'=') {
            cleaned.pop();
        }
    }
    if cleaned.len() % 4 == 1 {
        return Err(DataUrlError::InvalidBase64);
    }
    let mut output = Vec::with_capacity(cleaned.len() / 4 * 3 + 2);
    let mut buffer: u32 = 0;
    let mut bits: u32 = 0;
    for byte in cleaned {
        let value = base64_value(byte).ok_or(DataUrlError::InvalidBase64)?;
        buffer = (buffer << 6) | u32::from(value);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            output.push((buffer >> bits) as u8);
            buffer &= (1 << bits) - 1;
        }
    }
    Ok(output)
}

fn base64_value(byte: u8) -> Option<u8> {
    match byte {
        b'A'..=b'Z' => Some(byte - b'A'),
        b'a'..=b'z' => Some(byte - b'a' + 26),
        b'0'..=b'9' => Some(byte - b'0' + 52),
        b'+' => Some(62),
        b'/' => Some(63),
        _ => None,
    }
}

fn percent_decode(payload: &str) -> Result<Vec<u8>, DataUrlError> {
    let input = payload.as_bytes();
    let mut output = Vec::with_capacity(input.len());
    let mut index = 0;
    while index < input.len() {
        if input[index] != b'%' {
            output.push(input[index]);
            index += 1;
            continue;
        }
        let high = input
            .get(index + 1)
            .copied()
            .and_then(hex_value)
            .ok_or(DataUrlError::InvalidPercentEncoding)?;
        let low = input
            .get(index + 2)
            .copied()
            .and_then(hex_value)
            .ok_or(DataUrlError::InvalidPercentEncoding)?;
        output.push((high << 4) | low);
        index += 3;
    }
    Ok(output)
}

fn hex_value(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}
