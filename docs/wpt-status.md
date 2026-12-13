# WPT status

Where Zip stands against the Web Platform Tests (WPT). This page is a report,
not a charter part. The rule that governs the numbers is §16 in
[`07-testing.md`](07-testing.md). The policy is in
[`../tests/README.md`](../tests/README.md).

Counts on this page come from a real run on 2026-12-13 at the pinned WPT commit
`3d7a5a5ccb0373abe7072dab20be08072ac99753`. Take new counts from a new run,
never from this page (§16).

## The suite

WPT is a submodule at `tests/wpt`, pinned to one commit and read-only. At the
pin it holds 78,097 test files (`.html`, `.htm`, `.xhtml`, `.svg`, `.mjs` under
the whole checkout, `tools/` excluded) in 282 top-level directories.

The largest areas by file count:

| Directory | Test files |
|---|---:|
| `css/` | 40,544 |
| `html/` | 12,275 |
| `conformance-checkers/` | 4,172 |
| `svg/` | 2,652 |
| `referrer-policy/` | 1,487 |
| `content-security-policy/` | 994 |
| `mathml/` | 870 |
| `dom/` | 796 |
| `webvtt/` | 591 |

Zip runs two parts of that set today. Each part has a runner, a results file and
a versioned expectation file.

| Part | Runner | Expectation file | Results file |
|---|---|---|---|
| html5lib tree construction | `zip-wpt-html-parser` | `wpt.expectations` | `target/wpt.results` |
| `dom/` `testharness.js` cases | `zip-wpt-harness` | `wpt.dom.expectations` | `target/wpt.dom.results` |

`zip-conformance` compares a run with its expectations. An unexpected failure
fails the run. An unexpected pass is reported and does not fail it. A complete
run also fails when a recorded expectation has no result.

## Status at the pin

| Part | Files run | Checks | Passing | Completion |
|---|---:|---:|---:|---:|
| html5lib parser cases | 62 of 62 | 1,973 cases | 1,973 | 2.5% of WPT |
| `dom/` harness | 36 of 611 run files | 5,866 tests | 676 | 11.5% |

WPT completion counts a whole-suite scope and the passing checks as progress,
so the table above matches [`../README.md`](../README.md#conformance-status).
The parser row divides 1,973 passing cases by 78,097 WPT test files. The `dom/`
row divides 676 passing tests by the 5,866 tests its run files declare.

## Part 1: the html5lib parser cases

`zip-wpt-html-parser` reads `html/syntax/parsing/resources/*.dat`. WPT itself
drives those files through a browser and `test.js`. Zip reads the same files,
parses each case with `zip-html` and compares the tree dump.

- 62 case files, 1,973 cases. Every file passes and every case passes.
- A case marked `#script-on` runs its `script` elements through a small V8
  runtime in the runner, so `document.write` output and script-made DOM changes
  land in the tree as they do in a browser.
- Fragment parsing and the scripting flag are implemented, so no case is
  skipped. The expectation file `wpt.expectations` has no entries.
- One result is written per `.dat` file, which is WPT's own granularity. A file
  passes only when all of its cases pass.

This part is complete. It stays green; a new failure fails CI.

## Part 2: the `dom/` testharness.js cases

`zip-wpt-harness` serves `tests/wpt` over loopback HTTP, loads each document
test, extracts its scripts and runs `testharness.js` and the test scripts
through `zip-engine` on V8. It writes one result per test file.

At the pin it discovers 868 files under `dom/`: 36 pass, 575 fail and 257 are
skipped. Those files declare 5,866 tests: 676 pass, 4,411 fail and 779 time out.

| Directory | Files | Pass | Fail | Skip | Tests | Pass | Fail | Time out |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `dom/` | 12 | 1 | 8 | 3 | 142 | 59 | 82 | 1 |
| `dom/abort` | 9 | 0 | 2 | 7 | 2 | 0 | 2 | 0 |
| `dom/collections` | 13 | 0 | 11 | 2 | 55 | 3 | 52 | 0 |
| `dom/crashtests` | 4 | 0 | 0 | 4 | 0 | 0 | 0 | 0 |
| `dom/events` | 196 | 16 | 148 | 32 | 486 | 155 | 299 | 32 |
| `dom/lists` | 5 | 0 | 5 | 0 | 183 | 140 | 43 | 0 |
| `dom/nodes` | 491 | 19 | 313 | 159 | 4,643 | 317 | 3,581 | 745 |
| `dom/observable` | 34 | 0 | 3 | 31 | 0 | 0 | 0 | 0 |
| `dom/ranges` | 74 | 0 | 68 | 6 | 302 | 1 | 301 | 0 |
| `dom/traversal` | 30 | 0 | 17 | 13 | 53 | 1 | 51 | 1 |
| **Total** | **868** | **36** | **575** | **257** | **5,866** | **676** | **4,411** | **779** |

A test counts as failed or timed out when the page API it waits for does not
exist. Most failures come from DOM and page APIs the engine still lacks:
`Element.querySelector`, `classList`, `MutationObserver`, `Range`,
`TreeWalker`, `iframe`, `window` navigation and historical interfaces. The ones
that time out wait for an event or a promise that never settles.

### Why a file is skipped

| Reason | Files |
|---|---:|
| XML document parsing is not implemented (`.xhtml`, `.svg`, `.xml`) | 90 |
| Script-only test needs the WPT test wrapper (`.any.js`, `.window.js`, `.worker.js`) | 78 |
| Not a `testharness.js` test | 76 |
| Needs HTTPS or server templating (`.https.html`, `.sub.html`) | 13 |

A skip is a record, not a pass. `wpt.dom.expectations` lists every failing file
(575) and every skipped file (257) with a reason and an owner. The 36 passing
files are not listed.

## What does not run yet

- Every other WPT area: `css/` (40,544 files), `svg/`, `mathml/`, `shadow-dom/`,
  `referrer-policy/`, `conformance-checkers/` and the rest of `html/`. Only the
  62 parser case files of `html/` run.
- `.any.js`, `.window.js` and `.worker.js` files, which need the WPT test
  wrapper that turns one script-only file into a document.
- XML documents (`.xhtml`, `.svg`, `.xml`).
- Tests that need HTTPS, server templating or a second origin.

There is no WebDriver harness. No rendering, network navigation or layout test
can run until those milestones exist.

## Test262 is not part of WPT

The pinned Test262 suite (`e4a5a93b`) holds 54,293 test files. The
`zip-test262` runner exists and uses V8, but no case is wired into the
comparison, so README keeps Test262 at 0%. The runner skips `module`, `async`,
agent-blocking, module-resolution, `IsHTMLDDA` and ECMA-402 files and counts one
case per strictness variant.

## Reproduce the numbers

```sh
# Part 1: parser cases, then compare.
cargo run -p zip-wpt-html-parser -- --out target/wpt.results --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.expectations \
  --results target/wpt.results --complete

# Part 2: dom harness, then compare.
cargo run -p zip-wpt-harness -- dom --out target/wpt.dom.results --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.dom.expectations \
  --results target/wpt.dom.results --complete

# The whole-suite scope.
cd tests/wpt && find . -path ./tools -prune -o -type f \
  \( -name '*.html' -o -name '*.htm' -o -name '*.xhtml' \
  -o -name '*.svg' -o -name '*.mjs' \) -print | wc -l
```

`--details` prints the file and test counts of every file. `--failures` prints
the first failure of each failed file, which names the missing API.

## Where the work is

In order of what moves the number most:

1. Page APIs in `zip-engine`: `Element.querySelector` and `classList`,
   the remaining `Node` and `Document` methods, then `MutationObserver` and
   `Range`. These cover most of the 3,581 failing `dom/nodes` tests.
2. Event and window APIs, for the 299 failing `dom/events` tests.
3. A WPT wrapper for `.any.js` and `.window.js`, to run 78 more files.
4. XML document parsing, to run the 90 skipped `.xhtml`, `.svg` and `.xml`
   files.

When a change moves a count, update the table in
[`../README.md`](../README.md#conformance-status), the entry in
`tests/zip-expectations/` and this page in the same change.
