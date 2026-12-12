//! URL handling and HTML encoding detection.
//!
//! This crate is the start of `zip-net`. It currently provides an absolute URL
//! parser with relative reference resolution, non-base64 data URL decoding and
//! byte-to-text decoding for HTML. HTTP, TLS, cookies and caches arrive with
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
mod url;

pub use data::{DataUrl, DataUrlError};
pub use encoding::{decode_html, decode_html_with_charset, DecodeError, DecodedHtml, TextEncoding};
pub use url::{Url, UrlError};
