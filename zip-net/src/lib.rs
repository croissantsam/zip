//! URL handling and HTML encoding detection.
//!
//! This crate is the start of `zip-net`. It provides non-base64 data URL
//! decoding and byte-to-text decoding for HTML, and re-exports the URL parser
//! of the `whatwg-url-parser` brick. HTTP, TLS, cookies and caches arrive with
//! milestone M4.
//!
//! # Supported encoding subset
//!
//! UTF-8 and Windows-1252 are supported. Detection reads a UTF-8 byte order
//! mark, an optional transport charset hint and `charset` attributes in the
//! first 1024 bytes. Without a declaration the fallback is Windows-1252. Other
//! encodings are not decoded yet.

#![forbid(unsafe_code)]

mod data;
mod encoding;

pub use data::{DataUrl, DataUrlError};
pub use encoding::{DecodeError, DecodedHtml, TextEncoding, decode_html, decode_html_with_charset};
pub use whatwg_url_parser::{Url, UrlError};
