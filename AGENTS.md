# Zip — Agent Instructions

Zip is an independent web browser with Raiton, its web engine, and a native
Swift macOS shell. Raiton is written in Rust and lives in its own repository,
`third-party/raiton-engine`, used by path and as a Git submodule. The shell is
a SwiftUI application; SwiftUI is a shell choice only.

The engine owns the engine crates, the WPT conformance suites and runners, and
the engine documentation. Its `AGENTS.md` owns those rules and commands. The
full charter is in `instruction.md`, which links its parts under `docs/` and the
engine parts under `third-party/raiton-engine/docs/`.

## Hard boundaries

- The engine is platform independent. It must never depend on Swift, AppKit,
  SwiftUI, macOS types or browser UI state.
- The browser consumes the engine only through `zip-ffi`. `zip-shell/` never
  imports an engine crate.
- `zip-ffi` may depend on `zip-engine`; `zip-engine` must never depend on
  `zip-ffi`.
- `zip-cli` uses only the public `zip-engine` API.
- The browser repository never holds a copy of the engine crates, the WPT
  suites, the conformance runners or the engine documentation.
- Never expose DOM, CSS, layout or rendering structures through the embedding
  API. A page owns its document privately; only safe summaries such as the
  title and document presence are public.

## The Raiton engine repository

`third-party/raiton-engine` is a Git submodule of this repository. It holds:

- the engine workspace (`zip-base`, `zip-css`, `zip-dom`, `zip-engine`,
  `zip-gfx`, `zip-js`, `zip-layout`, `zip-net`, `zip-paint`, `zip-style`),
- the WPT conformance suites and tools in `tests/`,
- the bricks in `third-party/` (each in its own repository),
- the engine charter parts, conformance record, plans and logs in `docs/`.

Change the engine in its own repository, commit and push there, then update the
submodule pointer here. Do not copy engine code or tests into this repository.

## Layout

| Path | Responsibility |
|---|---|
| `zip-ffi/` | C ABI and public header; the browser side of the boundary to Raiton |
| `zip-cli/` | Headless browser application over `zip-engine` |
| `zip-shell/` | SwiftUI macOS application; calls `zip-ffi` only |
| `third-party/raiton-engine/` | The Raiton web engine repository (submodule) |
| `docs/` | Browser-side charter parts, community and workflow notes |
| `.github/` | Browser CI: format, clippy, browser tests and C ABI |

## Commands

The workspace is edition 2024, so every command needs Rust 1.85 or newer.
Run `npm ci` in `third-party/raiton-engine/zip-js` once before the first build:
the `zip-js` build script calls Node.

```sh
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
clang -fsyntax-only -I zip-ffi/include zip-ffi/tests/header_smoke.c
cargo build -p zip-ffi
cc -std=c11 -Wall -Wextra -Werror -I zip-ffi/include \
  zip-ffi/tests/header_smoke.c target/debug/libzip_ffi.a \
  -lc++ -framework CoreFoundation -o /tmp/zip_ffi_smoke
/tmp/zip_ffi_smoke
cargo run -p zip-cli -- about:blank
```

The syntax check alone does not prove that the ABI links: build the static
library and run the smoke test too. On macOS link without `-ldl`, and add
`-lc++ -framework CoreFoundation`, because the static library carries V8. CI
adds the Linux system libraries.

Engine checks, WPT suites, conformance records and brick checks run in the
engine repository:

```sh
cd third-party/raiton-engine
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
cargo run -p zip-conformance -- check
tests/tools/pre-push.sh --auto
```

See `third-party/raiton-engine/AGENTS.md` for the full engine rules.

`.cargo/config.toml` routes every `rustc` call through sccache with
`incremental = false`, because sccache cannot cache incremental compilations.

## Tests

WPT conformance tests belong to the engine repository. This repository has no
WPT suite, no expectation files and no conformance record. Never edit an
upstream conformance test: record a known failure in
`third-party/raiton-engine/tests/zip-expectations/`.

Seed `docs/07-testing.md` in the engine repository (§16) for the testing
policy.

## CI

The browser CI runs format, clippy, browser workspace tests and the C ABI smoke
test. WPT scopes, the parser suite, the TypeScript bindings check and the
benchmark run in the engine repository's CI
(`third-party/raiton-engine/.github/workflows/ci.yml`).

## Git workflow

Agents develop on the `dev` branch. Do not commit or push to `main`. The owner
merges `dev` into `main` from time to time. If `dev` does not exist, create it
from `main`; if it exists, work on it and do not recreate it.

Before starting, inspect the current branch with `git branch --show-current`,
run `git status`, and inspect existing uncommitted changes. Never overwrite or
discard work that belongs to another agent.

After a logical task:

1. Review the complete diff.
2. Run `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets --
   -D warnings`, `cargo test --workspace` and the C ABI smoke test.
3. Verify that no unrelated change was introduced. Stage only the files of the
   change.
4. Create a meaningful commit with a Conventional Commits message.
5. Push the completed commit to `dev`.

For engine changes, follow the engine repository's git workflow, including
`tests/tools/pre-push.sh`, and update the submodule pointer here in the same
browser change when the engine must be newer.

Use Conventional Commits:

- `feat:` new functionality.
- `fix:` bug fixes.
- `perf:` performance improvements.
- `refactor:` internal restructuring.
- `test:` tests and WPT coverage.
- `docs:` documentation.
- `build:` build system and dependencies.
- `ci:` CI configuration.

Push only validated commits. Never use force push. Never overwrite another
agent's work. Respect branch protection and the existing Git workflow. Do not
commit unrelated user changes. If a test fails, report the failure and do not
claim the work is fully validated. If a push fails, report the exact reason.
Never claim a successful push without confirmation.

## Current milestone

M0 foundation is complete: browser workspace, embedding API, C ABI, CLI, shell
and CI.

The engine, its conformance state and its milestone details live in
`third-party/raiton-engine/` and its `AGENTS.md`. Do not describe Zip as a
working browser yet.

## Definition of done

A task is complete when:

- The implementation is finished and respects the existing architecture.
- The relevant tests have been executed.
- Regressions have been investigated.
- Performance and memory impact have been evaluated where relevant.
- The diff has been reviewed.
- A meaningful commit has been created and pushed when permitted.

Never report an unexecuted test as successful.

## Report format

At the end of a task, state:

1. What changed.
2. Affected crates.
3. Engine, shell or integration layer.
4. Tests run and their results.
5. Performance or memory impact, when measured.
6. Remaining limitations.
