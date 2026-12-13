# zip-wpt-harness

## Responsibility

Runs the WPT `testharness.js` document cases against the Zip engine. It serves
one WPT checkout over a loopback HTTP server, loads each document test over that
server, extracts its scripts, and runs `testharness.js` plus the test scripts
through `zip_engine::Page::open_script_realm`. It writes one record per test file
in the `zip-conformance` results format.

It runs no network navigation, no rendering and no worker tests. It owns no
script engine: V8 belongs to `zip-engine`. The runner keeps one script realm
open per file and drives the timer queue one delay at a time, so V8 runs promise
jobs between steps.

## Public API

- `run_suite(suite, directory, revision)`: run one suite-relative directory.
- `RunSummary`, `FileOutcome`: per-file counts, the first failure and the
  results file.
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
- Timers run shortest delay first, and promise jobs run after each evaluation.
  A `promise_test` can therefore make progress between steps. A test that waits
  for a page API the engine lacks still times out.
- XML documents (`.xhtml`, `.svg`, `.xml`), script-only tests and tests that
  need HTTPS or server templating are skipped, not failed.

## Module layout

| File | Responsibility |
|---|---|
| `src/lib.rs` | Crate docs and modules |
| `src/discover.rs` | Recursive file discovery and skip classification |
| `src/http.rs` | Loopback server and HTTP client |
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
```

Work test-first (§16). The unit tests build a temporary checkout with passing,
failing and promise-created tests, and check the results round trip.
