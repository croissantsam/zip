# Zip — Agent Instructions

Zip is an independent web browser with Raiton, its web engine, and a native
Swift macOS shell. Raiton is written in Rust. The shell is a SwiftUI
application; SwiftUI is a shell choice only.
The full charter is in `instruction.md`, which links its parts under `docs/`.

## Hard boundaries

- The engine is platform independent. It must never depend on Swift, AppKit,
  SwiftUI, macOS types or browser UI state. V8 is a cross-platform C++
  dependency and is allowed.
- The Swift shell consumes the engine only through `zip-ffi`. Its code lives in
  `zip-shell/` and never imports an engine crate.
- `zip-ffi` may depend on `zip-engine`; `zip-engine` must never depend on
  `zip-ffi`.
- `zip-cli` uses only the public `zip-engine` API.
- Never expose DOM, CSS, layout or rendering structures through the embedding
  API. A page owns its document privately; only safe summaries such as the
  title and document presence are public.
- Never edit an upstream conformance test. Record a known failure in
  `tests/zip-expectations/` instead.

## Third-party repositories

`third-party/` holds the repositories that the browser consumes by path. Each
repository has its own Git history and its own workspace. There are two kinds.

### The Raiton engine

`third-party/raiton-engine` is the web engine: `zip-base`, `zip-css`,
`zip-dom`, `zip-engine`, `zip-gfx`, `zip-js`, `zip-layout`, `zip-net`,
`zip-paint` and `zip-style` in one workspace. The browser (`zip-ffi`, `zip-cli`
and the WPT runners) depends on it by path and uses it as a Git submodule. Its
`AGENTS.md` owns its rules and commands. It is not a brick: it uses pages,
layout, V8 and many suites. The browser repository never holds a copy of the
engine crates.

### Bricks

A brick is a part of the engine that one conformance suite can test to 100%.
Each brick is a small crate in a repository of its own, and the engine
workspace uses it by path. `third-party/html5lib-parser` is the first brick: it
is the HTML parser, and the WPT html5lib tree construction cases test it alone.

- These repositories belong to the project. Change their code, tests and docs
  freely, then commit and push them. They are Zip's own bricks, not vendor
  code. `tests/wpt` stays read-only upstream, and the case
  files a brick copies from them stay read-only inside the brick.
- A brick depends on nothing from the engine. It takes and returns its own
  types, or writes through a trait the caller implements, so any host can use
  it. The engine may depend on a brick, never the reverse.
- A brick names its suite in its own `AGENTS.md`: which cases run, which do
  not, and why.
- A brick holds one spec area and one job. Export a part as a brick only when
  it is testable with no page, layout or window. A part that needs the engine
  stays in the engine.
- A brick is excluded from the root workspace and from the engine workspace,
  so the workspace checks do not cover it. Run its own commands.

## Layout

| Path | Responsibility |
|---|---|
| `third-party/raiton-engine/` | The Raiton web engine repository: its own workspace, used by path from `zip-ffi`, `zip-cli` and the WPT runners |
| `third-party/raiton-engine/zip-base/` | Common identifiers, arenas, interned strings, units |
| `third-party/raiton-engine/zip-net/` | URL parsing, data URLs and HTML byte decoding; re-exports the URL brick; an HTTP/1.1 client, a cookie jar and an HTTP cache |
| `third-party/raiton-engine/zip-css/` | CSS tokenizer, parser and selector matcher |
| `third-party/raiton-engine/zip-style/` | Selector matching over a document, cascade, computed styles |
| `third-party/raiton-engine/zip-layout/` | Block layout with inline text in Ahem metrics, margins, padding, borders, `position` and `overflow` |
| `third-party/raiton-engine/zip-paint/` | The canvas and the painter of layout boxes |
| `third-party/raiton-engine/zip-dom/` | Re-exports the `dom-tree` brick for the engine, and adds the XML entry points |
| `third-party/raiton-engine/zip-js/` | The V8 realm and the DOM bindings of page scripts, written in TypeScript fragments under `zip-js/src` and built with `npm run build` in `third-party/raiton-engine/zip-js/` |
| `third-party/raiton-engine/zip-engine/` | The Raiton embedding API: contexts, pages, navigation lifecycle, events |
| `third-party/` | Repositories used by path: the Raiton engine, and bricks, one crate per spec area that a suite tests alone |
| `third-party/html5lib-parser/` | The HTML tokenizer and tree builder over any `TreeSink`, tested by the WPT html5lib parser cases |
| `third-party/whatwg-url-parser/` | The URL parser with relative resolution, tested by the WPT `url/` cases |
| `third-party/dom-tree/` | The arena DOM tree and its `TreeSink`, tested by the same html5lib cases over the tree |
| `third-party/markup-validator/` | The markup checker over `dom-tree`, tested by the WPT `conformance-checkers/` documents |
| `zip-ffi/` | C ABI and public header; the browser side of the boundary to Raiton |
| `zip-cli/` | Headless browser application |
| `zip-shell/` | SwiftUI macOS application; calls `zip-ffi` only |
| `tests/tools/zip-conformance/` | Expectation checker for the suites |
| `tests/tools/wpt-html-parser/` | Native runner for the WPT html5lib parser cases |
| `tests/tools/wpt-harness/` | Browser harness for the WPT `testharness.js` cases |
| `tests/tools/wpt-bench/` | WPT-based time and memory benchmark for Zip and Chromium |
| `tests/tools/wpt-annotation/` | Opt-in diagnostic for the annotation-protocol manual server page against a local server |
| `tests/tools/wpt-url/` | Native runner for the WPT `url/` cases |
| `tests/tools/wpt-validator/` | Native runner for the WPT `conformance-checkers/` documents |
| `tests/wpt/` | Pinned upstream suite (read-only) |
| `tests/zip-expectations/` | Versioned known failures |
| `docs/conformance/` | Test status: `README.md` is the global record, one `<area>.md` page per root WPT directory adds its subfolder stats and notes, plus `parser.md`, `gaps.md`, `reproduce.md` |
| `docs/` | Parts of the project charter, cited as `§N` |

## Commands

The workspace is edition 2024, so every command below needs Rust 1.85 or newer.
An older compiler stops with `error: edition 2024 requires rustc 1.85 or newer`.
`rust-version = "1.85"` in the root manifest states the same minimum.

Reftests run only in CI. Never run `zip-wpt-reftest` locally, not even a
filtered subset or `smoke.txt`, and never run `tests/tools/run-subdir.sh` on a
scope that includes reftests. Run a manual CI workflow with the reftest scope;
see "CI".

```sh
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
cargo run -p zip-conformance -- check
cargo run -p zip-wpt-html-parser -- --out target/wpt.results
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.expectations \
  --results target/wpt.results --complete
# WPT harness areas run one subfolder scope at a time, locally and in CI.
tests/tools/run-subdir.sh --list html
tests/tools/run-subdir.sh html/semantics
tests/tools/run-subdir.sh url/
tests/tools/run-subdir.sh conformance-checkers/
cargo run -p zip-wpt-url -- --out target/wpt.url.results
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.url.expectations \
  --results target/wpt.url.results --complete
# Reftests (mathml, gif, avif, apng, png, webvtt, svg, css) run only in CI;
# never run zip-wpt-reftest or a reftest scope locally.
clang -fsyntax-only -I zip-ffi/include zip-ffi/tests/header_smoke.c
cargo build -p zip-ffi
cc -std=c11 -Wall -Wextra -Werror -I zip-ffi/include \
  zip-ffi/tests/header_smoke.c target/debug/libzip_ffi.a \
  -lc++ -framework CoreFoundation -o /tmp/zip_ffi_smoke
/tmp/zip_ffi_smoke
cargo run -p zip-wpt-bench
cargo run -p zip-cli -- about:blank
```

The syntax check alone does not prove that the ABI links: build the static
library and run the smoke test too. On macOS link without `-ldl`, and add
`-lc++ -framework CoreFoundation`, because the static library carries V8. CI
adds the Linux system libraries.

Run the suite runners while iterating, then the workspace checks above.
Clippy must stay free of warnings. `missing_docs` is denied.

`.cargo/config.toml` routes every `rustc` call through sccache with
`incremental = false`, because sccache cannot cache incremental compilations.
It applies to the workspace and to the bricks under `third-party/`. Install it
with `cargo install sccache` or `brew install sccache`; `sccache --show-stats`
shows the hit rate. CI sets the same wrapper through
`mozilla-actions/sccache-action`.

The workspace checks skip `third-party/`, because the root manifest excludes
it. The engine and each brick run their own checks in their own directory:

```sh
cd third-party/raiton-engine
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

```sh
cd third-party/html5lib-parser
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test
```

## Tests: level 3 only

Zip runs one level of tests: level 3, the conformance suites. Level 1 is a unit
test and level 2 is an integration test; Zip has neither.

- The suite is WPT, run by the runners in `tests/tools`. It decides what
  correct behavior is.
- When a suite case covers the behavior, that case is the test to pass. Run it
  before the change and again after it.
- Do not write a test of your own. When no case covers a behavior, it is a gap,
  and `docs/conformance/README.md` records it.
- Keep the two fast suites green before a commit: `url/`, and the html5lib tree
  construction cases.
- Work and test by WPT subfolder. One scope is a subfolder such as
  `html/canvas`, or `DOMAIN/` with a trailing slash for the files directly in
  one WPT directory. `tests/tools/run-subdir.sh --list html` lists the scopes
  of a zone, and `tests/tools/run-subdir.sh html/canvas` runs the scope with
  every runner that owns it and compares it alone with `--scope --complete`.
  Do not run a whole root area; run one subfolder scope at a time.
- Never edit an upstream test. Record a known failure in
  `tests/zip-expectations/` with a reason and an owner.
- Reftests run only in CI. Do not run them locally; run a manual CI workflow
  with the scope, as "CI" explains.
- `cargo test` in a brick runs its suite, and it is the brick's only test.

### Testing levels

- Smoke tests: run the smallest relevant case or filtered suite after every
  relevant change.
- Regression tests: run the related suites or filters before a commit, and
  check the dependent components for regressions.
- Full WPT suite: run the full suites periodically and in CI or nightly
  workflows.

Zip still has only level 3 conformance tests. Do not add a level 1 or level 2
test here. When no suite case covers a behavior, record the gap in
`docs/conformance/README.md`.

### Reporting and measurement

- Track passed, failed, skipped and timed-out tests separately.
- Never count a skipped or unexecuted test as passed.
- Never modify a test to hide an implementation bug. Investigate every
  unexpected failure.
- Preserve reproducible results: record the command, the suite revision and
  the expectation and results files.
- Track execution time and memory consumption of suite runs. Identify slow
  tests and investigate performance regressions.
- Do not introduce an execution-time limit without first measuring the
  existing baseline.

See `docs/07-testing.md` (§16) for the full rules.

## CI

The workflow has two stages. Stage 1 runs the fast checks in parallel: `lint`
(format and clippy), `rust-tests` (workspace tests, in parallel and not a gate
for WPT), `typescript`, `conformance` and `c-abi`. Stage 2 runs WPT scopes,
only after the fast checks pass.

- On `main` (push and nightly), CI runs stage 1, then a complete WPT run:
all subfolder scopes, plus the html5lib parser suite and the benchmark.
Complete runs happen only on `main`.
- On pull requests, CI runs stage 1, then `scopes=auto`: the diff with the
base branch chooses the scopes. A docs-only change skips the WPT stage.
- On any branch, `workflow_dispatch` runs stage 1 and the scopes in its
`scopes` input. The input is a space- or comma-separated list, or `auto` to
use the diff with `main`. A manual `auto` run can also set `base` to another
ref or commit. On a branch other than `main` the input must not be empty. On
`main`, an empty input runs every scope.

The branch must contain the current workflow file; rebase on `main` first
when it does not.

```sh
git checkout -b agent/mon-sujet
gh workflow run ci.yml --ref agent/mon-sujet -f scopes=auto
gh workflow run ci.yml --ref agent/mon-sujet \
  -f scopes="html/semantics css/css-grid"
gh run list --branch agent/mon-sujet --limit 5
gh run watch <run-id>
```

`tests/tools/ci-scopes.py` builds the matrix from the selected scopes, or
from the dedicated areas and `tests/tools/longtail-areas.txt` when the input
is empty. With `auto`, `tests/tools/affected-scopes.py` maps every changed
file through `tests/tools/scope-map.json` to explicit scopes, a zone, `all`,
`parser` or none. For an expectation file, `auto` reads the changed test paths
in its diff and selects only their scopes; a comment-only change selects none.
An unknown source file fails the plan; add a rule there.
The plan log shows each changed file and its scopes. A small selection keeps
one job per scope. A complete run keeps large scopes as their own jobs and
groups small scopes into balanced batch jobs, so it uses about 205 jobs
instead of more than 850. Inside a batch job, every scope still runs
`tests/tools/run-subdir.sh SCOPE` alone and compares alone with `--scope
--complete`; CI never merges scopes into a full-area run. The workflow cancels
an older run on the same branch and scope list.

## Conformance status

`docs/conformance/` holds the record. `README.md` is the index: the global
whole-suite score and the list of area pages. Each root WPT directory has its
own page, `docs/conformance/<area>.md`, with its totals, its per-subfolder
table and its prose notes. `parser.md`, `gaps.md` and `reproduce.md` hold the
suite details. These are the only places those numbers live: `README.md` at
the repository root carries none.

- Show the whole suite as the scope. WPT completion is the test files that pass
  whole divided by all WPT test files. Support and reference files do not
  count. A file passes only when every test in it passes.
- Keep the global state table in "The record" at the top of
  `docs/conformance/README.md`. Do not repeat an area count in another page:
  the area's own page owns it.
- A page per root WPT directory is required, including a directory with no
  test-file record. The pages under `docs/conformance/` are generated output
  and never edited by hand, neither a number nor a sentence. The only inputs
  are `tests/tools/conformance-record.tsv` (area and global totals),
  `tests/tools/conformance-prose/<area>.md` (the notes of an area) and
  `tests/tools/conformance-subfolders.json` (the per-subfolder tables).
  After a run that moves the numbers, update the record row from the run and
  run `tests/tools/conformance-pages.py --refresh`; a plain
  `tests/tools/conformance-pages.py` rewrites the pages from the committed
  sources. `tests/tools/conformance-pages.py --check` fails when a page on
  disk differs from the generated output, and CI runs it. To change a note,
  edit its file under `tests/tools/conformance-prose/`, never the page.
- Update the pages in the same change that moves the numbers. A parser or
  JavaScript advance is not done until the page matches a real run.
- Update every record together, or the change is not done:
  - the area page `docs/conformance/<area>.md`,
  - the global table in `docs/conformance/README.md` when the whole score moves,
  - the `tests/zip-expectations/` entries.
- Never put a result table back in `README.md`.
- Take the numbers from the run, never from memory (§16).
- State the new numbers in the task report.

## AI development rules

Zip is developed by AI agents. Follow these rules in every task:

- Read this file, the local `AGENTS.md`, the target module and its tests before
  editing.
- Understand the existing architecture before you modify code.
- Prefer minimal, focused changes. Do not refactor unrelated code.
- Respect existing abstractions and component boundaries.
- Do not add unnecessary dependencies or complexity.
- Never introduce speculative implementations for a later milestone.
- Do not silently leave an incomplete implementation or a `TODO`. Report the
  missing work or record the gap in `docs/conformance/README.md`.
- Document important architectural decisions where the code they affect lives.
- Start every behavior change with the failing suite case that covers it
  (§16). Keep tests close to the code.
- Use typed errors. Do not use `unwrap` or `expect` in production paths except
  for documented identifier-space limits that resource limits make unreachable.
- Every `unsafe` block needs a `// SAFETY:` comment. Every public unsafe
  function needs a `# Safety` section.
- Keep files near 200–400 lines. Split by responsibility, not mechanically.
- Never run a reftest locally, including a filtered subset. Reftests run only
  in CI.
- If the CPU is fully in use, do not start more heavy local runs. Use the
  GitHub Actions CI workflow (`.github/workflows/ci.yml`) for checks and test
  runs instead. Run the workflow manually with the scopes you need; see "CI"
  below.
- Update the local `AGENTS.md` when an interface, invariant or test command
  changes. When a local `AGENTS.md` is an index over `agents/*.md` topic
  files, update only the topic file that owns the invariant.
- Keep the conformance record in `docs/conformance/README.md` as the index:
  suite details live under `docs/conformance/`, and the plan log lives in
  `docs/first-paint-log.md`. Update the one file that owns the fact.
- When the engine needs a change in a brick, make it in the brick, suite first,
  and commit it in the brick's repository. Never copy brick code into an
  engine crate or work around the dependency.
- Do not claim a behavior works without a test or measurement.

## Performance and memory

Performance and RAM consumption are core priorities for Zip. In every change:

- Minimize unnecessary heap allocations and avoid unnecessary memory copies.
- Prefer efficient data structures. Consider CPU cache locality and data
  layout where it matters.
- Keep caches and buffers bounded, with a written limit.
- Reduce redundant computations and avoid recomputation in hot paths.
- Do not add a dependency or an abstraction without a measured need.
- Measure before and after a significant optimization. Benchmark whenever a
  meaningful performance improvement is expected; do not optimize on
  assumption.
- Evaluate both local and system-wide impact of a change.
- Never sacrifice correctness for performance.

## Git workflow

Before starting, inspect the current branch with `git branch --show-current`,
run `git status`, and inspect existing uncommitted changes. Never overwrite or
discard work that belongs to another agent.

After a logical task:

1. Review the complete diff.
2. Run the small local control before a push: `tests/tools/pre-push.sh --auto`
   (or `tests/tools/pre-push.sh SCOPE...`). It runs format, clippy, then each
   affected scope. Reftests stay skipped locally.
3. Run the remaining relevant tests.
4. Verify that no unrelated change was introduced. Stage only the files of the
   change.
5. Create a meaningful commit with a Conventional Commits message.
6. Push the completed commit to the appropriate remote branch.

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

M0 foundation is complete: workspace, core types, embedding API, C ABI, CLI, CI
and the conformance tooling.

M1 is in progress: the DOM, the HTML tokenizer and tree builder (with active
formatting elements, the adoption agency, tables, foreign content and fragment
parsing), the absolute URL parser and the HTML byte decoder exist and are
tested. Each covers a subset of its specification, not the whole of it. The parser is the first brick: it lives in `third-party/html5lib-parser` and its
suite runs there. The URL parser is the second brick: it lives in
`third-party/whatwg-url-parser`, and `zip-wpt-url` runs the WPT `url/` cases
against it. The DOM tree is the third brick: it lives in `third-party/dom-tree`
and the same html5lib cases test it over the tree. The chain of bricks is
planned in `docs/plan/brick-chain-plan.md`.

The next brick candidate, once a suite can test it whole: the selector matcher
against WPT `css/selectors/`.

M2 is in progress: the CSS tokenizer, parser and selector matcher in `zip-css`,
and the cascade and computed styles for 56 properties in `zip-style`. The
cascade reads the `style` attribute and expands the `margin`, `padding`,
`background`, `border` and `border-radius` shorthands. `zip-layout` lays out
block boxes and inline text in Ahem metrics. Value parsing is partial: colors,
lengths, the border and background parts and the text properties have readers.

M3 has started early: `zip-js` runs page scripts through V8, and `zip-engine`
re-exports its realm as `Page::run_script`, `Page::open_script_realm`,
`ScriptOutcome` and `ScriptEvaluation`. The WPT runner runs the `script`
elements of its cases.
Page scripts get `Event`, `CustomEvent` and `EventTarget` with `dispatchEvent`
over the node ancestors and `document`. They also get `fetch`,
`XMLHttpRequest`, `URL`, `document.cookie`, `iframe` documents and
`TextEncoder`/`TextDecoder`; `Page::set_network` connects a page to
`HttpNetwork`. Navigation does not run page scripts.

Conformance: the pinned WPT checkout runs its html5lib tree construction cases
through `zip-wpt-html-parser`, including the JavaScript of the scripted cases
through a small V8 runtime of its own. `zip-wpt-harness` runs the
`testharness.js` cases of `dom/`, `domparsing/`, `mathml/`, eight other areas
and part of `fetch/` over loopback HTTP; the page APIs that Zip lacks are the
usual cause of a failure or a time out. The baselines live in
`tests/zip-expectations/wpt.dom.expectations`,
`wpt.domparsing.expectations`, `wpt.mathml.expectations`,
`wpt.<area>.expectations` for the eight areas, and `wpt.fetch.expectations`.
`zip-wpt-harness` owns the 217 MathML `testharness.js` files;
`zip-wpt-reftest` owns the 283 MathML reftests in
`wpt.mathml-reftest.expectations` (its harness skip lines for those reftests do
not count as their final state). `zip-wpt-reftest` also renders the `css/`
reftests and compares the pixels, with `wpt.reftest.expectations`. Every other
top-level WPT area runs through `zip-wpt-harness` with its own expectation
file; the areas in `tests/tools/longtail-areas.txt` run through
`tests/tools/run-subdir.sh` one subfolder scope at a time with a 20 second
per-file limit and record hardware, worker and WebDriver cases as failures or
skips with their reason.
The counts live in `docs/conformance/README.md`.

Engine navigation is synchronous and accepts `about:blank` and non-base64
`data:text/html` URLs. Network navigation arrives with M4. The first paint
slice paints block boxes and Ahem text, and `zip-shell/` opens one window over
the `zip-ffi` pixel call. Rendering surfaces are not implemented. Do not
describe Zip as a working browser yet.

## Definition of done

A task is complete when:

- The implementation is finished and respects the existing architecture.
- The relevant tests and WPT suites have been executed.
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
