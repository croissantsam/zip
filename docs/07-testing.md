# 16. Test Infrastructure

### Test-driven development

Testing is the center of the work, not an extra step at the end.

1. Write the failing test first. Run it and confirm that it fails for the
   expected reason.
2. Write the smallest code that makes the test pass.
3. Refactor while the test stays green.

Rules:

- Every behavior change starts with a test. A change without a test is not
  complete.
- WPT and Test262 are the reference. They are the conventional conformance
  suites that browsers follow, so Zip follows them too. They decide what correct
  behavior is.
- When WPT or Test262 covers the behavior, that case is the test to pass. Run
  it before the code and again after the code.
- Do not write a substitute test for behavior that a suite already covers.
- Behavior that no suite covers yet gets a unit or integration test next to the
  code.
- Never edit an upstream case. Record a known failure in
  `tests/zip-expectations/` instead.

### Test262

Validates ECMAScript language and built-in conformance.

### WPT

Validates browser APIs and web platform behavior.

- Use a pinned WPT submodule.
- Never modify upstream tests to make Zip pass.
- Until the browser harness exists, the html5lib tree construction cases run
  natively through `zip-wpt-html-parser`.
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
- Keep one count table in `docs/conformance-status.md`, at the top of the
  page. Do not repeat a count in another section of it.
- Update `docs/conformance-status.md` in the same change that moves the
  numbers. An advance is not done until the table matches a real run.
- Completion is the passing checks divided by all tests of the full pinned
  suite, rounded to the nearest whole percent, but with one decimal place
  while the value is below 10 percent. The test counts stay next to the
  percentage.
- A suite with no harness, or with no passing check yet, reports 0% and says
  why.

### Unit tests

Each subsystem should be testable independently whenever practical. Write the
unit test before the code, and keep it next to the code it covers.

### Bricks

A part of the engine that one suite can test whole is a brick under
`third-party/`, in a repository of its own (§4). The brick runs its own suite and
its own `cargo test`, because the root workspace excludes it. A failing case
that belongs to the brick is fixed in the brick, test-first, and committed
there.

