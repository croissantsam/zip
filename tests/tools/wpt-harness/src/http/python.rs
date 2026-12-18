//! Runs one `*.py` WPT handler and returns the bytes it writes.
//!
//! The WPT server executes a handler as Python and lets it write a reply. The
//! harness does the same with `python3` and a small driver, because a handler
//! is data from the suite, not code of this crate. The driver gives the handler
//! the parts the cases use: `request.GET`, `request.headers`, the method, the
//! body, `request.client_address`, `request.url_parts`, a `response.writer`,
//! `response.status` and `response.headers`. The handler can import
//! `wptserve.handlers` for `json_handler`, and the stash accepts an optional
//! path with the key as wptserve does.
//!
//! A handler that writes raw bytes with `response.add_required_headers = False`
//! sends exactly those bytes. A handler that returns a body gets a status line,
//! its headers and a `Content-Length` built around it.

use super::{Connection, Ports, Request};
use std::io::Write;
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{Duration, Instant};

/// The driver that gives a handler the WPT request and response objects.
const DRIVER: &str = r#"
import hashlib, io, json, os, pickle, sys, time as _time, types, urllib.parse

# The harness runs handlers on a compressed clock, ten times faster than the
# page's timer clock, and caps one sleep at half a second so a killed request
# cannot hold the server. A handler's sleep and a page timer then keep their
# real order in a timeout case.
_real_sleep = _time.sleep

def _scaled_sleep(seconds):
    try:
        amount = float(seconds)
    except (TypeError, ValueError):
        return
    if amount > 0:
        _real_sleep(min(amount / 10.0, 0.5))

_time.sleep = _scaled_sleep

# A handler imports `wptserve.utils` for its byte helpers. The real package
# pulls in the whole server, which needs Python modules this machine lacks, so
# the two helpers are registered here and the import finds them.
# A byte outside UTF-8 survives the round trip through `surrogateescape`, so
# the two helpers invert each other: a `Set-Cookie` field of UTF-8 bytes that
# a handler passes on keeps its bytes. Decoding as latin-1 would turn every
# byte into a code point and encoding it again would widen each one.
def _isomorphic_encode(value):
    return value.encode("utf-8", "surrogateescape") if isinstance(value, str) else value

def _isomorphic_decode(value):
    return value.decode("utf-8", "surrogateescape") if isinstance(value, bytes) else value

_wptserve = types.ModuleType("wptserve")
_wptserve.__path__ = []
_utils = types.ModuleType("wptserve.utils")
_utils.isomorphic_encode = _isomorphic_encode
_utils.isomorphic_decode = _isomorphic_decode
_handlers = types.ModuleType("wptserve.handlers")

def _json_handler(func):
    def handler(request, response):
        rv = func(request, response)
        response.headers.set("Content-Type", "application/json")
        enc = json.dumps
        if isinstance(rv, tuple):
            rv = list(rv)
            value = tuple(rv[:-1] + [enc(rv[-1])])
            length = len(value[-1])
        else:
            value = enc(rv)
            length = len(value)
        response.headers.set("Content-Length", length)
        return value
    return handler

_handlers.json_handler = _json_handler
_wptserve.utils = _utils
_wptserve.handlers = _handlers
sys.modules["wptserve"] = _wptserve
sys.modules["wptserve.utils"] = _utils
sys.modules["wptserve.handlers"] = _handlers

def _fold(name):
    return name.lower() if isinstance(name, bytes) else name.lower().encode()

class MultiDict:
    def __init__(self, pairs):
        self.pairs = pairs
    def _values(self, key):
        # The WPT server compares header names without case, and a handler
        # asks for `b"content-length"` or `b"Content-Length"` alike.
        wanted = _fold(key)
        return [value for name, value in self.pairs if _fold(name) == wanted]
    def first(self, key, default=None):
        values = self._values(key)
        return values[0] if values else default
    def get(self, key, default=None):
        return self.first(key, default)
    def __getitem__(self, key):
        return self.first(key)
    def __contains__(self, key):
        return bool(self._values(key))
    def __iter__(self):
        return iter([name for name, _ in self.pairs])
    def keys(self):
        return [name for name, _ in self.pairs]
    def get_list(self, key):
        return self._values(key)
    def values(self, key):
        return self._values(key)
    def items(self):
        # The WPT server maps each name to the list of its values, and a handler
        # reads `item[1][0]` for the first one. A bare value would give the
        # first byte as an integer, which `redirect.py` writes into a URL.
        grouped = []
        seen = {}
        for name, value in self.pairs:
            folded = _fold(name)
            if folded in seen:
                grouped[seen[folded]][1].append(value)
            else:
                seen[folded] = len(grouped)
                grouped.append((name, [value]))
        return grouped

class Headers:
    def __init__(self):
        self.items = []
    def _fold(self, name):
        if isinstance(name, bytes):
            name = name.decode("latin-1")
        return name.lower()
    def set(self, name, value):
        folded = self._fold(name)
        self.items = [(n, v) for (n, v) in self.items if self._fold(n) != folded]
        self.items.append((name, value))
    def append(self, name, value):
        self.items.append((name, value))
    def get(self, name, default=None):
        folded = self._fold(name)
        for (n, v) in self.items:
            if self._fold(n) == folded:
                return v
        return default
    def __getitem__(self, name):
        value = self.get(name)
        if value is None:
            raise KeyError(name)
        return value
    def __setitem__(self, name, value):
        self.set(name, value)
    def __delitem__(self, name):
        folded = self._fold(name)
        kept = [(n, v) for (n, v) in self.items if self._fold(n) != folded]
        if len(kept) == len(self.items):
            raise KeyError(name)
        self.items = kept
    def __contains__(self, name):
        return self.get(name) is not None
    def __iter__(self):
        return iter(self.items)

class Writer:
    def __init__(self):
        self.chunks = []
        self.head_lines = None
        self.stream = False
    def start_stream(self):
        if not self.stream:
            self.stream = True
            for piece in self.chunks:
                sys.stdout.buffer.write(piece)
            self.chunks = []
        sys.stdout.buffer.flush()
    def write(self, data):
        if data is None:
            return
        if isinstance(data, str):
            data = data.encode()
        if self.stream:
            # A handler that owns the framing writes to the socket as it goes,
            # so the client sees each chunk when the handler sends it.
            sys.stdout.buffer.write(data)
            sys.stdout.buffer.flush()
            return
        self.chunks.append(data)
    def write_content(self, data):
        # The WPT writer writes content bytes as they are once the handler owns
        # the status line and the headers.
        self.write(data)
    def write_status(self, code, reason=None):
        if reason is None:
            reason = {200: b"OK", 201: b"Created", 204: b"No Content",
                      206: b"Partial Content", 301: b"Moved Permanently",
                      302: b"Found", 303: b"See Other", 304: b"Not Modified",
                      307: b"Temporary Redirect", 308: b"Permanent Redirect",
                      400: b"Bad Request", 401: b"Unauthorized",
                      403: b"Forbidden", 404: b"Not Found",
                      405: b"Method Not Allowed", 410: b"Gone",
                      500: b"Internal Server Error", 503: b"Service Unavailable"
                      }.get(code, b"OK")
        if isinstance(reason, bytes):
            reason = reason.decode("latin-1")
        self.head_lines = ["HTTP/1.1 %d %s" % (code, reason)]
    def write_header(self, name, value):
        if self.head_lines is None:
            self.head_lines = []
        if isinstance(name, bytes):
            name = name.decode("latin-1")
        if isinstance(value, bytes):
            value = value.decode("latin-1")
        self.head_lines.append("%s: %s" % (name, value))
    def end_headers(self):
        lines = self.head_lines or []
        self.head_lines = None
        self.write(("\r\n".join(lines) + "\r\n\r\n").encode("latin-1"))
    def flush(self):
        pass

class RawHeaders:
    # The request fields as the raw pairs a handler reads through
    # `raw_items()`; the lookup methods of `MultiDict` stay available.
    def __init__(self, pairs):
        self.pairs = pairs
    def raw_items(self):
        return list(self.pairs)
    def get(self, key, default=None):
        return MultiDict(self.pairs).get(key, default)
    def get_list(self, key):
        return MultiDict(self.pairs).get_list(key)
    def __iter__(self):
        return iter(self.pairs)
    def __str__(self):
        rows = []
        for (name, value) in self.pairs:
            if isinstance(name, bytes):
                name = name.decode("latin-1")
            if isinstance(value, bytes):
                value = value.decode("latin-1")
            rows.append("%s: %s\r\n" % (name, value))
        return "".join(rows)

def _pairs(text):
    pairs = []
    for pair in text.split(b'&'):
        if not pair:
            continue
        name, _, value = pair.partition(b'=')
        pairs.append((urllib.parse.unquote_to_bytes(name),
                      urllib.parse.unquote_to_bytes(value.replace(b'+', b' '))))
    return pairs

# The headers of one part of a multipart body, read with a bytes or a text
# name. A file field in a handler asks for `value.headers[u"Content-Type"]`.
class FieldHeaders:
    def __init__(self, pairs):
        self.pairs = pairs
    def __getitem__(self, key):
        wanted = _fold(key)
        for name, value in self.pairs:
            if _fold(name) == wanted:
                return value
        return None
    def get(self, key, default=None):
        value = self[key]
        return default if value is None else value

class UploadedFile:
    def __init__(self, filename, headers, content):
        self.filename = filename
        self.headers = FieldHeaders(headers)
        self.file = io.BytesIO(content)

def _header_params(value):
    params = {}
    index = 0
    length = len(value)
    while index < length:
        while index < length and value[index:index + 1] in (b';', b' '):
            index += 1
        start = index
        while index < length and value[index:index + 1] not in (b'=', b';'):
            index += 1
        name = value[start:index].strip().lower()
        if index >= length or value[index:index + 1] == b';':
            index += 1
            continue
        index += 1
        if index < length and value[index:index + 1] == b'"':
            index += 1
            out = b''
            while index < length:
                ch = value[index:index + 1]
                if ch == b'\\' and index + 1 < length:
                    out += value[index + 1:index + 2]
                    index += 2
                elif ch == b'"':
                    index += 1
                    break
                else:
                    out += ch
                    index += 1
            params[name] = out
        else:
            start = index
            while index < length and value[index:index + 1] != b';':
                index += 1
            params[name] = value[start:index].strip()
    return params

def _multipart_boundary(content_type):
    lower = content_type.lower()
    if not lower.startswith(b'multipart/form-data'):
        return None
    for part in content_type.split(b';')[1:]:
        name, _, value = part.strip().partition(b'=')
        if name.strip().lower() == b'boundary':
            value = value.strip()
            if len(value) >= 2 and value.startswith(b'"') and value.endswith(b'"'):
                value = value[1:-1]
            return value or None
    return None

def _multipart_pairs(body, boundary):
    pairs = []
    delimiter = b'--' + boundary
    for chunk in body.split(delimiter)[1:]:
        if chunk.startswith(b'--'):
            break
        if chunk.startswith(b'\r\n'):
            chunk = chunk[2:]
        head, separator, content = chunk.partition(b'\r\n\r\n')
        if not separator:
            continue
        if content.endswith(b'\r\n'):
            content = content[:-2]
        fields = []
        disposition = b''
        for line in head.split(b'\r\n'):
            name, colon, value = line.partition(b':')
            if not colon:
                continue
            fields.append((name.strip(), value.strip()))
            if name.strip().lower() == b'content-disposition':
                disposition = value.strip()
        params = _header_params(disposition)
        name = params.get(b'name', b'')
        if b'filename' in params:
            value = UploadedFile(params[b'filename'], fields, content)
        else:
            value = content
        pairs.append((name, value))
    return pairs

def _post_pairs(body, content_type):
    boundary = _multipart_boundary(content_type)
    if boundary is not None:
        return _multipart_pairs(body, boundary)
    return _pairs(body)

# The WPT stash keeps a value between two requests of one test. Each handler
# runs in a new process, so the value lives in a file named by its token. A
# path given with the key scopes the token, as wptserve does.
class _StashLock:
    def __enter__(self):
        return self
    def __exit__(self, *args):
        return False

class Stash:
    def __init__(self, directory, default_path=None):
        self.directory = directory
        self.default_path = default_path
        self.lock = _StashLock()
    def _path(self, key, path=None):
        if isinstance(key, str):
            key = key.encode()
        if path is None:
            path = self.default_path
        if path is not None:
            if isinstance(path, str):
                path = path.encode()
            key = path + b"|" + key
        return os.path.join(self.directory, hashlib.sha1(key).hexdigest())
    def take(self, key, path=None):
        file_path = self._path(key, path)
        try:
            with open(file_path, 'rb') as handle:
                raw = handle.read()
        except (IOError, OSError):
            return None
        self.delete(key, path)
        return pickle.loads(raw)
    def put(self, key, value, path=None):
        if value is None:
            raise ValueError("SharedStash value may not be set to None")
        with open(self._path(key, path), 'wb') as handle:
            handle.write(pickle.dumps(value))
    def set(self, key, value, path=None):
        self.put(key, value, path)
    def delete(self, key, path=None):
        try:
            os.remove(self._path(key, path))
        except OSError:
            pass

# A handler reads the cookies of the request as objects with a name and a
# value, and asks for every value of one name: `helpers.readCookies` does
# exactly that, so a handler that answers with the cookie store it saw needs it.
class Morsel:
    def __init__(self, name, value):
        self.name = name
        self.value = value

class Cookies:
    def __init__(self, header):
        self._values = {}
        for part in header.split(b';'):
            name, separator, value = part.partition(b'=')
            name = name.strip()
            if not separator or not name:
                continue
            value = value.strip()
            if len(value) >= 2 and value.startswith(b'"') and value.endswith(b'"'):
                value = value[1:-1]
            self._values.setdefault(name, []).append(Morsel(name, value))
    def __iter__(self):
        return iter(self._values)
    def __len__(self):
        return len(self._values)
    def __contains__(self, name):
        return name in self._values
    def keys(self):
        return self._values.keys()
    def items(self):
        return self._values.items()
    def __getitem__(self, name):
        found = self._values[name]
        return found[-1]
    def get_list(self, name):
        return self._values.get(name, [])
    def first(self, name, default=None):
        found = self._values.get(name)
        return found[0] if found else default
    def last(self, name, default=None):
        found = self._values.get(name)
        return found[-1] if found else default
    def get(self, name, default=None):
        return self.first(name, default)

class Auth:
    def __init__(self, username, password):
        self.username = username
        self.password = password

def _basic_auth(header):
    # Parses `Authorization: Basic ...` into the username and password bytes
    # a WPT handler reads as `request.auth`.
    if not header:
        return None
    kind, _, value = header.partition(b" ")
    if kind.lower() != b"basic":
        return None
    try:
        import base64
        decoded = base64.b64decode(value.strip())
    except Exception:
        return None
    username, separator, password = decoded.partition(b":")
    if not separator:
        return None
    return Auth(username, password)

class Request:
    def __init__(self, method, target, headers, body, client_port, server_port, scheme='http'):
        self.method = method
        # The WPT server stores header names in lowercase, and a handler that
        # returns the headers it saw (`subresource.py`) expects lowercase keys.
        self.headers = MultiDict([(_fold(name), value) for name, value in headers])
        self.raw_headers = RawHeaders(headers)
        # `request.url` is an absolute URL, as wptserve gives a handler; the
        # common/security-features redirect handler reads its scheme and host
        # from it to build the next origin.
        if '://' in target:
            self.url = target
        else:
            _host_header = self.headers.get(b"host", b"") or b""
            if not isinstance(_host_header, bytes):
                _host_header = str(_host_header).encode('latin-1')
            _host = _host_header.decode('latin-1')
            if not _host:
                _host = '127.0.0.1:%d' % server_port
            self.url = '%s://%s%s' % (scheme, _host, target)
        self.cookies = Cookies(b"; ".join(self.headers.get_list(b"cookie")))
        self.body = body
        # A handler reads the request body as a stream, as wptserve gives it.
        self.raw_input = io.BytesIO(body)
        path, _, query = target.partition('?')
        self.path = path
        self.query = query
        self.GET = MultiDict(_pairs(query.encode('latin-1')))
        # A handler reads the URL in parts: a scheme and a host as text, a
        # query as bytes. `content.py` answers on `request.url_parts.query`.
        _head_target = target.partition('?')[0]
        if '://' in _head_target:
            _scheme, _, _rest = _head_target.partition('://')
            _netloc, _, _rest = _rest.partition('/')
            _path = '/' + _rest
        else:
            _scheme = scheme
            _netloc = self.headers.get(b"host", b"") or b""
            if isinstance(_netloc, bytes):
                _netloc = _netloc.decode('latin-1')
            if not _netloc:
                _netloc = '127.0.0.1:%d' % server_port
            _path = _head_target
        _path = _path.partition('?')[0].partition('#')[0]
        if _netloc:
            _hostname, _separator, _port = _netloc.rpartition(':')
            if not _separator or _port == '':
                _hostname, _port = _netloc, str(server_port)
        else:
            _hostname, _port = '127.0.0.1', str(server_port)
        self.client_address = ("127.0.0.1", client_port)
        self.url_parts = types.SimpleNamespace(
            scheme=_scheme, netloc=_netloc, path=_path,
            query=query.encode('latin-1'), fragment='',
            hostname=_hostname, port=int(_port))
        content_type = self.headers.get(b"content-type", b"")
        self.POST = MultiDict(_post_pairs(body, content_type))
        self.auth = _basic_auth(self.headers.get(b"authorization"))
        self.server = types.SimpleNamespace(
            stash=Stash(sys.argv[2], self.url_parts.path),
            config={"ports": {
                "http": [int(sys.argv[7]), int(sys.argv[8])],
                "https": [int(sys.argv[9]), int(sys.argv[10])],
                "ws": [int(sys.argv[7]), int(sys.argv[8])],
                "wss": [int(sys.argv[9]), int(sys.argv[10])],
            }})

class Response:
    def __init__(self):
        self.writer = Writer()
        self.headers = Headers()
        self.add_required_headers = True
        self.close_connection = True
        self.status = (200, b"OK")
        self.headers_written = False
        self.content = b""
    @property
    def text(self):
        return self.content
    @text.setter
    def text(self, value):
        self.content = value
    def set_cookie(self, name, value, expires=None, path=b"/", domain=None,
                   secure=False, http_only=False, samesite=None):
        # Builds one Set-Cookie field from the arguments a handler passes.
        if isinstance(name, str):
            name = name.encode()
        if isinstance(value, str):
            value = value.encode()
        parts = [name + b"=" + value]
        if path is not None:
            if isinstance(path, str):
                path = path.encode()
            parts.append(b"Path=" + path)
        if domain is not None:
            if isinstance(domain, str):
                domain = domain.encode()
            parts.append(b"Domain=" + domain)
        if expires is not None:
            import datetime
            import email.utils
            if isinstance(expires, datetime.timedelta):
                expires = datetime.datetime.now(datetime.timezone.utc) + expires
            if isinstance(expires, datetime.datetime):
                if expires.tzinfo is None:
                    expires = expires.replace(tzinfo=datetime.timezone.utc)
                stamp = email.utils.format_datetime(expires, usegmt=True)
                parts.append(b"Expires=" + stamp.encode())
        if secure:
            parts.append(b"Secure")
        if http_only:
            parts.append(b"HttpOnly")
        if samesite is not None:
            if isinstance(samesite, bytes):
                samesite = samesite.decode("latin-1")
            parts.append(b"SameSite=" + str(samesite).encode())
        self.headers.append(b"Set-Cookie", b"; ".join(parts))
    def set_error(self, code, message=b""):
        if isinstance(message, str):
            message = message.encode()
        self.status = (code, message)
    def write_status_headers(self):
        # Writes the status line and the headers to the writer, so a handler
        # that streams its body itself owns the framing, as in wptserve.
        status = self.status if self.status is not None else (200, b"OK")
        if isinstance(status, int):
            status = (status, b"OK")
        code, reason = int(status[0]), status[1]
        if isinstance(reason, bytes):
            reason = reason.decode("latin-1")
        lines = ["HTTP/1.1 %d %s" % (code, reason)]
        for (name, value) in self.headers:
            if isinstance(name, bytes):
                name = name.decode("latin-1")
            if isinstance(value, bytes):
                value = value.decode("latin-1")
            lines.append("%s: %s" % (name, value))
        self.headers_written = True
        self.writer.start_stream()
        self.writer.write(("\r\n".join(lines) + "\r\n\r\n").encode("latin-1"))

raw = sys.stdin.buffer.read()
head, _, body = raw.partition(b"\r\n\r\n")
lines = head.split(b"\r\n")
method = lines[0].decode("latin-1") if lines else "GET"
target = lines[1].decode("latin-1") if len(lines) > 1 else "/"
headers = []
for line in lines[2:]:
    if not line:
        continue
    name, _, value = line.partition(b": ")
    headers.append((name, value))

request = Request(method, target, headers, body, int(sys.argv[3]), int(sys.argv[4]), sys.argv[6])
request.doc_root = sys.argv[5]
response = Response()

# A handler imports the helpers of its own suite, as
# `from cookies.resources.helpers import ...`, so every directory above the
# file goes on the path: the root of the suite is one of them.
_directory = os.path.dirname(os.path.abspath(sys.argv[1]))
while _directory and _directory != os.path.dirname(_directory):
    if _directory not in sys.path:
        sys.path.insert(0, _directory)
    _directory = os.path.dirname(_directory)
namespace = {"__name__": "wpt_handler", "__file__": sys.argv[1]}
with open(sys.argv[1], "rb") as handle:
    source = handle.read()
exec(compile(source, sys.argv[1], "exec"), namespace)
result = namespace["main"](request, response)

extra = []
if isinstance(result, tuple):
    # A handler returns `(headers, body)` or `(status, headers, body)`, as the
    # WPT server takes both.
    if len(result) == 3:
        response.status, extra, result = result
    elif len(result) == 2:
        extra, result = result
    else:
        raise ValueError("the handler returned %d values" % len(result))
elif result is None:
    result = response.content or b""
if isinstance(result, str):
    result = result.encode()
body_out = result or b""
raw_out = b"".join(response.writer.chunks)
# `response.writer` writes to the socket before any header is generated: a
# handler that only writes there owns the whole reply, status line included.
if response.writer.stream:
    out = body_out
elif response.headers_written:
    out = raw_out + body_out
elif raw_out and not body_out:
    out = raw_out
elif not response.add_required_headers:
    out = raw_out + body_out
else:
    status = response.status if response.status is not None else (200, b"OK")
    # A handler may set a bare code, as `response.status = 302`, or the pair the
    # WPT response object takes.
    if isinstance(status, int):
        status = (status, {301: b"Moved Permanently", 302: b"Found", 303: b"See Other",
                           304: b"Not Modified", 307: b"Temporary Redirect",
                           308: b"Permanent Redirect"}.get(status, b"OK"))
    code, reason = int(status[0]), status[1]
    if isinstance(reason, bytes):
        reason = reason.decode("latin-1")
    headers_out = list(response.headers) + list(extra)
    has_length = any(_isomorphic_decode(n).lower() == "content-length" for (n, _) in headers_out)
    lines_out = ["HTTP/1.1 %d %s" % (code, reason)]
    for (name, value) in headers_out:
        if isinstance(name, bytes):
            name = name.decode("latin-1")
        if isinstance(value, bytes):
            value = value.decode("latin-1")
        lines_out.append("%s: %s" % (name, value))
    if not has_length:
        lines_out.append("Content-Length: %d" % len(body_out))
    out = raw_out + ("\r\n".join(lines_out) + "\r\n\r\n").encode("latin-1") + body_out
sys.stdout.buffer.write(out)
sys.stdout.buffer.flush()
"#;

/// Serves one handler over `stream`, passing its output to the client as it
/// arrives.
///
/// A handler that owns its framing with `response.write_status_headers()`
/// streams each body piece while it works. A handler that returns a body writes
/// the whole reply at exit. A handler that is missing, throws, or runs longer
/// than the timeout writes a `500` reply when it wrote nothing, so one broken
/// case cannot stop a run.
pub(crate) fn serve(
    file: &Path,
    root: &Path,
    request: &Request,
    stash: &Path,
    ports: Ports,
    mut stream: Connection,
) -> std::io::Result<()> {
    let client_port = stream.peer_port();
    let server_port = stream.local_port();
    let mut child = match spawn(
        file,
        root,
        stash,
        client_port,
        server_port,
        request.scheme,
        ports,
    ) {
        Ok(child) => child,
        Err(message) => return write_failure(&mut stream, &message),
    };
    let input = request_input(request);
    if let Some(stdin) = child.stdin.as_mut() {
        if let Err(error) = stdin.write_all(&input) {
            let _ = child.kill();
            let _ = child.wait();
            return write_failure(
                &mut stream,
                &format!("cannot give the handler its request: {error}"),
            );
        }
    }
    drop(child.stdin.take());
    let Some(mut out) = child.stdout.take() else {
        let _ = child.kill();
        let _ = child.wait();
        return write_failure(&mut stream, "the handler has no output pipe");
    };
    let written = Arc::new(AtomicUsize::new(0));
    let counter = Arc::clone(&written);
    let reader = std::thread::spawn(move || -> (Connection, std::io::Result<()>) {
        let mut sink = stream;
        let mut buffer = [0u8; 8192];
        let outcome = loop {
            match std::io::Read::read(&mut out, &mut buffer) {
                Ok(0) => break Ok(()),
                Ok(read) => {
                    if let Err(error) = sink.write_all(&buffer[..read]) {
                        break Err(error);
                    }
                    if let Err(error) = sink.flush() {
                        break Err(error);
                    }
                    counter.fetch_add(read, Ordering::Relaxed);
                }
                Err(error) if error.kind() == std::io::ErrorKind::Interrupted => {}
                Err(error) => break Err(error),
            }
        };
        (sink, outcome)
    });
    let started = Instant::now();
    let exit;
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                exit = Some(status);
                break;
            }
            Ok(None) if started.elapsed() > Duration::from_secs(10) => {
                let _ = child.kill();
                let _ = child.wait();
                let _ = reader.join();
                return Err(std::io::Error::new(
                    std::io::ErrorKind::TimedOut,
                    "the handler took longer than 10 seconds",
                ));
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(5)),
            Err(error) => {
                let _ = child.kill();
                let _ = child.wait();
                let _ = reader.join();
                return Err(error);
            }
        }
    }
    let mut stream = match reader.join() {
        Ok((stream, _)) => stream,
        Err(_) => return Err(std::io::Error::other("the handler output writer stopped")),
    };
    let mut stderr = String::new();
    if let Some(mut pipe) = child.stderr.take() {
        let _ = std::io::Read::read_to_string(&mut pipe, &mut stderr);
    }
    if std::env::var_os("ZIP_HARNESS_DEBUG").is_some() {
        // A handler that answers the wrong bytes, or that throws, is invisible
        // from the page: the case only times out. One line per handler names
        // the file, the exit status and what it wrote.
        let status = exit.and_then(|status| status.code()).unwrap_or(-1);
        eprintln!(
            "handler {}: exit {status}, {} bytes, stderr `{}`",
            file.display(),
            written.load(Ordering::Relaxed),
            one_line(&stderr)
        );
    }
    if exit.is_some_and(|status| !status.success()) && written.load(Ordering::Relaxed) == 0 {
        return write_failure(
            &mut stream,
            &format!("the handler failed: {}", one_line(&stderr)),
        );
    }
    Ok(())
}

/// Starts `python3` with the driver and one handler.
fn spawn(
    file: &Path,
    root: &Path,
    stash: &Path,
    client_port: u16,
    server_port: u16,
    scheme: &str,
    ports: Ports,
) -> Result<std::process::Child, String> {
    Command::new("python3")
        .arg("-c")
        .arg(DRIVER)
        .arg(file)
        .arg(stash)
        .arg(client_port.to_string())
        .arg(server_port.to_string())
        .arg(root)
        .arg(scheme)
        .arg(ports.first.to_string())
        .arg(ports.second.to_string())
        .arg(ports.https_first.to_string())
        .arg(ports.https_second.to_string())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| format!("cannot start python3: {error}"))
}

/// Builds the bytes that carry one request to the driver.
fn request_input(request: &Request) -> Vec<u8> {
    // The driver reads the method, the target, the headers and the body, in
    // that order, all cut at a `\r\n` boundary.
    let mut input = format!("{}\r\n{}\r\n", request.method, request.target).into_bytes();
    for (name, value) in &request.headers {
        // A header value is a byte string: one code point below `0x100` is one
        // byte on the wire to the handler, as it arrived from the page.
        append_latin1(&mut input, name);
        input.extend_from_slice(b": ");
        append_latin1(&mut input, value);
        input.extend_from_slice(b"\r\n");
    }
    input.extend_from_slice(b"\r\n");
    input.extend_from_slice(&request.body);
    input
}

/// Writes the `500` reply of a handler that could not run.
fn write_failure(stream: &mut Connection, message: &str) -> std::io::Result<()> {
    let body = format!("the harness could not run the handler: {message}\n");
    let reply = format!(
        "HTTP/1.1 500 Internal Server Error\r\nContent-Type: text/plain\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    stream.write_all(reply.as_bytes())?;
    stream.flush()
}

/// Appends `text` to `out` with one code point below `0x100` as one byte.
fn append_latin1(out: &mut Vec<u8>, text: &str) {
    for character in text.chars() {
        out.push(u8::try_from(character as u32).unwrap_or(b'?'));
    }
}

/// Returns `text` as one short line for a log.
fn one_line(text: &str) -> String {
    const LIMIT: usize = 200;
    let mut out = String::with_capacity(text.len().min(LIMIT));
    for character in text.trim().chars() {
        if out.len() >= LIMIT {
            out.push_str("...");
            break;
        }
        out.push(if character.is_control() {
            ' '
        } else {
            character
        });
    }
    out
}
