# zip-wpt-reftest

## Responsibility

Finds the WPT reftest cases of the pinned checkout, renders them and compares
the pixels. A reftest carries a `<link rel="match">` or a `<link rel="mismatch">`
reference; WPT renders both pages and compares the images.

It never writes to the WPT checkout and never changes an upstream case.

## Current state

The engine paints a white canvas, the body background and the background of
block children, so a case reaches the comparison when neither page runs a
script, needs a resource, or holds text. The full run of `css/` gives 25 pass,
71 fail and 18,894 skip. On `css/css-color` the 270 cases give 229 `text`, 20
`blank`, 12 `script`, 8 `resource` and 1 fail; on `css/css-backgrounds` the 575
cases give 5 pass, 2 fail, 362 `resource`, 95 `script`, 68 `text` and 43
`blank`. With `--chromium` 23 of the 25 passes differ from the browser: two
engine renders can agree on the same wrong page. Only 2 passes hold against
Chromium, `css-animations/animation-duration-infinite.html` and
`css-scrollbars/scrollbar-color-012.html`.

A blank pair is a skip, never a pass: two uniform images are equal whatever the
engine paints, so counting them would inflate the number.

`--chromium` makes a real browser paint the reference page. The engine's render
of the test page is then compared with Chromium's screenshot, which catches the
case a reftest cannot catch on its own: two pages with the same wrong color.

## Public API

- `run_suite(suite, revision, filter, chrome)`: discovers the cases under one
  scope and records one outcome each.
- `Chrome`: the reference browser, with `Chrome::new(binary, references,
  refresh)` and `Chrome::detect()`.
- `RunSummary`, `Case`, `Outcome`: the records and the results file.
- `RunError`: typed read failures.
- `DEFAULT_SCOPE`: `css`, the default scope under the suite root.

## Invariants

- One result is written per case file, which is WPT's own granularity.
- A case is a file with a `match` or `mismatch` link type. A file without one is
  not a reftest and gets no result.
- The reference href resolves against the case path, or against the suite root
  when it starts with `/`. A fragment and a query are dropped.
- A case passes only when both pages render and the comparison matches; a
  `mismatch` case passes when the images differ.
- Failures are data: the binary exits `0` when the run finished, and
  `zip-conformance compare` decides pass or fail.
- The runner uses no network, no WebDriver and no script. A scripted case is a
  skip with a reason.
- The HTML parser of the `html5lib-parser` brick reads each case into a probe
  tree, so only a real `link` element counts. A link inside a comment, a style
  or a script is text, and a misspelled element such as one upstream `<line>`
  is not a link. The parser drops nothing else the runner needs.
- A comparison of two uniform images is a skip with reason `blank`, in both
  modes. Never a pass, never a failure.
- The Chromium reference is the reference page painted by the browser, not the
  test page: the semantics of `match` and `mismatch` stay WPT's.
- A screenshot is cached as PNG under `--references`, one file per reference
  page. `--refresh` takes it again. The official conformance number stays the
  engine against itself; Chromium is the oracle that checks the color.

## Dependencies

`html5lib-parser`, `zip-conformance`, `zip-engine` (public API only) and `png`
to decode a screenshot. The parser is the brick, used by path like `zip-dom`
uses it; a parsing fix goes into the brick, never into this crate.

## Module layout

| File | Responsibility |
|---|---|
| `src/lib.rs` | Discovery, link lookup, path resolution, render, compare, results file |
| `src/tree.rs` | The probe tree that the parser fills |
| `src/chromium.rs` | Chromium screenshot cache and PNG decode |
| `src/main.rs` | Command line |

## Build and run

```sh
cargo fmt -p zip-wpt-reftest -- --check
cargo clippy -p zip-wpt-reftest --all-targets -- -- -D warnings
cargo run -p zip-wpt-reftest -- --filter css/css-color \
  --out target/wpt.reftest.results --details
cargo run -p zip-wpt-reftest -- --filter css/css-color --chromium auto \
  --references target/reftest-references \
  --out target/wpt.reftest.chromium.results --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.reftest.expectations \
  --results target/wpt.reftest.results
```

A Chromium screenshot costs about a second, so a run with `--chromium` needs a
filter. The cache makes the second run free: only a page without a screenshot
starts the browser.

There is no test of this tool. The suite is its check. Use `--filter` for a
pull request subset and no filter for the full `css` scope at night.
