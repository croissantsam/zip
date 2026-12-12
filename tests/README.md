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
```

Both suites are shallow submodules pinned to one commit. The WebDriver harness
for the rest of WPT does not exist yet. The Test262 runner crate (`zip-test262`)
exists and uses V8, but no case is wired into the comparison, so its count is
zero.

## Pins

| Suite | Path | Revision | What runs today |
|---|---|---|---|
| WPT | `tests/wpt` | `4ba20c796fc87ef194d6d1e58c8d9d10ac0b2ad0` | `html/syntax/parsing/resources/*.dat` |
| Test262 | `tests/test262` | `e4a5a93b463b02653ce963c58c9fabbfaec528d3` | No case; the V8 runner exists |

A pin changes in three places together: the submodule checkout, the `revision`
line of `zip-expectations/<suite>.expectations`, and this table. `zip-conformance
compare` rejects a run whose revision differs from the expectation file.

## Policy

- Work test-first. The suites are the reference for correct behavior: when a
  case covers a behavior, that case is the test to pass. See
  `docs/07-testing.md` (§16).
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
```

The runner reads `html/syntax/parsing/resources/*.dat`, which is the html5lib
tree construction corpus that WPT itself drives through a browser and a
JavaScript harness. The runner parses each case with `zip-html` and compares the
tree dump. A case marked `#script-on` runs its `script` elements through a small
V8 runtime in the runner, so `document.write` output and script-made DOM changes
behave as they do in a browser. WPT is never modified. The whole workspace uses
one V8 version, `158.1.0`, from the root `Cargo.toml`.

One record is written per `.dat` file, which is the granularity WPT uses for its
own variants. A file passes only when every case in it passes.

Current state at the pinned WPT revision: 62 files and 1973 cases. All 62 files
pass, with all 1,973 cases. No case is skipped: fragment parsing, the scripting
flag and parse-time scripts exist. The expectation list is empty, so a failure in
any case is reported.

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
