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
- `Page::open_script_realm`, `ScriptRealm`, `ScriptEvaluation`: a realm that
  stays open across evaluations and reports one safe summary per evaluation.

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
- A script sees one wrapper object per node for the life of its realm, so two
  reads of the same node compare equal. `document` is the wrapper of the root
  node, so it has the node methods and properties too.
- `childNodes` is a live `NodeList`: it reads the tree on each access, keeps
  one object per node, and reports indices, `length`, `item` and the array
  iteration helpers.
- `CharacterData` (`Text` and `Comment`) has `data`, `nodeValue`, `textContent`,
  `length`, `substringData`, `appendData`, `insertData`, `deleteData` and
  `replaceData`. Offsets and counts follow the WebIDL `unsigned long` rule, so
  `-1` becomes 4294967295 and a huge count clamps at the data length. An offset
  past the length throws `IndexSizeError` with code 1; a missing argument throws
  `TypeError`; extra arguments are ignored. A wrapper keeps the JavaScript
  string, so a lone surrogate survives a round trip, while the document stores
  its UTF-8 form. Each read of a character node compares the stored copy with
  the document, so a change made outside the bindings, such as the text merge of
  `document.write`, reaches the script.
- `Element`, `Document` and a document fragment have `querySelector` and
  `querySelectorAll`. `Element` also has `matches`, `closest` and the legacy
  `webkitMatchesSelector` alias. A bad selector throws a `SyntaxError`
  `DOMException` with code 12, and a missing argument throws `TypeError`.
  `querySelectorAll` returns a static `NodeList`.
- A rejected DOM mutation throws a `DOMException` with the name and legacy code
  that the DOM standard gives. A value that is not a node throws a `TypeError`.
- A script runs in a V8 realm over a thread-local session that holds the page
  document. `open_script_realm` keeps the realm open, so globals and promise
  jobs persist. V8 runs pending promise jobs after each evaluation. Only one
  realm can be open on a thread. The session comes back when the realm drops,
  also after an error. V8 starts once per process.
- A script result carries only the completion text and counts. A thrown or
  unparsable script returns `EngineError::ScriptError`.
- Page scripts get the DOM event system. `Event` and `CustomEvent` carry the
  type, the phase, the target and the propagation and canceled flags.
  Listeners live in the realm and are keyed by target identity, so every
  wrapper of one node shares a list and the document node shares the list of
  the `document` global. A dispatch runs capture, target and bubble phases and
  resets its propagation flags when it ends. A listener added during a dispatch
  waits for the next one; a listener removed during a dispatch is skipped. A
  listener that throws has no effect on the rest of the dispatch.
- Navigation does not run page scripts. A host calls `run_script` itself.

## Dependencies

`zip-base`, `zip-dom`, `html5lib-parser`, `zip-net`, `zip-style` and `v8`.
`zip-style` is used only for the selector queries of the page scripts, so the
DOM API and the cascade share one matcher. V8 is a cross-platform
C++ dependency and brings no platform UI type. `html5lib-parser` is a brick of
the project, so a parser change goes into the brick and not into this crate.
Never depend on `zip-ffi`, `zip-cli` or shell code.

## Tests

```sh
cargo test -p zip-engine
cargo clippy -p zip-engine --all-targets -- -D warnings
```

Integration tests cover event order, URL and data URL validation, document
loading, limits, closing and shutdown. `tests/script.rs` covers `document.write`,
DOM mutation, the tree methods (`appendChild`, `removeChild`, `insertBefore`,
`replaceChild`, `remove`, `cloneNode`, `contains`, `isSameNode`), the
`ChildNode` methods (`before`, `after`, `replaceWith`), node wrapper identity,
the live `NodeList`, `DOMException` names and codes, the document as a node,
`innerHTML` serialization, comment and text nodes, the title setter, the
completion value,
typed script errors and the persistent script realm: shared globals, promise
jobs between evaluations, per-evaluation counts and recovery after a throw.
`tests/script.rs` also covers the `CharacterData` surface: the `data` setter
with `null`, `undefined` and a number, the UTF-16 `length`, the five edit
methods and their bounds errors, and the stored copy after `document.write`
merges text into a node. It covers the selector methods: the static `NodeList`
of `querySelectorAll`, `matches`, `closest`, and the `SyntaxError` and
`TypeError` cases.
`tests/events.rs` covers registration, removal, the `once` and `passive`
options, the three dispatch phases, the propagation and canceled flags,
`CustomEvent` detail, re-entrant dispatch and listener changes during a
dispatch. Work test-first (§16): write the failing test, then the code.
