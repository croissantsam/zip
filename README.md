# Zip

Zip is an independent web browser engine written in Rust, with a native Swift
macOS shell written in SwiftUI. The engine must stay platform independent,
headless capable and embeddable through a stable public API.

The full project charter is [`instruction.md`](instruction.md), which links its
parts under [`docs/`](docs/).

## Status: M0 complete, M1 and M2 in progress, M3 started, M6 and M7 early

M0 foundation:

- `zip-base`: identifiers, generational arenas, string interning and units.
- `zip-engine`: embedding API with browser contexts, pages, viewport state,
  ordered lifecycle events and bounded object counts.
- `zip-ffi`: stable C ABI and public C header.
- `zip-cli`: headless application that drains engine events and prints them.
- CI and the `zip-conformance` expectation checker.

M1:

- `zip-net`: absolute URL parsing with relative resolution, data URLs, HTML
  byte decoding, an HTTP/1.1 client with TLS for `https:`, a cookie jar and an
  HTTP cache.
- `dom-tree`: the arena document, its nodes, its `TreeSink` and its parse entry
  points. It is the third brick, in `third-party/dom-tree`, and it is published
  on crates.io. The WPT html5lib cases test it over the tree.
- `zip-dom`: re-exports `dom-tree` for the engine and adds the XML entry points.
- `html5lib-parser`: HTML tokenizer and tree builder with active formatting
  elements and the adoption agency. It writes through the `TreeSink` trait and
  has no dependencies, so another project can supply its own tree. It is
  published on crates.io as `html5lib-parser`, and it is the first brick of
  `third-party/`: its own repository, used by path, tested by its own suite.
- The engine parses `about:blank` and non-base64 `data:text/html` URLs into a
  private document. `Page` exposes safe summaries such as the title, document
  presence and the painted canvas; DOM internals stay private.
- Conformance: the pinned WPT checkout lives under `tests/`, and
  `zip-wpt-html-parser` runs the html5lib parser cases natively. Every case
  runs: fragment parsing, the scripting flag and parse-time scripts exist.
  `zip-conformance` compares a run with the recorded expectations. The counts
  are in [`docs/conformance-status.md`](docs/conformance-status.md).

M2 is in progress:

- `zip-css`: the CSS tokenizer, the stylesheet parser and the selector matcher.
  It parses selectors and matches one against element facts; it never reads the
  DOM.
- `zip-style`: the cascade and the computed styles of 100 properties. It walks
  the document once, so a parent is always computed before its children. It
  reads the `style` attribute and expands the `margin`, `padding`, `background`,
  `border` and `border-radius` shorthands.
- `zip-layout`: block layout with inline text in Ahem metrics, margins, padding,
  borders, `position` and `overflow`.
- Value parsing is partial: colors, lengths, the border and background parts
  and the text properties have readers. Other values stay text.

M3 has started early with JavaScript. `zip-js` runs page scripts through V8,
the `v8` crate at version 158.1.0, and `zip-engine` re-exports its realm:

- `Page::run_script` runs one script in a fresh realm against the page's
  private document. `Page::open_script_realm` keeps one realm open across
  evaluations, so globals and promise jobs persist. Both report the completion
  text, the `document.write` counts and the number of nodes added.
- A script sees `document` and the DOM: `Node`, `Element`, the selectors,
  ranges, `TreeWalker`, `MutationObserver` and the rest of the binding surface.
- A script sees the DOM event system: `Event`, `CustomEvent` and `EventTarget`,
  with `addEventListener`, `removeEventListener` and `dispatchEvent`. A
  dispatch runs the capture, target and bubble phases over the node ancestors
  and `document`, and `preventDefault`, `stopPropagation` and
  `stopImmediatePropagation` set the standard flags.
- The HTML parser runs the `script` elements of a document when its host passes
  a script runner. The WPT runner passes one, so its scripted cases run.
- The page also gets `fetch`, `XMLHttpRequest`, `URL`, `URLSearchParams`,
  `document.cookie`, `btoa` and `atob`, `Blob`, `TextEncoder`, `TextDecoder`
  and `iframe` documents. `Page::set_network` gives a page its transport:
  `HttpNetwork` starts one socket worker and `SharedNetwork` lends one network
  to many pages.
- Navigation does not run page scripts yet, and `zip-ffi` does not expose
  scripts.

The HTML support is a subset. The full named character reference table is
missing. Network navigation and rendering surfaces are not implemented. The
first paint slice paints block boxes and Ahem text, and `zip-shell/` opens one
window over the `zip-ffi` pixel call. Do not describe Zip as a working browser.

## Layout

```text
zip-base/      Common value types
zip-net/       URL parsing, data URLs, HTML decoding, HTTP client, cookies, cache
zip-css/       CSS tokenizer and parser
zip-style/     Selector matching, cascade and computed styles
zip-layout/    Block layout, inline text in Ahem metrics, position and overflow
zip-paint/     Canvas and painter: layout boxes to pixels
zip-js/        JavaScript realm and DOM bindings for page scripts
zip-dom/       Re-export of the DOM brick, plus the XML entry points
third-party/   Bricks: crates a suite tests whole, each in its own repository
third-party/html5lib-parser/
                      HTML tokenizer and tree builder
third-party/whatwg-url-parser/
                      URL parser with relative resolution
third-party/dom-tree/
                      Arena DOM tree and its parser sink
third-party/markup-validator/
                      Markup checker over dom-tree
zip-engine/    Engine embedding API
zip-ffi/       C ABI used by external embedders
zip-cli/       Headless browser application
zip-shell/     SwiftUI macOS application; calls zip-ffi only
docs/          Parts of the project charter
tests/         Pinned WPT suite, expectations, checker and runners
```

The dependency direction is one way:

```text
zip-cli, zip-ffi ─> zip-engine
zip-engine ─> zip-base, zip-dom, zip-js, zip-layout, zip-net, zip-paint
zip-dom    ─> dom-tree ─> html5lib-parser
zip-net    ─> whatwg-url-parser
zip-wpt-validator ─> markup-validator ─> dom-tree
zip-js     ─> v8, zip-dom, zip-net, zip-style, html5lib-parser
zip-layout ─> zip-base, zip-dom, zip-style
zip-paint  ─> zip-base, zip-layout
zip-style  ─> zip-css, zip-dom
zip-css    (no dependencies)
```

`zip-engine` must never depend on `zip-ffi`, and no engine crate may depend on
the shell or on macOS types.

## Libraries we develop

Some parts of the engine are small crates of their own. Each one is published
and has its own GitHub repository, so any project can use it without Zip.

| Crate | What it does | Source |
|---|---|---|
| `html5lib-parser` | HTML tokenizer and tree builder, over any `TreeSink` | [github.com/croissantsam/html5lib-parser](https://github.com/croissantsam/html5lib-parser) ([crates.io](https://crates.io/crates/html5lib-parser)) |
| `whatwg-url-parser` | WHATWG URL parser with relative resolution | [github.com/croissantsam/whatwg-url-parser](https://github.com/croissantsam/whatwg-url-parser) ([crates.io](https://crates.io/crates/whatwg-url-parser)) |
| `dom-tree` | Arena DOM tree and `TreeSink` for an HTML parser | [github.com/croissantsam/dom-tree](https://github.com/croissantsam/dom-tree) ([crates.io](https://crates.io/crates/dom-tree)) |

More libraries will come: the selector matcher against WPT `css/selectors/` is
the next candidate. The wrapper crates `zip-*` are part of the engine and are
not new libraries.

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
cargo run -p zip-wpt-harness -- fetch --out target/wpt.fetch.results
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.fetch.expectations \
  --results target/wpt.fetch.results --complete
cargo run -p zip-wpt-url -- --out target/wpt.url.results
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.url.expectations \
  --results target/wpt.url.results --complete
cargo run -p zip-wpt-reftest -- --out target/wpt.reftest.results
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.reftest.expectations \
  --results target/wpt.reftest.results --complete
cargo build -p zip-ffi
cc -std=c11 -Wall -Wextra -Werror -I zip-ffi/include \
  zip-ffi/tests/header_smoke.c target/debug/libzip_ffi.a \
  -lc++ -framework CoreFoundation -o /tmp/zip_ffi_smoke
/tmp/zip_ffi_smoke
cargo run -p zip-cli -- about:blank
```

### Compiler cache

`.cargo/config.toml` sends every `rustc` call through
[sccache](https://github.com/mozilla/sccache), so a rebuild after a branch
switch or a `cargo clean` reuses the earlier objects, including the C++ build
of V8. Install it once:

```sh
cargo install sccache    # or: brew install sccache
```

The config turns incremental compilation off, because sccache does not cache
it. Check the hit rate, and reset it, with `sccache --show-stats` and
`sccache --zero-stats`. Without sccache installed, a cargo command stops with
`No such file or directory`; prefix it with `CARGO_BUILD_RUSTC_WRAPPER=` to
build without the cache. CI does the same through
`mozilla-actions/sccache-action`, with the GitHub Actions cache as storage.

Bricks under `third-party/` find the same config, because Cargo reads the
configuration of the parent directories.

The CLI prints the event sequence for one navigation, including the document
title, and exits non-zero for unsupported URLs. The C smoke test links against
the real static library and checks events, page state, URL copying and error
mapping. On macOS, link without `-ldl`, and add
`-lc++ -framework CoreFoundation`, because the static library carries V8. CI
adds the Linux system libraries.

## Documentation

- [`AGENTS.md`](AGENTS.md): short operating rules for AI agents.
- [github.com/croissantsam/html5lib-parser](https://github.com/croissantsam/html5lib-parser),
  [github.com/croissantsam/whatwg-url-parser](https://github.com/croissantsam/whatwg-url-parser)
  and [github.com/croissantsam/dom-tree](https://github.com/croissantsam/dom-tree):
  the libraries we publish.
- [`docs/`](docs/): the charter, split by subject.
- Local `AGENTS.md` files in each crate: responsibilities, invariants and tests.
- [`docs/conformance-status.md`](docs/conformance-status.md): every test suite,
  runner, count and known gap.
- [`tests/README.md`](tests/README.md): conformance test policy.
- [`tests/zip-expectations/README.md`](tests/zip-expectations/README.md):
  expectation and result file format.

## License

MIT. See [`LICENSE`](LICENSE).
