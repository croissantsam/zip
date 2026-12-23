# `png/` conformance

[Back to the conformance index](README.md)

65 test files: 31 pass, 34 fail, 0 skip, 0 not run. Remaining: 34 (0.1 % of all remaining).

Run of 2026-12-23 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

### testharness

From `target/wpt.png.harness.results` (the last full area run). Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results file credits every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `png/` | 4 | 0 | 3 | 1 |
| `png/apng` | 37 | 0 | 0 | 37 |
| `png/errors` | 3 | 0 | 1 | 2 |
| `png/progressive` | 29 | 0 | 0 | 29 |
| **Total** | **73** | **0** | **4** | **69** |

### reftests

From `target/wpt.png.reftest.results` (the last full area run). Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results file credits every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `png/` | 1 | 0 | 1 | 0 |
| `png/apng` | 29 | 29 | 0 | 0 |
| `png/errors` | 2 | 2 | 0 | 0 |
| `png/progressive` | 29 | 0 | 29 | 0 |
| **Total** | **61** | **31** | **30** | **0** |

## Commands

```sh
tests/tools/run-subdir.sh --list png
tests/tools/run-subdir.sh png/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.png-reftest.expectations`, `tests/zip-expectations/wpt.png.expectations`.
