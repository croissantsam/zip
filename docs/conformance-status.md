# Conformance status

Everything about Zip's tests: the suites, the runners, the result, and what does
not run yet.

The rules live in [`07-testing.md`](07-testing.md) (§16) and
[`../tests/README.md`](../tests/README.md). All counts live in the two tables of
this record and nowhere else. Update them in the same change that moves a
number, and keep the other sections free of counts.

## The record

Counts from runs on 2026-12-14, 2026-12-15 and 2026-12-16 (the reftests and `html/`), at
the pins below. Take new counts from a new run, never from this page.

| Suite | Pin | What runs | Passing checks | Completion |
|---|---|---|---|---|
| WPT, html5lib parser cases | `3d7a5a5` | 62 case files, 1,973 cases | 1,973 cases | 2.5% of the 78,097 WPT test files |
| WPT, `url/` cases | `3d7a5a5` | 4 run files, 1,376 cases | 1,376 cases | 100% of the 1,376 cases |
| WPT, `dom/` harness | `3d7a5a5` | 731 run files of 868, 61,841 tests | 61,583 tests | 99% of the 61,841 tests |
| WPT, `fetch/` harness | `3d7a5a5` | 595 files, 3,894 tests | 2,619 tests | 67% of the 3,894 tests |
| WPT, `domparsing/` harness | `3d7a5a5` | 108 files, 3,733 tests | 2,873 tests | 77% of the 3,733 tests |
| WPT, `mathml/` harness | `3d7a5a5` | 651 files, 2,902 tests | 40 tests | 1.4% of the 2,902 tests |
| WPT, `html/` harness | `3d7a5a5` | 12,636 run files, 107,407 tests | 85,411 tests | 80% of the 107,407 tests |
| WPT, `conformance-checkers/` | `3d7a5a5` | 4,400 files, 0 tests | 0 | 0% |
| WPT, eight area harnesses | `3d7a5a5` | `svg/`, `referrer-policy/`, `content-security-policy/`, `mixed-content/`, `service-workers/`, `shadow-dom/`, `navigation-api/`, `webvtt/`: 7,137 files, 49,570 tests | 1,292 tests | 2.6% of the 49,570 tests |
| WPT, reftests | `3d7a5a5` | 18,990 case files under `css/`: 1,281 pass, 1,831 fail, 15,878 skip | 1,281 case files | 6.7% of the 18,990 reftest files |
| Test262, V8 | `e4a5a93b` | 53,999 files of 54,293, 85,152 cases | 82,825 cases | 97.3% of the 85,152 cases |
| Test262, Zip host | `e4a5a93b` | 53,999 files of 54,293, 85,152 cases | 82,788 cases | 97.2% of the 85,152 cases |

### The WPT areas

The rows below split the 78,097 WPT files by area. `Passes` and `Does not pass`
use the unit of the runner that owns the area, so a row of cases, subtests and
files sits next to another; the unit column names it. A file the runner never
reads counts as not run, not as a measured failure.

| Area | WPT files | Share | Unit | Passes | Does not pass | Remaining |
|---|---:|---:|---|---:|---:|---:|
| `html/syntax/parsing` (outside the 78,097) | 62 `.dat` | — | cases | 1,973 | 0 | 0% |
| `url/` | 6 | 0.0% | cases | 1,376 | 0 | 0% |
| `dom/` | 796 | 1.0% | subtests | 61,583 | 258 (206 fail, 52 timeout) | 0.4% |
| `fetch/` | 346 | 0.4% | tests | 2,619 | 1,275 (954 fail, 321 timeout) | 32.7% |
| `cookies/` | 61 | 0.1% | tests | 508 | 35 (31 fail, 4 timeout) | 6.4% |
| `xhr/` | 146 | 0.2% | tests | 635 | 10 (10 fail) | 1.6% |
| `domparsing/` | 104 | 0.1% | tests | 2,873 | 860 (812 fail, 48 timeout) | 23.0% |
| `css/` reftests | 18,990 | 24.3% | files | 1,281 | 17,709 (1,831 fail, 15,878 skip) | 93.3% |
| `css/` other cases | 21,554 | 27.6% | files | 0 | 21,554 not run | 100% |
| `html/` outside the parser cases | 12,275 | 15.7% | tests | 85,411 | 21,996 (17,760 fail, 4,225 timeout) | 20.5% |
| `conformance-checkers/` | 4,172 | 5.3% | files | 0 | 4,172 not run | 100% |
| `svg/` | 2,652 | 3.4% | tests | 646 | 7,638 (7,368 fail, 270 timeout) | 92.2% |
| `referrer-policy/` | 1,487 | 1.9% | tests | 2 | 15,086 (2,626 fail, 12,460 timeout) | 100.0% |
| `content-security-policy/` | 994 | 1.3% | tests | 106 | 3,378 (978 fail, 2,400 timeout) | 97.0% |
| `mixed-content/` | 389 | 0.5% | tests | 0 | 10 (2 fail, 8 timeout) | 100% |
| `service-workers/` | 420 | 0.5% | tests | 0 | 372 (106 fail, 266 timeout) | 100% |
| `shadow-dom/` | 467 | 0.6% | tests | 534 | 20,406 (20,318 fail, 88 timeout) | 97.4% |
| `navigation-api/` | 533 | 0.7% | tests | 2 | 1,012 (980 fail, 32 timeout) | 99.8% |
| `webvtt/` | 591 | 0.8% | tests | 2 | 376 (270 fail, 106 timeout) | 99.5% |
| `mathml/` | 870 | 1.1% | tests | 40 | 2,862 (2,838 fail, 24 timeout) | 98.6% |
| All other areas | 11,457 | 14.7% | files | 0 | 11,457 not run | 100% |

`Remaining` is `Does not pass` divided by the measured unit of the row. The
`99%` of the `dom/` row in the suite table is the share of its subtests that
pass; it is not a WPT score. WPT as a whole is 2.5%, and `css/` holds most of
the files that no runner reads yet.

The `dom/` harness also reads `.any.js` and `.js` files that the 78,097 file
count leaves out, so its own scope is 868 files. The same holds for `fetch/`
(595 files) and `domparsing/` (108 files). The `mathml/` harness reads 651
files: the rest of its 870 files are `.mjs` files that it does not classify.
The `html/` harness reads 12,636 files: the 12,275 WPT files plus 361 variant
files. `conformance-checkers/` validates markup rather than browser behavior.
Its baseline records 4,324 skips and 76 failures with 0 tests, so the harness
cannot score it. It is part of WPT and no Zip runner reads it.

Completion puts the whole suite in the scope and the passing checks in the
progress, so a small advance still shows. Round to the nearest whole percent,
but keep one decimal place while the value is below 10 percent (§16). Keep the
check counts next to the percentage.

The check count grows when a file runs further: a file that stops on a missing
API registers fewer tests. The `dom/` total grew that way, mostly when the
harness started to run each test script as a classic script, so the `var`
globals of `dom/common.js` exist and its range matrices register all their
permutations. It grew again when the harness started to run the `.any.js` and
`.window.js` files and the XML documents, which declare tests of their own.
Compare the passing count first; the percentage moves with both sides.

`wpt.dom.expectations`, `wpt.domparsing.expectations`, `wpt.fetch.expectations`,
`wpt.html.expectations`, `wpt.url.expectations` and `wpt.reftest.expectations`
record every failing and every skipped file, so CI fails on a new failure and
reports a new pass. Zip runs the parser cases, part of `url/`, part of `dom/`,
`fetch/`, `cookies/`, `xhr/`, `domparsing/`, `mathml/`, `html/`, the eight area
harnesses and the `css/` reftests today, and nothing else of WPT.

The `fetch/` row counts the whole `fetch/` directory: the harness reads every
file of the area, and `wpt.fetch.expectations` records every failing and
skipped file of the run. The transport parts pass whole (`fetch/api/headers/`,
`fetch/content-length/`, `fetch/content-disposition/`,
`fetch/content-encoding/`) or nearly, and `fetch/http-cache/` passes every
file except the popup and post-patch cases. What is left falls into groups:
connections are not reused, so `fetch/connection-pool/` times out;
`FetchLater`, stale-while-revalidate and compression dictionaries are not
implemented; the fetch metadata headers are missing. The rest needs a page
API, a popup, a worker or an `https` origin.

## The suites

Both suites are shallow submodules, pinned to one commit and read-only. Never
edit an upstream case. Record a known failure in `tests/zip-expectations/`
instead.

| Suite | Path | What runs today |
|---|---|---|
| WPT | `tests/wpt` | `html/syntax/parsing/resources/*.dat`; `url/`; `dom/`, `domparsing/`, `mathml/`, `html/`, `fetch/`, eight other areas through `zip-wpt-harness`; the `css/` reftests through `zip-wpt-reftest` |
| Test262 | `tests/test262` | 53,999 files through `zip-test262`, on V8 and in the Zip host realm; module, async, agent and ECMA-402 files skip |

A pin changes in three places together: the submodule checkout, the `revision`
lines of the expectation files, and the pin column above. `zip-conformance
compare` rejects a run whose revision differs from its expectation file.

WPT holds the areas `css/`, `html/`, `svg/`, `mathml/`, `dom/`,
`conformance-checkers/` and many more. `css/` and `html/` are the two largest.
Test262 holds the ECMAScript language and built-in cases under
`tests/test262/test`.

## The tools

| Tool | Job |
|---|---|
| `zip-conformance` | Validates expectation files and compares a run with them |
| `zip-wpt-html-parser` | Runs the html5lib tree construction cases natively |
| `zip-wpt-url` | Runs the `url/` cases against the URL brick |
| `zip-wpt-harness` | Runs the `dom/`, `domparsing/`, `mathml/`, `html/`, eight other areas and `fetch/` `testharness.js` cases over loopback HTTP |
| `zip-wpt-reftest` | Renders and compares the `css/` reftests, and records the reason of every skip |
| `zip-test262` | Runs Test262 cases on V8 and in the Zip host realm |

Each runner writes one results file per run in the `zip-conformance` results
format. A comparison with the expectation file decides pass or fail. A runner
exits `0` when it finished, even when cases failed: failures are data.

## Part 1: the html5lib parser cases

`zip-wpt-html-parser` reads `html/syntax/parsing/resources/*.dat`. WPT itself
drives those files through a browser and `test.js`. Zip reads the same files,
parses each case with `html5lib-parser` and compares the tree dump.

The parser is the brick `third-party/html5lib-parser`, in a repository of its
own. Its own `cargo test` runs the same cases against the copy of the pin that
it carries. This runner is the host's copy: it reads the WPT checkout and
reports through `zip-conformance`. A parser gap is fixed in the brick, suite first,
and not in the runner.

- The dump follows the same harness: `#document` on the first line, one space of
  padding per level after the `|`, attributes on their own lines sorted by name,
  text in quotes, comments as `<!-- data -->`.
- A case marked `#script-on` runs its `script` elements through a small V8
  runtime in the runner, so `document.write` output and script-made DOM changes
  land in the tree as a browser puts them.
- Fragment parsing, the scripting flag and parse-time scripts exist, so no case
  is skipped and the expectation file has no entry.
- One result is written per `.dat` file, which is WPT's own granularity. A file
  passes only when all of its cases pass.

This part is complete and stays green.

## Part 2: the `dom/` testharness.js cases

`zip-wpt-harness` serves `tests/wpt` over loopback HTTP, loads each document
test, extracts its scripts, and runs `testharness.js` plus the test scripts
through `zip-engine` on V8. It writes one result per test file. A file passes
only when it declares a test, every test passes and no script throws.

A test fails when the page API it calls does not exist. It times out when it
waits for an event or a promise that never settles. The usual missing APIs:

- A frame has a realm of its own and one node has one wrapper for the whole
  page, so a frame loads `../common.js`. The Range content and move matrices
  pass whole.
- `DOMException` carries its legacy constants, and they are enumerable, because
  `dom/common.js` names the code of a thrown exception with `for (var prop in
  e)`. Without them, the `Range-surroundContents` checks report the wrong
  error.
- The three `TreeWalker` realm files still fail: they need a realm for a
  document that no `iframe` owns.
- The harness loads `.xhtml`, `.svg` and `.xml` as test documents through the
  XML parser, and the document root is XML kind, so an element name keeps its
  case and the content type is XML. Most XML files under `dom/nodes` pass; a
  small group fails. A support document with no harness is a skip, not a failure.
  What is left: `matchesTag` lowercases the argument for every element, a node
  name ignores the kind of the root, `lookupPrefix` is
  missing, `document.contains()` with no argument does not throw,
  `CDATASection` needs a node type in the `dom-tree` brick.
- The two `Document-characterSet-normalization` files pass whole. The harness
  serves `encoding.py`, and the document name comes from the first `meta`
  declaration, or from `http-equiv`, as a canonical encoding name. The name
  follows the declaration, but the decoder still reads UTF-8 and windows-1252
  only, and the 1,024-byte pre-scan window is not applied yet.
- The selector matcher has `:target`, read from the fragment of the document URL, so `Element-matches` and `Element-webkitMatchesSelector` pass whole. It still lacks `:has()`, `:host` and `:scope` in a detached SVG document, and a lone surrogate in a selector does not match the replaced character the document stores. That costs checks in `ParentNode-querySelector-All`.
- A trusted input event (`touchstart`, `touchmove`, `wheel`, `mousewheel`) becomes non-cancelable when a passive listener sits on its path, and the harness sends trusted input events and a trusted click. All 42 files of `dom/events/non-cancelable-when-passive` pass. `Element.click()` dispatches a trusted event, and `XMLHttpRequest` inherits `EventTarget`.
- A frame starts its navigation when a script writes its `src` or `srcdoc` content attribute, through the property, through `setAttribute` or through the HTML attribute reflection, so its `load` event fires and its document arrives.
- `Element.outerHTML` has a getter and a setter that parses in the context of the parent and keeps the position of the node. `Node.isConnected` walks through shadow hosts. One `DOMImplementation` exists per document, and `createDocumentType` accepts every name except one with a NUL, ASCII whitespace or `>`.
- A shadow tree has slots: `assignedNodes`, `assignedElements`, `assignedSlot`, `slotchange` and `ShadowRoot.getElementById` exist, and the range content and extraction around a shadow root pass. The tentative `Range.expand` and `getSelection().setBaseAndExtent` are still missing.
- A range clone or extraction keeps one container per level: the content of an
  element that the range only covers in part goes into a clone of that element,
  so a text limit nested in `div > span` gives `<div><span>…</span></div>`.
  `Range-cloneContents-around-shadow` passes 25 of 25 and
  `Range-extractContents-around-shadow` 44 of 44.
- A method that `frame.rs` wraps must report the parameter count of the method
  it wraps, because a case reads `parent.moveBefore.length > 1` to pick the
  arguments it passes. The wrapper carries that count now.
- The page global answers a name: `frames`, the `id` of an element and its
  `name`, in that order. The handler is `NON_MASKING`, so a real global such as
  `test` or `Array` always wins, and an absent name stays absent instead of
  throwing. It does not answer the `in` operator, and `frames === window` is
  false, because the engine has no window proxy.
- A host that gave a frame loader gets the frame document as soon as the page
  reads `contentDocument`, because the host loads at once; a host without one
  navigates the frame and reports no document until it arrives.
- `addEventListener` reads its `signal` option, so a listener with an aborted
  signal is removed. An event with `composed: true` walks out of a shadow tree
  through its host. `Node.contains` and `Node.isSameNode` take the IDL `Node?`,
  so an absent argument raises `TypeError`.
- `relatedTarget` follows the retargeting rules: a target inside a shadow tree
  reports its host, and a `relatedTarget` inside a shadow tree of the target
  becomes null. A listener runs in the realm where `addEventListener` saw it,
  so an exception of a listener reaches the global of that realm. `window.event`
  answers only to the global of the page.
- `XPathResult` and `document.evaluate` exist, over paths, predicates, unions,
  the node-set comparisons and the core functions, and the detached-nodes file
  passes 19 of 19 in 5 s.
- An insertion no longer costs time in the size of its parent: the wrappers of
  `range.rs` read the position of each moved node in one pass per parent, they
  keep no record until a page has read a `Range`, and a fragment empties in one
  step (`take_children` of the brick). A move of 1,000 children fell from about
  1,000 ms to 35 ms, and 10,000 insertions take 468 ms.
- `Node-lookupPrefix` passes 11 of 11: the XML parser keeps `xmlns` and
  `xmlns:*` in the XMLNS namespace, so a prefix declaration is found.
- `XMLSerializer` exists: it keeps the prefix of a declaration, ignores an
  `xmlns` declaration the HTML parser wrote without a namespace, and makes a
  `ns1` for a namespace that nothing declares. It passes 31 of the 33 cases.
- A document a page gets from `DOMParser` carries the URL of the document that
  owns the parser, so `baseURI` follows it. An HTML parse without a doctype is
  in quirks mode, and the `parsererror` element sits in its own namespace.
- A node list keeps its nodes outside the object: `length` and `item` sit on
  `NodeList.prototype` and read a weak map, so a page that tampers with the
  prototype changes `length`, and a walk of the own keys sees the indices only.
  All 8 `NodeList-*` files pass.
- A page answers `window.parent` and `window.top` with itself, so a script that
  walks up from a frame reaches the page and stops there.
- The partial-update methods exist: `appendHTML`, `prependHTML`, `beforeHTML`,
  `afterHTML`, `replaceWithHTML`, their `Unsafe` twins, and `setHTML`. An inside
  position parses in the context of the receiver and a sibling position in the
  context of the parent, so a `<td>` survives in a `<tr>` and drops in a `<div>`.
  A `template` context keeps its children in its contents node, and the first
  token picks the mode, so a `<td>` survives there too. The safe family removes
  scripts, and `options.sanitizer.removeElements` removes more.
  `positional-methods.html` passes 480 of its 480 checks, and
  `positional-html-into-script-safe.html` passes 90 of its 91.
- A `<template shadowrootmode>` in inserted markup becomes the shadow root of
  its parent, and the template leaves the tree. A script that lands in the
  contents of a template never runs, and one that lands in an inserted shadow
  root's host markup runs as usual.
- A processing instruction has an attribute list: `data` carries the attributes
  as character references, a clone re-parses it, and `setAttribute`,
  `removeAttribute`, `hasAttributes` and `getAttributeNames` answer. A live
  range inside the data collapses on the write.
- The safe family does nothing when the target is a `<script>`, HTML or SVG, or
  the neighbour of a script's child. An `Unsafe` method runs the scripts of its
  markup when the call passes `{runScripts: true}`, in document order and in the
  realm of the page, except when they land in `template.content`.
- `Range.createContextualFragment` returns a fragment of the document of its
  start node, and makes no `<body>` when the context is the document root. In an
  XML document it parses as XML and keeps the namespaces in scope at the context
  node, so a prefix declared above the context resolves in the fragment.
- A click runs the activation behavior of one element only: a `submit` or
  `reset` event does not bubble into an ancestor `<form>`, so a form inside a
  form submits once. `Event-dispatch-single-activation-behavior.html` passes 132
  of 132.
- `a.href` and `area.href` resolve against the base URL of the document, and a
  link with an empty own `href` does not follow.
- Every node interface prototype carries its own `Symbol.toStringTag`, and
  `Element.prototype` answers it from the local name of the interface, so
  `Object.prototype.toString` names the node interface. A valid custom element
  name is an `HTMLElement` until a definition upgrades it, and the local name
  table matches the HTML standard: `blockquote` and `q` are `HTMLQuoteElement`,
  `xmp` and `listing` are `HTMLPreElement`, `details` is `HTMLDetailsElement`.
  `interfaces.html` passes whole.
- The XML parser refuses a name with an empty part or a second colon, and a
  reserved `xmlns` or `xml:` prefix, so `<span :test="testing">` is not well
  formed and `DOMParser` answers with a `parsererror`.
- A CDATA section keeps its own node kind: `nodeType` 4, the name
  `#cdata-section`, and `<![CDATA[…]]>` on the way back, clone and import
  included. Its interface sits under `Text`, so it keeps `splitText`, and the
  split of a section gives a text node, which the document of the tree can
  always make. A section that holds `]]>` is refused.
- The `innerHTML` of a node in an XML document uses the XML fragment
  algorithms: the getter writes the `xmlns` declarations and closes an empty
  element with ` />`, and throws `InvalidStateError` for a name or a character
  that XML rejects. The setter parses the markup as XML and throws `SyntaxError`
  when it is not well formed. `innerhtml-01.xhtml`, `innerhtml-03.xhtml` and
  `innerhtml-05.xhtml` pass whole.
- The base URL of a document is the URL of its first HTML `<base href>`,
  resolved against the URL of the document. A copy of a document keeps the URL
  and the base URL of its source, and a `<base>` inserted into the copy wins.
  A node that `adoptNode` takes notes its new document, so a descendant reports
  it. `Document-cloneNode-base-url` passes 10 of its 11 checks; the last needs
  a frame.
- A `DOMParser` keeps the URL of its realm from its construction, so the method
  of a frame called from the page returns the URL of the frame.
- A document the parser makes is a `Document`, even when it holds XML: only
  `DOMImplementation.createDocument` makes an `XMLDocument`, which inherits
  `Document`. The `DOMParser` cases assert that their documents are not
  `XMLDocument`.
- `moveBefore` is a method of `ParentNode`: an element, a fragment and a
  document have it, a text, a comment, a doctype and a processing instruction do
  not, and only an element and character data can move.
- A node removed from a subtree observed with `subtree` stays observed until the
  notification, and the notification drops the transient record.
- The state of an event lives under a well-known symbol, so an event made in a
  frame dispatches into another realm.
- `Observable.from` reads its protocols in the order of the standard:
  `@@asyncIterator`, then `@@iterator`, then the promise. A subscription that
  closed before the read touches no iterator, a normal end calls no `return()`,
  and an abort passes its reason. A failure of the notifier of `takeUntil` ends
  the result, and `EventTarget.when` builds its observable in the realm of the
  target. `observable-from` passes 42 of its 48 checks instead of 31.
- A document in the SVG namespace reports `image/svg+xml`, and a `DOMParser`
  XHTML document makes XHTML elements even without an `xmlns`. A document
  answers `getElementById("")` with null, and `createEvent("TouchEvent")`
  throws `NotSupportedError`.
- A `template` keeps its contents: `content` returns the fragment, and
  `Symbol.unscopables` lists the methods a template shadows. An insertion
  clears the `nonce` of the node, as the standard says, and `moveBefore` puts
  it back.
- The methods of `Document` sit on `Document.prototype`, one set per realm, and
  a node is born in the realm of its document; `createDocument` and
  `createHTMLDocument` work in the realm of their receiver. `contentType` comes
  from the document that made the tree and from the extension of its URL, so an
  XHTML document reports `application/xhtml+xml`. `node-creation-realm` passes
  13 of 13, `Document-createElement-namespace` 51 of 51 and
  `DOMImplementation-createDocument` 434 of 434. The wrapper that gives an
  element its HTML interface wraps `createElement` once per realm, so a
  document object built again for another realm keeps one wrapper per realm and
  the wrapper never calls itself.
- `attributes.html` still fails five checks, and `moveBefore/form-owner-after-move`
  loses most of its checks to the form owner and to the CSS timeline.
- `moveBefore` now updates the form owner and carries the value and the
  selection of a control across the move. Most checks of
  `moveBefore/form-owner-after-move` still fail, and many files of that
  directory wait for the CSS animation and transition timeline.
- `AbortController` and `AbortSignal` exist. `dom/abort` still fails a few
  files: some need `window.iframe` for a named frame, one needs a trusted
  event, and one assertion of `AbortSignal.any` fails.
- `Observable` and `EventTarget.when` exist: about half of the files of
  `dom/observable` pass whole. One file stays in timeout because a
  `setInterval` that fires more than once does not settle the timer driver of
  the harness, not because of the API.
- `element.createValueRange` of the tentative `OpaqueRange` suite exists, and
  8 of its 19 files pass whole. The other 11 fail 80 checks that need the
  geometry of a line and a point, which the bindings do not lay out.
- A shadow tree has no slots, no `assignedSlot` and no flattened tree, which
  costs the range and event files that walk one.
- `MutationObserver` keeps one microtask for the realm and reports observers in
  the order of their creation. A transient observer holds its record until the
  notification, a new `observe` on the same target drops its transients at
  every depth, and a removed node stays observed until that notification.
  `MutationObserver-transient-registered-observers` passes 17 of 17, and
  `MutationObserver-callback-order` 3 of 3. An insertion record reads its
  previous and next sibling in the tree after the insertion, so a moved node
  reports the right sibling, and `MutationObserver-childList` passes whole.
  The HTML and XML parsers run their scripts during the parse, before reading
  the next token, and queue their insertions with the siblings captured at the
  insertion, so `MutationObserver-document` and
  `MutationObserver-xml-parser` pass whole. `Range.deleteContents`,
  `Range.extractContents`, `Range.insertNode` and `Range.surroundContents`
  queue their child-list records through the tree writes and their
  character-data records through the data write of `bindings/node.rs`, and
  the `outerHTML` setter announces its replacement with the previous and next
  siblings of the removed element. A move is announced as a removal record on
  the old parent and an insertion record on the new parent (`bindings/tree.rs`).
- The `NamedNodeMap` of an element lists the qualified attribute names in
  `ownKeys` as well as the indices. `setAttributeNS` keeps the prefix of an
  attribute that exists, and `lookupNamespaceURI` starts from the owner
  element of an attribute. `Node-lookupNamespaceURI` passes 75 of 75 and
  `attributes.html` 62 of 67.

The harness skips a file for one of four reasons:

- It is a worker test (`.worker.js`), which needs a worker runtime.
- It is a variant file (`.sub.window.js`, `.sub.any.js`), which another file
  includes.
- It is not a `testharness.js` test.
- It needs HTTPS or server templating (`.https.html`, `.sub.html`).

A skip is a record, not a pass. `tests/zip-expectations/wpt.dom.expectations`
lists every failing and every skipped file with an owner and a reason that names
its case count. A passing file is not listed: an unexpected pass is reported and
does not fail a run.

## Part 3: the `url/` cases

`zip-wpt-url` reads `url/resources/*.json` and runs each case through the
`whatwg-url-parser` brick. One result is written per JSON file, so a file passes only
when all of its cases pass.

- `urltestdata.json` runs. A case marked `"failure": true` passes only when the
  parse returns an error.
- `setters_tests.json` runs through the brick's setters: a case parses `href`,
  applies its setter with `new_value` and compares the members of `expected`.
- `toascii.json` runs through the brick's `domain_to_ascii`: a case passes when
  the result matches its `output`, or when the output is `null` and the call
  fails.
- `percent-encoding.json` builds `?value#value` and compares the query with
  the value in its encoding, and the fragment with its UTF-8 value. A legacy
  encoding comes from `encoding_rs`, and a character that it cannot hold
  becomes a numeric character reference.
- Every `url/` case passes.

The brick carries its own copy of the cases, and the brick's repository runs
them with `cargo test`. Its numbers live in its
`AGENTS.md`.

## Test262

`zip-test262` has two modes. The default uses a bare V8 context; its row in the
suite table is a V8 score, not a Zip score. `--host` uses the `zip-js` realm of
a page and measures the host. Each mode has its own baseline.

Both modes apply the Test262 harness, its metadata and the negative-test rules.
They count one case per strictness variant (sloppy, strict, raw) and skip files
they cannot run yet: `module`, `async`, agent blocking (`CanBlockIsFalse`,
`CanBlockIsTrue`), `IsHTMLDDA`, module resolution and ECMA-402 (`intl402/`).

Both runs read 53,999 files; the other 294 of the 54,293 `.js` files are
`_FIXTURE` support files. The host mode opens a realm over an empty Zip page
with `Page::open_script_realm`, so it sees `window`, `document` and the page
bindings. Its baseline is `test262.host.expectations`.

## What does not run yet

- `css/` outside the reftests. Most of `css/` holds non-reftest cases, and they
  do not run yet.
- The long tail of WPT areas that has no suite of its own: 11,457 files.
- `.worker.js` files, which need a worker runtime, and the variant `.sub.*`
  files, which another file includes.
- Tests that need HTTPS, server templating or a second origin.
- Anything that needs WebDriver. There is no WebDriver harness. The layout and
  paint tests run through a native runner instead. `zip-wpt-reftest` finds the
  cases, renders both pages and compares the pixels, and `--chromium` makes a
  real browser paint the reference page so the comparison is not the engine
  against itself. A comparison of two uniform images is a skip, never a pass:
  it would prove nothing. The engine paints a white canvas and, for every block
  box, its background, its gradient, its border, its corner radius, its shadow
  and its outline; it lays out text in the metrics of the Ahem test font, which
  is why a page whose text names another font keeps the `text` skip; and it
  reads a local stylesheet of the suite. The passing files are in the record above and every other file
  carries a reason. The slice is planned in
  [`first-paint-plan.md`](first-paint-plan.md).

## The expectation files

`tests/zip-expectations/` holds one file per suite:

| File | Suite pin |
|---|---|
| `wpt.expectations` | WPT `3d7a5a5` |
| `wpt.url.expectations` | WPT `3d7a5a5` |
| `wpt.dom.expectations` | WPT `3d7a5a5` |
| `wpt.domparsing.expectations` | WPT `3d7a5a5` |
| `wpt.html.expectations` | WPT `3d7a5a5` |
| `wpt.mathml.expectations` | WPT `3d7a5a5` |
| `wpt.conformance-checkers.expectations` | WPT `3d7a5a5` |
| `wpt.svg.expectations` | WPT `3d7a5a5` |
| `wpt.referrer-policy.expectations` | WPT `3d7a5a5` |
| `wpt.content-security-policy.expectations` | WPT `3d7a5a5` |
| `wpt.mixed-content.expectations` | WPT `3d7a5a5` |
| `wpt.service-workers.expectations` | WPT `3d7a5a5` |
| `wpt.shadow-dom.expectations` | WPT `3d7a5a5` |
| `wpt.navigation-api.expectations` | WPT `3d7a5a5` |
| `wpt.webvtt.expectations` | WPT `3d7a5a5` |
| `wpt.fetch.expectations` | WPT `3d7a5a5` |
| `wpt.reftest.expectations` | WPT `3d7a5a5` |
| `test262.expectations` | Test262 `e4a5a93b` |
| `test262.host.expectations` | Test262 `e4a5a93b` |

An entry is `fail PATH OWNER REASON` or `skip PATH OWNER REASON`, under a
`suite` line and a `revision` line. `#` starts a comment. The path is relative
to the suite root. The owner starts with `@`. The reason names the failing or
skipped case count.

`zip-conformance compare` rules:

- An unexpected failure fails the run.
- An unexpected pass is reported and does not fail the run.
- A recorded failure that the runner skipped is reported as `skipped_by_runner`.
- A recorded skip that the runner executed is reported as a stale skip.
- A recorded expectation with no result fails a complete run (`--complete`).

Exit codes: `0` success, `1` unexpected failure, a missing result in a complete
run, or an unreadable file, `2` a command line usage error.

The format is documented in
[`../tests/zip-expectations/README.md`](../tests/zip-expectations/README.md).

## Reproduce every number

```sh
# Validate the expectation files. Needs no suite checkout.
cargo run -p zip-conformance -- check

# Part 1: every parser case, then compare.
cargo run -p zip-wpt-html-parser -- --out target/wpt.results --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.expectations \
  --results target/wpt.results --complete

# Part 2: the dom cases, then compare.
cargo run -p zip-wpt-harness -- dom --out target/wpt.dom.results --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.dom.expectations \
  --results target/wpt.dom.results --complete

# Part 2b: the fetch cases, then compare.
cargo run -p zip-wpt-harness -- fetch --out target/wpt.fetch.results --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.fetch.expectations \
  --results target/wpt.fetch.results --complete

# Part 2c: the domparsing cases, then compare.
cargo run -p zip-wpt-harness -- domparsing --out target/wpt.domparsing.results --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.domparsing.expectations \
  --results target/wpt.domparsing.results --complete

# Part 2d: the mathml cases, then compare.
cargo run -p zip-wpt-harness -- mathml --out target/wpt.mathml.results --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.mathml.expectations \
  --results target/wpt.mathml.results --complete

# Part 2e: the eight area harnesses, then compare.
for area in svg referrer-policy content-security-policy mixed-content \
  service-workers shadow-dom navigation-api webvtt; do
  cargo run -p zip-wpt-harness -- "$area" --out "target/wpt.$area.results" --details
  cargo run -p zip-conformance -- compare \
    --expectations "tests/zip-expectations/wpt.$area.expectations" \
    --results "target/wpt.$area.results" --complete
done

# Part 2f: conformance-checkers, html and css, then compare.
# conformance-checkers reports 0 tests: it checks markup, not browser behavior.
# A missing html or css baseline is created once, then the loop compares it.
for area in conformance-checkers html css; do
  if [ ! -f "tests/zip-expectations/wpt.$area.expectations" ]; then
    tests/tools/baseline-areas.sh "$area"
  fi
  cargo run -p zip-wpt-harness -- "$area" --out "target/wpt.$area.results" --details
  cargo run -p zip-conformance -- compare \
    --expectations "tests/zip-expectations/wpt.$area.expectations" \
    --results "target/wpt.$area.results" --complete
done

# Part 3: the url cases, then compare.
cargo run -p zip-wpt-url -- --out target/wpt.url.results --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.url.expectations \
  --results target/wpt.url.results --complete

# Part 4: the reftests, then compare. A skip names what paint lacks.
cargo run -p zip-wpt-reftest -- --out target/wpt.reftest.results --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.reftest.expectations \
  --results target/wpt.reftest.results --complete

# Part 5: the Test262 cases, then compare.
cargo run -p zip-test262 -- --max 0 --out target/test262.results --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/test262.expectations \
  --results target/test262.results --complete

# The Zip host realm, with its own baseline.
cargo run -p zip-test262 -- --host --max 0 --out target/test262.host.results --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/test262.host.expectations \
  --results target/test262.host.results --complete

# The same cases against a real browser, on a filtered subset: it names the
# color and the geometry that Zip paints differently.
cargo run -p zip-wpt-reftest -- --filter css/css-backgrounds --chromium auto \
  --references target/reftest-references \
  --out target/wpt.reftest.chromium.results --details

# The whole-suite scope.
(cd tests/wpt && find . -path ./tools -prune -o -type f \
  \( -name '*.html' -o -name '*.htm' -o -name '*.xhtml' \
  -o -name '*.svg' -o -name '*.mjs' \) -print | wc -l)
find tests/test262/test -name '*.js' -print | wc -l
```

`--details` prints the file and test counts of every file, and the per-directory
breakdown of `dom/`. `--failures` prints the first failure of each failed file,
which names the missing API. Use `--filter NAME` on the parser runner to work on
one small case file.

The other checks of the project:

```sh
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
clang -fsyntax-only -I zip-ffi/include zip-ffi/tests/header_smoke.c
```

## Update the record

When a change moves a count:

1. Run the suite again and take the numbers from the run.
2. Change the tables in "The record". Do not repeat a number in another section.
3. Update the `tests/zip-expectations/` entries. Remove an entry when Zip starts
   to pass it: an unexpected pass is reported and CI stays green.
4. State the new numbers in the task report.

## Where the work is

In order of what moves the number most:

1. The long tail of `dom/nodes`: most of the failing files lose only one or
   two checks, and many declare no test at all because the first line of their
   script throws. One file lost that way is worth many checks.
2. The stream API of `domparsing/` — `streamAppendHTML`, `streamReplaceWithHTML`
   and the sanitizer — which holds 1,545 of its remaining checks. A declarative
   shadow root does not attach, and an inserted `<script>` runs only through the
   `Unsafe` family.
3. The geometry of the tentative `OpaqueRange` suite, whose other files
   pass: `getBoundingClientRect` answers zero for every element, so a value
   range has no width, and `highlight` and `highlightsFromPoint` need the CSS
   Custom Highlight API.
4. A handler content attribute such as `onclick` set through `setAttribute`
   installs no listener: it costs `remove-unscopable` and others. A custom
   element still cannot upgrade, because `HTMLElement` is not constructible.
5. The XML leftovers above: the tag match, `lookupPrefix`, and `CDATASection`
   with its node type in the brick.
6. The flattened tree, `customElements`, `window.frames` as the window proxy,
   and the timer driver of the harness for a repeating interval.
7. The failing Test262 cases in the V8 and host baselines; each file
   names its counts.
