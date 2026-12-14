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
- `Page::render`, `RgbaImage`: the canvas of the viewport, four bytes per pixel
  in row-major sRGB. Layout boxes and display lists stay private.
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
- `Element`, `Document` and a document fragment have `append` and `prepend`,
  which take nodes and strings. A document fragment passed to `appendChild`,
  `insertBefore`, `append` or `prepend` inserts its children and is left empty.
  A document is its own parent for these methods, so a created document whose
  `body` is null still takes a child. `replaceChildren` removes the children
  and then inserts, so one mutation is two operations. `Element` also has
  `insertAdjacentElement` and `insertAdjacentText`, which check the position
  before the argument type.
- `Element.prototype.click()` dispatches a bubbling, cancelable, composed
  `click` and runs the activation behavior of the nearest element on the path
  that has one: a checkbox or radio takes its checkedness before the listeners
  and fires `input` and `change` after them, a submit button submits through
  its form owner, and a disabled control does nothing. It lives on
  `Element.prototype` because a parsed element keeps that prototype.
- `tagName` reads the owner document of a detached element, so an element that
  an XHTML document created keeps its case.
- `Element` has an `innerHTML` setter. It parses the markup with the element
  as context, so `innerHTML` on a `table` keeps its `tbody` insert, and it
  replaces the children. `textContent` follows the node kind: character data
  (a processing instruction included) reads and writes its own data, a document
  and a doctype read `null` and ignore the write, and an element or a fragment
  joins the text of its text descendants. `Text.wholeText` joins the data of
  adjacent text siblings.
- `new Text`, `new Comment` and `new DocumentFragment` make nodes. A document
  fragment has the `DocumentFragment` prototype, which inherits `Node`.
- `NodeFilter`, `document.createTreeWalker` and `document.createNodeIterator`
  exist, with the traversal methods of each. The traversal runs in JavaScript
  over the node wrappers, because the document stays private to the session. A
  filter that calls back into its walker throws `InvalidStateError`.
- `document.createRange` and `new Range()` exist, with the boundary methods,
  the content methods and the `StaticRange` constructor. A range updates on the
  tree mutations it can see.
- `MutationObserver` and `MutationRecord` exist. The queue lives in JavaScript;
  the bindings call `announce_child_list`, `announce_attribute` or
  `announce_character_data` after a successful write, and `observing` keeps a
  write cheap when no observer is registered. The callback runs as a
  microtask.
- `HTMLCollection` is live and has `length`, `item`, `namedItem`, indices,
  names and iteration. `children`, `firstElementChild`, `lastElementChild`,
  `childElementCount`, `nextElementSibling` and `previousElementSibling` read
  the tree on each access. `getElementsByTagName`, `getElementsByTagNameNS` and
  `getElementsByClassName` return an `HTMLCollection`.
- An element keeps its namespace URI and its prefix in `zip-dom`, so
  `namespaceURI`, `prefix`, `localName` and the qualified `tagName` come from
  the node. `createElement` and the parser give the XHTML namespace;
  `createElementNS` validates the qualified name and throws
  `InvalidCharacterError` or `NamespaceError`.
- `Element.attributes`, `Attr` and `NamedNodeMap` live in JavaScript, over four
  host functions that read and write the `zip-dom` attributes. Every one of
  those writes goes through `mutation::announce_attribute`, so an observer
  still sees it.
- `Element.classList` is a live `DOMTokenList` that rewrites the `class`
  attribute through `className`. `DOMImplementation` exists, and `hasFeature`
  returns true for every argument, as the DOM standard now says.
- `Element.dataset` is a live `DOMStringMap` over the `data-*` attributes.
- A processing instruction keeps no attribute table: its attributes are a view
  of its `data`, parsed on each read and written back on each change. A clone
  copies the data, so it copies the attributes too.
- An `Attr` is still not a `Node`: it has its own prototype in `attrs` and no
  `cloneNode`. It does have `ownerDocument` and `baseURI`, which read the
  document noted on the wrapper (`__zipOwner`) and fall back to the page
  document; without them the four WPT cases of a detached attribute failed.
- `Selection` holds exactly one `Range` of `range`, so it inherits the live
  journal and `getRangeAt` returns the same object. `moveBefore` validates like
  the DOM standard, then removes and inserts, so observers and ranges see two
  records and the moved element keeps no focus or animation state.
- A shadow root is a `DocumentFragment` of the same document, held by a
  `WeakMap` from its host, so `zip-dom` keeps no shadow edge and a tree walk
  sees only the light tree. `attachShadow` takes `open` and `closed`, and a
  `closed` root stays invisible through `shadowRoot`.
- A frame document has its frame's window: `contentDocument.defaultView ===
  contentWindow`, `contentWindow.document === contentDocument` and
  `contentWindow.frameElement === frame`. It runs its `script` elements once
  when it is built, in tree order. A frame document gets a realm of its own:
  `open_frame_realm` builds a second V8 context over the same session, keyed by
  the document root in `FRAME_REALMS`, and `__zipOpenFrameRealm` and
  `__zipEvalInFrame` reach it. The page realm and its frame realms share one
  security token object, so each reads the nodes of the other; V8 compares
  tokens by identity, so a token per realm throws `TypeError: no access` on the
  first cross-realm read. `close_frame_realms` drops every frame realm with the
  page realm.
- An `iframe` builds its document on the first read of `contentDocument`, and
  fires one `load` per source on the element and on its window. The writes of
  `appendChild`, `insertBefore` and `replaceChild` are wrapped on
  `Element.prototype` and `Fragment.prototype`, not on `Node.prototype`,
  because `node::install_node_methods` runs after the modules and would replace
  a wrapper there. A frame asks its host for the bytes of its `src` through
  `Page::set_frame_loader` (`FrameLoader`): the engine never reads a file or a
  socket itself, and a host that gives `None` leaves the frame empty. A frame
  runs no script and has no navigation.
- `load` is never fired from inside another `load`: `frame` counts the handlers
  that are running (`FIRING`) and sends the next one to a microtask, so a test
  that sets the source of a second frame inside its handler sees the outer one
  finish first.
- The store keeps only an HTML or XML kind, so a document notes the content
  type its creator asked for (`__zipContentType`). Without it a `parsererror`
  document, whose element is in the XHTML namespace, would call itself XHTML.
- `HTMLElement`, `HTMLUnknownElement` and the per-tag interfaces exist, and
  `document.createElement` and `createElementNS` give a created element the
  prototype of its interface. An element the parser built keeps
  `Element.prototype`.
- `setAttribute` lowercases the name on an element in the HTML namespace, and
  `nodeName` returns the HTML-uppercased qualified name. A namespaced attribute
  keeps its case, and the `*NS` methods compare the local name exactly.
- A clone keeps the namespace URI and the prefix of its element and of each of
  its attributes.
- A rejected DOM mutation throws a `DOMException` with the name and legacy code
  that the DOM standard gives. A value that is not a node throws a `TypeError`.
- `appendChild`, `insertBefore` and `replaceChild` run the DOM pre-insertion
  validity checks in their standard order before any write, so the parent kind,
  the inclusive-ancestor rule and the reference-child rule win in that order.
  A doctype may go before the root element, as a standard document has it.
- The global object is the window: `window` and `self` point back to it, so
  `window.document` and `window === globalThis` hold.
- The session holds one `zip_dom::Document` arena and several document roots in
  it, so a `NodeId` stays unique for the whole realm and a wrapper still carries
  only its identifier. `Document::create_document(html)` adds a root;
  `ownerDocument` walks to the root of the tree. `new Document()`,
  `document.implementation.createHTMLDocument`, `createDocument` and
  `createCDATASection` use it, and the `document` methods live on
  `Document.prototype`, which inherits `Node.prototype`.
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
- The event classes follow the UI Events surface: `UIEvent`, `FocusEvent`,
  `MouseEvent`, `WheelEvent`, `KeyboardEvent` and `CompositionEvent` copy their
  members into the base event state, so every getter and the dispatch behave the
  same. `document.createEvent` accepts the 19 legacy aliases and returns an
  uninitialized event. The window is an event target: it ends the path of a
  document event, `window.event` is `[Replaceable]` and set only during a
  dispatch, and touch and wheel listeners on window, document, documentElement
  and body are passive by default. An `on*` handler attribute is a listener
  added at the position of its assignment; a body or frameset forwards it to
  the window, and `onload` on an element is stored only, because `frame` calls
  it itself.
- Navigation does not run page scripts. A host calls `run_script` itself.
- The `zip-layout` crate keeps the `body` box and its block children. Width, height,
  `margin-*` and `padding-*` come from the cascade when they are pixel lengths;
  otherwise the body is inset by 8px and as wide as the viewport leaves, and a
  child has no margin. A `div` is block, and any other child needs a declared
  `display: block`. A body with `height: auto` has a content height of zero.
  `zip-style` has no user agent origin, so a zero margin counts as undeclared.
  Layout types stay private.
- `Page::render` paints a white canvas, then the background of the root
  element over the whole canvas, or the body background when the root has
  none, which is what CSS propagates. It then paints each block box in layout
  order, then the border frame of each box inside its edge, as `solid`
  whatever the style says. A translucent colour blends source-over in 8-bit sRGB. The colour
  reader covers `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, `rgba()`, `transparent`
  and five named colours; another form paints nothing until value parsing
  exists.

## Script modules

`src/script/` keeps one page API area per module: `range`, `mutation`,
`collections`, `iterator`, `traversal`, `events`, `attrs`, `tokens`,
`namespaces`, `implementation`, `interfaces`, `processing`, `dataset`,
`order` (document order, `isEqualNode`), `style` (`CSSStyleDeclaration`),
`parser` (`DOMParser`), `selection` (`Selection`, `getSelection`),
`move_before` (`Node.moveBefore`), `shadow` (`attachShadow`, `ShadowRoot`) and
`frame` (the `iframe` document, its window and its `load`). A
module offers `install(scope)` for its
classes and globals and `install_document(scope, object)` for its `document`
methods; `bindings` calls both. A module owns its file and its test file under
`tests/`. It uses the `pub(crate)` helpers of `bindings` to build or read a
wrapper, and never edits another module. The feature modules keep their classes
in JavaScript because those only need the `Node` surface, and the document
stays private to the session.

A module that runs after another one can redefine the same property. Keep the
`install` order and the `install_document` order the same, and do not leave two
definitions of one method: delete the stub when the real one arrives.

A module whose `install_document` compiles JavaScript must do it once per
realm, because a test creates documents by the hundred. `bindings` marks the
realm (`__zipRealmSurface`) after the first document and then calls only the
`install_document` functions that set a function on the object; `range`,
`iterator` and `processing` compile, so they run once. The class table and the
node cache belong to the realm, never to one document.

`range` keeps a journal of the tree and data mutations of the realm with an
absolute index, and a range replays it from its last read. A range costs its
reads, not its age. The journal is capped at 8,000 records: a range that falls
behind loses the oldest ones, which is the documented limit. A wrapper that
records a mutation must not walk the live child list for a first or last child;
`fastIndexOf` reads `firstChild`, `lastChild` or the length instead, or 10,000
appends cost a minute.

`src/script/bindings/` holds the shared Node and Element surface, one file per
responsibility: `support` (session reads, throws, property setters), `wrapper`
(the object and the cache of one node), `document` (the `document` object and
its creators), `node` (node reads and the `Node.prototype` table), `tree` (the
tree writes), `query` (the selectors) and `element` (the accessors).
`classes.js` holds the JavaScript classes; `include_str!` keeps it a plain
file. Only `mod.rs` re-exports a helper for a feature module.

## Dependencies

`zip-base`, `zip-dom`, `html5lib-parser`, `zip-net`, `zip-style` and `v8`.
`zip-style` is used only for the selector queries of the page scripts, so the
DOM API and the cascade share one matcher. V8 is a cross-platform
C++ dependency and brings no platform UI type. `html5lib-parser` is a brick of
the project, so a parser change goes into the brick and not into this crate.
Never depend on `zip-ffi`, `zip-cli` or shell code.

## Tests: level 3 only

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
`TypeError` cases. It covers `append` and `prepend` with nodes and strings, the
fragment that inserts its children, the `innerHTML` setter with its context
parse, the `Text`, `Comment` and `DocumentFragment` constructors, and
`TreeWalker` with a rejecting and a skipping filter.
`tests/script_range.rs` covers the range boundary methods, the content
methods, the error names and `StaticRange`. `tests/script_mutation.rs` covers
the record types, the option validation, the microtask callback and two
observers on one mutation. `tests/script_collections.rs` covers the live
`HTMLCollection`, its names and the element children. `tests/script_iterator.rs`
covers `NodeIterator` traversal and the removal during filtering.
`tests/script_namespaces.rs` covers the namespace of an element and of an
attribute, the qualified name and the three lookup methods.
`tests/script_attrs.rs` covers `Attr`, the live `NamedNodeMap` and the simple
attribute methods. `tests/script_tokens.rs` covers `classList` and its errors.
`tests/script_implementation.rs` covers `document.implementation`.
`tests/script_processing.rs` covers the pseudo-attributes of a processing
instruction and their writes. `tests/script_interfaces.rs` covers the interface
prototype of a created element. `tests/script_dataset.rs` covers the
`DOMStringMap` reads, writes and errors.
`tests/events.rs` covers registration, removal, the `once` and `passive`
options, the three dispatch phases, the propagation and canceled flags,
`CustomEvent` detail, re-entrant dispatch and listener changes during a
dispatch. Run the suite case that covers the change, before and after it.
