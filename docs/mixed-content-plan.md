# The mixed-content work plan

This plan brings the `mixed-content/` area from its recorded baseline to 100 %
of its in-scope test files. The test rules stay in §16
([`07-testing.md`](07-testing.md)): the suite is the test, no upstream case
changes, and every count comes from a run. The engine boundary stays in
[`03-architecture.md`](03-architecture.md): mixed content is engine and realm
state, the shell sees nothing new, and no `zip-ffi` surface is needed.

## Where mixed-content stands

Taken from the record and the tree at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753` on 2026-12-17:

- `mixed-content/` holds **387 in-scope test files** in the record: **0 pass,
  0 fail, 387 skip**. Every one is a `skip` with `0 tests`, so the row says
  nothing about current behavior. The harness used for that baseline skipped
  `.https.` documents; the current harness runs them over the HTTPS listener
  with WPT certificates, subdomain hosts and `.headers` sidecars.
- `tests/zip-expectations/wpt.mixed-content.expectations` carries 391 outcome
  lines: the 387 record files, the two `.window.js` script tests
  (`csp.https.window.js`, `nested-iframes.window.js`), and two support files
  under `resources/` outside the record scope. The two script tests currently
  fail (1 failed and 2 timed out in `csp.https.window.js`; 2 timed out in
  `nested-iframes.window.js`).
- A full area run did not finish within 295 seconds while this plan was
  written. Treat the baseline as stale and measure the real run time first.

The tree in scope:

| Files | Part | What it covers |
|---:|---|---|
| 90 | `gen/top.http-rp/`, `gen/top.meta/` | top-level document with a CSP header sidecar or a `<meta http-equiv=Content-Security-Policy>`: 30 and 60 files |
| 90 | `gen/iframe-inherit.http-rp/`, `gen/iframe-inherit.meta/` | policy and secure context inherited by a same-origin iframe |
| 42 | `gen/iframe-data-inherit.http-rp/`, `gen/iframe-data-inherit.meta/` | inherited by a `data:` iframe |
| 90 | `gen/srcdoc-inherit.http-rp/`, `gen/srcdoc-inherit.meta/` | inherited by a `srcdoc` iframe |
| 38 | `gen/worker-classic.http-rp/`, `gen/worker-classic-data.http-rp/`, `gen/worker-classic-data.meta/`, `gen/worker-module.http-rp/`, `gen/worker-module-data.http-rp/`, `gen/worker-module-data.meta/` | classic and module dedicated workers, loaded from a URL or a `data:` URL |
| 30 | `gen/sharedworker-classic.http-rp/`, `gen/sharedworker-classic-data.http-rp/`, `gen/sharedworker-classic-data.meta/`, `gen/sharedworker-module.http-rp/`, `gen/sharedworker-module-data.http-rp/`, `gen/sharedworker-module-data.meta/` | classic and module shared workers, URL or `data:` URL |
| 5 | root files | three in record (`blob.https.sub.html`, `imageset.https.sub.html`, `sandboxed-worklet-and-worker.https.html`) and two `.window.js` script tests (`csp.https.window.js`, `nested-iframes.window.js`) |
| 4 | `tentative/autoupgrades/` | image, audio, video and CORS autoupgrades with `http://` URLs on the HTTPS port |

The generated cases use the `common/security-features` specification with
`delivery_key: "mixedContent"`. Each scenario sends one subresource from one
source context and checks the `stash` entry after the attempt:

1. put a key in the stash (`announceUrl`),
2. invoke the subresource (`testUrl`) with optional redirection,
3. take the key (`assertUrl`).

The value read back says `allowed` when the request reached the server,
`upgraded` when the request reached the server over `https`/`wss` via
`check-scheme`, and `blocked` when the key is still there. The subresources
are `img-tag`, `picture-tag`, `audio-tag`, `video-tag`, `object-tag`,
`link-css-tag`, `link-prefetch-tag`, `script-tag`,
`script-tag-dynamic-import`, `fetch`, `xhr`, `beacon`, `websocket`, classic
and module dedicated workers (with `import` and `import-data` variants),
classic and module shared workers (with the same variants), and the
animation, audio, layout and paint worklets (with `import-data` variants).
The generated tests come in two policy deliveries:

- `http-rp`: a `.headers` sidecar sends
  `Content-Security-Policy: block-all-mixed-content`, and worker scripts get
  the same header from `common/security-features/scope/worker.py`.
- `meta`: the test document carries
  `<meta http-equiv="Content-Security-Policy" content="block-all-mixed-content">`.

What the engine already has:

- `zip-net` is a real HTTP/1.1 client with TLS (`rustls`), redirects and
  trusted roots; the harness trusts `tools/certs/cacert.pem` and serves both
  HTTP and HTTPS on loopback.
- `zip-js/src/csp.rs` parses CSP policies, recognizes
  `upgrade-insecure-requests`, and inherits policies into child documents
  (`__zipCSPInherit`). `zip-js/src/frame.rs` and `zip-js/src/connection.rs`
  upgrade insecure image and frame URLs when that flag or a matching meta tag
  is present.
- `zip-net` and `zip-js` have referrer-policy plumbing that the
  `common/security-features` helpers already exercise for the
  `referrer-policy/` area.
- The harness serves `.https.` documents, maps `web-platform.test` and its
  subdomains to loopback, substitutes `{{...}}` placeholders in `.sub.`
  resources, serves `.headers` sidecars, runs the Python handlers and their
  `stash`, and provides `get_host_info()` with HTTP and HTTPS origins.
- Dedicated workers, shared workers, worklets (`paintWorklet`,
  `layoutWorklet`, `animationWorklet`, `audioWorklet`), `postMessage`, `fetch`,
  XHR, image loading and basic media elements exist in the realm at some
  level.

What the probes show is missing:

- **No mixed-content algorithm.** No crate checks whether a source is a
  secure context, classifies a target as blockable or optionally-blockable,
  or blocks/upgrades a request. `isSecureContext` does not exist. CSP
  `block-all-mixed-content` is not parsed as a directive, only
  `upgrade-insecure-requests` is recognized. No request path consults a mixed
  content policy.
- **No complete secure-context or CSP inheritance model.** Frames, `srcdoc`,
  `data:` documents, workers, shared workers and worklets need a secure
  context state, the parent CSP list and the parent secure-context bit.
  A sandboxed frame from an HTTPS page must still be a secure context
  (`sandboxed-worklet-and-worker.https.html` asserts this).
- **Subresource APIs are partial or stubbed.** `WebSocket` is a stub with no
  network connection. `navigator.sendBeacon` is absent. Dynamic `import()` of
  a module from a page is not routed through the module loader. Link prefetch
  and stylesheet loads need the mixed-content decision. `SharedWorker` and
  worklet module loading exist only in part, and module/data URL variants
  need checking against the scope handlers. Image decoding for the generated
  report needs canvas `drawImage`, `getImageData`, `clientWidth`,
  `clientHeight`, `naturalWidth` and `naturalHeight`; media elements need
  `loadeddata`/`error` and `duration` for the tentative autoupgrades.
- **Top-level cases need popups, sandbox CSP and blob URLs.** `blob` uses
  `window.open`, `postMessage` and `Window.close`; `csp` needs `sandbox
  allow-scripts allow-popups` to block mixed fetches, iframes and popups;
  `nested-iframes` needs a `data:` child frame, `postMessage` and fetch;
  `imageset` needs resource timing entries and image loading.
- **The harness Python subset and redirect/stash flow need a smoke gate.**
  `security-features/subresource/subresource.py` redirects with `check-scheme`
  and stash actions, and the generated cases depend on every handler writing
  the headers and body the test expects. Fix handler gaps only as the gates
  expose them.

## Decisions, before any code

1. **One mixed-content implementation, in the engine and realm, not in a
   brick.** The suite drives a page realm, frames, workers and network
   requests, so it cannot be tested without the engine. Scheme and
   trustworthy-origin rules and the upgrade/block decision live in one helper:
   `is_secure_context`, `is_potentially_trustworthy` and a mixed-content
   request check in `zip-net`, called through the engine request path. The
   document and global state (source secure context, CSP directives, inherited
   policy) lives in `zip-js`. No second copy of the rules in test-only
   JavaScript.
2. **Every request carries its initiator and destination.** The engine's
   request path gets the source environment's secure-context flag, the source
   URL/origin, the request destination (`image`, `script`, `style`, `worker`,
   `worklet`, `fetch`, `xhr`, `beacon`, `websocket`, …) and the document CSP
   flags. The check runs before the request leaves and again on each redirect
   hop. Upgraded requests rewrite `http`→`https` and `ws`→`wss` while keeping
   the explicit port, as the WPT `*-http-downgrade` origins require.
3. **Classify by the spec, not by test name.** Optionally-blockable
   destinations (`img`, `picture`, `audio`, `video`, `source`, CSS
   background/font and similar) are upgraded by default and blocked when CSP
   `block-all-mixed-content` is present. Blockable destinations (`script`,
   `style`, `object`, `fetch`, `xhr`, `beacon`, `worker`, `sharedworker`,
   `worklet`, `websocket`, navigation and module imports) are blocked in a
   secure context. `upgrade-insecure-requests` upgrades all of them. Requests
   from a non-secure context are not mixed content.
4. **Secure context is inherited like CSP.** A window/frame/worker/worklet
   has a secure-context bit: `https:`/`wss:` and loopback are trustworthy;
   `about:blank`, `srcdoc`, `data:` and same-origin `blob:` inherit from the
   creator; a sandboxed opaque-origin frame keeps the secure-context bit of
   its creator. CSP policies are inherited into child documents and worker
   globals the way the spec and `csp.rs` already inherit them.
5. **Enable APIs by gated step, not all at once.** Each subresource family
   and source context has its own gate directory. If an API is missing, the
   step either implements the smallest needed surface or records a fail line
   that names the missing API and owning area. A timeout with no message is
   not an acceptable final line.
6. **HTTPS and cross-origin setup are shared infrastructure.** The harness
   already has the HTTPS listener and mixed-content topology. Do not bundle
   `upgrade-insecure-requests/`, `content-security-policy/`,
   `service-workers/` or global HTTPS enablement; check those areas only for
   regressions when a shared helper changes.

## Phase 0: a fresh baseline and harness smoke checks

No mixed-content behavior yet, only honest numbers and the harness facts the
run exposes.

- Regenerate the baseline with `tests/tools/baseline-areas.sh mixed-content`
  (`FORCE=1` on the first overwrite), run in the background with its log, and
  record the wall time. The stale `0 tests` skip lines for `.https.` files
  become real fail or pass outcomes. Update
  `wpt.mixed-content.expectations`, the `mixed-content/` row and the totals in
  [`conformance-status.md`](conformance-status.md) in the same change.
- Emit expectation lines only for the 389 test outcomes (387 record files plus
  the two `.window.js` script tests); do not carry the two `resources/` support
  skip lines, so the expectation file and the record agree.
- Smoke one handler and one generated file through the harness: serve a
  `gen/top.http-rp/opt-in/...` file over the HTTPS origin, check the
  `block-all-mixed-content` `.headers` sidecar, check that
  `common/security-features/resources/common.sub.js` sees `{{host}}`,
  `{{ports[https][0]}}` and `{{domains[www1]}}` filled in, and check that
  `xhr.py` stash put/purge/take and `subresource.py` redirects work.
- Check the run's per-file budget. A generated file declares up to 12
  scenarios, many of which currently time out on missing APIs; make sure the
  area run finishes in a predictable time before using it as a gate.

Gate: `zip-conformance compare --complete` is green on the fresh baseline,
`cargo run -p zip-conformance -- check` passes, and the two fast suites
(`url/`, html5lib) stay green.

## Phase 1: the mixed-content core, secure context and CSP directives

This is the central behavior change and the prerequisite for every generated
family.

- Add the trustworthy-origin and secure-context rules to `zip-net`: an origin
  is potentially trustworthy for `https:`, `wss:`, `http://localhost`,
  loopback addresses and inherited trustworthy opaque/blob sources as the
  mixed-content spec requires. Expose `is_secure_context` to the realm as the
  `isSecureContext` global on window, frame and worker globals.
- Add the mixed-content request check: given source secure context, source
  URL, target URL and destination, return `allow`, `upgrade` or `block`.
  Apply the default auto-upgrade of optionally-blockable mixed content, the
  CSP `block-all-mixed-content` block rule, and `upgrade-insecure-requests`
  for all destinations. Call it on the initial request and on every redirect
  hop; preserve explicit ports on upgrade.
- Parse `block-all-mixed-content` in `zip-js/src/csp.rs` as a real directive
  and store its effect on the document state. Also recognize it on worker
  responses (the `scope/worker.py` handler sends it as a `Content-Security-Policy`
  header) and on `srcdoc`/`data:`/iframe documents that inherit the parent CSP.
  Fix `frame.rs` and `connection.rs` to use the shared check instead of the
  current scheme string replacement and image-only meta scan.
- Add the document/global state the cases need: secure-context bit, inherited
  CSP list, and inheritance for `about:blank`, `srcdoc`, `data:`/`blob:` and
  sandboxed frames (secure bit from creator; CSP inherited as the spec says).
- Pass initiator and destination through every request the realm and engine
  start — fetch, XHR, script loads, dynamic import, image/picture, media,
  object, stylesheet/prefetch links, beacon, workers, shared workers,
  worklets and WebSockets — so no path can bypass the check. A path that does
  not use the check gets an expectation line, not a silent pass.
- Gate by directory, run before and after:
  `gen/top.http-rp/opt-in/` and `gen/top.meta/opt-in/` first, then the
  non-opt-in variants. Expect `fetch`, `xhr` and simple `script-tag` files to
  move first.

## Phase 2: the generated subresource families

Each family is a small step with its own gate and a before/after run. The
test URL goes through the shared check from phase 1; what remains is the API
that sends it and reports the server response.

### 2a. Top-level fetch-like and script subresources

- `fetch`, `xhr`, `script-tag`, `script-tag-dynamic-import`: wire the check
  through the fetch/XHR client and the script/module loader; make script load
  failures fire `error` and `TypeError` rejections as the helper expects;
  ensure cross-origin requests to `www1.web-platform.test` with the test port
  pass CORS and reach the handler.
- `beacon`: add `navigator.sendBeacon` with a real network request through
  the shared check, returning `true` on queue and `false` on blocked or
  rejected request.
- `websocket`: replace the stub with a real `ws:`/`wss:` client path (or a
  minimal upgrade handshake for the stash responder) behind the shared
  check, so `same-wss` and `same-https` pass and `ws:*` downgrades block.
- Gate: `gen/top.http-rp/opt-in/{fetch,xhr,script-tag,script-tag-dynamic-import,beacon,websocket}.https.html`
  and the matching `top.meta` files.

### 2b. Element subresources that report through the server

- `img-tag`, `picture-tag`: finish the image load path for HTTPS/HTTP ports,
  the CORS `crossOrigin` mode, and the BMP pixel report (`canvas.drawImage`,
  `getImageData`, `clientWidth`, `clientHeight`, `naturalWidth`,
  `naturalHeight`). The `occ` handlers encode the request headers in a BMP
  image; the test decodes them from pixels.
- `link-css-tag`, `link-prefetch-tag`, `object-tag`: ensure each element
  starts its request through the shared check, fires the load/error event the
  helper waits for, and does not double-fetch.
- `audio-tag`, `video-tag`: load the handler response with load/error events;
  for the generated cases only the stash outcome matters, while the tentative
  autoupgrades also check `duration`.
- Gate: each subresource directory across all source contexts in `gen/`.

### 2c. Worker and shared-worker subresources

- Classic and module dedicated workers, classic and module shared workers:
  load the `scope/worker.py` script, parse the worker response CSP header,
  inherit the creator's secure context and CSP, route worker `fetch`,
  `importScripts` and module imports through the shared check, and return the
  `bindEvents2` message/error promise the helper expects.
- `worker-import`, `worker-import-data`, `sharedworker-import`,
  `sharedworker-import-data`: support the data-URL worker script and the
  module static import URL (`static-import.py`) with the mixed-content check
  applied to the import target.
- Gate: `gen/worker-classic.http-rp/`, `gen/worker-module.http-rp/`,
  `gen/worker-classic-data.http-rp/`, `gen/worker-module-data.http-rp/` and
  the `sharedworker-*` equivalents, then their `.meta` variants where
  present.

### 2d. Worklet subresources

- `worklet-animation`, `worklet-audio`, `worklet-layout`, `worklet-paint` and
  the `-import-data` variants: route `addModule` through the shared check for
  both the module URL and its imports, reject with `AbortError` on blocked
  requests, and accept HTTPS, `data:` and same-origin `blob:` modules.
- Check the existing worklet implementations in `style.rs` and the audio
  module against the `scope/worker.py` handler; add only the missing import
  and response-header handling.
- Gate: the `worklet-*` files in every `gen/` source context, then
  `sandboxed-worklet-and-worker.https.html`.

## Phase 3: source contexts and inheritance

This phase covers the source-context dimension of the generated matrix once
the subresource families work at the top level.

- **`iframe-inherit` and `srcdoc-inherit`** (`http-rp` and `meta`, 90 + 90
  files): frame documents inherit the top document's CSP directives and secure
  context; `document.py`'s `/common/security-features/scope/document.py`
  frames load correctly; `iframe.contentWindow.postMessage` and the message
  event source check work; `document.write` and `close` for the
  `iframe-blank` path work if a case uses them.
- **`iframe-data-inherit`** (42 files): `data:text/html` frames created by
  `invokeFromIframe` parse, inherit CSP and secure context, and communicate
  over `postMessage`.
- **Worker source contexts** (`worker-classic`, `worker-module`,
  `sharedworker-classic`, `sharedworker-module`, and the `-data` variants):
  the worker's environment settings object inherits the creator's secure
  context and CSP; the worker global has `isSecureContext` and the correct
  `location.protocol`; data-URL worker creation and `importScripts` are
  subject to the same check.
- **Redirect scenarios:** `keep-scheme`, `swap-scheme`, `downgrade`,
  `keep-origin`, `swap-origin` in `subresource.py`. Check that stash state is
  purged after an allowed request, not after a blocked one, and that the
  `check-scheme` action reports `upgraded` only when the request arrives over
  HTTPS/WSS. Fix redirect handling in the harness or client only where the
  cases show a defect.
- Gate: one directory per family, run before and after:
  `gen/iframe-inherit.http-rp`, `gen/iframe-inherit.meta`,
  `gen/iframe-data-inherit.http-rp`, `gen/iframe-data-inherit.meta`,
  `gen/srcdoc-inherit.http-rp`, `gen/srcdoc-inherit.meta`, and the four worker
  source-context families.

## Phase 4: the root files and tentative autoupgrades

These files need page features outside the generated matrix.

- **`nested-iframes.window.js`**: HTTPS top page loads the middle frame, the
  middle frame loads a `data:` child frame, the child fetches HTTP and HTTPS
  URLs and posts the results back up the frame chain. Needs frame + `data:`
  frame documents, `postMessage` with `source` checks, fetch, and mixed
  content blocking.
- **`csp.https.window.js`**: `sandbox allow-scripts allow-popups` blocks
  mixed fetches, iframes and popups. Needs CSP `sandbox` enforcement, the
  remote-context dispatcher scripts, and `window.open` popup pages (or a
  recorded skip/fail line naming the missing popup API).
- **`blob.https.sub.html`**: `window.open` of HTTP and HTTPS popup pages,
  `URL.createObjectURL(new Blob(...))`, blob origin trust rules, fetch and
  script load of a blob URL, `opener.postMessage` and `window.close`.
- **`imageset.https.sub.html`**: image and `srcset`/`picture` mixed-content
  upgrade rules plus resource timing entries (`performance.getEntriesByName`,
  `transferSize`) and preload helper checks.
- **`sandboxed-worklet-and-worker.https.html`**: sandboxed `srcdoc` and
  `data:` frames in HTTPS stay secure contexts, have opaque origin `"null"`,
  block HTTP worklet modules and worker fetch/importScripts while allowing
  HTTPS, `data:` and same-origin blob modules.
- **`tentative/autoupgrades/`** (4 files): auto-upgrade of HTTP image, audio
  and video URLs whose port is the HTTPS port; needs image dimensions,
  audio/video `canplaythrough` and `duration`, CORS mode, and `pipe=` header
  handling on the harness server.
- Gate: each root file before and after; for any missing page API, the final
  expectation line names the API and the owning area.

## Phase 5: recorded tail and completion

- After the phases, every one of the 387 in-scope files and the two
  `.window.js` outcomes either passes or carries a fail or skip line whose
  reason names the missing behavior or owning area. A timeout with no message
  is not an acceptable final line.
- Regenerate the full baseline with `baseline-areas.sh mixed-content`
  (`FORCE=1`), compare with `--complete`, and update the `mixed-content/` row,
  the totals and "The suites" text in
  [`conformance-status.md`](conformance-status.md) from that run. State the
  counts in the task report.
- Update the invariants in `zip-js/AGENTS.md`, `zip-net/AGENTS.md` and
  `tests/tools/wpt-harness/AGENTS.md`: secure-context and mixed-content rules,
  the CSP directives recognized, request check call sites, and the new harness
  support if any.
- Confirm the shared `common/security-features` helpers still pass the
  `referrer-policy/` compare, and that no upstream case was edited.

## Work order

| Step | Gate (run before and after) | Expectation |
|---|---|---|
| 0. Fresh baseline | full `mixed-content` run, compare | real counts, 0 support skip lines, harness smoke checks pass |
| 1. Core check + secure context + CSP | `gen/top.http-rp/opt-in/`, `gen/top.meta/opt-in/` | fetch/xhr/script top-level scenarios pass; block, upgrade and allow all correct |
| 2a. Fetch-like and script APIs | top-level fetch/xhr/script/dynamic-import/beacon/websocket files | each family reaches the server through the shared check |
| 2b. Element subresources | `img-tag`, `picture-tag`, `audio-tag`, `video-tag`, `object-tag`, `link-*` top-level files | element requests and reports work |
| 2c. Workers and shared workers | worker and sharedworker `gen/` families | classic/module and data/import variants work |
| 2d. Worklets | worklet files plus `sandboxed-worklet-and-worker` | module and import checks work |
| 3. Source contexts | iframe/srcdoc/data/worker context families | inheritance and redirects agree with expectations |
| 4. Root files | 5 root files and 4 tentative autoupgrades | pass or fail line naming the missing API |
| 5. Completion | full run + compare, record sync | 100 % of in-scope files pass or carry an explained fail/skip |

Every step keeps the same ritual as the other areas: the filtered run before
the change is the failing test (§16), then the touched crate's checks
(`cargo fmt --check`, `cargo clippy -p <crate> --all-targets -- -D warnings`,
`cargo test` for the touched crate), a full `mixed-content` compare, and the
expectation file and record updated in the same change. The two fast suites
(`url/`, html5lib) stay green before every commit.

## Risks

- **The stale baseline hides the truth.** A line that reads `skip ... 0 tests`
  says nothing. Always regenerate before comparing a slice; `compare` tolerates
  unexpected passes, so only a fresh baseline shows the real count.
- **A check that lives in one loader is not done.** Every subresource loader
  and redirect hop must call the same check. A fix that covers only fetch and
  XHR will pass half of the generated files and leave workers, worklets,
  images and beacons wrong.
- **Ports are part of equality.** `*-http-downgrade` URLs use the HTTPS port
  with an HTTP scheme, and upgrades preserve the port. Rewriting to the default
  HTTPS port breaks those tests even when the scheme logic is right.
- **Secure context is not only a scheme test.** Sandboxed frames have opaque
  origins but stay secure contexts; `srcdoc`, `data:` and blob inherit from
  the creator; worker CSP arrives as a response header, not a document meta.
- **The run can be slow.** Hundreds of scenarios times out when APIs are
  missing. Keep per-file and per-area gates bounded, run the full area in the
  background, and record the run time.
- **Page API work can sprawl.** Image/canvas decode, media elements,
  WebSocket, popups, resource timing and `SharedWorker` each belong to a wider
  page surface. Bound each step to the cases that ask for it and keep the rest
  as named expectation lines instead of widening the change.
- **Shared helpers cross areas.** `common/security-features` also serves
  `referrer-policy/`, `content-security-policy/` and
  `upgrade-insecure-requests/`. A change to `subresource.py`, `worker.py` or
  `common.sub.js` behavior must be checked against the areas that use it.

## Done when

- `zip-conformance compare --complete` is green for `mixed-content/`, and
  every one of the 387 in-scope files and the two `.window.js` outcomes either
  passes or carries a fail or skip line whose reason names the missing
  behavior or owning area.
- `docs/conformance-status.md` carries the `mixed-content/` row and the
  explanation of what passes, with counts from the last run; no count is
  copied from memory.
- The touched `AGENTS.md` files state the mixed-content invariants (secure
  context, trustworthy origin, default upgrade, CSP directives, per-request
  initiator/destination, redirects).
- `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets --
  -D warnings` and the two fast suites pass.
- No upstream case was edited, and no expectation line lacks a reason.

## Not this plan

- The other `common/security-features` areas
  (`upgrade-insecure-requests/`, `content-security-policy/`,
  `referrer-policy/`): they share the helpers but own their own plans and
  baselines.
- Service-worker mixed content (`service-workers/`), background-fetch mixed
  content and worklet/CSP tests in other areas; only shared-helper
  regressions are checked here.
- Full canvas/font/media rendering beyond the pixel report and media events
  the mixed-content cases read.
- `window.open`/popups, resource timing, WebSocket and `SharedWorker` beyond
  the cases that name them; each stays a named dependency until its change.
- Full CSP implementation beyond mixed-content directives, `sandbox` and the
  existing source-list checks.
- Any brick under `third-party/`: this suite needs a page, a frame, workers and
  the network stack, not a standalone parser or tree.
