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
- `EngineEvent`: ordered state changes.
- `EngineError`: typed failures, including `ScriptError`.
- `Page::from_html`, `Page::run_script`, `ScriptOutcome`: one page without an
  engine, and one script run that reports only safe summaries.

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
- A script runs in a fresh V8 realm over a thread-local session that holds the
  page document. The session is always taken back, also when the script throws.
  V8 starts once per process.
- A script result carries only the completion text and counts. A thrown or
  unparsable script returns `EngineError::ScriptError`.
- Navigation does not run page scripts. A host calls `run_script` itself.

## Dependencies

`zip-base`, `zip-dom`, `zip-html`, `zip-net` and `v8`. V8 is a cross-platform
C++ dependency and brings no platform UI type. Never depend on `zip-ffi`,
`zip-cli` or shell code.

## Tests

```sh
cargo test -p zip-engine
cargo clippy -p zip-engine --all-targets -- -D warnings
```

Integration tests cover event order, URL and data URL validation, document
loading, limits, closing and shutdown. `tests/script.rs` covers `document.write`,
DOM mutation, the title setter, the completion value and typed script errors.
Work test-first (§16): write the failing test, then the code.
