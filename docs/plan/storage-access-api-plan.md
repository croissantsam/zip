# The storage-access-api work plan

This plan brings the `storage-access-api/` area from its recorded baseline to
its final state, one behavior at a time, driven by its WPT cases. The test rules
stay in §16 ([`07-testing.md`](../07-testing.md)): the suite is the test, no
upstream case changes, and every count comes from a run. The engine boundary
stays in [`03-architecture.md`](../03-architecture.md): storage access is
document, realm, cookie and permission state inside the engine; the shell and
`zip-ffi` see nothing new.

## Where storage-access-api stands

Taken from `target/wpt.storage-access-api.results` and
`tests/zip-expectations/wpt.storage-access-api.expectations` at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753` on 2026-12-22:

- The expectation file has **42 outcome lines: 39 fail, 3 skip**. A total of
  **98 tests were declared: 8 passed, 55 failed, 36 timed out**. The 8 passes
  are the 8 of 12 `idlharness.window.js` assertions that only need the existing
  `Document` interface.
- Only one file is a document test, `storage-access-api/storageAccess.testdriver.sub.html`
  (1 fail). It is the only in-scope file on the area page
  ([`conformance/storage-access-api.md`](../conformance/storage-access-api.md)):
  the record counts `.html`/`.xhtml`/`.svg` documents, not `.window.js` script
  tests. The 41 script-test lines still gate `zip-conformance compare`, so they
  are part of this plan; only the document row moves the whole-suite score.
- The 3 skips are `.sub.window.js` files that `discover.rs` marks
  `sub test included by another file`:
  `hasStorageAccess-insecure.sub.window.js`,
  `requestStorageAccess-insecure.sub.window.js` and
  `storage-access-headers.tentative.https.sub.window.js`. WPT treats every
  `.window.js` file as a test, with `.sub.` only enabling substitution
  (`name_is_window` in `tests/wpt/tools/manifest/sourcefile.py`). The headers
  file is not included by any other file, and the two insecure files are both
  standalone tests and scripts of the iframe documents under `resources/`. The
  skip rule needs checking before the baseline is trusted.
- `storage-access-api/helpers.js` and
  `resources/storage-access-beyond-cookies-iframe.sub.html` are the shape of
  the suite: a top-level page, iframes on `{{hosts[alt]}}` HTTPS origins,
  `postMessage` replies, `document.cookie`, `fetch` with `credentials`,
  `test_driver.bless` for user activation, `test_driver.set_permission`,
  `test_driver.set_storage_access`, `navigator.permissions.query`, a frame
  driver, dedicated/shared/service workers, WebSocket handshake cookies, and
  the `StorageAccessHandle` for non-cookie storage.

The tree in scope:

| Files | Part | What it covers |
|---:|---|---|
| 1 | `storageAccess.testdriver.sub.html` | the only recorded document: cross-site iframe cannot read unpartitioned cookies in the default blocked state |
| 3 | `hasStorageAccess*.window.js` | top-level, same-origin and cross-site frames; ABA (A embeds B embeds A); nested frames; insecure contexts; non-fully-active documents |
| 20 | `requestStorageAccess*.window.js` | top-level, same-site, ABA, nested, cross-origin and cross-site frames; insecure contexts; non-fully-active documents; sandboxed frames (2 files); fetch, iframe navigation, sibling iframes, dedicated/shared/service workers, WebSocket |
| 15 | `storage-access-beyond-cookies.*` | `requestStorageAccess({all: true})` / `{cookies: true}`, `StorageAccessHandle` over localStorage, sessionStorage, IndexedDB, locks, caches, getDirectory, estimate, blob storage, BroadcastChannel, SharedWorker, blob workers, `hasUnpartitionedCookieAccess()` |
| 1 | `storage-access-headers.tentative.https.sub.window.js` | `Sec-Fetch-Storage-Access: none/inactive/active` request field and `Activate-Storage-Access: load/retry` response field with `allowed-origin` |
| 1 | `storage-access-permission.sub.https.window.js` | permission state and change events across same-origin/same-site frames |
| 1 | `idlharness.window.js` | the `storage-access` IDL surface on `Document` |

What the engine already has:

- `zip-net` is a real HTTP/1.1 client with TLS, byte decoding, and the
  `Sec-Fetch-*` request metadata fields (`http/metadata.rs`:
  `Sec-Fetch-Site`, `Sec-Fetch-Mode`, `Sec-Fetch-Dest`, `Sec-Fetch-User`) and
  the same-site host rule (`same_site_hosts` in `cors_check.rs`). A `CookieJar`
  covers `Set-Cookie` parsing, domain/path/secure/expiry and `HttpOnly`;
  `document.cookie` reads and writes it through `CookieBridge`.
- `zip-engine` owns the `HttpNetwork` and one cookie jar per page; requests
  from the page, frames, scripts and workers go through the page client.
- `zip-js` has frames with their own realms and URLs (`frame/`), cross-origin
  isolation of `contentDocument`, `postMessage`, `fetch`/XHR with `credentials`
  modes, `URL`, `DOMParser`, `DOMImplementation.createDocument`,
  `localStorage`/`sessionStorage` (per realm), `BroadcastChannel`, dedicated
  and shared workers (partially), service workers (`sw/`), `WebSocket`
  (`events/js/listeners/sources.ts`), `navigator.userActivation` fed by the
  harness click/keydown, `window.open` proxies, and `iframe.sandbox` handling of
  `allow-same-origin` only.
- The harness serves HTTP and HTTPS, substitutes `{{hosts[...]}}`,
  `{{domains[...]}}` and `{{ports[...]}}` in `.sub.` resources, runs Python
  handlers with the stash, loads frames over the page client, and fills the
  test driver commands `click`, `send_keys`, `delete_all_cookies`,
  `get_all_cookies`, `get_named_cookie`, `set_test_context`, `bless` (through
  `click`) and `wait_for_activatable`.

What the probes show is missing:

- **No Storage Access API.** `Document` has no `hasStorageAccess`,
  `requestStorageAccess`, `hasUnpartitionedCookieAccess` and no
  `StorageAccessHandle` (idlharness fails 4 of 12). No document state tracks a
  top-level site, a first-party or third-party context, a storage access flag
  or a permission grant.
- **No Permissions API.** `navigator.permissions` does not exist, so
  `navigator.permissions.query({name: 'storage-access'})`, its `state`, its
  `change` event and the cross-frame observation in
  `storage-access-permission` cannot run.
- **No test driver commands.** `test_driver.set_permission` and
  `test_driver.set_storage_access` are not filled by the harness page driver or
  frame driver, so every test that sets a permission or the blocked state
  throws or waits on an unimplemented command.
- **The cookie jar is one unpartitioned jar and `SameSite` is ignored**
  (`zip-net/src/cookie.rs` doc comment says so). Nothing blocks or partitions
  third-party cookies, and a grant cannot change what a frame's `fetch` and
  `document.cookie` see. Cross-site frames can currently read the first-party
  cookie, which is the opposite of what nearly every case asserts. The
  `CanAccessCookiesViaJS()` early returns in the tests mean a permissive jar
  makes some cases pass vacuously, so it must not be used as a shortcut.
- **No HTTP storage access fields.** `Sec-Fetch-Storage-Access` is never sent
  and `Activate-Storage-Access` is never read. Redirects must keep or drop the
  field as the headers test expects.
- **No sandbox tokens for storage access.** `DOMTokenList.supports()` handles
  `rel` and `focusgroup` only; `sandbox` throws `TypeError: No supported
  tokens.` or returns nothing, and `allow-storage-access-by-user-activation`
  is not recognized. `iframe.sandbox.supports(...)` is asserted by the
  sandboxed cases.
- **Non-cookie storage is per realm, not per origin.**
  `zip-js/src/storage.rs` says a store belongs to the realm and dies with the
  realm, so a handle cannot read the first-party store of the top-level
  document from a cross-site frame, and `localStorage` does not fire `storage`
  events across same-origin frames. `indexedDB`, `navigator.storage`
  (`estimate`, `getDirectory`), `CacheStorage`, and the `LockManager`
  (`locks.rs` exists but is not the full `navigator.locks` surface) are absent
  or partial. `localStorage` and `sessionStorage` in a cross-site frame must
  also stay partitioned from the first-party store until the handle exposes the
  unpartitioned one.
- **Workers and WebSocket handshake cookies.** The dedicated-worker case
  expects a worker script load to be credentialed with the frame's storage
  access while the worker's own `fetch` stays uncredentialed, and a worker
  created before a grant never gains it. The WebSocket case reads the
  `Cookie` header of the handshake through the harness `/echo-cookie` endpoint.
  Neither path carries a document storage access state today.
- **`storage-access-headers.tentative.https.sub.window.js` never runs** because
  of the `.sub.window.js` skip. Its 519 lines cover the header state machine
  (`none`, `inactive`, `active`, retry with explicit and wildcard
  `allowed-origin`, no-op retries), a block-level retry loop in the network
  client, and `Activate-Storage-Access: load` granting a frame on the response.

## Decisions, before any code

1. **One storage-access state, owned by the engine and carried by the realm.**
   The permission store (per top-level site and embedded origin: `granted`,
   `denied`, `prompt`) and the per-document storage access flag live in
   `zip-engine` (the page/context) so frames, workers and the network see the
   same state. `zip-js` owns the document-side view (origin, top-level site,
   ancestor chain, sandbox flags, user activation) and the bindings. `zip-net`
   owns the cookie-jar partition rule, the `Sec-Fetch-Storage-Access` field and
   the `Activate-Storage-Access` retry rule, called through the page request
   path. No rule is copied into test-only JavaScript.
2. **Default third-party cookies are blocked, like a browser that ships the
   API.** Without a grant, a document in a third-party context (cross-site, or
   same-origin embedded in a cross-site top-level site, the ABA case) gets no
   unpartitioned cookies through `document.cookie`, `fetch`/XHR, frame
   requests or a WebSocket handshake; the partitioned store remains separate.
   The cookie jar is keyed by the top-level site and the embedded origin, so
   `MaybeSetStorageAccess('*', '*', 'blocked')` and
   `test_driver.set_storage_access(...)` are honest switches, not a bypass.
   The tests' `CanAccessCookiesViaJS()` early returns are allowed to hide
   nothing: they only skip when the browser really lets a cross-site frame see
   cookies.
3. **The permission model is explicit and observable.**
   `navigator.permissions.query({name: 'storage-access'})` returns a
   `PermissionStatus` whose `state` reads the engine store for the document's
   origin and top-level site, and a `change` event fires in the same-origin and
   same-site sibling frames when the store changes. `test_driver.set_permission`
   writes the store, so permission tests drive the real implementation, not a
   realm-local mock.
4. **Grants follow the spec.** `requestStorageAccess()` rejects with
   `InvalidStateError` on a document that is not fully active (detached frame,
   DOMParser result, `createDocument` result), resolves without a gesture in a
   top-level or same-site frame, rejects with `NotAllowedError` in a cross-site
   frame without a user gesture or with a denied permission, and resolves when
   the permission is granted or a gesture is blessed. A sandboxed frame needs
   `allow-storage-access-by-user-activation` and `allow-same-origin`; an opaque
   origin gets no access. A grant lasts for the document and reloads as the
   tests require; navigation to another origin drops it.
5. **Headers are part of the network request.**
   `Sec-Fetch-Storage-Access` carries `none`, `inactive` or `active` from the
   source document's context; `Activate-Storage-Access: load` on a frame
   response grants that frame; `Activate-Storage-Access: retry` with an
   `allowed-origin` value (explicit or `*`) makes the client retry one request
   with the active state, including redirects. The harness Python handlers
   already return these fields; the client must read and act on them.
6. **Non-cookie storage becomes per-origin first, handle second.**
   `localStorage` and `sessionStorage` move to an origin-keyed store in the
   engine, shared by same-origin frames and the top-level document of a page,
   with the `storage` event across them and a partitioned view for third-party
   contexts. `StorageAccessHandle` is a thin object over the unpartitioned
   origin store and the existing or new origin-keyed APIs (`indexedDB`, `locks`,
   `caches`, `navigator.storage`). Build each API only when its beyond-cookies
   case is the gate; the others stay named expectation lines.
7. **The harness stays honest.** Fix the `.sub.window.js` classification only
   after checking WPT's manifest rule, fill `set_permission` and
   `set_storage_access` in the page and frame drivers, and record the first
   failure cause per file with `--details`. Do not add test-only shortcuts in
   the realm that bypass the cookie partition or the permission store.

## Phase 0: a fresh baseline and harness smoke checks

No storage-access behavior yet, only honest numbers and the facts the run
exposes.

- Regenerate the baseline with
  `tests/tools/run-longtail.sh storage-access-api` (or
  `cargo run -p zip-wpt-harness -- storage-access-api --out
  target/wpt.storage-access-api.results --timeout 20 --details 2>
  target/wpt.storage-access-api.log`), record the wall time, and replace the
  expectation file with `zip-conformance baseline --force` after reviewing the
  lines. Update the `storage-access-api/` page inputs and the record in the
  same change.
- Check the `.sub.window.js` rule against WPT's manifest: every `.window.js`
  file is a test there, and `storage-access-headers.tentative.https.sub.window.js`
  is not included anywhere. Decide whether `discover.rs` should run those files
  (with substitutions for `.sub.`) and record the 2 insecure files that are
  also loaded by the iframe html. If the rule stays, the skip reason must name
  why; today all 3 lines carry 0 tests and hide 519 lines of headers tests.
- Confirm the harness basics each family needs with one focused file:
  `{{hosts[alt][www]}}`, `{{domains[www]}}` and `{{ports[https][0]}}`
  substitution, the HTTPS listener, a cross-origin frame loaded over the page
  client, `postMessage` replies through `helpers.js`, the Python stash
  handlers, `/echo-cookie` WebSocket, and `test_driver.bless` -> `click` ->
  `userActivationActive`.
- Add `set_permission` and `set_storage_access` to the harness page driver and
  frame driver once the engine store exists (phase 2), or let the tests record
  the missing command now.
- Gate: `zip-conformance compare --complete` is green on the fresh baseline,
  `cargo run -p zip-conformance -- check` passes, and the two fast suites
  (`url/`, html5lib) stay green.

## Phase 1: the document context and the core API

The central model every other phase builds on.

- Add a document environment to the engine side of the realm: the document's
  origin (opaque origin when sandboxed without `allow-same-origin`), its
  top-level site (the top-level document's site, computed with the existing
  same-site host rule), the ancestor chain (for nested frames and the ABA
  case), the secure-context flag, the sandbox flags, and whether the document
  is fully active. Expose read-only accessors to the realm code.
- Add the storage-access state in the engine context: a permission store keyed
  by `(top-level site, embedded origin)` with `granted`, `denied`, `prompt`,
  and per-document flags for "has access" and "has unpartitioned cookie
  access". The state is shared by the page's frames and readable by the
  network path.
- Implement in `zip-js` (TypeScript fragments built with `npm run build` in
  `zip-js/`): `Document.prototype.hasStorageAccess()`,
  `requestStorageAccess(optional StorageAccessTypes)`,
  `hasUnpartitionedCookieAccess()`, and the `StorageAccessHandle` class with
  its IDL members. Reject with `InvalidStateError` on a document that is not
  fully active, and return the correct boolean in the top-level, same-site,
  same-origin and third-party cases. Make `idlharness.window.js` pass.
- Gate by directory: `idlharness.window.js`, then
  `hasStorageAccess.sub.https.window.js` and its ABA file
  (`hasStorageAccess-ABA.sub.https.window.js`) as `hasStorageAccess` starts
  seeing the right context. Keep `hasStorageAccess-insecure.sub.window.js` in
  view once phase 0 lets it run.

## Phase 2: permissions, the test driver and the grant algorithm

- Add `navigator.permissions` with `query()` and `PermissionStatus`
  (`state`, `change` event) for `storage-access`, backed by the engine store;
  reject unsupported names with `TypeError` as the Permissions spec says.
  Handle the cross-frame observation: a store change in one same-origin or
  same-site frame fires `change` in the sibling observers.
- Fill `test_driver.set_permission({name: 'storage-access'}, state)` and
  `test_driver.set_storage_access(origin, embedding_origin, blocked)` in the
  harness page driver and the frame driver, and make `test_driver.bless` give
  transient activation through the existing `click` path. A denied permission
  rejects `requestStorageAccess()` with `NotAllowedError` even with a gesture.
- Implement the grant rules: top-level and same-site frames resolve without a
  gesture when the platform's policy allows it; cross-site needs a gesture or
  a `granted` permission; a sandboxed frame needs
  `allow-storage-access-by-user-activation` (`DOMTokenList.supports` must list
  the `sandbox` tokens); a non-fully-active document rejects with
  `InvalidStateError`; an insecure context resolves `false` for
  `hasStorageAccess`.
- Gate: `requestStorageAccess.sub.https.window.js`,
  `requestStorageAccess-same-site-iframe.sub.https.window.js`,
  `requestStorageAccess-cross-site-iframe.sub.https.window.js`,
  `requestStorageAccess-nested-*.sub.https.window.js`,
  `requestStorageAccess-ABA.sub.https.window.js`,
  `requestStorageAccess-non-fully-active.sub.https.window.js`,
  `requestStorageAccess-sandboxed-iframe-*.sub.https.window.js` and
  `storage-access-permission.sub.https.window.js`.

## Phase 3: cookie partitioning and request enforcement

- Move the cookie jar to a partitioned model in `zip-net`: an unpartitioned
  jar for the first-party context, a partitioned jar keyed by the top-level
  site and embedded origin for third-party documents, and an explicit
  same-site rule. A third-party document without storage access reads and
  writes only the partitioned jar and gets no unpartitioned cookie; a grant
  switches its document cookie, fetch and frame requests to the unpartitioned
  jar.
- Carry the document storage access state through every request the page
  starts: `document.cookie`, `fetch`/XHR (including `credentials: 'include'`),
  frame navigation and subresource requests. A worker's script load uses the
  document's state; the worker's own `fetch` never inherits it; a worker
  created before the grant never gains it.
- Add `Sec-Fetch-Storage-Access` (`none`, `inactive`, `active`) to the request
  metadata for credentialed cross-site requests, and read
  `Activate-Storage-Access` on responses: `load` grants the frame, `retry`
  with an `allowed-origin` value (or `*`) retries the request once in the
  active state, including redirect hops, and is a no-op otherwise.
- Make the WebSocket handshake send the unpartitioned cookies only when the
  document has access, through `/echo-cookie` in the harness.
- Gate: `storageAccess.testdriver.sub.html`,
  `requestStorageAccess-cross-origin-fetch.sub.https.window.js`,
  `requestStorageAccess-cross-site-fetch.sub.https.window.js`,
  `requestStorageAccess-cross-origin-iframe-navigation*.sub.https.window.js`,
  `requestStorageAccess-cross-site-sibling-iframes.sub.https.window.js`,
  `requestStorageAccess-dedicated-worker.sub.https.window.js`,
  `requestStorageAccess-service-worker.sub.https.tentative.window.js`,
  `requestStorageAccess-shared-worker.sub.https.tentative.window.js`,
  `requestStorageAccess-web-socket.sub.https.window.js` and
  `storage-access-headers.tentative.https.sub.window.js`.

## Phase 4: non-cookie storage and `StorageAccessHandle`

- Add the origin-keyed first-party web storage in the engine: `localStorage`
  and `sessionStorage` shared by same-origin frames of a page, a `storage`
  event across them, and a partitioned view for third-party contexts so the
  handle's unpartitioned store is observably different from
  `window.localStorage`.
- Implement `requestStorageAccess({all: true})` and `{cookies: true}` to
  create the `StorageAccessHandle`, with `localStorage`, `sessionStorage` and
  `hasUnpartitionedCookieAccess` first. Then add each handle member only when
  its case is the gate: `indexedDB` (needs an `IDBFactory` surface),
  `navigator.locks` (extend `locks.rs`), `caches` (`CacheStorage` over the
  service-worker cache), `navigator.storage.estimate` and `getDirectory`,
  blob URL storage, `BroadcastChannel` and `SharedWorker` handle factories.
- Gate: `storage-access-beyond-cookies.none`, `.cookies`, `.localStorage`,
  `.sessionStorage`, then `.indexedDB`, `.locks`, `.caches`, `.estimate`,
  `.getDirectory`, `.blobStorage`, `.thirdPartyBlobStorage`, `.BroadcastChannel`,
  `.SharedWorker`, `.BlobURLDedicatedWorker`, `.BlobURLSharedWorker`. Each
  remaining API stays a fail line that names the missing API and owning area.

## Phase 5: recorded tail and completion

- Every one of the 42 expectation lines either passes or carries a fail or
  skip line whose reason names the missing behavior or owning area. A timeout
  with no message is not an acceptable final line. For files that depend on
  broader areas (service workers, WebSocket, IndexedDB, file system access,
  storage manager), decide per case whether the missing surface belongs to
  this plan or to the owning area's plan, and record that in the expectation
  line.
- Regenerate the full baseline with `tests/tools/run-longtail.sh
  storage-access-api`, compare with `--complete`, and update the
  `storage-access-api/` page, the global table in
  [`conformance/README.md`](../conformance/README.md) when the whole score
  moves, and the expectation file from that run. State the counts in the task
  report.
- Update the invariants in `zip-js/AGENTS.md`, `zip-net/AGENTS.md` and
  `tests/tools/wpt-harness/AGENTS.md`: top-level site and document context,
  cookie partition rule, the permission store and test driver commands, the
  storage access header state machine, and the handle.
- Confirm the fast suites (`url/`, html5lib) and the `cookies/` area have no
  regression from the cookie jar change, and that no upstream case was edited.

## Work order

| Step | Gate (run before and after) | Expectation |
|---|---|---|
| 0. Fresh baseline | full `storage-access` run, compare | real counts, `.sub.window.js` decision recorded, harness smoke checks pass |
| 1. Document context + core API | `idlharness`, `hasStorageAccess*` | `Document` methods exist, correct top-level/same-site/third-party booleans, `InvalidStateError` cases pass |
| 2. Permissions + driver + grant rules | `requestStorageAccess*` iframe, nested, ABA, non-fully-active, sandboxed, permission | grants resolve and reject per spec, permission `change` fires across frames |
| 3. Cookie partition + request fields | cross-origin/cross-site fetch and navigation, workers, WebSocket, headers | default blocked jar, grant-aware cookies, `Sec-Fetch-Storage-Access` and `Activate-Storage-Access` correct |
| 4. Non-cookie storage | `storage-access-beyond-cookies.*` one member family at a time | `StorageAccessHandle` exposes the unpartitioned first-party store |
| 5. Completion | full run + compare, record sync | 42 lines pass or carry an explained fail/skip |

Every step keeps the same ritual as the other areas: the filtered run before
the change is the failing test (§16), then the touched crate's checks
(`cargo fmt --check`, `cargo clippy -p <crate> --all-targets -- -D warnings`,
`cargo test` for the touched crate, `npm run build` in `zip-js/` when its
fragments change), a full `storage-access-api` run, and the expectation file
and record updated in the same change. The two fast suites stay green before
every commit.

## Risks

- **The one recorded file hides the work.** The area page counts only
  `storageAccess.testdriver.sub.html`; the 41 script tests are the real
  behavior. Do not treat the area page's 1-file row as the plan's size, and do
  not change the record scope to count `.window.js` files in this plan.
- **A permissive cookie jar makes cases pass vacuously.** Several helpers
  return early when a cross-site frame can read cookies. A test that "passes"
  because cookies are not blocked proves nothing; the partition rule must be
  real before trusting any green line.
- **A grant must reach every request path.** A fix that covers only
  `document.cookie` or only `fetch` leaves frame navigation, worker loads,
  WebSocket handshakes and redirects wrong. Route all of them through the same
  document state and request metadata.
- **The headers file is skipped and is the largest test.** 519 lines of
  `Sec-Fetch-Storage-Access` / `Activate-Storage-Access` cases are invisible
  until the `.sub.window.js` rule is resolved. Resolve it in phase 0.
- **Page API work can sprawl.** `StorageAccessHandle` names IndexedDB, Cache
  Storage, OPFS, StorageManager, Web Locks, SharedWorker and BroadcastChannel.
  Each belongs to a wider area; bound each step to the cases that ask for it
  and keep the rest as named expectation lines instead of widening the
  change.
- **Cross-area shared state.** The cookie jar change touches `cookies/`, and
  the origin-keyed storage change touches `webstorage/`, `IndexedDB/`,
  `web-locks/` and `service-workers/`. Check those areas for regressions when
  a shared helper changes.

## Done when

- `zip-conformance compare --complete` is green for `storage-access-api/`, and
  every one of its 42 lines either passes or carries a fail or skip line whose
  reason names the missing behavior or owning area.
- `docs/conformance/storage-access-api.md` and the whole-suite record are
  updated from the last run; no count is copied from memory.
- The touched `AGENTS.md` files state the storage-access invariants (top-level
  site, cookie partition, permission store, request fields, handle).
- `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets --
  -D warnings` and the two fast suites pass, and the `cookies/` area shows no
  regression.
- No upstream case was edited, and no expectation line lacks a reason.

## Not this plan

- Full IndexedDB, Cache Storage, OPFS, StorageManager and Web Locks
  implementations beyond the `StorageAccessHandle` cases that name them; each
  stays a named dependency until its own plan.
- Service worker, SharedWorker and WebSocket features beyond what the
  storage-access cases read from them.
- The `fedcm/` storage-access autogrant case and `html/anonymous-iframe/`
  storage-access cases; they belong to their own areas and only share the
  engine store.
- Any brick under `third-party/`: this suite needs a page, a frame, cookies,
  permissions, workers and a network stack, not a standalone parser or tree.
