# zip-net

## Responsibility

URL parsing, relative reference resolution and HTML byte decoding. HTTP, TLS,
cookies, connection pools and caches arrive with milestone M4 and belong here
when implemented.

## Public API

- `Url`, `UrlError`: absolute parsing, relative resolution with `Url::join`,
  host lowercasing, dot-segment removal, percent normalization, default-port
  removal and normalized serialization.
- `DataUrl`, `DataUrlError`: non-base64 `data:` URL decoding with percent
  escapes and an optional charset parameter. Base64 payloads are rejected
  until implemented.
- `decode_html`, `decode_html_with_charset`, `DecodedHtml`, `DecodeError`,
  `TextEncoding`: BOM, transport charset and `<meta charset>` detection plus
  text decoding.

## Supported subset

- URL: absolute URLs with optional authority, userinfo, IPv4 or bracketed IPv6
  hosts, port, path, query and fragment. `Url::join` resolves fragments,
  queries, absolute paths, scheme-relative references, relative paths and
  absolute URLs against a base. Dot segments are removed and percent escapes
  are normalized.
- Percent encoding: a valid escape becomes uppercase hex, a lone `%` stays
  literal, and bytes that a component does not allow are encoded, including all
  non-ASCII UTF-8 bytes. The path, query, fragment and userinfo sets follow the
  WHATWG component sets. For special schemes a backslash is a path separator.
- Encoding precedence is UTF-8 BOM, then an explicit charset hint, then
  `<meta charset>`, then Windows-1252. UTF-16 BOMs return
  `DecodeError::UnsupportedBom`. Unknown charset labels fall back to
  Windows-1252. Only the first 1024 bytes are scanned for `<meta charset>`;
  comments, scripts and styles are skipped during the scan.

Not implemented: IDNA conversion, so hosts must be ASCII; `file:` host rules;
full opaque path rules beyond merging a relative reference into the base path;
base64 data payloads.

## Invariants

- URL schemes and hosts are lowercase. Default ports are not stored.
- Input with internal whitespace or control characters is rejected, so a space
  in a URL is an error, not an encoded byte. Encoding applies to bytes that
  pass that check.
- Stored component strings are already normalized, so `as_str()` only joins
  them.
- `as_str()` is stable and does not allocate more than the serialized URL needs.
- A same-document reference (`""` or `"#frag"`) clones the base URL and changes
  only the fragment.
- The crate is single-threaded and forbids `unsafe`.

## Module layout

| File | Responsibility |
|---|---|
| `src/url/mod.rs` | `Url`, absolute parsing, accessors, serialization, `UrlError` |
| `src/url/authority.rs` | Userinfo, host and port parsing, special schemes |
| `src/url/path.rs` | Path merging, dot-segment removal, path normalization |
| `src/url/percent.rs` | Percent normalization and per-component encoding |
| `src/url/relative.rs` | `Url::join` and reference classification |
| `src/url/tests.rs` | URL parsing and resolution tests |
| `src/encoding.rs` | HTML charset detection and decoding |
| `src/data.rs` | `data:` URL decoding |

## Dependencies

None yet. Do not add HTTP or TLS libraries before milestone M4.

## Tests

```sh
cargo test -p zip-net
cargo clippy -p zip-net --all-targets -- -D warnings
```

Tests cover URL normalization, resolution, dot segments, percent encoding,
invalid input, IPv6, BOM handling, meta charset detection and Windows-1252
fallback. Percent and path tests sit next to the code they cover. Work
test-first (§16): write the failing test, then the code.
