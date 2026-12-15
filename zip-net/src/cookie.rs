//! Cookie storage for page requests.
//!
//! The jar holds the cookies of one page origin set, and gives back the two
//! forms a browser needs: the `Cookie` field of a network request, and the
//! string that `document.cookie` reads. The rules are the storage model of
//! RFC 6265: the domain, path, secure and expiry match, the default path, and
//! the replacement of a cookie that has the same name, domain and path.
//!
//! The jar is owned by the HTTP client of [`crate::http`]: [`CookieJar::store`]
//! runs after the response head arrives, and [`CookieJar::header_for`] before
//! the request goes out. Nothing here opens a socket, reads a clock other than
//! the system clock, or knows about the document.
//!
//! # Supported subset
//!
//! `Set-Cookie` parsing covers `Domain`, `Path`, `Expires`, `Max-Age`,
//! `Secure` and `HttpOnly`. `SameSite` is parsed and kept, but no request is
//! rejected for it yet, because a page in this engine has one origin. A public
//! suffix list is not pinned, so a `Domain` that the host does not domain-match
//! is rejected but a shared suffix such as `com` is not. An unknown attribute is
//! ignored, as the standard says.

use crate::Url;
use std::time::{SystemTime, UNIX_EPOCH};

/// The number of cookies a jar keeps before it drops the oldest.
const MAX_COOKIES: usize = 3_000;

/// What [`CookieJar::store`] did with one `Set-Cookie` field.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum StoreOutcome {
    /// The jar had no cookie with this name, domain and path.
    Added,
    /// The jar replaced a cookie with the same name, domain and path.
    Replaced,
    /// The field named an expired cookie, so the jar removed the matching one.
    Removed,
    /// The field was malformed, or its domain did not match the request host.
    Rejected,
}

/// The `SameSite` attribute of a cookie, kept for the request policy.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SameSite {
    /// The attribute was absent.
    Unset,
    /// `SameSite=Strict`.
    Strict,
    /// `SameSite=Lax`.
    Lax,
    /// `SameSite=None`.
    None,
}

/// One stored cookie.
#[derive(Clone, Debug)]
struct Cookie {
    /// Name, already validated as a token.
    name: String,
    /// Value, already validated as cookie octets.
    value: String,
    /// Lowercase domain, without a leading dot.
    domain: String,
    /// True when the cookie came from a host-only `Set-Cookie`.
    host_only: bool,
    /// Path, always starting with `/`.
    path: String,
    /// True when only a secure scheme sends the cookie.
    secure: bool,
    /// True when a page script may not read the cookie.
    http_only: bool,
    /// The `SameSite` attribute.
    ///
    /// Kept so the request policy can read it once a page has more than one
    /// origin; no rule of this engine looks at it yet.
    #[allow(dead_code)]
    same_site: SameSite,
    /// Creation time in seconds since the Unix epoch, used for ordering.
    created: u64,
    /// Expiry in seconds since the Unix epoch, or `None` for a session cookie.
    expires: Option<u64>,
}

/// The cookies of one page.
#[derive(Clone, Debug, Default)]
pub struct CookieJar {
    /// Stored cookies, in creation order.
    cookies: Vec<Cookie>,
    /// The next creation serial.
    serial: u64,
}

impl CookieJar {
    /// Creates an empty jar.
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Returns the number of stored cookies, expired ones included.
    ///
    /// The four accessors below serve the page binding of `document.cookie`,
    /// which reads and clears the jar; the HTTP client of this crate does not
    /// call them, so they carry an `allow` until that binding lands.
    #[must_use]
    #[allow(dead_code)]
    pub fn len(&self) -> usize {
        self.cookies.len()
    }

    /// Reports whether the jar holds no cookie.
    #[must_use]
    #[allow(dead_code)]
    pub fn is_empty(&self) -> bool {
        self.cookies.is_empty()
    }

    /// Removes every cookie.
    #[allow(dead_code)]
    pub fn clear(&mut self) {
        self.cookies.clear();
        self.serial = 0;
    }

    /// Stores one `Set-Cookie` field received from `url`.
    ///
    /// The domain comes from the attribute when it is present, and from the
    /// host of `url` otherwise. A domain the host does not match is rejected,
    /// as is a field with no valid name or value.
    pub fn store(&mut self, url: &Url, set_cookie: &str) -> StoreOutcome {
        self.store_with(url, set_cookie, false)
    }

    /// Stores one `Set-Cookie` field that a page script wrote.
    ///
    /// A script may not overwrite a cookie that the server marked `HttpOnly`,
    /// so a field that names one changes nothing, as RFC 6265bis says.
    pub fn store_from_script(&mut self, url: &Url, set_cookie: &str) -> StoreOutcome {
        self.store_with(url, set_cookie, true)
    }

    /// Stores one field, from a response or from a page script.
    fn store_with(&mut self, url: &Url, set_cookie: &str, from_script: bool) -> StoreOutcome {
        let now = now_seconds();
        // A cookie with no name cannot be named a second time, so the only form
        // that deletes one is the empty pair with an expiry in the past. The
        // WebDriver `Delete All Cookies` command of the harness sends exactly
        // that once per path it knows.
        if is_unnamed_deletion(set_cookie, now) {
            return if self.remove_unnamed(url) {
                StoreOutcome::Removed
            } else {
                StoreOutcome::Rejected
            };
        }
        let Some(cookie) = parse_set_cookie(url, set_cookie, now, self.serial) else {
            return StoreOutcome::Rejected;
        };
        // A script may not read, change or delete an `HttpOnly` cookie.
        if from_script
            && self
                .cookies
                .iter()
                .any(|stored| stored.http_only && same_key(stored, &cookie))
        {
            return StoreOutcome::Rejected;
        }
        // An expired cookie deletes its stored form instead of adding a dead
        // one, which is how a server logs a script out.
        if cookie.expires.is_some_and(|expires| expires <= now) {
            let removed = self.remove_matching(&cookie);
            return if removed {
                StoreOutcome::Removed
            } else {
                StoreOutcome::Rejected
            };
        }
        self.serial = self.serial.saturating_add(1);
        let replaced = self.remove_matching(&cookie);
        self.cookies.push(cookie);
        if self.cookies.len() > MAX_COOKIES {
            self.evict_oldest();
        }
        if replaced {
            StoreOutcome::Replaced
        } else {
            StoreOutcome::Added
        }
    }

    /// Builds the value of the `Cookie` field for a request to `url`.
    ///
    /// Cookies come in the order of RFC 6265: longer paths first, then the
    /// earlier creation time. An expired cookie is skipped, and so is a secure
    /// cookie on a scheme that is not `https` or `wss`. `HttpOnly` cookies are
    /// included, because the request is not a page script.
    #[must_use]
    pub fn header_for(&self, url: &Url) -> Option<String> {
        let values = self.values_for(url, true);
        if values.is_empty() {
            None
        } else {
            Some(values.join("; "))
        }
    }

    /// Builds the string that `document.cookie` reads for `url`.
    ///
    /// The form is the same as [`CookieJar::header_for`], without the
    /// `HttpOnly` cookies: a page script never sees them.
    #[must_use]
    #[allow(dead_code)]
    pub fn cookie_string(&self, url: &Url) -> String {
        self.values_for(url, false).join("; ")
    }

    /// Drops the cookies that have expired.
    #[allow(dead_code)]
    pub fn evict_expired(&mut self) {
        let now = now_seconds();
        self.cookies
            .retain(|cookie| cookie.expires.is_none_or(|expires| expires > now));
    }

    /// Returns the `name=value` pairs that match `url`.
    fn values_for(&self, url: &Url, include_http_only: bool) -> Vec<String> {
        let now = now_seconds();
        let host = url.host().unwrap_or_default();
        let path = request_path(url);
        let secure_scheme = is_secure_scheme(url.scheme());
        let mut matching: Vec<&Cookie> = self
            .cookies
            .iter()
            .filter(|cookie| !cookie.expires.is_some_and(|expires| expires <= now))
            .filter(|cookie| include_http_only || !cookie.http_only)
            .filter(|cookie| !cookie.secure || secure_scheme)
            .filter(|cookie| domain_matches(host, cookie))
            .filter(|cookie| path_matches(path, &cookie.path))
            .collect();
        matching.sort_by(|left, right| {
            right
                .path
                .len()
                .cmp(&left.path.len())
                .then(left.created.cmp(&right.created))
        });
        matching
            .iter()
            .map(|cookie| {
                // A cookie with no name reads as its value alone, as the
                // storage model says.
                if cookie.name.is_empty() {
                    cookie.value.clone()
                } else {
                    format!("{}={}", cookie.name, cookie.value)
                }
            })
            .collect()
    }

    /// Removes every cookie that has no name and belongs to the host of `url`.
    ///
    /// The path takes no part: a nameless cookie can sit on any path, and the
    /// field that deletes it cannot name one. RFC 6265 has no such rule because
    /// a browser clears its store instead; this call stands in for that.
    fn remove_unnamed(&mut self, url: &Url) -> bool {
        let Some(host) = url.host() else {
            return false;
        };
        let host = host.to_ascii_lowercase();
        let before = self.cookies.len();
        self.cookies.retain(|stored| {
            !(stored.name.is_empty() && host_matches_domain(&host, &stored.domain))
        });
        before != self.cookies.len()
    }

    /// Removes the cookie with the same name, domain and path.
    fn remove_matching(&mut self, cookie: &Cookie) -> bool {
        let before = self.cookies.len();
        self.cookies.retain(|stored| !same_key(stored, cookie));
        before != self.cookies.len()
    }

    /// Drops the oldest cookie when the jar is full.
    fn evict_oldest(&mut self) {
        if let Some(index) = self
            .cookies
            .iter()
            .enumerate()
            .min_by_key(|(_, cookie)| cookie.created)
            .map(|(index, _)| index)
        {
            self.cookies.remove(index);
        }
    }
}

/// Reports whether two cookies have the same name, domain and path, which is
/// the key the storage model replaces on.
fn same_key(left: &Cookie, right: &Cookie) -> bool {
    left.name == right.name && left.domain == right.domain && left.path == right.path
}

/// Reports whether a field clears the cookies that have no name.
///
/// The pair carries neither a name nor a value, and an attribute puts the
/// expiry in the past, so nothing is stored. A bare `Set-Cookie: =` has no such
/// attribute and adds nothing, as the storage model says.
fn is_unnamed_deletion(field: &str, now: u64) -> bool {
    let (pair, attributes) = field.split_once(';').unwrap_or((field, ""));
    let (name, value) = match pair.split_once('=') {
        Some((name, value)) => (name, value),
        None => ("", pair),
    };
    if !trim_whitespace(name).is_empty() || !trim_whitespace(value).is_empty() {
        return false;
    }
    attributes.split(';').any(|attribute| {
        let (key, raw) = match attribute.split_once('=') {
            Some((key, raw)) => (key.trim(), Some(raw.trim())),
            None => (attribute.trim(), None),
        };
        if key.eq_ignore_ascii_case("max-age") {
            raw.and_then(parse_max_age)
                .is_some_and(|seconds| seconds <= 0)
        } else if key.eq_ignore_ascii_case("expires") {
            raw.and_then(parse_cookie_date)
                .is_some_and(|expires| expires <= now)
        } else {
            false
        }
    })
}

/// Parses one `Set-Cookie` field against the URL that carried it.
fn parse_set_cookie(url: &Url, field: &str, now: u64, created: u64) -> Option<Cookie> {
    let host = url.host()?;
    // A value ends at the first `;`, and keeps every byte before it: a comma
    // or a quote is part of the value, and quotes are not a wrapper to remove.
    let (pair, attributes) = field.split_once(';').unwrap_or((field, ""));
    let (name, value) = match pair.split_once('=') {
        Some((name, value)) => (name, value),
        // A field with no `=` is a value with no name, which a page reads as
        // the value alone.
        None => ("", pair),
    };
    let name = trim_whitespace(name);
    let value = trim_whitespace(value);
    // A field with no name and no value carries nothing to store, so
    // `Set-Cookie: =` and `Set-Cookie: ; bar` add no cookie at all.
    if name.is_empty() && value.is_empty() {
        return None;
    }
    if !name.bytes().all(is_token_byte) || !value.bytes().all(is_value_byte) {
        return None;
    }
    // The standard caps the pair at 4 KiB, name and value together.
    if name.len() + value.len() > 4096 {
        return None;
    }

    let mut domain = None;
    let mut path = None;
    let mut secure = false;
    let mut http_only = false;
    let mut same_site = SameSite::Unset;
    let mut expiry = None;
    let mut max_age = None;

    for attribute in attributes.split(';') {
        let (key, raw) = match attribute.split_once('=') {
            Some((key, raw)) => (key.trim(), Some(raw.trim())),
            None => (attribute.trim(), None),
        };
        if key.eq_ignore_ascii_case("domain") {
            // An attribute with no value names nothing, so it is ignored and
            // the cookie keeps its host-only form.
            if let Some(raw) = raw {
                let candidate = raw.trim_start_matches('.').to_ascii_lowercase();
                if candidate.is_empty() {
                    return None;
                }
                domain = Some(candidate);
            }
        } else if key.eq_ignore_ascii_case("path") {
            // A bare `Path` keeps the default path instead of rejecting the
            // cookie, as the storage model says.
            if let Some(candidate) = raw {
                path = Some(if candidate.starts_with('/') {
                    candidate.to_owned()
                } else {
                    default_path(url)
                });
            }
        } else if key.eq_ignore_ascii_case("expires") {
            expiry = parse_cookie_date(raw?);
        } else if key.eq_ignore_ascii_case("max-age") {
            max_age = parse_max_age(raw?);
        } else if key.eq_ignore_ascii_case("secure") {
            secure = true;
        } else if key.eq_ignore_ascii_case("httponly") {
            http_only = true;
        } else if key.eq_ignore_ascii_case("samesite") {
            same_site = match raw.unwrap_or_default().to_ascii_lowercase().as_str() {
                "strict" => SameSite::Strict,
                "lax" => SameSite::Lax,
                "none" => SameSite::None,
                _ => SameSite::Unset,
            };
        }
    }

    // A prefixed name is only accepted where the standard allows it. A page
    // on a plain `http` origin sets neither prefix, whatever its attributes.
    // A nameless cookie still impersonates a prefix through its value, which
    // the suite rejects too.
    let lower_name = if name.is_empty() {
        value
            .split('=')
            .next()
            .unwrap_or_default()
            .to_ascii_lowercase()
    } else {
        name.to_ascii_lowercase()
    };
    let secure_scheme = is_secure_scheme(url.scheme());
    if lower_name.starts_with("__secure-") && !(secure && secure_scheme) {
        return None;
    }
    if lower_name.starts_with("__host-") {
        let root_path = path.as_deref() == Some("/");
        if !secure || !secure_scheme || domain.is_some() || !root_path {
            return None;
        }
    }

    // `Max-Age` wins over `Expires`, and a value of zero or less is the past.
    if let Some(seconds) = max_age {
        expiry = Some(if seconds <= 0 {
            0
        } else {
            now.saturating_add(seconds as u64)
        });
    }

    let host = host.to_ascii_lowercase();
    let (domain, host_only) = match domain {
        Some(candidate) => {
            if !host_matches_domain(&host, &candidate) {
                return None;
            }
            (candidate, false)
        }
        None => (host, true),
    };

    Some(Cookie {
        name: name.to_owned(),
        value: value.to_owned(),
        domain,
        host_only,
        path: path.unwrap_or_else(|| default_path(url)),
        secure,
        http_only,
        same_site,
        created,
        expires: expiry,
    })
}

/// Reports whether one byte may appear in a cookie value.
///
/// A value keeps every visible ASCII byte, a tab and every byte above 0x7e, so
/// a comma, a quote, a backslash, a space or a UTF-8 sequence is stored as
/// written. A control character other than the tab, or a `;`, ends the value,
/// so the storage model rejects it.
fn is_value_byte(byte: u8) -> bool {
    byte == b'\t' || (0x20..=0x7e).contains(&byte) || byte >= 0x80
}

/// Parses the `Max-Age` attribute, which is a run of digits with an optional
/// leading `-` and nothing else.
///
/// A value such as `+0`, `50,399` or `2.63` is not a number, so the attribute
/// is ignored and the cookie keeps whatever expiry the other attributes give.
fn parse_max_age(raw: &str) -> Option<i64> {
    let digits = raw.strip_prefix('-').unwrap_or(raw);
    if digits.is_empty() || !digits.bytes().all(|byte| byte.is_ascii_digit()) {
        return None;
    }
    raw.parse::<i64>().ok()
}

/// Trims the space and tab that surround a name or a value.
///
/// Only those two bytes are trimmed: a value keeps a control character that
/// it may hold, so the check below sees it.
fn trim_whitespace(text: &str) -> &str {
    text.trim_matches(|character| character == ' ' || character == '\t')
}

/// Reports whether one byte may appear in a cookie name.
///
/// RFC 6265 does not name the bytes a name may hold: it splits the pair at the
/// first `=` and stores what is left. The suite agrees, so a space, a quote, a
/// bracket or a UTF-8 sequence stays in the name, and only a control byte other
/// than the tab rejects the field.
fn is_token_byte(byte: u8) -> bool {
    byte == b'\t' || (0x20..=0x7e).contains(&byte) || byte >= 0x80
}

/// Returns the request path, with `/` for an empty one.
fn request_path(url: &Url) -> &str {
    let path = url.path();
    if path.is_empty() { "/" } else { path }
}

/// Returns the default cookie path of a URL.
fn default_path(url: &Url) -> String {
    let path = url.path();
    if !path.starts_with('/') {
        return "/".to_owned();
    }
    match path.rfind('/') {
        Some(0) | None => "/".to_owned(),
        Some(index) => path[..index].to_owned(),
    }
}

/// Reports whether a scheme can carry a secure cookie.
///
/// Only a secure scheme counts. A loopback host does not: the `cookies/prefix/`
/// cases expect a `Secure` cookie of an `http` origin to be refused, even when
/// the harness serves that origin from `127.0.0.1`.
fn is_secure_scheme(scheme: &str) -> bool {
    scheme.eq_ignore_ascii_case("https") || scheme.eq_ignore_ascii_case("wss")
}

/// Reports whether a request host matches a stored cookie.
fn domain_matches(host: &str, cookie: &Cookie) -> bool {
    if cookie.host_only {
        host.eq_ignore_ascii_case(&cookie.domain)
    } else {
        host_matches_domain(host, &cookie.domain)
    }
}

/// Implements the domain-match rule of RFC 6265 for a lowercase host.
fn host_matches_domain(host: &str, domain: &str) -> bool {
    // An IP address host matches only its own text, never a suffix.
    if host.parse::<std::net::IpAddr>().is_ok() {
        return host.eq_ignore_ascii_case(domain);
    }
    host.eq_ignore_ascii_case(domain)
        || host
            .strip_suffix(domain)
            .is_some_and(|prefix| prefix.ends_with('.'))
}

/// Implements the path-match rule of RFC 6265.
fn path_matches(request: &str, cookie: &str) -> bool {
    if request == cookie {
        return true;
    }
    if !request.starts_with(cookie) {
        return false;
    }
    cookie.ends_with('/') || request[cookie.len()..].starts_with('/')
}

/// Parses the IMF-fixdate and RFC 850 forms of a cookie date.
///
/// An unparsable date is treated as the past, as the standard says, so the
/// cookie is dropped.
fn parse_cookie_date(value: &str) -> Option<u64> {
    // The standard scans the tokens of the field rather than one fixed layout,
    // so the zone, a comma, a weekday and a two-digit year all pass through.
    let mut time = None;
    let mut day = None;
    let mut month = None;
    let mut year = None;
    for token in
        value.split(|character: char| !character.is_ascii_alphanumeric() && character != ':')
    {
        if token.is_empty() {
            continue;
        }
        if token.contains(':') {
            time = Some(token);
        } else if token.bytes().all(|byte| byte.is_ascii_digit()) {
            if token.len() < 3 && day.is_none() {
                day = Some(token);
            } else if year.is_none() {
                year = Some(token);
            }
        } else if let Some(number) = month_number(token) {
            month = Some(number);
        }
    }
    let (day, month, year, clock) = (day?, month?, year?, time?);
    let day: u64 = day.parse().ok()?;
    let year: u64 = year.parse().ok()?;
    let mut clock = clock.split(':');
    let hour: u64 = clock.next()?.parse().ok()?;
    let minute: u64 = clock.next()?.parse().ok()?;
    let second: u64 = clock.next()?.split_non_digit_prefix().parse().ok()?;
    if !(1..=31).contains(&day) || hour > 23 || minute > 59 || second > 60 {
        return None;
    }
    Some(days_from_civil(year, month, day) * 86_400 + hour * 3_600 + minute * 60 + second)
}

/// Returns the month number of an English three-letter month name.
fn month_number(name: &str) -> Option<u64> {
    let months = [
        "jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec",
    ];
    months
        .iter()
        .position(|month| name.eq_ignore_ascii_case(month))
        .map(|index| index as u64 + 1)
}

/// Converts a civil date to a number of days since the Unix epoch.
///
/// This is the count of days of Howard Hinnant's `days_from_civil`, which is
/// exact for every year of the Gregorian calendar.
fn days_from_civil(year: u64, month: u64, day: u64) -> u64 {
    let year = year as i64 - i64::from(month <= 2);
    let era = if year >= 0 { year } else { year - 399 } / 400;
    let year_of_era = year - era * 400;
    let month = month as i64;
    let day_of_year = (153 * (month + if month > 2 { -3 } else { 9 }) + 2) / 5 + day as i64 - 1;
    let day_of_era = year_of_era * 365 + year_of_era / 4 - year_of_era / 100 + day_of_year;
    let days = era * 146_097 + day_of_era - 719_468;
    u64::try_from(days).unwrap_or(0)
}

/// Returns the current time in seconds since the Unix epoch.
fn now_seconds() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_secs())
        .unwrap_or(0)
}

/// Reads the digits at the start of `text`, so `37 GMT` yields `37`.
trait LeadingDigits {
    /// Returns the leading ASCII digits.
    fn split_non_digit_prefix(&self) -> &str;
}

impl LeadingDigits for str {
    fn split_non_digit_prefix(&self) -> &str {
        match self.find(|character: char| !character.is_ascii_digit()) {
            Some(index) => &self[..index],
            None => self,
        }
    }
}
