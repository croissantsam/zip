# The captured-mouse-events 100 % plan

This plan brings the `captured-mouse-events/` WPT area to 100 % of its test
files. The test rules stay in §16 ([`07-testing.md`](../07-testing.md)): the
suite is the test, no upstream case changes, and every count comes from a
fresh run. The engine boundary stays in
[`03-architecture.md`](../03-architecture.md): screen capture and captured
mouse coordinates are a host capability, so the page API lives in `zip-js`
and the host (the shell, or the headless harness for a suite run) provides the
captured surface and its mouse coordinates.

The work touches `zip-js` (the `CaptureController` and `CapturedMouseEvent`
interfaces, `oncapturedmousechange`, `setFocusBehavior`, the `CapturedMouseEventInit`
dictionary and the display-capture path of `navigator.mediaDevices`),
`tests/tools/wpt-harness` (a headless capture host and a driver for the manual
file), and the record (`tests/zip-expectations/`, `docs/conformance/`,
`docs/conformance/gaps.md`, local `AGENTS.md` files). No `zip-engine`,
`zip-ffi`, `zip-shell` or `third-party/` brick change is expected.

## Status

**Done on 2026-12-23** at pin `3d7a5a5ccb0373abe7072dab20be08072ac99753`.
The fresh `tests/tools/run-subdir.sh captured-mouse-events/` run reports **5
files, 5 pass, 0 fail, 0 skip; 34 tests, 34 passed**: the four `.html` test
files pass whole (the manual file through a headless display-capture hook and
its own 8 testharness assertions) and `idlharness.https.window.js` passes
18/18. The expectation file holds only its header; the area page reads **4
test files: 4 pass, 0 fail, 0 skip, 0 not run**, and the global table moves by
4 passing files (30,661 -> 30,665 pass whole, 27,797 -> 27,793 fail). The
headless pass proves the page API, the stream metadata path and coordinate
delivery, not a real screen capture. `screen-capture/capture-controller-event-target.https.window.js`
also passes (3/3) and its expectation line was removed; the rest of
`screen-capture/` stays as recorded.

Baseline recorded on 2026-12-23 at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753` from
`tests/tools/run-subdir.sh captured-mouse-events/`:

- Result lines: **5 files, 0 pass, 5 fail, 0 skip; 34 tests, 2 passed, 32
  failed, 0 timed out**:
  - `captured-mouse-events/capture-controller-oncapturedmousechange.https.html`:
    fail, 2 tests, 0 passed, 2 failed. First failure:
    `oncapturedmousechange is initially unset: CaptureController is not defined`.
  - `captured-mouse-events/captured-mouse-event-constructor-inherited.html`:
    fail, 2 tests, 0 passed, 2 failed. First failure:
    `type argument is passed to the Event's constructor: CapturedMouseEvent is not defined`.
  - `captured-mouse-events/captured-mouse-event-constructor.html`: fail, 4
    tests, 0 passed, 4 failed. First failure: `new CapturedMouseEvent()`
    throws `ReferenceError` instead of `TypeError`.
  - `captured-mouse-events/capturing-mouse-coordinates-manual.tentative.https.html`:
    fail, 8 tests, 0 passed, 8 failed. First failure:
    `Starting Screen Capture: assert_own_property: expected property "CaptureController" missing`.
  - `captured-mouse-events/idlharness.https.window.js`: fail, 18 tests, 2
    passed, 16 failed. First failure:
    `CaptureController interface: existence and properties of interface object: self does not have own property "CaptureController"`.
- `tests/zip-expectations/wpt.captured-mouse-events.expectations` holds those
  five `fail` lines and the compare is green.
- The recorded area page `docs/conformance/captured-mouse-events.md` says
  **4 test files: 0 pass, 4 fail, 0 skip, 0 not run**: the four `.html` files
  (three automated files plus the manual page). `idlharness.https.window.js`
  is a `.js` file and is not part of the file score.

## What 100 % means

- The four `.html` test files pass whole in the results: the three automated
  files and `capturing-mouse-coordinates-manual.tentative.https.html`. The
  area subfolder table then reads **4 pass, 0 fail, 0 skip**, the expectation
  file holds no line for them, and the recorded summary is **4 test files: 4
  pass** (the global table moves by 4 passing files; the numbers come from the
  fresh run).
- `idlharness.https.window.js` passes 18/18. It is a `.js` file, so it is not
  part of the file score, but it must be green.
- The manual file keeps its upstream content read-only. Its 8 assertions run
  in `testharness.js` and decide the outcome; the harness supplies only what
  a person and the operating system supply: a click on `#start_capture`, a
  display-capture stream returned by `getDisplayMedia({controller})`, and a
  stream of `capturedmousechange` events with surface coordinates. No page DOM
  edit, no forced result and no page-specific assertion bypass.
- **What a pass proves and what it does not.** A headless pass proves the page
  API: the two globals, the constructors and their validation, event target
  and event handler attribute behaviour, `getDisplayMedia` with a controller,
  `video.srcObject` with a stream firing `loadedmetadata`, and delivery of
  `capturedmousechange` coordinates (`-1`/`-1` outside, non-negative inside).
  It does not prove a real screen capture, an OS share prompt, a real mouse
  position on a monitor, or the Swift shell path. Those stay manual and are
  recorded in `docs/conformance/gaps.md`.

## Where captured-mouse-events stands

Present on 2026-12-23:

- Nothing of the API exists in `zip-js`: no `CaptureController`, no
  `CapturedMouseEvent`, no `setFocusBehavior`, no `oncapturedmousechange`, no
  display-capture `getDisplayMedia`.
- `navigator.mediaDevices` exists as a small surface in
  `zip-js/src/audio/core/helpers/streams.ts` (`getUserMedia`,
  `enumerateDevices`, `selectAudioOutput`), woken lazily by `audio.rs` when
  the page reads `navigator.mediaDevices`. `MediaStream` and `MediaStreamTrack`
  exist and are installed by the lazy Web Audio installer.
- `HTMLMediaElement` has a `srcObject` accessor in
  `zip-js/src/audio/core/helpers/media-element-b.ts`, built for the audio
  graph; the media element's `onloadedmetadata` handler exists in
  `zip-js/src/events/js/listeners/handlers.ts`. Whether setting `srcObject`
  to a video stream fires `loadedmetadata` today is to be checked in Phase 0.
- `zip-js` has the small-interface pattern (`src/device_posture.ts`,
  `src/eyedropper.ts`) and IDL-shape helpers (`__idlDefineInterface` in the
  audio helpers) that the idlharness cases check: prototype chain, constructor
  name and length, member names and lengths, enumerable/configurable
  attributes, brand checks and `Symbol.toStringTag`.
- `tests/tools/wpt-harness` has no driver for the manual file. Its generic
  manual skip matches `-manual.html` or `<meta name=flags content=...interact...>`;
  `capturing-mouse-coordinates-manual.tentative.https.html` matches neither,
  so it runs over the HTTPS listener and fails its 8 tests. Unlike the
  eyedropper manual pages, it carries `testharness.js` and is a scored file.
- `screen-capture/` also uses `CaptureController` (from `screen-capture.idl`);
  its `capture-controller-event-target.https.window.js`,
  `getdisplaymedia-capture-controller.https.window.js` and
  `idlharness.https.window.js` currently fail on the missing interface. The
  new interface will move some of them; `screen-capture/` is not the target of
  this plan and its record changes only where the fresh run moves it.

Missing:

- `CaptureController` and `CapturedMouseEvent` in `zip-js`, with the IDL shape
  the idlharness case expects and the validation the constructor case expects.
- `getDisplayMedia` in `navigator.mediaDevices` and the video `srcObject` /
  `loadedmetadata` path needed by the manual page.
- A headless capture host and a small explicit manual-page driver in
  `zip-wpt-harness` that supplies the click, the stream and the coordinate
  events.
- The record update for the 4 test files and the docs that own the new
  invariants.

## Decisions, before any code

1. **`CaptureController` and `CapturedMouseEvent` are page APIs in `zip-js`,
   built from the pinned tentative IDL.** Use
   `tests/wpt/interfaces/captured-mouse-events.tentative.idl` as the shape:
   - `CaptureController` is `[Exposed=Window, SecureContext] interface
     CaptureController : EventTarget` with `constructor()`,
     `undefined setFocusBehavior(CaptureStartFocusBehavior focusBehavior)` and
     `attribute EventHandler oncapturedmousechange`. It exists on window only
     in a secure context; the tests run over HTTPS.
   - `CapturedMouseEvent` is `[Exposed=Window] interface CapturedMouseEvent :
     Event` with `constructor(DOMString type, optional CapturedMouseEventInit
     eventInitDict = {})`, readonly `long surfaceX` and readonly `long
     surfaceY`.
   - `CapturedMouseEventInit : EventInit` has `long surfaceX = -1` and `long
     surfaceY = -1`. The constructor requires `type` (missing → `TypeError`,
     as the WebIDL constructor rule says), passes `bubbles`, `cancelable` and
     `composed` to the `Event` base, defaults both coordinates to `-1`, and
     throws `RangeError` when a coordinate is below `-1` or above
     `2147483647` (the pinned test checks `-5`, `maxLongValue + 1` and
     accepts `-1`, `0`, `+5` and `maxLongValue`). Brand checks, constructor
     `name`/`length` (`CapturedMouseEvent` length 1) and readonly accessors
     are part of the idlharness checks.
   - `CaptureStartFocusBehavior` accepts the three values of
     `screen-capture.idl` (`focus-capturing-application`,
     `focus-captured-surface`, `no-focus-change`); the tentative IDL lists
     only two and `captured-mouse-events`' idlharness does not inspect the
     enum's JS value, so the superset keeps both areas consistent.
     `setFocusBehavior` converts the argument as the enum conversion does and
     throws `TypeError` for an unknown string.
   - `oncapturedmousechange` is an event handler attribute: the getter is
     `null` until set and otherwise returns the assigned callable; the setter
     adds or removes a `capturedmousechange` listener on the controller and
     clears on a non-callable value (use the project's existing handler
     pattern, for example the one in `device_posture.ts` or the event handler
     helper, not a new mechanism).
2. **The interfaces install in the page and frame realms, secure contexts
   only for `CaptureController`.** Follow the existing realm install order
   (`src/lib.rs` + `src/realm/session.rs` + `src/realm/frames.rs`), bundle
   through `zip-js/scripts/bundles.json`, and run `npm run build` in
   `zip-js/` before any harness run. Do not change `zip-engine`, `zip-ffi` or
   `zip-shell` for the API.
3. **The manual file is driven by a headless capture host, not skipped and
   not weakened.** The page is a scored test file. The harness names this one
   file explicitly, the way `eyedropper/manual/` and the two virtual-keyboard
   pages are named, and supplies:
   - a trusted click on `#start_capture` through the existing activation path
     (the page's click listener resolves its start promise and disables the
     button; `getDisplayMedia` needs the user activation);
   - `getDisplayMedia({controller})` resolving to a synthetic `MediaStream`
     with a live video track and the passed `controller`; set up `video.srcObject`
     so the assignment fires `loadedmetadata` and the page's promise settles;
   - a repeated, bounded sequence of `CapturedMouseEvent('capturedmousechange',
     {surfaceX, surfaceY})` events dispatched on the controller covering the
     window corners, the centre, `(-1, -1)` outside and a non-negative point
     inside, using `window.outerWidth` / `window.outerHeight` coordinates.
     The seven promise tests run in order and each resolves on its own
     matching event, so cycling the sequence lets each one observe its target
     without reading or editing the page's assertions.
   Enable this headless capture path only for this driven file. Every other
   suite page keeps today's `getDisplayMedia` and `mediaDevices` behaviour,
   so `screen-capture/` cases do not silently change outcome unless the fresh
   run shows it.
4. **The `getDisplayMedia` and `srcObject` pieces are general page behaviour,
   not test-specific constants.** Add `getDisplayMedia` to the existing
   `MediaDevices` surface with WebIDL-shaped argument and dictionary handling
   (`DisplayMediaStreamOptions.controller`), returning the synthetic stream
   from the host when the headless capture host is enabled and a rejected
   promise with `NotSupportedError` otherwise (a browser with no capture
   source does not resolve a fake stream for ordinary pages). Make the video
   element's `srcObject` path fire `loadedmetadata` for a stream with a live
   video track, and keep the audio graph's existing `srcObject` behaviour.
   Confirm the exact shape in Phase 0 (the manual page only needs the stream,
   `video.srcObject`, `loadedmetadata`, and controller events).
5. **The page's own testharness assertions decide the file outcome.** The
   driver reads the normal testharness result (the realm's test report), not
   a custom PASS marker, and returns a normal `FileOutcome`: pass only when
   all 8 tests pass, fail with the first failed assertion otherwise, timeout
   or stalled promise as a failure inside the 20 s per-file limit. It never
   dispatches a result on the page's behalf, never edits the DOM and never
   edits the upstream file. Prove the pass is not vacuous in a scratch run:
   with the coordinate stream off or with only `(-1, -1)` events, the
   coordinate tests stay failed; with a wrong window size the corner tests
   fail.
6. **Window dimensions are honest.** The five coordinate tests require
   `max_distance (100) < Math.min(window.outerWidth, window.outerHeight) / 4`,
   so `outerWidth` and `outerHeight` must be at least 401. Phase 0 confirms
   what the realm reports today (the harness viewport is 1024×768) and either
   reuses the real outer dimensions or fixes the window metric generally; do
   not hardcode page-specific numbers. The coordinate events use the same
   `window.outerWidth` / `window.outerHeight` the page reads.
7. **The record changes only after the real run.** Expectation lines are
   removed only for files the fresh run reports as `pass`. Regenerate
   `docs/conformance/captured-mouse-events.md` (and any other page that moves,
   including `screen-capture.md` if the interface moves its files) with
   `tests/tools/conformance-pages.py` from the fresh results. Update the
   recorded summary (4 test files: 4 pass) and the global table in
   `docs/conformance/README.md` with the numbers from that run; never edit a
   number by hand.
8. **Honest limits stay written down.**
   - `docs/conformance/gaps.md`: the headless capture host is synthetic; no
     real screen capture, OS picker, monitor mouse coordinates or shell path
     is proven by the automated pass.
   - `zip-js/AGENTS.md` (or its topic file): the two interfaces, the secure
     context exposure, the constructor validation and the `MediaDevices`
     capture path.
   - `tests/tools/wpt-harness/AGENTS.md`: the one-file driver contract, its
     bound, its coordinate sequence and that the headless capture host is off
     for every other page.
   - `screen-capture/` is not claimed to reach 100 % here; its remaining
     failures (real `getDisplayMedia` options and tracks, permission-policy,
     etc.) keep their own record.

## Phase 0: fresh baseline and feasibility check

No behaviour change. Only honest numbers and the facts the phases depend on.

- Check `git status` and do not overwrite other agents' uncommitted work.
- Run `tests/tools/run-subdir.sh captured-mouse-events/` and record the result
  and compare lines; confirm the baseline above: 5 files, 0 pass, 34 tests,
  2 passed, 32 failed.
- Run the scope with `--details` (or inspect the detailed log) and list the 18
  idlharness test names and the 16 failures by interface; confirm that the two
  passing tests are the ones already satisfied by `Event`/`EventTarget`.
- Confirm the in-scope file count against the rule in
  `docs/conformance/README.md`: count the 5 `.html` files that carry
  `testharness.js`, explain why the record says 4, and decide the correction
  to apply in Phase 4 (summary line and global total).
- Read `zip-js/src/audio/core/helpers/media-element-b.ts`,
  `media-element-a.ts`, `streams.ts` and `audio.rs` for `srcObject`,
  `onloadedmetadata`, `MediaStream` and the lazy `mediaDevices` accessor;
  confirm whether a video stream with a live video track fires `loadedmetadata`
  today and what is missing.
- Confirm the window metrics in the harness realm (`window.outerWidth`,
  `window.outerHeight` in the 1024×768 viewport) and the existing trusted
  click path used by the eyedropper driver.
- Confirm the secure-context exposure rule for other interfaces in `zip-js`
  and the build commands (`npm run build` and any verify script in `zip-js/`).
- Run the `screen-capture/` scope once to record its baseline before the new
  interface can move it.
- Check the two fast suites (`url/`, html5lib). Gate: baseline recorded; the
  manual page, `srcObject` and window facts confirmed; fast suites green.

## Phase 1: `CaptureController` and `CapturedMouseEvent` in `zip-js`

- Add the module (for example `zip-js/src/captured_mouse.ts`, bundled in
  `scripts/bundles.json` beside the other API modules and installed from
  `src/lib.rs`, `src/realm/session.rs` and `src/realm/frames.rs`) with:
  - `CaptureController` as an `EventTarget` subclass exposed on window in
    secure contexts, constructor callable with no arguments, `setFocusBehavior`
    with enum conversion and unknown-value `TypeError`, `oncapturedmousechange`
    event handler attribute, correct `name`, `length`, prototype chain,
    brand checks and `Symbol.toStringTag`.
  - `CapturedMouseEvent` as an `Event` subclass exposed on window with the
    required `type` argument, `bubbles`/`cancelable`/`composed` forwarded to
    `Event`, `surfaceX`/`surfaceY` defaults `-1`, validation range
    `[-1, 2147483647]` with `RangeError` outside it, readonly accessors and
    the WebIDL shape idlharness checks.
  - `getDisplayMedia` on the existing `MediaDevices` object when the host
    provides a capture stream, and the `NotSupportedError` rejection
    otherwise; connect it to the headless capture host from Phase 2 through
    the existing host bridge, without adding a DOM type to the engine.
- Make `video.srcObject` with a live video-track stream fire `loadedmetadata`
  through the normal media path (fix the gap found in Phase 0 generally).
- Build with `npm run build` in `zip-js/` and run the scope.
- Gate:
  - `capture-controller-oncapturedmousechange.https.html` 2/2;
  - `captured-mouse-event-constructor.html` 4/4;
  - `captured-mouse-event-constructor-inherited.html` 2/2;
  - `idlharness.https.window.js` 18/18;
  - the `screen-capture/` scope result recorded; note every file that moved
    (for example `capture-controller-event-target.https.window.js`,
    `getdisplaymedia-capture-controller.https.window.js`,
    `screen-capture/idlharness.https.window.js`) so Phase 4 updates the record
    only from a fresh run;
  - `url/` and html5lib fast suites green.

## Phase 2: headless capture host and the manual-page driver

- In `tests/tools/wpt-harness`, add a headless capture host enabled only for
  `captured-mouse-events/capturing-mouse-coordinates-manual.tentative.https.html`:
  - a `getDisplayMedia` backend that resolves `{controller}` with a synthetic
    `MediaStream` carrying a live video track, and that is not reachable from
    any other suite page;
  - a trusted click on `#start_capture` through the existing activation path;
  - after the page starts capture, a bounded coordinate sequence of
    `CapturedMouseEvent('capturedmousechange', {surfaceX, surfaceY})`
    dispatched on the controller (four corners, centre, `(-1, -1)`, inside)
    using the page's window dimensions, repeated while tests wait, with a
    cycle bound and the 20 s file limit;
  - a normal `FileOutcome` from the page's testharness results (pass only
    when 8/8 pass; otherwise fail with the first failed assertion).
- Keep the generic manual skip and the `not a testharness test` skip for
  every other page; keep the driver path list explicit and documented in
  `tests/tools/wpt-harness/AGENTS.md`.
- Gate:
  - a scratch run with the coordinate stream disabled or with only `(-1, -1)`
    events leaves the coordinate tests failed (no vacuous pass);
  - a scratch run with the driver reports the manual file passing its own 8
    assertions; wall time and memory stay inside the limit;
  - the other four files stay green and no other harness area result line
    moves (spot-check `screen-capture/`).

## Phase 3: record, docs and completion

- Remove the fail lines for files the fresh run reports as `pass` from
  `tests/zip-expectations/wpt.captured-mouse-events.expectations`; expect the
  file to keep only its header when all four pass.
- Run the full `captured-mouse-events/` scope, regenerate
  `docs/conformance/captured-mouse-events.md` and any other moved area page
  with `tests/tools/conformance-pages.py`, and update the global table in
  `docs/conformance/README.md` with the numbers from that run. Apply the
  updated area summary and the moved `screen-capture/` results only from the
  run.
- Update the docs that own the invariants:
  - `docs/conformance/gaps.md`: the synthetic capture host limit and the
    `captured-mouse-events/` state.
  - `zip-js/AGENTS.md` (or its topic file): the two interfaces, secure
    context exposure, constructor validation, `getDisplayMedia` and
    `srcObject`/`loadedmetadata`.
  - `tests/tools/wpt-harness/AGENTS.md`: the one-file driver contract, its
    coordinate sequence and bounds, and that the headless capture host is off
    for every other page.
- Run the workspace checks: `cargo fmt --all -- --check`,
  `cargo clippy --workspace --all-targets -- -D warnings`,
  `cargo test --workspace`, the two fast suites (`url/`, html5lib), the
  `captured-mouse-events/` scope compare, the `screen-capture/` scope compare
  and `npm run build` (plus any verify script) in `zip-js/`. No `zip-ffi`
  ABI change is expected, so the C smoke test is only needed if the ABI
  changes.
- Gate: checks green, no upstream file edited, expectations, area pages,
  global table and gaps agree with the fresh run. Commit and push per the
  project git workflow, staging only this change.

## Phase 4 (manual, not scored): the real shell capture path

No new automation is proposed here. Once the Swift shell runs page scripts
during navigation, open the manual page by hand in `zip-shell/`, start a real
display capture, and check that the controller receives real coordinates and
`(-1, -1)` outside the captured surface. Record the result (or that it was
not run) in the task report and `gaps.md`; do not move the automated score
for it.

## Work order

| Step | Gate (run before and after) | Expected result |
|---|---|---|
| 0. Baseline and feasibility | `run-subdir.sh captured-mouse-events/` with details, fast suites, `screen-capture/` baseline | baseline recorded; in-scope count, `srcObject`/window facts confirmed |
| 1. Interfaces and display capture in `zip-js` | constructor, inherited, `oncapturedmousechange`, idlharness; `npm run build`; fast suites | 4 files green, idlharness 18/18; `screen-capture/` movement recorded |
| 2. Headless capture host and manual driver | manual file via scope run; scratch runs with no/wrong coordinates; other areas | manual file passes its own 8 assertions; wrong stream leaves it failed |
| 3. Record, docs and checks | full scope run, `conformance-pages.py`, workspace checks, fast suites | area page 4 pass/0 fail/0 skip, expectations empty, record and gaps updated |
| 4. Shell hand check | manual run once shell runs page scripts | real capture path verified or explicitly unverified |

Every step follows the same ritual as the other areas: the filtered run before
the change is the failing test (§16), then the touched crate's checks
(`npm run build`, `cargo fmt --check`, `cargo clippy -p zip-wpt-harness
--all-targets -- -D warnings`), the scope run, and the expectation file,
record and topic docs updated in the same change. The two fast suites stay
green before every commit.

## Risks

- **A vacuous pass from a hardcoded stream or result.** The driver must
  supply only the click, the stream and the coordinate events; the page's own
  testharness assertions must decide. Prove that a disabled or wrong
  coordinate stream fails the page and records a failure. Never mark the file
  passed from the driver or return coordinates derived from the page's test
  names.
- **`srcObject` and `loadedmetadata`.** The manual page awaits
  `video.onloadedmetadata` after assigning `srcObject`; if the audio graph's
  `srcObject` path never fires it for a video stream, the page hangs and the
  file times out. Fix the general media path in Phase 1, not with a
  page-specific timer.
- **Window dimensions.** The corner tests require
  `Math.min(window.outerWidth, window.outerHeight) / 4 > 100`. If the realm
  reports zero or small dimensions, the page's own `assert_less_than` fails
  before any coordinate event; confirm and fix the window metric generally in
  Phase 0/2.
- **Secure context and page scheme.** `CaptureController` is
  `[SecureContext]`; the manual page and the three automated files run over
  HTTPS (`https` in their names), so the interface must exist in secure page
  realms only. Do not expose it in insecure realms or in worker realms.
- **IDL shape drift.** idlharness checks constructor and member `length`,
  `name`, enumerable/configurable descriptors, inheritance and brand checks.
  Follow the existing small-interface pattern and the pinned IDL exactly; do
  not add extra members or omit `setFocusBehavior` from
  `CaptureController`.
- **`screen-capture/` expectations.** Adding `CaptureController` can turn
  recorded `screen-capture/` failures into passes or change their test counts;
  an unexpected pass is reported by the compare. Rerun that scope, record
  the new pass lines in its expectations and regenerate its page only from
  the fresh run. Do not widen this plan to the rest of `screen-capture/`.
- **Unrelated uncommitted work.** The workspace holds many uncommitted
  changes from other agents. Stage only the files of this plan's work.

## Done when

- A fresh `captured-mouse-events/` run reports all four `.html` test files
  passing whole (the manual file through its own 8 testharness assertions) and
  `idlharness.https.window.js` 18/18.
- `tests/zip-expectations/wpt.captured-mouse-events.expectations` has no
  fail line; `docs/conformance/captured-mouse-events.md` carries the numbers
  from the fresh run (4 test files: 4 pass, 0 fail, 0 skip), the global table
  matches, and any moved `screen-capture/` page and expectation line agree
  with its fresh run.
- The interface, secure-context and constructor-validation invariants are
  documented in the owning `zip-js` topic doc; the one-file driver contract,
  its coordinate sequence and bounds and the off-by-default capture host are
  in `tests/tools/wpt-harness/AGENTS.md`; `gaps.md` states what the headless
  pass proves and what it does not.
- Workspace checks, the two fast suites, the touched crate checks and the
  area compare pass, and no upstream file under `tests/wpt` was edited.

## Not this plan

- A real screen-capture implementation, an OS share picker, real monitor
  mouse coordinates, or the Swift shell integration.
- The rest of `screen-capture/` and the other `mediacapture-*` areas.
- `CaptureHandle`, `setCaptureHandleConfig`, pointer capture changes, or any
  new IDL beyond `captured-mouse-events.tentative.idl` and
  `screen-capture.idl`.
- Editing the manual upstream page or changing its event names.
- Any `zip-ffi` ABI change or any brick under `third-party/`.
