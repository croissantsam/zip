# `mathml/` conformance

[Back to the conformance index](README.md)

500 test files: 335 pass, 128 fail, 37 skip, 0 not run. Remaining: 165 (0.5 % of all remaining).

Run of 2026-12-24 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

### testharness

From `target/wpt.mathml.results` (the last full area run). Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results file credits every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `mathml/crashtests` | 114 | 0 | 0 | 114 |
| `mathml/presentation-markup` | 307 | 102 | 16 | 189 |
| `mathml/relations` | 196 | 75 | 24 | 97 |
| **Total** | **617** | **177** | **40** | **400** |

### reftests

From `target/wpt.mathml-reftest.results` (the last full area run). Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results file credits every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `mathml/presentation-markup` | 188 | 118 | 43 | 27 |
| `mathml/relations` | 95 | 40 | 45 | 10 |
| **Total** | **283** | **158** | **88** | **37** |

## Commands

```sh
tests/tools/run-subdir.sh --list mathml
tests/tools/run-subdir.sh mathml/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.mathml-reftest.expectations`, `tests/zip-expectations/wpt.mathml.expectations`.
