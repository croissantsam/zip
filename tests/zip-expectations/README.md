# Conformance expectations

Versioned expectation files for the pinned WPT and Test262 suites. One file per
suite, named `<suite>.expectations`, plus one results file per run, written by
the suite runner.

No expectation file exists yet, because no suite is pinned yet. A file appears
together with its submodule, as described below.

## Why these files exist

The test policy (`docs/07-testing.md` §16, `tests/README.md`) says:

- Never change an upstream test to make Zip pass.
- Record every known failure with a reason and an owner.
- An unexpected failure fails CI. An unexpected pass is reported.
- Pull requests run a fast relevant subset; the full suite runs periodically.

An expectation file is the record. `zip-conformance` compares it with a run and
enforces the rule. A failing test is never skipped silently.

## Expectation file format

`tests/zip-expectations/wpt.expectations`:

```text
# zip-conformance expectations v1
suite wpt
revision 1b2c3d4e5f60718293a4b5c6d7e8f90123456789
fail html/syntax/parsing/template.html @html templates are not parsed yet
skip css/selectors/has.html @css selectors are not parsed yet
```

Rules:

- `#` starts a comment. Blank lines are ignored.
- `suite NAME` is required, once. Use `wpt` or `test262`.
- `revision PIN` is required, once. It is the lowercase forty character commit
  hash that the suite submodule is checked out at.
- `fail PATH OWNER REASON` records a test that runs and fails.
- `skip PATH OWNER REASON` records a test that is not run yet.
- `PATH` is relative to the suite root. It has no leading `/`, no `\`, no empty
  or dot segment and no whitespace.
- `OWNER` is a handle that starts with `@`, such as `@html` or `@css.layout`.
- `REASON` is free text and must not be empty.

A path appears once per file. Add an entry only with the suite revision that
reproduces it.

## Results file format

A suite runner writes it after one run:

```text
# zip-conformance results v1
suite wpt
revision 1b2c3d4e5f60718293a4b5c6d7e8f90123456789
pass html/syntax/parsing/basic.html
fail html/syntax/parsing/template.html
skip css/selectors/has.html
```

`suite` and `revision` are required and must match the expectation file. Every
result names `pass`, `fail` or `skip` and a path. A `skip` line may carry a
reason.

## Commands

```sh
# Validate every expectation file and list its entries.
cargo run -p zip-conformance -- check

# Compare one run with its expectation file. A fast subset may leave entries out.
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.expectations \
  --results target/conformance/wpt.results

# Nightly full run: every recorded expectation must have a result.
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.expectations \
  --results target/conformance/wpt.results \
  --complete
```

Exit codes: `0` success, `1` unexpected failure, missing result in a complete
run, or an unreadable file, `2` a command line usage error.

A recorded failure that the runner skipped is counted as `skipped_by_runner`,
and a recorded skip that the runner executed is counted as a stale skip. Both
are reported and neither fails the run. Remove a stale skip once the test runs
for real.

## Pinning a suite

The suites are exact upstream commits, never a branch:

```sh
git submodule add https://github.com/web-platform-tests/wpt tests/wpt
git -C tests/wpt checkout <pin>
git -C tests/wpt log -1 --format=%H    # the value for the revision line

git submodule add https://github.com/tc39/test262 tests/test262
git -C tests/test262 checkout <pin>
```

Then add `tests/zip-expectations/<suite>.expectations` with the same `suite`
and `revision` values. Update the `revision` line and the submodule together;
`zip-conformance compare` rejects a run whose pin differs.
