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

use zip_js::{NetError, Network, Request, RequestId, Response};
use zip_net::{Client, HttpRequest, HttpResponse, Url};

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
    /// Number of responses a realm took, so a host knows what is still in
    /// flight.
    settled: AtomicU64,
    /// The base URL that a relative page URL resolves against.
    base: Option<Url>,
}

impl HttpNetwork {
    /// Creates a network with no base URL.
    ///
    /// A page request must name an absolute `http:` URL, because nothing here
    /// knows the URL of the page.
    #[must_use]
    pub fn new() -> Self {
        Self::build(None)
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
        Ok(Self::build(Some(url)))
    }

    /// Builds a network with an optional base URL.
    fn build(base: Option<Url>) -> Self {
        Self {
            jobs: OnceLock::new(),
            shared: Arc::new(Shared::default()),
            next: AtomicU64::new(0),
            settled: AtomicU64::new(0),
            base,
        }
    }

    /// Returns the channel to the worker, and starts the worker once.
    fn sender(&self) -> Sender<Job> {
        if let Some(sender) = self.jobs.get() {
            return sender.clone();
        }
        let shared = Arc::clone(&self.shared);
        let base = self.base.clone();
        self.jobs
            .get_or_init(|| {
                let (sender, receiver) = channel();
                let _ = thread::Builder::new()
                    .name("zip-net".to_owned())
                    .spawn(move || worker(receiver, shared, base));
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
        self.next.load(Ordering::Relaxed) > self.settled.load(Ordering::Relaxed)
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

    fn cancel(&self, id: RequestId) {
        if let Ok(mut cancelled) = self.shared.cancelled.lock() {
            cancelled.insert(id.get());
        }
    }
}

/// One network lent to several pages.
///
/// The box that a realm takes owns the clone, not the network, so one worker
/// serves every page that a host lends it to.
#[derive(Clone)]
pub struct SharedNetwork(Arc<HttpNetwork>);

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

    fn cancel(&self, id: RequestId) {
        self.0.cancel(id);
    }
}

/// Runs the requests of one network, one at a time.
///
/// A cancelled request is dropped before it starts and after it finishes, so a
/// page that stopped it never reads its response.
fn worker(jobs: Receiver<Job>, shared: Arc<Shared>, base: Option<Url>) {
    let client = Client::new();
    while let Ok(job) = jobs.recv() {
        if shared.is_cancelled(job.id) {
            continue;
        }
        let result = send(&client, base.as_ref(), &job.request);
        if shared.is_cancelled(job.id) {
            continue;
        }
        shared.push(job.id, result);
    }
}

/// Sends one page request through the HTTP client.
fn send(client: &Client, base: Option<&Url>, request: &Request) -> Result<Response, NetError> {
    let debug = std::env::var_os("ZIP_NET_DEBUG").is_some();
    let url = match base {
        Some(base) => base.join(&request.url).map_err(|error| {
            if debug {
                eprintln!("zip-net join {} + {}: {error}", base.as_str(), request.url);
            }
            NetError::Failed(error.to_string())
        })?,
        None => Url::parse(&request.url).map_err(|_| NetError::UnsupportedUrl)?,
    };
    if debug {
        eprintln!("zip-net send {} {}", request.method, url.as_str());
    }
    let mut http = HttpRequest::new(&request.method, url.as_str())
        .map_err(|error| NetError::Failed(error.to_string()))?;
    for (name, value) in &request.headers {
        http = http.with_header(name, value);
    }
    if !request.body.is_empty() {
        http = http.with_body(request.body.clone());
    }
    let response = client.send(http).map_err(|error| {
        if debug {
            eprintln!("zip-net send failed for {}: {error}", url.as_str());
        }
        NetError::Failed(error.to_string())
    })?;
    let HttpResponse {
        status,
        status_text,
        headers,
        body,
    } = response;
    Ok(Response {
        status,
        status_text,
        headers,
        body,
    })
}
