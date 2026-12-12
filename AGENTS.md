# Zip — Agent Instructions

Zip is an independent web browser engine in Rust with a native Swift macOS
shell. The full charter is in `instruction.md`, which links its parts under
`docs/`.

## Hard boundaries

- The engine is platform independent. It must never depend on Swift, AppKit,
  macOS types or browser UI state.
- The Swift shell will consume the engine only through `zip-ffi`. No Swift code
  exists yet.
- `zip-ffi` may depend on `zip-engine`; `zip-engine` must never depend on
  `zip-ffi`.
- `zip-cli` uses only the public `zip-engine` API.
- `zip-engine` may use `zip-dom`, `zip-html` and `zip-net`, but it must never
  depend on `zip-ffi`.
- Never expose internal DOM, CSS, layout or rendering structures through the
  embedding API. Safe summaries such as the document title are allowed.

## Layout

| Path | Responsibility |
|---|---|
| `zip-base/` | Common identifiers, arenas, interned strings, units |
| `zip-net/` | URL parsing, data URL decoding and HTML byte decoding |
| `zip-dom/` | Arena-based document object model |
| `zip-html/` | HTML tokenizer and tree builder |
| `zip-engine/` | Contexts, pages, navigation lifecycle, events, embedding API |
| `zip-ffi/` | C ABI and public header |
| `zip-cli/` | Headless browser application |
| `docs/` | Parts of the project charter, cited as `§N` |
| `tests/` | Conformance suite policy, versioned expectations and the expectation checker; WPT/Test262 arrive later |

## Commands

```sh
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
cargo run -p zip-conformance -- check
clang -fsyntax-only -I zip-ffi/include zip-ffi/tests/header_smoke.c
cargo build -p zip-ffi
cc -std=c11 -Wall -Wextra -Werror -I zip-ffi/include \
  zip-ffi/tests/header_smoke.c target/debug/libzip_ffi.a -o /tmp/zip_ffi_smoke
/tmp/zip_ffi_smoke
cargo run -p zip-cli -- about:blank
```

The syntax check alone does not prove that the ABI links: build the static
library and run the smoke test too. On macOS link without `-ldl`; CI adds the
Linux system libraries.

Run focused crate tests while iterating, then the workspace checks above.
Clippy must stay free of warnings. `missing_docs` is denied.

The WPT and Test262 suites are not pinned yet. When one is, its runner writes a
results file and `zip-conformance compare` checks it against
`tests/zip-expectations/`: an unexpected failure fails the run. Use `--complete`
only for the full nightly run. See `tests/README.md`.

## Work rules

- Read this file, the local `AGENTS.md`, the target module and its tests before
  editing.
- Make the smallest coherent change. Do not refactor unrelated code.
- Add focused tests for new behavior. Keep tests close to the code.
- Use typed errors. Do not use `unwrap` or `expect` in production paths except
  for documented identifier-space limits that resource limits make unreachable.
- Every `unsafe` block needs a `// SAFETY:` comment. Every public unsafe
  function needs a `# Safety` section.
- Keep files near 200–400 lines. Split by responsibility, not mechanically.
- Expect memory and CPU to matter: avoid needless clones and allocations, and
  keep caches bounded.
- Update the local `AGENTS.md` when an interface, invariant or test command
  changes.
- Do not modify upstream conformance tests.
- Do not claim a behavior works without a test or measurement.

## Current milestone

M0 foundation is complete: workspace, core types, embedding API, C ABI, CLI and
CI. M1 is in progress: the DOM, HTML tokenizer and tree builder, the absolute
URL parser, data URL decoder and HTML byte decoder exist and are tested. Each
covers a subset, not the full specification.

Engine navigation is synchronous. It loads `about:blank` and non-base64
`data:text/html` URLs, and pages own parsed DOM documents. No WPT or Test262
suite runs yet. CSS, layout, paint, JavaScript, networking, rendering surfaces
and the shell are not implemented. Do not describe Zip as a working browser or
a conformant HTML parser yet.

## Report format

At the end of a task, state:

1. What changed.
2. Affected crates.
3. Engine, shell or integration layer.
4. Tests run and their results.
5. Performance or memory impact, when measured.
6. Remaining limitations.
