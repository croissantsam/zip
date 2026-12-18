//! The page network of the engine: the HTTP client of `zip-net`, off the thread
//! that runs page scripts.
//!
//! A page script must never block V8 on a socket, so [`HttpNetwork`] hands each
//! request to one worker thread and pushes the response into a queue. The realm
//! takes the queue on [`ScriptRealm::pump`](zip_js::ScriptRealm::pump) and
//! settles the promise of the script.
//!
//! One network can serve many pages: it holds no page state, only a queue and a
//! worker. A host that creates one per page pays one thread per page, which the
//! threading rules of the project refuse, so create one and lend it with
//! [`SharedNetwork`].

use std::collections::HashSet;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread;

use zip_js::{
    CookieBridge, CredentialsMode, NetError, Network, Request, RequestCache, RequestId, Response,
    ResponsePart,
};
use zip_net::{
    CacheMode, Client, CredentialsRequestMode, Fetched, HttpRequest, RedirectPolicy, RequestMode,
    ResponseProgress, Url,
};

use crate::EngineError;

/// One request handed to the worker thread.
struct Job {
    /// Identifier the realm knows the request by.
    id: RequestId,
    /// The request as the page made it.
    request: Request,
}

/// The queue of finished requests, and the requests a page stopped.
#[derive(Default)]
struct Shared {
    /// Responses that no realm took yet.
    finished: Mutex<Vec<(RequestId, Result<Response, NetError>)>>,
    /// Response pieces that no realm took yet.
    parts: Mutex<Vec<(RequestId, ResponsePart)>>,
    /// Requests that a page cancelled, by raw identifier.
    cancelled: Mutex<HashSet<u64>>,
}

impl Shared {
    /// Reports whether a page cancelled one request.
    fn is_cancelled(&self, id: RequestId) -> bool {
        self.cancelled
            .lock()
            .map(|cancelled| cancelled.contains(&id.get()))
            .unwrap_or(false)
    }

    /// Adds one finished request.
    fn push(&self, id: RequestId, result: Result<Response, NetError>) {
        if let Ok(mut finished) = self.finished.lock() {
            finished.push((id, result));
        }
    }

    /// Adds one piece of a response that streams in.
    fn push_part(&self, id: RequestId, part: ResponsePart) {
        if let Ok(mut parts) = self.parts.lock() {
            parts.push((id, part));
        }
    }
}

/// The HTTP network of a page.
///
/// The worker thread starts on the first request, so a page that never fetches
/// pays no thread. Dropping the network stops the worker after its current
/// request.
pub struct HttpNetwork {
    /// The channel to the worker, created on the first request.
    jobs: OnceLock<Sender<Job>>,
    /// The queue and the cancellations, shared with the worker.
    shared: Arc<Shared>,
    /// The last identifier given to a page.
    next: AtomicU64,
    /// Number of requests that reached the finished queue and that a realm
    /// took, so a host knows what is still in flight.
    settled: AtomicU64,
    /// The base URL that a relative page URL resolves against.
    base: Option<Url>,
    /// The client the worker sends with.
    ///
    /// The page holds the same client, because `document.cookie` reads the jar
    /// of the page from the thread that runs its scripts.
    client: Arc<Client>,
}

impl HttpNetwork {
    /// Creates a network with no base URL.
    ///
    /// A page request must name an absolute `http:` URL, because nothing here
    /// knows the URL of the page.
    #[must_use]
    pub fn new() -> Self {
        Self::build(None, Client::new())
    }

    /// Creates a network whose relative page URLs resolve against `base`.
    ///
    /// The host passes the URL of the document it loads, such as the origin of
    /// its test server, so `fetch("data.json")` in the page reaches it.
    ///
    /// # Errors
    ///
    /// Returns [`EngineError::InvalidUrl`] when `base` does not parse.
    pub fn with_base(base: &str) -> Result<Self, EngineError> {
        let url = Url::parse(base).map_err(|_| EngineError::InvalidUrl {
            url: base.to_owned(),
        })?;
        Ok(Self::build(Some(url), Client::new()))
    }

    /// Creates a network whose relative page URLs resolve against `base` and
    /// whose requests use `client`.
    ///
    /// A host with its own TLS roots or host mappings builds the client first
    /// and hands it over here.
    ///
    /// # Errors
    ///
    /// Returns [`EngineError::InvalidUrl`] when `base` does not parse.
    pub fn with_base_and_client(base: &str, client: Client) -> Result<Self, EngineError> {
        let url = Url::parse(base).map_err(|_| EngineError::InvalidUrl {
            url: base.to_owned(),
        })?;
        Ok(Self::build(Some(url), client))
    }

    /// Builds a network with an optional base URL.
    fn build(base: Option<Url>, client: Client) -> Self {
        Self {
            jobs: OnceLock::new(),
            shared: Arc::new(Shared::default()),
            next: AtomicU64::new(0),
            settled: AtomicU64::new(0),
            base,
            client: Arc::new(client),
        }
    }

    /// Returns the cookies a page reads through `document.cookie` for `url`.
    ///
    /// The form is `name=value` pairs separated by `; `, without the `HttpOnly`
    /// cookies a script may not read. A page with no cookie of that URL gets an
    /// empty string.
    #[must_use]
    pub fn cookies_for(&self, url: &str) -> String {
        self.client.cookies_for(url)
    }

    /// Stores one `Set-Cookie` field against `url`, as `document.cookie` does.
    pub fn store_cookie(&self, url: &str, field: &str) {
        self.client.store_cookie(url, field);
    }

    /// Fetches one frame document with the client of the page.
    ///
    /// A frame navigation is a request of the page, so the jar of the page
    /// reads the cookies it sends and keeps the ones the reply sets. The chain
    /// of redirects is followed, as a browser does for a frame. `None` means
    /// the URL does not parse or the request failed.
    #[must_use]
    pub fn fetch_frame(&self, url: &str) -> Option<Response> {
        self.fetch_frame_referring(url, None, "")
    }

    /// Fetches one frame document with a referrer and its policy.
    ///
    /// `referrer` is the URL of the document that started the navigation and
    /// `referrer_policy` its policy; the client writes the `Referer` field of
    /// every hop from them, as for a page request.
    #[must_use]
    pub fn fetch_frame_referring(
        &self,
        url: &str,
        referrer: Option<&str>,
        referrer_policy: &str,
    ) -> Option<Response> {
        self.fetch_frame_required_csp(url, referrer, referrer_policy, None)
    }

    /// Fetches one frame document with an optional `Sec-Required-CSP` field.
    #[must_use]
    pub fn fetch_frame_required_csp(
        &self,
        url: &str,
        referrer: Option<&str>,
        referrer_policy: &str,
        required_csp: Option<&str>,
    ) -> Option<Response> {
        let url = Url::parse(url).ok()?;
        let mut request = HttpRequest::get(url.as_str()).ok()?;
        if let Some(csp) = required_csp
            && !csp.is_empty()
        {
            request = request.with_header("Sec-Required-CSP", csp);
        }
        let fetched = self
            .client
            .send_referring_from(
                request,
                RedirectPolicy::Follow,
                None,
                referrer,
                referrer_policy,
            )
            .ok()?;
        Some(Response {
            status: fetched.response.status,
            status_text: fetched.response.status_text,
            headers: fetched.response.headers,
            body: fetched.response.body,
            url: fetched.url.as_str().to_owned(),
            redirected: fetched.redirected,
            url_list: fetched.url_list,
        })
    }

    /// Fetches one frame document with a `POST` body and content type.
    ///
    /// The body is sent to the URL after redirect rules run. `referrer` and
    /// `referrer_policy` affect the `Referer` field as for a `GET` frame.
    #[must_use]
    pub fn fetch_frame_submission(
        &self,
        url: &str,
        referrer: Option<&str>,
        referrer_policy: &str,
        content_type: Option<&str>,
        body: &[u8],
    ) -> Option<Response> {
        let url = Url::parse(url).ok()?;
        let mut request = HttpRequest::post(url.as_str(), body.to_vec()).ok()?;
        if let Some(content_type) = content_type {
            request = request.with_header("Content-Type", content_type);
        }
        let fetched = self
            .client
            .send_referring_from(
                request,
                RedirectPolicy::Follow,
                None,
                referrer,
                referrer_policy,
            )
            .ok()?;
        Some(Response {
            status: fetched.response.status,
            status_text: fetched.response.status_text,
            headers: fetched.response.headers,
            body: fetched.response.body,
            url: fetched.url.as_str().to_owned(),
            redirected: fetched.redirected,
            url_list: fetched.url_list,
        })
    }

    /// Returns the channel to the worker, and starts the worker once.
    fn sender(&self) -> Sender<Job> {
        if let Some(sender) = self.jobs.get() {
            return sender.clone();
        }
        let shared = Arc::clone(&self.shared);
        let base = self.base.clone();
        let client = Arc::clone(&self.client);
        self.jobs
            .get_or_init(|| {
                let (sender, receiver) = channel();
                let _ = thread::Builder::new()
                    .name("zip-net".to_owned())
                    .spawn(move || worker(receiver, shared, base, client));
                sender
            })
            .clone()
    }

    /// Reports whether a request has no response yet.
    ///
    /// A host that drives an event loop calls this after a step, so it keeps a
    /// file alive for a request that is still on the wire instead of ending on
    /// an empty timer queue.
    #[must_use]
    pub fn pending(&self) -> bool {
        self.started() > self.settled()
    }

    /// Returns how many requests a page started.
    fn started(&self) -> u64 {
        self.next.load(Ordering::Relaxed)
    }

    /// Returns how many responses a realm took.
    fn settled(&self) -> u64 {
        self.settled.load(Ordering::Relaxed)
    }

    /// Lends one network to several pages.
    #[must_use]
    pub fn shared(self) -> SharedNetwork {
        SharedNetwork(Arc::new(self))
    }
}

impl Default for HttpNetwork {
    fn default() -> Self {
        Self::new()
    }
}

impl Network for HttpNetwork {
    fn start(&self, request: Request) -> RequestId {
        let id = RequestId::new(self.next.fetch_add(1, Ordering::Relaxed) + 1);
        if self.sender().send(Job { id, request }).is_err() {
            self.shared
                .push(id, Err(NetError::Failed("the network stopped".to_owned())));
        }
        id
    }

    fn take_finished(&self, into: &mut Vec<(RequestId, Result<Response, NetError>)>) {
        if let Ok(mut finished) = self.shared.finished.lock() {
            self.settled
                .fetch_add(finished.len() as u64, Ordering::Relaxed);
            into.append(&mut finished);
        }
    }

    fn take_parts(&self, into: &mut Vec<(RequestId, ResponsePart)>) {
        if let Ok(mut parts) = self.shared.parts.lock() {
            into.append(&mut parts);
        }
    }

    fn websocket_echo(&self, url: &str, message: &str) -> Option<String> {
        self.client.websocket_echo(url, message)
    }

    fn send_blocking(&self, request: Request) -> Result<Response, NetError> {
        // A synchronous `XMLHttpRequest` blocks its page by design, so it waits
        // here instead of on the worker thread.
        send(&self.client, self.base.as_ref(), &request)
    }

    fn advance_time(&self, millis: u64) {
        self.client.advance_time(millis);
    }

    fn cancel(&self, id: RequestId) {
        if let Ok(mut cancelled) = self.shared.cancelled.lock() {
            cancelled.insert(id.get());
        }
    }
}

impl CookieBridge for HttpNetwork {
    fn cookies_for(&self, url: &str) -> String {
        self.client.cookies_for(url)
    }

    fn store_cookie(&self, url: &str, field: &str) {
        self.client.store_cookie(url, field);
    }
}

/// One network lent to several pages.
///
/// The box that a realm takes owns the clone, not the network, so one worker
/// serves every page that a host lends it to.
#[derive(Clone)]
pub struct SharedNetwork(Arc<HttpNetwork>);

impl SharedNetwork {
    /// Returns the cookies a page reads through `document.cookie` for `url`.
    #[must_use]
    pub fn cookies_for(&self, url: &str) -> String {
        self.0.cookies_for(url)
    }

    /// Stores one `Set-Cookie` field against `url`, as `document.cookie` does.
    pub fn store_cookie(&self, url: &str, field: &str) {
        self.0.store_cookie(url, field);
    }

    /// Fetches one frame document with the client of the page.
    #[must_use]
    pub fn fetch_frame(&self, url: &str) -> Option<Response> {
        self.0.fetch_frame(url)
    }

    /// Fetches one frame document with a referrer and its policy.
    #[must_use]
    pub fn fetch_frame_referring(
        &self,
        url: &str,
        referrer: Option<&str>,
        referrer_policy: &str,
    ) -> Option<Response> {
        self.0.fetch_frame_referring(url, referrer, referrer_policy)
    }

    /// Fetches one frame document with an optional `Sec-Required-CSP` field.
    #[must_use]
    pub fn fetch_frame_required_csp(
        &self,
        url: &str,
        referrer: Option<&str>,
        referrer_policy: &str,
        required_csp: Option<&str>,
    ) -> Option<Response> {
        self.0
            .fetch_frame_required_csp(url, referrer, referrer_policy, required_csp)
    }

    /// Fetches one frame document with a `POST` body and content type.
    #[must_use]
    pub fn fetch_frame_submission(
        &self,
        url: &str,
        referrer: Option<&str>,
        referrer_policy: &str,
        content_type: Option<&str>,
        body: &[u8],
    ) -> Option<Response> {
        self.0
            .fetch_frame_submission(url, referrer, referrer_policy, content_type, body)
    }
}

impl SharedNetwork {
    /// Wraps a network that several pages will share.
    #[must_use]
    pub fn new(network: HttpNetwork) -> Self {
        Self(Arc::new(network))
    }

    /// Reports whether a request has no response yet.
    #[must_use]
    pub fn pending(&self) -> bool {
        self.0.pending()
    }
}

impl Network for SharedNetwork {
    fn start(&self, request: Request) -> RequestId {
        self.0.start(request)
    }

    fn take_finished(&self, into: &mut Vec<(RequestId, Result<Response, NetError>)>) {
        self.0.take_finished(into);
    }

    fn take_parts(&self, into: &mut Vec<(RequestId, ResponsePart)>) {
        self.0.take_parts(into);
    }

    fn cancel(&self, id: RequestId) {
        self.0.cancel(id);
    }

    fn send_blocking(&self, request: Request) -> Result<Response, NetError> {
        self.0.send_blocking(request)
    }

    fn websocket_echo(&self, url: &str, message: &str) -> Option<String> {
        self.0.websocket_echo(url, message)
    }

    fn advance_time(&self, millis: u64) {
        self.0.advance_time(millis);
    }

    fn cookie_bridge(&self) -> Option<std::sync::Arc<dyn zip_js::CookieBridge>> {
        let bridge: std::sync::Arc<dyn zip_js::CookieBridge> = self.0.clone();
        Some(bridge)
    }
}

impl CookieBridge for SharedNetwork {
    fn cookies_for(&self, url: &str) -> String {
        self.0.cookies_for(url)
    }

    fn store_cookie(&self, url: &str, field: &str) {
        self.0.store_cookie(url, field);
    }
}

/// Runs the requests of one network, one at a time.
///
/// A cancelled request is dropped before it starts and after it finishes, so a
/// page that stopped it never reads its response. Its error still enters the
/// finished queue, so each started request is counted once when a realm takes
/// it.
fn worker(jobs: Receiver<Job>, shared: Arc<Shared>, base: Option<Url>, client: Arc<Client>) {
    while let Ok(job) = jobs.recv() {
        if shared.is_cancelled(job.id) {
            shared.push(job.id, cancelled_error());
            continue;
        }
        let result = if job.request.stream_progress {
            send_progress(&client, base.as_ref(), &job.request, &shared, job.id)
        } else {
            send(&client, base.as_ref(), &job.request)
        };
        if shared.is_cancelled(job.id) {
            shared.push(job.id, cancelled_error());
            continue;
        }
        shared.push(job.id, result);
    }
}

/// The result of a page request that stopped before its response arrived.
fn cancelled_error() -> Result<Response, NetError> {
    Err(NetError::Failed("the request was cancelled".to_owned()))
}

/// Sends one page request through the HTTP client.
fn send(client: &Client, base: Option<&Url>, request: &Request) -> Result<Response, NetError> {
    let (http, policy, referrer) = prepare(base, request)?;
    let page_origin = page_origin_of(base, request);
    let fetched = client
        .send_referring_from(
            http,
            policy,
            page_origin.as_deref(),
            referrer,
            &request.referrer_policy,
        )
        .map_err(|error| NetError::Failed(error.to_string()))?;
    // A 504 from an `only-if-cached` request is a network error for the page.
    if request.cache == RequestCache::OnlyIfCached && fetched.response.status == 504 {
        return Err(NetError::Failed(
            "only-if-cached has no response".to_owned(),
        ));
    }
    Ok(response_of(fetched))
}

/// Sends one page request and reports its response pieces as they arrive.
fn send_progress(
    client: &Client,
    base: Option<&Url>,
    request: &Request,
    shared: &Shared,
    id: RequestId,
) -> Result<Response, NetError> {
    let (http, policy, referrer) = prepare(base, request)?;
    let page_origin = page_origin_of(base, request);
    let mut sink = |progress: ResponseProgress| {
        if shared.is_cancelled(id) {
            return;
        }
        let part = match progress {
            ResponseProgress::Head {
                status,
                status_text,
                headers,
                url,
                redirected,
                url_list,
            } => ResponsePart::Head {
                status,
                status_text,
                headers,
                url,
                redirected,
                url_list,
            },
            ResponseProgress::Chunk(bytes) => ResponsePart::Chunk(bytes),
        };
        shared.push_part(id, part);
    };
    let fetched = client
        .send_referring_progress_from(
            http,
            policy,
            page_origin.as_deref(),
            referrer,
            &request.referrer_policy,
            &mut sink,
        )
        .map_err(|error| NetError::Failed(error.to_string()))?;
    if request.cache == RequestCache::OnlyIfCached && fetched.response.status == 504 {
        return Err(NetError::Failed(
            "only-if-cached has no response".to_owned(),
        ));
    }
    Ok(response_of(fetched))
}

/// Returns the origin of the page that made a request.
///
/// The script passes its own origin, so a `data:` frame, a frame of another
/// host or a worker does not look like the page that holds it. A request from
/// a host without that value falls back to the origin of the base URL.
fn page_origin_of(base: Option<&Url>, request: &Request) -> Option<String> {
    if !request.page_url.is_empty() {
        if request.page_url == "null" {
            return Some("null".to_owned());
        }
        if request.page_url.len() >= 5 && request.page_url[..5].eq_ignore_ascii_case("data:") {
            return Some("null".to_owned());
        }
        if let Ok(url) = Url::parse(&request.page_url) {
            if let Some(origin) = url.origin() {
                return Some(origin);
            }
            if url.scheme() == "blob" {
                return Some("null".to_owned());
            }
        }
    }
    base.and_then(Url::origin)
}

/// Builds the HTTP request of one page request.
fn prepare<'a>(
    base: Option<&Url>,
    request: &'a Request,
) -> Result<(HttpRequest, RedirectPolicy, Option<&'a str>), NetError> {
    let url = match base {
        Some(base) => base
            .join(&request.url)
            .map_err(|error| NetError::Failed(error.to_string()))?,
        None => Url::parse(&request.url).map_err(|_| NetError::UnsupportedUrl)?,
    };
    let mut http = HttpRequest::new(&request.method, url.as_str())
        .map_err(|error| NetError::Failed(error.to_string()))?;
    let has = |wanted: &str| {
        request
            .headers
            .iter()
            .any(|(name, _)| name.eq_ignore_ascii_case(wanted))
    };
    for (name, value) in &request.headers {
        http = http.with_header(name, value);
    }
    // A browser names itself and its language on every request. The page never
    // sees these, and a page cannot set them.
    if !has("user-agent") {
        http = http.with_header("User-Agent", "Zip");
    }
    // A method with a body sends a length of zero when the page gave no body,
    // so the server reads an empty request as one with an empty body.
    if !has("content-length")
        && request.body.is_empty()
        && matches!(request.method.as_str(), "POST" | "PUT" | "PATCH")
    {
        http = http.with_header("Content-Length", "0");
    }
    // A cache mode the page asked for reaches the wire as the request headers
    // the standard names, unless the page set those headers itself.
    match request.cache {
        RequestCache::NoCache => {
            if !has("cache-control") {
                http = http.with_header("Cache-Control", "max-age=0");
            }
        }
        RequestCache::NoStore | RequestCache::Reload => {
            if !has("cache-control") {
                http = http.with_header("Cache-Control", "no-cache");
            }
            if !has("pragma") {
                http = http.with_header("Pragma", "no-cache");
            }
        }
        _ => {}
    }
    http = http.with_cache(match request.cache {
        RequestCache::NoStore => CacheMode::NoStore,
        RequestCache::Reload => CacheMode::Reload,
        RequestCache::NoCache => CacheMode::NoCache,
        RequestCache::ForceCache => CacheMode::ForceCache,
        RequestCache::OnlyIfCached => CacheMode::OnlyIfCached,
        RequestCache::Default => CacheMode::Default,
    });
    if !request.body.is_empty() {
        http = http.with_body(request.body.clone());
    }
    // The credentials mode is part of the cache key, so a request without
    // credentials never reads the stored response of one that carries them.
    http = http.with_credentials(match request.credentials {
        CredentialsMode::Omit => CredentialsRequestMode::Omit,
        CredentialsMode::Include => CredentialsRequestMode::Include,
        CredentialsMode::SameOrigin => CredentialsRequestMode::SameOrigin,
    });
    http = http.with_mode(match request.mode {
        zip_js::RequestMode::SameOrigin => RequestMode::SameOrigin,
        zip_js::RequestMode::Cors => RequestMode::Cors,
        zip_js::RequestMode::NoCors => RequestMode::NoCors,
    });
    http = http.with_force_preflight(request.force_preflight);
    // A page that asked for `manual` or `error` decides itself, so the client
    // stops at the first redirect and hands it over.
    let policy = if request.stops_at_redirect() {
        RedirectPolicy::Stop
    } else {
        RedirectPolicy::Follow
    };
    let referrer = (!request.referrer.is_empty()).then_some(request.referrer.as_str());
    Ok((http, policy, referrer))
}

/// Builds one response for the realm from a fetched response.
fn response_of(fetched: Fetched) -> Response {
    Response {
        status: fetched.response.status,
        status_text: fetched.response.status_text,
        headers: fetched.response.headers,
        body: fetched.response.body,
        url: fetched.url.as_str().to_owned(),
        redirected: fetched.redirected,
        url_list: fetched.url_list,
    }
}
