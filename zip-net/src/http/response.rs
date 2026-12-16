//! Reading one HTTP/1.1 response from a connection.

use super::content;
use super::{HttpError, io_error, is_field_value, is_token, trim_ows};
use std::io::{BufRead, Read};

/// The largest header section the reader accepts.
const MAX_HEADER_BYTES: usize = 64 * 1024;
/// The largest number of field lines the reader accepts.
const MAX_HEADER_LINES: usize = 1024;
/// The largest number of interim responses the reader skips.
const MAX_INTERIM: usize = 8;
/// The largest chunk-size line and trailer line the reader accepts.
const MAX_CHUNK_LINE: usize = 8 * 1024;

/// The status, the reason phrase and the field lines of one response head.
type Head = (u16, String, Vec<(String, String)>);

/// A callback that receives each decoded body piece, when streaming.
type ChunkSink<'a> = Option<&'a mut dyn FnMut(&[u8])>;

/// One HTTP response, read from one connection.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct HttpResponse {
    /// Status code, from 0 to 999.
    pub status: u16,
    /// Reason phrase, empty when the status line had none.
    pub status_text: String,
    /// Field lines in wire order, with duplicates kept.
    pub headers: Vec<(String, String)>,
    /// Decoded body, empty for `HEAD`, `101`, `204` and `304`.
    pub body: Vec<u8>,
}

impl HttpResponse {
    /// Returns the first value of `name`, compared without case.
    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(field, _)| field.eq_ignore_ascii_case(name))
            .map(|(_, value)| value.as_str())
    }

    /// Returns every value of `name`, joined with `, ` and compared without
    /// case.
    ///
    /// This is the form the Fetch standard gives to a combined header. A
    /// `set-cookie` field is never combined.
    pub fn combined_header(&self, name: &str) -> Option<String> {
        let values: Vec<&str> = self
            .headers
            .iter()
            .filter(|(field, _)| field.eq_ignore_ascii_case(name))
            .map(|(_, value)| value.as_str())
            .collect();
        if values.is_empty() {
            return None;
        }
        if name.eq_ignore_ascii_case("set-cookie") {
            return Some(values.join("\n"));
        }
        Some(values.join(", "))
    }

    /// Reports whether the status is 2xx.
    pub fn ok(&self) -> bool {
        (200..300).contains(&self.status)
    }
}

/// Reports whether `status` is an interim response that the reader skips.
///
/// `101` is a final response of its own, with no body, as
/// `fetch/security/1xx-response.any.js` expects.
fn is_interim(status: u16) -> bool {
    (100..200).contains(&status) && status != 101
}

/// Reads the next final response head, skipping interim `1xx` responses.
fn read_final_head<R: BufRead>(reader: &mut R) -> Result<Head, HttpError> {
    for _ in 0..MAX_INTERIM {
        let head = read_head(reader)?;
        if !is_interim(head.0) {
            return Ok(head);
        }
    }
    Err(HttpError::InvalidResponse("too many interim responses"))
}

/// Reads one response, skipping interim `1xx` responses.
pub(crate) fn read<R: BufRead>(
    reader: &mut R,
    method: &str,
    max_body: usize,
) -> Result<HttpResponse, HttpError> {
    let (status, status_text, headers) = read_final_head(reader)?;
    let body = read_body(reader, status, method, &headers, max_body)?;
    Ok(HttpResponse {
        status,
        status_text,
        headers,
        body,
    })
}

/// Reads the head of one response, skipping interim `1xx` responses.
///
/// The response carries no body yet, so the caller can decide what to report
/// before it reads the remainder of the connection.
pub(super) fn read_head_response<R: BufRead>(reader: &mut R) -> Result<HttpResponse, HttpError> {
    let (status, status_text, headers) = read_final_head(reader)?;
    Ok(HttpResponse {
        status,
        status_text,
        headers,
        body: Vec::new(),
    })
}

/// Reports whether a response has no body under its status and method.
fn has_no_body(status: u16, method: &str) -> bool {
    method.eq_ignore_ascii_case("HEAD")
        || (100..200).contains(&status)
        || matches!(status, 204 | 304)
}

/// Checks the body framing fields of a response before its head goes out.
///
/// A conflicting `Content-Length` or a transfer coding whose last coding is
/// not `chunked` is a network error, so the head must not reach the page
/// before that error.
pub(super) fn check_body_framing(head: &HttpResponse, method: &str) -> Result<(), HttpError> {
    if has_no_body(head.status, method) {
        return Ok(());
    }
    if let Some(chunked) = transfer_coding(&head.headers)? {
        if !chunked {
            return Err(HttpError::InvalidResponse(
                "the transfer coding is not chunked",
            ));
        }
        return Ok(());
    }
    content_length(&head.headers)?;
    Ok(())
}

/// Reads the body of a response whose head was already read, reporting each
/// piece as it arrives.
pub(super) fn read_body_observed<R: BufRead>(
    reader: &mut R,
    head: &HttpResponse,
    method: &str,
    max_body: usize,
    on_chunk: &mut dyn FnMut(&[u8]),
) -> Result<Vec<u8>, HttpError> {
    read_body_with(
        reader,
        head.status,
        method,
        &head.headers,
        max_body,
        Some(on_chunk),
    )
}

/// Reads the body of a response whose head was already read.
pub(super) fn read_body_plain<R: BufRead>(
    reader: &mut R,
    head: &HttpResponse,
    method: &str,
    max_body: usize,
) -> Result<Vec<u8>, HttpError> {
    read_body_with(reader, head.status, method, &head.headers, max_body, None)
}

/// Reads the status line and the field lines.
fn read_head<R: BufRead>(reader: &mut R) -> Result<Head, HttpError> {
    let mut lines = Lines {
        reader,
        remaining: MAX_HEADER_BYTES,
        style: None,
        last_bare_lf: false,
    };
    let line = lines
        .next()?
        .ok_or(HttpError::InvalidResponse("the response is empty"))?;
    let (status, status_text) = parse_status_line(&line.bytes)?;

    let mut headers = Vec::new();
    // A connection that closes at the end of the field section ends the
    // message: the response has headers and no body. RFC 9112 allows it, and a
    // `status-code.py` reply of `HTTP/1.1 200` plus one field line and no blank
    // line relies on it, so end of file ends the loop like a blank line does.
    while let Some(line) = lines.next()? {
        if line.bytes.is_empty() {
            // The blank line ends the field section. `Lines` already refused a
            // line that ends the other way than the status line did.
            break;
        }
        if headers.len() >= MAX_HEADER_LINES {
            return Err(HttpError::InvalidResponse("too many header fields"));
        }
        headers.push(parse_header_line(&line.bytes)?);
    }
    Ok((status, status_text, headers))
}

/// One line of the head, without its terminator.
struct Line {
    bytes: Vec<u8>,
    /// The line ended with a lone `\n`, not with `\r\n`.
    bare_lf: bool,
}

/// Reads lines that end with `\r\n` or with a lone `\n`, inside a byte budget.
///
/// One head uses one line ending throughout: the status line sets it, and a
/// later line that ends the other way is an error. A message that mixes the two
/// is ambiguous, and `h1-parsing.tentative.html` reads every mixed case as a
/// network error, while `status-code.window.js` and
/// `content-length/identical-duplicates.asis` send a head that ends every line
/// with a lone `\n` and expect it to parse.
struct Lines<'a, R: BufRead> {
    reader: &'a mut R,
    remaining: usize,
    /// The terminator of the first line: `true` for a lone `\n`.
    style: Option<bool>,
    /// The line just read ended with a lone `\n`.
    last_bare_lf: bool,
}

impl<R: BufRead> Lines<'_, R> {
    /// Returns the next line without its terminator, or `None` at end of file.
    fn next(&mut self) -> Result<Option<Line>, HttpError> {
        let line = read_line(self.reader, &mut self.remaining, self.last_bare_lf)?;
        if let Some(line) = &line {
            match self.style {
                None => self.style = Some(line.bare_lf),
                Some(style) if style != line.bare_lf => {
                    return Err(HttpError::InvalidResponse(
                        "the line ends of the head differ",
                    ));
                }
                Some(_) => {}
            }
        }
        self.last_bare_lf = line.as_ref().is_some_and(|line| line.bare_lf);
        Ok(line)
    }
}

/// Reads one line without its terminator, or `None` at end of file.
///
/// A lone `\n` ends a line, as RFC 9112 allows a recipient to accept. Two
/// sequences stay errors because the end of the line is then ambiguous: a
/// `\r` that follows a lone `\n`, and a `\r` inside the line. The caller
/// passes `after_bare_lf` from the line before.
fn read_line<R: BufRead>(
    reader: &mut R,
    budget: &mut usize,
    after_bare_lf: bool,
) -> Result<Option<Line>, HttpError> {
    let mut line = Vec::new();
    let read = reader.read_until(b'\n', &mut line).map_err(io_error)?;
    if read == 0 {
        return Ok(None);
    }
    if read > *budget {
        return Err(HttpError::InvalidResponse(
            "the header section is too large",
        ));
    }
    *budget -= read;
    if line.last() != Some(&b'\n') {
        return Err(HttpError::InvalidResponse(
            "the response ended inside a line",
        ));
    }
    // A `\r` at the start of this line, right after a lone `\n`, is a bare CR:
    // the LF already ended the line before it.
    if after_bare_lf && line.len() > 1 && line[0] == b'\r' {
        return Err(HttpError::InvalidResponse("a bare CR follows a lone LF"));
    }
    line.pop();
    let bare_lf = line.last() != Some(&b'\r');
    if !bare_lf {
        line.pop();
    }
    if line.contains(&b'\r') {
        return Err(HttpError::InvalidResponse("a bare CR ends the line"));
    }
    Ok(Some(Line {
        bytes: line,
        bare_lf,
    }))
}

/// Parses one status line.
///
/// The version is `HTTP/1.x`, the code is one to three digits from 0 to 999,
/// and an optional reason phrase follows one space. A colon, a `NUL`, a bare
/// `CR` and a `LF` are errors wherever they appear on the line.
fn parse_status_line(line: &[u8]) -> Result<(u16, String), HttpError> {
    if line.len() < 12 || !line.starts_with(b"HTTP/1.") || !line[7].is_ascii_digit() {
        return Err(HttpError::InvalidResponse(
            "the status line is not HTTP/1.x",
        ));
    }
    if line[8] != b' ' {
        return Err(HttpError::InvalidResponse("the status line has no code"));
    }
    if line.contains(&b':') {
        return Err(HttpError::InvalidResponse(
            "a colon appears in the status line",
        ));
    }
    let rest = &line[9..];
    let digits = rest.iter().take_while(|byte| byte.is_ascii_digit()).count();
    if digits == 0 || digits > 3 {
        return Err(HttpError::InvalidResponse(
            "the status code is not one to three digits",
        ));
    }
    if rest.len() > digits && rest[digits] != b' ' {
        return Err(HttpError::InvalidResponse(
            "the status code is not followed by a space",
        ));
    }
    let mut status = 0_u16;
    for byte in &rest[..digits] {
        status = status * 10 + u16::from(byte - b'0');
    }
    let reason = if rest.len() > digits + 1 {
        &rest[digits + 1..]
    } else {
        &[]
    };
    if !reason.iter().all(|byte| is_field_value(*byte)) {
        return Err(HttpError::InvalidResponse(
            "the reason phrase has a forbidden byte",
        ));
    }
    Ok((status, String::from_utf8_lossy(reason).into_owned()))
}

/// Parses one field line.
fn parse_header_line(line: &[u8]) -> Result<(String, String), HttpError> {
    if line
        .first()
        .is_some_and(|byte| *byte == b' ' || *byte == b'\t')
    {
        return Err(HttpError::InvalidResponse("a field line is folded"));
    }
    let Some(colon) = line.iter().position(|byte| *byte == b':') else {
        return Err(HttpError::InvalidResponse("a field line has no colon"));
    };
    let (name, rest) = line.split_at(colon);
    if name.is_empty() || !name.iter().all(|byte| is_token(*byte)) {
        return Err(HttpError::InvalidResponse("a field name is not a token"));
    }
    let value = trim_ows(&rest[1..]);
    if !value.iter().all(|byte| is_field_value(*byte)) {
        return Err(HttpError::InvalidResponse(
            "a field value has a forbidden byte",
        ));
    }
    Ok((latin1(name), latin1(value)))
}

/// Writes bytes as one code point per byte.
///
/// A field name and value are byte sequences in HTTP, and a page reads them
/// back as a byte string: every byte of the wire becomes one character below
/// `0x100`. A byte the UTF-8 decoder would replace, such as a raw `0xff`, thus
/// survives for the page and for the `Location` field of a redirect.
fn latin1(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| *byte as char).collect()
}

/// Reads the body of a response with the framing its status and fields give.
fn read_body<R: BufRead>(
    reader: &mut R,
    status: u16,
    method: &str,
    headers: &[(String, String)],
    max_body: usize,
) -> Result<Vec<u8>, HttpError> {
    read_body_with(reader, status, method, headers, max_body, None)
}

/// Reads the body of a response, optionally reporting each piece that arrives.
fn read_body_with<R: BufRead>(
    reader: &mut R,
    status: u16,
    method: &str,
    headers: &[(String, String)],
    max_body: usize,
    on_chunk: ChunkSink<'_>,
) -> Result<Vec<u8>, HttpError> {
    if has_no_body(status, method) {
        return Ok(Vec::new());
    }
    let codings = content::codings(headers)?;
    if codings.is_empty() {
        return read_framed(reader, headers, max_body, on_chunk);
    }
    // A coded body is decoded before the page reads it. The head already went
    // out, so a body that does not decode fails the body of the response and
    // not the response itself.
    let raw = read_framed(reader, headers, max_body, None)?;
    let body = content::decode(&codings, raw, max_body)?;
    if let Some(sink) = on_chunk {
        content::emit(&body, sink);
    }
    Ok(body)
}

/// Reads the body with the framing that its fields give, without decoding it.
fn read_framed<R: BufRead>(
    reader: &mut R,
    headers: &[(String, String)],
    max_body: usize,
    on_chunk: ChunkSink<'_>,
) -> Result<Vec<u8>, HttpError> {
    if let Some(chunked) = transfer_coding(headers)? {
        if !chunked {
            return Err(HttpError::InvalidResponse(
                "the transfer coding is not chunked",
            ));
        }
        return read_chunked(reader, max_body, on_chunk);
    }
    match content_length(headers)? {
        Some(length) => read_fixed(reader, length, max_body, on_chunk),
        None => read_to_close(reader, max_body, on_chunk),
    }
}

/// Returns whether the response uses the chunked transfer coding.
fn transfer_coding(headers: &[(String, String)]) -> Result<Option<bool>, HttpError> {
    let mut present = false;
    let mut chunked = false;
    for (name, value) in headers {
        if !name.eq_ignore_ascii_case("transfer-encoding") {
            continue;
        }
        present = true;
        chunked = value
            .split(',')
            .next_back()
            .map(|coding| coding.trim().eq_ignore_ascii_case("chunked"))
            .unwrap_or(false);
    }
    if !present {
        return Ok(None);
    }
    Ok(Some(chunked))
}

/// Reads the `Content-Length` of a response.
///
/// Every value of every `Content-Length` field, split on a comma and trimmed,
/// must be the same text; two values that differ are an error, and so is an
/// empty value next to another one. A single value that is not a decimal number
/// is ignored, and the body is read to the end of the connection, as the Fetch
/// standard says and `fetch/content-length/parsing.window.js` checks. A leading
/// zero is part of the text, so `030` is 30 and `030` next to `30` is an error.
fn content_length(headers: &[(String, String)]) -> Result<Option<u64>, HttpError> {
    let mut candidate: Option<&str> = None;
    for (name, value) in headers {
        if !name.eq_ignore_ascii_case("content-length") {
            continue;
        }
        for part in value.split(',') {
            let part = part.trim();
            match candidate {
                Some(previous) if previous != part => {
                    return Err(HttpError::InvalidResponse("the Content-Lengths disagree"));
                }
                _ => candidate = Some(part),
            }
        }
    }
    let Some(part) = candidate else {
        return Ok(None);
    };
    if part.is_empty() || !part.bytes().all(|byte| byte.is_ascii_digit()) {
        return Ok(None);
    }
    part.parse()
        .map(Some)
        .map_err(|_| HttpError::InvalidResponse("a Content-Length is too large"))
}

/// Reads exactly `length` bytes.
fn read_fixed<R: Read>(
    reader: &mut R,
    length: u64,
    max_body: usize,
    mut on_chunk: ChunkSink<'_>,
) -> Result<Vec<u8>, HttpError> {
    let length = usize::try_from(length).map_err(|_| HttpError::BodyTooLarge)?;
    if length > max_body {
        return Err(HttpError::BodyTooLarge);
    }
    let mut body = Vec::with_capacity(length.min(64 * 1024));
    let mut remaining = length;
    let mut buffer = [0u8; 8192];
    while remaining > 0 {
        let want = remaining.min(buffer.len());
        let read = reader.read(&mut buffer[..want]).map_err(io_error)?;
        if read == 0 {
            return Err(HttpError::InvalidResponse(
                "the body is shorter than its Content-Length",
            ));
        }
        let piece = &buffer[..read];
        body.extend_from_slice(piece);
        if let Some(sink) = on_chunk.as_deref_mut() {
            sink(piece);
        }
        remaining -= read;
    }
    Ok(body)
}

/// Reads the body until the connection closes.
fn read_to_close<R: Read>(
    reader: &mut R,
    max_body: usize,
    mut on_chunk: ChunkSink<'_>,
) -> Result<Vec<u8>, HttpError> {
    let mut body = Vec::new();
    let mut buffer = [0u8; 8192];
    loop {
        let read = reader.read(&mut buffer).map_err(io_error)?;
        if read == 0 {
            return Ok(body);
        }
        if body.len().saturating_add(read) > max_body {
            return Err(HttpError::BodyTooLarge);
        }
        let piece = &buffer[..read];
        body.extend_from_slice(piece);
        if let Some(sink) = on_chunk.as_deref_mut() {
            sink(piece);
        }
    }
}

/// Reads a chunked body, with its trailers.
fn read_chunked<R: BufRead>(
    reader: &mut R,
    max_body: usize,
    mut on_chunk: ChunkSink<'_>,
) -> Result<Vec<u8>, HttpError> {
    let mut body = Vec::new();
    loop {
        let mut budget = MAX_CHUNK_LINE;
        let line = read_line(reader, &mut budget, false)?
            .ok_or(HttpError::InvalidResponse("the chunked body ended early"))?;
        let size = chunk_size(&line.bytes)?;
        if size == 0 {
            read_trailers(reader)?;
            return Ok(body);
        }
        let size = usize::try_from(size).map_err(|_| HttpError::BodyTooLarge)?;
        if body.len().saturating_add(size) > max_body {
            return Err(HttpError::BodyTooLarge);
        }
        let start = body.len();
        body.resize(start + size, 0);
        reader.read_exact(&mut body[start..]).map_err(|error| {
            if error.kind() == std::io::ErrorKind::UnexpectedEof {
                HttpError::InvalidResponse("a chunk is shorter than its size")
            } else {
                io_error(error)
            }
        })?;
        if let Some(sink) = on_chunk.as_deref_mut() {
            sink(&body[start..]);
        }
        let mut budget = MAX_CHUNK_LINE;
        let line = read_line(reader, &mut budget, false)?.ok_or(HttpError::InvalidResponse(
            "a chunk is not followed by a line end",
        ))?;
        if !line.bytes.is_empty() {
            return Err(HttpError::InvalidResponse(
                "a chunk is not followed by a line end",
            ));
        }
    }
}

/// Reads the trailer section of a chunked body.
fn read_trailers<R: BufRead>(reader: &mut R) -> Result<(), HttpError> {
    loop {
        let mut budget = MAX_CHUNK_LINE;
        let line = read_line(reader, &mut budget, false)?.ok_or(HttpError::InvalidResponse(
            "the trailer section ended early",
        ))?;
        if line.bytes.is_empty() {
            return Ok(());
        }
        parse_header_line(&line.bytes)?;
    }
}

/// Parses one chunk size, with an optional chunk extension.
fn chunk_size(line: &[u8]) -> Result<u64, HttpError> {
    let size = line.split(|byte| *byte == b';').next().unwrap_or_default();
    let size = trim_ows(size);
    if size.is_empty() || size.len() > 16 || !size.iter().all(u8::is_ascii_hexdigit) {
        return Err(HttpError::InvalidResponse(
            "a chunk size is not hexadecimal",
        ));
    }
    let mut value = 0_u64;
    for byte in size {
        let digit = match byte {
            b'0'..=b'9' => u64::from(byte - b'0'),
            b'a'..=b'f' => u64::from(byte - b'a') + 10,
            _ => u64::from(byte - b'A') + 10,
        };
        value = value
            .checked_mul(16)
            .and_then(|value| value.checked_add(digit))
            .ok_or(HttpError::BodyTooLarge)?;
    }
    Ok(value)
}
