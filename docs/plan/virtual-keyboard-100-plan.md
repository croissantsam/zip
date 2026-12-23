# The virtual-keyboard 100 % continuation plan

This plan brings the `virtual-keyboard/` WPT area to 100 % of its test files.
The test rules stay in §16 ([`07-testing.md`](../07-testing.md)): the suite is
the test, no upstream case changes, and every count comes from a fresh run.
The engine boundary stays in [`03-architecture.md`](../03-architecture.md):
the virtual keyboard is a host capability, so the page API lives in the
engine and the host (the shell, or the headless harness for a suite run)
reports its geometry and answers show and hide.

The work touches `zip-js` (the `VirtualKeyboard` interface, the
`virtualKeyboardPolicy` reflection, the `keyboard-inset-*` environment values),
`zip-engine` (page keyboard state, a shared host handle, the `geometrychange`
event), the style layer that resolves `env()` for computed margins,
`tests/tools/wpt-harness` (a headless keyboard host and a manual-page driver),
and the record (`tests/zip-expectations/`, `docs/conformance/`,
`docs/conformance/gaps.md`, local `AGENTS.md` files). No `zip-ffi` ABI change,
no `zip-shell` change and no `third-party/` brick is expected.

## Status

**Done on 2026-12-23** at pin `3d7a5a5ccb0373abe7072dab20be08072ac99753`,
with the honest ceiling reached. The fresh
`tests/tools/run-longtail.sh virtual-keyboard` run reports **5 files, 3 pass,
2 fail, 0 skip; 49 tests, 45 passed, 4 failed, 0 timed out**:

- `virtual-keyboard/idlharness.https.window.js`: pass, 33/33.
- `virtual-keyboard/virtual-keyboard-policy.html`: pass, 6/6.
- `virtual-keyboard/virtual-keyboard-type.https.html`: pass, 4/4.
- `virtual-keyboard/virtual-keyboard-show-hide-manual.html`: fail, 4 tests,
  2 passed, 2 failed. The auto-policy show and hide steps pass; the two
  manual-policy steps fail because the upstream page registers
  `addEventListener('onfocusin', ...)` and its `show()`/`hide()` handlers never
  run. The driver does not synthesize that event type or edit the page.
- `virtual-keyboard/virtual-keyboard-css-env-manual.html`: fail, 2 tests,
  0 passed, 2 failed, for the same `onfocusin` defect; the page also asserts a
  non-`0px` margin after the keyboard hides, against the spec default `0px`.

The area page records **4 test files: 2 pass, 2 fail, 0 skip, 0 not run**
(2 of 4 test files pass; the 3 automated files and the idlharness `.js` file
are green). The two manual pages are recorded as known failures in
`tests/zip-expectations/wpt.virtual-keyboard.expectations` with the upstream
defect as the reason; the global table moved by 2 passing files. **100 % of
the area is not reached** because the two pinned manual pages cannot pass
whole without faking their broken event listener, which this plan forbids.
The remaining work is an upstream WPT correction to the two manual pages, not
an engine change.

## Reprise

Pour la prochaine fois : ne pas fabriquer `onfocusin` et ne pas modifier les
pages. Les deux pages `virtual-keyboard-show-hide-manual.html` et
`virtual-keyboard-css-env-manual.html` appellent
`addEventListener('onfocusin', ...)` au lieu de `focusin`. Signaler ce défaut
à WPT, puis relever le pin WPT. La page css-env attend aussi une marge non
`0px` après `hide()`, contraire au défaut spec `0px`. Après le commit local,
les seules modifications non commitées restantes dans l'arbre viennent des
autres agents (`dataset`, `object.rs`, MIDI/WebCodecs/Delegated Ink, etc.).
Le driver `src/runner/keyboard.rs` et le clavier sans tête de 300 px sont
prêts ; il suffit de corriger les pages en amont pour passer 4/4.

Baseline recorded on 2026-12-23 at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753` from
`target/debug/zip-wpt-harness virtual-keyboard --details --timeout 20`:

- Result lines: **5 files, 0 pass, 3 fail, 2 skip; 43 tests, 15 passed,
  28 failed, 0 timed out**.
  - `virtual-keyboard/idlharness.https.window.js`: fail, 33 tests, 13 passed,
    20 failed. First failure: `self does not have own property
    "VirtualKeyboard"`.
  - `virtual-keyboard/virtual-keyboard-policy.html`: fail, 6 tests, 2 passed,
    4 failed. First failure: `div3.virtualKeyboardPolicy` is `undefined`, not
    `""`.
  - `virtual-keyboard/virtual-keyboard-type.https.html`: fail, 4 tests, 0
    passed, 4 failed. `navigator.virtualKeyboard` is `undefined`.
  - `virtual-keyboard/virtual-keyboard-css-env-manual.html`: skip,
    `manual test: needs a user`, 0 tests.
  - `virtual-keyboard/virtual-keyboard-show-hide-manual.html`: skip,
    `manual test: needs a user`, 0 tests.
- Recorded area page `docs/conformance/virtual-keyboard.md`: **4 test files:
  0 pass, 4 fail, 0 skip, 0 not run** (the `.js` file is not counted as a
  test file; the page comes from an earlier run where the two manual pages
  were failures instead of skips). The expectation file holds the 3 fail
  lines and the 2 old manual lines; the compare passes and matches the 3
  expected failures.
- The two manual pages carry `testharness.js` and `vk_support.js`, so they
  are scored `.html` test files, unlike the eyedropper manual pages. They
  currently count as skips because their names end in `-manual.html`.

## What 100 % means

- The four `.html` test files pass whole in the results: `policy`, `type`,
  `css-env-manual` and `show-hide-manual`. The area subfolder table then reads
  **4 pass, 0 fail, 0 skip** and the expectation file holds no line for them.
- `idlharness.https.window.js` stays 33/33 and green. It is a `.js` file, so
  it is not part of the file score, but it must not regress.
- The two manual pages keep their upstream files read-only. A pass comes from
  the page's own testharness assertions after the harness supplies the user
  actions (a tap, which is a trusted focus change) and a headless virtual
  keyboard host supplies the geometry and the show/hide result. No page DOM
  edit, no forced test result, and no fabricated event type that a browser
  never dispatches.
- **The honest ceiling must be checked first.** Both manual pages register
  their focus handler as `addEventListener('onfocusin', ...)` (for example
  `virtual-keyboard-show-hide-manual.html` line 45,
  `virtual-keyboard-css-env-manual.html` line 53), while the platform focus
  event is named `focusin`. If Phase 0 confirms that real focus never reaches
  those handlers, the manual `show()`/`hide()` calls and `overlaysContent`
  writes in them never run. A pass could then come only from the auto policy
  (the engine showing the keyboard on focus of an editable area and hiding it
  on focus away) and from `overlaysContent` changes firing `geometrychange`.
  If a page's own assertion remains unreachable without faking its handler,
  record the page as a known upstream defect (skip line with the reason in
  `tests/zip-expectations/wpt.virtual-keyboard.expectations` and a paragraph
  in `docs/conformance/gaps.md`), and never edit the page. "100 %" then means
  the four scored files as far as the pinned pages allow, with the exact
  ceiling stated in the report. Do not claim 100 % unless the fresh run shows
  4 pass, 0 fail, 0 skip.

## Where virtual-keyboard stands

Present on 2026-12-23:

- Nothing of the API exists in `zip-js`: no `VirtualKeyboard` interface, no
  `Navigator.virtualKeyboard`, no `geometrychange` handler, and no
  `virtualKeyboardPolicy` property. The reflected-attribute table
  `zip-js/src/interfaces/reflect/reflect_table.rs` stores global HTML
  attributes under `undefinedelement` (`enterKeyHint`, `inputMode`) but has no
  `virtualKeyboardPolicy`.
- `zip-js/src/style/js/values/core/env.ts` resolves only
  `viewport-segment-*` environment names from the window's display features.
  It has no `keyboard-inset-top`, `keyboard-inset-left`,
  `keyboard-inset-right` or `keyboard-inset-bottom`.
- `zip-engine` has no virtual keyboard state, no show/hide request queue and
  no host handle for keyboard geometry. The harness viewport is 1024×768 and
  the page realm reads page state through `zip:host` and the window state.
- `tests/tools/wpt-harness` skips the two `-manual.html` pages with
  `manual test: needs a user`. The `eyedropper/manual/` path in
  `src/runner/manual.rs` shows the existing pattern for a driven manual page,
  but it is written for pages with a page-written `PASS`/`FAIL` marker, not
  for `testharness.js` with `explicit_done`.

Missing:

- The `VirtualKeyboard` interface: `EventTarget` base, `show()`, `hide()`,
  `boundingRect` (`DOMRect`), `overlaysContent` (boolean), `ongeometrychange`
  `EventHandler`, and the `[SecureContext, SameObject]` `navigator.virtualKeyboard`
  attribute.
- The `virtualKeyboardPolicy` reflection on `ElementContentEditable`:
  `auto`, `manual`, empty string on missing or invalid value, ASCII
  case-insensitive mapping, and an accessible property on elements that are
  not contenteditable.
- The engine keyboard state: visibility, bounding rect, `overlaysContent`,
  the `geometrychange` event (`bubbles: false`, `cancelable: false`, fired at
  `navigator.virtualKeyboard`), and the host hook that answers show/hide.
- The `env(keyboard-inset-*)` values for computed styles and their fallback.
- A harness keyboard host and a driver for the two manual pages.

## Decisions, before any code

1. **100 % is reached through real API behaviour, a headless keyboard host
   and the pages' own testharness assertions.** The two manual pages stay
   read-only in `tests/wpt`. The harness supplies the two things a person
   supplies: the taps (trusted focus changes on the named elements) and a
   headless virtual keyboard host with a fixed geometry. The page's own
   `testharness.js` assertions decide the outcome. Never dispatch a literal
   `onfocusin` event, never edit the page DOM and never mark a test passed
   from the driver. First confirm the `onfocusin` defect and set the honest
   ceiling (see above).
2. **The virtual keyboard is a host capability with one shared bounded state
   in the engine.** Add a small, cloneable `VirtualKeyboardHost` handle in
   `zip-engine`, like `ColorPickerHost`: one per page, shared by `Page`, the
   realm bridge and the harness handle, with a written limit on pending
   requests. The handle exposes typed plain data only: `is_visible()`,
   `bounding_rect()` (x, y, width, height), `visible_insets()` (top, right,
   bottom, left), and `show()`/`hide()`/`dismissed()` queue operations. No
   DOM, CSS or layout type crosses it. The shell can later drive it from the
   real on-screen keyboard; this plan does not change `zip-ffi` or
   `zip-shell`.
3. **The default host has no keyboard; the headed driven mode has one.** With
   no keyboard, `boundingRect` is a 0×0 `DOMRect`, `show()` and `hide()` do
   nothing and no `geometrychange` fires. The harness enables a headless
   keyboard only for the two driven manual pages, with a fixed rect inside
   the harness viewport (for example the bottom 300 px of the 1024×768
   viewport, so the bottom inset is 300 px and the others are 0 px). The host
   shows it on `show()` and on focus of a contenteditable element whose
   policy is `auto`, hides it on `hide()` and on focus leaving editable
   content (auto policy), and fires `geometrychange` when the rect changes.
   Changing `overlaysContent` alone fires `geometrychange` only if the pinned
   spec/tests require it; Phase 0 confirms, and the behaviour is a general
   rule, not a page special case.
4. **`virtualKeyboardPolicy` is an enumerated reflection on
   `ElementContentEditable`.** Add the property to the element surface (the
   prototype that serves HTML elements) so it reads `""` on a
   non-contenteditable `div`, as `virtual-keyboard-policy.html` tests. It
   reflects the `virtualkeyboardpolicy` content attribute, maps values ASCII
   case-insensitively, and maps a missing, empty or invalid value to `""`.
   `[CEReactions]` is part of the IDL; use the existing reflection path and
   keep custom-element reaction handling consistent with the other reflected
   attributes. Do not gate the getter on `contentEditable`.
5. **`env(keyboard-inset-*)` resolves from the page keyboard geometry.** Extend
   `resolveEnvFunctions` in `zip-js/src/style/js/values/core/env.ts` (the one
   place that resolves `env()` for computed values) with the four keyboard
   inset names. The value comes from the page's keyboard host geometry, is a
   `px` length, and uses the spec default/fallback when the name is unknown
   or the keyboard is hidden. The page state must update when the keyboard
   geometry changes, so `getComputedStyle(el).getPropertyValue('margin-*')`
   on an element whose CSS uses `env(keyboard-inset-*)` returns the updated
   length. `zip-style` keeps treating `env()` as valid at parse time
   (`supports.rs`); the resolution stays where the viewport-segment values
   already resolve.
6. **`GeometryChangeEvent` is not added unless a pinned test needs it.** The
   idlharness page adds `GeometryChangeEvent` to `add_objects`, but the
   tentative IDL it loads does not define that interface; idlharness ignores
   object entries whose interface is not in the IDL it parsed. Phase 0
   confirms that from the 33 test names. The event the engine fires is a
   plain `Event` named `geometrychange` at `navigator.virtualKeyboard`, with
   `bubbles` and `cancelable` false, unless a pinned test proves a constructor
   is required.
7. **The manual driver names the two pages explicitly.** Add the two paths to
   the harness's explicit driver list, the way `eyedropper/manual/` is listed.
   The driver clicks the page's `#continue` button (its own step runner), and
   for each step performs the tap the instruction names as a trusted focus
   change on the target element (`div1`/`div4`/`div2`/`div3` in the show-hide
   page, `div1` and `div2` in the CSS env page). It reads the page's
   testharness results (not a custom PASS marker) and records a normal
   `FileOutcome`: pass only when the page's tests all pass, fail with the
   first failed assertion otherwise, timeout or no completion within the
   bound as a failure. Keep the generic `manual test: needs a user` skip for
   every other `-manual.html` page.
8. **The record changes only after the real run.** Expectation lines are
   removed only for files the fresh run reports as `pass`. Regenerate
   `docs/conformance/virtual-keyboard.md` (and the global table when the score
   moves) with `tests/tools/conformance-pages.py` from the fresh results.
   Keep `virtual-keyboard` in `tests/tools/longtail-areas.txt`; no dedicated
   runner, CI list or `merge-scoped.sh` change is needed.
9. **Honest limits stay written down.**
   - `docs/conformance/gaps.md`: the headless keyboard is a synthetic host
     with a fixed geometry; no on-screen keyboard, no visual viewport resize,
     no real device input, no `VirtualKeyboard` integration with the Swift
     shell. The manual pages may stay skipped with the upstream `onfocusin`
     defect reason if Phase 0 confirms it.
   - `zip-engine/AGENTS.md` (or the topic file that owns the host handle):
     the `VirtualKeyboardHost` handle, its shared bounded state and plain data
     types.
   - `zip-js/AGENTS.md` (or its topic files): the
     `Navigator.virtualKeyboard` surface, the policy reflection and the
     keyboard-inset environment values.
   - `tests/tools/wpt-harness/AGENTS.md`: the two-page driver contract, its
     bound, its keyboard geometry and that the headed keyboard is off for every
     other page.

## Phase 0: fresh baseline, page reading and feasibility

No behaviour change. Only honest numbers and the facts the phases depend on.

- Check `git status` and do not overwrite other agents' uncommitted work.
- Run the scope with the current binary:
  `target/debug/zip-wpt-harness virtual-keyboard --details --timeout 20 --out target/wpt.virtual-keyboard.results`
  and `cargo run -p zip-conformance -- compare ... --complete`. Confirm the
  baseline above: 3 fail (`idlharness`, `policy`, `type`), 2 manual skips.
  Regenerate the area page only if the skip classification is the new truth.
- Read the two manual pages and `vk_support.js` line by line. Write down each
  `#continue` step, its assertion and the target element. Confirm:
  - `addEventListener('onfocusin', ...)` registers the literal event name
    `onfocusin`; a real focus change sends `focusin`. Decide the honest
    ceiling from this fact and record it in this plan before writing code.
  - `vk_support.js` wraps each named step in `async_test(...).step_func(...)`
    and calls `done()` on the last step; the page calls
    `setup({explicit_timeout: true, explicit_done: true})`, so a driven run
    must click `#continue` once per step and wait for the page's done signal.
  - What `geometrychange` and `boundingRect`/`overlaysContent` values the
    assertions need, and whether the css-env page's `not_equals(..., "0px")`
    assertion after hiding is satisfiable by the spec geometry.
- Confirm from the idlharness test names that `GeometryChangeEvent` is ignored
  (not in the loaded IDL) and list the 20 failed tests by interface.
- Confirm the exact `env()` resolution point for a computed `margin-top` from
  `env(keyboard-inset-top)` through `getComputedStyle` (the `env.ts` call in
  `computed-items.ts`), and where the page state is exposed to `zip-js`.
- Check the `zip-js` build (`npm ci` or the existing `npm run build` in
  `zip-js/`) and the action-scope regressions to watch: `html/dom` reflection,
  `css/css-env` or viewport-segment cases, and any test that reads
  `navigator` properties.
- Gate: baseline recorded; the honest ceiling decided; `url/` and html5lib
  fast suites green.

## Phase 1: `VirtualKeyboard` surface and `virtualKeyboardPolicy` in `zip-js`

- Add `zip-js/src/virtual_keyboard.ts` (bundled in `scripts/bundles.json`
  beside the other API modules and loaded from `src/lib.rs`):
  - `VirtualKeyboard` as an `EventTarget` subclass exposed on the page realm
    (secure contexts only if the realm enforces secure context for other
    `[SecureContext]` interfaces; follow the existing pattern).
  - `Navigator.prototype.virtualKeyboard` getter, `[SameObject]`: returns the
    same instance per realm, defined on the navigator prototype or object
    with the receiver check the other modules use.
  - `show()` and `hide()`: call the host function; with no host keyboard they
    succeed and change nothing.
  - `boundingRect`: a `DOMRect` of the host keyboard geometry (0×0 when
    hidden/no host).
  - `overlaysContent`: boolean getter/setter, default `false`, stored per
    page keyboard state.
  - `ongeometrychange`: `EventHandler` attribute installed with the existing
    event-handler-attribute helper (`installEventHandlerAttribute` or its
    equivalent) for the `geometrychange` event.
  - Host functions `__zipVirtualKeyboardShow`, `__zipVirtualKeyboardHide`,
    `__zipVirtualKeyboardState` and a pump/delivery hook for the
    `geometrychange` event, in the style of `eyedropper.rs`.
- Add `virtualKeyboardPolicy` to the reflected attribute table and getter so
  all elements get it: `auto`/`manual`, case-insensitive, empty string for
  missing, empty or invalid values.
- Gate:
  - `virtual-keyboard/virtual-keyboard-type.https.html`: 4/4.
  - `virtual-keyboard/virtual-keyboard-policy.html`: 6/6.
  - `virtual-keyboard/idlharness.https.window.js`: 33/33.
  - The `html/dom` reflection scope and the existing `Navigator` cases do not
    move; `url/` and html5lib fast suites green.

## Phase 2: engine keyboard state, event and `env()` insets

- In `zip-engine`, add the page keyboard state and the shared
  `VirtualKeyboardHost` handle (Decision 2), with typed plain data, a bounded
  request queue and a documented limit. The page realm bridge exposes the
  state to `zip-js` and receives show/hide requests. The page updates the
  window state's keyboard geometry and fires `geometrychange` at
  `navigator.virtualKeyboard` when the geometry changes. Keep the handle out
  of the C ABI.
- In `zip-js` style values, extend `resolveEnvFunctions` with
  `keyboard-inset-top|right|bottom|left`, reading the page keyboard geometry
  from the window state, with the spec default/fallback and `px` formatting.
  Make the computed-style path see geometry updates after `geometrychange`.
- In `tests/tools/wpt-harness`, add the headless keyboard host from Decision
  3, off by default and enabled only for the driven manual pages: fixed
  geometry inside the 1024×768 viewport, show on `show()` or focus of an
  auto-policy editable element, hide on `hide()` or focus leaving editable
  content, and `geometrychange` when the rect changes. The realm's pump
  delivers the event; no domain type crosses the handle.
- Gate, before and after:
  - The three automated files stay green.
  - A scratch diagnostic run of the two manual pages with the driver and the
    keyboard host: each step's page assertion is evaluated; a wrong geometry
    or hidden keyboard makes the page's own assertion fail, so the pass is
    not vacuous.
  - The `viewport-segments` / `env()` cases and the `html/` focus scope do not
    move.

## Phase 3: the two manual pages

- Add the explicit driver entries and the step loop for
  `virtual-keyboard-show-hide-manual.html` and
  `virtual-keyboard-css-env-manual.html`:
  - classify them before the generic `manual test: needs a user` skip;
  - load them over HTTPS where the page uses secure-only APIs, or HTTP, as
    the page needs (neither file name carries `.https.`, and
    `Navigator.virtualKeyboard` is `[SecureContext]`, so serve them over the
    HTTPS listener the way the eyedropper manual pages are, and document the
    rule);
  - click `#continue` to run each step, wait for the page's done signal or the
    next instruction, and perform the tap as a trusted focus change on the
    element the instruction names (the page's own handlers and the engine
    auto policy do the rest; never synthesize `onfocusin`);
  - bound the steps and the total time inside the 20 s per-file limit; return
    a normal pass/fail `FileOutcome` from the page's testharness results.
- If Phase 0 confirmed the upstream `onfocusin` defect blocks a page's own
  assertions, keep that page as a recorded known failure/skip with the exact
  reason instead of faking the event, and state the ceiling in the plan and
  the report.
- Run `tests/tools/run-subdir.sh virtual-keyboard` and its compare before and
  after. Gate: the fresh run reports the pass/fail state of every page from
  its own assertions; no page reports a pass while an assertion fails; wall
  time and memory recorded.

## Phase 4: record, docs and completion

- Remove expectation lines for files the fresh run reports as `pass`; keep a
  line only for a page with the documented honest reason.
- Regenerate `docs/conformance/virtual-keyboard.md` with
  `tests/tools/conformance-pages.py` from the fresh run and update the global
  table in `docs/conformance/README.md` when the whole score moves.
- Update the docs that own the invariants:
  - `docs/conformance/gaps.md`: headless keyboard limits, the upstream
    manual-page defect if confirmed, and the shell/capability limit.
  - `zip-engine/AGENTS.md` (or its topic file): `VirtualKeyboardHost` and the
    shared bounded state.
  - `zip-js/AGENTS.md` (or its topic files): `virtualKeyboard`, policy
    reflection, keyboard-inset `env()`.
  - `tests/tools/wpt-harness/AGENTS.md`: the driver contract, its pages, its
    bound and its keyboard host.
- Run the workspace checks: `cargo fmt --all -- --check`,
  `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test
  --workspace`, the two fast suites (`url/`, html5lib), the
  `virtual-keyboard` scope compare, and `npm run build` / `npm run verify` in
  `zip-js/`. No `zip-ffi` ABI change, so the C smoke test is only needed if
  the ABI changes.
- Gate: checks green, no upstream file edited, expectations, area page,
  global table and gaps agree with the fresh run. Commit and push per the
  project git workflow, staging only this change.

## Work order

| Step | Gate (run before and after) | Expected result |
|---|---|---|
| 0. Baseline and page reading | `run-subdir.sh virtual-keyboard`, fast suites; read the manual steps | baseline recorded; `onfocusin` defect and honest ceiling decided |
| 1. `VirtualKeyboard` and policy reflection | `virtual-keyboard-type`, `virtual-keyboard-policy`, `idlharness`; `html/dom` reflection | automated files green; idlharness 33/33 |
| 2. Engine keyboard state, event and env insets | automated files, scratch driven page, env/focus scopes | `geometrychange`, `boundingRect`, `overlaysContent` and env insets work; wrong geometry fails the page's own assertion |
| 3. The two manual pages | `run-subdir.sh virtual-keyboard` + compare | page assertions decide each outcome; 4 pass only if the pages allow it |
| 4. Record, docs and checks | full scope run, workspace checks, fast suites | area page and expectations match the fresh run; gaps and topic docs updated |

Every step follows the same ritual as the other areas: the filtered run before
the change is the failing test (§16), then the touched crate's checks
(`cargo fmt --check`, `cargo clippy -p zip-engine --all-targets -- -D
warnings`, the same for `zip-wpt-harness`, and `npm run verify` in `zip-js/`),
the scope run, and the expectation file, record and topic docs updated in the
same change. The two fast suites stay green before every commit.

## Risks

- **The upstream `onfocusin` typo.** Both manual pages listen for an event
  name no browser dispatches. The driver must not fabricate that event or edit
  the page. Confirm this in Phase 0 and state the ceiling honestly; a "100 %"
  claim is only valid when the fresh run shows 4 pass, 0 fail, 0 skip.
- **A vacuous pass from a hardcoded geometry or a forced result.** The
  keyboard host answers with a real rect; the page's own assertions and its
  testharness results decide the outcome. Prove a wrong rect or a hidden
  keyboard makes the page fail. Never mark the file as passed from the
  driver.
- **`overlaysContent` and `geometrychange`.** Only fire the event when the
  pinned behaviour requires it, with `bubbles` and `cancelable` false and the
  target `navigator.virtualKeyboard`. A listener attached before the geometry
  change must see it; a step that only resets state must not invent one.
- **`virtualKeyboardPolicy` gating.** The test expects `""` on a
  non-contenteditable element, and case-insensitive mapping for attributes
  set later. Reflect the attribute on every element through the common path;
  do not clone per-element state that goes stale.
- **Secure context and page scheme.** `Navigator.virtualKeyboard` is
  `[SecureContext]`; the two manual pages are plain `.html` files. Decide once
  how the harness serves them (HTTPS listener, as with eyedropper) and keep
  the rule general.
- **The env fallback and computed margins.** `env(keyboard-inset-*)` with no
  fallback must still make the `margin` declaration valid and return a `px`
  length; an unresolved `env()` leaves the margin property empty and fails
  the page's `not_equals(..., "")` assertion. Resolve in the one place that
  already resolves `env()`, and update the page state when the keyboard
  geometry changes.
- **Scoring change.** Turning skips and fails into passes moves the area
  subfolder table and the global table. Regenerate the area page from the
  fresh run and update the expectation file in the same change; never edit a
  number by hand.
- **Unrelated uncommitted work.** The workspace holds many uncommitted
  changes from other agents. Stage only the files of this plan's work.

## Done when

- A fresh `virtual-keyboard/` run reports the four `.html` files passing
  whole, 0 fail, 0 skip (or, if the upstream manual-page defect is confirmed,
  the exact recorded ceiling with its reason), and
  `idlharness.https.window.js` passes 33/33.
- `tests/zip-expectations/wpt.virtual-keyboard.expectations` holds only
  passing headers or the documented known lines;
  `docs/conformance/virtual-keyboard.md` carries the numbers from the fresh
  run and the global table matches when the whole score moves.
- The `VirtualKeyboardHost` handle, the policy reflection and the
  keyboard-inset `env()` rule are in the topic docs that own them; the manual
  driver contract, its pages, bound and keyboard host are in
  `tests/tools/wpt-harness/AGENTS.md`; `gaps.md` states what the headless
  pass proves and what it does not.
- Workspace checks, the two fast suites, the touched crate checks and the
  area compare pass, and no upstream file under `tests/wpt` was edited.

## Not this plan

- An on-screen virtual keyboard in the Swift shell, `VirtualKeyboard` in
  `zip-ffi`, or a visual viewport resize driven by a real device keyboard.
- `GeometryChangeEvent` as a public constructor unless a pinned test proves it
  is required.
- Editing the two manual WPT pages or changing their event names.
- Any brick under `third-party/`, or workers' `navigator.virtualKeyboard`.
