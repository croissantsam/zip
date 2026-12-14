# 4. Repository Architecture

Keep the existing crate structure unless there is a concrete technical reason to change it.

### Web Engine

| Crate | Responsibility |
|---|---|
| `zip-base` | Common types, tokens, units, interned strings, arenas |
| `zip-net` | HTTP, TLS, cookies, cache, URL handling |
| `html5lib-parser` | HTML tokenizer and tree builder over a tree sink. It is the first brick: it lives in `third-party/html5lib-parser`, a repository of its own, and the workspace uses it by path |
| `dom-tree` | DOM tree, `TreeSink` and parse entry points. It is the second brick: it lives in `third-party/dom-tree`, a repository of its own |
| `zip-dom` | Re-exports the `dom-tree` brick for the engine, and adds the XML entry points |
| `zip-css` | CSS tokenizer, parser, selectors, values |
| `zip-style` | Cascade, inheritance, computed styles, invalidation |
| `zip-layout` | Box tree, block, inline, flex, grid, tables |
| `zip-paint` | The canvas and the painter of layout boxes; display lists, stacking, text and images come later |
| `zip-gfx` | Rasterization, compositing, graphics backends |
| `zip-js` | JavaScript engine and Web IDL bindings |
| `zip-api` | Fetch, DOM APIs, Storage, timers and browser APIs |
| `zip-engine` | Engine, Page, Frame, navigation and lifecycle |

### Integration and Applications

| Component | Responsibility |
|---|---|
| `zip-ffi` | Stable C ABI |
| `zip-cli` | Headless browser application |
| `zip-webdriver` | WebDriver server |
| `shell/ZipShell` | Native macOS browser written in Swift with SwiftUI |

### Tests

```text
tests/
  wpt/
  test262/
  zip-expectations/
  tools/
    zip-conformance/
    wpt-html-parser/
    wpt-url/
```

Do not create a new crate simply to make the architecture look more modular.

### Third-party bricks

A part of the engine that one conformance suite can test to 100% becomes a
brick: a small crate in `third-party/<name>/`, in a repository of its own, used
by path. `third-party/html5lib-parser` is the HTML parser, and the WPT html5lib
tree construction cases test it alone. `third-party/whatwg-url-parser` is the URL
parser, and the WPT `url/` cases test it alone.

- The repositories belong to the project. Their code, tests and docs are
  editable and pushable. They are not vendor code: do not treat them like
  `tests/wpt` and `tests/test262`, which stay read-only.
- A brick depends on nothing from the engine. It owns its types, or writes
  through a trait the caller implements, so any host can use it.
- A brick names its suite in its own `AGENTS.md` and `README.md`: the cases that
  run, the cases that do not, and the reason.
- A brick holds one spec area and one job. Do not add a second concern to it.
- Extract a part as a brick only when a suite can test it with no page, layout,
  window or engine. The rest stays in the engine crates.
- The root workspace excludes `third-party/`, so the workspace checks do not
  cover a brick. Each brick documents its own commands.
- A brick carries the metadata a release needs and publishes on crates.io, so a
  host outside Zip can use it. That keeps the interface honest.

The next candidate, once a suite can test it whole: the selector matcher
against WPT `css/selectors/`. The chain of bricks is planned in
[`brick-chain-plan.md`](brick-chain-plan.md).

# 5. Strict Dependency Boundaries

```text
ZipShell (Swift + SwiftUI)
      |
      v
   zip-ffi
      |
      v
  zip-engine
      |
      v
  Engine subsystems
```

The engine must never depend on the shell.

The shell must never directly access internal engine crates.

The only supported integration boundary between Swift and Rust is the public interface exposed by `zip-ffi`.

Rules:

- `zip-engine` must not depend on `zip-ffi`.
- `zip-ffi` may depend on the public API of `zip-engine`.
- `ZipShell` must communicate with Rust through `zip-ffi`.
- `zip-cli` must use the engine's public API.
- `zip-webdriver` must use the engine's public API.
- Internal implementation details must not leak into the FFI.
- No Swift-specific types may appear in engine interfaces.
- No macOS-specific types may appear in engine interfaces.

The engine must remain compilable without compiling the Swift application.

# 6. Engine Public API and Embedding

`zip-engine` must expose a clean embedding API.

The public API should provide:

- Engine initialization and shutdown.
- Browser context creation.
- Page creation and destruction.
- Navigation.
- Page lifecycle management.
- Viewport configuration.
- Input event delivery.
- Resize events.
- Rendering surface management.
- Frame delivery.
- Resource loading configuration.
- Console and diagnostic events.

The actual implementation must prioritize simple APIs, explicit ownership, minimal allocations, predictable lifecycles and stable interfaces.

The embedding API must not expose internal DOM or layout implementation structures.

# 7. Browser Contexts, Tabs and Pages

Keep browser concepts separate from web document concepts.

The shell manages browser windows, tabs, user profiles, bookmarks, history interfaces, download interfaces and browser preferences.

The engine manages browser contexts, pages, frames, documents, navigation state, JavaScript execution contexts and rendering state.

A browser tab is not the same object as a DOM document.

A browser window is not the same object as a web page.

The shell maps its own tab identifiers to engine page identifiers.

The engine must not maintain browser UI state.

# 8. Rendering and Platform Abstraction

The engine owns display list generation, paint invalidation, rasterization, compositing, rendering lifecycle and rendering resource management.

The platform integration layer owns native rendering surfaces, GPU device initialization, platform-specific graphics integration, input translation and platform services through explicit host interfaces.

The Swift shell owns the native window and provides the appropriate rendering surface to the engine.

The engine must not require `NSWindow` or SwiftUI.

Avoid unnecessary pixel copies and prefer efficient GPU resource sharing where supported.

Keep graphics backends replaceable.

