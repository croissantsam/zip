//! The HTTP cache of page requests.
//!
//! The cache answers the two questions a request has: does a stored response
//! serve it, and if not, can the stored response validate it with a conditional
//! request. The rules follow RFC 9111 for the parts an engine needs first:
//! `Cache-Control: max-age`, `s-maxage`, `no-store`, `no-cache`, `must-revalidate`,
//! `Age`, `Expires`, `ETag`, `Last-Modified` and a `304 Not Modified` answer.
//!
//! The HTTP client of [`crate::http`] owns the call sites: [`HttpCache::lookup`]
//! before a request, [`HttpCache::conditional`] when the stored response is
//! stale, and [`HttpCache::store`] or [`HttpCache::validated`] after the
//! response head. [`HttpCache::invalidated_by`] runs after an unsafe method.
//!
//! # Supported subset
//!
//! One cache per page, keyed by URL for `GET` and the two hundred responses it
//! keeps. A stored entry carries the names of its `Vary` field and the request
//! values they named, so a request with another variant misses. A response that
//! names a `No-Vary-Search` field makes two URLs one resource: the cache ignores
//! the query parameters that field names, and their order when it asks for it.
//! `private` is honoured as if it were a page-private cache, which it is. A
//! response with an `Expires` field keeps the freshness lifetime that field and
//! `Date` give, and a response with only `Last-Modified` gets the heuristic
//! lifetime of a tenth of its age. A `206 Partial Content` response is not
//! stored yet, and a `Content-Location` of an unsafe method is.

use crate::http::{CredentialsRequestMode, HttpRequest, HttpResponse};
use std::time::{SystemTime, UNIX_EPOCH};

/// The number of responses the cache keeps before it drops the oldest.
const MAX_ENTRIES: usize = 200;

/// The status codes a cache may store without explicit freshness information.
const DEFAULT_CACHEABLE: [u16; 12] = [200, 203, 204, 206, 300, 301, 308, 404, 405, 410, 414, 501];

/// The bytes one stored response holds.
#[derive(Clone, Copy, Debug)]
struct ByteRange {
    /// The first byte the body holds.
    start: u64,
    /// The length of the representation, when the field named one.
    total: Option<u64>,
}

/// The answer of [`HttpCache::lookup`] for one request.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum CacheLookup {
    /// The cache holds no response for this URL.
    Miss,
    /// The stored response is fresh and serves the request.
    Fresh(Box<HttpResponse>),
    /// The cache holds the response, but it must be validated first.
    Stale,
    /// The cache holds a stale response that is still inside its
    /// `stale-while-revalidate` window: serve it now and validate the entry.
    StaleWhileRevalidate(Box<HttpResponse>),
}

/// One stored response.
#[derive(Clone, Debug)]
struct Entry {
    /// Absolute URL, serialized, without a fragment.
    url: String,
    /// Status code of the stored response.
    status: u16,
    /// Reason phrase of the stored response.
    status_text: String,
    /// Field lines of the stored response.
    headers: Vec<(String, String)>,
    /// Body of the stored response.
    body: Vec<u8>,
    /// Validator of the response, when it had one.
    etag: Option<String>,
    /// Modification date of the response, when it had one.
    last_modified: Option<String>,
    /// Freshness lifetime in seconds, from the response fields.
    lifetime: Option<u64>,
    /// Age the response already had when it arrived, in seconds.
    age: u64,
    /// Time the response was stored, in seconds since the Unix epoch.
    stored_at: u64,
    /// True when the response must be validated before every use.
    no_cache: bool,
    /// True when the response forbids serving it stale.
    must_revalidate: bool,
    /// Seconds the entry may serve stale while it revalidates, from
    /// `stale-while-revalidate`.
    stale_while_revalidate: Option<u64>,
    /// The bytes this entry holds, when it is a `206` response.
    range: Option<ByteRange>,
    /// The `Range` field of the request that produced a `206` response.
    request_range: Option<String>,
    /// The field names of `Vary`, lowercase.
    vary: Vec<String>,
    /// The request value of each `Vary` field at the time of the store.
    vary_values: Vec<Option<String>>,
    /// The `No-Vary-Search` field of the response, when it had one.
    no_vary: Option<NoVarySearch>,
    /// What the request that stored the entry asked about credentials.
    credentials: CredentialsRequestMode,
    /// The order of arrival, so a full cache can drop the oldest entry.
    serial: u64,
}

/// The `No-Vary-Search` field of a response.
///
/// The field tells a cache which parts of the query string do not make two URLs
/// two resources. A field the cache cannot read is no field at all, so the URLs
/// must match exactly.
#[derive(Clone, Debug, PartialEq, Eq)]
struct NoVarySearch {
    /// True when the order of the remaining parameters does not matter.
    key_order: bool,
    /// Which parameters the cache ignores.
    params: VaryingParams,
}

/// Which query parameters a `No-Vary-Search` field ignores.
#[derive(Clone, Debug, PartialEq, Eq)]
enum VaryingParams {
    /// Every parameter is ignored, except the ones the field keeps.
    All { except: Vec<String> },
    /// Only the named parameters are ignored.
    Only(Vec<String>),
}

impl NoVarySearch {
    /// Reports whether two URLs name the same resource under this field.
    fn same_resource(&self, stored: &str, requested: &str) -> bool {
        let (stored_base, stored_query) = split_query(stored);
        let (requested_base, requested_query) = split_query(requested);
        if stored_base != requested_base {
            return false;
        }
        let mut left = self.kept(stored_query);
        let mut right = self.kept(requested_query);
        if self.key_order {
            left.sort();
            right.sort();
        }
        left == right
    }

    /// Returns the parameters of `query` that take part in the comparison.
    fn kept(&self, query: &str) -> Vec<(String, String)> {
        let pairs: Vec<(String, String)> = query
            .split('&')
            .filter(|part| !part.is_empty())
            .map(|part| match part.split_once('=') {
                Some((name, value)) => (name.to_owned(), value.to_owned()),
                None => (part.to_owned(), String::new()),
            })
            .collect();
        match &self.params {
            VaryingParams::All { except } => pairs
                .into_iter()
                .filter(|(name, _)| except.iter().any(|kept| kept == name))
                .collect(),
            VaryingParams::Only(ignored) => pairs
                .into_iter()
                .filter(|(name, _)| !ignored.iter().any(|ignored| ignored == name))
                .collect(),
        }
    }
}

impl Entry {
    /// Returns the stored response in its wire shape.
    fn response(&self) -> HttpResponse {
        HttpResponse {
            status: self.status,
            status_text: self.status_text.clone(),
            headers: self.headers.clone(),
            body: self.body.clone(),
        }
    }

    /// Returns the current age of the entry in seconds.
    fn current_age(&self, now: u64) -> u64 {
        now.saturating_sub(self.stored_at).saturating_add(self.age)
    }

    /// Returns the response this entry gives `request`, or `None` when the
    /// requested byte range is not inside what the entry holds.
    fn served(&self, request: &HttpRequest) -> Option<HttpResponse> {
        let requested = request.header("range").map(str::trim);
        match self.range {
            None => match requested {
                None => Some(self.response()),
                Some(value) => ranged_response(&self.headers, &self.body, 0, value, None),
            },
            Some(range) => {
                let value = requested?;
                if self.request_range.as_deref() == Some(value) {
                    return Some(self.response());
                }
                let total = range
                    .total
                    .map(|total| total.max(range.start + self.body.len() as u64));
                ranged_response(&self.headers, &self.body, range.start, value, total)
            }
        }
    }

    /// Reports whether the request named by `vary_values` selects this entry.
    ///
    /// The credentials mode takes part too, so an anonymous request never reads
    /// the entry stored for one that carries credentials. A cached response
    /// keeps its `Age`, so the store was done with the same credentials as the
    /// lookup, which already decides whether part of the entry is read.
    fn matches(&self, request: &HttpRequest) -> bool {
        self.credentials == request.credentials()
            && self
                .vary
                .iter()
                .zip(&self.vary_values)
                .all(|(name, value)| {
                    request.header(name).map(str::trim) == value.as_deref().map(str::trim)
                })
    }

    /// Reports whether this entry answers a request for `url`.
    ///
    /// The URL must match exactly, unless the response named a
    /// `No-Vary-Search` field that makes two URLs one resource.
    fn serves_url(&self, url: &str) -> bool {
        self.url == url
            || self
                .no_vary
                .as_ref()
                .is_some_and(|no_vary| no_vary.same_resource(&self.url, url))
    }
}

/// The stored responses of one page.
#[derive(Clone, Debug, Default)]
pub struct HttpCache {
    /// Stored entries, in arrival order.
    entries: Vec<Entry>,
    /// The next arrival serial.
    serial: u64,
    /// How far the clock of the page moved ahead of the real time, in
    /// milliseconds. A test harness that fires a delayed timer at once moves it
    /// so a cached entry ages as the page sees the time pass.
    clock_offset_ms: u64,
}

impl HttpCache {
    /// Creates an empty cache.
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Returns the number of stored responses.
    ///
    /// The three methods below serve a host that inspects or resets the cache
    /// of a page; the HTTP client calls none of them, so they carry an `allow`
    /// until that host API exists.
    #[must_use]
    #[allow(dead_code)]
    pub fn len(&self) -> usize {
        self.entries.len()
    }

    /// Reports whether the cache holds no response.
    #[must_use]
    #[allow(dead_code)]
    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    /// Removes every stored response.
    #[allow(dead_code)]
    pub fn clear(&mut self) {
        self.entries.clear();
        self.serial = 0;
    }

    /// Moves the clock of the cache forward by `millis` milliseconds.
    ///
    /// The freshness math reads the time as the real clock plus this offset, so
    /// a test that waits on a timer that a harness fires at once still sees a
    /// stored entry age by the delay it asked for.
    pub fn advance_time(&mut self, millis: u64) {
        self.clock_offset_ms = self.clock_offset_ms.saturating_add(millis);
    }

    /// Returns the time of the page in seconds since the Unix epoch.
    fn now_seconds(&self) -> u64 {
        now_seconds().saturating_add(self.clock_offset_ms / 1000)
    }

    /// Removes the stored response of one URL.
    pub fn invalidate(&mut self, url: &str) {
        let url = without_fragment(url);
        self.entries.retain(|entry| entry.url != url);
    }

    /// Answers whether a stored response can serve `request`.
    ///
    /// Only `GET` takes part in the cache. A fresh entry answers `Fresh`; an
    /// entry that needs a check answers `Stale`; anything else is a `Miss`.
    /// The request directives `no-cache`, `max-age`, `min-fresh` and `max-stale`
    /// take part, as RFC 9111 §5.2.1 defines them.
    pub fn lookup(&mut self, request: &HttpRequest) -> CacheLookup {
        if !request.method().eq_ignore_ascii_case("GET") {
            return CacheLookup::Miss;
        }
        let url = without_fragment(request.url().as_str());
        let Some(index) = self
            .entries
            .iter()
            .enumerate()
            .filter(|(_, entry)| entry.serves_url(&url) && entry.matches(request))
            .max_by_key(|(_, entry)| entry.serial)
            .map(|(index, _)| index)
        else {
            return CacheLookup::Miss;
        };
        let Some(lifetime) = self.entries[index].lifetime else {
            return CacheLookup::Stale;
        };
        let directives = directives_of(request.headers());
        if self.entries[index].no_cache
            || directives.iter().any(|directive| directive == "no-cache")
        {
            return CacheLookup::Stale;
        }
        let age = self.entries[index].current_age(self.now_seconds());
        if let Some(max_age) = directive_seconds(&directives, "max-age") {
            // `max-age=0` asks for a fresh copy even when the entry just
            // arrived, as every browser reads it.
            if age >= max_age {
                return CacheLookup::Stale;
            }
        }
        if let Some(min_fresh) = directive_seconds(&directives, "min-fresh") {
            if lifetime.saturating_sub(age) < min_fresh {
                return CacheLookup::Stale;
            }
        }
        let fresh = age < lifetime
            // A stale entry still serves a request that allows the staleness.
            || max_stale(&directives).is_some_and(|allowed| {
                allowed.is_none_or(|allowed| age - lifetime <= allowed)
            });
        match self.entries[index].served(request) {
            Some(response) if fresh => CacheLookup::Fresh(Box::new(response)),
            Some(response) => {
                let entry = &self.entries[index];
                let in_window = !entry.no_cache
                    && !entry.must_revalidate
                    && entry
                        .stale_while_revalidate
                        .is_some_and(|window| age.saturating_sub(lifetime) <= window);
                if in_window {
                    CacheLookup::StaleWhileRevalidate(Box::new(response))
                } else {
                    // The entry holds the bytes, but its clock ran out: the
                    // request must validate it.
                    CacheLookup::Stale
                }
            }
            // The requested range is outside what the entry holds.
            None => CacheLookup::Miss,
        }
    }

    /// Returns the stored response that matches `request`, without looking
    /// at its freshness. `force-cache` and `only-if-cached` use a stale entry
    /// as it is; `None` means no entry matches the request.
    #[must_use]
    pub fn stored(&mut self, request: &HttpRequest) -> Option<HttpResponse> {
        if !request.method().eq_ignore_ascii_case("GET") {
            return None;
        }
        let url = without_fragment(request.url().as_str());
        let index = self
            .entries
            .iter()
            .enumerate()
            .filter(|(_, entry)| entry.serves_url(&url) && entry.matches(request))
            .max_by_key(|(_, entry)| entry.serial)
            .map(|(index, _)| index)?;
        self.entries[index].served(request)
    }

    /// Returns the `Range` field that completes a partial entry.
    ///
    /// A stored `206` that starts at the first byte of its representation and
    /// does not reach the end leaves a request without a `Range` field the
    /// missing tail. `None` means the cache has nothing to complete.
    #[must_use]
    pub fn completion_range(&self, request: &HttpRequest) -> Option<String> {
        if !request.method().eq_ignore_ascii_case("GET") || request.header("range").is_some() {
            return None;
        }
        let url = without_fragment(request.url().as_str());
        let entry = self
            .entries
            .iter()
            .filter(|entry| entry.serves_url(&url) && entry.matches(request))
            .max_by_key(|entry| entry.serial)?;
        let range = entry.range?;
        let next = range.start + entry.body.len() as u64;
        match range.total {
            Some(total) if range.start == 0 && next < total => Some(format!("bytes={next}-")),
            _ => None,
        }
    }

    /// Builds the conditional request that validates a stale entry.
    ///
    /// The request gets `If-None-Match` from `ETag` and `If-Modified-Since`
    /// from `Last-Modified`. A request without a stored entry is returned
    /// unchanged, so a caller can pass every request through this method.
    #[must_use]
    pub fn conditional(&self, request: &HttpRequest) -> HttpRequest {
        if !request.method().eq_ignore_ascii_case("GET") {
            return request.clone();
        }
        let url = without_fragment(request.url().as_str());
        let Some(entry) = self
            .entries
            .iter()
            .filter(|entry| entry.serves_url(&url) && entry.matches(request))
            .max_by_key(|entry| entry.serial)
        else {
            return request.clone();
        };
        let mut conditional = request.clone();
        if let Some(etag) = &entry.etag {
            conditional = conditional.with_header("If-None-Match", etag);
        }
        if let Some(modified) = &entry.last_modified {
            conditional = conditional.with_header("If-Modified-Since", modified);
        }
        conditional
    }

    /// Stores a response for the request that produced it.
    ///
    /// Only a `GET` with a storable response is stored. A `no-store` response
    /// removes the stored form of its URL instead. The entry keeps the request
    /// values of its `Vary` fields, so another variant never serves it.
    pub fn store(&mut self, request: &HttpRequest, response: &HttpResponse) {
        if !request.method().eq_ignore_ascii_case("GET")
            || response.status == 304
            || !storable(&response.headers, response.status)
            || (response.status == 206 && response.header("content-range").is_none())
        {
            return;
        }
        self.insert(request, response, without_fragment(request.url().as_str()));
    }

    /// Invalidates what an unsafe method changed, and stores its answer.
    ///
    /// RFC 9111 §4.4: a non-error response to an unsafe method invalidates the
    /// target URL, its `Location` and its `Content-Location`. A stored
    /// `Content-Location` makes the answer itself the new stored response.
    pub fn invalidated_by(&mut self, request: &HttpRequest, response: &HttpResponse) {
        let method = request.method();
        if method.eq_ignore_ascii_case("GET") || method.eq_ignore_ascii_case("HEAD") {
            return;
        }
        if response.status >= 400 {
            return;
        }
        self.invalidate(request.url().as_str());
        for name in ["location", "content-location"] {
            if let Some(value) = response.header(name) {
                if let Ok(url) = request.url().join(value) {
                    self.invalidate(url.as_str());
                }
            }
        }
        if let Some(value) = response.header("content-location") {
            if let Ok(url) = request.url().join(value) {
                if storable(&response.headers, response.status) {
                    self.insert(request, response, without_fragment(url.as_str()));
                }
            }
        }
    }

    /// Adds one entry, replacing the entry of the same URL and variant.
    fn insert(&mut self, request: &HttpRequest, response: &HttpResponse, url: String) {
        let now = self.now_seconds();
        let directives = directives_of(&response.headers);
        let vary = vary_names(&response.headers);
        let vary_values: Vec<Option<String>> = vary
            .iter()
            .map(|name| request.header(name).map(|value| value.trim().to_owned()))
            .collect();
        let entry = Entry {
            url,
            status: response.status,
            range: response
                .header("content-range")
                .and_then(parse_content_range),
            request_range: request.header("range").map(|value| value.trim().to_owned()),
            status_text: response.status_text.clone(),
            headers: response.headers.clone(),
            body: response.body.clone(),
            etag: response.header("etag").map(str::to_owned),
            last_modified: response.header("last-modified").map(str::to_owned),
            lifetime: freshness_lifetime(&response.headers, response.status, now),
            age: header_seconds(response, "age").unwrap_or(0),
            stored_at: now,
            no_cache: directives.iter().any(|directive| directive == "no-cache"),
            must_revalidate: directives
                .iter()
                .any(|directive| directive == "must-revalidate"),
            stale_while_revalidate: directive_seconds(&directives, "stale-while-revalidate"),
            vary,
            vary_values,
            no_vary: response
                .header("no-vary-search")
                .and_then(parse_no_vary_search),
            credentials: request.credentials(),
            serial: self.serial,
        };
        self.serial = self.serial.saturating_add(1);
        // A response replaces the stored one of the same resource and variant,
        // and a `No-Vary-Search` field makes two URLs one resource. The
        // credentials mode is part of the variant.
        self.entries.retain(|stored| {
            stored.vary_values != entry.vary_values
                || stored.credentials != entry.credentials
                || !entry.serves_url(&stored.url)
        });
        self.entries.push(entry);
        if self.entries.len() > MAX_ENTRIES {
            self.evict_oldest();
        }
    }

    /// Completes a stale entry with a `304 Not Modified` answer.
    ///
    /// The stored field lines gain the ones the `304` repeated, its freshness
    /// starts again, and the caller gets the stored response to hand to the
    /// page. `None` means the cache had no entry for the request.
    pub fn validated(
        &mut self,
        request: &HttpRequest,
        response: &HttpResponse,
    ) -> Option<HttpResponse> {
        let url = without_fragment(request.url().as_str());
        let index = self
            .entries
            .iter()
            .enumerate()
            .filter(|(_, entry)| entry.serves_url(&url) && entry.matches(request))
            .max_by_key(|(_, entry)| entry.serial)
            .map(|(index, _)| index)?;
        let now = self.now_seconds();
        let entry = &mut self.entries[index];
        for (name, value) in &response.headers {
            if name.eq_ignore_ascii_case("content-length")
                || name.eq_ignore_ascii_case("transfer-encoding")
                || name.eq_ignore_ascii_case("content-encoding")
                || name.eq_ignore_ascii_case("content-range")
            {
                continue;
            }
            entry
                .headers
                .retain(|(field, _)| !field.eq_ignore_ascii_case(name));
            entry.headers.push((name.clone(), value.clone()));
        }
        entry.stored_at = now;
        entry.age = header_seconds(response, "age").unwrap_or(0);
        entry.etag = response
            .header("etag")
            .map(str::to_owned)
            .or_else(|| entry.etag.clone());
        entry.last_modified = response
            .header("last-modified")
            .map(str::to_owned)
            .or_else(|| entry.last_modified.clone());
        entry.lifetime = freshness_lifetime(&entry.headers, entry.status, now);
        let directives = directives_of(&entry.headers);
        entry.no_cache = directives.iter().any(|directive| directive == "no-cache");
        entry.must_revalidate = directives
            .iter()
            .any(|directive| directive == "must-revalidate");
        entry.stale_while_revalidate = directive_seconds(&directives, "stale-while-revalidate");
        Some(entry.response())
    }

    /// Drops the response that arrived first when the cache is full.
    fn evict_oldest(&mut self) {
        if let Some(index) = self
            .entries
            .iter()
            .enumerate()
            .min_by_key(|(_, entry)| entry.serial)
            .map(|(index, _)| index)
        {
            self.entries.remove(index);
        }
    }
}

fn ranged_response(
    headers: &[(String, String)],
    body: &[u8],
    offset: u64,
    value: &str,
    total: Option<u64>,
) -> Option<HttpResponse> {
    if body.is_empty() {
        return None;
    }
    let total = total.unwrap_or(offset + body.len() as u64);
    let (start, end) = parse_byte_range(value, total)?;
    let last = offset + body.len() as u64 - 1;
    // A range that starts after what the entry holds asks for the tail of a
    // partial response, which the entry keeps as its last byte.
    let start = start.max(offset).min(last);
    let end = end.min(last);
    if start > end {
        return None;
    }
    let from = (start - offset) as usize;
    let to = (end - offset) as usize;
    let slice = body.get(from..=to)?;
    let mut fields: Vec<(String, String)> = headers
        .iter()
        .filter(|(field, _)| {
            !field.eq_ignore_ascii_case("content-length")
                && !field.eq_ignore_ascii_case("content-range")
        })
        .cloned()
        .collect();
    fields.push((
        "Content-Range".to_owned(),
        format!("bytes {start}-{end}/{total}"),
    ));
    fields.push(("Content-Length".to_owned(), slice.len().to_string()));
    Some(HttpResponse {
        status: 206,
        status_text: "Partial Content".to_owned(),
        headers: fields,
        body: slice.to_vec(),
    })
}

/// Reads a `Range` field such as `bytes=0-1` against a representation length.
fn parse_byte_range(value: &str, total: u64) -> Option<(u64, u64)> {
    if total == 0 {
        return None;
    }
    let spec = value.trim().strip_prefix("bytes=")?;
    let (first, last) = spec.split_once('-')?;
    if first.trim().is_empty() {
        let suffix: u64 = last.trim().parse().ok()?;
        if suffix == 0 {
            return None;
        }
        return Some((total.saturating_sub(suffix), total - 1));
    }
    let start: u64 = first.trim().parse().ok()?;
    let end = if last.trim().is_empty() {
        total - 1
    } else {
        last.trim().parse::<u64>().ok()?.min(total - 1)
    };
    (start <= end).then_some((start, end))
}

/// Reads a `Content-Range` field such as `bytes 4-9/10`.
fn parse_content_range(value: &str) -> Option<ByteRange> {
    let spec = value.trim().strip_prefix("bytes ")?;
    let (span, total) = spec.split_once('/')?;
    let (start, end) = span.split_once('-')?;
    let start = start.trim().parse().ok()?;
    let end = end.trim().parse::<u64>().ok()?;
    let total = total.trim();
    let total = if total == "*" {
        None
    } else {
        Some(total.parse().ok()?)
    };
    (start <= end).then_some(ByteRange { start, total })
}

/// Returns the URL without its fragment, as the cache keys an entry.
fn without_fragment(url: &str) -> String {
    match url.split_once('#') {
        Some((head, _)) => head.to_owned(),
        None => url.to_owned(),
    }
}

/// Splits a URL into its part before the query and its query.
fn split_query(url: &str) -> (&str, &str) {
    match url.split_once('?') {
        Some((base, query)) => (base, query),
        None => (url, ""),
    }
}

/// Reads a `No-Vary-Search` field.
///
/// The field is a structured field dictionary with the members `key-order`,
/// `params` and `except`. A member the cache does not know, a `params` list next
/// to an `except` list, and an `except` without `params` all make the field
/// unreadable, and an unreadable field compares the URLs exactly.
fn parse_no_vary_search(value: &str) -> Option<NoVarySearch> {
    let mut key_order = false;
    // `Some(None)` is a bare `params`, `Some(Some(list))` a list of names.
    let mut params: Option<Option<Vec<String>>> = None;
    let mut except: Option<Vec<String>> = None;
    for member in split_members(value) {
        let (name, raw) = match member.split_once('=') {
            Some((name, raw)) => (name.trim(), Some(raw.trim())),
            None => (member.trim(), None),
        };
        match name.to_ascii_lowercase().as_str() {
            "key-order" => {
                key_order = match raw {
                    None | Some("?1") => true,
                    Some("?0") => false,
                    Some(_) => return None,
                };
            }
            "params" => {
                params = Some(match raw {
                    None | Some("?1") => None,
                    // No parameter is ignored, so the URLs must match exactly.
                    Some("?0") => return None,
                    Some(raw) => Some(parse_inner_list(raw)?),
                });
            }
            "except" => except = Some(parse_inner_list(raw?)?),
            _ => return None,
        }
    }
    let params = match (params, except) {
        // `key-order` alone keeps every parameter and ignores their order.
        (None, None) => VaryingParams::Only(Vec::new()),
        (None, Some(_)) => return None,
        (Some(None), except) => VaryingParams::All {
            except: except.unwrap_or_default(),
        },
        (Some(Some(list)), None) => VaryingParams::Only(list),
        (Some(Some(_)), Some(_)) => return None,
    };
    Some(NoVarySearch { key_order, params })
}

/// Splits the members of a structured field dictionary on its commas.
///
/// A comma inside a quoted string or an inner list does not split.
fn split_members(value: &str) -> Vec<&str> {
    let mut members = Vec::new();
    let mut depth = 0_usize;
    let mut quoted = false;
    let mut start = 0;
    for (index, byte) in value.bytes().enumerate() {
        match byte {
            b'"' => quoted = !quoted,
            b'(' if !quoted => depth += 1,
            b')' if !quoted => depth = depth.saturating_sub(1),
            b',' if !quoted && depth == 0 => {
                members.push(&value[start..index]);
                start = index + 1;
            }
            _ => {}
        }
    }
    members.push(&value[start..]);
    members
}

/// Reads an inner list such as `("dispatch" "uuid")`.
fn parse_inner_list(raw: &str) -> Option<Vec<String>> {
    let inner = raw.strip_prefix('(')?.strip_suffix(')')?;
    let mut items = Vec::new();
    let mut chars = inner.chars().peekable();
    loop {
        while chars.peek().is_some_and(|c| c.is_whitespace()) {
            chars.next();
        }
        match chars.peek() {
            None => break,
            Some('"') => {
                chars.next();
                let mut text = String::new();
                loop {
                    match chars.next()? {
                        '"' => break,
                        '\\' => text.push(chars.next()?),
                        c => text.push(c),
                    }
                }
                items.push(text);
            }
            Some(_) => {
                let mut text = String::new();
                while let Some(&c) = chars.peek() {
                    if c.is_whitespace() {
                        break;
                    }
                    text.push(c);
                    chars.next();
                }
                items.push(text);
            }
        }
    }
    Some(items)
}

/// Returns the first value of `name` in `headers`, compared without case.
fn field<'a>(headers: &'a [(String, String)], name: &str) -> Option<&'a str> {
    headers
        .iter()
        .find(|(field, _)| field.eq_ignore_ascii_case(name))
        .map(|(_, value)| value.as_str())
}

/// Returns the lowercase directives of `name` across every value.
fn directives_of(headers: &[(String, String)]) -> Vec<String> {
    headers
        .iter()
        .filter(|(field, _)| field.eq_ignore_ascii_case("cache-control"))
        .flat_map(|(_, value)| value.split(','))
        .map(|directive| directive.trim().to_ascii_lowercase())
        .filter(|directive| !directive.is_empty())
        .collect()
}

/// Returns the seconds of a directive such as `max-age=30`.
fn directive_seconds(directives: &[String], name: &str) -> Option<u64> {
    let prefix = format!("{name}=");
    directives.iter().find_map(|directive| {
        directive
            .strip_prefix(&prefix)
            .and_then(|value| value.trim().parse().ok())
    })
}

/// Returns the `max-stale` limit: the outer option says the directive is
/// there, the inner one that it names a number of seconds.
fn max_stale(directives: &[String]) -> Option<Option<u64>> {
    let directive = directives
        .iter()
        .find(|directive| **directive == "max-stale" || directive.starts_with("max-stale="))?;
    Some(
        directive
            .strip_prefix("max-stale=")
            .and_then(|value| value.trim().parse().ok()),
    )
}

/// Returns the field names of `Vary`, lowercase.
fn vary_names(headers: &[(String, String)]) -> Vec<String> {
    headers
        .iter()
        .filter(|(field, _)| field.eq_ignore_ascii_case("vary"))
        .flat_map(|(_, value)| value.split(','))
        .map(|name| name.trim().to_ascii_lowercase())
        .filter(|name| !name.is_empty())
        .collect()
}

/// Reports whether a response may be stored, as RFC 9111 §3 defines it.
fn storable(headers: &[(String, String)], status: u16) -> bool {
    let directives = directives_of(headers);
    if directives.iter().any(|directive| directive == "no-store") {
        return false;
    }
    if vary_names(headers).iter().any(|name| name == "*") {
        return false;
    }
    // A `Pragma: no-cache` still stops a store, except when `immutable` says
    // the response never changes.
    if field(headers, "pragma").is_some_and(|value| {
        value
            .split(',')
            .any(|directive| directive.trim().eq_ignore_ascii_case("no-cache"))
    }) && !directives.iter().any(|directive| directive == "immutable")
    {
        return false;
    }
    if directives
        .iter()
        .any(|directive| directive.starts_with("max-age="))
        || field(headers, "expires").is_some()
        || directives.iter().any(|directive| directive == "public")
    {
        return true;
    }
    DEFAULT_CACHEABLE.contains(&status)
}

/// Returns the freshness lifetime of a response in seconds, as RFC 9111 §4.2
/// defines it. `received` is the time the response arrived, used as the `Date`
/// when the response carries none.
fn freshness_lifetime(headers: &[(String, String)], status: u16, received: u64) -> Option<u64> {
    let directives = directives_of(headers);
    // `s-maxage` belongs to a shared cache; this one serves one page.
    if let Some(seconds) = directive_seconds(&directives, "max-age") {
        return Some(seconds);
    }
    let received = received as i64;
    let date = field(headers, "date")
        .and_then(parse_http_date)
        .unwrap_or(received);
    if let Some(value) = field(headers, "expires") {
        // A field that a cache cannot read, such as `0`, means already
        // expired: it never falls back to the heuristic lifetime.
        let Some(expires) = parse_http_date(value) else {
            return Some(0);
        };
        return Some(expires.saturating_sub(date).max(0) as u64);
    }
    if !heuristically_cacheable(status, &directives) {
        return None;
    }
    let modified = field(headers, "last-modified").and_then(parse_http_date)?;
    Some((date.saturating_sub(modified).max(0) / 10) as u64)
}

/// Reports whether a response without explicit expiration may use a heuristic
/// lifetime.
fn heuristically_cacheable(status: u16, directives: &[String]) -> bool {
    DEFAULT_CACHEABLE.contains(&status) || directives.iter().any(|directive| directive == "public")
}

/// Returns the seconds of a field whose value is a delta in seconds.
fn header_seconds(response: &HttpResponse, name: &str) -> Option<u64> {
    response.header(name)?.trim().parse().ok()
}

/// Reads an IMF-fixdate such as `Sun, 06 Nov 1994 08:49:37 GMT`.
fn parse_http_date(value: &str) -> Option<i64> {
    let value = value.trim();
    let rest = value.split_once(", ").map_or(value, |(_, rest)| rest);
    let mut parts = rest.split_whitespace();
    let day: i64 = parts.next()?.parse().ok()?;
    let month = month_number(parts.next()?)?;
    let year: i64 = parts.next()?.parse().ok()?;
    let mut clock = parts.next()?.split(':');
    let hour: i64 = clock.next()?.parse().ok()?;
    let minute: i64 = clock.next()?.parse().ok()?;
    let second: i64 = clock.next()?.parse().ok()?;
    if !(1..=31).contains(&day) || hour > 23 || minute > 59 || second > 60 {
        return None;
    }
    Some(days_from_civil(year, month, day) * 86_400 + hour * 3_600 + minute * 60 + second)
}

/// Returns the month number of an English month name.
fn month_number(name: &str) -> Option<i64> {
    const MONTHS: [&str; 12] = [
        "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ];
    MONTHS
        .iter()
        .position(|month| month.eq_ignore_ascii_case(name))
        .map(|index| index as i64 + 1)
}

/// Returns the days from 1970-01-01 to a proleptic Gregorian date.
fn days_from_civil(year: i64, month: i64, day: i64) -> i64 {
    let year = if month <= 2 { year - 1 } else { year };
    let era = if year >= 0 { year } else { year - 399 } / 400;
    let year_of_era = year - era * 400;
    let shifted = (month + 9) % 12;
    let day_of_year = (153 * shifted + 2) / 5 + day - 1;
    let day_of_era = year_of_era * 365 + year_of_era / 4 - year_of_era / 100 + day_of_year;
    era * 146_097 + day_of_era - 719_468
}

/// Returns the current time in seconds since the Unix epoch.
fn now_seconds() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_secs())
        .unwrap_or(0)
}
