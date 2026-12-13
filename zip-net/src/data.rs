//! Data URL decoding.
//!
//! Only non-base64 payloads are supported. The payload is percent-decoded to
//! bytes; `+` is kept literally, as required for data URLs.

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
        if metadata
            .rsplit(';')
            .next()
            .is_some_and(|part| part.eq_ignore_ascii_case("base64"))
        {
            return Err(DataUrlError::Base64Unsupported);
        }
        let mut parts = metadata.split(';');
        let media_type = parts.next().unwrap_or_default().trim().to_ascii_lowercase();
        let mime_type = if media_type.is_empty() {
            "text/plain".to_owned()
        } else {
            media_type
        };
        let mut charset = None;
        for parameter in parts {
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
        Ok(Some(Self {
            mime_type,
            charset,
            bytes: percent_decode(payload)?,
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
    /// Base64 data URLs are not supported yet.
    Base64Unsupported,
    /// A percent escape is incomplete or not hexadecimal.
    InvalidPercentEncoding,
}

impl fmt::Display for DataUrlError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        let message = match self {
            Self::MissingComma => "data URL has no comma",
            Self::Base64Unsupported => "base64 data URLs are not supported",
            Self::InvalidPercentEncoding => "data URL has invalid percent encoding",
        };
        formatter.write_str(message)
    }
}

impl std::error::Error for DataUrlError {}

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

#[cfg(test)]
mod tests {
    use super::{DataUrl, DataUrlError};
    use crate::Url;

    #[test]
    fn decodes_html_payload() {
        let url = Url::parse("data:text/html,%3Ctitle%3EHi%3C%2Ftitle%3E").unwrap();
        let data = DataUrl::parse(&url).unwrap().unwrap();
        assert!(data.is_html());
        assert_eq!(data.mime_type(), "text/html");
        assert_eq!(data.bytes(), b"<title>Hi</title>");
    }

    #[test]
    fn defaults_to_text_plain() {
        let url = Url::parse("data:,hello%20world").unwrap();
        let data = DataUrl::parse(&url).unwrap().unwrap();
        assert_eq!(data.mime_type(), "text/plain");
        assert_eq!(data.bytes(), b"hello world");
    }

    #[test]
    fn parses_parameters_and_returns_none_for_other_schemes() {
        let url = Url::parse("data:text/html;charset=UTF-8,%3Cp%3Ex").unwrap();
        let data = DataUrl::parse(&url).unwrap().unwrap();
        assert!(data.is_html());
        assert_eq!(data.charset(), Some("utf-8"));
        assert_eq!(data.bytes(), b"<p>x");

        let about = Url::parse("about:blank").unwrap();
        assert_eq!(DataUrl::parse(&about), Ok(None));
    }

    #[test]
    fn rejects_missing_data_and_bad_escapes() {
        let missing = Url::parse("data:text/plain").unwrap();
        assert_eq!(DataUrl::parse(&missing), Err(DataUrlError::MissingComma));

        let base64 = Url::parse("data:text/html;base64,PGgxPg==").unwrap();
        assert_eq!(
            DataUrl::parse(&base64),
            Err(DataUrlError::Base64Unsupported)
        );

        let bad = Url::parse("data:text/plain,%ZZ").unwrap();
        assert_eq!(
            DataUrl::parse(&bad),
            Err(DataUrlError::InvalidPercentEncoding)
        );
    }
}
