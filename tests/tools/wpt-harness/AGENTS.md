# zip-wpt-harness

## Responsibility

Runs the WPT `testharness.js` document cases against the Zip engine. It serves
one WPT checkout over a loopback HTTP server, loads each document test over that
server, extracts its scripts, and runs `testharness.js` plus the test scripts
through `zip_engine::Page::open_script_realm`. It writes one record per test file
in the `zip-conformance` results format.

It runs `.html`, `.xhtml`, `.svg`, `.xml`, `.any.js` and `.window.js` files. A
script-only test gets the document the WPT server builds for it, so
`fetch/api/` cases run as pages.

It runs no rendering and no worker tests. It owns no script engine: V8 belongs
to `zip-engine`. The runner keeps one script realm open per file, calls
`ScriptRealm::pump` and then drives the timer queue one delay at a time, so V8
runs promise jobs between steps and page network work advances.

## Public API

- `run_suite(suite, directory, revision)`: run one suite-relative directory.
- `RunSummary`, `FileOutcome`: per-file counts, the first failure and the
  results file.
- `HarnessServer`: the server alone, with `origin` and `second_origin`, so a
  client can read a handler or an `.asis` reply without a run.
- `--serve`: the command line that starts `HarnessServer` and waits. It prints
  two origins and needs no directory.
- `RunError`: typed start and read failures.

## Invariants

- The server binds `127.0.0.1` only and refuses paths with `..` or empty
  segments, so a test cannot read outside the checkout.
- Test files and their scripts are loaded over HTTP. The engine reads nothing
  for a frame: the runner gives the page a frame loader, which reads the frame's
  `src` inside the checkout and nothing else. A frame URL is either absolute on
  the server or relative to the test file; a path with `..`, or one that is not
  a file, gives an empty frame document.
- There is one result per test file, in path order. A file passes only when it
  declared at least one test, every test passed and no script threw.
- A file the harness cannot run yet is a `skip` with a reason. A file with a
  failing or timed-out test is a `fail`.
- `testharnessreport.js` is not run: it reports only to a parent browser.
  The harness disables `testharness.js` output and reads results with
  `add_result_callback` and `add_test_state_callback`.
- The harness keeps the name and message of the first failed test, thrown
  script or timer. `--details` appends it to the file line, and `--failures`
  prints one line per failed file.
- A `.headers` sidecar is sent as written. A shorter `Content-Length` cuts the
  body, because no client reads past the declared length and the harness loads
  a document to the end of the stream; `fetch/content-length/content-length.html`
  needs that cut. A longer one goes out unchanged, so the client sees a short
  body.
- Timers run shortest delay first, and promise jobs run after each evaluation.
  A `promise_test` can therefore make progress between steps. A test that waits
  for a page API the engine lacks still times out.
- XML documents (`.xhtml`, `.svg`, `.xml`) run as test documents through the
  XML parser, and a support document with no harness is a skip, not a failure.
  A test that needs HTTPS is skipped. A `.sub.` resource runs: the server fills
  its `{{...}}` placeholders itself.
- The server answers like the WPT server where a case can see it: a `.headers`
  sidecar rewrites the headers of its resource, a `.asis` file goes on the wire
  byte for byte, and a `*.py` handler runs through `python3` with the surface of
  `src/http/python.rs` and a 10 second limit. `?status=` and `?delay=` are the
  only helpers outside that rule; a case uses the suite's own handler when it
  has one. A handler that writes through `response.writer` owns the whole
  reply, status line included.
- The server listens on two loopback ports, and the second port is a second
  origin. `{{ports[http][0]}}` and `{{ports[http][1]}}` name them. Every host
  substitution is `127.0.0.1`, because this machine has no `web-platform.test`
  DNS: a case that needs a second host name fails, and a case that needs a
  second origin uses the second port.
- One `.any.js` file gets the `self.GLOBAL` object of a window run, so
  `self.GLOBAL.isWorker()` answers. A `.window.js` file gets the window
  document without it, as the WPT server builds it.
- The runner calls `ScriptRealm::pump` before each timer step, so page network
  work advances between steps. The realm starts a request through the
  `zip_js::Network` the host gave it, and `pump` settles its promise.

## Module layout

| File | Responsibility |
|---|---|
| `src/lib.rs` | Crate docs and modules |
| `src/discover.rs` | Recursive file discovery and skip classification |
| `src/http/mod.rs` | Loopback server on two ports, request model, HTTP client |
| `src/http/handlers.rs` | Static file, `.headers` sidecar, `.asis`, `{{...}}` substitution |
| `src/http/python.rs` | `*.py` handler run through `python3` |
| `src/scripts.rs` | Script extraction and URL resolution |
| `src/harness.js` | Window globals, timer queue, result collector, first failure |
| `src/runner.rs` | Suite run, frame source loader, report parsing and results file |
| `src/main.rs` | Command line |

## Commands

```sh
cargo test -p zip-wpt-harness
cargo clippy -p zip-wpt-harness --all-targets -- -D warnings
cargo run -p zip-wpt-harness -- dom --out target/wpt.dom.results --details
cargo run -p zip-wpt-harness -- dom --failures

# Serve the checkout and read one resource with curl, before a case uses it.
cargo run -p zip-wpt-harness -- --serve
curl -i 'http://127.0.0.1:PORT/fetch/content-length/resources/content-length.py?length=Content-Length:%2042'
```

There is no test of this tool. The suite is its check: run `zip-wpt-harness`
and `zip-conformance compare` as above.
