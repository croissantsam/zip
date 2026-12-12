# Zip

Zip is an independent web browser engine written in Rust, with a native Swift
macOS shell planned for milestone M7. The engine must stay platform
independent, headless capable and embeddable through a stable public API.

The full project charter is [`instruction.md`](instruction.md).

## Status: milestone M1 in progress

The repository contains the M0 foundation and the first M1 web-platform
components:

- `zip-base`: identifiers, generational arenas, string interning and units.
- `zip-dom`: arena-based DOM with checked parent/child links, elements,
  attributes, text, comments, doctype nodes and document titles.
- `zip-html`: HTML tokenizer and tree builder for a documented subset. It
  handles doctypes, comments, tags and attributes, common character references,
  `script`/`style` raw text, `title`/`textarea` RCDATA and implied
  `html`/`head`/`body`.
- `zip-net`: absolute URL parsing, non-base64 data URL decoding and HTML byte
  decoding for UTF-8 and Windows-1252, with BOM, data URL charset and
  `<meta charset>` detection.
- `zip-engine`: embedding API with browser contexts, pages, viewport state,
  ordered lifecycle events, bounded queues and navigation. Pages own their
  parsed document, and only safe summaries such as the title are public.
- `zip-ffi`: stable C ABI and public C header.
- `zip-cli`: headless application that drains engine events and prints them.

Engine navigation is synchronous. It loads `about:blank` and non-base64
`data:text/html` URLs through the HTML parser. Network navigation is not
implemented. CSS, layout, paint, JavaScript, rendering surfaces and the Swift
shell are not implemented.

## Supported HTML subset

The parser is intentionally smaller than the HTML standard. It does not yet
implement the adoption agency, foster parenting, templates, foreign content,
table insertion modes or the full named character reference table. The HTML
byte decoder supports only UTF-8 and Windows-1252. Base64 data URLs are not
supported. Do not treat Zip as a conformant HTML parser or a working browser
yet.

## Layout

```text
zip-base/      Common value types
zip-dom/       Arena-based DOM
zip-html/      HTML tokenizer and tree builder
zip-net/       URL parsing, data URLs and HTML encoding detection
zip-engine/    Engine embedding API
zip-ffi/       C ABI used by external embedders
zip-cli/       Headless browser application
tests/         Conformance policy, versioned expectations and the checker
```

The dependency direction is one way:

```text
zip-cli ─┐
         ├─> zip-engine ─> zip-base
zip-ffi ─┘        ├──────> zip-dom <─ zip-html
                  └──────> zip-net

zip-html ─> zip-dom ─> zip-base
zip-net  (no engine dependencies)
```

`zip-engine` must never depend on `zip-ffi`, and no engine crate may depend on
the shell or on macOS types.

## Build and test

```sh
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
cargo build -p zip-ffi
cc -std=c11 -Wall -Wextra -Werror -I zip-ffi/include \
  zip-ffi/tests/header_smoke.c target/debug/libzip_ffi.a -o /tmp/zip_ffi_smoke
/tmp/zip_ffi_smoke
cargo run -p zip-cli -- about:blank
cargo run -p zip-cli -- 'data:text/html,%3Ctitle%3EHello%3C%2Ftitle%3E%3Cp%3EBody'
cargo run -p zip-conformance -- check
```

The CLI prints the event sequence for the navigation. For a data HTML page it
also prints the document title. The C smoke test links against the real static
library and checks events, page state, URL copying and error mapping. On macOS,
link without `-ldl`; CI adds the Linux system libraries.

No WPT or Test262 suite runs yet. Parser correctness is covered by focused unit
and integration tests only.

`zip-conformance` keeps the conformance infrastructure ready: it validates the
versioned expectation files under `tests/zip-expectations/` and compares a suite
run with them. An unexpected failure exits non-zero; an unexpected pass is
reported. See [`tests/zip-expectations/README.md`](tests/zip-expectations/README.md)
for the format and the suite pinning steps.

## Documentation

- [`AGENTS.md`](AGENTS.md): short operating rules for AI agents.
- Local `AGENTS.md` files in each crate: responsibilities, invariants and tests.
- [`tests/README.md`](tests/README.md): conformance test policy.
