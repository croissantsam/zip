# Zip

Zip is an independent web browser engine written in Rust, with a native Swift
macOS shell written in SwiftUI and planned for milestone M7. The engine must
stay platform independent, headless capable and embeddable through a stable
public API.

The full project charter is [`instruction.md`](instruction.md), which links its
parts under [`docs/`](docs/).

## Status: M0 complete, M1 in progress, M2 started

M0 foundation:

- `zip-base`: identifiers, generational arenas, string interning and units.
- `zip-engine`: embedding API with browser contexts, pages, viewport state,
  ordered lifecycle events and bounded object counts.
- `zip-ffi`: stable C ABI and public C header.
- `zip-cli`: headless application that drains engine events and prints them.
- CI and the `zip-conformance` expectation checker.

M1:

- `zip-net`: absolute URL parsing with relative resolution, data URLs, and
  HTML byte decoding.
- `zip-dom`: arena-based document object model with insert, remove and replace.
- `zip-html`: HTML tokenizer and tree builder with active formatting elements
  and the adoption agency.
- The engine parses `about:blank` and non-base64 `data:text/html` URLs into a
  private document. `Page` exposes only the title and document presence.
- Conformance: the pinned WPT and Test262 checkouts live under `tests/`, and
  `zip-wpt-html-parser` runs the html5lib parser cases natively. At the current
  pin 36 of 62 case files pass and 26 are recorded as known failures. Every
  case runs: fragment parsing and the scripting flag exist.
  `zip-conformance` compares a run with those expectations.

M2 has started with `zip-css`: a CSS tokenizer and a first stylesheet parser.
No selector matching, cascade, style computation or layout exists yet.

The HTML support is a subset. The template insertion mode for table markup and
the full named character reference table are missing. Network navigation, paint, JavaScript, rendering surfaces and the
Swift shell are not implemented. Do not describe Zip as a working browser.

## Conformance status

This table is the current test result. The parser and the JavaScript engine
change the numbers, so update the table in the same change as the code.

| Suite | Scope at the pin | Passing checks | Completion |
|---|---|---|---|
| WPT (`4ba20c79`) | 78,095 test files | 1,835 of 1,973 html5lib parser cases (36 of 62 files) | 2.3% |
| Test262 (`e4a5a93b`) | 54,293 test files | 0 | 0% |

WPT completion is the checks that pass divided by the test files of the whole
WPT suite at the pin. WPT counts its tests by file, so the scope is a file
count. Only 62 of those files run today: the html5lib tree construction corpus
of 1,973 cases, through `zip-wpt-html-parser`. 1,835 cases pass, which is 93% of
the cases that run and 2.3% of WPT. The other 138 cases fail. Four of the failing
files need JavaScript: their expected trees hold `document.write` output or a
DOM change that the script makes. The `select` cases still fail where a button
must copy the selected option into a `selectedcontent` element.
The number moves with each parser change. No other WPT test runs yet, because the
browser harness does not exist. Test262 needs the V8 integration of M3.

Round to the nearest whole percent, but keep one decimal place while the value
is below 10 percent, so a small advance still shows.

The numbers come from real runs and counts, never from memory:

```sh
cargo run -p zip-wpt-html-parser -- --out target/wpt.results --details
(cd tests/wpt && find . -path ./tools -prune -o -type f \
  \( -name '*.html' -o -name '*.htm' -o -name '*.xhtml' \
  -o -name '*.svg' -o -name '*.mjs' \) -print | wc -l)
find tests/test262/test -name '*.js' -print | wc -l
```

## Layout

```text
zip-base/      Common value types
zip-net/       URL parsing, data URLs, HTML decoding
zip-css/       CSS tokenizer and parser
zip-dom/       Document object model
zip-html/      HTML tokenizer and tree builder
zip-engine/    Engine embedding API
zip-ffi/       C ABI used by external embedders
zip-cli/       Headless browser application
docs/          Parts of the project charter
tests/         Pinned WPT and Test262 suites, expectations, checker and runner
```

The dependency direction is one way:

```text
zip-cli ─┐
         ├─> zip-engine ─> zip-base
zip-ffi ─┘             ├─> zip-net
                       ├─> zip-dom
                       └─> zip-html ─> zip-dom ─> zip-base

zip-css                         (no dependencies yet)
```

`zip-engine` must never depend on `zip-ffi`, and no engine crate may depend on
the shell or on macOS types.

## Build and test

```sh
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
cargo run -p zip-conformance -- check
cargo run -p zip-wpt-html-parser -- --out target/wpt.results
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.expectations \
  --results target/wpt.results --complete
cargo build -p zip-ffi
cc -std=c11 -Wall -Wextra -Werror -I zip-ffi/include \
  zip-ffi/tests/header_smoke.c target/debug/libzip_ffi.a -o /tmp/zip_ffi_smoke
/tmp/zip_ffi_smoke
cargo run -p zip-cli -- about:blank
```

The CLI prints the event sequence for one navigation, including the document
title, and exits non-zero for unsupported URLs. The C smoke test links against
the real static library and checks events, page state, URL copying and error
mapping. On macOS, link without `-ldl`; CI adds the Linux system libraries.

## Documentation

- [`AGENTS.md`](AGENTS.md): short operating rules for AI agents.
- [`docs/`](docs/): the charter, split by subject.
- Local `AGENTS.md` files in each crate: responsibilities, invariants and tests.
- [`tests/README.md`](tests/README.md): conformance test policy.
- [`tests/zip-expectations/README.md`](tests/zip-expectations/README.md):
  expectation and result file format.
