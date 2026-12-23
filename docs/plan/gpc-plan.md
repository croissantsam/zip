# The gpc work plan

This plan brings the `gpc/` area from its recorded baseline to 100 % of the
in-scope test files at the pinned WPT revision. The test rules stay in §16
([`07-testing.md`](../07-testing.md)): the suite is the test, no upstream case
changes, and every count comes from a run. The engine boundary stays in
[`03-architecture.md`](../03-architecture.md): the page API is realm state in
`zip-js`, the GPC setting is page state in `zip-engine`, and the shell and
`zip-ffi` see nothing new.

## Status

Done. All three scored `gpc/` test files pass whole (5 files and 25 tests with
support files). `navigator.globalPrivacyControl` and
`WorkerNavigator.globalPrivacyControl` share one value per page, the engine
network sends `Sec-GPC: 1` when the value is `true`, and the harness fills the
testdriver `get_global_privacy_control` / `set_global_privacy_control`
commands. The support page also needed the standard `URLSearchParams.has(name,
value)` form in `zip-js/src/search_params.rs`, which raised the pass counts of
some `url/urlsearchparams-*` cases without changing their overall status. The
shell exposes no user setting.

## Where gpc stands

Taken from `tests/zip-expectations/wpt.gpc.expectations` and
`docs/conformance/gpc.md` at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753` on 2026-12-22:

- **3 scored `.html` test files: 0 pass, 3 fail, 0 skip, 3 remaining** (0.0 %
  of all remaining):
  - `gpc/global_privacy_control.testdriver.html`: `1 tests, 0 passed, 1
    failed`. It calls `test_driver.get_global_privacy_control()` and
    `test_driver.set_global_privacy_control(true|false)` and checks that each
    command resolves with `{gpc: <boolean>}` and that a read returns the last
    written value.
  - `gpc/navigator-globalPrivacyControl.https.html`: `0 tests`. It sets GPC to
    `true` then `false` with the testdriver, opens
    `support/navigator-globalPrivacyControl.html?gpc=<value>` with
    `window.open`, and merges the child window's tests with
    `fetch_tests_from_window`.
  - `gpc/sec-gpc.https.html`: `0 tests`. It sets GPC to `true` then `false`,
    opens `support/getGPC.py?gpc=<value>` with `window.open`, and merges the
    child window's tests with `fetch_tests_from_window`.
- **Two lines in the expectation file are not scored `.html` files** but must
  pass whole for a clean area:
  - `gpc/idlharness.any.js`: `19 tests, 17 passed, 2 failed`. It runs
    `idl_test(['gpc'], ['html'])` in a window and in a worker, and builds
    `Navigator` and `WorkerNavigator` with `navigator`. The 2 failures are the
    missing `GlobalPrivacyControl` mixin (`navigator.globalPrivacyControl`);
    Phase 0 records the exact messages.
  - `gpc/support/navigator-globalPrivacyControl.html`: `2 tests, 0 passed, 2
    failed`. It checks `navigator.globalPrivacyControl` in the child window
    and in its dedicated, shared and service workers. The URL parameter is the
    expected value (`?gpc=true` gives `true`).
- The IDL is `tests/wpt/interfaces/gpc.idl` (Global Privacy Control,
  `https://w3c.github.io/gpc/`):
  - `interface mixin GlobalPrivacyControl { readonly attribute boolean
    globalPrivacyControl; };`
  - `Navigator includes GlobalPrivacyControl;` and `WorkerNavigator includes
    GlobalPrivacyControl;`.
  - The attribute is a plain `readonly boolean` on both prototypes, no
    constructor and no method. It is a getter that reads one setting of the
    page, default `false`.
- The `support/getGPC.py` handler is the server side of the `Sec-GPC` signal.
  It reads `request.headers.get("sec-fetch-dest").decode("utf-8")` and
  `request.headers.get("sec-gpc") == b"1"`, and branches on the destination:
  - `document` or `iframe`: returns an HTML page that asserts the `Sec-GPC`
    value on its own document fetch, on a same-document `<img>` fetch, on an
    `<iframe>` document fetch, on a `<script src>` fetch, on a dedicated and a
    shared worker script fetch, and on a service worker script fetch. It then
    also loads itself as a script into the top document.
  - `image`: returns a 2x2 PNG when the header matches the query parameter,
    and `400` otherwise.
  - `script`: returns a script that asserts the header value.
  - `worker`, `sharedworker` or `serviceworker`: returns a script that runs
    `testharness.js`, asserts the header value and calls `done()`.
  - A missing `sec-fetch-dest` request header makes the handler throw before
    it writes anything (the server answers `500`), so every request path that
    reaches this handler must send `Sec-Fetch-Dest`.
- `gpc` runs through `tests/tools/run-longtail.sh` and
  `tests/tools/run-subdir.sh` (`tests/tools/longtail-areas.txt`, 20 second per
  file limit). `tests/tools/run-subdir.sh --list gpc` shows one scope,
  `gpc/`.

What the engine already has:

- Every page and frame realm has an `EventTarget` and a `Navigator` with a
  prototype chain; worker realms have `WorkerNavigator` in
  `zip-js/src/worker/js/surface.ts` (line 205) and the page realm defines
  `navigator` interface members in `zip-js/src/interfaces/` and feature
  modules such as `zip-js/src/netinfo.ts`, `zip-js/src/webhid.ts` or
  `zip-js/src/mixed.ts`.
- Dedicated workers (`zip-js/src/worker/`), shared workers (`SharedWorker`
  lookup and register in `zip-js/src/worker/`) and service worker
  registration with `active` / `installing` / `waiting` (`zip-js/src/sw/`,
  `src/sw/js/10-container.ts`) exist. `fetch_tests_from_worker` and
  `fetch_tests_from_window` come from the suite's own `testharness.js`.
- `window.open` exists in the engine (`zip-js/src/window/`, `WindowHost::open`)
  and the harness replaces `globalThis.open` for a relative URL with a hidden
  same-origin iframe whose `contentWindow` is returned
  (`tests/tools/wpt-harness/src/harness.js`, around line 300). A frame realm
  has its own `open` in the frame driver.
- The harness fills `test_driver_internal` commands in `harness.js` (`driver`,
  around line 1564) and in `src/runner/frame_driver.rs`. Today that list holds
  the cookie commands, `send_keys`, `click`, `action_sequence`,
  `set_permission`, `get_computed_role` and `get_computed_label`; there is no
  GPC command.
- The harness serves `.https.` files over its HTTPS listener, runs `*.py`
  handlers through `python3`, and serves `.headers` sidecars.
- The harness's loopback document and script loads set `Sec-Fetch-*` fields in
  `tests/tools/wpt-harness/src/http/fetch.rs` (`NAVIGATION_HEADERS`), and the
  engine's network layer builds `Sec-Fetch-*` metadata for page requests in
  `zip-engine/src/net/transfer.rs` (around line 255) and
  `zip-engine/src/net/frame.rs`.
- `zip-js` requests carry their own `headers` and `destination`
  (`zip-js/src/net/types.rs`, `Request`), and `zip-js` has host bridges for
  page-wide state under `zipHost` (`zip-js/src/host.rs`).

What the engine is missing:

- **No `GlobalPrivacyControl` mixin.** `navigator.globalPrivacyControl` and
  `WorkerNavigator.globalPrivacyControl` do not exist; `idlharness` fails on
  both.
- **No GPC state.** No realm, page or engine value holds the boolean, and no
  host bridge reads or writes it.
- **No `Sec-GPC` header.** No request path adds `Sec-GPC: 1`, and the
  harness's `testdriver` has no `get_global_privacy_control` /
  `set_global_privacy_control`.
- **Unverified browser bridges for this area.** Phase 0 confirms:
  - the hidden-iframe `window.open` returns a child window whose realm loads
    a real document, and `fetch_tests_from_window` receives its test results;
  - `new Worker`, `new SharedWorker` and `navigator.serviceWorker.register`
    work from that child window document, and `fetch_tests_from_worker`
    receives the worker, shared worker and service worker results;
  - which request path serves each `getGPC.py` destination (document, image,
    script, worker, shared worker, service worker) and whether each carries
    `Sec-Fetch-Dest`;
  - the GPC `support/getGPC.py` handler runs with this harness and sees a
    `sec-fetch-dest` header on the top-level document, the frame, the image,
    the script and each worker type.

## Decisions, before any code

1. **One page-wide GPC value, not a per-realm copy.** GPC is a user setting
   of the browser, and every realm of the page — top window, a child window
   opened by `window.open`, frames, dedicated and shared workers, and the
   service worker — must read the same value, and every request the page makes
   must carry the same `Sec-GPC`. Store the boolean once on the page state in
   `zip-engine`, expose it to a realm through the host bridge (`zipHost`), and
   let the realm, the worker realm and the request builder read that one
   value. Do not keep a JavaScript variable in the page realm that workers
   cannot see.
2. **Default `false`, and no new embedding API.** The engine has no browser
   settings object. The value starts `false`, a host sets it through the
   harness bridge for now, and no `zip-ffi` or shell API is added. A real user
   setting in the shell is a separate change and stays a gap.
3. **`Sec-GPC` is added by the network layer, never by page script.**
   `Sec-GPC` is a forbidden request header for page code. When GPC is on, the
   request builder adds `Sec-GPC: 1` to every request the page initiates:
   navigations, frames, images, scripts, `fetch` and `XMLHttpRequest`, worker
   and shared worker script loads, and the service worker script load. When
   GPC is off, the field is absent. Put the rule in one place per request path
   (`zip-engine` for page network requests, the harness's own loopback loader
   for the document/script/frame loads it serves), not in each test hook.
4. **Keep `Sec-Fetch-Dest` accurate.** The handler branches on
   `Sec-Fetch-Dest` and throws when it is missing. Record in Phase 0 whether
   each destination the `gpc/` cases use sends it (`document`, `iframe`,
   `image`, `script`, `worker`, `sharedworker`, `serviceworker`), and fix the
   sender where it is missing or wrong. That is a specification fix shared by
   other areas, not a GPC test workaround.
5. **Wire only the two testdriver commands the cases call.** Add
   `get_global_privacy_control` and `set_global_privacy_control` to the
   harness driver; each returns a promise settled on a later microtask with
   `{gpc: boolean}`, reads or writes the page GPC value through the host
   bridge, and rejects with `TypeError` when the value is not a boolean, as
   testdriver does. Do not invent other privacy commands.
6. **Model the IDL surface, not a test stub.** Add the `GlobalPrivacyControl`
   mixin to `Navigator.prototype` and `WorkerNavigator.prototype` in both the
   window realm and every worker realm: a read-only boolean getter with the
   descriptor shape the receiver pass expects (`Symbol.toStringTag` on the
   interface objects, getter `name` and `length`). Add the mixin name to
   `hide_interfaces`. Follow the feature-module contract in
   `zip-js/src/lib.rs` and `zip-js/agents/script-modules.md`; record the
   invariants in `zip-js/agents/gpc.md` and update
   `zip-js/agents/interfaces.md`.
7. **No brick and no dependency change.** No crate under `third-party/`,
   `zip-net`, `zip-ffi` or `zip-shell` is expected to change. A harness bridge
   change gets its own note in `tests/tools/wpt-harness/AGENTS.md`.
8. **Do not touch other areas' records.** `workers/`, `service-workers/`,
   `fetch/` and `dom/` share the worker realm, the service worker registry
   and the request builder. Use them as regression gates, and update an area's
   expectation file only from its own full run.

## Phase 0: a fresh baseline and prerequisite check

No behavior change. Only honest numbers and the first failure messages.

- Run `tests/tools/run-subdir.sh gpc` (or
  `cargo run -p zip-wpt-harness -- gpc --out target/wpt.gpc.results --timeout
  20 --details`), record wall time, and compare with
  `tests/zip-expectations/wpt.gpc.expectations --complete`.
- Capture with `--details` the first failure of each of the five files,
  including the two `idlharness` failures and whether the worker variant of
  `idlharness.any.js` runs.
- Confirm in the harness and realm code:
  - `window.open('support/navigator-globalPrivacyControl.html?gpc=true')`
    creates the hidden iframe, loads the document in a frame realm, and
    `fetch_tests_from_window(child)` receives the child's tests and its
    `done()`;
  - the child document starts `new Worker`, `new SharedWorker` and
    `navigator.serviceWorker.register`, and `fetch_tests_from_worker` gets
    one result from each;
  - `support/getGPC.py` runs through the Python handler path for each
    destination and sees the `sec-fetch-dest` and `sec-gpc` request headers it
    reads (serve it with `--serve` and `curl -i` first, then through the
    runner);
  - the page realm's `Navigator` and the worker realm's `WorkerNavigator`
    have their prototype chains and interface objects to attach the mixin to.
  Write down any missing bridge as a task in the phase that needs it or as a
  separate harness note. Do not add a stub that hides it.
- Gate: `zip-conformance compare --complete` is green on the baseline and the
  two fast suites (`url/`, html5lib) stay green.

## Phase 1: the GPC IDL attribute in `zip-js`

Add the page and worker attribute with the value from the host bridge:

- Add a feature module in `zip-js/src/` (TypeScript classes in the bundle,
  like `zip-js/src/netinfo.ts`) or extend the `navigator` binding module:
  - a `GlobalPrivacyControl` interface object in the realm with a read-only
    boolean getter `globalPrivacyControl` on its prototype;
  - `Navigator.prototype` gets that getter through the mixin, and
    `WorkerNavigator.prototype` gets the same getter in the worker realm;
  - the getter reads the host bridge query (for example
    `zipHost.__zipGlobalPrivacyControl()`) and returns `false` when the bridge
    is absent, so a page a harness runs without a host still has the
    attribute;
  - `Symbol.toStringTag`, constructor `name` and the getter `name`/`length`
    match what `idlharness` expects;
  - add the interface name to `hide_interfaces`.
- Register the bundle in `scripts/bundles.json`, then run `npm run build` and
  `npm run verify`.

Gate: `gpc/idlharness.any.js` passes whole (19/19, window and worker) and no
existing `Navigator`/`WorkerNavigator` IDL check regresses in `dom/` or
`workers/`.

## Phase 2: the page GPC state and host bridge in `zip-engine`

Add the one boolean and the bridge, no behavior from the network yet.

- Add a GPC flag to the page state in `zip-engine`, with a getter and setter
  on the page host that the realm host can call through `zipHost`
  (`__zipGlobalPrivacyControl`, `__zipSetGlobalPrivacyControl`), shared by
  every realm of the page: the top realm, child windows, frames and workers
  (dedicated, shared, service).
- Default `false`. A setter call updates the value before the next request is
  built; pending requests keep the value they were built with.
- Expose the page setter to the harness runner (one host call, not a public
  engine API). Do not add anything to `zip-ffi` or `zip-shell`.

Gate: a realm reads `false` by default and reads the value written through
the host bridge in the same realm, in a frame and in a worker. No expectation
file changes yet.

## Phase 3: the testdriver GPC commands in the harness

- In `tests/tools/wpt-harness/src/harness.js` (`driver`, around line 1564),
  add:
  - `driver.get_global_privacy_control = function () { ... }`: resolves on a
    later microtask with `{gpc: <current page value>}`;
  - `driver.set_global_privacy_control = function (gpc) { ... }`: turns a
    non-boolean into `true`/`false` as WebIDL does (or rejects with
    `TypeError` where the WebDriver conversion requires it — check against
    `testdriver.js` and the pinned case), writes the page value through the
    host bridge, and resolves with `{gpc: <written value>}`.
  - Both commands work when a frame document calls them, so mirror them in
    `src/runner/frame_driver.rs` if a `gpc/` case calls one there; today no
    `gpc/` case does.
- Document the new commands in `tests/tools/wpt-harness/AGENTS.md` next to
  the other `test_driver` bridges.

Gate: `gpc/global_privacy_control.testdriver.html` passes whole (1/1).

## Phase 4: `Sec-GPC` on every request path

- In `zip-engine/src/net/transfer.rs` (and the frame/script navigation path
  in `zip-engine/src/net/frame.rs`), when the page GPC value is `true`, add
  `Sec-GPC: 1` to the outgoing request headers; leave it absent when `false`.
  Do this where the request is built, once, for fetched resources from page
  script and from worker script.
- In the harness's own loopback loader for documents, frames, scripts and
  workers (`tests/tools/wpt-harness/src/http/` and `src/runner/resources.rs`,
  `src/scripts.rs`), add the same field from the page value, because the
  top-level document, a hidden-iframe popup document, a frame document, a
  `<script src>` and the worker script loads go through that path and not
  through the page's `fetch` bridge. Read the destination and the current
  page value from the same place the testdriver writes it.
- Confirm each destination the handler uses sends the `Sec-Fetch-Dest` value
  it branches on (`document`, `iframe`, `image`, `script`, `worker`,
  `sharedworker`, `serviceworker`), and fix the sender where it does not.
- Keep the rule in one helper per path (for example one function that takes
  the request and the page's GPC value), and state the invariant in
  `zip-engine/AGENTS.md` and `tests/tools/wpt-harness/AGENTS.md`.

Gate: `gpc/sec-gpc.https.html` passes whole, including its image, script,
frame, dedicated worker, shared worker and service worker checks, and it
passes again after the second loop sets GPC to `false` (the header is
absent).

## Phase 5: the child window, workers and the navigator value together

- Confirm the child window opened by `window.open` reads the page value that
  the testdriver wrote before `window.open`: `navigator.globalPrivacyControl`
  in the window document and in its dedicated, shared and service workers
  matches `?gpc=<value>`, and the parent receives every result through
  `fetch_tests_from_window` and `fetch_tests_from_worker`.
- Fix any worker or service worker realm that keeps its own copy of the
  value rather than reading the page state, and any worker script load that
  bypasses the `Sec-GPC` hook.
- Fix only the bridge that breaks the path; record a new harness bridge in
  `tests/tools/wpt-harness/AGENTS.md`.

Gate: `gpc/navigator-globalPrivacyControl.https.html` and
`gpc/support/navigator-globalPrivacyControl.html` pass whole, and
`gpc/sec-gpc.https.html` stays passing.

## Phase 6: record and completion

- After the full `gpc` run, the area has **3 pass, 0 fail, 0 skip, 0
  remaining** (100 %), and `idlharness.any.js` and the support page pass
  whole. Remove the `fail` lines from
  `tests/zip-expectations/wpt.gpc.expectations` (all five).
- Regenerate `docs/conformance/gpc.md` from the fresh run with
  `tests/tools/conformance-pages.py`, and update the global table in
  `docs/conformance/README.md` only if the whole-suite score moves (take the
  numbers from the run).
- Add `zip-js/agents/gpc.md`, add the area to `zip-js/agents/interfaces.md`
  and `zip-js/agents/script-modules.md`, and update `zip-engine/AGENTS.md`
  (or its local topic file) for the page GPC value and the `Sec-GPC` request
  header.
- Record the real limits in `docs/conformance/gaps.md`: GPC has no user
  setting in the shell or embedding API and defaults to `false`; the only
  writer today is the harness testdriver bridge; no `Save-Data` or other
  privacy signal is added.
- Run `cargo fmt --all -- --check`,
  `cargo clippy --workspace --all-targets -- -D warnings`, `npm run verify`
  in `zip-js/`, the `gpc` scope compare, the two fast suites (`url/` and
  html5lib), and the sibling regression scopes (`workers/`, `service-workers/`
  and `fetch/` compared on their own without changing their record).
- Gate: workspace checks green, fast suites green, `gpc` 100 %, and no
  upstream case edited.

## Work order

| Step | Gate (run before and after) | Expected gain |
|---|---|---|
| 0. Fresh baseline and prerequisites | `gpc` scope run `--details` and compare `--complete` | exact counts, first failures, missing bridges recorded |
| 1. IDL attribute in `zip-js` | `gpc/idlharness.any.js` | 19/19, window and worker |
| 2. Page GPC state and host bridge | realm read/write check in page, frame, worker | one shared boolean |
| 3. Testdriver GPC commands | `gpc/global_privacy_control.testdriver.html` | 1 scored file passes |
| 4. `Sec-GPC` on request paths | `gpc/sec-gpc.https.html` | 2 scored files pass, header on every destination |
| 5. Child window and workers | `gpc/navigator-globalPrivacyControl.https.html`, support page | 3 of 3 pass, 100 % |
| 6. Record sync and checks | whole `gpc` run, fast suites, workspace checks | 3 pass, 0 fail; gaps recorded |

Every step follows the same ritual as the other areas: the filtered run before
the change is the failing test (§16), then the touched crate's checks
(`cargo fmt --check`, `cargo clippy -p zip-js -p zip-engine --all-targets -- -D
warnings`, the `zip-js` TypeScript build and verify), the area compare, and
the expectation file and record updated in the same change. The two fast
suites stay green before every commit.

## Risks

- **A per-realm JavaScript copy.** A `let gpc = false` in the page realm
  passes the top-window getter and breaks the worker cases, shared worker and
  service worker realms, or the header check on the child document. Keep the
  value in the page state of `zip-engine` and read it from every realm.
- **A test-mode header shortcut.** Special-casing `getGPC.py` or the `gpc/`
  path in the harness would hide a missing request path and break the second
  loop iteration (GPC false must send no header). Add the field from the page
  value in the request builder.
- **Missing `Sec-Fetch-Dest`.** The handler throws when the field is absent,
  so a new destination silently becomes a `500`. Record the values each path
  sends in Phase 0 and fix the sender, not the handler.
- **Worker script header propagation.** A worker starts its script request
  before the worker realm exists. Read the page value at request time in the
  parent path, and do not rely on the worker's own realm to add the header.
- **`window.open` and `fetch_tests_from_window`.** The harness popup is a
  hidden iframe, not a real top-level window. If the popup document runs in
  the frame realm, the child's `navigator`, its workers and the parent's
  `fetch_tests_from_window` must all agree on the origin and the realm
  connection. Fix the bridge, do not change the support page.
- **Receiver descriptor shape.** The proximity and webhid passes showed that
  IDL accessor checks break when getters lose `name` and `length`. Re-run
  `idlharness.any.js` after every interface change, not only at the end.
- **Worker-area regressions.** Changing the worker realm, the service worker
  registry or the request builder touches `workers/`, `service-workers/` and
  `fetch/`. Run a sibling scope compare after Phase 4 and Phase 5 and never
  edit those areas' records from this plan.
- **Adding a shell setting.** A user-facing GPC toggle needs an embedding API
  and a shell control. The pinned cases need neither, so leave that to a
  separate plan and record the gap.

## Done when

- `zip-conformance compare --complete` is green for `gpc/` with all three
  scored `.html` files passing whole and `idlharness.any.js` and the support
  page whole; the area is **3 pass, 0 fail, 0 skip, 0 not run**.
- `docs/conformance/gpc.md` and the global table carry counts from the fresh
  run, and `tests/zip-expectations/wpt.gpc.expectations` matches (no `fail`
  line left for `gpc/`).
- `zip-js` and `zip-engine` topic files state the GPC attribute, the single
  page value and the `Sec-GPC` request rule; the harness `AGENTS.md` states
  the two new testdriver commands and the header addition;
  `docs/conformance/gaps.md` states the missing user setting.
- Workspace checks, the `zip-js` build and verify, the two fast suites and the
  sibling regression scopes pass, and no upstream case was edited.

## Not this plan

- A user-facing GPC setting: a `WindowHost`/page host API, a `zip-ffi`
  setting and a shell control. No pinned `gpc/` case needs them.
- Persistent storage of the setting across runs, and any other privacy signal
  (`DNT`, `Sec-GPC` on requests outside the page realm such as the shell's
  own fetches).
- The `webdriver/` GPC command endpoints: `wpt.gpc` uses only the harness
  testdriver bridge.
- Any brick under `third-party/`, `zip-ffi` or the shell.
- Service worker or shared worker behavior beyond what the pinned `gpc/`
  cases assert.

## Commands

```sh
tests/tools/run-subdir.sh --list gpc
tests/tools/run-subdir.sh gpc
cargo run -p zip-wpt-harness -- gpc --out target/wpt.gpc.results --timeout 20 --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.gpc.expectations \
  --results target/wpt.gpc.results --complete
(cd zip-js && npm run build && npm run verify)
tests/tools/conformance-pages.py
```
