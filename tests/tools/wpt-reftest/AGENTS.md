# zip-wpt-reftest

## Responsibility

Finds the WPT reftest cases of the pinned checkout and runs them through the
engine. A reftest carries a `<link rel="match">` or `<link rel="mismatch">`
reference; WPT renders both pages and compares the pixels.

It never writes to the WPT checkout and never changes an upstream case.

## Current state

The engine has no layout and no paint, so every case is recorded as a skip with
the reason `no-render`, or `no-reference` when the reference file does not
exist. Discovery, the results file and the comparison are real. The render and
compare steps arrive with the first paint slice, planned in
`docs/first-paint-plan.md`.

## Public API

- `run_suite`: discovers the cases under one scope and records one outcome each.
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

## Dependencies

`html5lib-parser` and `zip-conformance`. The parser is the brick, used by path
like `zip-dom` uses it; a parsing fix goes into the brick, never into this
crate. The engine dependency arrives with the render step; do not add it before
there is a call to make.

## Module layout

| File | Responsibility |
|---|---|
| `src/lib.rs` | Discovery, link lookup, path resolution, results file |
| `src/tree.rs` | The probe tree that the parser fills |
| `src/main.rs` | Command line |

## Build and run

```sh
cargo fmt -p zip-wpt-reftest -- --check
cargo clippy -p zip-wpt-reftest --all-targets -- -- -D warnings
cargo run -p zip-wpt-reftest -- --filter css/css-color \
  --out target/wpt.reftest.results --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.reftest.expectations \
  --results target/wpt.reftest.results
```

There is no test of this tool. The suite is its check. Use `--filter` for a
pull request subset and no filter for the full `css` scope at night.
