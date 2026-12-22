# `svg/` conformance

[Back to the conformance index](README.md)

1,587 test files: 1,326 pass, 105 fail, 156 skip, 0 not run. Remaining: 261 (0.8 % of all remaining).

Run of 2026-12-22 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

### testharness

From `target/wpt.svg.results` (the last full area run). Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results file credits every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `svg/` | 2 | 1 | 1 | 0 |
| `svg/animations` | 339 | 307 | 1 | 31 |
| `svg/as-image` | 8 | 0 | 0 | 8 |
| `svg/coordinate-systems` | 43 | 11 | 1 | 31 |
| `svg/crashtests` | 26 | 0 | 0 | 26 |
| `svg/embedded` | 38 | 4 | 0 | 34 |
| `svg/extensibility` | 27 | 8 | 0 | 19 |
| `svg/fonts` | 4 | 3 | 0 | 1 |
| `svg/geometry` | 86 | 61 | 0 | 25 |
| `svg/import` | 513 | 0 | 0 | 513 |
| `svg/interact` | 46 | 34 | 10 | 2 |
| `svg/layout` | 13 | 0 | 0 | 13 |
| `svg/linking` | 99 | 26 | 0 | 73 |
| `svg/painting` | 225 | 70 | 1 | 154 |
| `svg/path` | 75 | 48 | 2 | 25 |
| `svg/print` | 1 | 0 | 0 | 1 |
| `svg/pservers` | 54 | 12 | 0 | 42 |
| `svg/render` | 33 | 2 | 1 | 30 |
| `svg/scripted` | 11 | 10 | 0 | 1 |
| `svg/shapes` | 36 | 4 | 3 | 29 |
| `svg/struct` | 94 | 35 | 1 | 58 |
| `svg/styling` | 122 | 20 | 0 | 102 |
| `svg/svg-in-svg` | 1 | 1 | 0 | 0 |
| `svg/text` | 157 | 56 | 2 | 99 |
| `svg/top-level-document` | 1 | 0 | 0 | 1 |
| `svg/types` | 108 | 106 | 0 | 2 |
| **Total** | **2162** | **819** | **23** | **1320** |

### reftests

From `target/wpt.svg-reftest.results` (the last full area run). Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results file credits every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `svg/animations` | 21 | 16 | 0 | 5 |
| `svg/as-image` | 4 | 0 | 1 | 3 |
| `svg/coordinate-systems` | 31 | 20 | 5 | 6 |
| `svg/embedded` | 33 | 13 | 9 | 11 |
| `svg/extensibility` | 19 | 1 | 13 | 5 |
| `svg/fonts` | 1 | 1 | 0 | 0 |
| `svg/geometry` | 25 | 21 | 0 | 4 |
| `svg/interact` | 1 | 0 | 0 | 1 |
| `svg/layout` | 13 | 7 | 2 | 4 |
| `svg/linking` | 72 | 62 | 5 | 5 |
| `svg/painting` | 151 | 117 | 20 | 14 |
| `svg/path` | 24 | 23 | 1 | 0 |
| `svg/print` | 1 | 1 | 0 | 0 |
| `svg/pservers` | 42 | 32 | 6 | 4 |
| `svg/render` | 30 | 18 | 10 | 2 |
| `svg/scripted` | 1 | 1 | 0 | 0 |
| `svg/shapes` | 29 | 22 | 1 | 6 |
| `svg/struct` | 56 | 46 | 5 | 5 |
| `svg/styling` | 99 | 63 | 12 | 24 |
| `svg/text` | 89 | 34 | 1 | 54 |
| `svg/top-level-document` | 1 | 0 | 0 | 1 |
| **Total** | **743** | **498** | **91** | **154** |

## Commands

```sh
tests/tools/run-subdir.sh --list svg
tests/tools/run-subdir.sh svg/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.svg-reftest.expectations`, `tests/zip-expectations/wpt.svg.expectations`.
