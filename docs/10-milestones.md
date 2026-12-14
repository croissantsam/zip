# 21. Development Milestones

### M0 — Foundation

- Workspace.
- Core types.
- Public engine API.
- FFI boundary.
- CLI.
- Test infrastructure.
- CI.

### M1 — HTML and DOM

- HTML tokenizer.
- Tree builder. It is the first brick: `third-party/html5lib-parser`, a
  repository of its own, tested by the WPT html5lib tree construction cases.
- DOM.
- URL and encoding.

### M2 — CSS and Layout

- CSS tokenizer and parser.
- Selectors.
- Cascade and computed styles.
- Block and inline layout.

### M3 — JavaScript

- V8 integration through `rusty_v8`.
- Test262 integration.
- Web IDL.
- DOM bindings.
- Browser APIs.
- ECMA-402 validation.

### M4 — Networking

- HTTP.
- TLS.
- Cookies.
- Cache.
- Resource loading.

### M5 — Advanced Layout and Resources

- Flexbox.
- Grid.
- Images.
- Fonts.
- Text shaping.
- SVG.

### M6 — Rendering

- Display list.
- Rasterization.
- Compositing.
- Metal backend.
- The first reftest-driven slice has started: the runner, the expectations
  and a paint slice of `css/` exist, as recorded in
  [`first-paint-plan.md`](first-paint-plan.md).

### M7 — Native Shell

The first window exists in `zip-shell/`. The view plan and the per-view
`zip-ffi` calls are in [`m7-shell-plan.md`](m7-shell-plan.md).

- Swift application with SwiftUI for the browser UI.
- FFI integration.
- Native events.
- Window lifecycle.
- Tabs and browser UI.

### M8 — Performance and Memory

- Benchmarking.
- CPU optimization.
- Memory optimization.
- Cache tuning.
- Incremental computation.
- Resource lifecycle improvements.

# 22. Definition of Done

A feature is complete when:

1. Its behavior is implemented correctly.
2. The suite case that covers the behavior failed before the change and passes
   after it, or the gap is recorded in `docs/conformance-status.md`.
3. Its module boundaries remain clear.
4. Its public interfaces are understandable.
5. Engine and shell responsibilities remain separate.
6. Relevant Test262 cases pass when JavaScript runtime behavior is affected.
7. Relevant WPT cases pass when browser behavior is affected.
9. Clippy passes for affected crates.
10. No unnecessary allocations or copies were introduced.
11. Performance and memory impact have been evaluated when relevant.
12. Documentation is updated when architecture changes.
13. No unrelated code has been modified unnecessarily.

A brick in `third-party/` meets the same list in its own repository, with its
own suite (§4). A parser change is made in the brick, never in a copy of its
code in an engine crate.

