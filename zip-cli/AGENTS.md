# zip-cli

## Responsibility

Headless browser application. It parses command line options, creates one
engine context and page, starts navigation and prints engine events.

## Rules

- Use only the public `zip-engine` API. Never access engine internals.
- Keep browser application behavior here, not in the engine.
- Exit with `0` on success, `1` on engine or I/O failure, and `2` on usage
  errors.
- Do not add a rendering or networking dependency for M0.
- Keep argument parsing in `src/cli.rs` and tested separately from terminal I/O.

## Current behavior

The engine loads `about:blank` and non-base64 `data:text/html` URLs. The
command drains the synchronous event queue, prints the navigation lifecycle and
prints the document title when present. Network navigation arrives with M4.

## Performance and memory

Keep startup work and dependencies minimal; the CLI must not load a rendering
or network stack for `about:blank`. Bound printed output and buffers. Measure
startup time and peak memory before and after a change that affects them.

## Tests

```sh
cargo test -p zip-cli
cargo clippy -p zip-cli --all-targets -- -D warnings
cargo run -p zip-cli -- about:blank
```

This crate has no test of its own. Keep output stable and readable for
scripts.

Track pass, fail, skip and timeout results separately; never count a skipped
case as passed. Run the smoke command first, then the related suite subset, and
the full WPT suite in CI/nightly.
