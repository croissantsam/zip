# zip-wpt-reftest

## Responsibility

Finds the WPT reftest cases of the pinned checkout, renders them and compares
the pixels. A reftest carries a `<link rel="match">` or a `<link rel="mismatch">`
reference; WPT renders both pages and compares the images.

It never writes to the WPT checkout and never changes an upstream case.

## Current state

The engine paints a white canvas, the root or body background and the
background of block boxes at any depth, so a case reaches the comparison when
neither page runs a script, needs a resource, or holds text. The full run of
`css/` gives 284 pass, 834 fail and 17,872 skip. On `css/css-color` the 270
cases give 18 fail and 252 skip; on `css/css-backgrounds` the 575 cases give 9
pass, 14 fail and 552 skip; on `css/css-borders` the 228 cases give 36 pass, 34
fail and 158 skip. `--verify-passes --jobs 4` replays all 284 passes in 55 s:
28 are confirmed and 256 are disproved, so a pass here is a candidate until the
browser agrees. Two engine renders can agree on the same wrong page.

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
- `RunSummary::per_directory`: one line per directory, for `--summary`.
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
- A `fuzzy` annotation relaxes that comparison for its case, and only for it.
  It comes from a `<meta name="fuzzy">` content or from a `fuzzy` attribute on
  the link, and holds `maxDifference;totalPixels`, with optional names and
  `a-b` ranges that take their upper bound. A bare attribute means a small
  tolerance, 1 per channel and 100 pixels, which WPT does not define. A size
  mismatch is never inside an allowance.
- `--verify-passes` replays every pass with Chromium and prints the passes it
  confirms and the ones it disproves, with the first difference. A pass the
  browser contradicts stays visible, because a reftest can pass on two pages
  that share the same wrong paint. `--jobs N` runs N Chromium workers, each with
  its own profile; a screenshot goes to a unique temporary file and is renamed
  into the cache, so two workers never share a half-written PNG.
- `--fail-causes` groups the failures of a run by directory and first
  difference, and writes no results file unless `--out` is given. `--jobs N` (default 4) splits the passes
  between that many workers: each takes its own browser profile, and each
  screenshot goes to a unique temporary name before an atomic rename into the
  cache, so two workers never write one PNG.
- `--fail-causes` groups the failures of a run by directory and by first
  difference, as a table on stderr, so the next feature is chosen from data.
  It changes no result.
- A run without the new flags must write the same results file as before: the
  new options only add output or workers, never a different outcome.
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
cargo run -p zip-wpt-reftest -- --verify-passes --jobs 4 \
  --references target/reftest-references \
  --out target/wpt.reftest.verified.results
cargo run -p zip-wpt-reftest -- --filter css/css-backgrounds --fail-causes
cargo run -p zip-wpt-reftest -- --filter css/css-backgrounds --summary
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.reftest.expectations \
  --results target/wpt.reftest.results
```

A Chromium screenshot costs about a second, so a run with `--chromium` needs a
filter. The cache makes the second run free: only a page without a screenshot
starts the browser.

There is no test of this tool. The suite is its check. Use `--filter` for a
pull request subset and no filter for the full `css` scope at night.
