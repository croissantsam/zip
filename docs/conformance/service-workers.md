# `service-workers/` conformance

[Back to the conformance index](README.md)

311 test files: 83 pass, 213 fail, 15 skip, 0 not run. Remaining: 228 (0.7 % of all remaining).

Run of 2026-12-22 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

From `target/wpt.service-workers.results` (the last full area run). Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results file credits every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `service-workers/cache-storage` | 6 | 2 | 3 | 1 |
| `service-workers/service-worker` | 281 | 67 | 205 | 9 |
| **Total** | **287** | **69** | **208** | **10** |

## Commands

```sh
tests/tools/run-subdir.sh --list service-workers
tests/tools/run-subdir.sh service-workers/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.service-workers.expectations`.
