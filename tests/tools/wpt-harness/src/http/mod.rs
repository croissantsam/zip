//! Loopback HTTP and HTTPS server for one WPT checkout, and the matching tiny
//! client.
//!
//! The server serves files below the checkout root and refuses any path that
//! could escape it. It answers like the WPT server for the parts the cases use:
//! a static file, a `.headers` sidecar, a `.asis` reply that goes on the wire
//! byte for byte, a `*.py` handler, and the `{{...}}` substitutions of a
//! `.sub.` resource.
//!
//! It listens on two loopback HTTP ports and two loopback HTTPS ports, so a
//! test that asks for a second origin or a secure origin gets one: two ports
//! of one host are two origins, and a scheme is part of an origin.
//!
//! The client fetches one path over the first HTTP port, so the harness loads
//! test files and their scripts through HTTP, never through the file system.

mod handlers;
mod python;

use rustls::pki_types::pem::PemObject;
use rustls::pki_types::{CertificateDer, PrivateKeyDer, ServerName};
use rustls::{
    ClientConfig, ClientConnection, RootCertStore, ServerConfig, ServerConnection, StreamOwned,
};
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread::{self, JoinHandle};
use std::time::Duration;

/// The host name of every document of a run.
///
/// It is the primary host of the WPT suite. The harness maps it and its
/// subdomains, and the alternate host of the suite, to the loopback listener.
pub(crate) const HOST: &str = "web-platform.test";

/// The alternate host of the suite, a different site from `HOST`.
pub(crate) const ALT_HOST: &str = "not-web-platform.test";

/// The two HTTP and two HTTPS loopback ports of one server.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Ports {
    /// The first HTTP port, which `get` and the test documents use.
    pub(crate) first: u16,
    /// The second HTTP port, so a test can reach a second origin.
    pub(crate) second: u16,
    /// The first HTTPS port.
    pub(crate) https_first: u16,
    /// The second HTTPS port, so a secure case can reach a second origin.
    pub(crate) https_second: u16,
}

impl Ports {
    /// Returns the value of one `{{ports[SCHEME][INDEX]}}` substitution.
    pub(crate) fn lookup(&self, scheme: &str, index: &str) -> Option<u16> {
        let ports = match scheme {
            "http" | "http-local" | "http-public" | "ws" => (self.first, self.second),
            "https" | "https-local" | "https-public" | "wss" => {
                (self.https_first, self.https_second)
            }
            _ => return None,
        };
        match index {
            "0" => Some(ports.0),
            "1" => Some(ports.1),
            _ => None,
        }
    }
}

/// A loopback server that serves one directory tree.
pub(crate) struct Server {
    ports: Ports,
    /// The directory that holds the stash values of the handlers.
    stash: PathBuf,
    /// The CA certificate a client must trust to reach the HTTPS ports.
    ca_der: Vec<u8>,
    stop: Arc<AtomicBool>,
    threads: Vec<JoinHandle<()>>,
}

impl Server {
    /// Starts the server on two HTTP and two HTTPS loopback ports.
    pub(crate) fn start(root: PathBuf) -> Result<Self, String> {
        let (first_listener, first_address) = listen()?;
        let (second_listener, second_address) = listen()?;
        let (https_first_listener, https_first_address) = listen()?;
        let (https_second_listener, https_second_address) = listen()?;
        let ports = Ports {
            first: first_address.port(),
            second: second_address.port(),
            https_first: https_first_address.port(),
            https_second: https_second_address.port(),
        };
        let tls_config = Arc::new(load_tls_config(&root)?);
        let ca_path = root.join("tools/certs/cacert.pem");
        let ca = CertificateDer::from_pem_file(&ca_path)
            .map_err(|error| format!("cannot load {}: {error}", ca_path.display()))?;
        let ca_der = ca.as_ref().to_vec();
        // A handler keeps a value between two requests in the stash, and each
        // handler runs in a new process: the value lives in this directory,
        // named after the first port so two servers cannot share one.
        let stash = std::env::temp_dir().join(format!("zip-wpt-stash-{}", ports.first));
        std::fs::create_dir_all(&stash)
            .map_err(|error| format!("cannot create the handler stash: {error}"))?;
        let stop = Arc::new(AtomicBool::new(false));
        let mut threads = Vec::with_capacity(4);
        let plain: [(TcpListener, bool); 2] = [(first_listener, false), (second_listener, false)];
        let secure: [(TcpListener, bool); 2] =
            [(https_first_listener, true), (https_second_listener, true)];
        for (listener, https) in plain.into_iter().chain(secure) {
            let flag = Arc::clone(&stop);
            let root = root.clone();
            let stash = stash.clone();
            let tls = https.then(|| Arc::clone(&tls_config));
            threads.push(thread::spawn(move || {
                serve(&listener, &root, ports, &stash, &flag, tls)
            }));
        }
        Ok(Self {
            ports,
            stash,
            ca_der,
            stop,
            threads,
        })
    }

    /// Fetches `path`, a suite-relative file path, over loopback HTTP.
    pub(crate) fn get(&self, path: &str) -> Result<Vec<u8>, String> {
        self.get_with_headers(path).map(|(body, _)| body)
    }

    /// Fetches `path` and returns its body and response headers.
    ///
    /// A `.https.` path is read over the first HTTPS port, so a handler or a
    /// `.sub.` substitution sees the secure scheme, as it does in a browser.
    pub(crate) fn get_with_headers(&self, path: &str) -> Result<BodyWithHeaders, String> {
        if path.contains(".https.") {
            let url = format!("https://{HOST}:{}/{path}", self.ports.https_first);
            fetch_https_with_headers(&url, self.ports.https_first, &self.ca_der)
        } else {
            let url = format!("http://{}/{path}", self.address());
            fetch_with_headers(&url)
        }
    }

    /// Returns the socket address of the first HTTP port.
    fn address(&self) -> SocketAddr {
        SocketAddr::from(([127, 0, 0, 1], self.ports.first))
    }

    /// Returns the origin of the first HTTP port, such as
    /// `http://web-platform.test:8000`.
    pub(crate) fn origin(&self) -> String {
        format!("http://{HOST}:{}", self.ports.first)
    }

    /// Returns the origin of the first HTTPS port, such as
    /// `https://web-platform.test:8443`.
    pub(crate) fn https_origin(&self) -> String {
        format!("https://{HOST}:{}", self.ports.https_first)
    }

    /// Returns the DER bytes of the CA certificate of the HTTPS ports.
    pub(crate) fn root_certificate(&self) -> &[u8] {
        &self.ca_der
    }
}

/// Loads the certificate and key of the WPT test hosts into a TLS server.
///
/// The `ring` provider keeps the harness free of a C toolchain dependency.
#[allow(deprecated)]
fn load_tls_config(root: &Path) -> Result<ServerConfig, String> {
    let cert_path = root.join("tools/certs/web-platform.test.pem");
    let key_path = root.join("tools/certs/web-platform.test.key");
    let certificate = CertificateDer::from_pem_file(&cert_path)
        .map_err(|error| format!("cannot load {}: {error}", cert_path.display()))?;
    let key = PrivateKeyDer::from_pem_file(&key_path)
        .map_err(|error| format!("cannot load {}: {error}", key_path.display()))?;
    let provider = Arc::new(rustls::crypto::ring::default_provider());
    let builder = ServerConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .map_err(|error| format!("cannot configure TLS: {error}"))?
        .with_no_client_auth();
    builder
        .with_single_cert(vec![certificate], key)
        .map_err(|error| format!("cannot use the TLS certificate: {error}"))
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

    /// Returns the origin of the first HTTP port, such as
    /// `http://web-platform.test:8000`.
    #[must_use]
    pub fn origin(&self) -> String {
        self.server.origin()
    }

    /// Returns the origin of the second HTTP port, which is a second origin.
    #[must_use]
    pub fn second_origin(&self) -> String {
        format!("http://{HOST}:{}", self.server.ports.second)
    }

    /// Returns the origin of the first HTTPS port, such as
    /// `https://web-platform.test:8443`.
    #[must_use]
    pub fn https_origin(&self) -> String {
        self.server.https_origin()
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        // One connection wakes each listener that is between polls.
        for port in [
            self.ports.first,
            self.ports.second,
            self.ports.https_first,
            self.ports.https_second,
        ] {
            let address = SocketAddr::from(([127, 0, 0, 1], port));
            let _ = TcpStream::connect_timeout(&address, Duration::from_millis(100));
        }
        for thread in self.threads.drain(..) {
            let _ = thread.join();
        }
        let _ = std::fs::remove_dir_all(&self.stash);
    }
}

/// Binds one free loopback port in non-blocking mode.
fn listen() -> Result<(TcpListener, SocketAddr), String> {
    // A few cases read `location.port` and cut or append a fixed-width port
    // string, so use a four-digit port when one is free. Fall back to a
    // system-chosen port when none is.
    static NEXT: std::sync::atomic::AtomicU16 = std::sync::atomic::AtomicU16::new(0);
    let start = 1000
        + ((std::process::id() as u16).wrapping_mul(37)
            + NEXT.fetch_add(1, Ordering::Relaxed).wrapping_mul(131))
            % 8000;
    let mut listener = None;
    for offset in 0..600u16 {
        let port = 1000 + (start + offset) % 8000;
        if let Ok(bound) = TcpListener::bind(("127.0.0.1", port)) {
            listener = Some(bound);
            break;
        }
    }
    let listener = match listener {
        Some(listener) => listener,
        None => TcpListener::bind(("127.0.0.1", 0))
            .map_err(|error| format!("cannot bind loopback server: {error}"))?,
    };
    let address = listener
        .local_addr()
        .map_err(|error| format!("cannot read server address: {error}"))?;
    listener
        .set_nonblocking(true)
        .map_err(|error| format!("cannot configure the server: {error}"))?;
    Ok((listener, address))
}

/// Accepts connections until `stop` is set.
fn serve(
    listener: &TcpListener,
    root: &Path,
    ports: Ports,
    stash: &Path,
    stop: &AtomicBool,
    tls: Option<Arc<ServerConfig>>,
) {
    while !stop.load(Ordering::Relaxed) {
        match listener.accept() {
            Ok((stream, _)) => {
                // One connection can wait for a report or another slow handler;
                // a second request of the same page must still be served at once.
                let root = root.to_path_buf();
                let stash = stash.to_path_buf();
                let tls = tls.clone();
                thread::spawn(move || {
                    let _ = handle(stream, &root, ports, &stash, tls);
                });
            }
            Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                thread::sleep(Duration::from_millis(1));
            }
            Err(_) => break,
        }
    }
}

/// One HTTP connection: plain TCP or TLS over TCP.
pub(crate) enum Connection {
    Plain(TcpStream),
    Tls(Box<StreamOwned<ServerConnection, TcpStream>>),
}

impl Connection {
    /// Returns the scheme of this connection.
    fn scheme(&self) -> &'static str {
        match self {
            Self::Plain(_) => "http",
            Self::Tls(_) => "https",
        }
    }

    /// Returns the TCP socket under this connection.
    fn tcp(&self) -> &TcpStream {
        match self {
            Self::Plain(stream) => stream,
            Self::Tls(stream) => &stream.sock,
        }
    }

    /// Returns the port of the peer.
    pub(crate) fn peer_port(&self) -> u16 {
        self.tcp()
            .peer_addr()
            .map(|address| address.port())
            .unwrap_or(0)
    }

    /// Returns the port of this listener.
    pub(crate) fn local_port(&self) -> u16 {
        self.tcp()
            .local_addr()
            .map(|address| address.port())
            .unwrap_or(0)
    }
}

impl Read for Connection {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        match self {
            Self::Plain(stream) => stream.read(buf),
            Self::Tls(stream) => stream.read(buf),
        }
    }
}

impl Write for Connection {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        match self {
            Self::Plain(stream) => stream.write(buf),
            Self::Tls(stream) => stream.write(buf),
        }
    }

    fn flush(&mut self) -> std::io::Result<()> {
        match self {
            Self::Plain(stream) => stream.flush(),
            Self::Tls(stream) => stream.flush(),
        }
    }
}

impl Drop for Connection {
    fn drop(&mut self) {
        if let Self::Tls(stream) = self {
            stream.conn.send_close_notify();
            let _ = stream.flush();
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
    /// Scheme of the connection, `http` or `https`.
    pub(crate) scheme: &'static str,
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

/// Reads one request from a TCP socket and answers it.
fn handle(
    stream: TcpStream,
    root: &Path,
    ports: Ports,
    stash: &Path,
    tls: Option<Arc<ServerConfig>>,
) -> std::io::Result<()> {
    // A listener in non-blocking mode can hand back sockets that are also
    // non-blocking; force the per-connection mode the request loop expects.
    stream.set_nonblocking(false)?;
    stream.set_read_timeout(Some(Duration::from_secs(10)))?;
    let stream = match tls {
        Some(config) => {
            let connection = ServerConnection::new(config)
                .map_err(|error| std::io::Error::other(error.to_string()))?;
            Connection::Tls(Box::new(StreamOwned::new(connection, stream)))
        }
        None => Connection::Plain(stream),
    };
    handle_connection(stream, root, ports, stash)
}

/// Reads one request from a connection and answers it.
fn handle_connection(
    mut stream: Connection,
    root: &Path,
    ports: Ports,
    stash: &Path,
) -> std::io::Result<()> {
    let scheme = stream.scheme();
    let Some(mut request) = read_request(&mut stream, scheme)? else {
        return Ok(());
    };
    if request.path() == "/stash_responder"
        && request.headers.iter().any(|(name, value)| {
            name.eq_ignore_ascii_case("upgrade") && value.to_ascii_lowercase().contains("websocket")
        })
    {
        return websocket_responder(&mut stream, &request, stash);
    }
    // The report store waits for a timeout in real seconds. A test with a long
    // timeout that checks that no report arrives would otherwise wait 20 real
    // seconds, longer than the harness allows a file to wait. A short cap still
    // leaves reports that are already stored available at once.
    if request.path().ends_with("/reporting/resources/report.py")
        && let Some((before, rest)) = request.target.split_once("timeout=")
    {
        let digits: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
        if let Ok(seconds) = digits.parse::<u32>()
            && seconds > 5
        {
            let tail = &rest[digits.len()..];
            request.target = format!("{before}timeout=1{tail}");
        }
    }
    if std::env::var_os("ZIP_HARNESS_DEBUG").is_some() {
        // A case that times out often asks for a path the server answers with
        // a `404`: the request line names the path the page built, which the
        // document alone does not show.
        eprintln!(
            "request {} {}://{}{}",
            request.method, request.scheme, HOST, request.target
        );
    }
    match handlers::respond(root, &request, ports) {
        handlers::Reply::Bytes(reply) => {
            stream.write_all(&reply)?;
            stream.flush()
        }
        handlers::Reply::Handler(file) => {
            python::serve(&file, root, &request, stash, ports, stream)
        }
    }
}

/// Reads one request head and its body, or returns `None` when it is cut short.
fn read_request(stream: &mut impl Read, scheme: &'static str) -> std::io::Result<Option<Request>> {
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
        scheme,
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

/// A response body and its headers, as returned by a loopback fetch.
type BodyWithHeaders = (Vec<u8>, Vec<(String, String)>);

/// Fetches one HTTPS URL from the loopback server and returns its body and
/// response headers, trusting the CA certificate of the harness.
#[allow(deprecated)]
fn fetch_https_with_headers(
    url: &str,
    port: u16,
    ca_der: &[u8],
) -> Result<BodyWithHeaders, String> {
    let rest = url.strip_prefix("https://").unwrap_or(url);
    let (authority, path) = match rest.find('/') {
        Some(index) => (&rest[..index], &rest[index..]),
        None => (rest, "/"),
    };
    let mut roots = RootCertStore::empty();
    roots
        .add(CertificateDer::from(ca_der.to_vec()))
        .map_err(|error| format!("cannot trust the test root: {error}"))?;
    let provider = Arc::new(rustls::crypto::ring::default_provider());
    let config = ClientConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .map_err(|error| format!("cannot configure TLS: {error}"))?
        .with_root_certificates(roots)
        .with_no_client_auth();
    let address = SocketAddr::from(([127, 0, 0, 1], port));
    let tcp = TcpStream::connect_timeout(&address, Duration::from_secs(10))
        .map_err(|error| format!("cannot connect to the server: {error}"))?;
    tcp.set_read_timeout(Some(Duration::from_secs(30)))
        .map_err(|error| format!("cannot configure the client: {error}"))?;
    let name = ServerName::try_from(HOST.to_owned())
        .map_err(|error| format!("bad server name: {error}"))?;
    let connection = ClientConnection::new(Arc::new(config), name)
        .map_err(|error| format!("cannot start TLS: {error}"))?;
    let mut stream = StreamOwned::new(connection, tcp);
    let request = format!("GET {path} HTTP/1.1\r\nHost: {authority}\r\nConnection: close\r\n\r\n");
    stream
        .write_all(request.as_bytes())
        .map_err(|error| format!("cannot send the request: {error}"))?;
    let mut response = Vec::new();
    stream
        .read_to_end(&mut response)
        .map_err(|error| format!("cannot read the response: {error}"))?;
    parse_response(&response, path)
}

/// Splits one HTTP response into its body and field lines.
fn parse_response(response: &[u8], path: &str) -> Result<BodyWithHeaders, String> {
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
    let mut headers = Vec::new();
    for line in head.lines().skip(1) {
        if let Some((name, value)) = line.split_once(':') {
            headers.push((name.trim().to_owned(), value.trim_start().to_owned()));
        }
    }
    Ok((response[header_end + 4..].to_vec(), headers))
}

/// Answers one `/stash_responder` WebSocket: handshake, one echo message and
/// the matching stash action, as `websockets/handlers/stash_responder_wsh.py`.
fn websocket_responder(
    stream: &mut Connection,
    request: &Request,
    stash: &Path,
) -> std::io::Result<()> {
    let Some(key) = request
        .headers
        .iter()
        .find(|(name, _)| name.eq_ignore_ascii_case("sec-websocket-key"))
        .map(|(_, value)| value.trim().to_owned())
    else {
        return Ok(());
    };
    let accept = base64_encode(&sha1(
        format!("{key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11").as_bytes(),
    ));
    let handshake = format!(
        "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: {accept}\r\n\r\n"
    );
    stream.write_all(handshake.as_bytes())?;
    stream.flush()?;
    let mut header = [0u8; 2];
    stream.read_exact(&mut header)?;
    let mut length = u64::from(header[1] & 0x7f);
    if length == 126 {
        let mut extended = [0u8; 2];
        stream.read_exact(&mut extended)?;
        length = u64::from(u16::from_be_bytes(extended));
    } else if length == 127 {
        let mut extended = [0u8; 8];
        stream.read_exact(&mut extended)?;
        length = u64::from_be_bytes(extended);
    }
    let mut mask = [0u8; 4];
    if header[1] & 0x80 != 0 {
        stream.read_exact(&mut mask)?;
    }
    if length > 64 * 1024 {
        return Ok(());
    }
    let mut payload = vec![0u8; length as usize];
    stream.read_exact(&mut payload)?;
    if header[1] & 0x80 != 0 {
        for (index, value) in payload.iter_mut().enumerate() {
            *value ^= mask[index % 4];
        }
    }
    let message = String::from_utf8_lossy(&payload).into_owned();
    let query = request.query();
    let lookup = |name: &str| -> Option<String> {
        query.split('&').find_map(|part| {
            let (key, value) = part.split_once('=')?;
            if key == name {
                Some(percent_decode(&value.replace('+', " ")))
            } else {
                None
            }
        })
    };
    let key = lookup("key").unwrap_or_default();
    let path = lookup("path").unwrap_or_else(|| request.path().to_owned());
    let action = lookup("action").unwrap_or_default();
    let slot = stash.join(format!(
        "{:x}",
        Uint20(sha1(format!("{path}|{key}").as_bytes()))
    ));
    let mut result: Option<String> = None;
    let mut status = "success";
    if message == "echo" {
        match action.as_str() {
            "put" => {
                let value = lookup("value").unwrap_or_default();
                let _ = std::fs::write(&slot, pickle_string(&value));
            }
            "purge" => {
                result = std::fs::read(&slot)
                    .ok()
                    .and_then(|raw| unpickle_string(&raw));
                let _ = std::fs::remove_file(&slot);
            }
            "check-scheme" => {
                if request.scheme == "https" {
                    let _ = std::fs::write(&slot, pickle_string("upgraded"));
                }
            }
            "take" => {
                result = std::fs::read(&slot)
                    .ok()
                    .and_then(|raw| unpickle_string(&raw));
                let _ = std::fs::remove_file(&slot);
                if result.is_none() {
                    status = "allowed";
                } else {
                    status = "blocked";
                }
            }
            _ => {}
        }
    }
    let result_json = match result {
        Some(value) => format!("\"{value}\""),
        None => "null".to_owned(),
    };
    let body = format!("{{\"status\": \"{status}\", \"result\": {result_json}}}");
    let mut frame = vec![0x81u8];
    if body.len() < 126 {
        frame.push(body.len() as u8);
    } else {
        frame.push(126);
        frame.extend_from_slice(&(body.len() as u16).to_be_bytes());
    }
    frame.extend_from_slice(body.as_bytes());
    stream.write_all(&frame)?;
    stream.flush()?;
    Ok(())
}

/// Formats a 20-byte digest as lowercase hex, for the stash file name.
struct Uint20([u8; 20]);

impl std::fmt::LowerHex for Uint20 {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        for byte in self.0 {
            write!(formatter, "{byte:02x}")?;
        }
        Ok(())
    }
}

/// Encodes a byte string as a Python protocol 4 pickle of a `str`.
fn pickle_string(value: &str) -> Vec<u8> {
    let bytes = value.as_bytes();
    let mut body = Vec::new();
    if bytes.len() < 256 {
        body.push(0x8c);
        body.push(bytes.len() as u8);
    } else {
        body.push(0x58);
        body.extend_from_slice(&(bytes.len() as u32).to_le_bytes());
    }
    body.extend_from_slice(bytes);
    body.push(0x94);
    body.push(0x2e);
    let mut out = vec![0x80, 0x04, 0x95];
    out.extend_from_slice(&(body.len() as u64).to_le_bytes());
    out.extend_from_slice(&body);
    out
}

/// Decodes a Python protocol 4 pickle of a `str`.
fn unpickle_string(raw: &[u8]) -> Option<String> {
    let mut position = 0;
    if raw.starts_with(&[0x80, 0x04, 0x95]) {
        position = 11;
    } else if raw.starts_with(&[0x80, 0x04]) {
        position = 2;
    }
    match raw.get(position)? {
        0x8c => {
            let length = usize::from(*raw.get(position + 1)?);
            let start = position + 2;
            String::from_utf8(raw.get(start..start + length)?.to_vec()).ok()
        }
        0x58 => {
            let length =
                u32::from_le_bytes(raw.get(position + 1..position + 5)?.try_into().ok()?) as usize;
            let start = position + 5;
            String::from_utf8(raw.get(start..start + length)?.to_vec()).ok()
        }
        _ => Some(
            String::from_utf8_lossy(raw)
                .trim()
                .trim_matches(['\'', '"'])
                .to_owned(),
        ),
    }
}

/// Returns the SHA-1 digest of `data`.
fn sha1(data: &[u8]) -> [u8; 20] {
    let mut data = data.to_vec();
    let bit_length = (data.len() as u64) * 8;
    data.push(0x80);
    while data.len() % 64 != 56 {
        data.push(0);
    }
    data.extend_from_slice(&bit_length.to_be_bytes());
    let mut h: [u32; 5] = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
    for block in data.chunks_exact(64) {
        let mut w = [0u32; 80];
        for (index, word) in w.iter_mut().take(16).enumerate() {
            *word = u32::from_be_bytes([
                block[index * 4],
                block[index * 4 + 1],
                block[index * 4 + 2],
                block[index * 4 + 3],
            ]);
        }
        for index in 16..80 {
            w[index] = (w[index - 3] ^ w[index - 8] ^ w[index - 14] ^ w[index - 16]).rotate_left(1);
        }
        let (mut a, mut b, mut c, mut d, mut e) = (h[0], h[1], h[2], h[3], h[4]);
        for (index, word) in w.iter().enumerate() {
            let (f, k) = match index {
                0..=19 => ((b & c) | ((!b) & d), 0x5a827999),
                20..=39 => (b ^ c ^ d, 0x6ed9eba1),
                40..=59 => ((b & c) | (b & d) | (c & d), 0x8f1bbcdc),
                _ => (b ^ c ^ d, 0xca62c1d6),
            };
            let temp = a
                .rotate_left(5)
                .wrapping_add(f)
                .wrapping_add(e)
                .wrapping_add(k)
                .wrapping_add(*word);
            e = d;
            d = c;
            c = b.rotate_left(30);
            b = a;
            a = temp;
        }
        h[0] = h[0].wrapping_add(a);
        h[1] = h[1].wrapping_add(b);
        h[2] = h[2].wrapping_add(c);
        h[3] = h[3].wrapping_add(d);
        h[4] = h[4].wrapping_add(e);
    }
    let mut out = [0u8; 20];
    for (index, value) in h.iter().enumerate() {
        out[index * 4..index * 4 + 4].copy_from_slice(&value.to_be_bytes());
    }
    out
}

/// Encodes bytes with the standard base64 alphabet.
fn base64_encode(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::new();
    for chunk in bytes.chunks(3) {
        let b0 = u32::from(chunk[0]);
        let b1 = chunk.get(1).copied().map(u32::from).unwrap_or(0);
        let b2 = chunk.get(2).copied().map(u32::from).unwrap_or(0);
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 63) as usize] as char);
        out.push(TABLE[((triple >> 12) & 63) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((triple >> 6) & 63) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(triple & 63) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

/// Fetches one HTTP URL and returns its body and response headers.
fn fetch_with_headers(url: &str) -> Result<BodyWithHeaders, String> {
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
    parse_response(&response, path)
}
