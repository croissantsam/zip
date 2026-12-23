# `wai-aria/` conformance

[Back to the conformance index](README.md)

270 test files: 23 pass, 14 fail, 233 skip, 0 not run. Remaining: 247 (0.7 % of all remaining).

Run of 2026-12-22 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

From `target/wpt.wai-aria.results` (the last full area run). Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results file credits every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `wai-aria/` | 1 | 0 | 1 | 0 |
| `wai-aria/aria-actions` | 7 | 0 | 7 | 0 |
| `wai-aria/checked` | 1 | 0 | 1 | 0 |
| `wai-aria/heading` | 2 | 0 | 2 | 0 |
| `wai-aria/manual` | 233 | 0 | 0 | 233 |
| `wai-aria/pressed` | 1 | 0 | 1 | 0 |
| `wai-aria/role` | 24 | 23 | 1 | 0 |
| `wai-aria/subtree` | 1 | 0 | 1 | 0 |
| **Total** | **270** | **23** | **14** | **233** |

## Commands

```sh
tests/tools/run-subdir.sh --list wai-aria
tests/tools/run-subdir.sh wai-aria/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.wai-aria.expectations`.
