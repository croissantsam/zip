# Conformance status

Everything about Zip's tests: the suites, the runners, the result, and what does
not run yet.

The rules live in [`07-testing.md`](07-testing.md) (§16) and
[`../tests/README.md`](../tests/README.md). All counts live in the table below and
nowhere else. Update the table in the same change that moves a number, and keep
the other sections free of counts.

## The record

Counts from a run on 2026-12-14, at the pins below. Take new counts from a new
run, never from this page.

| Suite | Pin | What runs | Passing checks | Completion |
|---|---|---|---|---|
| WPT, html5lib parser cases | `3d7a5a5` | 62 case files, 1,973 cases | 1,973 cases | 2.5% of the 78,097 WPT test files |
| WPT, `url/` cases | `3d7a5a5` | 4 run files, 1,376 cases | 1,376 cases | 100% of the 1,376 cases |
| WPT, `dom/` harness | `3d7a5a5` | 731 run files of 868, 61,627 tests | 59,975 tests | 97% of the 61,627 tests |
| WPT, `fetch/` harness | `3d7a5a5` | 75 run files of 341 recorded, 1,315 tests | 726 tests | 55% of the 1,315 tests |
| WPT, reftests | `3d7a5a5` | 18,990 case files under `css/`: 701 pass, 1,656 fail, 16,633 skip | 701 case files | 3.7% of the 18,990 reftest files |
| Test262 | `e4a5a93b` | No case wired, 54,293 test files | 0 | 0% |

Completion puts the whole suite in the scope and the passing checks in the
progress, so a small advance still shows. Round to the nearest whole percent,
but keep one decimal place while the value is below 10 percent (§16). Keep the
check counts next to the percentage.

The check count grows when a file runs further: a file that stops on a missing
API registers fewer tests. The `dom/` total grew that way, mostly when the
harness started to run each test script as a classic script, so the `var`
globals of `dom/common.js` exist and its range matrices register all their
permutations. It grew again when the harness started to run the `.any.js` and
`.window.js` files and the XML documents, which declare tests of their own.
Compare the passing count first; the percentage moves with both sides.

`wpt.dom.expectations` and `wpt.url.expectations` record every failing and
every skipped file, so CI fails on a new failure and reports a new pass. Zip
runs the parser cases, part of `url/`, part of `dom/` and part of `fetch/`
today, and nothing else of WPT.

The `fetch/` row counts the five directories that run end to end today:
`fetch/api/headers/`, `fetch/api/basic/`, `fetch/api/redirect/`,
`fetch/content-length/` and `fetch/h1-parsing/`. `fetch/http-cache/` runs too
and sits outside the row with `cookies/`, because both wait on page APIs:
their files read `btoa`, `document.cookie` or `location.hostname`, and none of
those bindings exists yet. `wpt.fetch.expectations`
holds all 341 recorded files of the network scope, so the row grows as the rest
of that list starts to run; it is not the whole of `fetch/` yet. A run of `fetch
` as one directory also reaches files with no entry, so it is not a complete
run until that list covers them.

## The suites

Both suites are shallow submodules, pinned to one commit and read-only. Never
edit an upstream case. Record a known failure in `tests/zip-expectations/`
instead.

| Suite | Path | What runs today |
|---|---|---|
| WPT | `tests/wpt` | `html/syntax/parsing/resources/*.dat`; `url/`; `dom/` and part of `fetch/` through `zip-wpt-harness` |
| Test262 | `tests/test262` | No case; the V8 runner exists |

A pin changes in three places together: the submodule checkout, the `revision`
lines of the expectation files, and the pin column above. `zip-conformance
compare` rejects a run whose revision differs from its expectation file.

WPT holds the areas `css/`, `html/`, `svg/`, `mathml/`, `dom/`,
`conformance-checkers/` and many more. `css/` and `html/` are the two largest.
Test262 holds the ECMAScript language and built-in cases under
`tests/test262/test`.

## The tools

| Tool | Job |
|---|---|
| `zip-conformance` | Validates expectation files and compares a run with them |
| `zip-wpt-html-parser` | Runs the html5lib tree construction cases natively |
| `zip-wpt-url` | Runs the `url/` cases against the URL brick |
| `zip-wpt-harness` | Runs the `dom/` `testharness.js` cases over loopback HTTP |
| `zip-wpt-reftest` | Renders and compares the `css/` reftests, and records the reason of every skip |
| `zip-test262` | Runs Test262 cases on V8 |

Each runner writes one results file per run in the `zip-conformance` results
format. A comparison with the expectation file decides pass or fail. A runner
exits `0` when it finished, even when cases failed: failures are data.

## Part 1: the html5lib parser cases

`zip-wpt-html-parser` reads `html/syntax/parsing/resources/*.dat`. WPT itself
drives those files through a browser and `test.js`. Zip reads the same files,
parses each case with `html5lib-parser` and compares the tree dump.

The parser is the brick `third-party/html5lib-parser`, in a repository of its
own. Its own `cargo test` runs the same cases against the copy of the pin that
it carries. This runner is the host's copy: it reads the WPT checkout and
reports through `zip-conformance`. A parser gap is fixed in the brick, suite first,
and not in the runner.

- The dump follows the same harness: `#document` on the first line, one space of
  padding per level after the `|`, attributes on their own lines sorted by name,
  text in quotes, comments as `<!-- data -->`.
- A case marked `#script-on` runs its `script` elements through a small V8
  runtime in the runner, so `document.write` output and script-made DOM changes
  land in the tree as a browser puts them.
- Fragment parsing, the scripting flag and parse-time scripts exist, so no case
  is skipped and the expectation file has no entry.
- One result is written per `.dat` file, which is WPT's own granularity. A file
  passes only when all of its cases pass.

This part is complete and stays green.

## Part 2: the `dom/` testharness.js cases

`zip-wpt-harness` serves `tests/wpt` over loopback HTTP, loads each document
test, extracts its scripts, and runs `testharness.js` plus the test scripts
through `zip-engine` on V8. It writes one result per test file. A file passes
only when it declares a test, every test passes and no script throws.

A test fails when the page API it calls does not exist. It times out when it
waits for an event or a promise that never settles. The usual missing APIs:

- A frame has a realm of its own and one node has one wrapper for the whole
  page, so a frame loads `../common.js`. The five Range content and move
  matrices now pass whole, and no case times out.
- `DOMException` carries its legacy constants, and they are enumerable, because
  `dom/common.js` names the code of a thrown exception with `for (var prop in
  e)`. Without them, 482 checks of `Range-surroundContents` reported the wrong
  error.
- The three `TreeWalker` realm files still fail: they need a realm for a
  document that no `iframe` owns.
- The harness loads `.xhtml`, `.svg` and `.xml` as test documents through the
  XML parser, and the document root is XML kind, so an element name keeps its
  case and the content type is XML. Of the 80 XML files under `dom/nodes`, 38
  pass and 8 fail. A support document with no harness is a skip, not a failure.
  What is left: `matchesTag` lowercases the argument for every element, a node
  name ignores the kind of the root, `lookupPrefix` and `window.frames` are
  missing, `document.contains()` with no argument does not throw,
  `CDATASection` needs a node type in the `dom-tree` brick, and the XML parser
  queues no mutation record.
- The two `Document-characterSet-normalization` files read a resource that the
  WPT server generates from `encoding.py`. The checkout does not hold it, so
  they cannot pass until the harness server builds it. They hold 636 of the
  failing checks.
- The selector matcher lacks `:has()`, `:target` and `:scope` in a detached SVG
  document, and a lone surrogate in a selector does not match the replaced
  character the document stores. That is one check each in `Element-matches`
  and `ParentNode-querySelector-All`.
- A range clone of a character-data node appends the tail inside the clone,
  which costs 32 of the 136 checks of
  `processing-instruction-attributes-clone-and-range`.
- A method that `frame.rs` wraps must report the parameter count of the method
  it wraps, because a case reads `parent.moveBefore.length > 1` to pick the
  arguments it passes. The wrapper carries that count now.
- `createElementNS` still misses name-validation cases (24 of 51 checks of
  `Document-createElement-namespace`), and `attributes.html` fails 18 of 67
  checks, the first of them on the `style` reflection of an element.
- `moveBefore` now updates the form owner and carries the value and the
  selection of a control across the move. 24 of the 28 checks of
  `moveBefore/form-owner-after-move` still fail, and about 20 files of that
  directory wait for the CSS animation and transition timeline.
- `AbortController` and `AbortSignal` exist. `dom/abort` still fails 4 files: two
  need `window.iframe` for a named frame, one needs a trusted event, and one
  assertion of `AbortSignal.any` fails.
- `Observable` and `EventTarget.when` exist: 15 of the 30 files of
  `dom/observable` pass whole. One file stays in timeout because a
  `setInterval` that fires more than once does not settle the timer driver of
  the harness, not because of the API.
- `XPathResult` is missing, which is 2 files and 20 checks.
- `element.createValueRange` of the tentative `OpaqueRange` suite is missing, so
  its 21 files fail whole.
- A shadow tree has no slots, no `assignedSlot` and no flattened tree, which
  costs the range and event files that walk one.
- `MutationObserver` misses some childList records, and some
  `DOMImplementation.createDocument` cases fail.

The harness skips a file for one of four reasons:

- It is a worker test (`.worker.js`), which needs a worker runtime.
- It is a variant file (`.sub.window.js`, `.sub.any.js`), which another file
  includes.
- It is not a `testharness.js` test.
- It needs HTTPS or server templating (`.https.html`, `.sub.html`).

A skip is a record, not a pass. `tests/zip-expectations/wpt.dom.expectations`
lists every failing and every skipped file with an owner and a reason that names
its case count. A passing file is not listed: an unexpected pass is reported and
does not fail a run.

## Part 3: the `url/` cases

`zip-wpt-url` reads `url/resources/*.json` and runs each case through the
`whatwg-url-parser` brick. One result is written per JSON file, so a file passes only
when all of its cases pass.

- `urltestdata.json` runs. A case marked `"failure": true` passes only when the
  parse returns an error. 987 of 987 cases pass, and none fail.
- `setters_tests.json` runs through the brick's setters: a case parses `href`,
  applies its setter with `new_value` and compares the members of `expected`.
  284 of 284 cases pass, and none fail.
- `toascii.json` runs through the brick's `domain_to_ascii`: a case passes when
  the result matches its `output`, or when the output is `null` and the call
  fails. All 87 cases pass.
- `percent-encoding.json` builds `?value#value` and compares the query with
  the value in its encoding, and the fragment with its UTF-8 value. A legacy
  encoding comes from `encoding_rs`, and a character that it cannot hold
  becomes a numeric character reference. All 18 cases pass.
- Every `url/` case passes.

The brick carries its own copy of the cases, and the brick's repository runs
them with `cargo test`. Its numbers live in its
`AGENTS.md`.

## Test262

The runner exists and uses V8, but no case is wired into the comparison. The
runner applies the Test262 harness, its metadata and the negative-test rules. It
counts one case per strictness variant (sloppy, strict, raw) and skips files it
cannot run yet: `module`, `async`, agent blocking (`CanBlockIsFalse`,
`CanBlockIsTrue`), `IsHTMLDDA`, module resolution and ECMA-402 (`intl402/`).

## What does not run yet

- Every WPT area except the parser case files, `url/` and `dom/`: `css/`,
  `svg/`, `mathml/`, `shadow-dom/`, `referrer-policy/`,
  `conformance-checkers/` and the rest of `html/`.
- `.worker.js` files, which need a worker runtime, and the variant `.sub.*`
  files, which another file includes.
- Tests that need HTTPS, server templating or a second origin.
- Anything that needs WebDriver. There is no WebDriver harness. Layout,
  rendering, network and shell tests cannot run until their milestones exist.
  Reftests get a native runner instead of WebDriver. `zip-wpt-reftest` finds
  them, renders both pages and compares the pixels, and `--chromium` makes a
  real browser paint the reference page so the comparison is not the engine
  against itself. A comparison of two uniform images is a skip, never a pass:
  it would prove nothing. The engine paints a white canvas and, for every block
  box, its background, its gradient, its border and its corner radius; it lays
  out text in the metrics of the Ahem test font, which is why a page whose text
  names another font keeps the `text` skip; and it reads a local stylesheet of
  the suite. The passing files are in the record above and every other file
  carries a reason. The slice is planned in
  [`first-paint-plan.md`](first-paint-plan.md).

## The expectation files

`tests/zip-expectations/` holds one file per suite:

| File | Suite pin |
|---|---|
| `wpt.expectations` | WPT `3d7a5a5` |
| `wpt.url.expectations` | WPT `3d7a5a5` |
| `wpt.dom.expectations` | WPT `3d7a5a5` |
| `wpt.reftest.expectations` | WPT `3d7a5a5` |
| `test262.expectations` | Test262 `e4a5a93b` |

An entry is `fail PATH OWNER REASON` or `skip PATH OWNER REASON`, under a
`suite` line and a `revision` line. `#` starts a comment. The path is relative
to the suite root. The owner starts with `@`. The reason names the failing or
skipped case count.

`zip-conformance compare` rules:

- An unexpected failure fails the run.
- An unexpected pass is reported and does not fail the run.
- A recorded failure that the runner skipped is reported as `skipped_by_runner`.
- A recorded skip that the runner executed is reported as a stale skip.
- A recorded expectation with no result fails a complete run (`--complete`).

Exit codes: `0` success, `1` unexpected failure, a missing result in a complete
run, or an unreadable file, `2` a command line usage error.

The format is documented in
[`../tests/zip-expectations/README.md`](../tests/zip-expectations/README.md).

## Reproduce every number

```sh
# Validate the expectation files. Needs no suite checkout.
cargo run -p zip-conformance -- check

# Part 1: every parser case, then compare.
cargo run -p zip-wpt-html-parser -- --out target/wpt.results --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.expectations \
  --results target/wpt.results --complete

# Part 2: the dom cases, then compare.
cargo run -p zip-wpt-harness -- dom --out target/wpt.dom.results --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.dom.expectations \
  --results target/wpt.dom.results --complete

# Part 3: the url cases, then compare.
cargo run -p zip-wpt-url -- --out target/wpt.url.results --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.url.expectations \
  --results target/wpt.url.results --complete

# Part 4: the reftests, then compare. A skip names what paint lacks.
cargo run -p zip-wpt-reftest -- --out target/wpt.reftest.results --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.reftest.expectations \
  --results target/wpt.reftest.results --complete

# The same cases against a real browser, on a filtered subset: it names the
# color and the geometry that Zip paints differently.
cargo run -p zip-wpt-reftest -- --filter css/css-backgrounds --chromium auto \
  --references target/reftest-references \
  --out target/wpt.reftest.chromium.results --details

# The whole-suite scope.
(cd tests/wpt && find . -path ./tools -prune -o -type f \
  \( -name '*.html' -o -name '*.htm' -o -name '*.xhtml' \
  -o -name '*.svg' -o -name '*.mjs' \) -print | wc -l)
find tests/test262/test -name '*.js' -print | wc -l
```

`--details` prints the file and test counts of every file, and the per-directory
breakdown of `dom/`. `--failures` prints the first failure of each failed file,
which names the missing API. Use `--filter NAME` on the parser runner to work on
one small case file.

The other checks of the project:

```sh
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
clang -fsyntax-only -I zip-ffi/include zip-ffi/tests/header_smoke.c
```

## Update the record

When a change moves a count:

1. Run the suite again and take the numbers from the run.
2. Change the table in "The record". Do not repeat a number in another section.
3. Update the `tests/zip-expectations/` entries. Remove an entry when Zip starts
   to pass it: an unexpected pass is reported and CI stays green.
4. State the new numbers in the task report.

## Where the work is

In order of what moves the number most:

1. The encoding resource of the WPT server, which holds the 636 checks of the
   two `Document-characterSet-normalization` files.
2. The long tail of `dom/nodes`: 264 of the 367 failing files lose only one or
   two checks, and 56 of them declare no test at all because the first line of
   their script throws. One file lost that way is worth 50 checks or more.
3. The named access on `window`, so `window.frames`, `window.targetDiv` and the
   id of an element resolve. One fix covers many files across `dom/`.
4. `element.createValueRange`, 21 files of the tentative `OpaqueRange` suite,
   and `XPathResult`, 2 files.
5. The XML leftovers above: the tag match, `lookupPrefix`, and `CDATASection`
   with its node type in the brick.
6. Shadow DOM slots and the flattened tree, `customElements`, and the timer
   driver of the harness for a repeating interval.
7. Wiring Test262 into the comparison, so it reports a real number.
