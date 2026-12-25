# Contributing to Zip

Welcome — and thank you for considering work on Zip. This page is the short
version; [`AGENTS.md`](AGENTS.md) holds the full operating rules and every
command, and [`instruction.md`](instruction.md) links the charter parts
(`§1`–`§24`) behind them. Read the part that owns your subject before you
change code.

Questions, introductions and design chat belong in the community spaces
listed in [`docs/community.md`](docs/community.md). Bugs and spec gaps belong
in issues. Please read the [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) — it
applies in every community space.

## Setup

- Rust 1.85 or newer (the workspace is edition 2024).
- Optional but recommended: [sccache](https://github.com/mozilla/sccache)
  (`cargo install sccache` or `brew install sccache`). `.cargo/config.toml`
  routes `rustc` through it; without it, prefix Cargo commands with
  `CARGO_BUILD_RUSTC_WRAPPER=`.

## The one testing rule: WPT decides

Zip runs one level of tests: level 3, the Web Platform Tests (WPT)
conformance suites. There are no hand-written unit or integration tests, and
we do not add our own — when a suite case covers a behavior, that case is the
test to pass.

- Run the relevant suite **before** your change and **again after** it. The
  runners live in `third-party/raiton-engine/tests/tools/`; commands for every area are in
  [`third-party/raiton-engine/AGENTS.md`](third-party/raiton-engine/AGENTS.md).
- Never edit an upstream test. `third-party/raiton-engine/tests/wpt/` is a pinned, read-only checkout.
- A known failure is recorded in `third-party/raiton-engine/tests/zip-expectations/` with a reason and
  an owner — that entry, not an edited test, is how we carry a gap.
- Keep the two fast suites green before submitting: `url/` and the html5lib
  tree construction cases.
- If your change moves the numbers, update **both** records in the same
  change: the expectations in `third-party/raiton-engine/tests/zip-expectations/` and the counts in
  [`third-party/raiton-engine/docs/conformance/README.md`](third-party/raiton-engine/docs/conformance/README.md), which is the
  only place those numbers live. Take the numbers from a real run, never
  from memory.

The full testing policy is [`third-party/raiton-engine/docs/07-testing.md`](third-party/raiton-engine/docs/07-testing.md) (§16)
and [`third-party/raiton-engine/tests/README.md`](third-party/raiton-engine/tests/README.md).

## Pick something to work on

- Issues labeled `good first issue` are sized for a first contribution.
- The known gaps in `third-party/raiton-engine/docs/conformance/README.md` and the entries in
  `third-party/raiton-engine/tests/zip-expectations/` double as a mission board: each one is a
  concrete suite area waiting for an owner.
- The bricks under `third-party/raiton-engine/third-party/` (`html5lib-parser`,
  `whatwg-url-parser`, `dom-tree`, `markup-validator`) are the friendliest
  on-ramp: small,
  standalone, each tested-to-completion by its own suite in its own
  repository. Their `AGENTS.md` files name exactly which cases run and which
  do not, and why.
- For anything large or architectural, open a discussion first so we agree
  on the shape before you invest in it.

## Making the change

- Smallest coherent change; no unrelated refactors in the same pull request.
- Typed errors. No `unwrap` or `expect` in production paths, except
  documented identifier-space limits that resource limits make unreachable.
- Every `unsafe` block carries a `// SAFETY:` comment; every public `unsafe`
  function carries a `# Safety` section. `missing_docs` is denied — document
  public items.
- Keep files near 200–400 lines, split by responsibility.
- **Speed and memory are acceptance criteria, not polish.** Zip aims to be
  as fast as possible while using as little RAM as possible (§12–§14 in
  [`third-party/raiton-engine/docs/06-runtime-memory-performance.md`](third-party/raiton-engine/docs/06-runtime-memory-performance.md)):
  compact structures, reused allocations, no needless clones, bounded caches
  with eviction, a small bounded number of threads. Measure before and after
  significant changes — parsing, DOM construction, style, layout, paint,
  JavaScript, plus RSS, allocation counts and peak memory — investigate
  regressions over 2%, and never claim an optimization without measurements.
- Respect the boundaries in `AGENTS.md`: the engine stays platform
  independent, never depends on `zip-ffi` or the shell, and never exposes
  DOM/CSS/layout internals through the embedding API.
- **Bricks:** when the engine needs a change in a brick, make it in the
  brick — suite first, committed in the brick's own repository. Never copy
  brick code into an engine crate or work around the dependency. Bricks are
  excluded from the root workspace, so run their own checks in their own
  directory.
- Zip is developed AI-first (§1). If AI tooling helped produce your change,
  say so briefly in the pull request — transparency about the process is
  part of how this project works.

## Checks before submitting

In the browser workspace:

```sh
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

In the engine repository:

```sh
cd third-party/raiton-engine
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
cargo run -p zip-conformance -- check
```

Plus the suite runner(s) for the area you touched, before and after — see
[`third-party/raiton-engine/AGENTS.md`](third-party/raiton-engine/AGENTS.md) for the full list. Clippy must stay warning-free.

For a quick local gate before a push, run `third-party/raiton-engine/tests/tools/pre-push.sh --auto`
to choose the scopes from the local diff with `main`, or
`third-party/raiton-engine/tests/tools/pre-push.sh SCOPE...` for explicit scopes. It runs format, clippy
and each affected scope. Reftests stay skipped locally.

## Pull requests

- One coherent change per pull request; link the issue or discussion it
  addresses.
- In the description: which suite cases failed before and pass after (or the
  expectation entry you added), and whether `third-party/raiton-engine/docs/conformance/README.md`
  moved.
- Expect review on correctness against the suite first, then on the
  boundaries above. Small, well-evidenced PRs get merged fastest.

Thanks for helping build an independent engine — every suite case that flips
from known-failure to passing is the project moving.
