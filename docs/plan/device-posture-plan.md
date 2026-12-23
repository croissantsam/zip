# The device-posture 100 % continuation plan

This plan brings the `device-posture/` WPT area to 100 % at the pinned
revision. The test rules stay in §16 ([`07-testing.md`](../07-testing.md)):
the suite is the test, no upstream case changes, and every count comes from a
run. The engine boundary stays in
[`03-architecture.md`](../03-architecture.md): device posture is a host
capability, so the engine asks for the posture and the host (the headless
harness in a suite run) supplies it.

The work touches `zip-js` (the `DevicePosture` API and its page state), the
harness `tests/tools/wpt-harness` (the testdriver commands and the
`matchMedia` bridge), and the record (`tests/zip-expectations/`,
`docs/conformance/`, `docs/conformance/gaps.md`, local `AGENTS.md` files). No
`zip-engine` public API, `zip-ffi` ABI, `zip-shell` change or `third-party/`
brick is expected.

## Status

**Done on 2026-12-23** at pin `3d7a5a5ccb0373abe7072dab20be08072ac99753`.
The fresh run reports **5 files, 5 pass, 0 fail, 0 skip; 31 tests, 31
passed**: the four `.https.html` files and `idlharness.https.window.js`
(27/27). The expectation file holds only its header, the area page shows 4 of
4 test files passing, and the gap note lives in
`zip-js/agents/device-posture.md` (no real foldable source, only the
harness testdriver writes the posture).

The baseline of this plan, before the work, was:

From a fresh `cargo run -p zip-wpt-harness -- device-posture --out
target/wpt.device-posture.results --details --failures` run:

- **5 files, 0 pass, 5 fail, 0 skip; 31 tests: 14 passed, 17 failed, 0 timed
  out.**
- The area page ([`conformance/device-posture.md`](../conformance/device-posture.md))
  counts **4 test files: 0 pass, 4 fail**.
- `tests/zip-expectations/wpt.device-posture.expectations` has **5 fail
  lines** and matches the results file.

| File | Tests | First failure |
|---|---:|---|
| `device-posture-change-event.https.html` | 1 | `navigator.devicePosture` is `undefined` (`reading 'addEventListener'`) |
| `device-posture-clear.https.html` | 1 | `navigator.devicePosture` is `undefined` (`reading 'type'`) |
| `device-posture-event-listener.https.html` | 1 | `navigator.devicePosture` is `undefined` (`reading 'type'`) |
| `device-posture-media-queries.https.html` | 1 | `navigator.devicePosture` is `undefined` (`reading 'type'`) |
| `idlharness.https.window.js` | 27 (14 pass, 13 fail) | `self` has no own property `DevicePosture` |

The IDL is `tests/wpt/interfaces/device-posture.idl`:

- `[SecureContext, Exposed=(Window)] partial interface Navigator {
  [SameObject] readonly attribute DevicePosture devicePosture; };`
- `[SecureContext, Exposed=(Window)] interface DevicePosture : EventTarget {
  readonly attribute DevicePostureType type; attribute EventHandler onchange;
  };`
- `enum DevicePostureType { "continuous", "folded" };`

## Where device-posture stands

Present today:

- `zip-js` has an `EventTarget`/`Event` surface, `Navigator.prototype`, the
  `[SecureContext]` check pattern (`isSecureContext === true`, as in
  `eyedropper.ts`, `sensors.ts`, `badging.ts` and `audio_session.ts`), and
  one-instance-per-realm EventTarget interfaces to copy the shape from
  (`src/audio_session.ts`).
- The harness serves `.https.` files over its HTTPS listener, so the pages
  run in a secure context.
- The harness already owns `window.matchMedia`: it adds `matchMedia` when the
  bindings lack it (`src/harness.js`, around line 523), evaluates a small
  query subset, keeps `mediaQueryLists`, and exposes
  `windowState(globalThis).refreshMediaQueries` to re-evaluate them and fire
  `change` events. `set_display_features` calls that refresh.
- The harness driver (`src/harness.js`, `driver`, around line 1564) fills
  `testdriver.js` commands that the checkout's empty `testdriver-vendor.js`
  does not implement; `testdriver.js` already declares
  `set_device_posture(posture, context)` and `clear_device_posture(context)`.

Missing:

- No `DevicePosture` interface, no `navigator.devicePosture` getter, no
  `change` event and no `onchange` handler.
- No page posture value: `windowState` has no device posture, and the
  testdriver has no `set_device_posture` / `clear_device_posture` command.
- `matchMedia` does not evaluate `(device-posture: folded|continuous)`:
  `mediaMatches` treats an unknown parenthesized feature as true, and
  `refreshMediaQueryLists` runs only when display features change.
- The style layer's `mediaQueryMatches` in
  `zip-js/src/style/js/values/core/stylesheets.ts` also has no
  `device-posture` feature (not score-bearing for this area, see Decision 6).

## What 100 % means

- All four scored `.https.html` files pass whole in a fresh
  `device-posture/` run:
  - `device-posture-event-listener.https.html`: the initial type is
    `"continuous"`, `set_device_posture('folded')` fires `change` and the
    listener reads `"folded"`.
  - `device-posture-change-event.https.html`: `EventWatcher` sees three
    `change` events for `folded`, `continuous`, `folded`, and `type` matches
    after each command.
  - `device-posture-clear.https.html`: a set changes the type, then
    `clear_device_posture()` fires `change` and restores the original
    (`"continuous"` by default).
  - `device-posture-media-queries.https.html`:
    `matchMedia('(device-posture: continuous)').matches` is true first, then a
    `matchMedia('(device-posture: folded)')` list fires `change` with
    `matches === true` after `set_device_posture('folded')`.
- `idlharness.https.window.js` passes 27/27: the interface object, its
  EventTarget inheritance, the `type` attribute, the `onchange` attribute,
  `navigator.devicePosture` as `[SameObject]`, and `[SecureContext]` exposure.
- The subfolder table reads 4 pass, 0 fail, 0 skip, the expectation file
  holds only its header lines, and the compare with `--complete` is green.
- **What a pass proves and what it does not.** The harness supplies the
  posture, as WebDriver does in a real browser. A pass proves the API,
  SecureContext exposure, IDL shape, page state, event delivery and the media
  query change path. It does not prove a real foldable sensor, a host posture
  API, or the shell/`zip-ffi` surface, which do not exist yet.

## Decisions, before any code

1. **One posture value per page, default `"continuous"`, owned by page
   realm state.** Every realm of the page (top window and frames) reads the
   same value. Store it in the page's shared realm/window state so frames do
   not keep a second copy, and keep a host default (`"continuous"`) so
   `clear_device_posture()` restores the host posture, not the last set one.
   No public `zip-engine`, `zip-ffi` or `zip-shell` API is added; the
   testdriver is the only writer today.
2. **Model the IDL surface, not a stub.** Add a `zip-js` feature module
   (`src/device_posture.rs` + `src/device_posture.ts`, bundle entry in
   `scripts/bundles.json`), installed in page and frame realms only (never
   workers: `[Exposed=Window]`), after `sw::install` has created
   `Navigator.prototype`, before the receiver pass and `hide_interfaces`.
   Inside `src/device_posture.ts`:
   - when `isSecureContext !== true`, install nothing: no `DevicePosture`
     global and no `navigator.devicePosture`;
   - `DevicePosture` is an illegal-constructor `EventTarget` subclass with
     the right `name`, `length`, `prototype`, `Symbol.toStringTag` and
     prototype chain;
   - `type` is a read-only getter on `DevicePosture.prototype` with a brand
     check and the right getter `name`/`length`;
   - `onchange` is an event handler attribute (getter returns `null` or the
     function, setter adds/removes the listener; `name`/`length` correct);
   - `navigator.devicePosture` is a getter on `Navigator.prototype` that
     returns one `DevicePosture` object per realm (`[SameObject]`), with an
     illegal-invocation check for other receivers;
   - a type change fires one `Event("change")` at the `DevicePosture` object
     and does nothing when the new type equals the current type.
3. **Command timing follows the WebDriver round trip.** The harness
   `set_device_posture` and `clear_device_posture` commands run on a later
   microtask, as the other `driver` commands do: they update the page posture
   first, fire the `change` event (and refresh media query lists), then
   resolve. This lets the test register `EventWatcher` or
   `addEventListener` before awaiting the command, and `Promise.all` sees the
   event. Validate the posture argument: accept `"continuous"` and
   `"folded"`; reject anything else with `TypeError` (the cases only pass
   valid values).
4. **The harness stays the `matchMedia` owner for device posture.** Extend
   `mediaMatches` in `src/harness.js` to recognize
   `(device-posture: folded|continuous)` against the page posture, mark the
   feature as found (so the current unknown-feature fallback does not answer
   true), and call `refreshMediaQueryLists` when the posture changes. Keep
   the existing width/height, `prefers-`, `not`, and viewport-segments
   handling intact. `MediaQueryList.matches`, its `change` event (`matches`,
   `media`, `target`) and `{once: true}` listener removal already exist and
   are reused, not duplicated.
5. **Wire only the two testdriver commands the cases call.** Add
   `driver.set_device_posture` and `driver.clear_device_posture` in the
   harness `driver` bridge, backed by a window-state hook the
   `device_posture` module exposes (for example
   `windowState(globalThis).devicePostureSet`), so the page's
   `DevicePosture` object and `matchMedia` see the same value. No other
   testdriver command is invented. A frame driver copy is only needed if a
   `device-posture/` case calls one in a frame; none does today.
6. **Keep the style layer's media query matcher consistent.** The CSS
   `@media`/`<style media>` matcher in
   `zip-js/src/style/js/values/core/stylesheets.ts` should read the same page
   posture for `(device-posture: ...)`. No test file of this area checks CSS
   `@media`, so this is a small consistency change, not score-bearing; if it
   is deferred, record the gap in `docs/conformance/gaps.md`.
7. **No brick, dependency or C ABI change.** Nothing under `third-party/`,
   `zip-net` or `zip-ffi` is expected to change. The harness changes get
   their invariant note in `tests/tools/wpt-harness/AGENTS.md`; the new
   module gets a topic note in `zip-js/agents/`.
8. **Do not touch other areas' records.** `matchMedia` is shared by other
   areas (`viewport-segments`, CSS media queries, `forced-colors-mode`, etc.).
   Fixing the unknown-feature fallback can move those areas, so use their
   scoped runs as regression gates and do not edit their expectation files
   from this work.

## Phase 0: a fresh baseline and exact IDL failures

No behaviour change. Only honest numbers and the facts the phases depend on.

- Run `tests/tools/run-subdir.sh device-posture/` and record the result and
  compare lines; confirm 5 files, 0 pass, 5 fail and the first failures listed
  above.
- Run with `--details --failures` and list the exact 13 failing
  `idlharness` assertions so Phase 1 covers all of them (interface object,
  prototype, EventTarget chain, attributes, `[SameObject]`, `[SecureContext]`).
- Confirm that `navigator.devicePosture` and `DevicePosture` are absent in an
  `http` page and present only in a secure context after Phase 1.
- Confirm the harness `matchMedia` data flow: `mediaMatches` returns true for
  an unknown feature today, `refreshMediaQueries` is the only re-evaluation
  hook, and `set_display_features` is the only caller. Check whether any
  completed area depends on the current unknown-feature answer.
- Gate: baseline recorded; the two fast suites (`url/`, html5lib) are green.

## Phase 1: `DevicePosture` API and IDL in `zip-js`

Gate: `device-posture/idlharness.https.window.js` passes 27/27, and an
insecure page still sees neither `DevicePosture` nor `navigator.devicePosture`.

- Add `zip-js/src/device_posture.rs` and `zip-js/src/device_posture.ts`,
  register the module in `zip-js/src/lib.rs`, add the bundle entry in
  `zip-js/scripts/bundles.json`, and run the TypeScript build.
- Install the module after `crate::gpc::install` in `realm/session.rs` and
  `realm/frames.rs` only (not `worker/install.rs`), before
  `window::install_receivers` and `bindings::hide_interfaces`.
- Build the interfaces as in Decision 2, reading the posture from the
  page state hook (default `"continuous"`).
- Run the area `idlharness` file and fix the remaining assertions until
  27/27 pass; check that `dom/` and other `Navigator` IDL cases do not
  regress.

## Phase 2: posture state, change event and testdriver commands

Gate: `device-posture-event-listener.https.html`,
`device-posture-change-event.https.html` and
`device-posture-clear.https.html` pass whole.

- Add the page posture state and the `windowState` hook exposed by the
  module: `get` returns the current value, `set` changes it and fires one
  `change` event when the value changes, `clear` restores the host default
  (`"continuous"`). Keep one value per page, shared by its frames.
- In `tests/tools/wpt-harness/src/harness.js` (`driver`), add:
  - `driver.set_device_posture = function (posture, _context) { ... }`:
    validate the enum, then on a later microtask write the posture through
    the hook and resolve;
  - `driver.clear_device_posture = function (_context) { ... }`: on a later
    microtask clear the posture through the hook and resolve.
  Make sure the event fires in that same task before the promise resolves, so
  a listener registered before the await sees it.
- Verify a same-value set does not fire `change`, and that `clear` after a
  set to `folded` fires `change` and returns `"continuous"`.
- Document the two commands and the posture invariant in
  `tests/tools/wpt-harness/AGENTS.md`.

## Phase 3: `matchMedia('(device-posture: ...)')`

Gate: `device-posture-media-queries.https.html` passes whole, and the
`viewport-segments/` scope plus the CSS media-query subset do not regress.

- In `tests/tools/wpt-harness/src/harness.js`, extend `mediaMatches` to read
  the page posture and evaluate `(device-posture: folded|continuous)`
  (marking the feature as found), keeping the existing width/height,
  `prefers-`, `not` and viewport-segments rules.
- Refresh the media query lists when the posture changes (the set/clear
  hook calls `refreshMediaQueries`), so a list created before the command
  fires `change` with its new `matches`.
- Check the initial `(device-posture: continuous)` match is true, the
  `(device-posture: folded)` list starts false, and a set to `folded` turns
  it true and fires exactly one `change`.
- If Decision 6 is done, add the same feature to
  `zip-js/src/style/js/values/core/stylesheets.ts`; otherwise record the gap.

## Phase 4: record, docs, validation and commit

- With all five files passing, reduce
  `tests/zip-expectations/wpt.device-posture.expectations` to the header
  lines (`suite`, `revision`), as `wpt.badging.expectations` does. Run
  `cargo run -p zip-conformance -- check`.
- Run the full area and compare:

  ```sh
  cargo run -p zip-wpt-harness -- device-posture --out target/wpt.device-posture.results --details --failures
  cargo run -p zip-conformance -- compare \
    --expectations tests/zip-expectations/wpt.device-posture.expectations \
    --results target/wpt.device-posture.results --complete
  ```

- Regenerate `docs/conformance/device-posture.md` and the global table in
  `docs/conformance/README.md` with `tests/tools/conformance-pages.py` from
  that run. Expect the area page to move from 0 of 4 to **4 of 4 test
  files**, with the subfolder table 4 pass, 0 fail, 0 skip.
- Update the docs that own the invariants:
  - `docs/conformance/gaps.md`: no real foldable posture source, no
    host/browser setting, no `zip-ffi`/shell surface, no viewport-segment
    geometry from posture; the default is `"continuous"` and only the
    testdriver changes it. Record whether CSS `@media (device-posture)`
    follows the same value.
  - `zip-js/agents/`: add a `device-posture.md` topic note and mention the
    module in `interfaces.md` and `script-modules.md` (bundle, install order,
    secure-context gate, one object per realm, page-wide value).
  - `tests/tools/wpt-harness/AGENTS.md`: the testdriver commands, the
    microtask timing, and the `matchMedia` device-posture feature.
  - `docs/viewport-plan.md`: the line that names `device-posture/` as an
    area with its own result can point to this plan/page.
- Validation: `cd zip-js && npm run verify`;
  `cargo fmt --all -- --check`;
  `cargo clippy --workspace --all-targets -- -D warnings`;
  `cargo test --workspace`; the two fast suites (`url/`, html5lib); the full
  `device-posture/` compare; and the regression gates for the harness
  `matchMedia` change (`viewport-segments/` and the CSS media-query subset).
- Commit only the files of this change with a Conventional Commit
  (`feat(device-posture): ...`) and push the branch. The working tree
  currently holds unrelated modified `docs/conformance/*.md` files on
  `agent/beacon-100`; do not stage them.

## Work order

| Step | Gate (run before and after) | Expected result |
|---|---|---|
| 0. Baseline and IDL failures | `run-subdir.sh device-posture/`, fast suites | baseline and the 13 IDL failures recorded |
| 1. API and IDL | `device-posture/idlharness.https.window.js`, insecure-context check | 27/27 pass; no global in HTTP |
| 2. State, event, testdriver | event-listener, change-event, clear files | 3 files pass |
| 3. `matchMedia` feature | media-queries file, viewport-segments and CSS media subsets | 1 file passes; no other area moves |
| 4. Record and validation | full area + compare, regenerated pages, workspace checks | 4 of 4 scored files pass, expectations empty, docs updated |

Every step follows the same ritual as the other areas: the filtered run
before the change is the failing test (§16), then the touched crate checks
(`cargo fmt --check`, `cargo clippy -p zip-js --all-targets -- -D warnings`
and the same for `zip-wpt-harness`, plus `npm run verify` in `zip-js/`), the
scope run, and the expectation file, record and topic docs updated in the same
change. The two fast suites stay green before every commit.

## Risks

- **Event ordering.** The cases register an `EventWatcher` or listener before
  awaiting the testdriver command. Resolving the command synchronously or
  before dispatching `change` makes the watcher miss the event and turns the
  file red. Keep the command on a later microtask and dispatch the event
  inside it before resolving.
- **Default posture.** Three cases assert the initial type is
  `"continuous"`, and `clear` must restore that host default, not the
  previously set value. Keep the host default separate from the current
  value.
- **Secure context leakage.** `[SecureContext]` requires no `DevicePosture`
  global and no `navigator.devicePosture` on an insecure origin. Gate the
  whole module on `isSecureContext === true`; the IDL harness only runs over
  HTTPS, so test the HTTP absence explicitly.
- **`matchMedia` regression.** Today `mediaMatches` answers true for an
  unknown parenthesized feature when the query has no `not` or `prefers-`.
  Adding device-posture parsing can change other areas that use `matchMedia`.
  Keep the fallback behaviour unchanged for other features, and run
  `viewport-segments/` and the CSS media-query subset as gates.
- **Two sources of posture truth.** The testdriver hook, the
  `DevicePosture` object and `matchMedia` must read the same page value, and
  frames must not keep a private copy. Use one page state with one update
  path.
- **No host posture.** The shell and `zip-ffi` expose no foldable posture
  and the harness has no display-feature model tied to posture. Do not invent
  a sensor or fake geometry; record the gap and keep the value testdriver-
  driven.
- **Unrelated uncommitted work.** The workspace is on `agent/beacon-100`
  with many modified `docs/conformance/*.md` files. Stage only the files of
  this plan's work.

## Done when

- A fresh `device-posture/` run reports the four `.https.html` files passing
  whole and `idlharness.https.window.js` at 27/27, with 0 fail and 0 skip.
- `tests/zip-expectations/wpt.device-posture.expectations` holds only its
  header lines; `docs/conformance/device-posture.md` and the global table are
  regenerated from the run and show 4 of 4 test files passing.
- The new `zip-js` module invariants, the harness testdriver and `matchMedia`
  rules, and the honest limits are written in the owning docs; no upstream
  file under `tests/wpt` was edited.
- Workspace checks, `zip-js` verify, the two fast suites, the touched crate
  checks, the area compare and the `matchMedia` regression gates pass.

## Not this plan

- A real foldable-device posture source, host setting, `zip-ffi` ABI or Swift
  shell UI; those need a host capability that does not exist yet.
- Display-feature geometry from posture, `env(viewport-segment-*)` changes,
  or `viewport-segments/` work; that area already passes and is only a
  regression gate.
- Worker exposure of `DevicePosture`, new IDL beyond
  `tests/wpt/interfaces/device-posture.idl`, or other sensor APIs.
- Any brick under `third-party/` or any change to `zip-net`.
