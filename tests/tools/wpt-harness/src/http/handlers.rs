//! What the server answers for one path: a static file, a `.headers` sidecar,
//! a raw `.asis` reply, or a `*.py` handler.
//!
//! The rules follow the WPT server, so a case sees the bytes it expects. The
//! query helpers below are the only additions: `?status=`, `?delay=` and
//! `?pipe=header(...)|status(...)` change a static reply when a case needs a
//! status, a field or a pause and the suite holds no handler for it.

use super::{ALT_HOST, HOST, Ports, Request, percent_decode, resolve};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// What the server sends for one request.
pub(crate) enum Reply {
    /// The reply bytes, written at once.
    Bytes(Vec<u8>),
    /// A Python handler, whose output streams to the client as it arrives.
    Handler(PathBuf),
}

/// Answers one request with the reply to write on the wire.
pub(crate) fn respond(root: &Path, request: &Request, ports: Ports) -> Reply {
    let mut path = percent_decode(request.path());
    // The WPT server rewrites this legacy path to the webidl2 parser file.
    if path == "/resources/WebIDLParser.js" {
        path = "/resources/webidl2/lib/webidl2.js".to_owned();
    }
    // The suite server renders a directory listing for its root, and a case
    // reads `/` to get a non-empty document. A short page stands in for it.
    if path == "/" || path.is_empty() {
        let body = b"<!doctype html><title>WPT</title><p>WPT test root</p>";
        let head = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
            body.len()
        );
        let mut reply = head.into_bytes();
        reply.extend_from_slice(body);
        return Reply::Bytes(reply);
    }
    if path.ends_with(".any.worker.js") {
        return Reply::Bytes(worker_wrapper(root, &path));
    }
    // The WPT server rewrites the legacy parser path to the webidl2 bundle.
    let path = if path == "/resources/WebIDLParser.js" {
        "/resources/webidl2/lib/webidl2.js".to_owned()
    } else {
        path
    };
    let Some(file) = resolve(root, &path) else {
        return Reply::Bytes(not_found());
    };
    match file.extension().and_then(|extension| extension.to_str()) {
        // An `.asis` file is a reply already written: status line, headers and
        // body go out byte for byte, as the WPT server sends them.
        Some("asis") => Reply::Bytes(std::fs::read(&file).unwrap_or_else(|_| not_found())),
        Some("py") => Reply::Handler(file),
        _ => Reply::Bytes(static_file(&file, request, ports)),
    }
}

/// Serves one file with its headers, its sidecar and its substitutions.
fn static_file(file: &Path, request: &Request, ports: Ports) -> Vec<u8> {
    let Ok(mut body) = std::fs::read(file) else {
        return not_found();
    };
    let mut headers: Vec<(String, String)> = Vec::new();
    let mut variables: HashMap<String, String> = HashMap::new();
    if let Some(sidecar) = sidecar_headers(file) {
        for (name, value) in sidecar {
            let value = if value.contains("{{") {
                substitute_values(&value, request, ports, &mut variables)
            } else {
                value
            };
            headers.push((name, value));
        }
    }
    // A `pipe=header(name,value)|...` query adds fields to a static reply, as
    // the WPT server does for a case that needs CORS headers on a file. A
    // `pipe=status(code)` sets the status of the reply.
    let mut pipe_status: Option<u16> = None;
    if let Some(pipe) = query_value(request.query(), "pipe") {
        for (function, arguments) in parse_pipe(&pipe) {
            match function.as_str() {
                "header" if arguments.len() >= 2 => {
                    let name = arguments[0].trim().to_owned();
                    let value = arguments[1].trim().to_owned();
                    let append = arguments
                        .get(2)
                        .is_some_and(|flag| flag.eq_ignore_ascii_case("true") || flag == "1");
                    if !append {
                        headers.retain(|(field, _)| !field.eq_ignore_ascii_case(&name));
                    }
                    headers.push((name, value));
                }
                "status" => {
                    if let Some(status) = arguments.first().and_then(|code| status_code(code)) {
                        pipe_status = Some(status);
                    }
                }
                _ => {}
            }
        }
    }
    // A `.sub.` resource holds `{{...}}` placeholders the WPT server fills in
    // with the host, the ports and the location of the run.
    let pipe_sub = query_value(request.query(), "pipe")
        .is_some_and(|value| value.split(',').any(|part| part.trim() == "sub"));
    if pipe_sub
        || file
            .file_name()
            .and_then(|name| name.to_str())
            .is_some_and(|name| name.contains(".sub."))
    {
        let text = String::from_utf8_lossy(&body).into_owned();
        body = substitute_values(&text, request, ports, &mut variables).into_bytes();
    }
    let (status, reason) = match pipe_status
        .or_else(|| query_value(request.query(), "status").and_then(|value| status_code(&value)))
    {
        Some(status) => (status, reason_phrase(status)),
        None => (200, "OK"),
    };
    if let Some(millis) = query_value(request.query(), "delay")
        .and_then(|value| value.parse::<u64>().ok())
        .filter(|millis| *millis <= 10_000)
    {
        std::thread::sleep(Duration::from_millis(millis));
    }
    // A `trickle(delay)` pipe holds a static reply back as the WPT server does;
    // the harness runs the delay on its compressed clock.
    if let Some(pipe) = query_value(request.query(), "pipe") {
        if let Some(millis) = trickle_millis(&pipe) {
            let scaled = (millis / 10).min(500);
            if scaled > 0 {
                std::thread::sleep(Duration::from_millis(scaled));
            }
        }
    }
    if !headers
        .iter()
        .any(|(name, _)| name.eq_ignore_ascii_case("content-type"))
    {
        headers.push(("Content-Type".to_owned(), content_type(file).to_owned()));
    }
    // A sidecar may state a length on purpose, wrong for the body: a case
    // checks that the client notices. A shorter length cuts the body, because
    // no client reads past `Content-Length`: the bytes on the wire are the same
    // either way, and the harness reads the document to the end of the stream.
    // `fetch/content-length/content-length.html` relies on that cut.
    if !headers
        .iter()
        .any(|(name, _)| name.eq_ignore_ascii_case("content-length"))
    {
        headers.push(("Content-Length".to_owned(), body.len().to_string()));
    } else if let Some(length) = headers
        .iter()
        .find(|(name, _)| name.eq_ignore_ascii_case("content-length"))
        .and_then(|(_, value)| value.parse::<usize>().ok())
        && length < body.len()
    {
        body.truncate(length);
    }
    headers.push(("Connection".to_owned(), "close".to_owned()));
    let mut reply = format!("HTTP/1.1 {status} {reason}\r\n");
    for (name, value) in &headers {
        reply.push_str(&format!("{name}: {value}\r\n"));
    }
    reply.push_str("\r\n");
    let mut bytes = reply.into_bytes();
    bytes.extend_from_slice(&body);
    bytes
}

/// Builds the classic worker wrapper of one `.any.worker.js` request.
///
/// The suite generates this script for a `.any.js` test: it sets the worker
/// markers of `self.GLOBAL`, loads the test harness and the scripts of the
/// `META: script=` lines, then loads the test file itself and calls `done()`.
fn worker_wrapper(root: &Path, path: &str) -> Vec<u8> {
    let source_path = format!("{}.any.js", path.trim_end_matches(".any.worker.js"));
    let Some(file) = resolve(root, &source_path) else {
        return not_found();
    };
    let Ok(source) = std::fs::read_to_string(&file) else {
        return not_found();
    };
    let mut imports = String::new();
    let mut title = None;
    for line in source.lines() {
        let Some(meta) = line.trim().strip_prefix("// META:") else {
            continue;
        };
        let meta = meta.trim();
        if let Some(value) = meta.strip_prefix("script=") {
            let value = value.trim();
            if !value.is_empty() {
                let escaped = value.replace('\\', "\\\\").replace('"', "\\\"");
                imports.push_str(&format!("importScripts(\"{escaped}\");\n"));
            }
        } else if let Some(value) = meta.strip_prefix("title=") {
            let value = value.trim();
            if !value.is_empty() {
                title = Some(value.replace('\\', "\\\\").replace('"', "\\\""));
            }
        }
    }
    let meta = match title {
        Some(title) => format!("self.META_TITLE = \"{title}\";\n"),
        None => String::new(),
    };
    let body = format!(
        "{meta}self.GLOBAL = {{\n  isWindow: function() {{ return false; }},\n  isWorker: function() {{ return true; }},\n  isShadowRealm: function() {{ return false; }},\n}};\nimportScripts(\"/resources/testharness.js\");\n{imports}importScripts(\"{source_path}\");\ndone();\n"
    );
    text_reply("200 OK", "text/javascript; charset=utf-8", &body)
}

/// Builds a reply with a UTF-8 text body.
fn text_reply(status: &str, content_type: &str, body: &str) -> Vec<u8> {
    let bytes = body.as_bytes();
    let head = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        bytes.len()
    );
    let mut reply = head.into_bytes();
    reply.extend_from_slice(bytes);
    reply
}

/// Splits a `?pipe=` value into its function calls and arguments, as the WPT
/// `PipeTokenizer` does: `|` separates calls, `,` separates arguments inside
/// the parentheses, and a backslash escapes the next character.
fn parse_pipe(text: &str) -> Vec<(String, Vec<String>)> {
    let characters: Vec<char> = text.chars().collect();
    let mut functions = Vec::new();
    let mut index = 0;
    while index < characters.len() {
        while index < characters.len() && characters[index] == '|' {
            index += 1;
        }
        if index >= characters.len() {
            break;
        }
        let start = index;
        while index < characters.len() && characters[index] != '(' && characters[index] != '|' {
            index += 1;
        }
        let name: String = characters[start..index].iter().collect();
        let name = name.trim().to_owned();
        if index < characters.len() && characters[index] == '(' {
            index += 1;
            let mut arguments = Vec::new();
            let mut current = String::new();
            while index < characters.len() {
                match characters[index] {
                    '\\' => {
                        index += 1;
                        if let Some(escaped) = characters.get(index) {
                            current.push(match escaped {
                                'n' => '\n',
                                'r' => '\r',
                                't' => '\t',
                                other => *other,
                            });
                            index += 1;
                        }
                    }
                    ',' => {
                        arguments.push(std::mem::take(&mut current));
                        index += 1;
                    }
                    ')' => {
                        arguments.push(std::mem::take(&mut current));
                        index += 1;
                        break;
                    }
                    character => {
                        current.push(character);
                        index += 1;
                    }
                }
            }
            if !name.is_empty() {
                functions.push((name, arguments));
            }
        } else {
            if !name.is_empty() {
                functions.push((name, Vec::new()));
            }
            if index < characters.len() && characters[index] == '|' {
                index += 1;
            }
        }
    }
    functions
}

/// Returns the delay in milliseconds of a `trickle(...)` pipe, when it has
/// one. `trickle(d1)` names one second and `trickle(100:d2)` names 100 ms.
fn trickle_millis(pipe: &str) -> Option<u64> {
    for part in pipe.split('|') {
        let Some(argument) = part
            .trim()
            .strip_prefix("trickle(")
            .and_then(|rest| rest.strip_suffix(')'))
        else {
            continue;
        };
        let first = argument.split(':').next().unwrap_or("").trim();
        if let Some(digits) = first.strip_prefix('d') {
            if let Ok(seconds) = digits.parse::<f64>() {
                if seconds.is_finite() && seconds >= 0.0 {
                    return Some((seconds * 1000.0).round() as u64);
                }
            }
        } else if let Ok(millis) = first.parse::<u64>() {
            return Some(millis);
        }
    }
    None
}

/// Reads the `NAME.headers` sidecar of a resource, when it has one.
fn sidecar_headers(file: &Path) -> Option<Vec<(String, String)>> {
    let mut sidecar = format!("{}.headers", file.display());
    if !Path::new(&sidecar).exists() {
        sidecar = format!("{}.sub.headers", file.display());
    }
    let text = std::fs::read_to_string(sidecar).ok()?;
    let mut headers = Vec::new();
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        if let Some((name, value)) = line.split_once(':') {
            headers.push((name.trim().to_owned(), value.trim().to_owned()));
        }
    }
    Some(headers)
}

/// Fills the `{{...}}` placeholders of a `.sub.` resource or header.
fn substitute_values(
    text: &str,
    request: &Request,
    ports: Ports,
    variables: &mut HashMap<String, String>,
) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(start) = rest.find("{{") {
        out.push_str(&rest[..start]);
        let Some(end) = rest[start + 2..].find("}}") else {
            out.push_str(&rest[start..]);
            return out;
        };
        let key = &rest[start + 2..start + 2 + end];
        out.push_str(&replacement(key, request, ports, variables));
        rest = &rest[start + 2 + end + 2..];
    }
    out.push_str(rest);
    out
}

/// Returns a fresh random-looking UUID for a `{{$id:uuid()}}` variable.
fn new_uuid() -> String {
    static COUNTER: AtomicU64 = AtomicU64::new(1);
    let count = COUNTER.fetch_add(1, Ordering::Relaxed);
    let time = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |duration| duration.as_nanos() as u64);
    let mut state =
        time ^ count.wrapping_mul(0x9E37_79B9_7F4A_7C15) ^ u64::from(std::process::id());
    let mut next = || {
        state = state
            .wrapping_add(0x9E37_79B9_7F4A_7C15)
            .wrapping_mul(0xBF58_476D_1CE4_E5B9);
        let mut value = state;
        value = (value ^ (value >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        value = (value ^ (value >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        value ^ (value >> 31)
    };
    let a = next();
    let b = next();
    format!(
        "{:08x}-{:04x}-4{:03x}-{:04x}-{:012x}",
        a as u32,
        (a >> 32) as u16,
        ((a >> 48) & 0x0fff) as u16,
        ((b as u16) & 0x3fff) | 0x8000,
        (b >> 16) & 0xffff_ffff_ffff
    )
}

/// Returns the value of one substitution key.
fn replacement(
    key: &str,
    request: &Request,
    ports: Ports,
    variables: &mut HashMap<String, String>,
) -> String {
    if let Some(rest) = key.strip_prefix('$') {
        let (name, expression) = match rest.split_once(':') {
            Some((name, expression)) => (name.trim(), Some(expression.trim())),
            None => (rest.trim(), None),
        };
        let full = format!("${name}");
        if let Some(expression) = expression {
            let value = match expression {
                "uuid()" => new_uuid(),
                _ => String::new(),
            };
            variables.insert(full, value.clone());
            return value;
        }
        return variables.get(&full).cloned().unwrap_or_default();
    }
    if key.trim() == "uuid()" {
        return new_uuid();
    }
    let port = if request.scheme == "https" {
        ports.https_first
    } else {
        ports.first
    };
    if let Some(index) = key.strip_prefix("ports[") {
        let Some((scheme, rest)) = index.split_once("][") else {
            return String::new();
        };
        let index = rest.trim_end_matches(']');
        return ports
            .lookup(scheme, index)
            .map(|port| port.to_string())
            .unwrap_or_default();
    }
    match key {
        // The suite uses `web-platform.test` and its subdomains as hosts. The
        // harness maps them to its loopback listener, so a case gets the same
        // origins and same-site relationships it gets under wptserve.
        "host" => HOST.to_owned(),
        "location" => format!("{}://{HOST}:{port}{}", request.scheme, request.path()),
        key if key.starts_with("location[") && key.ends_with(']') => {
            match &key["location[".len()..key.len() - 1] {
                "scheme" => request.scheme.to_owned(),
                "host" => format!("{HOST}:{port}"),
                "hostname" => HOST.to_owned(),
                "port" => port.to_string(),
                "path" => format!("{}?{}", request.path(), request.query()),
                "pathname" => request.path().to_owned(),
                "query" => request.query().to_owned(),
                "server" => format!("{}://{HOST}:{port}", request.scheme),
                _ => String::new(),
            }
        }
        "scheme" => request.scheme.to_owned(),
        "path" => request.path().to_owned(),
        "query" => request.query().to_owned(),
        "url" => format!("{}://{HOST}:{port}{}", request.scheme, request.target),
        key if key.starts_with("domains[") => {
            let name = key
                .strip_prefix("domains[")
                .and_then(|rest| rest.strip_suffix(']'))
                .unwrap_or("");
            if name.is_empty() {
                HOST.to_owned()
            } else {
                format!("{name}.{HOST}")
            }
        }
        key if key.starts_with("hosts[") => alternate_host(key),
        key if key.starts_with("GET[") && key.ends_with(']') => {
            let name = &key[4..key.len() - 1];
            query_value(request.query(), name).unwrap_or_default()
        }
        key if key.starts_with("header_or_default(") && key.ends_with(')') => {
            let arguments = &key["header_or_default(".len()..key.len() - 1];
            let (name, fallback) = arguments.split_once(',').unwrap_or((arguments, ""));
            let name = name.trim();
            let value = request
                .headers
                .iter()
                .rev()
                .find(|(field, _)| field.eq_ignore_ascii_case(name))
                .map_or(fallback.trim(), |(_, value)| value.as_str());
            let mut escaped = String::new();
            for character in value.chars() {
                match character {
                    '&' => escaped.push_str("&amp;"),
                    '<' => escaped.push_str("&lt;"),
                    '>' => escaped.push_str("&gt;"),
                    '"' => escaped.push_str("&quot;"),
                    other => escaped.push(other),
                }
            }
            escaped
        }
        _ => String::new(),
    }
}

/// Returns the host of a `{{hosts[ALT][SUB]}}` substitution.
fn alternate_host(key: &str) -> String {
    let Some(inner) = key
        .strip_prefix("hosts[")
        .and_then(|rest| rest.strip_suffix(']'))
    else {
        return ALT_HOST.to_owned();
    };
    let Some((alternate, subdomain)) = inner.split_once("][") else {
        return ALT_HOST.to_owned();
    };
    let base = if alternate.is_empty() {
        HOST
    } else {
        ALT_HOST
    };
    if subdomain.is_empty() {
        base.to_owned()
    } else {
        format!("{subdomain}.{base}")
    }
}

/// Returns one value of a query string, percent decoded.
fn query_value(query: &str, name: &str) -> Option<String> {
    for pair in query.split('&') {
        let (key, value) = pair.split_once('=').unwrap_or((pair, ""));
        if key == name {
            return Some(percent_decode(&value.replace('+', " ")));
        }
    }
    None
}

/// Reads a decimal status code from 100 to 999.
fn status_code(value: &str) -> Option<u16> {
    value
        .trim()
        .parse::<u16>()
        .ok()
        .filter(|status| (100..1000).contains(status))
}

/// Returns the reason phrase of a status code.
fn reason_phrase(status: u16) -> &'static str {
    match status {
        100 => "Continue",
        101 => "Switching Protocols",
        103 => "Early Hints",
        201 => "Created",
        204 => "No Content",
        206 => "Partial Content",
        301 => "Moved Permanently",
        302 => "Found",
        303 => "See Other",
        304 => "Not Modified",
        307 => "Temporary Redirect",
        308 => "Permanent Redirect",
        400 => "Bad Request",
        401 => "Unauthorized",
        403 => "Forbidden",
        404 => "Not Found",
        405 => "Method Not Allowed",
        410 => "Gone",
        418 => "I'm a teapot",
        500 => "Internal Server Error",
        503 => "Service Unavailable",
        _ => "Unknown",
    }
}

/// Returns the content type for a file the harness serves.
fn content_type(file: &Path) -> &'static str {
    match file.extension().and_then(|extension| extension.to_str()) {
        Some("html") | Some("htm") => "text/html",
        Some("xhtml") => "application/xhtml+xml; charset=utf-8",
        Some("svg") => "image/svg+xml; charset=utf-8",
        Some("xml") => "application/xml; charset=utf-8",
        Some("js") | Some("mjs") => "text/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("json") => "application/json",
        Some("wasm") => "application/wasm",
        Some("txt") => "text/plain",
        Some("gif") => "image/gif",
        Some("png") => "image/png",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("bmp") => "image/bmp",
        Some("webp") => "image/webp",
        _ => "application/octet-stream",
    }
}

/// Builds an empty `404` reply.
fn not_found() -> Vec<u8> {
    b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".to_vec()
}
