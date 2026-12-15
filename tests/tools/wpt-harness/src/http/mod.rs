//! Loopback HTTP server for one WPT checkout, and the matching tiny client.
//!
//! The server serves files below the checkout root and refuses any path that
//! could escape it. It answers like the WPT server for the parts the cases use:
//! a static file, a `.headers` sidecar, a `.asis` reply that goes on the wire
//! byte for byte, a `*.py` handler, and the `{{...}}` substitutions of a
//! `.sub.` resource.
//!
//! It listens on two loopback ports, so a test that asks for a second origin
//! gets a real second origin: two ports of one host are two origins.
//!
//! The client fetches one path over the first port, so the harness loads test
//! files and their scripts through HTTP, never through the file system.

mod handlers;
mod python;

use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread::{self, JoinHandle};
use std::time::Duration;

/// The host name of every document of a run.
///
/// `localhost` resolves on a machine with no WPT DNS, and `get_host_info()`
/// turns it into `127.0.0.1` for the remote host, so a cross-origin case gets a
/// real second origin. `www1.127.0.0.1`, which the same script would otherwise
/// build, resolves nowhere on this machine.
pub(crate) const HOST: &str = "localhost";

/// The host name of the second host, used where a case needs two names.
pub(crate) const SECOND_HOST: &str = "127.0.0.1";

/// The two loopback ports of one server.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Ports {
    /// The first port, which `get` and the test documents use.
    pub(crate) first: u16,
    /// The second port, so a test can reach a second origin.
    pub(crate) second: u16,
}

impl Ports {
    /// Returns the value of one `{{ports[SCHEME][INDEX]}}` substitution.
    pub(crate) fn lookup(&self, scheme: &str, index: &str) -> Option<u16> {
        if scheme != "http" && scheme != "https" {
            return None;
        }
        match index {
            "0" => Some(self.first),
            "1" => Some(self.second),
            _ => None,
        }
    }
}

/// A loopback server that serves one directory tree.
pub(crate) struct Server {
    address: SocketAddr,
    ports: Ports,
    /// The directory that holds the stash values of the handlers.
    stash: PathBuf,
    stop: Arc<AtomicBool>,
    threads: Vec<JoinHandle<()>>,
}

impl Server {
    /// Starts the server on two free loopback ports.
    pub(crate) fn start(root: PathBuf) -> Result<Self, String> {
        let (first_listener, first_address) = listen()?;
        let (second_listener, second_address) = listen()?;
        let ports = Ports {
            first: first_address.port(),
            second: second_address.port(),
        };
        // A handler keeps a value between two requests in the stash, and each
        // handler runs in a new process: the value lives in this directory,
        // named after the first port so two servers cannot share one.
        let stash = std::env::temp_dir().join(format!("zip-wpt-stash-{}", ports.first));
        std::fs::create_dir_all(&stash)
            .map_err(|error| format!("cannot create the handler stash: {error}"))?;
        let stop = Arc::new(AtomicBool::new(false));
        let mut threads = Vec::with_capacity(2);
        for listener in [first_listener, second_listener] {
            let flag = Arc::clone(&stop);
            let root = root.clone();
            let stash = stash.clone();
            threads.push(thread::spawn(move || {
                serve(&listener, &root, ports, &stash, &flag)
            }));
        }
        Ok(Self {
            address: first_address,
            ports,
            stash,
            stop,
            threads,
        })
    }

    /// Fetches `path`, a suite-relative file path, over loopback HTTP.
    pub(crate) fn get(&self, path: &str) -> Result<Vec<u8>, String> {
        let url = format!("http://{}/{path}", self.address);
        fetch(&url)
    }

    /// Returns the origin of the first port, such as `http://localhost:8000`.
    pub(crate) fn origin(&self) -> String {
        format!("http://{HOST}:{}", self.ports.first)
    }
}

/// A running WPT server that a host can look at.
///
/// The harness owns its server for one run. This wrapper lets a person start
/// one and point a client at it, so a handler or a `.asis` reply can be read
/// with `curl` before a case uses it.
pub struct HarnessServer {
    server: Server,
}

impl HarnessServer {
    /// Starts a server over one WPT checkout.
    ///
    /// # Errors
    ///
    /// Returns a message when a loopback port cannot be bound.
    pub fn start(suite: &Path) -> Result<Self, String> {
        Server::start(suite.to_path_buf()).map(|server| Self { server })
    }

    /// Returns the origin of the first port, such as `http://localhost:8000`.
    #[must_use]
    pub fn origin(&self) -> String {
        format!("http://{HOST}:{}", self.server.ports.first)
    }

    /// Returns the origin of the second port, which is a second origin.
    #[must_use]
    pub fn second_origin(&self) -> String {
        format!("http://{HOST}:{}", self.server.ports.second)
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        // One connection wakes each listener that is between polls.
        let _ = TcpStream::connect_timeout(&self.address, Duration::from_millis(100));
        let second = SocketAddr::from(([127, 0, 0, 1], self.ports.second));
        let _ = TcpStream::connect_timeout(&second, Duration::from_millis(100));
        for thread in self.threads.drain(..) {
            let _ = thread.join();
        }
        let _ = std::fs::remove_dir_all(&self.stash);
    }
}

/// Binds one free loopback port in non-blocking mode.
fn listen() -> Result<(TcpListener, SocketAddr), String> {
    let listener = TcpListener::bind(("127.0.0.1", 0))
        .map_err(|error| format!("cannot bind loopback server: {error}"))?;
    let address = listener
        .local_addr()
        .map_err(|error| format!("cannot read server address: {error}"))?;
    listener
        .set_nonblocking(true)
        .map_err(|error| format!("cannot configure the server: {error}"))?;
    Ok((listener, address))
}

/// Accepts connections until `stop` is set.
fn serve(listener: &TcpListener, root: &Path, ports: Ports, stash: &Path, stop: &AtomicBool) {
    while !stop.load(Ordering::Relaxed) {
        match listener.accept() {
            Ok((stream, _)) => {
                let _ = handle(stream, root, ports, stash);
            }
            Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                thread::sleep(Duration::from_millis(1));
            }
            Err(_) => break,
        }
    }
}

/// One request as the handlers read it.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(crate) struct Request {
    /// Method, uppercase, such as `GET`.
    pub(crate) method: String,
    /// Request target as sent, path and query together.
    pub(crate) target: String,
    /// Header name and value, in wire order and original case.
    pub(crate) headers: Vec<(String, String)>,
    /// Request body.
    pub(crate) body: Vec<u8>,
}

impl Request {
    /// Returns the path of the target, without its query.
    pub(crate) fn path(&self) -> &str {
        self.target.split('?').next().unwrap_or("/")
    }

    /// Returns the query of the target, without its `?`.
    pub(crate) fn query(&self) -> &str {
        self.target.split_once('?').map_or("", |(_, query)| query)
    }
}

/// Reads one request and answers it.
fn handle(mut stream: TcpStream, root: &Path, ports: Ports, stash: &Path) -> std::io::Result<()> {
    // A listener in non-blocking mode can hand back sockets that are also
    // non-blocking; force the per-connection mode the request loop expects.
    stream.set_nonblocking(false)?;
    stream.set_read_timeout(Some(Duration::from_secs(10)))?;
    let Some(request) = read_request(&mut stream)? else {
        return Ok(());
    };
    if std::env::var_os("ZIP_HARNESS_DEBUG").is_some() {
        // A case that times out often asks for a path the server answers with
        // a `404`: the request line names the path the page built, which the
        // document alone does not show.
        eprintln!("request {} {}", request.method, request.target);
    }
    match handlers::respond(root, &request, ports) {
        handlers::Reply::Bytes(reply) => {
            stream.write_all(&reply)?;
            stream.flush()
        }
        handlers::Reply::Handler(file) => python::serve(&file, root, &request, stash, &mut stream),
    }
}

/// Reads one request head and its body, or returns `None` when it is cut short.
fn read_request(stream: &mut TcpStream) -> std::io::Result<Option<Request>> {
    let mut head = Vec::new();
    let mut chunk = [0u8; 1024];
    loop {
        let read = stream.read(&mut chunk)?;
        if read == 0 {
            return Ok(None);
        }
        head.extend_from_slice(&chunk[..read]);
        if head.windows(4).any(|window| window == b"\r\n\r\n") {
            break;
        }
        if head.len() > 64 * 1024 {
            return Ok(None);
        }
    }
    let end = head
        .windows(4)
        .position(|window| window == b"\r\n\r\n")
        .map_or(head.len(), |position| position + 4);
    // A field value is a byte sequence: one byte becomes one code point below
    // `0x100`, so a handler reflects the bytes it received
    // (`fetch/api/headers/header-values.any.js`).
    let text: String = head[..end].iter().map(|byte| *byte as char).collect();
    let mut lines = text.split("\r\n");
    let mut request_line = lines.next().unwrap_or("").split_whitespace();
    let method = request_line.next().unwrap_or("GET").to_owned();
    let target = request_line.next().unwrap_or("/").to_owned();
    let mut headers = Vec::new();
    for line in lines {
        if line.is_empty() {
            break;
        }
        if let Some((name, value)) = line.split_once(':') {
            // A field value keeps its trailing spaces: the WPT server reads the
            // value as it arrived, and a case checks the combining of values
            // that end in one. Only the optional whitespace after the colon is
            // dropped, as HTTP says.
            headers.push((
                name.trim().to_owned(),
                value.trim_start_matches([' ', '\t']).to_owned(),
            ));
        }
    }
    let mut body = head[end..].to_vec();
    let length = headers
        .iter()
        .find(|(name, _)| name.eq_ignore_ascii_case("content-length"))
        .and_then(|(_, value)| value.parse::<usize>().ok())
        .unwrap_or(0);
    while body.len() < length {
        let read = stream.read(&mut chunk)?;
        if read == 0 {
            break;
        }
        body.extend_from_slice(&chunk[..read]);
    }
    body.truncate(length);
    Ok(Some(Request {
        method,
        target,
        headers,
        body,
    }))
}

/// Maps a request path to a file below `root`, or returns `None`.
fn resolve(root: &Path, path: &str) -> Option<PathBuf> {
    let relative = path.trim_start_matches('/');
    if relative.is_empty() || relative.contains('\\') {
        return None;
    }
    let mut file = root.to_path_buf();
    for segment in relative.split('/') {
        if segment.is_empty() || segment == "." || segment == ".." {
            return None;
        }
        file.push(segment);
    }
    if file.is_file() { Some(file) } else { None }
}

/// Decodes `%XX` escapes in a request path.
fn percent_decode(path: &str) -> String {
    let bytes = path.as_bytes();
    let mut decoded = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' && index + 2 < bytes.len() {
            let high = (bytes[index + 1] as char).to_digit(16);
            let low = (bytes[index + 2] as char).to_digit(16);
            if let (Some(high), Some(low)) = (high, low) {
                decoded.push((high * 16 + low) as u8);
                index += 3;
                continue;
            }
        }
        decoded.push(bytes[index]);
        index += 1;
    }
    String::from_utf8_lossy(&decoded).into_owned()
}

/// Fetches one HTTP URL from the loopback server.
fn fetch(url: &str) -> Result<Vec<u8>, String> {
    let without_scheme = url
        .strip_prefix("http://")
        .ok_or_else(|| format!("unsupported URL {url}"))?;
    let (authority, path) = match without_scheme.find('/') {
        Some(index) => (&without_scheme[..index], &without_scheme[index..]),
        None => (without_scheme, "/"),
    };
    let address: SocketAddr = authority
        .parse()
        .map_err(|error| format!("bad server address {authority}: {error}"))?;
    let mut stream = TcpStream::connect_timeout(&address, Duration::from_secs(10))
        .map_err(|error| format!("cannot connect to the server: {error}"))?;
    stream
        .set_read_timeout(Some(Duration::from_secs(30)))
        .map_err(|error| format!("cannot configure the client: {error}"))?;
    let request = format!("GET {path} HTTP/1.1\r\nHost: {authority}\r\nConnection: close\r\n\r\n");
    stream
        .write_all(request.as_bytes())
        .map_err(|error| format!("cannot send the request: {error}"))?;

    let mut response = Vec::new();
    stream
        .read_to_end(&mut response)
        .map_err(|error| format!("cannot read the response: {error}"))?;
    let header_end = response
        .windows(4)
        .position(|window| window == b"\r\n\r\n")
        .ok_or_else(|| "malformed HTTP response".to_owned())?;
    let head = String::from_utf8_lossy(&response[..header_end]);
    if !head.starts_with("HTTP/1.1 200") {
        return Err(format!(
            "the server answered {} for {path}",
            head.lines().next().unwrap_or("")
        ));
    }
    Ok(response[header_end + 4..].to_vec())
}
