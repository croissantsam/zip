# zip-wpt-html-parser

## Responsibility

Runs the html5lib tree construction cases of the pinned WPT checkout. WPT drives
`html/syntax/parsing/resources/*.dat` through a browser and a JavaScript
harness; Zip has no JavaScript, so this crate reads the same files, parses each
case with `zip-html` and compares the tree dump. It never writes to the WPT
checkout and never changes an upstream file.

It runs no other part of WPT. Browser APIs, layout, rendering and the WebDriver
harness arrive with their milestones.

## Public API

- `parse_dat`, `Case`, `Scripting`: the `.dat` file reader.
- `serialize_document`: the `.dat` tree dump of a `zip-dom::Document`.
- `run_suite`, `RunSummary`, `FileOutcome`, `RunError`: one suite run and its
  results file.

## Invariants

- The `.dat` reader follows `html/syntax/parsing/resources/test.js` and the
  format in `resources/README.md`: cases end at a blank line, section text keeps
  its lines, and one newline is removed at a case boundary.
- The dump follows the same harness: `#document` on the first line, one space of
  padding per level after the `|`, attributes on their own lines sorted by name,
  text in quotes, comments as `<!-- data -->`.
- A case that needs fragment parsing or the scripting flag is not run. A file
  passes only when every case in it passes, and it is skipped when no case can
  run.
- One result per `.dat` file, in the `zip-conformance` results format. Failures
  are data, not errors: the binary exits `0` when the run finished, and
  `zip-conformance compare` decides pass or fail.
- The crate reads its input through `zip-html`'s public API only. It forbids
  `unsafe` and does not belong to the engine.

## Dependencies

`zip-html`, `zip-dom` and `zip-conformance` (for the results status type). Never
depend on the shell, on `zip-ffi`, or on network and JavaScript crates.

## Tests

```sh
cargo test -p zip-wpt-html-parser
cargo clippy -p zip-wpt-html-parser --all-targets -- -D warnings
cargo run -p zip-wpt-html-parser -- --out target/wpt.results
```

Tests cover the `.dat` reader, the dump format and a suite run over a small
temporary case directory. They do not need the WPT submodule. The real corpus is
run by the command above and by CI.
