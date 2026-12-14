# 16. Test Infrastructure

### Test levels

Zip runs one level of tests: level 3, the conformance suites. Level 1 is a unit
test and level 2 is an integration test; Zip has neither.

- The suites are WPT and Test262, run by the runners in `tests/tools`. They
  decide what correct behavior is.
- When a suite case covers the behavior, that case is the test to pass. Run it
  before the change and again after it.
- Do not write a test of your own. A behavior with no case is a gap, and
  `docs/conformance-status.md` records it.
- Never edit an upstream case. Record a known failure in
  `tests/zip-expectations/` instead.

### Test262

Validates ECMAScript language and built-in conformance. `zip-test262` runs the
pinned cases on V8 and writes a results file for `zip-conformance compare`. Use
`--max 0` for the whole suite. The default mode sees V8; `--host` sees the
`zip-js` realm. Only the host mode tests the realm a page uses.

### WPT

Validates browser APIs and web platform behavior.

- Use a pinned WPT submodule.
- Never modify upstream tests to make Zip pass.
- The html5lib tree construction cases run natively through
  `zip-wpt-html-parser`, and the `testharness.js` cases of `dom/`, `domparsing/`,
  `mathml/`, `html/`, the eight area harnesses and part of `fetch/` run through
  `zip-wpt-harness` over loopback HTTP.
- Track known failures in versioned expectations.
- Unexpected failures must fail CI.
- Run a fast relevant subset for pull requests.
- Run the full suite periodically and in nightly CI.

### Expectations

Versioned expectation files live in `tests/zip-expectations/` and follow the
policy above.

- Each file pins the exact upstream suite revision and records known failures
  and tests that are not run yet, each with a reason and an owner.
- A suite run writes a results file that pins the same revision.
- `zip-conformance` compares both and exits non-zero on an unexpected failure,
  and on a missing result in a complete run.
- Unexpected passes are reported without failing the run.

The format is documented in `tests/zip-expectations/README.md`.

### Conformance status

`docs/conformance-status.md` reports how many WPT and Test262 tests pass, the
completion percentage of each suite, and what does not run yet. It is the only
record of those numbers; `README.md` keeps none.

- Report the scope of the whole suite at the pin, and use the passing checks of
  the parts that run as the progress number. WPT completion is the parser cases
  that pass divided by all WPT test files, so daily progress shows without
  inflating the suite number.
- Take the counts from a real suite run, never from memory.
- Keep the count tables in `docs/conformance-status.md`, at the top of the
  page: one for the suites and one for the WPT areas. Do not repeat a count in
  another section of it.
- Update `docs/conformance-status.md` in the same change that moves the
  numbers. An advance is not done until the table matches a real run.
- Completion is the passing checks divided by all tests of the full pinned
  suite, rounded to the nearest whole percent, but with one decimal place
  while the value is below 10 percent. The test counts stay next to the
  percentage.
- A suite with no harness, or with no passing check yet, reports 0% and says
  why.

### Bricks

A part of the engine that one suite can test whole is a brick under
`third-party/`, in a repository of its own (§4). The brick runs its own suite and
its own `cargo test`, because the root workspace excludes it. A failing case
that belongs to the brick is fixed in the brick, suite first, and committed
there.

