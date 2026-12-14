# zip-engine

## Responsibility

The public embedding API and lifecycle core. It owns browser contexts, pages,
navigation state and ordered engine events. It must not know about Swift,
AppKit, the C ABI, browser chrome, CSS, layout or rendering internals.

## Public API

- `Engine`: context/page creation, closing, navigation, viewport changes,
  event polling and shutdown.
- `EngineConfig`, `ContextConfig`, `PageConfig`: explicit limits and inputs.
- `ContextId`, `PageId`, `NavigationId`: non-zero, never reused.
- `Page`, `DocumentLifecycle`: read-only state, document presence and title.
- `Page::render`, `RgbaImage` (re-exported from `zip-paint`): the canvas of the
  viewport, four bytes per pixel in row-major sRGB. Layout boxes and display
  lists stay private.
- `EngineEvent`: ordered state changes.
- `EngineError`: typed failures, including `ScriptError`.
- `Page::from_html`: one page without an engine.
- `Page::run_script`, `Page::open_script_realm`, `ScriptOutcome`,
  `ScriptRealm`, `ScriptEvaluation`, `FrameLoader`: re-exported from `zip-js`,
  which owns the realm and the DOM bindings.
- `Page::set_network`, `Network`, `Request`, `Response`, `RequestId`,
  `NetError`, `HttpNetwork`, `SharedNetwork`: the transport under page
  `fetch`. `zip-js` owns the promise; this crate owns the socket.

The event system is part of the script surface, not of this API: page scripts
see `Event`, `CustomEvent` and `EventTarget`.

`zip-engine` re-exports `ViewportSize` from `zip-base`; no other base type is
part of the embedding API yet. DOM documents stay private to pages.

## Invariants

- The engine owns every page. A context only holds page identifiers.
- Identifiers are never reused during one engine lifetime.
- Context and page counts respect `EngineConfig::max_contexts` and
  `ContextConfig::max_pages`.
- Events are queued in order and removed only by `next_event`. Closing a page
  discards its pending events and queues one `PageClosed` event.
- The event queue is bounded by `EngineConfig::max_events`. Operations that
  cannot queue all of their events return `EngineError::EventQueueFull`
  before changing state. Closing a page or context may discard its own pending
  events to make room.
- `shutdown` is idempotent, releases all state and makes fallible operations
  return `EngineError::Shutdown`.
- Navigation is synchronous. It accepts `about:blank` and non-base64
  `data:text/html` URLs. Do not imply network support.
- A page owns its parsed `zip-dom::Document`. Only safe summaries such as
  `Page::title` and `Page::has_document` are public; never expose DOM internals.
- Page scripts run in the `zip-js` crate, which owns the V8 realm and the
  DOM bindings. Its invariants are in `zip-js/AGENTS.md`.
- Navigation does not run page scripts. A host calls `run_script` itself.
- Page `fetch` runs off the script thread. `HttpNetwork` starts one worker on
  its first request and pushes each finished response into a queue that
  `ScriptRealm::pump` drains, so V8 never blocks on a socket. One network
  serves many pages: create one and lend it with `SharedNetwork`. A network
  with a base URL resolves a relative page URL against it, and a network
  without one accepts absolute `http:` URLs only. `https:` returns
  `UnsupportedScheme` until TLS arrives, and a page with no network rejects
  every request.
- The `zip-layout` crate keeps the `body` box and its block children. Width, height,
  `margin-*` and `padding-*` come from the cascade when they are pixel lengths;
  otherwise the body is inset by 8px and as wide as the viewport leaves, and a
  child has no margin. A `div` is block, and any other child needs a declared
  `display: block`. A body with `height: auto` has a content height of zero.
  `zip-style` has no user agent origin, so a zero margin counts as undeclared.
  Layout types stay private.
- `Page::render` hands the layout to `zip-paint`, which owns the canvas and the
  box painter. See `zip-paint/AGENTS.md`.

## Script modules

Page scripts live in `zip-js`, one module per page API area. See
`zip-js/AGENTS.md`.

## Dependencies

`zip-base`, `zip-dom`, `zip-js`, `zip-layout`, `zip-net` and `zip-paint`.
`zip-js` owns the V8 realm and the DOM bindings, so the engine talks to it only
through `ScriptRealm`, `ScriptHost` and `ScriptError`. `zip-layout` supplies the
block boxes of `Page::render`, and `zip-paint` turns them into an image; the
types of both stay private. Never depend on `zip-ffi`, `zip-cli` or shell code.

## Tests: level 3 only

```sh
cargo test -p zip-engine
cargo clippy -p zip-engine --all-targets -- -D warnings
```

`cargo test` runs no Rust test: this crate has no unit or integration test
file. Its conformance comes from the WPT `dom/` cases through
`zip-wpt-harness`, and `docs/conformance-status.md` records what runs.
