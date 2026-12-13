# Zip

Zip is an independent web browser engine written in Rust, with a native Swift
macOS shell written in SwiftUI and planned for milestone M7. The engine must
stay platform independent, headless capable and embeddable through a stable
public API.

The full project charter is [`instruction.md`](instruction.md), which links its
parts under [`docs/`](docs/).

## Status: M0 complete, M1 in progress, M2 and M3 started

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
  pin all 62 case files pass, and all 1,973 cases in them pass. Every case
  runs: fragment parsing, the scripting flag and parse-time scripts exist.
  `zip-conformance` compares a run with those expectations.

M2 is in progress:

- `zip-css`: the CSS tokenizer, the stylesheet parser and the selector matcher.
  It parses selectors and matches one against element facts; it never reads the
  DOM.
- `zip-style`: the cascade and the computed styles of eight properties
  (`display`, `visibility`, `color`, `background-color`, `font-size`,
  `font-weight`, `font-style`, `text-align`). It walks the document once, so a
  parent is always computed before its children.
- There is no value parsing, no shorthand expansion and no layout.

M3 has started early with JavaScript. `zip-engine` runs page scripts through
V8, the `v8` crate at version 158.1.0:

- `Page::run_script` runs one script in a fresh realm against the page's
  private document. `Page::open_script_realm` keeps one realm open across
  evaluations, so globals and promise jobs persist. Both report the completion
  text, the `document.write` counts and the number of nodes added.
- A script sees a small `document` global: `write`, `title`, `body`,
  `createElement`, `createEvent` and `getElementById`.
- A script sees the DOM event system: `Event`, `CustomEvent` and `EventTarget`,
  with `addEventListener`, `removeEventListener` and `dispatchEvent`. A
  dispatch runs the capture, target and bubble phases over the node ancestors
  and `document`, and `preventDefault`, `stopPropagation` and
  `stopImmediatePropagation` set the standard flags.
- The HTML parser runs the `script` elements of a document when its host passes
  a script runner. The WPT runner passes one, so its scripted cases run.
- Navigation does not run page scripts yet, and `zip-ffi` does not expose
  scripts.

The HTML support is a subset. The full named character reference table is
missing. Network navigation, paint, rendering surfaces and the Swift shell are
not implemented. Do not describe Zip as a working browser.

## Conformance status

This table is the current test result. The parser and the JavaScript engine
change the numbers, so update the table in the same change as the code.

| Suite | Scope at the pin | Passing checks | Completion |
|---|---|---|---|
| WPT (`3d7a5a5`) | 78,095 test files | 1,973 of 1,973 html5lib parser cases (62 of 62 files) | 2.5% |
| WPT dom, harness (`3d7a5a5`) | 5,866 tests in 868 dom files | 676 pass (36 of 611 run files) | 11.5% |
| Test262 (`e4a5a93b`) | 54,293 test files | 0 | 0% |

WPT completion is the checks that pass divided by the test files of the whole
WPT suite at the pin. WPT counts its tests by file, so the scope is a file
count. Only 62 of those files run today: the html5lib tree construction corpus
of 1,973 cases, through `zip-wpt-html-parser`. All 1,973 cases pass, which is
100% of the cases that run and 2.5% of WPT. The four scripted files are included:
the runner runs their JavaScript, so `document.write` output and the DOM changes
that a script makes reach the tree in the same place as in a browser.
The number moves with each parser change. The dom row counts declared tests, not
files: 611 of its 868 files declare tests, 257 files are skipped, and 779 tests
time out because the page APIs they wait for do not exist. Its completion is 676
of 5,866, rounded to 11.5%. The WPT row still counts only the html5lib parser
cases.
The Test262 runner crate exists and uses V8, but no case reaches the comparison
yet, so its count stays at zero.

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
zip-style/     Selector matching, cascade and computed styles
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
                       ├─> zip-html ─> zip-dom ─> zip-base
                       └─> v8

zip-style ─> zip-css, zip-dom ─> zip-base

zip-css                         (no dependencies)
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
cargo run -p zip-wpt-harness -- dom --out target/wpt.dom.results
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.dom.expectations \
  --results target/wpt.dom.results --complete
cargo build -p zip-ffi
cc -std=c11 -Wall -Wextra -Werror -I zip-ffi/include \
  zip-ffi/tests/header_smoke.c target/debug/libzip_ffi.a \
  -lc++ -framework CoreFoundation -o /tmp/zip_ffi_smoke
/tmp/zip_ffi_smoke
cargo run -p zip-cli -- about:blank
```

The CLI prints the event sequence for one navigation, including the document
title, and exits non-zero for unsupported URLs. The C smoke test links against
the real static library and checks events, page state, URL copying and error
mapping. On macOS, link without `-ldl`, and add
`-lc++ -framework CoreFoundation`, because the static library carries V8. CI
adds the Linux system libraries.

## Documentation

- [`AGENTS.md`](AGENTS.md): short operating rules for AI agents.
- [`docs/`](docs/): the charter, split by subject.
- Local `AGENTS.md` files in each crate: responsibilities, invariants and tests.
- [`docs/wpt-status.md`](docs/wpt-status.md): every WPT part that runs, the
  counts of the last run and what does not run yet.
- [`tests/README.md`](tests/README.md): conformance test policy.
- [`tests/zip-expectations/README.md`](tests/zip-expectations/README.md):
  expectation and result file format.
