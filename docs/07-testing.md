# 16. Test Infrastructure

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

### Unit tests

Each subsystem should be testable independently whenever practical.

