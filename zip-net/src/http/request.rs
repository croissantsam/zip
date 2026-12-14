//! The wire form of one HTTP request.

use super::{HttpError, is_field_value, is_token};
use whatwg_url_parser::Url;

/// One HTTP request, resolved against its base URL.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct HttpRequest {
    method: String,
    url: Url,
    headers: Vec<(String, String)>,
    body: Vec<u8>,
}

impl HttpRequest {
    /// Builds a request for `url` with `method`.
    ///
    /// # Errors
    ///
    /// Returns [`HttpError::Url`] when `url` does not parse, and
    /// [`HttpError::InvalidRequest`] when `method` is empty or is not an HTTP
    /// token.
    pub fn new(method: &str, url: &str) -> Result<Self, HttpError> {
        if method.is_empty() || !method.bytes().all(is_token) {
            return Err(HttpError::InvalidRequest("method is not a token"));
        }
        Ok(Self {
            method: method.to_owned(),
            url: Url::parse(url)?,
            headers: Vec::new(),
            body: Vec::new(),
        })
    }

    /// Builds a `GET` request.
    ///
    /// # Errors
    ///
    /// Returns [`HttpError::Url`] when `url` does not parse.
    pub fn get(url: &str) -> Result<Self, HttpError> {
        Self::new("GET", url)
    }

    /// Builds a `POST` request with `body`.
    ///
    /// # Errors
    ///
    /// Returns [`HttpError::Url`] when `url` does not parse.
    pub fn post(url: &str, body: Vec<u8>) -> Result<Self, HttpError> {
        let mut request = Self::new("POST", url)?;
        request.body = body;
        Ok(request)
    }

    /// Returns the method.
    pub fn method(&self) -> &str {
        &self.method
    }

    /// Returns the URL.
    pub fn url(&self) -> &Url {
        &self.url
    }

    /// Returns the header pairs in the order the page set them.
    pub fn headers(&self) -> &[(String, String)] {
        &self.headers
    }

    /// Returns the first value of `name`, compared without case.
    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(field, _)| field.eq_ignore_ascii_case(name))
            .map(|(_, value)| value.as_str())
    }

    /// Returns the body, empty for a body-less request.
    pub fn body(&self) -> &[u8] {
        &self.body
    }

    /// Adds one header pair. A repeated name is kept as a second pair.
    pub fn with_header(mut self, name: &str, value: &str) -> Self {
        self.headers.push((name.to_owned(), value.to_owned()));
        self
    }

    /// Sets the body.
    pub fn with_body(mut self, body: Vec<u8>) -> Self {
        self.body = body;
        self
    }

    /// Replaces the URL, as a redirect does.
    pub(crate) fn set_url(&mut self, url: Url) {
        self.url = url;
    }

    /// Replaces the method.
    pub(crate) fn set_method(&mut self, method: &str) {
        self.method = method.to_owned();
    }

    /// Replaces the body.
    pub(crate) fn set_body(&mut self, body: Vec<u8>) {
        self.body = body;
    }

    /// Removes every pair named `name`, compared without case.
    pub(crate) fn remove_header(&mut self, name: &str) {
        self.headers
            .retain(|(field, _)| !field.eq_ignore_ascii_case(name));
    }

    /// Writes the request head and body as bytes for one connection.
    ///
    /// `Host` and `Connection: close` are added when the page set no value for
    /// them, and `Content-Length` follows the body when there is no explicit
    /// length and no transfer coding.
    ///
    /// # Errors
    ///
    /// Returns [`HttpError::InvalidRequest`] for a header name that is not a
    /// token, a value with a forbidden byte, or a URL with no host.
    pub(crate) fn serialize(&self) -> Result<Vec<u8>, HttpError> {
        let mut head = String::with_capacity(256);
        head.push_str(&self.method);
        head.push(' ');
        head.push_str(&target(&self.url));
        head.push_str(" HTTP/1.1\r\n");

        let has_host = self.header("host").is_some();
        let has_length = self.header("content-length").is_some();
        let has_coding = self.header("transfer-encoding").is_some();
        let has_connection = self.header("connection").is_some();

        for (name, value) in &self.headers {
            if name.is_empty() || !name.bytes().all(is_token) {
                return Err(HttpError::InvalidRequest("header name is not a token"));
            }
            if !value.bytes().all(is_field_value) {
                return Err(HttpError::InvalidRequest(
                    "header value has a forbidden byte",
                ));
            }
            head.push_str(name);
            head.push_str(": ");
            head.push_str(value);
            head.push_str("\r\n");
        }
        if !has_host {
            head.push_str("Host: ");
            head.push_str(&authority(&self.url)?);
            head.push_str("\r\n");
        }
        if !has_connection {
            head.push_str("Connection: close\r\n");
        }
        if !self.body.is_empty() && !has_length && !has_coding {
            head.push_str("Content-Length: ");
            head.push_str(&self.body.len().to_string());
            head.push_str("\r\n");
        }
        head.push_str("\r\n");

        let mut bytes = head.into_bytes();
        bytes.extend_from_slice(&self.body);
        Ok(bytes)
    }
}

/// Returns the request target: the path and the query.
fn target(url: &Url) -> String {
    let path = url.path();
    let mut target = if path.is_empty() {
        "/".to_owned()
    } else {
        path.to_owned()
    };
    if let Some(query) = url.query() {
        target.push('?');
        target.push_str(query);
    }
    target
}

/// Returns the `Host` value of a URL.
fn authority(url: &Url) -> Result<String, HttpError> {
    let host = url
        .host()
        .ok_or(HttpError::InvalidRequest("URL has no host"))?;
    let mut authority = if host.contains(':') && !host.starts_with('[') {
        format!("[{host}]")
    } else {
        host.to_owned()
    };
    if let Some(port) = url.port() {
        authority.push(':');
        authority.push_str(&port.to_string());
    }
    Ok(authority)
}
