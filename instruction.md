# Zip — Project Instructions

Zip is an independent web browser engine written in Rust, with a native Swift
macOS shell written in SwiftUI. The engine must stay platform independent,
headless capable and embeddable. The shell consumes the engine only through
`zip-ffi`.

SwiftUI is the user-interface framework of the shell only. The engine must
never depend on SwiftUI. See §17.

This page is the entry point. The full charter is split into parts under
[`docs/`](docs/) so an agent reads only the parts its task needs. Section
numbers (`§1` to `§24`) are stable: other files cite them, so never renumber a
section.

## Parts

| Part | Sections | File | Read it when you ... |
|---|---|---|---|
| 1 | §1 | [`docs/01-ai-first-development.md`](docs/01-ai-first-development.md) | need the AI-first development rules |
| 2 | §2–§3 | [`docs/02-project-philosophy.md`](docs/02-project-philosophy.md) | need the browser-application / web-engine split |
| 3 | §4–§8 | [`third-party/raiton-engine/docs/03-architecture.md`](third-party/raiton-engine/docs/03-architecture.md) | touch crate layout, dependencies, API or rendering |
| 4 | §9–§10 | [`third-party/raiton-engine/docs/04-ai-first-code.md`](third-party/raiton-engine/docs/04-ai-first-code.md) | write or change engine code |
| 5 | §11 | [`third-party/raiton-engine/docs/05-javascript.md`](third-party/raiton-engine/docs/05-javascript.md) | work on JavaScript |
| 6 | §12–§15 | [`third-party/raiton-engine/docs/06-runtime-memory-performance.md`](third-party/raiton-engine/docs/06-runtime-memory-performance.md) | work on memory, threads, speed or networking |
| 7 | §16 | [`third-party/raiton-engine/docs/07-testing.md`](third-party/raiton-engine/docs/07-testing.md) | add or run tests |
| 8 | §17–§18 | [`docs/08-shell-and-ffi.md`](docs/08-shell-and-ffi.md) | touch the shell or the C ABI |
| 9 | §19–§20 | [`docs/09-quality-and-conventions.md`](docs/09-quality-and-conventions.md) | review errors, `unsafe` or Rust style |
| 10 | §21–§22 | [`third-party/raiton-engine/docs/10-milestones.md`](third-party/raiton-engine/docs/10-milestones.md) | plan work or check the definition of done |
| 11 | §23–§24 | [`docs/11-workflow.md`](docs/11-workflow.md) | start or end a task |

Start with [`AGENTS.md`](AGENTS.md). It holds the short operating rules for
daily work.

## Third-party repositories

The engine itself lives in its own repository, `third-party/raiton-engine`
(the Raiton engine), used by path by the browser crates. It holds the engine
crates, the WPT suites and runners in `tests/`, the conformance record and the
engine documentation in `docs/`, and the bricks in `third-party/`.

The parts of the engine that one conformance suite can test to 100% live as
bricks under `third-party/raiton-engine/third-party/`, each in a repository of
its own and used by path. `html5lib-parser` is the first: it is the HTML
parser, and the WPT html5lib tree construction cases test it alone.
`whatwg-url-parser` is the second: it is the URL parser, and the WPT `url/`
cases test it alone. `dom-tree` is the third: it is the tree the parser
builds, and the same html5lib cases test it over the tree. A brick belongs to
the project: its code, tests and docs are yours to change, commit and push.
Only the upstream suites and the case files they supply stay read-only. §4
owns the rules, and each brick carries its own `AGENTS.md`.

## Conformance status

[`third-party/raiton-engine/docs/conformance/README.md`](third-party/raiton-engine/docs/conformance/README.md) shows the scope of
the whole WPT suite, the checks that pass, a completion percentage,
and the gaps that remain. The completion number uses the whole suite as the
scope and the passing checks as the progress, so it moves with each advance. It
is the only record of the numbers. Update it in the same change as the code.
Section §16 owns the rule, and [`AGENTS.md`](AGENTS.md) repeats it in short
form.

## Editing the charter

- Keep the text verbatim when you move it. Update the part, not a copy.
- Never duplicate a rule across parts. Link to it instead.
- Add a new part only when no existing part owns the subject.
- Update [`AGENTS.md`](AGENTS.md) too when a rule changes, and update this
  table when a part gains or loses sections.
