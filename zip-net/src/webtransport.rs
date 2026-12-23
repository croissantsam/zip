//! The WebTransport over HTTP/3 client of `zip-net`.
//!
//! The client speaks the draft-02 WebTransport protocol that the WPT
//! `webtransport/` server implements: a QUIC connection with ALPN `h3`, one
//! HTTP/3 extended `CONNECT` request with `:protocol: webtransport`, QPACK
//! field sections with static table only, and WebTransport streams that open
//! with the `0x41` (bidirectional) or `0x54` (unidirectional) signal and the
//! session stream identifier.
//!
//! The page never blocks on the transport. [`Client::webtransport_connect`]
//! starts one session task on a shared runtime and returns a
//! [`WebTransportSession`] handle. The session task pushes events into a queue
//! that the host takes when its event loop turns. Commands go the other way
//! through a channel, so a page write streams into QUIC without blocking the
//! script thread.
//!
//! Capsules travel in HTTP/3 `DATA` frames on the `CONNECT` stream:
//! `CLOSE_WEBTRANSPORT_SESSION` (`0x2843`) carries a 32-bit code and a reason,
//! `WT_DRAIN_SESSION` (`0x78ae`) has an empty body. Datagrams carry the
//! quarter stream identifier of the session stream, then the payload (RFC
//! 9297).

use std::collections::HashMap;
use std::fmt;
use std::net::{SocketAddr, ToSocketAddrs};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use qpack::HeaderField;
use quinn::{Endpoint, RecvStream, SendStream, VarInt};
use rustls::ClientConfig as RustlsConfig;
use tokio::io::{AsyncRead, AsyncReadExt};
use tokio::runtime::Runtime;
use tokio::sync::mpsc;

use crate::{Client, Url};

/// HTTP/3 frame types used by this client.
const FRAME_DATA: u64 = 0x00;
const FRAME_HEADERS: u64 = 0x01;
const FRAME_SETTINGS: u64 = 0x04;
/// HTTP/3 unidirectional stream types.
const STREAM_CONTROL: u64 = 0x00;
const STREAM_QPACK_ENCODER: u64 = 0x02;
const STREAM_QPACK_DECODER: u64 = 0x03;
/// WebTransport stream signals.
const STREAM_WEBTRANSPORT: u64 = 0x54;
const FRAME_WEBTRANSPORT_STREAM: u64 = 0x41;
/// Capsule types.
const CAPSULE_CLOSE: u64 = 0x2843;
const CAPSULE_DRAIN: u64 = 0x78ae;
/// HTTP/3 settings.
const SETTING_CONNECT_PROTOCOL: u64 = 0x08;
const SETTING_H3_DATAGRAM: u64 = 0x33;
const SETTING_ENABLE_WEBTRANSPORT: u64 = 0x2b603742;
const SETTING_MAX_SESSIONS: u64 = 0xc671706a;
/// The largest HTTP/3 frame this client buffers.
const MAX_FRAME: usize = 16 * 1024 * 1024;
/// The first identifier of a server-initiated WebTransport stream.
const INCOMING_ID_BASE: u32 = 0x4000_0000;

/// Options of one WebTransport session.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct WebTransportOptions {
    /// Subprotocols the page offers, in `wt-available-protocols` order.
    pub protocols: Vec<String>,
    /// The `Origin` header value of the page that opens the session.
    pub origin: String,
    /// SHA-256 digests of accepted server certificates, when the page pins
    /// them instead of trusting a root.
    pub server_certificate_hashes: Vec<Vec<u8>>,
    /// Extra request headers the page gave, lowercased names.
    pub headers: Vec<(String, String)>,
    /// Anticipated concurrent incoming bidirectional streams, when set.
    pub anticipated_bidi: Option<u32>,
    /// Anticipated concurrent incoming unidirectional streams, when set.
    pub anticipated_uni: Option<u32>,
}

/// Why a session could not start.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum WebTransportError {
    /// The URL does not parse.
    InvalidUrl(String),
    /// The URL scheme or host is not usable for WebTransport.
    UnsupportedUrl,
    /// The host gave no TLS configuration.
    Unavailable,
    /// The connection or handshake failed.
    Connect(String),
}

impl fmt::Display for WebTransportError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidUrl(reason) => write!(formatter, "the URL is not valid: {reason}"),
            Self::UnsupportedUrl => formatter.write_str("the URL is not a WebTransport URL"),
            Self::Unavailable => formatter.write_str("the host gave no TLS configuration"),
            Self::Connect(reason) => write!(formatter, "the session failed to connect: {reason}"),
        }
    }
}

impl std::error::Error for WebTransportError {}

/// One event the session task reports to its host.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum WebTransportEvent {
    /// The extended `CONNECT` succeeded.
    Ready {
        /// The HTTP/3 status code.
        status: u16,
        /// The negotiated subprotocol, or the empty string.
        protocol: String,
        /// The response headers, including pseudo-headers.
        headers: Vec<(String, String)>,
        /// The largest datagram payload the page may send on this session.
        max_datagram_size: u32,
    },
    /// Answers one `exportKeyingMaterial` request.
    KeyingMaterial {
        /// The page identifier of the request.
        request: u32,
        /// The exported bytes, empty when `error` is set.
        data: Vec<u8>,
        /// Why the TLS exporter failed, when it did.
        error: Option<String>,
    },
    /// The server answered the handshake with a non-2xx status.
    ConnectFailed {
        /// The HTTP/3 status code.
        status: u16,
        /// The response headers.
        headers: Vec<(String, String)>,
    },
    /// The connection failed before the handshake finished.
    ConnectError(String),
    /// The server opened a WebTransport stream.
    Stream {
        /// Local identifier of the stream.
        id: u32,
        /// Whether the page can read it.
        readable: bool,
        /// Whether the page can write it.
        writable: bool,
    },
    /// Answers one request to open a local stream.
    StreamOpened {
        /// Local identifier of the stream.
        id: u32,
        /// Why the stream could not be opened, when it failed.
        error: Option<String>,
    },
    /// Data arrived on a WebTransport stream.
    Data {
        /// Local identifier of the stream.
        id: u32,
        /// The bytes that arrived.
        data: Vec<u8>,
    },
    /// The peer ended the receive side of a stream.
    Finish {
        /// Local identifier of the stream.
        id: u32,
    },
    /// The peer reset a stream.
    Reset {
        /// Local identifier of the stream.
        id: u32,
        /// The WebTransport error code, when the reset carried one.
        error_code: Option<u32>,
    },
    /// The peer stopped the send side of a stream.
    StopSending {
        /// Local identifier of the stream.
        id: u32,
        /// The WebTransport error code.
        error_code: u32,
    },
    /// One datagram arrived.
    Datagram(Vec<u8>),
    /// The server asked the session to drain.
    Draining,
    /// The session closed with a code and a reason, locally or by the peer.
    Closed {
        /// The close code, when the close carried one.
        code: Option<u32>,
        /// The close reason.
        reason: String,
    },
    /// The connection failed or was lost abruptly.
    Error(String),
}

/// One command from the host to the session task.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum WebTransportCommand {
    /// Opens a bidirectional stream with the given local identifier.
    OpenBidi(u32),
    /// Opens a unidirectional stream with the given local identifier.
    OpenUni(u32),
    /// Writes bytes to a stream.
    Write {
        /// Local identifier of the stream.
        id: u32,
        /// The bytes to write.
        data: Vec<u8>,
    },
    /// Ends the send side of a stream.
    Finish(u32),
    /// Resets the send side of a stream with a WebTransport error code.
    Reset {
        /// Local identifier of the stream.
        id: u32,
        /// The WebTransport error code.
        code: u32,
    },
    /// Stops the receive side of a stream with a WebTransport error code.
    Stop {
        /// Local identifier of the stream.
        id: u32,
        /// The WebTransport error code.
        code: u32,
    },
    /// Sends one datagram.
    Datagram(Vec<u8>),
    /// Exports keying material from the TLS session.
    ExportKeyingMaterial {
        /// The page identifier of the request.
        request: u32,
        /// The exporter label.
        label: Vec<u8>,
        /// The exporter context.
        context: Vec<u8>,
        /// The number of bytes to export.
        length: u32,
    },
    /// Closes the session with a code and a reason.
    Close {
        /// The close code.
        code: u32,
        /// The close reason text.
        reason: String,
    },
}

/// A running WebTransport session, viewed from the host.
pub struct WebTransportSession {
    commands: mpsc::UnboundedSender<WebTransportCommand>,
    events: Arc<Mutex<Vec<WebTransportEvent>>>,
}

impl WebTransportSession {
    /// Sends one command to the session task.
    ///
    /// Returns `false` when the session task already stopped.
    pub fn send(&self, command: WebTransportCommand) -> bool {
        self.commands.send(command).is_ok()
    }

    /// Takes every event that arrived since the last call.
    #[must_use]
    pub fn take_events(&self) -> Vec<WebTransportEvent> {
        self.events
            .lock()
            .map(|mut events| std::mem::take(&mut *events))
            .unwrap_or_default()
    }
}

impl fmt::Debug for WebTransportSession {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("WebTransportSession")
            .finish_non_exhaustive()
    }
}

/// The shared runtime for every session of the process.
fn runtime() -> Result<&'static Runtime, WebTransportError> {
    static RUNTIME: OnceLock<Result<Runtime, String>> = OnceLock::new();
    let runtime = RUNTIME.get_or_init(|| {
        tokio::runtime::Builder::new_multi_thread()
            .worker_threads(2)
            .thread_name("zip-webtransport")
            .enable_all()
            .build()
            .map_err(|error| error.to_string())
    });
    match runtime {
        Ok(runtime) => Ok(runtime),
        Err(error) => Err(WebTransportError::Connect(error.clone())),
    }
}

impl Client {
    /// Opens one WebTransport session to `url`.
    ///
    /// The session starts on the shared runtime and reports its handshake and
    /// later traffic through [`WebTransportSession::take_events`].
    ///
    /// # Errors
    ///
    /// Returns [`WebTransportError`] when the URL is invalid or unsupported,
    /// the host has no TLS configuration, the host name does not resolve, or
    /// the shared runtime cannot start.
    pub fn webtransport_connect(
        &self,
        url: &str,
        options: &WebTransportOptions,
    ) -> Result<WebTransportSession, WebTransportError> {
        let parsed =
            Url::parse(url).map_err(|error| WebTransportError::InvalidUrl(error.to_string()))?;
        if !options.server_certificate_hashes.is_empty() {
            // Certificate pinning is not wired to the QUIC verifier yet.
            return Err(WebTransportError::Connect(
                "server certificate hashes are not supported".to_owned(),
            ));
        }
        let (tls, address, server_name) = self.webtransport_target(&parsed)?;
        let (commands, receiver) = mpsc::unbounded_channel();
        let events = Arc::new(Mutex::new(Vec::new()));
        let runtime = runtime()?;
        let task_events = Arc::clone(&events);
        let options = options.clone();
        runtime.spawn(async move {
            run_session(
                tls,
                address,
                server_name,
                parsed,
                options,
                task_events,
                receiver,
            )
            .await;
        });
        Ok(WebTransportSession { commands, events })
    }

    /// Resolves the TLS configuration, loopback address and server name of a
    /// WebTransport URL.
    fn webtransport_target(
        &self,
        url: &Url,
    ) -> Result<(Arc<RustlsConfig>, SocketAddr, String), WebTransportError> {
        if url.scheme() != "https" {
            return Err(WebTransportError::UnsupportedUrl);
        }
        let Some(host) = url.host() else {
            return Err(WebTransportError::UnsupportedUrl);
        };
        let port = url.port().unwrap_or(443);
        let tls = self
            .tls_configuration()
            .ok_or(WebTransportError::Unavailable)?;
        let address = self.mapped_address(host, port).or_else(|| {
            (host, port)
                .to_socket_addrs()
                .ok()
                .and_then(|mut addresses| addresses.next())
        });
        let Some(address) = address else {
            return Err(WebTransportError::Connect(format!(
                "cannot resolve {host}:{port}"
            )));
        };
        Ok((tls, address, host.to_owned()))
    }
}

/// Encodes a QUIC variable-length integer.
fn put_varint(out: &mut Vec<u8>, value: u64) {
    if value < (1 << 6) {
        out.push(value as u8);
    } else if value < (1 << 14) {
        out.push(0x40 | (value >> 8) as u8);
        out.push(value as u8);
    } else if value < (1 << 30) {
        out.push(0x80 | (value >> 24) as u8);
        out.push((value >> 16) as u8);
        out.push((value >> 8) as u8);
        out.push(value as u8);
    } else {
        out.push(0xc0 | (value >> 56) as u8);
        out.push((value >> 48) as u8);
        out.push((value >> 40) as u8);
        out.push((value >> 32) as u8);
        out.push((value >> 24) as u8);
        out.push((value >> 16) as u8);
        out.push((value >> 8) as u8);
        out.push(value as u8);
    }
}

/// Returns the number of bytes a QUIC variable-length integer takes.
fn varint_len(value: u64) -> usize {
    if value < (1 << 6) {
        1
    } else if value < (1 << 14) {
        2
    } else if value < (1 << 30) {
        4
    } else {
        8
    }
}

/// Decodes one QUIC variable-length integer from a slice.
fn read_varint_slice(data: &[u8]) -> Option<(u64, usize)> {
    let first = *data.first()?;
    let rest = match first >> 6 {
        0 => 0,
        1 => 1,
        2 => 3,
        _ => 7,
    };
    if data.len() < 1 + rest {
        return None;
    }
    let mut value = u64::from(first & 0x3f);
    for &byte in &data[1..=rest] {
        value = (value << 8) | u64::from(byte);
    }
    Some((value, 1 + rest))
}

/// Reads one QUIC variable-length integer from an async stream.
///
/// Returns `None` on a clean end of stream before the first byte.
async fn read_varint<R: AsyncRead + Unpin>(reader: &mut R) -> std::io::Result<Option<u64>> {
    let mut first = [0u8; 1];
    if reader.read(&mut first).await? == 0 {
        return Ok(None);
    }
    let byte = first[0];
    let rest = match byte >> 6 {
        0 => 0,
        1 => 1,
        2 => 3,
        _ => 7,
    };
    let mut value = u64::from(byte & 0x3f);
    if rest > 0 {
        let mut tail = [0u8; 7];
        reader.read_exact(&mut tail[..rest]).await?;
        for &byte in &tail[..rest] {
            value = (value << 8) | u64::from(byte);
        }
    }
    Ok(Some(value))
}

/// Builds one HTTP/3 frame.
fn encode_frame(kind: u64, payload: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(payload.len() + 8);
    put_varint(&mut out, kind);
    put_varint(&mut out, payload.len() as u64);
    out.extend_from_slice(payload);
    out
}

/// Encodes a QPACK field section with the static table only.
fn encode_headers(fields: &[(&str, &str)]) -> Result<Vec<u8>, String> {
    let list: Vec<HeaderField> = fields
        .iter()
        .map(|(name, value)| HeaderField::new(*name, *value))
        .collect();
    let mut block = Vec::new();
    qpack::encode_stateless(&mut block, list).map_err(|error| error.to_string())?;
    Ok(block)
}

/// Decodes a QPACK field section with the static table only.
fn decode_headers(payload: &[u8]) -> Result<Vec<(String, String)>, String> {
    let mut slice = payload;
    let decoded =
        qpack::decode_stateless(&mut slice, 1 << 20).map_err(|error| error.to_string())?;
    Ok(decoded
        .fields
        .into_iter()
        .map(|field| {
            (
                String::from_utf8_lossy(&field.name).into_owned(),
                String::from_utf8_lossy(&field.value).into_owned(),
            )
        })
        .collect())
}

/// Encodes the HTTP/3 SETTINGS frame payload.
fn encode_settings(settings: &[(u64, u64)]) -> Vec<u8> {
    let mut out = Vec::new();
    for &(id, value) in settings {
        put_varint(&mut out, id);
        put_varint(&mut out, value);
    }
    out
}

/// Encodes a structured-field list of strings for `wt-available-protocols`.
fn encode_protocols(protocols: &[String]) -> String {
    protocols
        .iter()
        .map(|protocol| {
            let mut out = String::with_capacity(protocol.len() + 2);
            out.push('"');
            for character in protocol.chars() {
                if character == '"' || character == '\\' {
                    out.push('\\');
                }
                out.push(character);
            }
            out.push('"');
            out
        })
        .collect::<Vec<_>>()
        .join(", ")
}

/// Reads the first header value with the given name.
fn header_value<'a>(headers: &'a [(String, String)], name: &str) -> Option<&'a str> {
    headers
        .iter()
        .find(|(header, _)| header.eq_ignore_ascii_case(name))
        .map(|(_, value)| value.as_str())
}

/// Picks the negotiated subprotocol from `wt-protocol`, when the page offered it.
fn negotiate_protocol(offered: &[String], header: Option<&str>) -> String {
    let Some(header) = header else {
        return String::new();
    };
    let first = header.split(';').next().unwrap_or("").trim();
    let Some(quoted) = first
        .strip_prefix('"')
        .and_then(|value| value.strip_suffix('"'))
    else {
        return String::new();
    };
    let mut protocol = String::with_capacity(quoted.len());
    let mut escaped = false;
    for character in quoted.chars() {
        if escaped {
            protocol.push(character);
            escaped = false;
        } else if character == '\\' {
            escaped = true;
        } else {
            protocol.push(character);
        }
    }
    if offered.contains(&protocol) {
        protocol
    } else {
        String::new()
    }
}

/// Pushes one event into the queue of the host.
fn emit(events: &Arc<Mutex<Vec<WebTransportEvent>>>, event: WebTransportEvent) {
    if let Ok(mut queue) = events.lock() {
        queue.push(event);
    }
}

/// The messages the tasks of one session send back to its main loop.
enum WorkerMsg {
    IncomingBi {
        id: u32,
        send: SendStream,
        recv: RecvStream,
    },
    IncomingUni {
        id: u32,
        recv: RecvStream,
    },
    Data {
        id: u32,
        data: Vec<u8>,
    },
    RecvEnd {
        id: u32,
        error: Option<u32>,
    },
    StopSending {
        id: u32,
        error_code: u32,
    },
    CapsuleClose {
        code: u32,
        reason: String,
    },
    CapsuleDrain,
    Datagram(Vec<u8>),
    SessionEnd,
    ConnectionClosed(Option<String>),
}

/// An operation for the writer task of one stream.
enum SendOp {
    Write(Vec<u8>),
    Finish,
    Reset(u64),
}

/// An operation for the reader task of one stream.
enum RecvOp {
    Stop(u32),
}

/// The writer and reader channels of one local stream.
#[derive(Default)]
struct StreamHandles {
    writer: Option<mpsc::UnboundedSender<SendOp>>,
    reader: Option<mpsc::UnboundedSender<RecvOp>>,
}

/// Maps a WebTransport error code to the HTTP/3 application error code of
/// the WPT server: `0x52e4a40fa8db` plus a carry every 30 codes.
fn webtransport_http_code(code: u32) -> u64 {
    const FIRST: u64 = 0x52e4_a40f_a8db;
    FIRST + u64::from(code) + u64::from(code / 30)
}

/// Maps an HTTP/3 application error code back to the WebTransport code.
///
/// The WPT server adds `0x52e4a40fa8db` and a carry every 30 codes, so the
/// inverse removes the carry again.
fn webtransport_code(http: u64) -> u32 {
    const FIRST: u64 = 0x52e4_a40f_a8db;
    if http >= FIRST {
        let offset = http - FIRST;
        (offset - offset / 31) as u32
    } else {
        http as u32
    }
}

/// The task of one session: connect, handshake, then serve commands and events.
async fn run_session(
    tls: Arc<RustlsConfig>,
    address: SocketAddr,
    server_name: String,
    url: Url,
    options: WebTransportOptions,
    events: Arc<Mutex<Vec<WebTransportEvent>>>,
    mut commands: mpsc::UnboundedReceiver<WebTransportCommand>,
) {
    let mut tls = (*tls).clone();
    tls.alpn_protocols = vec![b"h3".to_vec()];
    let crypto = match quinn::crypto::rustls::QuicClientConfig::try_from(tls) {
        Ok(crypto) => crypto,
        Err(error) => {
            emit(&events, WebTransportEvent::ConnectError(error.to_string()));
            return;
        }
    };
    let mut config = quinn::ClientConfig::new(Arc::new(crypto));
    let mut transport = quinn::TransportConfig::default();
    if let Ok(idle) = Duration::from_secs(30).try_into() {
        transport.max_idle_timeout(Some(idle));
    }
    transport.datagram_receive_buffer_size(Some(1 << 20));
    transport.datagram_send_buffer_size(1 << 20);
    if let Some(limit) = options.anticipated_bidi
        && limit > 100
    {
        transport.max_concurrent_bidi_streams(VarInt::from_u32(limit));
    }
    if let Some(limit) = options.anticipated_uni
        && limit > 100
    {
        transport.max_concurrent_uni_streams(VarInt::from_u32(limit));
    }
    config.transport_config(Arc::new(transport));
    let endpoint = match Endpoint::client(SocketAddr::from(([0, 0, 0, 0], 0))) {
        Ok(endpoint) => endpoint,
        Err(error) => {
            emit(&events, WebTransportEvent::ConnectError(error.to_string()));
            return;
        }
    };
    let connecting = match endpoint.connect_with(config, address, &server_name) {
        Ok(connecting) => connecting,
        Err(error) => {
            emit(&events, WebTransportEvent::ConnectError(error.to_string()));
            return;
        }
    };
    let connection = match tokio::time::timeout(Duration::from_secs(10), connecting).await {
        Ok(Ok(connection)) => connection,
        Ok(Err(error)) => {
            emit(&events, WebTransportEvent::ConnectError(error.to_string()));
            return;
        }
        Err(_) => {
            emit(
                &events,
                WebTransportEvent::ConnectError("the connection timed out".to_owned()),
            );
            return;
        }
    };
    serve(connection, url, options, events, &mut commands).await;
}

/// Runs the HTTP/3 handshake and then the event loop of one session.
async fn serve(
    connection: quinn::Connection,
    url: Url,
    options: WebTransportOptions,
    events: Arc<Mutex<Vec<WebTransportEvent>>>,
    commands: &mut mpsc::UnboundedReceiver<WebTransportCommand>,
) {
    let control = match open_control(&connection).await {
        Ok(streams) => streams,
        Err(error) => {
            emit(&events, WebTransportEvent::ConnectError(error));
            return;
        }
    };
    let (mut connect_send, mut connect_recv) = match connection.open_bi().await {
        Ok(streams) => streams,
        Err(error) => {
            emit(&events, WebTransportEvent::ConnectError(error.to_string()));
            return;
        }
    };
    let session_stream = u64::from(connect_send.id());
    let mut path = url.path().to_owned();
    if let Some(query) = url.query() {
        path.push('?');
        path.push_str(query);
    }
    let host = url.host().unwrap_or_default().to_owned();
    let port = url.port().unwrap_or(443);
    let authority = format!("{host}:{port}");
    let mut fields = vec![
        (":method", "CONNECT".to_owned()),
        (":protocol", "webtransport".to_owned()),
        (":scheme", "https".to_owned()),
        (":path", path),
        (":authority", authority),
        ("origin", options.origin.clone()),
    ];
    if !options.protocols.is_empty() {
        fields.push((
            "wt-available-protocols",
            encode_protocols(&options.protocols),
        ));
    }
    for (name, value) in &options.headers {
        fields.push((name.as_str(), value.clone()));
    }
    let borrowed: Vec<(&str, &str)> = fields
        .iter()
        .map(|(name, value)| (*name, value.as_str()))
        .collect();
    let block = match encode_headers(&borrowed) {
        Ok(block) => block,
        Err(error) => {
            emit(&events, WebTransportEvent::ConnectError(error));
            return;
        }
    };
    if let Err(error) = connect_send
        .write_all(&encode_frame(FRAME_HEADERS, &block))
        .await
    {
        emit(&events, WebTransportEvent::ConnectError(error.to_string()));
        return;
    }
    let response = match read_response_headers(&mut connect_recv).await {
        Ok(headers) => headers,
        Err(error) => {
            emit(&events, WebTransportEvent::ConnectError(error));
            return;
        }
    };
    let status: u16 = header_value(&response, ":status")
        .and_then(|value| value.parse().ok())
        .unwrap_or(0);
    if !(200..=299).contains(&status) {
        emit(
            &events,
            WebTransportEvent::ConnectFailed {
                status,
                headers: response,
            },
        );
        connection.close(VarInt::from_u32(0), b"");
        return;
    }
    let protocol = negotiate_protocol(&options.protocols, header_value(&response, "wt-protocol"));
    // The datagram on the wire carries the quarter stream identifier before
    // the page payload, so the page limit is the transport limit minus that
    // prefix.
    let prefix = varint_len(session_stream / 4);
    let max_datagram_size = connection.max_datagram_size().map_or(0, |size| {
        size.saturating_sub(prefix).min(usize::from(u16::MAX)) as u32
    });
    emit(
        &events,
        WebTransportEvent::Ready {
            status,
            protocol,
            headers: response,
            max_datagram_size,
        },
    );

    let (worker_tx, mut worker_rx) = mpsc::unbounded_channel();
    let incoming = Arc::new(AtomicU32::new(INCOMING_ID_BASE));
    spawn_accept_bi(
        connection.clone(),
        session_stream,
        Arc::clone(&incoming),
        worker_tx.clone(),
    );
    spawn_accept_uni(
        connection.clone(),
        session_stream,
        incoming,
        worker_tx.clone(),
    );
    spawn_datagrams(connection.clone(), session_stream, worker_tx.clone());
    spawn_session_reader(connect_recv, worker_tx.clone());
    {
        let connection = connection.clone();
        let tx = worker_tx.clone();
        tokio::spawn(async move {
            let reason = connection.closed().await.to_string();
            let _ = tx.send(WorkerMsg::ConnectionClosed(Some(reason)));
        });
    }

    let mut streams: HashMap<u32, StreamHandles> = HashMap::new();
    let mut closed = false;
    let mut close_sent: Option<(u32, String)> = None;
    loop {
        enum Step {
            Command(Option<WebTransportCommand>),
            Message(Option<WorkerMsg>),
        }
        let step = tokio::select! {
            command = commands.recv() => Step::Command(command),
            message = worker_rx.recv() => Step::Message(message),
        };
        let command = match step {
            Step::Command(None) | Step::Message(None) => break,
            Step::Command(Some(command)) => command,
            Step::Message(Some(message)) => {
                match message {
                    WorkerMsg::IncomingBi { id, send, recv } => {
                        let writer = spawn_writer(send, 0, worker_tx.clone());
                        let reader = spawn_reader(recv, id, worker_tx.clone());
                        streams.insert(
                            id,
                            StreamHandles {
                                writer: Some(writer),
                                reader: Some(reader),
                            },
                        );
                        emit(
                            &events,
                            WebTransportEvent::Stream {
                                id,
                                readable: true,
                                writable: true,
                            },
                        );
                    }
                    WorkerMsg::IncomingUni { id, recv } => {
                        let reader = spawn_reader(recv, id, worker_tx.clone());
                        streams.insert(
                            id,
                            StreamHandles {
                                writer: None,
                                reader: Some(reader),
                            },
                        );
                        emit(
                            &events,
                            WebTransportEvent::Stream {
                                id,
                                readable: true,
                                writable: false,
                            },
                        );
                    }
                    WorkerMsg::Data { id, data } => {
                        emit(&events, WebTransportEvent::Data { id, data })
                    }
                    WorkerMsg::RecvEnd { id, error } => match error {
                        Some(code) => emit(
                            &events,
                            WebTransportEvent::Reset {
                                id,
                                error_code: Some(code),
                            },
                        ),
                        None => emit(&events, WebTransportEvent::Finish { id }),
                    },
                    WorkerMsg::StopSending { id, error_code } => {
                        emit(&events, WebTransportEvent::StopSending { id, error_code })
                    }
                    WorkerMsg::CapsuleClose { code, reason } => {
                        if !closed {
                            emit(
                                &events,
                                WebTransportEvent::Closed {
                                    code: Some(code),
                                    reason,
                                },
                            );
                            closed = true;
                        }
                    }
                    WorkerMsg::CapsuleDrain => emit(&events, WebTransportEvent::Draining),
                    WorkerMsg::Datagram(data) => emit(&events, WebTransportEvent::Datagram(data)),
                    WorkerMsg::SessionEnd => {
                        // The session stream ends on a clean close, either
                        // after a close capsule of the peer or with a bare FIN
                        // while the connection stays open. When the connection
                        // itself is already closing, the end is abrupt.
                        if !closed {
                            if let Some((code, reason)) = close_sent.clone() {
                                emit(
                                    &events,
                                    WebTransportEvent::Closed {
                                        code: Some(code),
                                        reason,
                                    },
                                );
                            } else if let Some(error) = connection.close_reason() {
                                emit(&events, WebTransportEvent::Error(error.to_string()));
                                emit(
                                    &events,
                                    WebTransportEvent::Closed {
                                        code: None,
                                        reason: String::new(),
                                    },
                                );
                            } else {
                                emit(
                                    &events,
                                    WebTransportEvent::Closed {
                                        code: None,
                                        reason: String::new(),
                                    },
                                );
                            }
                            closed = true;
                        }
                    }
                    WorkerMsg::ConnectionClosed(reason) => {
                        if !closed {
                            if let Some((code, close_reason)) = close_sent.clone() {
                                emit(
                                    &events,
                                    WebTransportEvent::Closed {
                                        code: Some(code),
                                        reason: close_reason,
                                    },
                                );
                            } else {
                                emit(
                                    &events,
                                    WebTransportEvent::Error(reason.unwrap_or_default()),
                                );
                                emit(
                                    &events,
                                    WebTransportEvent::Closed {
                                        code: None,
                                        reason: String::new(),
                                    },
                                );
                            }
                        }
                        break;
                    }
                }
                continue;
            }
        };
        match command {
            WebTransportCommand::OpenBidi(id) => {
                if closed {
                    emit(
                        &events,
                        WebTransportEvent::StreamOpened {
                            id,
                            error: Some(String::from("the session is closed")),
                        },
                    );
                    continue;
                }
                match connection.open_bi().await {
                    Ok((mut send, recv)) => {
                        let mut prefix = Vec::new();
                        put_varint(&mut prefix, FRAME_WEBTRANSPORT_STREAM);
                        put_varint(&mut prefix, session_stream);
                        if send.write_all(&prefix).await.is_ok() {
                            let writer = spawn_writer(send, id, worker_tx.clone());
                            let reader = spawn_reader(recv, id, worker_tx.clone());
                            streams.insert(
                                id,
                                StreamHandles {
                                    writer: Some(writer),
                                    reader: Some(reader),
                                },
                            );
                            emit(&events, WebTransportEvent::StreamOpened { id, error: None });
                        } else {
                            emit(
                                &events,
                                WebTransportEvent::StreamOpened {
                                    id,
                                    error: Some(String::from("the stream could not be opened")),
                                },
                            );
                        }
                    }
                    Err(error) => emit(
                        &events,
                        WebTransportEvent::StreamOpened {
                            id,
                            error: Some(error.to_string()),
                        },
                    ),
                }
            }
            WebTransportCommand::OpenUni(id) => {
                if closed {
                    emit(
                        &events,
                        WebTransportEvent::StreamOpened {
                            id,
                            error: Some(String::from("the session is closed")),
                        },
                    );
                    continue;
                }
                match connection.open_uni().await {
                    Ok(mut send) => {
                        let mut prefix = Vec::new();
                        put_varint(&mut prefix, STREAM_WEBTRANSPORT);
                        put_varint(&mut prefix, session_stream);
                        if send.write_all(&prefix).await.is_ok() {
                            let writer = spawn_writer(send, id, worker_tx.clone());
                            streams.insert(
                                id,
                                StreamHandles {
                                    writer: Some(writer),
                                    reader: None,
                                },
                            );
                            emit(&events, WebTransportEvent::StreamOpened { id, error: None });
                        } else {
                            emit(
                                &events,
                                WebTransportEvent::StreamOpened {
                                    id,
                                    error: Some(String::from("the stream could not be opened")),
                                },
                            );
                        }
                    }
                    Err(error) => emit(
                        &events,
                        WebTransportEvent::StreamOpened {
                            id,
                            error: Some(error.to_string()),
                        },
                    ),
                }
            }
            WebTransportCommand::Write { id, data } => {
                if let Some(writer) = streams.get(&id).and_then(|handles| handles.writer.as_ref()) {
                    let _ = writer.send(SendOp::Write(data));
                }
            }
            WebTransportCommand::Finish(id) => {
                if let Some(writer) = streams.get(&id).and_then(|handles| handles.writer.as_ref()) {
                    let _ = writer.send(SendOp::Finish);
                }
            }
            WebTransportCommand::Reset { id, code } => {
                if let Some(mut handles) = streams.remove(&id) {
                    if let Some(writer) = handles.writer.take() {
                        let _ = writer.send(SendOp::Reset(webtransport_http_code(code)));
                    }
                    if let Some(reader) = handles.reader.take() {
                        streams.insert(
                            id,
                            StreamHandles {
                                writer: None,
                                reader: Some(reader),
                            },
                        );
                    }
                }
            }
            WebTransportCommand::Stop { id, code } => {
                if let Some(reader) = streams.get(&id).and_then(|handles| handles.reader.as_ref()) {
                    let _ = reader.send(RecvOp::Stop(code));
                }
            }
            WebTransportCommand::Datagram(data) => {
                let mut payload = Vec::with_capacity(data.len() + 8);
                put_varint(&mut payload, session_stream / 4);
                payload.extend_from_slice(&data);
                let _ = connection.send_datagram(payload.into());
            }
            WebTransportCommand::ExportKeyingMaterial {
                request,
                label,
                context,
                length,
            } => {
                let mut output = vec![0u8; length as usize];
                match connection.export_keying_material(&mut output, &label, &context) {
                    Ok(()) => emit(
                        &events,
                        WebTransportEvent::KeyingMaterial {
                            request,
                            data: output,
                            error: None,
                        },
                    ),
                    Err(_) => emit(
                        &events,
                        WebTransportEvent::KeyingMaterial {
                            request,
                            data: Vec::new(),
                            error: Some(String::from("TLS exporter failed")),
                        },
                    ),
                }
            }
            WebTransportCommand::Close { code, reason } => {
                if close_sent.is_none() {
                    let mut capsule = Vec::new();
                    put_varint(&mut capsule, CAPSULE_CLOSE);
                    put_varint(&mut capsule, (4 + reason.len()) as u64);
                    capsule.extend_from_slice(&code.to_be_bytes());
                    capsule.extend_from_slice(reason.as_bytes());
                    let _ = connect_send
                        .write_all(&encode_frame(FRAME_DATA, &capsule))
                        .await;
                    let _ = connect_send.finish();
                    close_sent = Some((code, reason));
                    emit(
                        &events,
                        WebTransportEvent::Closed {
                            code: Some(code),
                            reason: String::new(),
                        },
                    );
                    closed = true;
                    // Keep the session open briefly so the peer can answer the
                    // close capsule before the connection ends.
                    let connection = connection.clone();
                    tokio::spawn(async move {
                        tokio::time::sleep(Duration::from_millis(100)).await;
                        connection.close(VarInt::from_u32(0), b"");
                    });
                }
            }
        }
    }
    let _ = control.0;
    let _ = control.1;
}

/// Opens the control, QPACK encoder and QPACK decoder streams.
async fn open_control(
    connection: &quinn::Connection,
) -> Result<(SendStream, SendStream, SendStream), String> {
    let mut control = connection.open_uni().await.map_err(|e| e.to_string())?;
    control
        .write_all(&[STREAM_CONTROL as u8])
        .await
        .map_err(|e| e.to_string())?;
    let settings = encode_settings(&[
        (SETTING_CONNECT_PROTOCOL, 1),
        (SETTING_H3_DATAGRAM, 1),
        (SETTING_ENABLE_WEBTRANSPORT, 1),
        (SETTING_MAX_SESSIONS, 1),
    ]);
    control
        .write_all(&encode_frame(FRAME_SETTINGS, &settings))
        .await
        .map_err(|e| e.to_string())?;
    let mut encoder = connection.open_uni().await.map_err(|e| e.to_string())?;
    encoder
        .write_all(&[STREAM_QPACK_ENCODER as u8])
        .await
        .map_err(|e| e.to_string())?;
    let mut decoder = connection.open_uni().await.map_err(|e| e.to_string())?;
    decoder
        .write_all(&[STREAM_QPACK_DECODER as u8])
        .await
        .map_err(|e| e.to_string())?;
    Ok((control, encoder, decoder))
}

/// Reads the HEADERS frame of the extended `CONNECT` response.
async fn read_response_headers(recv: &mut RecvStream) -> Result<Vec<(String, String)>, String> {
    loop {
        let Some(kind) = read_varint(recv).await.map_err(|error| error.to_string())? else {
            return Err("the server closed the session stream".to_owned());
        };
        let Some(length) = read_varint(recv).await.map_err(|error| error.to_string())? else {
            return Err("the response headers are truncated".to_owned());
        };
        let length = usize::try_from(length).map_err(|_| "the frame is too large".to_owned())?;
        if length > MAX_FRAME {
            return Err("the response headers are too large".to_owned());
        }
        let mut payload = vec![0u8; length];
        recv.read_exact(&mut payload)
            .await
            .map_err(|error| error.to_string())?;
        if kind == FRAME_HEADERS {
            return decode_headers(&payload);
        }
    }
}

/// Spawns the task that accepts server-initiated bidirectional streams.
fn spawn_accept_bi(
    connection: quinn::Connection,
    session_stream: u64,
    incoming: Arc<AtomicU32>,
    tx: mpsc::UnboundedSender<WorkerMsg>,
) {
    tokio::spawn(async move {
        while let Ok((send, mut recv)) = connection.accept_bi().await {
            let Some(0x41) = read_varint(&mut recv).await.ok().flatten() else {
                continue;
            };
            let Some(session) = read_varint(&mut recv).await.ok().flatten() else {
                continue;
            };
            if session != session_stream {
                continue;
            }
            let id = incoming.fetch_add(1, Ordering::Relaxed);
            let _ = tx.send(WorkerMsg::IncomingBi { id, send, recv });
        }
    });
}

/// Spawns the task that accepts server-initiated unidirectional streams.
fn spawn_accept_uni(
    connection: quinn::Connection,
    session_stream: u64,
    incoming: Arc<AtomicU32>,
    tx: mpsc::UnboundedSender<WorkerMsg>,
) {
    tokio::spawn(async move {
        while let Ok(mut recv) = connection.accept_uni().await {
            let Some(kind) = read_varint(&mut recv).await.ok().flatten() else {
                continue;
            };
            if kind != STREAM_WEBTRANSPORT {
                continue;
            }
            let Some(session) = read_varint(&mut recv).await.ok().flatten() else {
                continue;
            };
            if session != session_stream {
                continue;
            }
            let id = incoming.fetch_add(1, Ordering::Relaxed);
            let _ = tx.send(WorkerMsg::IncomingUni { id, recv });
        }
    });
}

/// Spawns the task that reads datagrams of the session.
fn spawn_datagrams(
    connection: quinn::Connection,
    session_stream: u64,
    tx: mpsc::UnboundedSender<WorkerMsg>,
) {
    tokio::spawn(async move {
        loop {
            let Ok(datagram) = connection.read_datagram().await else {
                break;
            };
            let Some((quarter, used)) = read_varint_slice(&datagram) else {
                continue;
            };
            if quarter != session_stream / 4 {
                continue;
            }
            let _ = tx.send(WorkerMsg::Datagram(datagram[used..].to_vec()));
        }
    });
}

/// Spawns the task that reads HTTP/3 frames and capsules of the session stream.
fn spawn_session_reader(mut recv: RecvStream, tx: mpsc::UnboundedSender<WorkerMsg>) {
    tokio::spawn(async move {
        let mut capsule_buffer: Vec<u8> = Vec::new();
        loop {
            let Some(kind) = read_varint(&mut recv).await.ok().flatten() else {
                break;
            };
            let Some(length) = read_varint(&mut recv).await.ok().flatten() else {
                break;
            };
            let Ok(length) = usize::try_from(length) else {
                break;
            };
            if length > MAX_FRAME {
                break;
            }
            let mut payload = vec![0u8; length];
            if recv.read_exact(&mut payload).await.is_err() {
                break;
            }
            if kind != FRAME_DATA {
                continue;
            }
            capsule_buffer.extend_from_slice(&payload);
            parse_capsules(&mut capsule_buffer, &tx);
        }
        let _ = tx.send(WorkerMsg::SessionEnd);
    });
}

/// Parses every complete capsule in `buffer` and reports the ones it knows.
fn parse_capsules(buffer: &mut Vec<u8>, tx: &mpsc::UnboundedSender<WorkerMsg>) {
    loop {
        let Some((kind, used)) = read_varint_slice(buffer) else {
            return;
        };
        let Some((length, more)) = read_varint_slice(&buffer[used..]) else {
            return;
        };
        let Ok(length) = usize::try_from(length) else {
            return;
        };
        let header = used + more;
        if buffer.len() < header + length {
            return;
        }
        let payload = buffer[header..header + length].to_vec();
        buffer.drain(..header + length);
        match kind {
            CAPSULE_CLOSE if payload.len() >= 4 => {
                let code = u32::from_be_bytes([payload[0], payload[1], payload[2], payload[3]]);
                let reason = String::from_utf8_lossy(&payload[4..]).into_owned();
                let _ = tx.send(WorkerMsg::CapsuleClose { code, reason });
            }
            CAPSULE_DRAIN => {
                let _ = tx.send(WorkerMsg::CapsuleDrain);
            }
            _ => {}
        }
    }
}

/// Spawns the writer task of one stream.
fn spawn_writer(
    mut send: SendStream,
    id: u32,
    tx: mpsc::UnboundedSender<WorkerMsg>,
) -> mpsc::UnboundedSender<SendOp> {
    let (ops, mut rx) = mpsc::unbounded_channel::<SendOp>();
    tokio::spawn(async move {
        let mut finished = false;
        loop {
            tokio::select! {
                op = rx.recv() => match op {
                    Some(SendOp::Write(data)) => {
                        if finished {
                            continue;
                        }
                        if let Err(error) = send.write_all(&data).await {
                            if let quinn::WriteError::Stopped(code) = error {
                                let _ = tx.send(WorkerMsg::StopSending {
                                    id,
                                    error_code: webtransport_code(code.into_inner()),
                                });
                            }
                            break;
                        }
                    }
                    Some(SendOp::Finish) => {
                        if !finished {
                            finished = true;
                            let _ = send.finish();
                        }
                    }
                    Some(SendOp::Reset(code)) => {
                        if let Ok(value) = VarInt::from_u64(code) {
                            let _ = send.reset(value);
                        }
                        break;
                    }
                    None => break,
                },
                stopped = send.stopped() => {
                    match stopped {
                        Ok(Some(code)) => {
                            let _ = tx.send(WorkerMsg::StopSending {
                                id,
                                error_code: webtransport_code(code.into_inner()),
                            });
                        }
                        Ok(None) => {}
                        Err(_) => {}
                    }
                    break;
                }
            }
        }
    });
    ops
}

/// Spawns the reader task of one stream.
fn spawn_reader(
    mut recv: RecvStream,
    id: u32,
    tx: mpsc::UnboundedSender<WorkerMsg>,
) -> mpsc::UnboundedSender<RecvOp> {
    let (ops, mut rx) = mpsc::unbounded_channel::<RecvOp>();
    tokio::spawn(async move {
        loop {
            tokio::select! {
                op = rx.recv() => match op {
                    Some(RecvOp::Stop(code)) => {
                        let _ = recv.stop(VarInt::from_u32(code));
                        let _ = tx.send(WorkerMsg::RecvEnd { id, error: None });
                        break;
                    }
                    None => break,
                },
                chunk = recv.read_chunk(64 * 1024, true) => match chunk {
                    Ok(Some(chunk)) => {
                        let _ = tx.send(WorkerMsg::Data { id, data: chunk.bytes.to_vec() });
                    }
                    Ok(None) => {
                        let _ = tx.send(WorkerMsg::RecvEnd { id, error: None });
                        break;
                    }
                    Err(error) => {
                        let code = match error {
                            quinn::ReadError::Reset(code) => Some(webtransport_code(code.into_inner())),
                            _ => None,
                        };
                        let _ = tx.send(WorkerMsg::RecvEnd { id, error: code });
                        break;
                    }
                },
            }
        }
    });
    ops
}
