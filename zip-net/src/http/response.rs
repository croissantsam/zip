//! Reading one HTTP/1.1 response from a connection.

use super::{HttpError, io_error, is_field_value, is_token, trim_ows};
use std::io::{BufRead, Read};

/// The largest header section the reader accepts.
const MAX_HEADER_BYTES: usize = 64 * 1024;
/// The largest number of field lines the reader accepts.
const MAX_HEADER_LINES: usize = 200;
/// The largest number of interim responses the reader skips.
const MAX_INTERIM: usize = 8;
/// The largest chunk-size line and trailer line the reader accepts.
const MAX_CHUNK_LINE: usize = 8 * 1024;

/// The status, the reason phrase and the field lines of one response head.
type Head = (u16, String, Vec<(String, String)>);

/// One HTTP response, read from one connection.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct HttpResponse {
    /// Status code, from 0 to 999.
    pub status: u16,
    /// Reason phrase, empty when the status line had none.
    pub status_text: String,
    /// Field lines in wire order, with duplicates kept.
    pub headers: Vec<(String, String)>,
    /// Decoded body, empty for `HEAD`, `204` and `304`.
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

/// Reads one response, skipping interim `1xx` responses.
pub(crate) fn read<R: BufRead>(
    reader: &mut R,
    method: &str,
    max_body: usize,
) -> Result<HttpResponse, HttpError> {
    for _ in 0..MAX_INTERIM {
        let (status, status_text, headers) = read_head(reader)?;
        if (100..200).contains(&status) {
            continue;
        }
        let body = read_body(reader, status, method, &headers, max_body)?;
        return Ok(HttpResponse {
            status,
            status_text,
            headers,
            body,
        });
    }
    Err(HttpError::InvalidResponse("too many interim responses"))
}

/// Reads the status line and the field lines.
fn read_head<R: BufRead>(reader: &mut R) -> Result<Head, HttpError> {
    let mut lines = Lines {
        reader,
        remaining: MAX_HEADER_BYTES,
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
            // The blank line ends the field section. A lone LF does not end it:
            // `h1-parsing.tentative.html` reads `LF at <leading>` as a message
            // it must reject, because the end of the head is ambiguous.
            if line.bare_lf {
                return Err(HttpError::InvalidResponse(
                    "the field section ends with a lone LF",
                ));
            }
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
struct Lines<'a, R: BufRead> {
    reader: &'a mut R,
    remaining: usize,
    /// The line just read ended with a lone `\n`.
    last_bare_lf: bool,
}

impl<R: BufRead> Lines<'_, R> {
    /// Returns the next line without its terminator, or `None` at end of file.
    fn next(&mut self) -> Result<Option<Line>, HttpError> {
        let line = read_line(self.reader, &mut self.remaining, self.last_bare_lf)?;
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
    Ok((
        String::from_utf8_lossy(name).into_owned(),
        String::from_utf8_lossy(value).into_owned(),
    ))
}

/// Reads the body of a response with the framing its status and fields give.
fn read_body<R: BufRead>(
    reader: &mut R,
    status: u16,
    method: &str,
    headers: &[(String, String)],
    max_body: usize,
) -> Result<Vec<u8>, HttpError> {
    if method.eq_ignore_ascii_case("HEAD")
        || (100..200).contains(&status)
        || status == 204
        || status == 304
    {
        return Ok(Vec::new());
    }
    if let Some(chunked) = transfer_coding(headers)? {
        if !chunked {
            return Err(HttpError::InvalidResponse(
                "the transfer coding is not chunked",
            ));
        }
        return read_chunked(reader, max_body);
    }
    match content_length(headers)? {
        Some(length) => read_fixed(reader, length, max_body),
        None => read_to_close(reader, max_body),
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
/// Duplicate values and duplicate lists must agree. An empty value, a sign and
/// a byte that is not a digit are errors.
fn content_length(headers: &[(String, String)]) -> Result<Option<u64>, HttpError> {
    let mut found: Option<u64> = None;
    for (name, value) in headers {
        if !name.eq_ignore_ascii_case("content-length") {
            continue;
        }
        for part in value.split(',') {
            let part = part.trim();
            if part.is_empty() || !part.bytes().all(|byte| byte.is_ascii_digit()) {
                return Err(HttpError::InvalidResponse(
                    "a Content-Length is not a number",
                ));
            }
            let length: u64 = part
                .parse()
                .map_err(|_| HttpError::InvalidResponse("a Content-Length is too large"))?;
            match found {
                Some(previous) if previous != length => {
                    return Err(HttpError::InvalidResponse("the Content-Lengths disagree"));
                }
                _ => found = Some(length),
            }
        }
    }
    Ok(found)
}

/// Reads exactly `length` bytes.
fn read_fixed<R: Read>(reader: &mut R, length: u64, max_body: usize) -> Result<Vec<u8>, HttpError> {
    let length = usize::try_from(length).map_err(|_| HttpError::BodyTooLarge)?;
    if length > max_body {
        return Err(HttpError::BodyTooLarge);
    }
    let mut body = vec![0; length];
    reader.read_exact(&mut body).map_err(|error| {
        if error.kind() == std::io::ErrorKind::UnexpectedEof {
            HttpError::InvalidResponse("the body is shorter than its Content-Length")
        } else {
            io_error(error)
        }
    })?;
    Ok(body)
}

/// Reads the body until the connection closes.
fn read_to_close<R: Read>(reader: &mut R, max_body: usize) -> Result<Vec<u8>, HttpError> {
    let limit = u64::try_from(max_body)
        .unwrap_or(u64::MAX)
        .saturating_add(1);
    let mut body = Vec::new();
    reader
        .take(limit)
        .read_to_end(&mut body)
        .map_err(io_error)?;
    if body.len() > max_body {
        return Err(HttpError::BodyTooLarge);
    }
    Ok(body)
}

/// Reads a chunked body, with its trailers.
fn read_chunked<R: BufRead>(reader: &mut R, max_body: usize) -> Result<Vec<u8>, HttpError> {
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
