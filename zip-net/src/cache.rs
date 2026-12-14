//! The HTTP cache of page requests.
//!
//! The cache answers the two questions a request has: does a stored response
//! serve it, and if not, can the stored response validate it with a conditional
//! request. The rules follow RFC 9111 for the parts an engine needs first:
//! `Cache-Control: max-age`, `no-store`, `no-cache`, `must-revalidate`, `Age`,
//! `ETag`, `Last-Modified` and a `304 Not Modified` answer.
//!
//! The HTTP client of [`crate::http`] owns the call sites: [`HttpCache::lookup`]
//! before a request, [`HttpCache::conditional`] when the stored response is
//! stale, and [`HttpCache::store`] or [`HttpCache::validated`] after the
//! response head.
//!
//! # Supported subset
//!
//! One cache per page, keyed by URL for `GET` and the two hundred responses it
//! keeps. `Vary` is stored but not applied, so a response with `Vary` is reused
//! for every request of its URL. `private` is honoured as if it were a
//! page-private cache, which it is. Heuristic freshness without `Cache-Control`
//! is not implemented, so such a response is never fresh and always validates.

use crate::http::{HttpRequest, HttpResponse};
use std::time::{SystemTime, UNIX_EPOCH};

/// The number of responses the cache keeps before it drops the oldest.
const MAX_ENTRIES: usize = 200;

/// The answer of [`HttpCache::lookup`] for one request.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum CacheLookup {
    /// The cache holds no response for this URL.
    Miss,
    /// The stored response is fresh and serves the request.
    Fresh(Box<HttpResponse>),
    /// The cache holds the response, but it must be validated first.
    Stale,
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
    /// Freshness lifetime in seconds, when the response named one.
    max_age: Option<u64>,
    /// Age the response already had when it arrived, in seconds.
    age: u64,
    /// Time the response was stored, in seconds since the Unix epoch.
    stored_at: u64,
    /// True when the response must never be stored.
    no_store: bool,
    /// True when the response must be validated before every use.
    no_cache: bool,
    /// The order of arrival, so a full cache can drop the oldest entry.
    serial: u64,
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

    /// Reports whether the entry can serve a request without a check.
    fn is_fresh(&self, now: u64) -> bool {
        if self.no_store || self.no_cache {
            return false;
        }
        match self.max_age {
            Some(lifetime) => self.current_age(now) < lifetime,
            None => false,
        }
    }
}

/// The stored responses of one page.
#[derive(Clone, Debug, Default)]
pub struct HttpCache {
    /// Stored entries, in arrival order.
    entries: Vec<Entry>,
    /// The next arrival serial.
    serial: u64,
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

    /// Removes the stored response of one URL.
    pub fn invalidate(&mut self, url: &str) {
        let url = without_fragment(url);
        self.entries.retain(|entry| entry.url != url);
    }

    /// Answers whether a stored response can serve `request`.
    ///
    /// Only `GET` takes part in the cache. A fresh entry answers `Fresh`; an
    /// entry that needs a check answers `Stale`; anything else is a `Miss`.
    pub fn lookup(&mut self, request: &HttpRequest) -> CacheLookup {
        if !request.method().eq_ignore_ascii_case("GET") {
            return CacheLookup::Miss;
        }
        let now = now_seconds();
        let url = without_fragment(request.url().as_str());
        let Some(index) = self.entries.iter().position(|entry| entry.url == url) else {
            return CacheLookup::Miss;
        };
        if self.entries[index].is_fresh(now) {
            CacheLookup::Fresh(Box::new(self.entries[index].response()))
        } else {
            CacheLookup::Stale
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
        let Some(entry) = self.entries.iter().find(|entry| entry.url == url) else {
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
    /// Only a `GET` with a `200` response is stored, and a `no-store` response
    /// removes the stored form of its URL instead. `Vary` is kept but not
    /// applied yet, so the entry is keyed by URL alone.
    pub fn store(&mut self, request: &HttpRequest, response: &HttpResponse) {
        if !request.method().eq_ignore_ascii_case("GET") || response.status != 200 {
            return;
        }
        let url = without_fragment(request.url().as_str());
        let directives = directives(response, "cache-control");
        if directives.contains(&"no-store".to_owned()) {
            self.invalidate(&url);
            return;
        }
        let now = now_seconds();
        let entry = Entry {
            url: url.clone(),
            status: response.status,
            status_text: response.status_text.clone(),
            headers: response.headers.clone(),
            body: response.body.clone(),
            etag: response.header("etag").map(str::to_owned),
            last_modified: response.header("last-modified").map(str::to_owned),
            max_age: max_age(&directives),
            age: header_seconds(response, "age").unwrap_or(0),
            stored_at: now,
            no_store: false,
            no_cache: directives.contains(&"no-cache".to_owned()),
            serial: self.serial,
        };
        self.serial = self.serial.saturating_add(1);
        self.entries.retain(|stored| stored.url != url);
        self.entries.push(entry);
        if self.entries.len() > MAX_ENTRIES {
            self.evict_oldest();
        }
    }

    /// Completes a stale entry with a `304 Not Modified` answer.
    ///
    /// The stored field lines gain the ones the `304` repeated, its clock
    /// restarts, and the caller gets the stored response to hand to the page.
    /// `None` means the cache had no entry for the request.
    pub fn validated(
        &mut self,
        request: &HttpRequest,
        response: &HttpResponse,
    ) -> Option<HttpResponse> {
        let url = without_fragment(request.url().as_str());
        let index = self.entries.iter().position(|entry| entry.url == url)?;
        let now = now_seconds();
        let entry = &mut self.entries[index];
        for (name, value) in &response.headers {
            if name.eq_ignore_ascii_case("content-length")
                || name.eq_ignore_ascii_case("transfer-encoding")
                || name.eq_ignore_ascii_case("content-encoding")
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

/// Returns the URL without its fragment, as the cache keys an entry.
fn without_fragment(url: &str) -> String {
    match url.split_once('#') {
        Some((head, _)) => head.to_owned(),
        None => url.to_owned(),
    }
}

/// Returns the lowercase `Cache-Control` directives of a response.
fn directives(response: &HttpResponse, name: &str) -> Vec<String> {
    response
        .combined_header(name)
        .map(|value| {
            value
                .split(',')
                .map(|directive| directive.trim().to_ascii_lowercase())
                .filter(|directive| !directive.is_empty())
                .collect()
        })
        .unwrap_or_default()
}

/// Returns the `max-age` of a directive list in seconds.
fn max_age(directives: &[String]) -> Option<u64> {
    directives.iter().find_map(|directive| {
        directive
            .strip_prefix("max-age=")
            .and_then(|value| value.trim().parse().ok())
    })
}

/// Returns the seconds of a field whose value is a delta in seconds.
fn header_seconds(response: &HttpResponse, name: &str) -> Option<u64> {
    response.header(name)?.trim().parse().ok()
}

/// Returns the current time in seconds since the Unix epoch.
fn now_seconds() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_secs())
        .unwrap_or(0)
}
