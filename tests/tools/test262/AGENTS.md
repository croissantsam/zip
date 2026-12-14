# zip-test262

## Responsibility

Runs the pinned Test262 suite on V8 and writes one outcome per file in the
`zip-conformance` results format. It checks ECMAScript language and built-in
behavior. It does not load the Zip engine, a DOM or a page.

The suite is read-only under `tests/test262`. The versioned expectations are in
`tests/zip-expectations/test262.expectations`. Counts live in
`docs/conformance-status.md`.

## Run

```sh
cargo run -p zip-test262 -- --max 0 --out target/test262.results --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/test262.expectations \
  --results target/test262.results --complete
```

`--max 0` runs every file. The default 500 is a smoke run. `--filter TEXT`
selects paths. `--details` writes the `runner:` lines that `baseline` reads for
its reasons. `--failures` prints the failure message of each case.

`--host` runs each case in the `zip-js` realm of a page instead of a bare V8
context. The default measures the V8 build; `--host` measures the host. The two
modes have separate baselines.

## What runs

Each file runs once per strictness variant: sloppy and strict, or the variant
its `flags` name (`onlyStrict`, `noStrict`, `raw`). A file passes when every
variant passes.

A file skips before execution for `module`, `async`, agent blocking
(`CanBlockIsFalse`, `CanBlockIsTrue`), `IsHTMLDDA`, a negative `resolution`
phase and `intl402/`. The runner also leaves out `_FIXTURE` support files.

## Results

The results file starts with `suite test262` and `revision`, then one `pass`,
`fail` or `skip PATH` line per file. The expectation file lists every `fail`
and `skip` with an owner and a reason. Update the expectation file and
`docs/conformance-status.md` in the same change.

## Tests

```sh
cargo test -p zip-test262
cargo clippy -p zip-test262 --all-targets -- -D warnings
```

The suite run is the check. There is no test of the runner.

## Limit

The runner tests the V8 build. It does not test the `zip-js` realm or the DOM
bindings, so a passing Test262 case does not prove that a page sees the same
behavior.
