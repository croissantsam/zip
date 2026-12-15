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
//! - One response per connection: every request asks for `Connection:
//!   keep-alive`, closes its own socket after the response and reads the body
//!   to end of file when no length is given. There is no connection pool yet.
//! - A `421` response is retried once on a new connection.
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
//! - Content coding: `gzip`, `deflate`, `br` and `zstd` are decoded. The
//!   client sends `Accept-Encoding: gzip, deflate, br, zstd` when the page did
//!   not set the field and the request carries no `Range`, and it sends
//!   `Accept-Encoding: identity` for a `Range` request. A body that does not
//!   decode fails the body of the response, not its head.
//! - Redirects: followed up to the client limit, or stopped at the first hop
//!   when the page asks for `manual` or `error` and decides itself.
//!
//! The parser follows the WPT `fetch/h1-parsing/` and `fetch/content-length/`
//! cases. `docs/conformance-status.md` records what runs.

mod content;
mod request;
mod response;

use crate::cache::{CacheLookup, HttpCache};
use crate::cookie::CookieJar;
use crate::data::{DataUrl, DataUrlError};
use std::fmt;
use std::io::{BufReader, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use whatwg_url_parser::{Url, UrlError};

pub use request::{CredentialsRequestMode, HttpRequest, RequestMode};
pub use response::HttpResponse;

/// How much of the page URL a request tells the servers it reaches.
///
/// The names are the ones of the Fetch standard, so a page that sets
/// `referrerPolicy` passes its value here unchanged. An empty or unknown name
/// reads as the default, `strict-origin-when-cross-origin`.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
enum ReferrerPolicy {
    /// Sends no `Referer`.
    NoReferrer,
    /// Sends the URL, except towards a less safe scheme.
    NoReferrerWhenDowngrade,
    /// Sends the origin only.
    Origin,
    /// Sends the origin when the target is another origin.
    OriginWhenCrossOrigin,
    /// Sends the URL to the same origin only.
    SameOrigin,
    /// Sends the origin, except towards a less safe scheme.
    StrictOrigin,
    /// Sends the URL to the same origin and the origin otherwise.
    #[default]
    StrictOriginWhenCrossOrigin,
    /// Always sends the URL.
    UnsafeUrl,
}

impl ReferrerPolicy {
    /// Reads the value of a `referrerPolicy` member or a `Referrer-Policy`
    /// field.
    fn parse(name: &str) -> Self {
        match name.trim().to_ascii_lowercase().as_str() {
            "no-referrer" => Self::NoReferrer,
            "no-referrer-when-downgrade" => Self::NoReferrerWhenDowngrade,
            "origin" => Self::Origin,
            "origin-when-cross-origin" => Self::OriginWhenCrossOrigin,
            "same-origin" => Self::SameOrigin,
            "strict-origin" => Self::StrictOrigin,
            "unsafe-url" => Self::UnsafeUrl,
            _ => Self::default(),
        }
    }

    /// Returns the `Referer` value for one hop, or `None` for no field.
    ///
    /// `page` is the URL of the document that made the request, and `target`
    /// the URL of the hop. A policy that names the origin sends it with a
    /// trailing slash, as the standard serializes it.
    fn referrer_for(self, page: &Url, target: &Url) -> Option<String> {
        let downgrade = page.scheme() == "https" && target.scheme() == "http";
        let same_origin = page.origin() == target.origin();
        match self {
            Self::NoReferrer => None,
            Self::NoReferrerWhenDowngrade => (!downgrade).then(|| stripped(page)),
            Self::Origin => Some(origin(page)),
            Self::OriginWhenCrossOrigin => Some(if same_origin {
                stripped(page)
            } else {
                origin(page)
            }),
            Self::SameOrigin => same_origin.then(|| stripped(page)),
            Self::StrictOrigin => (!downgrade).then(|| origin(page)),
            Self::StrictOriginWhenCrossOrigin => {
                if same_origin {
                    Some(stripped(page))
                } else if downgrade {
                    None
                } else {
                    Some(origin(page))
                }
            }
            Self::UnsafeUrl => Some(stripped(page)),
        }
    }
}

/// Returns the URL of `page` without its fragment, as `Referer` sends it.
fn stripped(page: &Url) -> String {
    let text = page.as_str();
    let head = text.split('#').next().unwrap_or(text);
    // The standard drops the credentials of a referrer URL.
    if page.username().is_none() {
        return head.to_owned();
    }
    let Some((scheme, rest)) = head.split_once("//") else {
        return head.to_owned();
    };
    match rest.find('@') {
        Some(at) => format!("{scheme}//{}", &rest[at + 1..]),
        None => head.to_owned(),
    }
}

/// Returns the origin of `page` with a trailing slash, as `Referer` sends it.
fn origin(page: &Url) -> String {
    match page.origin() {
        Some(origin) => format!("{origin}/"),
        None => String::new(),
    }
}

/// Sets the `Origin` field of one request for its current URL.
///
/// The standard sends `Origin` when the request crosses an origin, whatever
/// the method, and the value is always the origin of the document, never the
/// one of the hop. The first hop of a same-origin request carries it when the
/// method is not `GET` or `HEAD`, as `fetch/api/basic/request-headers.any.js`
/// checks; a redirected same-origin hop carries none. A request whose chain
/// left the origin of the document and came back carries `null`, because the
/// standard taints the origin of such a request.
fn apply_origin(
    request: &mut HttpRequest,
    page_origin: Option<&str>,
    tainted: bool,
    redirected: bool,
) {
    let Some(page_origin) = page_origin else {
        return;
    };
    let cross = request.url().origin().as_deref() != Some(page_origin);
    let method = request.method();
    let first_same_origin = !redirected && method != "GET" && method != "HEAD";
    let mut next = request.clone();
    next.remove_header("origin");
    if tainted {
        next = next.with_header("origin", "null");
    } else if cross || first_same_origin {
        next = next.with_header("origin", page_origin);
    }
    *request = next;
}

fn apply_referrer(request: &mut HttpRequest, current: &mut Option<String>, policy: ReferrerPolicy) {
    // The referrer of a hop comes from the referrer of the hop before it, not
    // from the page: once a policy emptied it, no later policy brings it back.
    let value = match current.as_deref() {
        Some(text) => Url::parse(text)
            .ok()
            .and_then(|page| policy.referrer_for(&page, request.url())),
        None => None,
    };
    *current = value;
    let mut next = request.clone();
    next.remove_header("referer");
    if let Some(value) = current.as_deref() {
        next = next.with_header("referer", value);
    }
    *request = next;
}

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
    /// A `data:` URL that does not decode.
    DataUrl(DataUrlError),
    /// The response body does not decode with its `Content-Encoding`.
    ContentCoding,
    /// The CORS protocol refused the request or its response.
    Cors,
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
            Self::ContentCoding => {
                formatter.write_str("the body does not decode with its Content-Encoding")
            }
            Self::Cors => formatter.write_str("the CORS protocol refused the request"),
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

/// What the client does with a response that redirects.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum RedirectPolicy {
    /// Follows the chain, up to the limit of the client.
    #[default]
    Follow,
    /// Returns the first hop as it came, so the page decides what it means.
    Stop,
}

/// One response, with the URL that produced it.
///
/// The URL differs from the request URL when a redirect was followed, and the
/// page reports both through `Response.url` and `Response.redirected`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Fetched {
    /// The response the page sees.
    pub response: HttpResponse,
    /// The URL of the response: the last hop of the chain.
    pub url: Url,
    /// Whether at least one redirect was followed.
    pub redirected: bool,
    /// Every URL of the chain, in request order, ending with `url`.
    pub url_list: Vec<String>,
}

impl Fetched {
    /// Wraps a response that was not redirected.
    fn new(response: HttpResponse, url: Url) -> Self {
        Self {
            url_list: vec![url.as_str().to_owned()],
            response,
            url,
            redirected: false,
        }
    }
}

/// One piece of a response as its body arrives.
///
/// A client reports the head and the body pieces through
/// [`Client::send_referring_progress`]; a reader of a page request can show the
/// response before its body is complete. A response that comes from the cache,
/// from a `data:` URL or from a request that stops at a redirect reports no
/// piece.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ResponseProgress {
    /// The status line and the headers of the response.
    Head {
        /// Status code, from 0 to 999.
        status: u16,
        /// Reason phrase, empty when the status line had none.
        status_text: String,
        /// Field lines visible to the page, in wire order.
        headers: Vec<(String, String)>,
        /// The URL that answered the request.
        url: String,
        /// Whether the chain followed at least one redirect.
        redirected: bool,
        /// Every URL of the chain, in request order, ending with `url`.
        url_list: Vec<String>,
    },
    /// One piece of the decoded body, as the connection delivered it.
    Chunk(Vec<u8>),
}

/// The redirect chain of a response whose pieces are reported.
#[derive(Clone, Copy)]
struct ResponseChain<'a> {
    /// Whether the chain followed at least one redirect.
    redirected: bool,
    /// Every URL of the chain, in request order.
    urls: &'a [String],
}

/// What the observer of one response head decides.
enum ObserveHead {
    /// Do not report the head or the body pieces.
    Skip,
    /// Report the head with the headers visible to the page.
    Emit { headers: Vec<(String, String)> },
}

/// An HTTP/1.1 client for page requests.
///
/// One client serves one page. It keeps the cookies that page received and the
/// responses its cache may reuse, so both outlive a call to [`Client::send`].
/// It opens one connection per request and holds none between calls.
///
/// The jar and the cache sit behind a lock so the engine can read the cookies
/// of a page from the thread that runs its scripts, while the worker thread
/// sends them. A [`RefCell`] would refuse the second thread.
#[derive(Clone, Debug)]
pub struct Client {
    timeout: Duration,
    max_redirects: usize,
    max_body_bytes: usize,
    cookies: Arc<Mutex<CookieJar>>,
    cache: Arc<Mutex<HttpCache>>,
    preflight: Arc<Mutex<PreflightCache>>,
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
            cookies: Arc::new(Mutex::new(CookieJar::new())),
            cache: Arc::new(Mutex::new(HttpCache::new())),
            preflight: Arc::new(Mutex::new(PreflightCache::new())),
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

    /// Lends the cache of the page.
    ///
    /// A poisoned lock is taken back: the cache holds no invariant that a panic
    /// elsewhere could break, so a stale entry is worse than a lost one.
    fn cache(&self) -> std::sync::MutexGuard<'_, HttpCache> {
        self.cache.lock().unwrap_or_else(|error| error.into_inner())
    }

    /// Moves the clock of the cache forward by `millis` milliseconds.
    ///
    /// A test harness that fires a delayed timer at once advances the page
    /// clock by the delay, so the age of a stored response grows with it. A
    /// host with a real clock only ignores the call.
    pub fn advance_time(&self, millis: u64) {
        self.cache().advance_time(millis);
        if let Ok(mut preflight) = self.preflight.lock() {
            preflight.advance_time(millis);
        }
    }

    /// Returns the cookies the jar sends for `url`.
    ///
    /// The form is the one `document.cookie` has: `name=value` pairs separated
    /// by `; `, without the `HttpOnly` cookies a script may not read.
    #[must_use]
    pub fn cookies_for(&self, url: &str) -> String {
        let Ok(url) = Url::parse(url) else {
            return String::new();
        };
        self.cookies
            .lock()
            .map(|jar| jar.cookie_string(&url))
            .unwrap_or_default()
    }

    /// Stores one `Set-Cookie` field that a page script wrote against `url`.
    ///
    /// The page binding of `document.cookie` writes through it. A script cannot
    /// overwrite an `HttpOnly` cookie, so such a field changes nothing.
    pub fn store_cookie(&self, url: &str, field: &str) {
        let Ok(url) = Url::parse(url) else {
            return;
        };
        if let Ok(mut jar) = self.cookies.lock() {
            jar.store_from_script(&url, field);
        }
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
    pub fn send(&self, request: HttpRequest) -> Result<HttpResponse, HttpError> {
        self.send_with(request, RedirectPolicy::Follow)
            .map(|fetched| fetched.response)
    }

    /// Sends `request` and reports the URL that answered.
    ///
    /// [`RedirectPolicy::Stop`] returns the first redirect as it came, with no
    /// hop followed and no cache entry: the page decides what the response
    /// means. [`RedirectPolicy::Follow`] behaves like [`Client::send`] and
    /// reports the last URL of the chain.
    ///
    /// # Errors
    ///
    /// Every failure is an [`HttpError`], as for [`Client::send`].
    pub fn send_with(
        &self,
        request: HttpRequest,
        policy: RedirectPolicy,
    ) -> Result<Fetched, HttpError> {
        self.send_referring(request, policy, None, "")
    }

    /// Sends `request` with a referrer, as a page does.
    ///
    /// `referrer` is the URL of the document that made the request, and
    /// `referrer_policy` its `referrerPolicy`, such as
    /// `strict-origin-when-cross-origin`. The client writes the `Referer`
    /// field of every hop from them, and takes the policy of a redirect
    /// response when the response carries one.
    ///
    /// # Errors
    ///
    /// Every failure is an [`HttpError`], as for [`Client::send`].
    pub fn send_referring(
        &self,
        request: HttpRequest,
        policy: RedirectPolicy,
        referrer: Option<&str>,
        referrer_policy: &str,
    ) -> Result<Fetched, HttpError> {
        self.send_referring_inner(request, policy, referrer, referrer_policy, None)
    }

    /// Sends `request` and reports its head and body pieces as they arrive.
    ///
    /// The sink receives the head of the final response before its body, then
    /// each piece of the body, with the headers a cross-origin CORS response
    /// exposes to the page. A response from the cache, from a `data:` URL or
    /// from a request that stops at a redirect reports no piece, and the
    /// returned [`Fetched`] carries the whole body either way.
    ///
    /// # Errors
    ///
    /// Every failure is an [`HttpError`], as for [`Client::send`].
    pub fn send_referring_progress(
        &self,
        request: HttpRequest,
        policy: RedirectPolicy,
        referrer: Option<&str>,
        referrer_policy: &str,
        sink: &mut dyn FnMut(ResponseProgress),
    ) -> Result<Fetched, HttpError> {
        self.send_referring_inner(request, policy, referrer, referrer_policy, Some(sink))
    }

    /// Sends one request and reports its pieces to an optional sink.
    fn send_referring_inner(
        &self,
        mut request: HttpRequest,
        policy: RedirectPolicy,
        referrer: Option<&str>,
        referrer_policy: &str,
        mut progress: Option<&mut dyn FnMut(ResponseProgress)>,
    ) -> Result<Fetched, HttpError> {
        let mut current = referrer.map(str::to_owned);
        let page_origin = current
            .as_deref()
            .and_then(|page| Url::parse(page).ok())
            .and_then(|page| page.origin());
        let mut referrer_policy = ReferrerPolicy::parse(referrer_policy);
        apply_referrer(&mut request, &mut current, referrer_policy);
        apply_origin(&mut request, page_origin.as_deref(), false, false);
        // A `data:` URL needs no socket: the client decodes it and answers as
        // the user agent that owns the bytes. `fetch/api/basic/scheme-data`
        // checks the status, the content type and the body.
        if request.url().scheme() == "data" {
            let response = data_response(&request, self.max_body_bytes)?;
            return Ok(Fetched::new(response, request.url().clone()));
        }
        let cors_mode = request.mode() == RequestMode::Cors;
        if cors_mode {
            if let Some(page) = page_origin.as_deref() {
                if is_cross_origin(&request, page) {
                    check_url_credentials(&request)?;
                    self.preflight(&request, page)?;
                }
            }
        }
        // A page that stops at the first redirect decides what its response
        // means, and a stored entry is the end of a chain, so neither the
        // cache nor a second hop takes part.
        if policy == RedirectPolicy::Stop {
            let response = self.send_once(&request)?;
            if cors_mode {
                if let Some(page) = page_origin.as_deref() {
                    if is_cross_origin(&request, page) {
                        cors_check(&response, page, include_credentials(&request))?;
                    }
                }
            }
            self.cache().invalidated_by(&request, &response);
            return Ok(finish(
                Fetched::new(response, request.url().clone()),
                &request,
                page_origin.as_deref(),
            ));
        }
        let mut stale = false;
        let mut completing = None;
        // `only-if-cached` answers from the cache alone: a fresh entry serves
        // the request, and anything else is a `504` with no socket opened.
        let only_if_cached = request.header("cache-control").is_some_and(|value| {
            value
                .split(',')
                .any(|directive| directive.trim().eq_ignore_ascii_case("only-if-cached"))
        });
        let cache_ok = cacheable(&request);
        if cache_ok {
            // The guard of the lookup must drop before the cache is asked
            // again: a second lock of the same mutex on one thread waits
            // forever.
            let looked_up = self.cache().lookup(&request);
            match looked_up {
                CacheLookup::Fresh(response) => {
                    return Ok(finish(
                        Fetched::new(*response, request.url().clone()),
                        &request,
                        page_origin.as_deref(),
                    ));
                }
                CacheLookup::Stale => {
                    stale = true;
                }
                CacheLookup::Miss => {
                    completing = self.cache().completion_range(&request);
                }
            }
        }
        if only_if_cached {
            return Ok(finish(
                Fetched::new(gateway_timeout(), request.url().clone()),
                &request,
                page_origin.as_deref(),
            ));
        }
        if stale {
            request = self.cache().conditional(&request);
        }
        // A partial entry that starts at byte zero asks for its missing tail.
        if let Some(range) = completing {
            request = request.with_header("Range", &range);
        }
        let mut hops = 0;
        let mut redirected = false;
        let mut urls = Vec::new();
        // The standard taints the origin of a request whose redirect chain
        // leaves the origin of the document and then crosses again, so the
        // `Origin` field of the hops after it is `null`.
        let mut tainted = false;
        let response = loop {
            urls.push(request.url().as_str().to_owned());
            if hops > 0 && cors_mode {
                if let Some(page) = page_origin.as_deref() {
                    if is_cross_origin(&request, page) {
                        check_url_credentials(&request)?;
                        self.preflight(&request, page)?;
                    }
                }
            }
            let response = match progress.as_mut() {
                Some(sink) => self.send_once_with_progress(
                    &request,
                    page_origin.as_deref(),
                    cors_mode,
                    stale,
                    ResponseChain {
                        redirected,
                        urls: &urls,
                    },
                    &mut **sink,
                )?,
                None => self.send_once(&request)?,
            };
            if cors_mode {
                if let Some(page) = page_origin.as_deref() {
                    if is_cross_origin(&request, page) {
                        cors_check(&response, page, include_credentials(&request))?;
                    }
                }
            }
            let Some(next) = redirect(&request, &response)? else {
                break response;
            };
            hops += 1;
            redirected = true;
            if hops > self.max_redirects {
                return Err(HttpError::TooManyRedirects);
            }
            // A redirect response may name the policy of the hops after it.
            if let Some(field) = response.header("referrer-policy") {
                referrer_policy = ReferrerPolicy::parse(field);
            }
            let crossed = next.url().origin() != request.url().origin();
            if crossed && request.url().origin().as_deref() != page_origin.as_deref() {
                tainted = true;
            }
            request = next;
            apply_referrer(&mut request, &mut current, referrer_policy);
            apply_origin(&mut request, page_origin.as_deref(), tainted, true);
        };
        let url = request.url().clone();
        if !cache_ok {
            // An unsafe method changes what the cache holds, even though the
            // request itself neither reads nor writes an entry.
            self.cache().invalidated_by(&request, &response);
            return Ok(finish(
                Fetched {
                    response,
                    url,
                    redirected,
                    url_list: urls,
                },
                &request,
                page_origin.as_deref(),
            ));
        }
        // A page never sees a `304`: it is the validation of a stored response.
        if stale && response.status == 304 {
            if let Some(stored) = self.cache().validated(&request, &response) {
                return Ok(finish(
                    Fetched {
                        response: stored,
                        url,
                        redirected,
                        url_list: urls,
                    },
                    &request,
                    page_origin.as_deref(),
                ));
            }
            // The entry left the cache, so the validator means nothing here:
            // ask once more without it rather than hand the page a `304`.
            let mut plain = request.clone();
            plain.remove_header("if-none-match");
            plain.remove_header("if-modified-since");
            let response = self.send_once(&plain)?;
            if cors_mode {
                if let Some(page) = page_origin.as_deref() {
                    if is_cross_origin(&plain, page) {
                        cors_check(&response, page, include_credentials(&plain))?;
                    }
                }
            }
            self.cache().store(&plain, &response);
            return Ok(finish(
                Fetched {
                    response,
                    url,
                    redirected,
                    url_list: urls,
                },
                &request,
                page_origin.as_deref(),
            ));
        }
        self.cache().store(&request, &response);
        Ok(finish(
            Fetched {
                response,
                url,
                redirected,
                url_list: urls,
            },
            &request,
            page_origin.as_deref(),
        ))
    }

    /// Sends one request, without following a redirect.
    ///
    /// The request gains the `Cookie` field of its own URL, and every
    /// `Set-Cookie` field of the response goes into the jar of the page.
    fn send_once(&self, request: &HttpRequest) -> Result<HttpResponse, HttpError> {
        self.send_raw(request, true)
    }

    /// Sends the `OPTIONS` probe of a CORS preflight with no cookie of the
    /// page and no cookie stored from the answer.
    fn send_preflight(&self, request: &HttpRequest) -> Result<HttpResponse, HttpError> {
        self.send_raw(request, false)
    }

    /// Sends one request, with or without the cookies of the page.
    fn send_raw(
        &self,
        request: &HttpRequest,
        with_cookies: bool,
    ) -> Result<HttpResponse, HttpError> {
        let mut retried = false;
        loop {
            let (mut reader, url) = self.exchange(request, with_cookies)?;
            let response = response::read(&mut reader, request.method(), self.max_body_bytes)?;
            self.store_cookies(with_cookies, &url, &response.headers);
            if response.status == 421 && !retried {
                retried = true;
                continue;
            }
            return Ok(response);
        }
    }

    /// Sends one request and reports its head and body pieces to a sink.
    fn send_raw_observed(
        &self,
        request: &HttpRequest,
        with_cookies: bool,
        chain: ResponseChain<'_>,
        decide: &mut dyn FnMut(&HttpResponse) -> Result<ObserveHead, HttpError>,
        emit: &mut dyn FnMut(ResponseProgress),
    ) -> Result<HttpResponse, HttpError> {
        let mut retried = false;
        loop {
            let (mut reader, url) = self.exchange(request, with_cookies)?;
            let mut head = response::read_head_response(&mut reader)?;
            // A `Set-Cookie` field never combines with another, so each one is a
            // cookie of its own, stored against the URL that answered.
            self.store_cookies(with_cookies, &url, &head.headers);
            if head.status == 421 && !retried {
                retried = true;
                continue;
            }
            let body = match decide(&head)? {
                ObserveHead::Skip => response::read_body_plain(
                    &mut reader,
                    &head,
                    request.method(),
                    self.max_body_bytes,
                )?,
                ObserveHead::Emit { headers } => {
                    response::check_body_framing(&head, request.method())?;
                    emit(ResponseProgress::Head {
                        status: head.status,
                        status_text: head.status_text.clone(),
                        headers,
                        url: url.as_str().to_owned(),
                        redirected: chain.redirected,
                        url_list: chain.urls.to_vec(),
                    });
                    response::read_body_observed(
                        &mut reader,
                        &head,
                        request.method(),
                        self.max_body_bytes,
                        &mut |piece| emit(ResponseProgress::Chunk(piece.to_vec())),
                    )?
                }
            };
            head.body = body;
            return Ok(head);
        }
    }

    /// Opens one connection, sends `request` and returns its reader and URL.
    fn exchange(
        &self,
        request: &HttpRequest,
        with_cookies: bool,
    ) -> Result<(BufReader<TcpStream>, Url), HttpError> {
        let mut request = request.clone();
        let url = request.url();
        if url.scheme() != "http" {
            return Err(HttpError::UnsupportedScheme);
        }
        let host = url.host().ok_or(HttpError::UnsupportedScheme)?.to_owned();
        let port = url.port().unwrap_or(80);
        // A page cannot set `Cookie` itself, so a value that is already there
        // came from the jar of a redirect hop: keep the one the jar sends.
        if with_cookies && request.header("cookie").is_none() {
            let sent = self.cookies.lock().ok().and_then(|jar| jar.header_for(url));
            if let Some(value) = sent {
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
        Ok((BufReader::new(stream), url))
    }

    /// Stores the `Set-Cookie` fields of one response in the jar of the page.
    fn store_cookies(&self, with_cookies: bool, url: &Url, headers: &[(String, String)]) {
        if !with_cookies {
            return;
        }
        for (name, value) in headers {
            if name.eq_ignore_ascii_case("set-cookie") {
                if let Ok(mut jar) = self.cookies.lock() {
                    jar.store(url, &cookie_text(value));
                }
            }
        }
    }

    /// Sends one request and reports its head and body pieces as they arrive.
    ///
    /// A redirect response, a validation reply of `304` and a response the
    /// CORS protocol refuses report no piece to the sink.
    fn send_once_with_progress(
        &self,
        request: &HttpRequest,
        page_origin: Option<&str>,
        cors_mode: bool,
        stale: bool,
        chain: ResponseChain<'_>,
        sink: &mut dyn FnMut(ResponseProgress),
    ) -> Result<HttpResponse, HttpError> {
        let mut decide = |head: &HttpResponse| -> Result<ObserveHead, HttpError> {
            if redirect(request, head)?.is_some() {
                return Ok(ObserveHead::Skip);
            }
            if cors_mode {
                if let Some(page) = page_origin {
                    if is_cross_origin(request, page) {
                        cors_check(head, page, include_credentials(request))?;
                    }
                }
            }
            if stale && head.status == 304 {
                return Ok(ObserveHead::Skip);
            }
            let headers = visible_headers(&head.headers, request, page_origin, request.url());
            Ok(ObserveHead::Emit { headers })
        };
        self.send_raw_observed(request, true, chain, &mut decide, sink)
    }

    /// Sends the `OPTIONS` probe of a CORS request when it needs one, unless
    /// the preflight cache already holds its answer.
    fn preflight(&self, request: &HttpRequest, page_origin: &str) -> Result<(), HttpError> {
        let headers = cors_unsafe_headers(request);
        let safe_method = matches!(
            request.method().to_ascii_uppercase().as_str(),
            "GET" | "HEAD" | "POST"
        );
        if safe_method && !request.force_preflight() && headers.is_empty() {
            return Ok(());
        }
        let url = request.url().as_str().to_owned();
        let method = request.method().to_owned();
        let include = include_credentials(request);
        let cached = self
            .preflight
            .lock()
            .map(|mut cache| cache.contains(page_origin, &url, &method, &headers, include))
            .unwrap_or(false);
        if cached {
            return Ok(());
        }
        let mut probe = HttpRequest::new("OPTIONS", &url)?;
        probe = probe
            .with_header("Origin", page_origin)
            .with_header("Access-Control-Request-Method", &method)
            .with_credentials(CredentialsRequestMode::Omit);
        if !headers.is_empty() {
            probe = probe.with_header("Access-Control-Request-Headers", &headers.join(", "));
        }
        let response = self.send_preflight(&probe)?;
        let max_age = check_preflight(&response, page_origin, include, &method, &headers)?;
        if max_age > 0 {
            if let Ok(mut cache) = self.preflight.lock() {
                cache.store(page_origin, &url, &method, &headers, include, max_age);
            }
        }
        Ok(())
    }
}

/// Reads a `Set-Cookie` field as the text of the cookie jar.
///
/// The field is a byte string of one code point per byte, and the jar stores
/// text that `document.cookie` reads as a string: the bytes are decoded as
/// UTF-8, so a UTF-8 value survives (`cookies/encoding/charset.html`) and a
/// byte that is not UTF-8 becomes U+FFFD.
fn cookie_text(value: &str) -> String {
    let bytes: Vec<u8> = value
        .chars()
        .filter_map(|character| u8::try_from(character as u32).ok())
        .collect();
    String::from_utf8_lossy(&bytes).into_owned()
}

/// The preflight answers of the page, with the time they have left.
///
/// One entry answers one origin, one URL, one method and one set of header
/// names until its `Access-Control-Max-Age` runs out, so a second request of
/// the same shape skips its `OPTIONS` probe.
#[derive(Debug, Default)]
struct PreflightCache {
    entries: Vec<PreflightEntry>,
}

/// One cached preflight answer.
#[derive(Debug)]
struct PreflightEntry {
    origin: String,
    url: String,
    method: String,
    headers: Vec<String>,
    include_credentials: bool,
    remaining_ms: u64,
}

impl PreflightCache {
    /// Creates an empty cache.
    fn new() -> Self {
        Self::default()
    }

    /// Ages every entry by `millis` milliseconds and drops the expired ones.
    fn advance_time(&mut self, millis: u64) {
        for entry in &mut self.entries {
            entry.remaining_ms = entry.remaining_ms.saturating_sub(millis);
        }
        self.entries.retain(|entry| entry.remaining_ms > 0);
    }

    /// Reports whether a fresh entry covers the request.
    fn contains(
        &mut self,
        origin: &str,
        url: &str,
        method: &str,
        headers: &[String],
        include_credentials: bool,
    ) -> bool {
        self.advance_time(0);
        self.entries.iter().any(|entry| {
            entry.origin == origin
                && entry.url == url
                && entry.method == method
                && entry.headers == headers
                && entry.include_credentials == include_credentials
        })
    }

    /// Stores one answer for `max_age_seconds` seconds.
    fn store(
        &mut self,
        origin: &str,
        url: &str,
        method: &str,
        headers: &[String],
        include_credentials: bool,
        max_age_seconds: u32,
    ) {
        self.entries.retain(|entry| {
            !(entry.origin == origin
                && entry.url == url
                && entry.method == method
                && entry.headers == headers
                && entry.include_credentials == include_credentials)
        });
        self.entries.push(PreflightEntry {
            origin: origin.to_owned(),
            url: url.to_owned(),
            method: method.to_owned(),
            headers: headers.to_vec(),
            include_credentials,
            remaining_ms: u64::from(max_age_seconds).saturating_mul(1000),
        });
    }
}

/// The response header names a cross-origin script may always read.
const SAFELISTED_RESPONSE_HEADERS: &[&str] = &[
    "cache-control",
    "content-language",
    "content-length",
    "content-type",
    "expires",
    "last-modified",
    "pragma",
];

/// Request header names the transport adds itself and never lists in a
/// preflight: a page cannot set them, or they describe the connection.
const REQUEST_HEADERS_NOT_LISTED: &[&str] = &[
    "accept-encoding",
    "cache-control",
    "connection",
    "content-length",
    "cookie",
    "host",
    "origin",
    "pragma",
    "referer",
    "transfer-encoding",
    "user-agent",
];

/// Reports whether `name` with `value` is a CORS-safelisted request header.
fn is_cors_safelisted(name: &str, value: &str) -> bool {
    if value.len() > 128 {
        return false;
    }
    match name {
        "accept" | "accept-language" | "content-language" => true,
        "range" => is_simple_range(value),
        "content-type" => {
            let essence = value
                .split(';')
                .next()
                .unwrap_or("")
                .trim()
                .to_ascii_lowercase();
            matches!(
                essence.as_str(),
                "application/x-www-form-urlencoded" | "multipart/form-data" | "text/plain"
            )
        }
        _ => false,
    }
}

/// Reports whether `value` is a simple range header value that the CORS
/// protocol safelists: `bytes=START-`, `bytes=START-END` or `bytes=-END` with
/// only digits, and a start that is not past the end. A suffix range with no
/// start, such as `bytes=-500`, is not safelisted.
fn is_simple_range(value: &str) -> bool {
    let Some(range) = value.strip_prefix("bytes=") else {
        return false;
    };
    let Some((start, end)) = range.split_once('-') else {
        return false;
    };
    if start.is_empty() || !start.bytes().all(|byte| byte.is_ascii_digit()) {
        return false;
    }
    if end.bytes().any(|byte| !byte.is_ascii_digit()) {
        return false;
    }
    if end.is_empty() {
        return true;
    }
    let start = start.trim_start_matches('0');
    let end = end.trim_start_matches('0');
    match start.len().cmp(&end.len()) {
        std::cmp::Ordering::Less => true,
        std::cmp::Ordering::Greater => false,
        std::cmp::Ordering::Equal => start <= end,
    }
}

/// The sorted, lowercase names of the request headers that a preflight must
/// list in `Access-Control-Request-Headers`.
fn cors_unsafe_headers(request: &HttpRequest) -> Vec<String> {
    let mut names: Vec<String> = Vec::new();
    for (name, value) in request.headers() {
        let lower = name.to_ascii_lowercase();
        if REQUEST_HEADERS_NOT_LISTED.contains(&lower.as_str()) {
            continue;
        }
        if is_cors_safelisted(&lower, value) {
            continue;
        }
        if !names.contains(&lower) {
            names.push(lower);
        }
    }
    names.sort();
    names
}

/// The trimmed values of every `name` header of `headers`, split on commas
/// and lowercased.
fn header_list(headers: &[(String, String)], name: &str) -> Vec<String> {
    headers
        .iter()
        .filter(|(field, _)| field.eq_ignore_ascii_case(name))
        .flat_map(|(_, value)| value.split(','))
        .map(|value| value.trim().to_ascii_lowercase())
        .filter(|value| !value.is_empty())
        .collect()
}

/// The trimmed value of `name` when the response has exactly one such header.
fn single_header<'a>(response: &'a HttpResponse, name: &str) -> Option<&'a str> {
    let mut values = response
        .headers
        .iter()
        .filter(|(field, _)| field.eq_ignore_ascii_case(name))
        .map(|(_, value)| value.trim());
    let first = values.next()?;
    if values.next().is_some() {
        return None;
    }
    Some(first)
}

/// Reports whether the request carries credentials across an origin.
fn include_credentials(request: &HttpRequest) -> bool {
    request.credentials() == CredentialsRequestMode::Include
}

/// Reports whether `request` leaves the origin of its page.
fn is_cross_origin(request: &HttpRequest, page_origin: &str) -> bool {
    request.url().origin().as_deref() != Some(page_origin)
}

/// Refuses a CORS request whose URL carries user information, as the standard
/// turns it into a network error.
fn check_url_credentials(request: &HttpRequest) -> Result<(), HttpError> {
    let url = request.url();
    if url.username().is_some() || url.password().is_some() {
        return Err(HttpError::Cors);
    }
    Ok(())
}

/// Checks one response against the CORS protocol for `page_origin`.
fn cors_check(
    response: &HttpResponse,
    page_origin: &str,
    include_credentials: bool,
) -> Result<(), HttpError> {
    let Some(value) = single_header(response, "access-control-allow-origin") else {
        return Err(HttpError::Cors);
    };
    let allowed = if value == "*" {
        !include_credentials
    } else {
        value == page_origin
    };
    if !allowed {
        return Err(HttpError::Cors);
    }
    if include_credentials {
        let credentials = single_header(response, "access-control-allow-credentials")
            .is_some_and(|value| value.eq_ignore_ascii_case("true"));
        if !credentials {
            return Err(HttpError::Cors);
        }
    }
    Ok(())
}

/// Checks the answer of one preflight and returns its `Access-Control-Max-Age`
/// in seconds, or zero when it must not be cached.
fn check_preflight(
    response: &HttpResponse,
    page_origin: &str,
    include_credentials: bool,
    method: &str,
    headers: &[String],
) -> Result<u32, HttpError> {
    if !(200..300).contains(&response.status) {
        return Err(HttpError::Cors);
    }
    cors_check(response, page_origin, include_credentials)?;
    let safe_method = matches!(
        method.to_ascii_uppercase().as_str(),
        "GET" | "HEAD" | "POST"
    );
    if !safe_method {
        let methods = header_list(&response.headers, "access-control-allow-methods");
        let wildcard = !include_credentials && methods.iter().any(|value| value == "*");
        let wanted = method.to_ascii_lowercase();
        if !wildcard && !methods.contains(&wanted) {
            return Err(HttpError::Cors);
        }
    }
    if !headers.is_empty() {
        let allowed = header_list(&response.headers, "access-control-allow-headers");
        let wildcard = !include_credentials && allowed.iter().any(|value| value == "*");
        for header in headers {
            if !wildcard && !allowed.iter().any(|value| value == header) {
                return Err(HttpError::Cors);
            }
        }
    }
    let max_age = single_header(response, "access-control-max-age")
        .and_then(|value| value.parse::<i64>().ok())
        .unwrap_or(0);
    Ok(u32::try_from(max_age.max(0)).unwrap_or(u32::MAX))
}

/// Returns the headers of a response that the page may read.
///
/// A cross-origin CORS response shows only the safelisted names and the names
/// its `Access-Control-Expose-Headers` field lists, and a `*` wildcard exposes
/// every name only without credentials. Any other response keeps its headers.
fn visible_headers(
    headers: &[(String, String)],
    request: &HttpRequest,
    page_origin: Option<&str>,
    url: &Url,
) -> Vec<(String, String)> {
    if request.mode() != RequestMode::Cors {
        return headers.to_vec();
    }
    let Some(page) = page_origin else {
        return headers.to_vec();
    };
    if url.origin().as_deref() == Some(page) {
        return headers.to_vec();
    }
    let include = include_credentials(request);
    let mut names: Vec<String> = SAFELISTED_RESPONSE_HEADERS
        .iter()
        .map(|name| (*name).to_owned())
        .collect();
    let mut wildcard = false;
    for value in header_list(headers, "access-control-expose-headers") {
        if value == "*" {
            wildcard = true;
        } else {
            names.push(value);
        }
    }
    if wildcard && !include {
        return headers.to_vec();
    }
    headers
        .iter()
        .filter(|(name, _)| names.contains(&name.to_ascii_lowercase()))
        .cloned()
        .collect()
}

/// Filters the headers of a cross-origin CORS response for its page.
fn finish(mut fetched: Fetched, request: &HttpRequest, page_origin: Option<&str>) -> Fetched {
    fetched.response.headers = visible_headers(
        &fetched.response.headers,
        request,
        page_origin,
        &fetched.url,
    );
    fetched
}

/// Builds the `504 Gateway Timeout` answer of a request that allows only a
/// cached response, when the cache holds no fresh one.
fn gateway_timeout() -> HttpResponse {
    HttpResponse {
        status: 504,
        status_text: "Gateway Timeout".to_owned(),
        headers: Vec::new(),
        body: Vec::new(),
    }
}

/// Reports whether a request may read and write the cache.
///
/// Only a `GET` without a `no-store` request directive and without a
/// conditional header of its own takes part. A page that asks for a fresh copy
/// bypasses the stored one, as RFC 9111 says, and a `304` to its own `If-Match`
/// or `If-None-Match` goes back to the page, as the Fetch standard says.
fn cacheable(request: &HttpRequest) -> bool {
    const CONDITIONAL: [&str; 5] = [
        "if-match",
        "if-modified-since",
        "if-none-match",
        "if-range",
        "if-unmodified-since",
    ];
    request.method().eq_ignore_ascii_case("GET")
        && !CONDITIONAL
            .iter()
            .any(|name| request.header(name).is_some())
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
/// A percent-encoded or base64 payload gives the same response.
fn data_response(request: &HttpRequest, max_body: usize) -> Result<HttpResponse, HttpError> {
    let Some(data) = DataUrl::parse(request.url())? else {
        return Err(HttpError::UnsupportedScheme);
    };
    if data.bytes().len() > max_body {
        return Err(HttpError::BodyTooLarge);
    }
    let content_type = data.content_type().to_owned();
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
    // A field value keeps a control byte other than CR, LF and NUL. The
    // specification calls such a field invalid; browsers read it and let the
    // reader of the field decide. A cookie suite sends a cookie whose value
    // holds `%x01` and expects the cookie to be refused, not the request.
    byte != b'\r' && byte != b'\n' && byte != 0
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
    let target = request.url().join(&location_reference(location))?;
    if target.scheme() != "http" {
        return Err(HttpError::UnsupportedScheme);
    }
    let origin_changed = request.url().origin() != target.origin();
    let mut next = request.clone();
    next.set_url(target);
    if drops_body(response.status, request.method()) {
        next.set_method("GET");
        next.set_body(Vec::new());
        // The Fetch standard drops every field that describes the body once a
        // redirect empties it, so a `Content-Encoding` of the old body never
        // reaches the next server.
        for name in [
            "content-length",
            "content-type",
            "transfer-encoding",
            "content-encoding",
            "content-language",
            "content-location",
        ] {
            next.remove_header(name);
        }
    }
    if origin_changed {
        next.remove_header("authorization");
    }
    Ok(Some(next))
}

/// Returns the reference a `Location` field names, for [`Url::join`].
///
/// The field is a byte sequence. A byte at or above `0x80` is percent-encoded
/// as it came, so a raw `0xff` becomes `%FF` and a raw UTF-8 sequence becomes
/// its three escapes, while an escape the server already wrote stays as it is.
fn location_reference(location: &str) -> String {
    let mut reference = String::with_capacity(location.len());
    for character in location.chars() {
        let code = character as u32;
        if code < 0x80 {
            reference.push(character);
        } else if let Ok(byte) = u8::try_from(code) {
            reference.push('%');
            reference.push_str(&format!("{byte:02X}"));
        }
    }
    reference
}

/// Reports whether a redirect turns the method into a body-less `GET`.
///
/// A `303` keeps a `GET` and a `HEAD` as they are, so a request that already
/// had no body keeps the fields that describe one, as
/// `fetch/api/redirect/redirect-method.any.js` checks.
fn drops_body(status: u16, method: &str) -> bool {
    if method.eq_ignore_ascii_case("HEAD") {
        return false;
    }
    match status {
        303 => !method.eq_ignore_ascii_case("GET"),
        301 | 302 => method.eq_ignore_ascii_case("POST"),
        _ => false,
    }
}
