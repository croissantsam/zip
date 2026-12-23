# The Input Device Capabilities work plan

Status: done on 2026-12-23 at pin `3d7a5a5ccb0373abe7072dab20be08072ac99753`.
Both document files and the IDL script pass (2 pass, 0 fail, 0 skip; 28 tests),
the expectation file has no `fail` lines and the record pages come from the
run. The fixed input-source answers and the harness-driven frame input are
recorded in [`conformance/gaps.md`](../conformance/gaps.md) and the `zip-js`
and `zip-wpt-harness` topic files.

The baseline was recorded at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753` on 2026-12-22.

This plan brings the `input-device-capabilities/` area from its recorded
baseline to 100 % of its two in-scope test files. The test rules stay in §16
([`07-testing.md`](../07-testing.md)): the suite is the test, no upstream case
changes, and every count comes from a run. The engine boundary stays in
[`03-architecture.md`](../03-architecture.md): `InputDeviceCapabilities`,
`UIEvent.sourceCapabilities`, frame focus navigation and cross-frame input
live in `zip-js` and in `tests/tools/wpt-harness`; the shell and `zip-ffi` see
nothing new.

## Where input-device-capabilities stands

Taken from the record at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753` on 2026-12-22:

- `input-device-capabilities/` holds **2 in-scope document files**: **0 pass,
  2 fail, 0 skip, 0 not run** (0.0 % of all remaining).
- The expectation file
  `tests/zip-expectations/wpt.input-device-capabilities.expectations` has
  three `fail` lines:
  - `input-device-capabilities/idlharness.window.js`
    (`22 tests, 9 passed, 13 failed, 0 timed out, 0.1s`);
  - `input-device-capabilities/sourcecapabilities-drag-and-drop.tentative.html`
    (`4 tests, 0 passed, 0 failed, 4 timed out, 0.4s`);
  - `input-device-capabilities/sourcecapabilities-sequential-focus-navigation.tentative.html`
    (`2 tests, 0 passed, 2 failed, 0 timed out, 0.3s`).
- The area runs through `tests/tools/run-longtail.sh`
  (`tests/tools/longtail-areas.txt`, line 196) and
  `tests/tools/run-subdir.sh`.
- The spec is `https://wicg.github.io/input-device-capabilities/`
  (`META.yml`). The IDL in
  `tests/wpt/interfaces/input-device-capabilities.idl` is:
  - `[Exposed=Window] interface InputDeviceCapabilities` with
    `constructor(optional InputDeviceCapabilitiesInit deviceInitDict = {})`
    and readonly boolean attributes `firesTouchEvents` and
    `pointerMovementScrolls`;
  - `dictionary InputDeviceCapabilitiesInit` with boolean members
    `firesTouchEvents = false` and `pointerMovementScrolls = false`;
  - `partial interface UIEvent` with readonly nullable
    `InputDeviceCapabilities? sourceCapabilities`;
  - `partial dictionary UIEventInit` with nullable
    `sourceCapabilities = null`.
- `idlharness.window.js` checks the IDL over `['uievents', 'dom']` and adds
  the object `InputDeviceCapabilities: ["new InputDeviceCapabilities"]`. The
  13 failures are the missing interface object, constructor, prototype
  attributes, `UIEvent.sourceCapabilities` and the `UIEventInit` member.
- `sourcecapabilities-sequential-focus-navigation.tentative.html` has two
  promise tests (same-origin iframe and same-site cross-origin iframe). A
  parent page has `<input id="start">`; a child page has
  `<input id="child_input">`. `test_driver.Actions` presses Tab and
  Shift+Tab. The tests require:
  - a `keydown` in the parent document has a non-null
    `sourceCapabilities`;
  - the child `focus` event has a non-null `sourceCapabilities` whose
    prototype is the **child realm** `InputDeviceCapabilities.prototype` and
    whose `firesTouchEvents` is `false`;
  - Shift+Tab back to the parent gives the parent `focus` event a
    `sourceCapabilities` of the **parent realm** with `firesTouchEvents`
    `false`;
  - both documents read `e.sourceCapabilities` on keydown before focus moves,
    so each realm can cache its own wrapper first.
- `sourcecapabilities-drag-and-drop.tentative.html` has four promise tests
  (a parent-to-child and a child-to-parent drag, each on a same-origin and a
  same-site cross-origin iframe). Both frames hold a full-size `draggable`
  target. A pointer action moves over the child first, so its `mousemove`
  creates a wrapper in the child realm. The drag then starts in one frame and
  ends in the other. The tests require:
  - `dragstart`, `drag`, `dragend` in the source frame and `dragenter`,
    `dragover`, `dragleave`, `drop` in the frame under the pointer;
  - every checked event has a non-null `sourceCapabilities` with the
    prototype of the realm that **dispatches** the event;
  - `firesTouchEvents` is `false`;
  - `event.view` is `window` of the realm that dispatches the event.

What the engine already has:

- `zip-js/src/events/js/listeners/ui-events.ts` defines `UIEvent`,
  `FocusEvent`, `MouseEvent`, `WheelEvent`, `KeyboardEvent` and
  `CompositionEvent`. Each copies its init members into the event state and
  registers a getter on the prototype. `UIEvent` has `view` and `detail`, and
  `KeyboardEvent` has `key`, modifiers and the rest. The constructors
  validate the dictionary and throw `TypeError` on a missing type.
- `zip-js/src/events/js/listeners/event-classes.ts` defines
  `CREATE_EVENT`, where `DragEvent` is only an alias of `MouseEvent` with no
  `dataTransfer` member. There is no `DragEvent` interface object.
- `zip-js/src/events/js/listeners/state.ts` shares the event state and the
  listener table across page and frame realms through `Symbol.for` keys on the
  top window. An event created in one realm can therefore be read in another
  realm through the same state.
- `zip-js/src/interfaces/js/helpers/focus-helpers.ts` dispatches trusted
  `FocusEvent`s (`focus`, `blur`, `focusin`, `focusout`) from `setFocus` with
  no input source. `install-00.ts` already pushes a child focus to its frame
  element in the parent document (`setFocus` on `view.frameElement`) and keeps
  `framePreviousFocus`.
- `zip-js/src/interfaces/js/helpers/focus-order.ts` builds the sequential
  focus order of **one** document. `iframe` is naturally focusable, but
  focusing the frame element does not move focus into the frame document, and
  the order does not cross a frame boundary.
- `tests/tools/wpt-harness/src/harness.js` runs `test_driver.Actions` in the
  top realm. A key action creates a plain `HarnessEvent` on the top
  `document.activeElement`; Tab calls
  `windowState(globalThis).sequentialFocusNavigation(document, shift)`. A
  pointer action dispatches `MouseEvent`s and plain `Event` drag events in the
  top realm only. A pointer origin that is an `iframe` element targets the
  iframe **element in the parent**, not the child document. The drag state
  (`pointer.drag`) lives in one realm, so a drag cannot move between frames.
- The trust bridge `windowState(globalThis).trustEvent` marks a harness event
  as trusted in the realm that created it.

What the engine is missing:

- **No `InputDeviceCapabilities` interface** in any realm, no constructor, no
  dictionary conversion and no per-realm wrapper cache.
- **No `sourceCapabilities`** on `UIEvent.prototype`, in the event state or in
  the `UIEvent` constructor's `UIEventInit` conversion. The harness events do
  not carry an input source at all.
- **No input-source model.** A key, pointer, touch or wheel action has no
  `InputDeviceCapabilities` record shared by all events that the action
  produces, and a focus change started by an input does not inherit that
  record.
- **No frame-crossing focus navigation.** Tab and Shift+Tab stay in the top
  document, and a focus in a child frame is not entered from or returned to
  the parent sequence. Key events are sent to the top document's active
  element, not to the deep active element of the focused frame.
- **No frame-crossing drag simulation.** Pointer hit-testing has no frame
  step, a drag has no source realm separate from its current target realm,
  and `dragend` cannot return to the source realm.
- **No `DragEvent` interface** with `dataTransfer`, `view` and the `UIEvent`
  prototype chain, and harness drag events have no `view`.

## Decisions, before any code

1. **Model the IDL surface in `zip-js`, not a stub global.** Add
   `InputDeviceCapabilities` as an interface object with the constructor
   `new InputDeviceCapabilities(optional deviceInitDict = {})`, the prototype
   getters `firesTouchEvents` and `pointerMovementScrolls` (readonly,
   enumerable, configurable, as the other event attributes),
   `Symbol.toStringTag` `"InputDeviceCapabilities"`, the right
   `prototype.constructor`, `length` and `name`. Convert the dictionary with
   WebIDL semantics: missing, `undefined` or `null` init is `{}`; boolean
   members convert by truthiness and default to `false`. Add `DragEvent` as a
   `MouseEvent` subclass with the `DragEventInit` `dataTransfer` member, so
   drag events are real `UIEvent`s.
2. **Keep one capability record per input per page, and one wrapper per
   realm.** The flags `{firesTouchEvents, pointerMovementScrolls}` are an
   immutable canonical record shared across the page realms (the same
   `Symbol.for` pattern as the listener table on the top window). Each realm
   keeps its own `WeakMap` from canonical record to
   `InputDeviceCapabilities` wrapper, built with that realm's constructor, so
   `Object.getPrototypeOf(event.sourceCapabilities)` is the prototype of the
   realm whose event getter runs. `event.sourceCapabilities` returns the same
   wrapper on repeated reads in one realm, as the tests' "cached wrapper"
   comments expect. A script-created event with an explicit
   `sourceCapabilities` object returns **that object**, not a copy.
3. **Store the input source on the event state, not only on the JS object.**
   `UIEvent` state carries either an explicit `InputDeviceCapabilities` object
   (from the init dictionary) or a canonical capability record (from a trusted
   input). The `sourceCapabilities` getter returns `null` when neither is set,
   the explicit object when there is one, and the realm wrapper of the record
   otherwise. The getter is defined on `UIEvent.prototype` so `FocusEvent`,
   `MouseEvent`, `DragEvent`, `KeyboardEvent`, `WheelEvent` and
   `TouchEvent` inherit it.
4. **Accept any realm's `InputDeviceCapabilities` in an init dictionary.**
   `UIEventInit.sourceCapabilities` is nullable interface type: `null` or
   `undefined` gives `null`, an object with the shared interface brand is
   accepted across realms, and any other non-null value throws `TypeError`.
   Do not use `instanceof`, which fails for a cross-realm object.
5. **Name the input that causes each event.** Use one scoped "current input
   source" on the shared page state, set by the harness around one action and
   cleared after it (in a `finally`). Input events built by the harness in a
   realm get the canonical record of the action: keyboard and mouse have
   `firesTouchEvents: false, pointerMovementScrolls: false`; a touch action
   has `firesTouchEvents: true, pointerMovementScrolls: false`; a wheel scroll
   has `firesTouchEvents: false, pointerMovementScrolls: true`. Focus events
   that `setFocus` creates while the scoped source is set carry the same
   record, also when the focus moves from one frame realm to the other. A
   focus started by a page script with no input has `sourceCapabilities`
   `null`. These are fixed capability answers: the engine has no hardware
   input pipeline, and the two tests check only `firesTouchEvents: false` and a
   non-null object. Record the fixed answers in `zip-js/agents/events.md` and
   `docs/conformance/gaps.md`.
6. **Focus navigation crosses frames through the frame relationship already
   in the helpers.** When Tab reaches an `iframe`, focus enters the child
   document's first focusable in sequential order (and the reverse for
   Shift+Tab, leaving a child back to the parent at the position after the
   iframe). While a child element has focus, the parent's
   `document.activeElement` is the iframe element, as it already is for a
   child `focus()`. Both documents dispatch their own `focus`/`blur` events,
   each with the canonical record of the key that caused the move, so each
   realm materializes its own wrapper. Tab pressed while focus is in a child
   runs the sequential navigation from the child document; the harness key
   target is the deep active element reached through the
   `document.activeElement → iframe.contentDocument.activeElement` chain, not
   the iframe element in the parent.
7. **Make the harness pointer action realm-aware, not the engine.** The
   harness stands in for the browser input target. A pointer target that is an
   `iframe` element resolves to the frame document's element under the point
   (the deepest painted element, as `elementUnderPoint` does in the top
   document; no layout means the deepest painted element in document order or
   `body`). The harness keeps the **source realm** of a drag separate from the
   **realm under the pointer**: `dragstart`, `drag`, `dragend` and `dragleave`
   of the source go to the source realm; `dragenter`, `dragover`, `dragleave`
   and `drop` go to the realm under the pointer; release sends `drop` in that
   realm and then `dragend` in the source realm. Events are constructed in the
   realm that dispatches them with that realm's `MouseEvent`/`DragEvent` and
   `view: window`, so `prototype` and `view` are right on both sides of a
   frame boundary. Do not change the engine's event dispatch path to forward
   pointer events across frames; the engine has no layout or hit test.
8. **Reach the frame realm through the shared harness state, not through
   page-visible cross-origin DOM.** The harness may run in the top realm while
   the test uses a same-site cross-origin child. Resolve the child realm
   through the iframe's `contentWindow` and the shared
   `Symbol.for('zip.window.state')` / frame helper that already lets the
   harness build frame timers and mark trust. If a binding currently blocks
   that access for a remote origin, add a narrow internal harness bridge in
   `zip-js` (a non-enumerable symbol-keyed helper, not a relaxation of the
   origin check and not a DOM exposure).
9. **Keep all changes in `zip-js` and `tests/tools/wpt-harness`.** No change
   to `zip-engine`, `zip-ffi`, `zip-shell`, `zip-net` or a brick under
   `third-party/`. The events feature lives in the existing event listener
   modules (`ui-events.ts`, `event-classes.ts`, `state.ts`); the focus changes
   in the existing focus helpers; the input driving in `harness.js`. If the
   event code grows, split a new `events/js/listeners/input-device-
   capabilities.ts` module and register it in the existing events bundle,
   following `zip-js/agents/script-modules.md`.

## Phase 0: a fresh baseline

No behavior change. Only honest numbers and the first failure messages.

- Run `tests/tools/run-subdir.sh input-device-capabilities/` with the details
  option of the harness (`cargo run -p zip-wpt-harness --
  input-device-capabilities --out
  target/wpt.input-device-capabilities.results --timeout 20 --details`) and
  compare with the expectation file using `--complete`. Record wall time and
  worker count.
- Take the 13 failing assertion names of `idlharness.window.js`, the first
  failure of the sequential focus file (both promise tests), and the exact
  wait of each drag timeout. Confirm there why Tab currently fails without a
  timeout while the drag tests hang.
- Capture the baseline of the areas this plan can touch: the direct `focus/`
  scope, the `uievents/` scope (or the event constructor files), and the
  `html/editing/dnd` filter, before any harness change. Keep the diff of
  those results or expectations to compare in Phases 4 and 5.
- Gate: `zip-conformance compare --complete` is green on the baseline and the
  two fast suites (`url/`, html5lib) stay green.

## Phase 1: the IDL surface

- Add `InputDeviceCapabilities` (`constructor`, dictionary conversion,
  readonly getters, brand, `Symbol.toStringTag`) and install it as a global in
  page, frame and worker realms where the other event interfaces are
  installed. Add it, and `DragEvent` if it is new, to the interface list that
  `bindings/mod.rs` hides from `for...in` where those interfaces live.
- Add the partial `UIEvent` member: the `sourceCapabilities` getter on
  `UIEvent.prototype`, the `UIEventInit.sourceCapabilities` conversion in the
  `UIEvent` constructor (Decision 4), and the nullable state field.
- Add `DragEvent` as a `MouseEvent` subclass with the `dataTransfer` member
  and dictionary conversion, and replace the `CREATE_EVENT` alias with the
  class.
- Gate: `input-device-capabilities/idlharness.window.js` passes whole
  (22/22). Check that the `uievents/` event-interface and `idlharness` cases
  and the `dom/` `createEvent`/event tests do not regress.
- **Exit:** the IDL harness passes and every existing event constructor test
  stays green.

## Phase 2: the canonical record, the wrapper cache and `sourceCapabilities`

- Implement the canonical capability record and the per-realm wrapper
  `WeakMap` of Decision 2. Materialize a wrapper lazily on the first read of
  `event.sourceCapabilities` in a realm, and reuse it on later reads.
- Add the bridge that attaches a canonical record to a trusted event built
  in a realm (extend `trustEvent` or add a sibling helper that takes the two
  flags), and the scoped current-input source of Decision 5 that `setFocus`
  reads when it creates focus events. Clear the source in a `finally`.
- Make the `UIEvent` state distinguish an explicit init object, a canonical
  record and "none"; check that a `new UIEvent('x', {sourceCapabilities: null})`
  getter is `null`, a cross-realm init object comes back unchanged, and an
  invalid value throws `TypeError`.
- Gate: the IDL file stays green; the first assertion of the sequential focus
  test that depends on a parent `keydown` or a focus event gets a
  `sourceCapabilities` object; a frame-crossing read returns the frame's own
  prototype.
- **Exit:** any trusted event with an input source returns a per-realm
  wrapper, and untrusted events without init return `null`.

## Phase 3: input-carrying events and sequential focus across frames

- Extend the harness key action to build a real `KeyboardEvent` in the realm
  that owns the deep active element, with `key`, `view` and the keyboard
  capability record, and to run Tab/Shift+Tab navigation from that realm.
  Dispatch the key event to the deep active element reached through the
  frame chain (Decision 6). Keep the existing transient activation, active
  key target and text insertion behavior for same-realm keys.
- Teach `moveSequentialFocus` and the focus helpers to enter a child frame
  when an `iframe` becomes the focus target and to leave it for the parent
  in reverse order. Keep the existing bidirectional frame-element focus sync
  (`setFocus` on `view.frameElement`, `framePreviousFocus`) and make it carry
  the scoped input record into the receiving realm so the `focus`/`focusin`
  events there use that realm's wrapper.
- Ensure the child `keydown` listener sees `e.sourceCapabilities` for the
  Shift+Tab that moves focus back: the key event before the navigation targets
  the child's active element and carries the same record.
- Gate: `sourcecapabilities-sequential-focus-navigation.tentative.html`
  passes whole (2/2), including the same-site cross-origin iframe. Re-run the
  direct `focus/` scope and every `uievents/` focus or keyboard file touched
  by these helpers and compare with the Phase 0 baseline.
- **Exit:** the sequential focus file passes and the focus/event baselines do
  not gain a new failure.

## Phase 4: cross-frame drag and drop

- Make the harness pointer action resolve an iframe target into the frame
  document (Decision 7), and give every mouse, touch and drag event the
  canonical record and `view` of the realm that dispatches it. Construct
  drag events with the realm's `DragEvent` (fall back to `MouseEvent` only if
  the realm lacks it), with `dataTransfer` and `view: window`.
- Split the drag state into source realm, source target, current target realm
  and current target. Cross a frame boundary on `pointerMove`: send
  `dragleave` to the old realm, `dragenter` and `dragover` to the new realm,
  and on release send `drop` in the realm under the pointer and `dragend` in
  the source realm. Preserve the current same-realm order (`dragenter`,
  `dragover`, `drop`, `dragend`) and the `DataTransfer` object identity.
- Route the pointer move over the child before the drag so the child's
  `mousemove` event is dispatched in the child realm with a wrapper there
  (the test relies on that cached wrapper).
- Gate: `sourcecapabilities-drag-and-drop.tentative.html` passes whole
  (4/4), for both the same-origin and the same-site cross-origin iframe.
  Re-run the `html/editing/dnd` filter and the pointer/drag event cases and
  compare with the Phase 0 baseline.
- **Exit:** the drag file passes and existing drag and pointer results do not
  gain a new failure.

## Phase 5: convergence and record

- Run `tests/tools/run-subdir.sh input-device-capabilities/`; take the counts
  from the results file. Remove every passing line from
  `tests/zip-expectations/wpt.input-device-capabilities.expectations`, keeping
  only the header when all three files pass.
- Regenerate `docs/conformance/input-device-capabilities.md` with
  `tests/tools/conformance-pages.py` from the results file, and update the
  global table in `docs/conformance/README.md` when the whole score moves
  (two document files move it; take the numbers from the run).
- Update the owning topic files: `zip-js/agents/events.md` for the new
  interface, the state field, the canonical record and the per-realm wrapper;
  the `zip-js` frame/focus topic (or `window.md` / `frames.md`) for
  frame-crossing focus navigation; `tests/tools/wpt-harness/AGENTS.md` for the
  realm-aware pointer/key/drag actions and the deep active element; and
  `docs/conformance/gaps.md` for the fixed capability flags, the lack of real
  device input and the harness-driven input pipeline.
- Run `cargo fmt --all -- --check`,
  `cargo clippy --workspace --all-targets -- -D warnings`,
  `cargo test --workspace`, `npm run verify` in `zip-js/`, and the two fast
  suites (`url/`, html5lib). Confirm `tests/wpt` is unchanged. Do not commit
  another agent's uncommitted files; stage only this change.
- Commit and push with a Conventional Commits message.
- **Exit:** `input-device-capabilities/` is 2 pass, 0 fail, 0 skip; the page
  and the global table match the run; the touched focus, event and drag
  baselines stay at or above their Phase 0 state.

## Work order

| Step | Gate (run before and after) | Expected gain |
|---|---|---|
| 0. Fresh baseline | `input-device-capabilities/` run with `--details`, `focus/`, `uievents/`, `html/editing/dnd` baselines | exact counts and first failures recorded |
| 1. IDL surface | `idlharness.window.js`, `uievents/` IDL cases | 22/22 tests pass |
| 2. Record, wrapper cache, getter | first `sourceCapabilities` assertions, IDL file | per-realm wrapper and `null` defaults correct |
| 3. Input-carrying events and cross-frame focus | both sequential focus tests, `focus/`, `uievents/` | 2/2 tests pass, no focus regression |
| 4. Cross-frame drag | both drag tests, `html/editing/dnd` | 4/4 tests pass, no drag or pointer regression |
| 5. Record sync | whole area run, workspace checks, `zip-js` verify | 2 pass, 0 fail; gaps recorded |

Every step keeps the same ritual: the filtered run before the change is the
failing test (§16), then the touched crate's checks (`cargo fmt --check`,
`cargo clippy -p zip-js --all-targets -- -D warnings`, the `zip-js`
TypeScript build and verify), the filtered run after, and the expectation
file, the area page and the touched `AGENTS.md` updated in the same change.
The two fast suites stay green before every commit.

## Risks

- **Cross-realm identity is the core of the area.** A single cached JS
  wrapper on the canonical record would fail the tests the moment the parent
  reads a child event or the child reads a parent event. Keep the canonical
  record free of any realm's prototype and cache wrappers per realm only.
- **`instanceof` breaks the `UIEventInit` conversion across frames.**
  Accept an `InputDeviceCapabilities` by a shared brand, not by the global
  constructor of the caller's realm.
- **Frame access for a same-site cross-origin iframe.** The harness runs in
  the top realm and must drive a child of another origin. Find the existing
  internal frame path in Phase 0 before changing the harness, and prefer a
  narrow symbol-keyed bridge over weakening an origin check. Never expose
  child DOM to page script.
- **Sequential focus order changes can regress `focus/`, `html/` and
  `uievents/`.** The sequential navigation already handles shadow roots,
  focusgroups, inert and hidden elements. Add the frame step to the existing
  order instead of building a second order, and compare the `focus/` baseline
  after each change.
- **Cross-frame drag touches the shared action driver used by many `html/`
  cases.** Keep the same-realm event order and `DataTransfer` identity. Make
  the frame step conditional on an iframe hit, not a rewrite of every drag.
- **Key events on the iframe element versus the deep active element.** A
  same-realm key on a focused iframe currently goes to the iframe element;
  after this change it must go to the child document's active element. Check
  the existing `focus/` iframe cases and `html/` key handling for a change.
- **`view` is `null` on harness mouse events today.** Adding `view` to
  chained events could change a test that expects `null`. Set `view` only on
  events this plan's input pipeline builds, and compare the existing mouse
  and drag cases.
- **Build needs Node.js.** `zip-js/build.rs` runs `node scripts/build.mjs`;
  if the workspace was moved after a build, run `cargo clean -p zip-js`
  first, and if Node or `npm ci` is missing, use a branch CI job (`typescript`,
  `rust`).

## Done when

- `zip-conformance compare --complete` is green for
  `input-device-capabilities/` with both document files and the IDL script
  passing whole (2 pass, 0 fail, 0 skip on the area page; no `fail` lines in
  the expectation file).
- `tests/zip-expectations/wpt.input-device-capabilities.expectations` keeps
  its header with no `fail` lines, and
  `docs/conformance/input-device-capabilities.md` and the global table carry
  counts from the fresh run.
- `zip-js` invariants, `harness/AGENTS.md` and `docs/conformance/gaps.md`
  state the fixed capability flags, the per-realm wrapper, the lack of a real
  device input pipeline and the harness-driven focus and drag input.
- Workspace checks, the `zip-js` build and verify, the two fast suites, and
  the `focus/`, `uievents/` and `html/editing/dnd` baselines pass with no new
  failure, and no upstream case was edited.

## Not this plan

- Real input hardware, pointer event coalescing, prediction or a native
  input pipeline in `zip-engine`, `zip-ffi` or the Swift shell: the pinned
  area tests only the IDL, `firesTouchEvents`, realm identity, `view` and
  cross-frame focus and drag input. The fixed boolean answers stay a recorded
  gap.
- `pointerevents/`, `uievents/`, `focus/` and `html/editing/dnd` beyond
  preserving their current baselines. They keep their own plans, expectation
  files and record pages.
- Worker exposure: the IDL is `[Exposed=Window]`; do not add it to workers in
  this plan.
- Any brick under `third-party/`, the engine, `zip-net` or the shell: this
  needs only the page JavaScript surface and the WPT harness input driver.
