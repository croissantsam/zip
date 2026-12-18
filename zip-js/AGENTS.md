# zip-js

## Responsibility

The JavaScript realm and the DOM bindings. It runs a page script in V8 over a
document that a host lends it, and gives the document back when the realm
closes. It must not know about browser contexts, pages, navigation, the C ABI,
CSS layout or the shell.

## Public API

- `ScriptRealm::open`, `ScriptRealm::eval`, `ScriptEvaluation`: one V8 realm
  that stays open across evaluations and reports one safe summary per
  evaluation.
- `ScriptHost`: the document a realm runs over. The realm calls
  `take_document` when it opens and `restore_document` when it closes, so no
  DOM type crosses this interface.
- `ScriptOutcome`: the summary of one script run.
- `ScriptError`: a thrown or unparsable script, with its constructor name and
  message. A host turns it into a failure of its own type.
- `FrameLoader`, `FrameSource`, `set_frame_loader`: the host function that gives
  a frame the text of its `src`. `FrameSource` carries the text, content type,
  `Referrer-Policy` field, `Refresh` field (`refresh`), final URL and redirect
  chain of the response. Nothing here reads a file or a socket.
- `ScriptLoader`, `ScriptSource`, `set_script_loader`, `set_worker_script_loader`:
  the host function that gives an external script its text and response type.
  `set_worker_script_loader` gives a worker script and its `importScripts`
  their source. A `data:` worker script is decoded by this crate, and without a
  loader a worker uses the script loader. Nothing here reads a file or a
  socket.
- `Network`, `set_network`, `Request`, `Response`, `RequestId`, `NetError`: the
  transport under `fetch`. The host starts a request and reports its response;
  this crate owns the promise. Nothing here opens a socket. A `Request` carries
  the redirect mode, the referrer and its policy, the cache mode
  (`RequestCache`), the credentials mode (`CredentialsMode`) and the request
  mode (`RequestMode`); a `Response` carries its final URL, whether a redirect
  was followed, and the URL list of the chain. `Request::stream_progress` asks
  the host for the response pieces; `ResponsePart` and `Network::take_parts`
  carry them before the finished response, and a head piece carries whether the
  chain followed a redirect and its URL list. `Network::advance_time` lets a host
  move a virtual clock so a test can age a cached entry.
- `ScriptRealm::pump`: one step of the network side of the event loop. It
  drains the response pieces through `__zipNetPart` before the finished queue,
  which it settles through `__zipNetSettle`. A request remembers the realm root
  that started it, and a piece or a finished response is delivered in that
  realm, so a `fetch` of a frame resolves in the frame and not in the page.
- `CookieBridge`, `set_bridge`, `set_document_url`: the cookie store that
  `document.cookie` asks. The jar stays in the host; this crate only declares
  the two calls and keeps the URL of the page.
- A feature module installs through `install` and `install_document`. Those
  helpers stay `pub(crate)`, and a host uses only the items above.

## Invariants

- Cache Storage (`src/sw.rs`, `src/sw.js`) is one store per page, shared by the
  page, frame and worker realms as plain data (bodies as byte strings).
  `sw::install` runs after `net::install` in every realm and `sw::clear` runs
  with `worker::clear` when the page realm closes. `caches`, `CacheStorage` and
  `Cache` read `Request` and `Response` records only through the private
  `__zipNetBridge` of `net.js`, which snapshots and rebuilds those objects
  without exposing their records. A stored response omits `set-cookie`.

- `Headers`, `Request`, `Response` and `fetch` are classes of `src/net.js`,
  installed by `net::install` after the DOM bindings, in the page realm and in
  every frame realm. A header list is a list of name/value pairs with a guard:
  `none` accepts everything, `request` drops a forbidden request header name
  and a method-override value that carries `CONNECT`, `TRACE` or `TRACK`,
  `request-no-cors` accepts only the four safelisted names with their length
  and MIME limits, and `response` drops `set-cookie` and `set-cookie2`. A name
  is checked before the value is read, because a `HeadersInit` record observes
  the order. Iteration sorts names and combines values, except `set-cookie`,
  and it is live: a write between two steps is visible. `append` joins a
  repeated name to the first value with `, `, except `set-cookie`, which keeps
  its own pairs. The name case the page first wrote is kept for the request
  sent on the wire, while the list itself holds the lowercase name.
- `fetch()` starts through `Network` and returns a pending promise. The host
  settles it from `ScriptRealm::pump`, which drains the finished queue and calls
  `__zipNetSettle`. A host with no network rejects every request with
  `TypeError: Failed to fetch`, and a script never blocks on a socket. A
  request keeps `redirect`, `cache`, `credentials`, `mode` and `keepalive` as
  page options: `keepalive` is accepted and read back, and the host still
  follows a redirect on its own. The host maps `cache` to `zip_net::CacheMode`
  and applies the mode in the HTTP cache. `only-if-cached` needs the
  `same-origin` mode, as the standard says. An external script or an image
  loads with the `crossorigin` attribute of its element: no attribute gives
  `no-cors` with `same-origin` credentials, `use-credentials` gives `cors` with
  `include` credentials, and another value gives `cors` with `same-origin`
  credentials. An image accepts an `opaque` response as loaded; a classic
  script reads the body of an allowed `no-cors` response through the internal
  `__zipFetchReadable` fetch, and `zip-net` still rejects a response that the
  Cross-Origin-Resource-Policy blocks.
- A `Request` body of a string, a `Blob`, a `URLSearchParams` or a `FormData`
  gives the request its `content-type` when the page set none: text, the type of
  the blob, the form encoding, or a multipart type. A buffer and a view of one
  give none. The bytes of a `Blob` come from the realm, so they reach the host
  without a promise.
- The browser adds two headers that the page never sees in `request.headers`:
  `accept: */*` when the page set none, and `origin` for a method other than
  `GET` or `HEAD`. The host adds `User-Agent`, `Accept-Language` and a
  `Content-Length: 0` for a body-less `POST`, `PUT` or `PATCH`. The HTTP client
  of `zip-net` adds `Accept-Encoding: gzip, deflate, br, zstd` when the page
  set none (`identity` when the request carries `Range`) and decodes the body
  before the page sees it; a body that does not decode fails the body stream,
  not the resolved response.
- A response to `HEAD` and a `101`, `103`, `204`, `205` or `304` response has no
  body: `Response.body` is `null` and `text()` answers an empty string. Any
  other response body is a `ReadableStream` of `src/stream.js`, the minimal
  class this realm installs before `src/net.js`: a source with `start`, `pull`
  and `cancel`, a controller with `enqueue`, `close` and `error`, a default
  reader and a BYOB reader (`getReader({mode: 'byob'})`, `read(view)` fills the
  view and returns the filled part, and bytes that do not fit stay queued).
  The body mixin also has `bytes()`. The bytes are enqueued in chunks of at
  most 16 KiB; a piece that arrives after the page cancelled the stream is
  dropped. A
  response that arrives whole is one buffered stream. A response with a head
  piece resolves `fetch` when the head arrives: each body piece of the transport
  is enqueued in the stream, the end closes it, and a network error after the
  head errors the stream with `TypeError` instead of rejecting the resolved
  promise. A response with no head piece, from the cache, from a `data:` URL or
  from a request that stops at a redirect, keeps the whole-response path.
- A `same-origin` request that lands on another origin is a network error.
  A response keeps the `basic` type only when the page origin matches every
  hop of its chain; a chain that leaves the page origin gives `cors` for a
  `cors` request and `opaque` for a `no-cors` request. A URL with an opaque
  origin such as `data:` stays `basic`. A `manual` redirect of a same-origin
  `no-cors` request is an opaque redirect, while a cross-origin one is a
  network error.
- A body crosses the host boundary as one code point per byte, so binary
  content survives without an array buffer handle. `TextEncoder` and
  `TextDecoder` do not exist in the isolate, so `src/net.js` carries its own
  UTF-8 encoder and decoder.
- `crypto.subtle.digest` comes from `src/crypto.js`, installed in the page,
  frame and worker realms. It covers SHA-256 and resolves to an `ArrayBuffer`;
  another algorithm rejects with a `NotSupportedError`.
- `WebAssembly.compileStreaming` and `WebAssembly.instantiateStreaming` come
  from `src/wasm.js`, installed after `net` in the page, frame and worker
  realms, because V8 leaves the streaming functions to the host. They await
  the source, require a 2xx non-opaque `Response` whose `Content-Type` is
  exactly `application/wasm` and whose body is undisturbed and unlocked, read it
  expecting `Uint8Array` chunks (another chunk rejects with `TypeError`),
  then compile or instantiate through V8. The rest of the `WebAssembly`
  namespace is V8's own.
- A `fetch` of a `blob:` URL of the realm reads the blob from the object URL
  lookup without a socket. A `Range` field with one byte range answers `206`
  with `Content-Range` and the selected bytes; a range the standard rejects,
  such as several ranges, a suffix with no start or a start past the end, is a
  network error. `GET` and `HEAD` only; another method goes to the host.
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
  and then inserts, so one mutation is   two operations. `Element` also has
  `insertAdjacentElement` and `insertAdjacentText`, which check the position
  before the argument type.
- `Element.insertAdjacentHTML` parses its markup with the element as context in
  every position, so a sibling position parses the same way as the content,
  and the parsed nodes go in one at a time, so a text node never merges with
  the text next to it. A position outside the four names throws `SyntaxError`
  before the markup is read. A sibling position whose parent is missing, or is
  a document, throws `NoModificationAllowedError`. A script in the markup never
  runs.
- `document.characterSet`, `charset` and `inputEncoding` read the first `meta`
  that declares a charset, or `http-equiv`, in tree order, and answer its
  canonical encoding name. UTF-8 answers when nothing declares one. The decoder
  still reads UTF-8 and windows-1252 only, and the 1,024-byte pre-scan window
  is not applied.
- `document.open` empties an HTML document and puts a fresh `html`, `head` and
  `body` in place, so a write that follows lands in the body, and
  `document.close` is a no-op there. Both throw `InvalidStateError` on an XML
  document, which has no input stream.
- `label.control` is the control the label names, and `label.form` answers its
  form owner. `legend.form` answers the owner of the fieldset that holds it,
  and `option.form` answers the owner of its select. `form.reset()` fires a
  trusted, bubbling, cancelable `reset` event in the realm of the form, then
  puts the text controls, the checkedness, the file list and the selectedness
  of its options back to their defaults. `select.options` is the list of its
  options, `option.selected` and `defaultSelected` reflect `selected`, and
  `select.selectedIndex` answers the first selected option or -1.
  `document.forms` is the live collection of the forms of the document, and
  `formAction` reflects `formaction` on a button or an input, with the address
  of the document when the attribute is absent or empty.
- `new FormData(form)` builds the entry list and fires `formdata` at the form
  with a different `FormData` that starts with those entries. Entries a
  listener adds during the event join the constructed `FormData`; changes to
  the event object after the event do not. Building another `FormData` for the
  same form inside its `formdata` event throws `InvalidStateError`.
  `form.submit()` builds the list, fires `formdata` and submits a `GET`: a
  target that names a frame navigates that frame, and `_blank` asks
  `window.open`. A `POST`, and a target of `_self`, `_parent`, `_top` or none,
  go to `WindowHost::submit_form` with an absolute URL, the method, the target,
  the encoding and the urlencoded entry list; a host that takes the call stops
  the realm, and a realm with no host falls back to the frame it can navigate.
  `form.requestSubmit(submitter)` checks that the
  submitter is a
  submit button of that form, fires a cancelable bubbling `submit` event that
  carries `submitter`, then submits when the event is not canceled. Both
  methods live on `Element.prototype` and check the tag, because a parsed form
  keeps `Element.prototype`.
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
- `element.createValueRange(start, end)` makes a `ValueRange` over the value of
  a `textarea`, or of an `input` of type `text`, `search`, `url`, `tel` or
  `password`. Any other element throws `NotSupportedError`, and an offset past
  the value throws `IndexSizeError`. The offsets follow the value: a write to
  `value` resets the range, and `setRangeText` shifts an offset after the
  replaced segment and pulls one inside it to the start. A control that leaves
  the document, or changes its `type`, disconnects the range.
- `document.createRange` and `new Range()` exist, with the boundary methods,
  the content methods and the `StaticRange` constructor. A range updates on the
  tree mutations it can see. `Range.createContextualFragment` parses its markup
  with the HTML parser in an HTML document, and with the XML parser in an XML
  one, with the namespaces in scope at the start node; the XML path drops the
  `html`, `head` and `body` elements of the HTML namespace and keeps their
  children.
- `MutationObserver` and `MutationRecord` exist. The queue lives in JavaScript;
  the bindings call `announce_child_list`, `announce_attribute` or
  `announce_character_data` after a successful write, and `observing` keeps a
  write cheap when no observer is registered. The callback runs as a
  microtask.
- `HTMLCollection` is live and has `length`, `item`, `namedItem`, indices,
  names and iteration. `children`, `firstElementChild`, `lastElementChild`,
  `childElementCount`, `nextElementSibling` and `previousElementSibling` read
  the tree on each access. `getElementsByTagName`, `getElementsByTagNameNS` and
  `getElementsByClassName` return an `HTMLCollection`. `document.getElementsByName`
  returns the live collection of HTML elements whose `name` attribute equals its
  argument; it belongs to `Document` alone, so it is not on `Element.prototype`.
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
  sees only the light tree. `attachShadow` takes `open` and `closed`, a
  `closed` root stays invisible through `shadowRoot`, and the root carries
  `host`, `mode`, `clonable`, `delegatesFocus`, `serializable`,
  `slotAssignment` and `getElementById`. A shadow tree has slots: `slot` and
  `assignedSlot` reflect assignment, `assignedNodes` and `assignedElements`
  read it (with `flatten` for fallback content), `slot.assign` sets a manual
  assignment, and a change fires `slotchange` in a microtask. Declarative
  shadow roots attach from `<template shadowrootmode>` in parsed, cloned and
  inserted markup, and `Element.prototype.getHTML` and
  `ShadowRoot.prototype.getHTML` serialize them. `ElementInternals` and
  `attachInternals` exist, and `Node.isConnected` walks through shadow hosts.
- `URL` reads the `whatwg-url-parser` brick through `zip-net`, and the bridge
  returns the eleven fields of a parse in one NUL-separated string. A base is
  a string, or an object whose `href` is one, because the harness gives a page
a  plain `location` object. The setters go back through the brick, so a value
  a component cannot hold leaves the URL unchanged. A `searchParams` view of a
  URL rewrites its `search` on every mutation, and it re-reads that `search`
  when the URL changed under it.
- `XMLHttpRequestUpload` is the interface of `xhr.upload`, so a test can read
  `instanceof` on the target of an upload event. A request with no body
  completes its upload at once and fires no upload event.
- `XMLHttpRequest` starts through the same host bridge as `fetch` and settles
  through the same call. A header value keeps no leading or trailing HTTP
  whitespace before it is checked, so a lone LF or CR is accepted and NUL, CR
  and LF inside a value throw `SyntaxError`.
- `XMLHttpRequest.send` reads its body as the standard does. A
  `URLSearchParams` body is form-encoded and carries
  `application/x-www-form-urlencoded;charset=UTF-8` when the author set no
  `Content-Type`; a charset parameter the author set becomes UTF-8; a string
  body is a USVString of UTF-8 bytes, one code point per byte, so a lone
  surrogate reaches the server as U+FFFD; a `Document` body is its root
  element markup encoded as UTF-8; an `ArrayBuffer` or a view of one is its
  bytes and implies no type; a `SharedArrayBuffer`, or a view of one, throws
  `TypeError`; `GET` and `HEAD` send neither a body nor a type.
- A `blob` response carries the final MIME type, parsed and serialized by the
  algorithms of the MIME Sniffing standard: the override wins, the response
  `Content-Type` follows, and `text/xml` is the last resort, while a
  `overrideMimeType` that does not parse becomes `application/octet-stream`.
  The final charset is the override charset, then the response charset, then
  UTF-8; an override without a charset keeps the response charset, and a label
  the realm's `TextDecoder` does not know falls back to UTF-8. The Shift_JIS
  labels decode through the jis0208 index in `xhr_jis0208.txt`, because the
  realm's `TextDecoder` reads only UTF-8 and windows-1252. `responseXML`
  parses an HTML or XML final type with the `DOMParser` of the realm, keeps
  `null` for an empty response type with an HTML type, and stays `null` after
  an abort or a network error.
- `XMLHttpRequest` sets the status and the headers before the state reaches
  `HEADERS_RECEIVED`, combines every value of one response header name with a
  comma in `getResponseHeader`, and clears the response before the
  `readystatechange` of the state an `abort()` ends.
- An asynchronous `XMLHttpRequest` asks the host for response progress and
  receives the head and each body piece through `__zipNetPart`. The head moves
  the state to `HEADERS_RECEIVED` with the status, headers and `responseURL`;
  each body piece moves it to `LOADING` and fires `progress` before `DONE`. A
  response that reports no piece takes the whole-response path. `abort()` and
  a network error clear the status, headers, text and URL before the state
  they end, and a network error clears them after a streamed body.
- A script element of a `responseXML` document is already started, because
  `responseXML` parses its XML with scripting disabled. `document.importNode`
  copies the started mark to the matching script elements of the copy, so an
  imported script does not run when it connects. `document.permissionsPolicy`
  lists `sync-xhr` in `features()`, the Permissions Policy feature that
  `XMLHttpRequest` integrates with.
- A tree write that connects a classic script element with a non-empty `src`
  marks it started at once and runs its text in a task, so a synchronous
  `XMLHttpRequest` that follows the insertion ends before the script runs.
  `__zipLoadScriptSource` gives the text, response type and `nosniff` flag: a
  `data:` URL is decoded by this crate and any other URL comes from the host
  script loader. An image, audio or video type, `text/csv`, or a type that is
  not JavaScript on a `nosniff` response blocks the script: it does not run and
  fires `error`. A script that loads runs and then fires `load`.
- `FormData` is an ordered entry list. A `Blob` in an entry is a `File`
  named `blob`, or the filename the author gave, and a form-built `FormData`
  refuses a filename. A name and a string value are `USVString`s. A constructor
  takes a form and a submitter: a submitter the form does not own throws
  `NotFoundError`, one that is not a submit or image button throws `TypeError`,
  and its entry sits at its place in tree order, or first when the button names
  the form from outside it. The `formdata` event carries its own object for the
  entries.
- `URL.createObjectURL` keeps a blob under `blob:<origin>/N` in a store shared
  by every realm of the thread, so a popup, frame or worker can read a blob URL
  that another realm made, and `__zipObjectUrl` reads it back. An
  `XMLHttpRequest` of such a URL answers from the blob, never from the host:
  `200` with the blob type, or `206` with `Content-Range` for one
  `Range: bytes=` spec. Another unit, several ranges, a start past the end or a
  reversed range is a network error, and a synchronous request throws
  `NetworkError` for it.
- `responseType` takes the six names and ignores any other, throws
  `InvalidStateError` at `LOADING` and `DONE`, and also works on a synchronous
  request. `responseText` throws for a non-text type. `response`
  reads an `ArrayBuffer`, a `Blob` typed by `overrideMimeType` or the response
  `Content-Type`, the parsed JSON, or `null` before the response is done.
  `responseText` and `response` decode by the charset of the final type, UTF-8
  when none names one, and drop a BOM. A `blob` response keeps its media type
  as written, so `charset=GBK` keeps its case. `getAllResponseHeaders` joins
  the fields of one name with `, ` on a single line, in sorted name order. `withCredentials` throws
  outside `UNSENT` and `OPENED` and after `send`, and `timeout` throws on a
  blocking request.
- `send()` on a request opened with `async` false runs on the page thread and
  returns at `DONE`, with `status`, `responseText`, `response`, `responseURL`
  and `getAllResponseHeaders` ready. It fires no `loadstart`, no `progress` and
  no upload event. A failure goes to `DONE` and throws `NetworkError`. A
  `Blob` body sends its stored bytes, with its type as the content type only
  when it has one.
- An asynchronous `timeout` counts from `send()`; changing it in flight leaves
  the elapsed time counted against the new value, and a remaining time of zero
  or less times out on a zero-delay timer. A timeout cancels the host request,
  sets `DONE` with status 0, fires `timeout` then `loadend`, and returns to
  `UNSENT` without an abort event. The timer uses `__zipRequestTimer` when a
  host offers it, so a network timeout can fire while the request is on the
  wire. `window.stop()` cancels every active request, and an error thrown by an
  `on*` handler is reported to the `error` event of `window`. `Window` is the
  interface of the global object: a realm whose page script checks
  `self instanceof Window` must build its global chain before the test runs.
- Every event the agent makes is trusted, so `isTrusted` is true and only a
  script-made event reads false. `loadstart`, `progress`, `load`, `error`,
  `abort`, `loadend` and `timeout` are `ProgressEvent`s that carry the bytes the
  request moved; `readystatechange` is an `Event`. `ProgressEvent` takes one
  required argument, so `ProgressEvent.length` is 1, its attributes are
  enumerable getters on the prototype, and its interface object reports a
  read-only `prototype`, as the interface test checks.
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
- `document.cookie` reads and writes through `CookieBridge`, which the host
  installs with `set_bridge`. The accessor uses `set_document_url`, the
  committed URL that the engine sets when it opens the realm, and falls back to
  `location.href`. A frame realm carries `__zipRealmDocumentUrl`, the absolute
  URL of its frame document, which `frame` sets when it opens the realm: a
  cookie is stored and read at the path of the frame, not at the path of the
  page that holds it. A read hides `HttpOnly` cookies; the jar, not the binding,
  applies the attribute rules of RFC 6265. With no bridge a read gives `""` and
  a write does nothing. `document.URL` and the page location come from the same
  URL, and a realm whose host gives no `location` still gets one.
- `btoa` and `atob` work on one byte per code point. A code unit above U+00FF
  and a character outside the base64 alphabet throw `InvalidCharacterError`.
- An `iframe` builds its document on the first read of `contentDocument`, and
  fires one `load` per source on the element and on its window. The writes of
  `appendChild`, `insertBefore` and `replaceChild` are wrapped on
  `Element.prototype` and `Fragment.prototype`, not on `Node.prototype`,
  because `node::install_node_methods` runs after the modules and would replace
  a wrapper there. A write of `src` or `srcdoc` on an `iframe` starts its
  navigation, through the property, through `setAttribute` or through the HTML
  attribute reflection: the frame module wraps the attribute bridges
  `__zipAttributeSet`, `__zipAttributeSetNS`, `__zipAttributeSetNode` and
  `__zipAttributeRemove`, which are installed before it and read by the
  reflection module after it. `__zipNavigateFrame(name, url)` gives a new
  address to the `src` of a named frame, and the window of a frame answers
  `location` from the URL of its document. The window of a frame carries an own `opener` accessor
  that answers null; the first write replaces it with a data property, and the
  saved setter writes to the window it came from. A frame asks its host for the
  bytes of its `src` through
  `set_frame_loader` (`FrameLoader`): the engine never reads a file or a
  socket itself, and a host that gives `None` leaves the frame empty. A script
  of a frame whose `src` is a `data:` URL is decoded by the realm, and another
  parsed script source comes from the same loader. A `frame`, an `object`
  (`data`) and an `embed` (`src`) are frame contexts too; a `referrerpolicy`
  attribute on `object`, `embed` or `frame` is ignored and the document policy
  applies. A response `Refresh` field or a meta refresh schedules a navigation
  or reload with the document's referrer and policy. A script inserted into a
  connected tree asks `set_script_loader` (`ScriptLoader`, `ScriptSource`) for
  its text and response type, so the realm checks the MIME type. Removing a
  frame runs `pagehide` and `unload` in a queued task, and the active check of
  an event listener accepts a window while that unload runs, even though the
  frame has already left the document. A navigation marks the old frame
  window inactive, and the network drops its late responses without an XHR
  event. History entries of a frame keep a snapshot of its referrer policy and
  `srcdoc` source, and entries of `about:blank` or `about:srcdoc` survive the
  origin filter of an imported history.
- `navigator.cookieEnabled` answers `true`, and so does the navigator of a
  frame that a cookie policy would block: the realm has one cookie store.
- `window.history`, `window.name`, `window.length`, `window.opener`,
  `window.closed` and `window.open` read and write through `WindowHost`, which
  a host installs with `set_window_host`. Every method has a default, so a
  realm with no host has one empty history entry, no opener and a `window.open`
  that returns `null`. `history.length`, `state`, `pushState`, `replaceState`,
  `go`, `back` and `forward` keep the entry list of the realm; the host serves
  the reads and the writes, and refuses a cross-origin URL with
  `SecurityError`. A traversal fires `popstate` as a task, not inside the call.
  A window a page opened is a proxy with `name`, `opener`, `closed`, `length`,
  `close` and `focus`; its `document` stays absent. With a host, `window.open`
  gives the proxy at once and notes the request: the host opens the page and
  links it to the proxy, and a page the engine closes reads `closed` true.
  Only `_blank`, `_self`, `_parent` and `_top` are target keywords: another
  name that starts with `_`, such as `_current`, names a window. `_self`,
  `_parent` and `_top` answer this window, and a named window answers the same
  proxy object on a later call until it is closed. The `opener` of a proxy is
  an own accessor, and a write replaces it with a data property, as the
  `WindowProxy` object does; the getter of the page answers a proxy receiver
  with the opener that proxy keeps. A proxy also answers `document` for
  `about:blank` and for an empty address: the first read adds a hidden `iframe`
  to the opener document and answers its frame document, so the popup runs in a
  frame realm whose `opener` is the opener window and whose location is
  `about:blank`. An `about:` opener URL gives it no referrer. A
  `data:text/html` address is parsed in the realm of the opener; another address
  has no document. Its `postMessage` delivers a
  `message` event to its own listeners in a later task, because a proxy is not
  an event target of the bindings, and `onmessage` sets the one handler.
- `document.domain` answers the host of the URL of the document, and a write
  accepts that host or a suffix of it and refuses the rest with
  `SecurityError`. `document.referrer` answers the address a host noted on the
  document, or `""`; a frame document notes the address of the page that holds
  it, and a frame with no source has the address `about:blank`. A frame
  document with no doctype answers `compatMode` `BackCompat`, and every
  document a script reads answers `readyState` `complete`. `localStorage` and `sessionStorage` are `Storage` objects
  of the realm, with `getItem`, `setItem`, `removeItem`, `clear`, `key`,
  `length` and named access; the engine keeps no store, so a reload starts
  empty. `window.status` is a string the page reads and writes, and nothing
  paints it. `navigator.userActivation` answers `isActive` and `hasBeenActive`
  false, because the engine has no user activation yet. `BroadcastChannel`
  keeps its channels in the realm: `postMessage` delivers a `MessageEvent` in a
  later task to the other open channels of the same name, and `close` removes
  the channel.
- `Element.getClientRects` and `getBoundingClientRect` answer a zero-size
  rectangle, because the bindings lay nothing out; the test driver reads `[0]`.
  `Element.hidden` reflects the `hidden` attribute: `until-found` in any ASCII
  case reads and sets that string, another value reads true, and an absent
  attribute reads false. `getComputedStyle(element)` answers a read-only
  declaration with `display`, `visibility`, `color` and `content-visibility`:
  `display` is `none` for a hidden element except `hidden=until-found`, which
  gives `content-visibility: hidden`.
  `document.execCommand` answers `false`, except `insertText` and `insertHTML`,
  which insert at the caret of the focused field and fire a trusted, cancelable
  `beforeinput` and then `input`, and `delete` and `selectAll`, which edit the
  selection or the focused control. A listener that cancels the `beforeinput`
  leaves the value alone. `onbeforeinput` is a handler like `oninput`, on the
  element and on the window. `document.designMode` is `off` until a script sets
  `on`, and any other value is ignored. `queryCommandSupported` and
  `queryCommandEnabled` answer for the known commands, and both throw
  `InvalidStateError` on a document that is not HTML.
- `valueAsNumber` reads a `number` or `range` value as its number, a `date`, `week`, `time` or `datetime-local` value as milliseconds, and a `month` value as months since 1970; an empty or invalid value gives `NaN`. Its setter writes the canonical text of that number, clears the value for `NaN`, and throws `TypeError` for an infinite number. `valueAsDate` answers a `Date` for `date`, `month`, `week` and `time`, `null` for `datetime-local`, and its setter throws `InvalidStateError` for any other type and `TypeError` for a value that is not a `Date`; `null` clears the value. `stepUp(n)` and `stepDown(n)` share one algorithm: a type that cannot step, or `step="any"`, throws `InvalidStateError`; an empty value starts at zero, a value below the minimum stays put, an unaligned value first moves to the nearest aligned value in the direction of the step, and the result clamps to the maximum or the minimum. `step` reflects its attribute, and an empty, negative or unparsable step falls back to the default of the type.
- `input.dirName` and `textarea.dirName` reflect `dirname`, and a form-built
  `FormData` adds the `dirname` entry of a control that applies it. A form
  reset also puts an `output` back to its `defaultValue`, selects the first
  option of a single select that has no selection, and resets the checkedness,
  the file list, the text values and the option selection.
- `HTMLCanvasElement` has `getContext('2d')`, which answers one shared
  `CanvasRenderingContext2D` per canvas, and `toDataURL()` answers one fixed
  1x1 PNG. The context records no pixel: the drawing calls do nothing and
  `getImageData` gives transparent black. The methods sit on
  `Element.prototype` guarded by the tag, because a parsed canvas keeps that
  prototype; `width` and `height` stay on `HTMLCanvasElement.prototype`, so a
  `width` on an image input keeps its own accessor.
- `load` is never fired from inside another `load`: `frame` counts the handlers
  that are running (`FIRING`) and sends the next one to a microtask, so a test
  that sets the source of a second frame inside its handler sees the outer one
  finish first. Removing a frame from the document fires `pagehide` and
  `unload` on its window before the tree write disconnects it.
- Named access answers a child window: `window.frames` is the collection of
  the child windows, `window[<i>]` is the window of the i-th frame, and
  `window.<id>` or `window.<name>` is the window of a frame element, the element
  itself for any other element.
- `customElements` is the registry: `define` checks the name, refuses a name the
  standard reserves and refuses a second definition of one name, and
  `get`, `getName` and `whenDefined` read it back. An element does not upgrade
  yet: the factory of the bindings gives every element the prototype of its tag
  and `HTMLElement` is not constructible, so a defined element keeps the
  surface of its tag.
- The store keeps only an HTML or XML kind, so a document notes the content
  type its creator asked for (`__zipContentType`). Without it a `parsererror`
  document, whose element is in the XHTML namespace, would call itself XHTML.
- `HTMLElement`, `HTMLUnknownElement` and the per-tag interfaces exist, and
  `document.createElement` and `createElementNS` give a created element the
  prototype of its interface. An element the parser built keeps
  `Element.prototype`, so `instanceof` reads the namespace and the local name
  through `Symbol.hasInstance`: a parsed `input` is an `HTMLInputElement`, and
  a tag with no interface is an `HTMLUnknownElement`. A valid custom element
  name (lowercase, with a hyphen, not reserved) is an `HTMLElement`; any other
  unknown name is an `HTMLUnknownElement`.
- Each node interface prototype carries its own `Symbol.toStringTag`, so
  `Object.prototype.toString` names the interface of a node. `Element.prototype`
  answers it with a getter that reads the interface of the local name, because
  a parsed element keeps that prototype.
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
  document. `open` keeps the realm open, so globals and promise
  jobs persist. V8 runs pending promise jobs after each evaluation. Only one
  realm can be open on a thread. The session comes back when the realm drops,
  also after an error. V8 starts once per process.
- A script result carries only the completion text and counts. A thrown or
  unparsable script returns `ScriptError`.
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
  members into the base event state, so every getter and the dispatch behave   the same. `document.createEvent` accepts the 19 legacy aliases and returns an
  uninitialized event. The window is an event target: it ends the path of a
  document event, `window.event` is `[Replaceable]` and set only during a
  dispatch, and touch and wheel listeners on window, document, documentElement
  and body are passive by default. A trusted `touchstart`, `touchmove`,
  `wheel` or `mousewheel` event becomes non-cancelable when a passive listener
  handles it on its path; a script-dispatched event keeps its own flag. A
  trusted event is trusted on the dispatch the host makes for it, and a script
  that dispatches it again makes `isTrusted` false. `__zipTrustEvent` marks an
  event the harness builds as trusted, and `XMLHttpRequest.prototype` inherits
  `EventTarget.prototype`, so a request dispatches through the event system.
  A click a script starts with `element.click()` is trusted. An `on*` handler attribute is a listener
  added at the position of its assignment; a body or frameset forwards it to
  the window, and `onload` on an element is stored only, because `frame` calls
  it itself. `window.postMessage` sets `event.source` to the global of the
  realm that called it, read from the entered context, so a frame can reply to
  the page with `event.source.postMessage`.

- The Web Audio API lives in `src/audio/` as four JavaScript files joined by `src/audio.rs`: `core.js` (`AudioBuffer`, `AudioParam` and its timeline, channel mixing), `nodes.js` (all node interfaces and their DSP), `context.js` (`AudioContext`, `OfflineAudioContext`, the pull renderer, the WAV decoder and the events) and `worklet.js` (`AudioWorklet`, its global scope, ports and `AudioWorkletNode`). `audio.rs` installs it in the page realm and in every frame realm; no audio device, file or socket is touched. A node reads and writes `Float32Array`s allocated by the realm. Rendering pulls 128-frame quanta (or `renderSizeHint` quanta) from the destination, memoised per quantum and cached per output bus so multi-output nodes route the selected output; a cycle without a `DelayNode` renders silence, and a `DelayNode` in a cycle clamps its delay to one quantum and commits its input after the cycle renders. Every `AudioParam` evaluates its timeline plus the rendered sum of its connected inputs once per quantum; a k-rate param holds one value for the quantum and an a-rate param one value per frame, and NaN is flushed to `defaultValue`. `AudioNode` and `BaseAudioContext` inherit `EventTarget`; `onended`, `onstatechange`, `oncomplete`, `onsinkchange` and `onerror` are listeners of their event type. A closed context still allows node construction where the spec permits it and rejects rendering/state changes. An offline context renders synchronously until a pending `suspend(when)` boundary, resolves that promise with state `suspended`, and continues when `resume()` is called; the completion event fires after the render promise and suspends still pending are rejected when the context closes. `AudioBufferSourceNode.start()` acquires a copy of the buffer's channels, and its sub-sample start and resampling follow `startTime * sampleRate` in double precision. `WaveShaperNode.curve` and `setValueCurveAtTime` accept a `Float32Array` or a WebIDL `sequence<float>` and copy the values; a curve that shares a `SharedArrayBuffer` is rejected. `ConstantSourceNode` outputs silence before `start()`. A realtime `AudioContext` auto-starts when no state request is queued, changes state from a queued timer per `resume()`/`suspend()`/`close()` request so each promise resolves with its state before `statechange` fires, and renders a bounded microtask pump of 512 quanta on start and wake (resume, source start, worklet node or message); the pump never leaves a perpetual timer, so harness `step_wait`/`step_timeout` timers are not starved. An `AudioWorkletProcessor` runs in a per-context scope object with dynamic globals (`currentFrame`, `currentTime`, `sampleRate`, `renderQuantumSize`, `registerProcessor`, `AudioWorkletProcessor`, shared `port`, `globalThis`, `self`); module loading reads `blob:` URLs through `__zipObjectUrl`/`Blob.__bytes` and other URLs through `__zipAudioWorkletLoad`; processor messages, transfer lists, `SharedArrayBuffer`/wasm values, frozen input arrays, `outputChannelCount`, parameter descriptors, `processorerror` metadata and active lifetime follow the spec. `zip-conformance compare --complete` must stay green against `tests/zip-expectations/wpt.webaudio.expectations`; the last run has 308 pass, 0 fail and 10 skip (318 outcomes; 300 pass and 1 skip in the whole-suite scope). Update that file, `docs/conformance-status.md` and `docs/webaudio-plan.md` counts from the same run.

- ES modules are evaluated by `src/es_modules.rs`: a module script goes through
  V8's `compile_module`, `instantiate_module` and `evaluate`, and a worker with
  `{type: 'module'}` uses the same path. `import()` is a host callback on the
  isolate; the realm reads `[pageUrl, policy]` from `__zipModuleImportContext`
  and `__zipScriptImportPolicy` carries the `referrerpolicy` of an external
  script while it runs.
- CSS integration lives in `src/style/` (`mod.rs` joins the `js/` parts in
  `values`, `properties`, `cssom`, `attributes`, `hints`, `computed`,
  `declaration`, `typed-om` and `worklets`). An inline style, a stylesheet
  attribute, a linked sheet, a presentation attribute, a style write through
  `setAttribute` or a `<?xml-stylesheet?>` processing instruction fetches its
  CSS through `__zipFetchCss` with `exactReferrer` and reads the response
  `Referrer-Policy` without the CORS filter, then fetches `@import` rules and
  `url()` values with the page URL (never the base URL) as referrer and the
  sheet policy. Pseudo-attributes of a processing instruction decode XML
  entities in `href`. A frame document parses its stylesheets and processing
  instructions through `__zipProcessDocumentStylesheets` in the frame realm.
- A form target opened by `__zipOpenFormTarget` reuses or creates a proxy in
  the top `OPENED` list and remembers the referrer and policy of the
  submission; `WindowProxy` carries the same referrer and policy, and a named
  frame target navigates that frame. `frame.rs` sets the document referrer
  policy before `__zipNavigationImport`, so a history entry of `about:blank`
  keeps the inherited policy across a traversal.
- A `srcdoc` or `about:blank` frame with a tuple origin uses the embedding
  page URL as the fallback referrer URL; a navigation of such a frame ignores
  an `about:` referrer URL and an opaque sandbox origin sends no referrer. A
  frame request for an `http:` URL upgrades to `https:` when the embedding
  document has a `Content-Security-Policy` meta or `__zipUpgradeInsecureRequests`
  for `upgrade-insecure-requests`; the referrer policy is applied after the
  upgrade so same-origin and cross-origin checks see the final URL.

## Script modules

`src/` keeps one page API area per module: `range`, `mutation`,
`collections`, `iterator`, `traversal`, `events`, `attrs`, `tokens`,
`namespaces`, `implementation`, `interfaces`, `processing`, `dataset`,
`order` (document order, `isEqualNode`), `style` (`CSSStyleDeclaration`,
whose `element.style` property takes a string as `PutForwards=cssText`),
`parser` (`DOMParser`), `selection` (`Selection`, `getSelection`),
`move_before` (`Node.moveBefore`), `shadow` (`attachShadow`, `ShadowRoot`,
slots, declarative shadow roots, `ElementInternals`),
`net` (`Headers`, `Request`, `Response`, `fetch`),
`wasm` (`WebAssembly.compileStreaming`, `WebAssembly.instantiateStreaming`), `url_api` (`URL`),
`search_params` (`URLSearchParams`, `URL.prototype.searchParams`),
`blob` (`Blob`, `TextDecoder`, `TextEncoder`), `xhr` (`XMLHttpRequest`),
`cookie` (`document.cookie`, `document.URL`, the page location),
`encode` (`btoa`, `atob`), `crypto` (`crypto.subtle.digest`), `frame` (the
`iframe` document, its window, its
`load` and its `pagehide`/`unload`), `window` (`window.open`, `window.name`, `window.length` and the
`WindowHost` bridge), `history` (`window.history` and `popstate`), `xpath`
(`XPathResult`, `document.evaluate`), `named` (`window.frames`,
`window.<id>`, `window.<name>` and `window[<i>]`), `custom_elements`
(`customElements`) and `canvas` (`HTMLCanvasElement`, the 2D context). A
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

`src/bindings/` holds the shared Node and Element surface, one file per
responsibility: `support` (session reads, throws, property setters), `wrapper`
(the object and the cache of one node), `document` (the `document` object and
its creators), `node` (node reads and the `Node.prototype` table), `tree` (the
tree writes), `query` (the selectors) and `element` (the accessors).
`classes.js` holds the JavaScript classes; `include_str!` keeps it a plain
file. Only `lib.rs` re-exports a helper for a feature module.

## Dependencies

`zip-dom`, `zip-style`, `zip-net`, `html5lib-parser` and `v8`. `zip-net` is
used only for the URL parser of `URL`: it is pure parsing, so it crosses no
I/O boundary and opens no socket. A page request still reaches the network
only through the `Network` trait that the engine implements, so this crate
owns no socket, no cache and no cookie. `zip-style` is used only
for the selector queries of the page scripts, so the DOM API and the cascade
share one matcher. V8 is a cross-platform C++ dependency and brings no platform
UI type. `html5lib-parser` is a brick of the project, so a parser change goes
into the brick and not into this crate. Never depend on `zip-engine`, `zip-ffi`,
`zip-cli` or shell code.

## Tests: level 3 only

```sh
cargo fmt --check
cargo clippy -p zip-js --all-targets -- -D warnings
```

A host runs the behavior through `zip-wpt-harness`, which drives
`Page::open_script_realm` on the WPT `dom/` cases. This crate holds no test of
its own; `docs/conformance-status.md` records what runs.
