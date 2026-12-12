# zip-conformance

## Responsibility

Tracks conformance expectations for the WPT and Test262 suites. It parses the
versioned expectation files under `tests/zip-expectations/`, parses the results
file that a suite runner writes, and compares the two. It fails a run on an
unexpected failure, reports an unexpected pass and checks that both files pin
the same suite revision.

It runs no test suite itself, reads no web content and knows no engine type.
Suite runners arrive with the WPT and Test262 integration.

## Public API

- `parse_expectations`, `ExpectationFile`, `Expectation`, `ExpectedStatus`.
- `parse_results`, `ResultFile`, `Observation`, `ObservedStatus`.
- `compare`, `Comparison`, `CompareError`.
- `FormatError`: typed failures for both file kinds.

## Invariants

- Both files start with `suite` and `revision`. The revision is a lowercase
  forty character commit hash, so a suite cannot silently move.
- Every expectation has an owner handle (`@name`) and a non-empty reason.
- Test paths are suite-relative: no leading `/`, no `\`, no empty or dot
  segment, no whitespace. A path appears once per file.
- `compare` rejects a suite or revision mismatch before it looks at outcomes.
- An unexpected failure fails the comparison. An unexpected pass is reported
  and does not fail it. A recorded failure that the runner skipped is counted
  as `skipped_by_runner`, and a recorded skip that the runner executed is
  counted as a stale skip; both are reported and neither fails the run.
- A recorded expectation without a result fails only a complete run. Pull
  request subsets stay green; the nightly full run uses `--complete`.
- The crate has no dependencies and forbids `unsafe`.

## Module layout

| File | Responsibility |
|---|---|
| `src/lib.rs` | Crate docs, modules, re-exports |
| `src/format.rs` | `FormatError`, token splitting, name, pin, path and owner rules |
| `src/expectations.rs` | Expectation file parser |
| `src/results.rs` | Results file parser and outcome map |
| `src/compare.rs` | Comparison rules and `Comparison` |
| `src/cli.rs` | Argument parsing for the binary |
| `src/main.rs` | `check` and `compare` commands, exit codes, output |

## Dependencies

None. Do not add a table parser or a serialization crate while a line format
covers the need.

## Tests

```sh
cargo test -p zip-conformance
cargo clippy -p zip-conformance --all-targets -- -D warnings
cargo run -p zip-conformance -- check
```

Unit tests cover the file rules, the comparison outcomes and the command line.
Work test-first (§16): write the failing test, then the change.
`tests/expectation_flow.rs` keeps the format documented in
`tests/zip-expectations/README.md` parseable.
