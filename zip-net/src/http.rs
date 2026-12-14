//! The HTTP/1.1 client behind a page request.
//!
//! This module sends one request to one origin and reads one response. It owns
//! the cookie jar and the cache of one page, and no promise: it is the
//! transport under the network trait of `zip-js`, and the engine decides what a
//! page sees.
//!
//! # Supported subset
//!
//! - `http:` over a TCP connection. `https:` returns
//!   [`HttpError::UnsupportedScheme`] until TLS arrives.
//! - One response per connection: every request asks for `Connection: close`
//!   and reads the body to end of file when no length is given. There is no
//!   connection pool yet.
//! - Line endings: `\r\n` and a lone `\n` terminate a line, as RFC 9112
//!   allows. A bare `\r`, and a field line that folds, is an error. A line
//!   that ends at the end of file, without its terminator, is an error.
//! - The field section ends at a blank line or at the end of the connection,
//!   so a server that closes after its last field line sends a complete
//!   response, as `fetch/h1-parsing/resources/status-code.py` does.
//! - Status codes 0 to 999 with up to three digits, as the Fetch standard
//!   accepts them. An interim `1xx` response is skipped.
//! - Body framing: `Content-Length` (duplicate values must agree), chunked
//!   transfer coding, no body for `HEAD`, `204` and `304`, and end of file
//!   otherwise. No transfer coding other than `chunked` is supported.
//! - Content coding: none. The client sends no `Accept-Encoding`, so a server
//!   has no reason to compress.
//!
//! The parser follows the WPT `fetch/h1-parsing/` and `fetch/content-length/`
//! cases. `docs/conformance-status.md` records what runs.

mod request;
mod response;

use crate::cache::{CacheLookup, HttpCache};
use crate::cookie::CookieJar;
use crate::data::{DataUrl, DataUrlError};
use std::cell::RefCell;
use std::fmt;
use std::io::{BufReader, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::time::Duration;
use whatwg_url_parser::UrlError;

pub use request::HttpRequest;
pub use response::HttpResponse;

/// Why a request produced no response.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum HttpError {
    /// The URL does not parse.
    Url(UrlError),
    /// The URL scheme is not `http`. `https` needs TLS, which is not here yet.
    UnsupportedScheme,
    /// A request cannot be written as HTTP.
    InvalidRequest(&'static str),
    /// The bytes on the connection are not one HTTP/1.1 response.
    InvalidResponse(&'static str),
    /// The connection failed, or it closed in the middle of a response.
    Io(String),
    /// The redirect chain is longer than the client allows.
    TooManyRedirects,
    /// The response body is larger than the client allows.
    BodyTooLarge,
    /// A `data:` URL that the client cannot decode yet.
    DataUrl(DataUrlError),
}

impl fmt::Display for HttpError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Url(error) => write!(formatter, "invalid URL: {error:?}"),
            Self::UnsupportedScheme => formatter.write_str("only http: is supported"),
            Self::InvalidRequest(reason) => write!(formatter, "invalid request: {reason}"),
            Self::InvalidResponse(reason) => write!(formatter, "invalid response: {reason}"),
            Self::Io(reason) => write!(formatter, "connection failed: {reason}"),
            Self::TooManyRedirects => formatter.write_str("too many redirects"),
            Self::BodyTooLarge => formatter.write_str("the response body is too large"),
            Self::DataUrl(error) => write!(formatter, "invalid data URL: {error}"),
        }
    }
}

impl std::error::Error for HttpError {}

impl From<UrlError> for HttpError {
    fn from(error: UrlError) -> Self {
        Self::Url(error)
    }
}

impl From<DataUrlError> for HttpError {
    fn from(error: DataUrlError) -> Self {
        Self::DataUrl(error)
    }
}

/// An HTTP/1.1 client for page requests.
///
/// One client serves one page. It keeps the cookies that page received and the
/// responses its cache may reuse, so both outlive a call to [`Client::send`].
/// It opens one connection per request and holds none between calls.
///
/// The jar and the cache sit behind a [`RefCell`]: the engine sends the requests
/// of one page one at a time from the same thread, and the trait of `zip-js`
/// lends the client the way it took it.
#[derive(Clone, Debug)]
pub struct Client {
    timeout: Duration,
    max_redirects: usize,
    max_body_bytes: usize,
    cookies: RefCell<CookieJar>,
    cache: RefCell<HttpCache>,
}

impl Default for Client {
    fn default() -> Self {
        Self::new()
    }
}

impl Client {
    /// Creates a client with a 30 second timeout, 20 redirects and a 64 MiB
    /// body limit.
    pub fn new() -> Self {
        Self {
            timeout: Duration::from_secs(30),
            max_redirects: 20,
            max_body_bytes: 64 * 1024 * 1024,
            cookies: RefCell::new(CookieJar::new()),
            cache: RefCell::new(HttpCache::new()),
        }
    }

    /// Sets the connect, read and write timeout.
    pub fn with_timeout(mut self, timeout: Duration) -> Self {
        self.timeout = timeout;
        self
    }

    /// Sets how many redirects one request may follow.
    pub fn with_redirect_limit(mut self, limit: usize) -> Self {
        self.max_redirects = limit;
        self
    }

    /// Sets the largest response body the client accepts.
    pub fn with_body_limit(mut self, limit: usize) -> Self {
        self.max_body_bytes = limit;
        self
    }

    /// Sends `request` and reads the response, following redirects.
    ///
    /// A `301`, `302` or `303` turns a `POST` into a body-less `GET`; `307` and
    /// `308` keep the method and the body. `303` also turns any other method
    /// except `HEAD` into `GET`, as the Fetch standard says. An `Authorization`
    /// header is dropped when a redirect leaves the origin.
    ///
    /// A `GET` reads and writes the cache of the page. A fresh entry answers
    /// the request with no socket; a stale one sends a conditional request, and
    /// a `304 Not Modified` hands the page the stored response instead.
    ///
    /// # Errors
    ///
    /// Every failure is an [`HttpError`]: a scheme other than `http`, a
    /// request that is not HTTP, a connection failure, bytes that are not an
    /// HTTP/1.1 response, a body over the limit, or too long a redirect chain.
    pub fn send(&self, mut request: HttpRequest) -> Result<HttpResponse, HttpError> {
        // A `data:` URL needs no socket: the client decodes it and answers as
        // the user agent that owns the bytes. `fetch/api/basic/scheme-data`
        // checks the status, the content type and the body.
        if request.url().scheme() == "data" {
            return data_response(&request, self.max_body_bytes);
        }
        let mut stale = false;
        if cacheable(&request) {
            // The borrow ends before the match body: `conditional` takes the
            // cache again, and one `RefCell` cannot be lent twice.
            let lookup = self.cache.borrow_mut().lookup(&request);
            match lookup {
                CacheLookup::Fresh(response) => return Ok(*response),
                CacheLookup::Stale => {
                    stale = true;
                    request = self.cache.borrow().conditional(&request);
                }
                CacheLookup::Miss => {}
            }
        }
        let mut hops = 0;
        let response = loop {
            let response = self.send_once(&request)?;
            let Some(next) = redirect(&request, &response)? else {
                break response;
            };
            hops += 1;
            if hops > self.max_redirects {
                return Err(HttpError::TooManyRedirects);
            }
            request = next;
        };
        if !cacheable(&request) {
            return Ok(response);
        }
        // A page never sees a `304`: it is the validation of a stored response.
        if stale && response.status == 304 {
            if let Some(stored) = self.cache.borrow_mut().validated(&request, &response) {
                return Ok(stored);
            }
            // The entry left the cache, so the validator means nothing here:
            // ask once more without it rather than hand the page a `304`.
            let mut plain = request.clone();
            plain.remove_header("if-none-match");
            plain.remove_header("if-modified-since");
            let response = self.send_once(&plain)?;
            self.cache.borrow_mut().store(&plain, &response);
            return Ok(response);
        }
        self.cache.borrow_mut().store(&request, &response);
        Ok(response)
    }

    /// Sends one request, without following a redirect.
    ///
    /// The request gains the `Cookie` field of its own URL, and every
    /// `Set-Cookie` field of the response goes into the jar of the page.
    fn send_once(&self, request: &HttpRequest) -> Result<HttpResponse, HttpError> {
        let mut request = request.clone();
        let url = request.url();
        if url.scheme() != "http" {
            return Err(HttpError::UnsupportedScheme);
        }
        let host = url.host().ok_or(HttpError::UnsupportedScheme)?.to_owned();
        let port = url.port().unwrap_or(80);
        // A page cannot set `Cookie` itself, so a value that is already there
        // came from the jar of a redirect hop: keep the one the jar sends.
        if request.header("cookie").is_none() {
            if let Some(value) = self.cookies.borrow().header_for(url) {
                request = request.with_header("Cookie", &value);
            }
        }
        let url = request.url().clone();
        let stream = connect(&host, port, self.timeout)?;
        stream
            .set_read_timeout(Some(self.timeout))
            .map_err(io_error)?;
        stream
            .set_write_timeout(Some(self.timeout))
            .map_err(io_error)?;

        let bytes = request.serialize()?;
        let mut writer = &stream;
        writer.write_all(&bytes).map_err(io_error)?;

        let mut reader = BufReader::new(stream);
        let response = response::read(&mut reader, request.method(), self.max_body_bytes)?;
        // A `Set-Cookie` field never combines with another, so each one is a
        // cookie of its own, stored against the URL that answered.
        for (name, value) in &response.headers {
            if name.eq_ignore_ascii_case("set-cookie") {
                self.cookies.borrow_mut().store(&url, value);
            }
        }
        Ok(response)
    }
}

/// Reports whether a request may read and write the cache.
///
/// Only a `GET` without a `no-store` request directive takes part. A page that
/// asks for a fresh copy bypasses the stored one, as RFC 9111 says.
fn cacheable(request: &HttpRequest) -> bool {
    request.method().eq_ignore_ascii_case("GET")
        && !request.header("cache-control").is_some_and(|value| {
            value
                .split(',')
                .any(|directive| directive.trim().eq_ignore_ascii_case("no-store"))
        })
}

/// Builds the response that a `data:` URL stands for.
///
/// The status is always `200 OK` and the content type is the media type of the
/// URL with its charset. A `HEAD` request gets the same fields and no body.
/// Base64 payloads are refused until the decoder supports them.
fn data_response(request: &HttpRequest, max_body: usize) -> Result<HttpResponse, HttpError> {
    let Some(data) = DataUrl::parse(request.url())? else {
        return Err(HttpError::UnsupportedScheme);
    };
    if data.bytes().len() > max_body {
        return Err(HttpError::BodyTooLarge);
    }
    // A `text/plain` data URL defaults to US-ASCII, as the URL standard says;
    // any other media type carries a charset only when the URL names one.
    let content_type = match (data.mime_type(), data.charset()) {
        ("text/plain", None) => "text/plain;charset=US-ASCII".to_owned(),
        (mime, None) => mime.to_owned(),
        (mime, Some(charset)) => format!("{mime};charset={charset}"),
    };
    let body = if request.method().eq_ignore_ascii_case("HEAD") {
        Vec::new()
    } else {
        data.bytes().to_vec()
    };
    Ok(HttpResponse {
        status: 200,
        status_text: "OK".to_owned(),
        headers: vec![
            ("content-type".to_owned(), content_type),
            ("content-length".to_owned(), data.bytes().len().to_string()),
        ],
        body,
    })
}

/// Connects to one origin, trying every resolved address.
fn connect(host: &str, port: u16, timeout: Duration) -> Result<TcpStream, HttpError> {
    let target = if host.starts_with('[') || !host.contains(':') {
        format!("{host}:{port}")
    } else {
        format!("[{host}]:{port}")
    };
    let addresses = target
        .to_socket_addrs()
        .map_err(|error| HttpError::Io(format!("cannot resolve {target}: {error}")))?;
    let mut last = HttpError::Io(format!("cannot resolve {target}"));
    for address in addresses {
        match TcpStream::connect_timeout(&address, timeout) {
            Ok(stream) => return Ok(stream),
            Err(error) => last = HttpError::Io(format!("cannot connect to {target}: {error}")),
        }
    }
    Err(last)
}

/// Wraps an input/output error as a typed failure.
pub(crate) fn io_error(error: std::io::Error) -> HttpError {
    HttpError::Io(error.to_string())
}

/// Reports whether a byte may appear in a method or a field name.
pub(crate) fn is_token(byte: u8) -> bool {
    matches!(
        byte,
        b'!' | b'#'
            | b'$'
            | b'%'
            | b'&'
            | b'\''
            | b'*'
            | b'+'
            | b'-'
            | b'.'
            | b'^'
            | b'_'
            | b'`'
            | b'|'
            | b'~'
    ) || byte.is_ascii_alphanumeric()
}

/// Reports whether a byte may appear in a field value.
///
/// Field values take `HTAB`, printable ASCII and obs-text. A CTL, a `NUL`, a
/// `CR` and a `LF` are errors, as RFC 9110 requires.
pub(crate) fn is_field_value(byte: u8) -> bool {
    byte == b'\t' || (0x20..=0x7e).contains(&byte) || byte >= 0x80
}

/// Returns `bytes` without its leading and trailing optional whitespace.
pub(crate) fn trim_ows(bytes: &[u8]) -> &[u8] {
    let start = bytes
        .iter()
        .position(|byte| *byte != b' ' && *byte != b'\t')
        .unwrap_or(bytes.len());
    let end = bytes
        .iter()
        .rposition(|byte| *byte != b' ' && *byte != b'\t')
        .map_or(start, |index| index + 1);
    &bytes[start..end.max(start)]
}

/// Builds the request that a redirect response asks for.
fn redirect(
    request: &HttpRequest,
    response: &HttpResponse,
) -> Result<Option<HttpRequest>, HttpError> {
    if !matches!(response.status, 301 | 302 | 303 | 307 | 308) {
        return Ok(None);
    }
    let Some(location) = response.header("location") else {
        return Ok(None);
    };
    let target = request.url().join(location)?;
    if target.scheme() != "http" {
        return Err(HttpError::UnsupportedScheme);
    }
    let origin_changed = request.url().origin() != target.origin();
    let mut next = request.clone();
    next.set_url(target);
    if drops_body(response.status, request.method()) {
        next.set_method("GET");
        next.set_body(Vec::new());
        next.remove_header("content-length");
        next.remove_header("content-type");
        next.remove_header("transfer-encoding");
    }
    if origin_changed {
        next.remove_header("authorization");
    }
    Ok(Some(next))
}

/// Reports whether a redirect turns the method into a body-less `GET`.
fn drops_body(status: u16, method: &str) -> bool {
    if method.eq_ignore_ascii_case("HEAD") {
        return false;
    }
    match status {
        303 => true,
        301 | 302 => method.eq_ignore_ascii_case("POST"),
        _ => false,
    }
}
