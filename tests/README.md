# Conformance tests

This directory holds the conformance test infrastructure: the policy, the
versioned expectation files and the checker that compares a run with them.

The WPT and Test262 suites are not present yet. HTML parser and engine coverage
currently comes from focused crate tests. Test262 arrives with milestone M3.

```text
tests/
  README.md                    This policy
  zip-expectations/            Versioned expectation files and their format
  tools/zip-conformance/       Expectation checker (workspace crate)
  wpt/                         Pinned WPT submodule, added with the WPT runner
  test262/                     Pinned Test262 submodule, added with M3
```

No other tooling exists yet. The suite runners, `tests/tools/wptrunner-zip/` and
the Test262 harness, arrive with the suites they drive.

## Policy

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

## Current automated checks

Until the suites land, correctness is covered by crate unit and integration
tests, the expectation files and CI:

```sh
cargo test --workspace
cargo clippy --workspace --all-targets -- -D warnings
cargo run -p zip-conformance -- check
```

The C ABI check lives in `zip-ffi/tests/header_smoke.c`. CI links it against
the static library and runs it.

Because no expectation file exists yet, `check` reports an empty directory and
exits with `0`. When a suite is pinned, CI also runs its subset and compares the
results. The full nightly run adds `--complete`.
