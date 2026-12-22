# `webvtt/` conformance

[Back to the conformance index](README.md)

328 test files: 241 pass, 32 fail, 55 skip, 0 not run. Remaining: 87 (0.3 % of all remaining).

Run of 2026-12-22 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

### testharness

From `target/wpt.webvtt.results` (the last full area run). Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results file credits every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `webvtt/api` | 25 | 25 | 0 | 0 |
| `webvtt/parsing` | 49 | 49 | 0 | 0 |
| `webvtt/rendering` | 258 | 0 | 0 | 258 |
| **Total** | **332** | **74** | **0** | **258** |

### reftests

From `target/wpt.webvtt-reftest.results` (the last full area run). Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results file credits every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `webvtt/rendering` | 254 | 167 | 32 | 55 |
| **Total** | **254** | **167** | **32** | **55** |

## Commands

```sh
tests/tools/run-subdir.sh --list webvtt
tests/tools/run-subdir.sh webvtt/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.webvtt-reftest.expectations`, `tests/zip-expectations/wpt.webvtt.expectations`.
