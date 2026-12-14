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
  tools/test262/                Native runner for the Test262 cases
  tools/wpt-html-parser/        Native runner for the html5lib parser cases
  tools/wpt-url/                Native runner for the url/ cases
  tools/wpt-harness/            Browser harness for the dom, html and fetch testharness.js cases
  tools/wpt-reftest/            Native runner for the css reftests
```

[`../docs/conformance-status.md`](../docs/conformance-status.md) reports every
test part that runs, the counts of the last run, every known gap and how to reproduce the
numbers.

Both suites are shallow submodules pinned to one commit. There is no WebDriver
harness yet. `zip-wpt-harness` runs the `testharness.js` document cases of
`dom/` and part of `fetch/` over loopback HTTP. The Test262 runner
(`zip-test262`) runs the pinned cases on V8 and in the Zip host realm, each with
its own expectation file.

## Pins

| Suite | Path | Revision | What runs today |
|---|---|---|---|
| WPT | `tests/wpt` | `3d7a5a5ccb0373abe7072dab20be08072ac99753` | `html/syntax/parsing/resources/*.dat`; `url/`; `dom/`, `domparsing/`, `mathml/`, `html/` and part of `fetch/` through `zip-wpt-harness`; the `css/` reftests through `zip-wpt-reftest` |
| Test262 | `tests/test262` | `e4a5a93b463b02653ce963c58c9fabbfaec528d3` | 53,999 files of 54,293 through `zip-test262`, on V8 and in the Zip host realm; module, async, agent and ECMA-402 files skip |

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

# Run part of the fetch cases and compare them with their expectations.
cargo run -p zip-wpt-harness -- fetch --out target/wpt.fetch.results
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.fetch.expectations \
  --results target/wpt.fetch.results --complete

# Run the domparsing cases and compare them with their expectations.
cargo run -p zip-wpt-harness -- domparsing --out target/wpt.domparsing.results
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.domparsing.expectations \
  --results target/wpt.domparsing.results --complete

# Run the mathml cases and compare them with their expectations.
cargo run -p zip-wpt-harness -- mathml --out target/wpt.mathml.results
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.mathml.expectations \
  --results target/wpt.mathml.results --complete

# Run the other area harnesses and compare each with its expectations.
for area in svg referrer-policy content-security-policy mixed-content \
  service-workers shadow-dom navigation-api webvtt; do
  cargo run -p zip-wpt-harness -- "$area" --out "target/wpt.$area.results"
  cargo run -p zip-conformance -- compare \
    --expectations "tests/zip-expectations/wpt.$area.expectations" \
    --results "target/wpt.$area.results" --complete
done

# conformance-checkers, html and css. The first reports 0 tests.
for area in conformance-checkers html css; do
  cargo run -p zip-wpt-harness -- "$area" --out "target/wpt.$area.results"
  cargo run -p zip-conformance -- compare \
    --expectations "tests/zip-expectations/wpt.$area.expectations" \
    --results "target/wpt.$area.results" --complete
done

# Run the Test262 cases and compare them with their expectations.
cargo run -p zip-test262 -- --max 0 --out target/test262.results
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/test262.expectations \
  --results target/test262.results --complete

# Run the same cases in the Zip host realm, with its own baseline.
cargo run -p zip-test262 -- --host --max 0 --out target/test262.host.results
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/test262.host.expectations \
  --results target/test262.host.results --complete

# Run the url cases and compare them with their expectations.
cargo run -p zip-wpt-url -- --out target/wpt.url.results
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.url.expectations \
  --results target/wpt.url.results --complete

# Render the css reftests and compare them with their expectations.
cargo run -p zip-wpt-reftest -- --out target/wpt.reftest.results
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.reftest.expectations \
  --results target/wpt.reftest.results --complete
```

The browser harness serves `tests/wpt` over loopback HTTP and runs
`testharness.js` through `zip-engine`. Every failure and skip of `dom/` is
recorded in `wpt.dom.expectations`, the `html/` run has
`wpt.html.expectations`, and the `fetch/` run has its own file. The counts of the last run are in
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
