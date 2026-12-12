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
- Tree builder.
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

### M7 — Native Shell

- Swift application.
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
2. Its module boundaries remain clear.
3. Its public interfaces are understandable.
4. Engine and shell responsibilities remain separate.
5. Relevant unit tests pass.
6. Relevant Test262 tests pass when JavaScript runtime behavior is affected.
7. Relevant WPT tests pass when browser behavior is affected.
8. Clippy passes for affected crates.
9. No unnecessary allocations or copies were introduced.
10. Performance and memory impact have been evaluated when relevant.
11. Documentation is updated when architecture changes.
12. No unrelated code has been modified unnecessarily.

