# Zip

> An independent web browser engine, built from scratch in Rust — platform
> independent, embeddable, and measured against the web platform
> specifications themselves.

Zip is a web browser engine written in Rust, with a small native SwiftUI
application on macOS that hosts it. The engine is the project; the macOS app
is only one way to show it. The engine knows nothing about Swift, AppKit or
windows: it parses, styles, lays out and paints pages headlessly, and exposes
that work through a stable embedding API — a friendly C ABI for embedders,
and a Swift shell that consumes the engine through that ABI and nothing else.

This README is the front door. The full project charter is
[`instruction.md`](instruction.md), split into parts under [`docs/`](docs/);
the short daily rules for agents (and humans working alongside them) live in
[`AGENTS.md`](AGENTS.md).

## Contents

- [Try it](#try-it)
- [Why Zip exists](#why-zip-exists)
- [What's inside](#whats-inside)
- [The bricks](#the-bricks)
- [How correctness is decided](#how-correctness-is-decided)
- [Building and testing](#building-and-testing)
- [Status](#status)
- [Community](#community)
- [Documentation](#documentation)
- [License](#license)

## Try it

You need Rust 1.85 or newer (the workspace is edition 2024). Everything else
follows from Cargo.

Run the headless browser application on a page:

```sh
cargo run -p zip-cli -- about:blank
```

It navigates, drains the engine's lifecycle events and prints them, title
included. Engine navigation is synchronous today and accepts `about:blank`
and non-base64 `data:text/html` URLs.

Or open the macOS shell — one window, painted by the engine through
`zip-ffi`:

```sh
./zip-shell/build.sh --open
```

A friendly warning, up front: Zip is an engine **under construction**, not
yet a browser you would browse with every day. Network navigation and
rendering surfaces are still arriving. What exists already is the foundation
below, growing milestone by milestone — and every claim about it is backed
by a conformance suite you can run yourself.

## Why Zip exists

Most engines are the product of decades of accumulated code. Zip starts from
the other end:

- **Independent.** No borrowed engine core. The parser, the DOM, the CSS
  cascade, layout, paint and the JavaScript realm are written here, in Rust
  (V8, the cross-platform JavaScript engine, is the one large C++ dependency,
  and it is allowed).
- **Spec-first.** When in doubt, the specifications decide — concretely, the
  Web Platform Tests (WPT) decide. If a suite case covers a behavior, that
  case is the test to pass, before and after a change.
- **Embeddable by design.** A page owns its document privately; embedders see
  only safe summaries such as the title and the painted pixels, never DOM,
  CSS or layout internals. The engine must never depend on the shell, on
  SwiftUI, or on macOS types.
- **Fast and light, measurably.** Speed and low memory use are goals on the
  same footing as correctness: as fast as possible while using as little RAM
  as possible. Compact structures, reused allocations, bounded caches, a
  small bounded set of threads — and measurements (RSS, allocations, peak
  memory, benchmark suites) behind every claim. The rules are owned by
  §12–§14 in [`third-party/raiton-engine/docs/06-runtime-memory-performance.md`](third-party/raiton-engine/docs/06-runtime-memory-performance.md).
- **Small pieces, published.** Whatever part a single test suite can verify
  on its own becomes a standalone crate — a “brick” — in its own repository,
  usable by any project without Zip.

## What's inside

The engine, called Raiton, is a workspace of small crates in its own
repository, `third-party/raiton-engine`, used by the browser by path. Each
crate has one job:

| Area | Crates | Job |
|---|---|---|
| Foundations | `zip-base` | Identifiers, arenas, interned strings, units |
| Web platform | `zip-net`, `whatwg-url-parser` | URLs, data URLs, HTML byte decoding, HTTP/1.1 client, cookies, cache |
| Documents | `dom-tree`, `zip-dom`, `html5lib-parser` | The arena DOM tree, XML entry points, the HTML tokenizer and tree builder |
| Style | `zip-css`, `zip-style` | CSS tokenizer, parser, selector matcher, cascade and computed styles |
| Visual | `zip-layout`, `zip-paint` | Block layout with inline text, then boxes to pixels |
| Scripts | `zip-js` | The V8 realm and the DOM bindings page scripts run against |
| Embedding | `zip-engine`, `zip-ffi`, `zip-cli`, `zip-shell` | Contexts, pages and navigation lifecycle; the C ABI; the headless app; the SwiftUI macOS app |

Dependencies point one way, from hosts down to foundations — never back:

```text
zip-cli, zip-ffi ─> zip-engine
zip-engine ─> zip-base, zip-dom, zip-js, zip-layout, zip-net, zip-paint
zip-dom    ─> dom-tree ─> html5lib-parser
zip-net    ─> whatwg-url-parser
zip-js     ─> v8, zip-dom, zip-net, zip-style, html5lib-parser
zip-layout ─> zip-base, zip-dom, zip-style
zip-paint  ─> zip-base, zip-layout
zip-style  ─> zip-css, zip-dom
zip-css    (no dependencies)
```

## The bricks

`third-party/` of the Raiton engine repository holds the parts of the engine
that one conformance suite can test whole. Each brick is a small crate in its
own repository, used by path, with its own suite and checks; the case files it
copies from WPT stay read-only inside the brick. Three bricks are published, so
you can use them without Zip:

| Crate | What it does | Source |
|---|---|---|
| `html5lib-parser` | HTML tokenizer and tree builder, over any `TreeSink` | [GitHub](https://github.com/croissantsam/html5lib-parser) · [crates.io](https://crates.io/crates/html5lib-parser) |
| `whatwg-url-parser` | WHATWG URL parser with relative resolution | [GitHub](https://github.com/croissantsam/whatwg-url-parser) · [crates.io](https://crates.io/crates/whatwg-url-parser) |
| `dom-tree` | Arena DOM tree and `TreeSink` for an HTML parser | [GitHub](https://github.com/croissantsam/dom-tree) · [crates.io](https://crates.io/crates/dom-tree) |

A fourth brick, `markup-validator`, checks markup over `dom-tree`. It lives in
its own repository, [`croissantsam/markup-validator`](https://github.com/croissantsam/markup-validator),
used by path under `third-party/raiton-engine/third-party/markup-validator`. The chain of bricks is planned in
[`third-party/raiton-engine/docs/plan/brick-chain-plan.md`](third-party/raiton-engine/docs/plan/brick-chain-plan.md); the next candidate,
once a suite can test it whole, is the selector matcher against
WPT `css/selectors/`.

## How correctness is decided

Zip runs one level of tests: level 3, the conformance suites. There are no
hand-written unit or integration tests to take anyone's word for anything —
the pinned WPT checkout under `third-party/raiton-engine/tests/wpt` is read-only, native runners under
`third-party/raiton-engine/tests/tools` execute the cases, and `zip-conformance` compares each run
against the recorded expectations in `third-party/raiton-engine/tests/zip-expectations/`. A known
failure is recorded there with a reason and an owner; an upstream test is
never edited to make it pass.

The live numbers — suites, runners, counts, completion and gaps — have a
single home: [`third-party/raiton-engine/docs/conformance/README.md`](third-party/raiton-engine/docs/conformance/README.md).
This README deliberately carries none of them, so it never goes stale.

## Building and testing

The everyday browser checks:

```sh
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
cargo run -p zip-cli -- about:blank
```

The engine checks and the conformance suites run in the engine repository:

```sh
cd third-party/raiton-engine
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
cargo run -p zip-conformance -- check
cargo run -p zip-wpt-html-parser -- --out target/wpt.results
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.expectations \
  --results target/wpt.results --complete
```

The full command list — every suite runner, the C ABI smoke test, the shell
build — is in [`AGENTS.md`](AGENTS.md) and
[`third-party/raiton-engine/AGENTS.md`](third-party/raiton-engine/AGENTS.md).
Bricks under the engine's `third-party/` are excluded from the engine
workspace and run their own checks in their own directory.

Before the first browser build, install the TypeScript build dependency of
the engine: run `npm ci` in `third-party/raiton-engine/zip-js`. The `zip-js`
build script calls Node during `cargo build`.

One setup note: `.cargo/config.toml` routes every `rustc` call through
[sccache](https://github.com/mozilla/sccache), which makes rebuilds after a
branch switch or a `cargo clean` dramatically cheaper, V8's C++ build
included. Install it once with `cargo install sccache` (or
`brew install sccache`). Without it, a Cargo command stops with
`No such file or directory`; prefix commands with
`CARGO_BUILD_RUSTC_WRAPPER=` to build without the cache.
`sccache --show-stats` shows the hit rate.

## Status

The foundation milestone is complete: workspace, core types, embedding API,
C ABI, CLI, CI and the conformance tooling. Since then the engine has grown
slice by slice — the HTML parser with tables, foreign content and fragment
parsing; the DOM bricks; URL parsing and byte decoding; the CSS tokenizer,
parser, matcher, cascade and computed styles; block layout and the first
paint slice; and a JavaScript realm where page scripts run through V8 with
the DOM, events, `fetch`, `XMLHttpRequest` and friends (navigation does not
run page scripts yet). Each piece covers a subset of its specification, not
the whole of it.

Please don't describe Zip as a working browser yet — describe it as what it
is: a browser engine being built in the open, one conformance suite at a
time. Milestones and definitions of done live in
[`third-party/raiton-engine/docs/10-milestones.md`](third-party/raiton-engine/docs/10-milestones.md).

## Community

Zip is built in the open, and newcomers are genuinely welcome — a first
suite case fixed is worth more than a star. Questions and design chat live
in [GitHub Discussions](https://github.com/croissantsam/zip/discussions);
day-to-day conversation happens on the project Discord (invite pinned in
[`docs/community.md`](docs/community.md) as soon as the server opens);
bugs and spec gaps go through the issue templates. Start with
[`CONTRIBUTING.md`](CONTRIBUTING.md) — including the one testing rule,
“WPT decides” — and the [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) that
covers every community space. The full map, rituals and first-step guide
are in [`docs/community.md`](docs/community.md).

## Documentation

- [`instruction.md`](instruction.md) — entry point to the project charter,
  parts under [`docs/`](docs/) (`§1`–`§24`).
- [`AGENTS.md`](AGENTS.md) — short operating rules, layout, and every
  command worth running.
- [`third-party/raiton-engine/docs/conformance/README.md`](third-party/raiton-engine/docs/conformance/README.md) — the single
  record of test suites, counts and known gaps.
- [`third-party/raiton-engine/docs/plan/README.md`](third-party/raiton-engine/docs/plan/README.md) — the index of work plans.
- [`third-party/raiton-engine/tests/README.md`](third-party/raiton-engine/tests/README.md) — conformance test policy;
  [`third-party/raiton-engine/tests/zip-expectations/README.md`](third-party/raiton-engine/tests/zip-expectations/README.md) —
  the expectation file format.
- A local `AGENTS.md` in each crate and brick — responsibilities, invariants
  and the commands that check them.

New here? Start with `instruction.md`, run the html5lib and URL suites, and
read [`third-party/raiton-engine/docs/07-testing.md`](third-party/raiton-engine/docs/07-testing.md) before changing behavior.

## License

MIT. See [`LICENSE`](LICENSE).
