# Conformance tests

This directory holds the pinned conformance suites and the infrastructure that
runs and tracks them.

```text
tests/
  README.md                     This policy
  wpt/                          Pinned WPT submodule
  test262/                      Pinned Test262 submodule
  zip-expectations/             Versioned expectations, one file per suite
  tools/zip-conformance/        Expectation checker (workspace crate)
  tools/wpt-html-parser/        Native runner for the html5lib parser cases
  tools/wpt-url/                Native runner for the url/ cases
  tools/wpt-harness/            Browser harness for the dom testharness.js cases
  tools/wpt-reftest/            Native runner for the css reftests
```

[`../docs/conformance-status.md`](../docs/conformance-status.md) reports every
test part that runs, the counts of the last run, every known gap and how to reproduce the
numbers.

Both suites are shallow submodules pinned to one commit. There is no WebDriver
harness yet. `zip-wpt-harness` runs the `testharness.js` document cases of
`dom/` over loopback HTTP. The Test262 runner crate (`zip-test262`) exists and
uses V8, but no case is wired into the comparison yet.

## Pins

| Suite | Path | Revision | What runs today |
|---|---|---|---|
| WPT | `tests/wpt` | `3d7a5a5ccb0373abe7072dab20be08072ac99753` | `html/syntax/parsing/resources/*.dat`; `url/`; `dom/` through `zip-wpt-harness`; the `css/` reftests are found but not rendered |
| Test262 | `tests/test262` | `e4a5a93b463b02653ce963c58c9fabbfaec528d3` | No case; the V8 runner exists |

A pin changes in three places together: the submodule checkout, the `revision`
lines of the expectation files, and this table. `zip-conformance
compare` rejects a run whose revision differs from the expectation file.

## Policy

- Zip runs level 3 tests only: the suites. When a case covers a behavior,
  that case is the test to pass. See `docs/07-testing.md` (§16).
- Pin every suite to an exact upstream commit as a submodule.
- Never modify upstream test files to make Zip pass.
- Track known failures in versioned expectations under `zip-expectations/`.
  Unexpected failures must fail CI. Unexpected passes must also be reported.
- Keep Test262 infrastructure independent from WPT infrastructure.
- Run a small, relevant subset for pull requests. Run the full suites in
  nightly CI.
- Do not skip a failing test silently. Record it with a reason and an owner.
- Test262 runs against the exact V8 version integrated into Zip.

## Expectation files

One file per suite, `zip-expectations/<suite>.expectations`. It pins the upstream
revision and records known failures and tests that are not run. The format, the
results format and the steps to pin a suite are in
[`zip-expectations/README.md`](zip-expectations/README.md).

## What runs today

```sh
# Validate the expectation files. Needs no suite checkout.
cargo run -p zip-conformance -- check

# Run every HTML parser case of the pinned WPT checkout.
# --details prints the case counts of every file to stderr.
# --failures prints each failing case with its input and first differing line.
cargo run -p zip-wpt-html-parser -- --out target/wpt.results --details --failures

# Compare the run with the recorded expectations.
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.expectations \
  --results target/wpt.results --complete

# Run the dom testharness.js cases and compare them with their expectations.
cargo run -p zip-wpt-harness -- dom --out target/wpt.dom.results
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.dom.expectations \
  --results target/wpt.dom.results --complete

# Run the url cases and compare them with their expectations.
cargo run -p zip-wpt-url -- --out target/wpt.url.results
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.url.expectations \
  --results target/wpt.url.results --complete

# Find the css reftests and compare them with their expectations. They render
# nothing yet: every case is a recorded skip.
cargo run -p zip-wpt-reftest -- --out target/wpt.reftest.results
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.reftest.expectations \
  --results target/wpt.reftest.results --complete
```

The browser harness serves `tests/wpt` over loopback HTTP and runs
`testharness.js` through `zip-engine`. Every failure and skip is recorded in
`wpt.dom.expectations`. The counts of the last run are in
[`../docs/conformance-status.md`](../docs/conformance-status.md).

The runner reads `html/syntax/parsing/resources/*.dat`, which is the html5lib
tree construction corpus that WPT itself drives through a browser and a
JavaScript harness. The runner parses each case with `html5lib-parser` and compares the
tree dump. A case marked `#script-on` runs its `script` elements through a small
V8 runtime in the runner, so `document.write` output and script-made DOM changes
behave as they do in a browser. WPT is never modified. The whole workspace uses
one V8 version, `158.1.0`, from the root `Cargo.toml`.

`html5lib-parser` is the first brick of `third-party/`: a repository of its own,
used by path, with its own suite and its own `cargo test`. A brick is Zip's own
code. It is editable and pushable, and it is not vendor code. The pinned suites
and the case files they supply stay read-only. A parser case that fails is
fixed in the brick, suite first. The rules are in [`../third-party/AGENTS.md`](../third-party/AGENTS.md)
and §4.

One record is written per `.dat` file, which is the granularity WPT uses for its
own variants. A file passes only when every case in it passes.

Current state at the pinned WPT revision: every case file passes, with every
case in them. No case is skipped: fragment parsing, the scripting flag and
parse-time scripts exist. The expectation list is empty, so a failure in any
case is reported. The counts are in
[`../docs/conformance-status.md`](../docs/conformance-status.md).

The first run writes the results file; the expectation list starts from that
output and is then edited by hand. Remove an entry when Zip starts to pass it:
an unexpected pass is reported, and CI stays green.

## Current automated checks

```sh
cargo test --workspace
cargo clippy --workspace --all-targets -- -D warnings
cargo run -p zip-conformance -- check
```

CI also runs the WPT parser cases and the comparison. The C ABI check lives in
`zip-ffi/tests/header_smoke.c`. CI links it against the static library and runs
it.
