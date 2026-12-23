# The delegated-ink work plan

This plan brings the `delegated-ink/` area from its recorded baseline to 100 %
of the test files at the pinned WPT revision. The test rules stay in §16
([`07-testing.md`](../07-testing.md)): the suite is the test, no upstream case
changes, and every count comes from a run. The engine boundary stays in
[`03-architecture.md`](../03-architecture.md): the page API is realm state in
`zip-js`, and the shell and `zip-ffi` see nothing new.

## Status

Done on 2026-12-23 at pin `3d7a5a5`. A fresh `delegated-ink` run reports 5
files and 14 tests, all passing: the 3 scored `.html` files pass whole, and the
2 `.window.js` files pass whole too. Phases 0 to 4 are complete: `zip-js` has
`src/delegated_ink.ts` (`Ink`, `DelegatedInkTrailPresenter`, `navigator.ink`)
and `PointerEvent` in the event module, the harness sends `PointerEvent` for
pointer actions, no ink trail is painted (recorded in
`docs/conformance/gaps.md`), and the expectation file has no `fail` line for
the area.

## Where delegated-ink stands

Taken from `tests/zip-expectations/wpt.delegated-ink.expectations` and
`docs/conformance/delegated-ink.md` at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753` on 2026-12-23:

- **3 scored `.html` test files: 0 pass, 3 fail, 0 skip, 3 remaining** (0.0 %
  of all remaining). The results file also carries two `.window.js` files,
  recorded as `fail` lines in the expectation file, so the area compare needs
  all five files to pass:
  - `delegated-ink/delete-presentation-area.html`: `1 tests, 0 passed, 1
    failed`. It asks for a presenter with a connected `<canvas>` as
    `presentationArea`, adds a `window` `pointermove` listener that calls
    `presenter.updateInkTrailStartPoint(evt, style)`, removes the canvas from
    the body, and sends one test-driver `pointerMove(10, 10)`. It only checks
    that the call does not crash after the presentation area is removed.
  - `delegated-ink/exception-thrown-bad-color.tentative.html`: `1 tests, 0
    passed, 1 failed`. It asks for a presenter with a connected canvas, adds a
    `canvas` `pointermove` listener that calls
    `presenter.updateInkTrailStartPoint(evt, {color: "bad-color", diameter: 6})`
    and expects a `TypeError` from the call.
  - `delegated-ink/exception-thrown-diameter-less-than-or-equal-to-0.tentative.html`:
    `4 tests, 0 passed, 4 failed`. It repeats the connected-canvas case with
    diameters `0`, `-0.000001`, `-1` and `-100`, a valid color `"green"`, and
    expects `NotSupportedError` from `updateInkTrailStartPoint`.
  - `delegated-ink/exception-thrown-untrusted-event.tentative.window.js`: `0
    tests, 0 passed, 0 failed`. It calls `navigator.ink.requestPresenter()` at
    top level, builds `new PointerEvent("pointerdown", {clientX: 10, clientY:
    10})`, and in `.then` registers a `test()` that expects `NotAllowedError`
    from `updateInkTrailStartPoint(evt, {color: "red", diameter: 3})` because
    the event is untrusted.
  - `delegated-ink/requestPresenter-returns-valid-promise.tentative.window.js`:
    `7 tests, 0 passed, 7 failed`. It checks `navigator.ink` exists, then:
    `requestPresenter('invalid-param')` rejects with `TypeError`;
    `requestPresenter({presentationArea: connectedCanvas})` fulfills;
    `requestPresenter()` , `requestPresenter(null)`, `requestPresenter({})`
    and `requestPresenter({presentationArea: null})` fulfill. One of the seven
    tests is `promise_rejects_dom(t, 'NotAllowedError',
    navigator.ink.requestPresenter({presentationArea: canvas}))` where
    `canvas` sits in a `<template>` content fragment, so it is not in a
    document. (Count the seven checks in Phase 0 from a real run; the planned
    behaviour list is fixed by the file.)
- `delegated-ink/WEB_FEATURES.yml` is a support file, not a test.
- The IDL is `tests/wpt/interfaces/ink-enhancement.idl` (Ink API,
  `https://wicg.github.io/ink-enhancement/`):
  - `[Exposed=Window] interface Ink { Promise<DelegatedInkTrailPresenter>
    requestPresenter(optional InkPresenterParam param = {}); };`
  - `dictionary InkPresenterParam { Element? presentationArea = null; };`
  - `[Exposed=Window] interface DelegatedInkTrailPresenter { readonly
    attribute Element? presentationArea; undefined
    updateInkTrailStartPoint(PointerEvent event, InkTrailStyle style);
    };`
  - `dictionary InkTrailStyle { required DOMString color; required
    unrestricted double diameter; };`
  - `partial interface Navigator { [SameObject] readonly attribute Ink ink;
    };`
- `delegated-ink` runs through `tests/tools/run-longtail.sh` and
  `tests/tools/run-subdir.sh` (`tests/tools/longtail-areas.txt`, 20 second per
  file limit). `tests/tools/run-subdir.sh --list delegated-ink` shows its
  scopes.

What the engine already has:

- `navigator` and `Navigator.prototype` exist in page and frame realms, and
  feature modules install `[SameObject]` navigator attributes with a getter
  that brand-checks `this` (`zip-js/src/netinfo.ts`, `zip-js/src/webhid.ts`,
  `zip-js/src/audio_session.ts`).
- `PointerEvent` is a constructible event class in `zip-js`. `Event.isTrusted`
  is an own accessor fed by the event state, false for an event a script
  constructs and true for one the agent dispatches (`zip-js/src/events/`).
- A color text parser exists in `zip-js` (`src/canvas/color/color-parse.ts`,
  `src/style/js/values/core/normalize-color.ts`); Phase 0 confirms which one
  is callable from a small page module and matches CSS Color rules for
  `"green"`, `"red"` and `"bad-color"`.
- `windowState(globalThis)` gives `frameActive` and
  `userActivationActive`; the tests call `requestPresenter` without a gesture,
  and the pinned IDL has no `[SecureContext]`, so neither a gesture nor a
  secure-context gate is part of this area.
- The harness fills `test_driver.Actions` and its `action_sequence`: a
  pointer source moves through `harness.js` (`performActions`, `pointerMove`),
  dispatches `pointermove` with the built constructor, targets the element
  under the point, marks events trusted through `__zipTrustEvent`, and runs
  each tick on its own zero-delay timer task. Phase 0 confirms the delivery
  for these five files, including the canvas-sized viewport and the target
  resolution at `(10, 10)` and `(11, 11)`.
- The document binding can tell whether an element is connected to a document
  (the `isConnected` getter on `Node.prototype`) and holds element wrappers
  that stay valid after removal, which the delete-presentation-area case uses.

What the engine is missing:

- **No Ink surface.** No `navigator.ink`, no `Ink`, no
  `DelegatedInkTrailPresenter`, no `InkPresenterParam` or `InkTrailStyle`
  conversion.
- **No presenter state or validation.** No per-realm Ink object, no
  presentation-area connectedness check, no `updateInkTrailStartPoint` checks
  for event trust, color syntax or positive diameter.
- **No ink trail output.** The engine has no compositor ink trail and no host
  paint hook. The pinned cases assert only promise settlement and thrown
  errors, so the plan records the missing trail as a gap instead of inventing
  a painting path.
- **Unverified harness prerequisites.** Phase 0 confirms that the
  `pointerMove` tick reaches the listener attached to `canvas` and to
  `window`, that its `isTrusted` is true, that the event carries
  `clientX`/`clientY` near the asked point, and that the test-driver command
  settles before the file's outcome is read, so the listener's assertion is
  seen by testharness.

## Decisions, before any code

1. **Model the pinned IDL surface, not test stubs.** Add `Ink`,
   `DelegatedInkTrailPresenter`, `navigator.ink` as one `[SameObject]` object
   per window realm, the read-only `presentationArea` attribute, the promise
   that `requestPresenter()` returns, and argument conversion for both
   dictionaries. Match `Symbol.toStringTag`, constructor `name`/`length`,
   prototype `constructor`, attribute and method descriptors, and illegal
   constructor behaviour (`Illegal constructor` for both interfaces), so the
   surface is spec-shaped even though only the five files gate it.
2. **Reject or throw in the WebIDL place.** `requestPresenter` is a
   promise-returning operation, so a dictionary conversion failure (a
   primitive argument such as `'invalid-param'`) rejects the returned promise
   with `TypeError`, not a synchronous throw. A `presentationArea` that is not
   `null` and is not connected to a document rejects with `NotAllowedError`.
   `undefined`, `null`, `{}` and `{presentationArea: null}` fulfill with a
   presenter. No user gesture and no secure context check.
3. **`updateInkTrailStartPoint` validates in spec order and paints nothing.**
   An untrusted `event` throws `NotAllowedError`; an invalid CSS color in
   `style.color` throws `TypeError`; a `style.diameter` that is `<= 0` (and
   `NaN` if converted) throws `NotSupportedError`; a missing required member
   throws `TypeError`. A removed `presentationArea` makes the call a no-op
   instead of a crash or a throw, because the delete-presentation-area case
   expects no error after removal and there is no trail to draw.
4. **No host or Rust state is needed.** One small TypeScript module
   `zip-js/src/delegated_ink.ts` owns the whole API in the realm, like
   `eyedropper.ts` and `netinfo.ts`, and no `WindowHost`, `zip-engine`,
   `zip-ffi`, `zip-shell` or `third-party/` change is expected. If a real
   ink trail is added later it will need a host paint hook; that is a separate
   plan and a gap in the meantime.
5. **Reuse the existing color parser.** Do not write a second CSS color
   grammar. Pick the existing `zip-js` parser that accepts `"green"` and
   `"red"` and rejects `"bad-color"`, import it into the module bundle, and
   check the cases the pinned files use plus the common forms (hex, named,
   `rgb()`, transparent) in Phase 0.
6. **Trusted events come from the harness action path, not a page trick.**
   The tests need a trusted `pointermove` delivered by `test_driver.Actions`.
   If Phase 0 shows a missing bridge (wrong target, `isTrusted` false, the
   command not settling, the event firing after the results are read), fix
   the generic harness action path and document the invariant in
   `tests/tools/wpt-harness/AGENTS.md`. Do not inject a listener or fake trust
   in the test page.
7. **Follow the module install order.** Add `delegated_ink.ts`, its bundle to
   `zip-js/scripts/bundles.json`, `mod delegated_ink;` and its install call in
   `zip-js/src/lib.rs` after `navigator` exists and before `hide_interfaces`,
   then `npm run build` and `npm run verify` in `zip-js/`. Add the two
   interface names to the hide list. Record the surface in
   `zip-js/agents/script-modules.md` (and a topic file if it grows) and
   update `zip-js/agents/interfaces.md`.
8. **Do not move any other area.** No `tests/wpt` edit, no expectation line
   outside `wpt.delegated-ink.expectations`, no number written by hand.

## Phase 0: a fresh baseline and prerequisite check

No behaviour change. Only honest numbers and the first failure messages.

- Run `tests/tools/run-subdir.sh delegated-ink` (or
  `cargo run -p zip-wpt-harness -- delegated-ink --out
  target/wpt.delegated-ink.results --timeout 20 --details`), record wall time,
  and compare with `tests/zip-expectations/wpt.delegated-ink.expectations
  --complete`. Confirm 3 scored `.html` files failing and the two `.window.js`
  files' test counts; `exception-thrown-untrusted-event.tentative.window.js`
  should report 0 tests until `navigator.ink` exists.
- Capture with `--details` the first failure of each file, including whether
  the failure is `navigator.ink is undefined` or a script error.
- Confirm in the harness and realm code:
  - `test_driver.Actions().pointerMove(10, 10).send()` reaches a `pointermove`
    listener on `#canvas` and on `window`, with `isTrusted === true` and
    `clientX`/`clientY` near the asked point (the canvas is 300x150 at the top
    left of the body);
  - the action tick runs before the file reports its result, or the
    listener assertion is still seen by testharness (the `promise_test`
    resolves on `requestPresenter`, while the listener is attached before
    `send()` and the tick is a zero-delay task);
  - `new PointerEvent(...)` exists, is constructible and its `isTrusted` is
    false;
  - `canvas` from `<template>.content` reports `isConnected === false` and a
    connected canvas reports `true`;
  - a new `zip-js` module bundle can import the shared color parser and call
    it on `"green"`, `"red"` and `"bad-color"`.
  Write down any missing bridge as a Phase 3 task or harness note. Do not add
  a stub that hides it.
- Gate: `zip-conformance compare --complete` is green on the baseline and the
  two fast suites (`url/`, html5lib) stay green.

## Phase 1: the Ink IDL surface and `requestPresenter`

Add `zip-js/src/delegated_ink.ts` (installed as a bundle, secure context is
not a gate, window and frame realms only):

- `Ink` with an illegal constructor, `Symbol.toStringTag` `'Ink'`,
  `requestPresenter(optional InkPresenterParam param = {})` with `length` 0.
- `DelegatedInkTrailPresenter` with an illegal constructor,
  `Symbol.toStringTag`, read-only `presentationArea` (the element or `null`)
  and `updateInkTrailStartPoint(event, style)` with `length` 2.
- `navigator.ink`: `[SameObject] readonly attribute Ink ink` on
  `Navigator.prototype`, one `Ink` instance per realm, getter brand-checked
  and named `get ink`, with the handler descriptor shape (`name`/`length` on
  getters and setters) the receiver pass expects.
- `requestPresenter`: convert the argument as `InkPresenterParam`. A
  primitive other than `undefined`/`null` rejects with `TypeError`; a
  `presentationArea` member that is not an Element rejects with `TypeError`;
  a non-null area that is disconnected rejects with `NotAllowedError`;
  otherwise resolve with a presenter whose `presentationArea` is the area or
  `null`. A fulfilled presenter is a fresh object bound to that area. Keep
  the promise in the realm of the call.
- Add `Ink` and `DelegatedInkTrailPresenter` to `hide_interfaces`.

Gate: `delegated-ink/requestPresenter-returns-valid-promise.tentative.window.js`
passes whole (all 7 tests); `exception-thrown-untrusted-event.tentative.window.js`
reports 1 test failing on the missing `updateInkTrailStartPoint` behaviour
instead of 0 tests.

## Phase 2: `updateInkTrailStartPoint` validation

- Convert `PointerEvent event` and `InkTrailStyle style` at the boundary:
  a missing or non-pointer event throws `TypeError`, a missing required
  `color` or `diameter` throws `TypeError`, a non-finite conversion matches
  WebIDL (`unrestricted double`, so `NaN`/`Infinity` convert).
- Check `event.isTrusted !== true` first and throw
  `DOMException('...', 'NotAllowedError')`.
- Parse `style.color` with the chosen shared CSS color parser; invalid text
  throws `TypeError`.
- Check `style.diameter <= 0` and throw
  `DOMException('...', 'NotSupportedError')`.
- On a valid call: if `presentationArea` is non-null and no longer connected,
  return without doing anything; otherwise record the call only as far as
  needed for the remaining tests (no trail is painted and no state the tests
  read changes). The presenter must stay usable and must not throw after the
  area is removed.
- Do not cache layout or paint data in the module; the element wrapper is the
  identity the page already holds.

Gate: `delegated-ink/exception-thrown-bad-color.tentative.html` passes 1/1,
`delegated-ink/exception-thrown-diameter-less-than-or-equal-to-0.tentative.html`
passes 4/4, and
`delegated-ink/exception-thrown-untrusted-event.tentative.window.js` passes
1/1.

## Phase 3: removed presentation area and harness action ordering

- Run `delegated-ink/delete-presentation-area.html`. If the `pointermove`
  listener runs and the call no-ops after removal, the file should pass 1/1;
  confirm it is not vacuous by temporarily reverting the no-op (a throw or
  crash must fail the file).
- If Phase 0 found that the test-driver action tick runs after the
  `promise_test` settles and the listener assertion is lost, fix the generic
  action ordering in `tests/tools/wpt-harness/src/harness.js` so the action
  command settles after its ticks and the test body's assertion is seen.
  Keep the change generic (no `delegated-ink` path check) and re-run the
  harness action-sensitive checks (`html/` pointer/touch subsets named in the
  harness AGENTS notes) to show no other area moves. Move a harness-only
  change into `tests/tools/wpt-harness/` with its note.
- Gate: `delegated-ink/delete-presentation-area.html` passes 1/1, and all
  five files pass in one `tests/tools/run-subdir.sh delegated-ink` run.

## Phase 4: record, docs and completion

- After the full `delegated-ink` run, the area has **3 pass, 0 fail, 0 skip,
  0 remaining** (100 %), and the two `.window.js` files pass whole too. Remove
  all five `fail` lines from
  `tests/zip-expectations/wpt.delegated-ink.expectations`.
- Regenerate `docs/conformance/delegated-ink.md` from the fresh run with
  `tests/tools/conformance-pages.py`, and update the global table in
  `docs/conformance/README.md` only if the whole-suite score moves (take the
  numbers from the run).
- Add the module to `zip-js/agents/script-modules.md`, update
  `zip-js/agents/interfaces.md`, and record in `docs/conformance/gaps.md`:
  no ink trail is rendered, no compositor/OS ink delegation exists, no
  `InkPresenterParam`/`InkTrailStyle` behaviour beyond validation is proved,
  and no other Ink surface is claimed.
- Run `cargo fmt --all -- --check`,
  `cargo clippy --workspace --all-targets -- -D warnings`,
  `cargo test --workspace`, `npm run build && npm run verify` in `zip-js/`,
  the `delegated-ink` scope compare, the two fast suites (`url/`, html5lib),
  and any sibling scope touched by a harness change.
- Gate: workspace checks green, fast suites green, `delegated-ink` 100 %, and
  no upstream case edited.

## Work order

| Step | Gate (run before and after) | Expected gain |
|---|---|---|
| 0. Fresh baseline and prerequisites | `delegated-ink` scope run `--details` and compare `--complete` | exact counts, first failures, action/trust facts recorded |
| 1. Ink IDL and `requestPresenter` | `requestPresenter-returns-valid-promise`, `exception-thrown-untrusted-event` | two `.window.js` files pass |
| 2. `updateInkTrailStartPoint` checks | bad-color, diameter, untrusted event | three files pass |
| 3. Removed area and action ordering | `delete-presentation-area`, full scope, harness regressions | 5 of 5 files pass, 3 scored files pass |
| 4. Record sync and checks | whole `delegated-ink` run, fast suites, workspace checks | 3 pass, 0 fail; gaps recorded |

Every step follows the same ritual as the other areas: the filtered run before
the change is the failing test (§16), then the touched crate's checks
(`cargo fmt --check`, `cargo clippy -p zip-js --all-targets -- -D warnings`,
the `zip-js` TypeScript build and verify), the area compare, and the
expectation file and record updated in the same change. The two fast suites
stay green before every commit.

## Risks

- **A vacuous pass from swallowing every call.** `updateInkTrailStartPoint`
  must still throw the specified errors; the removed-area no-op applies only
  when the presentation area is disconnected. Prove it by checking that a
  connected-area call with a bad color or diameter throws and that the
  untrusted-event file fails when the trust check is removed.
- **Assertion order with the test driver.** `requestPresenter` resolves
  promptly, and the tests add their `pointermove` listener and call `send()`
  inside the same promise test. If the test finishes before the action tick
  runs, the listener assertion can land outside the test. Check the file's
  outcome, not only the page log, and fix the harness ordering generically if
  it is wrong.
- **Target geometry.** The tests send `pointerMove(10, 10)` and `(11, 11)`
  over a 300x150 canvas at the top-left. The harness has no layout, so its
  target rule must pick the canvas (or the body/window listener for the
  delete case) as the intended element. Confirm the event reaches the
  listener the file registers; do not add test-specific targeting.
- **Faking trust.** A `PointerEvent` a script constructs is untrusted by the
  DOM rule. Keep `isTrusted` from the realm event state and the harness's
  `__zipTrustEvent` path; never mark script-built events trusted inside the
  Ink module.
- **Color parsing drift.** The bad-color case needs `"bad-color"` rejected
  while `"green"` and `"red"` are accepted. Use the shared parser so the
  grammar matches the rest of the engine; do not add a name list in the Ink
  module.
- **A missing presentation area check.** `{presentationArea: canvas}` with a
  `<template>` canvas must reject with `NotAllowedError`; a connected canvas
  must fulfill. Use the DOM binding's connectedness, not a tag or id check.
- **Constructor and descriptor shape.** The receiver pass and idlharness in
  other areas are sensitive to getter `name`/`length` and illegal constructor
  behaviour; follow `netinfo.ts` and `webhid.ts`, and run the touched
  interface check if one exists.
- **Unrelated uncommitted work.** The workspace holds unrelated uncommitted
  changes on `main` (network, harness, GPC and frames files). Stage only the
  files of this plan's work.

## Done when

- A fresh `delegated-ink/` run reports the three scored `.html` files passing
  whole and the two `.window.js` files passing whole; the area is **3 pass, 0
  fail, 0 skip, 0 not run**.
- `docs/conformance/delegated-ink.md` and the global table carry counts from
  the fresh run, and `tests/zip-expectations/wpt.delegated-ink.expectations`
  has no `fail` line left for `delegated-ink/`.
- `zip-js` topic docs state the Ink surface and its install order;
  `docs/conformance/gaps.md` states that no ink trail is rendered and no host
  delegation exists.
- Workspace checks, the `zip-js` build and verify, the two fast suites and any
  touched sibling scope pass, and no upstream case was edited.

## Not this plan

- A real ink trail (compositor or canvas overlay), OS-level delegated ink
  (`NSDelegatedInk` or pointer prediction), and pointer-event prediction.
- A host boundary or `zip-engine`/`zip-ffi`/`zip-shell` surface for ink.
- Worker exposure, `navigator.ink` in workers, or any IDL outside
  `tests/wpt/interfaces/ink-enhancement.idl`.
- Other pointer, stylus or painting APIs.
- Any brick under `third-party/`.

## Commands

```sh
tests/tools/run-subdir.sh --list delegated-ink
tests/tools/run-subdir.sh delegated-ink
cargo run -p zip-wpt-harness -- delegated-ink --out target/wpt.delegated-ink.results --timeout 20 --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.delegated-ink.expectations \
  --results target/wpt.delegated-ink.results --complete
(cd zip-js && npm run build && npm run verify)
tests/tools/conformance-pages.py
```
