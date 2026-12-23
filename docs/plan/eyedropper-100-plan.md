# The eyedropper 100 % continuation plan

[`eyedropper-plan.md`](eyedropper-plan.md) closed phases 0 to 2 of the
`eyedropper/` area: the `EyeDropper` interface, `open()` with activation and
abort, the engine picker request path, the `zip-ffi` calls and the Swift
`NSColorSampler` handler exist. This plan carries the area to 100 % of its
test files: the three `eyedropper/manual/` pages must run and pass in the
automated suite, not stay skips.

The test rules stay in §16 ([`07-testing.md`](../07-testing.md)): the suite
is the test, no upstream case changes, and every count comes from a run. The
engine boundary stays in [`03-architecture.md`](../03-architecture.md): the
screen sampler is a host capability, so the engine asks for a color and the
host (the shell, or the headless harness for a suite run) samples it.

The work touches `zip-engine` (a shared picker host handle), the harness
`tests/tools/wpt-harness` (a headless picker and a manual-page driver), and
the record (`tests/zip-expectations/`, `docs/conformance/`,
`docs/conformance/gaps.md`, local `AGENTS.md` files). No `zip-js` API change,
no `zip-ffi` ABI change, no `zip-shell` change and no `third-party/` brick is
expected.

## Status

**Done on 2026-12-23** at pin `3d7a5a5ccb0373abe7072dab20be08072ac99753`.
The fresh `tests/tools/run-subdir.sh eyedropper` run reports **5 files, 5
pass, 0 fail, 0 skip; 14 tests, 14 passed**: the two automated files stay
green and the three manual pages pass through the driver. The expectation
file holds only its header, the area page table shows `eyedropper/manual` 3
pass and total 4 pass, 0 fail, 0 skip, and the recorded in-scope summary stays
`1 test files: 1 pass` because the three manual pages carry no testharness
script (the scope rule in `docs/conformance/README.md` excludes them). The
real `NSColorSampler` and P3 checks stay manual in `gaps.md`.

Baseline recorded on 2026-12-23 at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753` from a fresh
`tests/tools/run-subdir.sh eyedropper` run:

- Result lines: **5 files, 2 pass, 0 fail, 3 skip; 11 tests, 11 passed**.
  - `eyedropper/idlharness.https.window.js`: pass, 9/9 tests.
  - `eyedropper/eye-dropper-abort-signal.tentative.https.html`: pass, 2/2.
  - `eyedropper/manual/eye-dropper.tentative.html`: skip,
    `not a testharness test`.
  - `eyedropper/manual/eye-dropper-srgb.tentative.html`: skip,
    `not a testharness test`.
  - `eyedropper/manual/eye-dropper-repeated-open.tentative.html`: skip,
    `not a testharness test`.
- The area page `docs/conformance/eyedropper.md` records **1 test file: 1
  pass, 0 fail, 0 skip, 0 not run** (the `.js` file is not counted as a test
  file), and its subfolder table shows 4 files: 1 pass, 0 fail, 3 skip.
- `tests/zip-expectations/wpt.eyedropper.expectations` holds exactly the
  three `skip ... @wpt.eyedropper 0 tests, 0 passed, 0 failed, 0 timed out,
  0.0s` lines. The compare is green.

The in-scope score is already 100 % (1 of 1) because the three manual files
are skips. The remaining gap is those three files.

## What 100 % means

- The four `.html` test files of the area pass whole in the results: the
  existing abort-signal file and the three `eyedropper/manual/` pages. The
  area subfolder table then reads 4 pass, 0 fail, 0 skip, and the expectation
  file holds no line for them. The recorded in-scope summary still reads
  `1 test files: 1 pass` because the scope rule excludes files with no
  `testharness` script and no reftest link.
  - `eye-dropper.tentative.html`: the page reports PASS when the picked
    `sRGBHex` is near `#ff0000` (`red >= 0xC0`, `green <= 0x3F`,
    `blue <= 0x3F`).
  - `eye-dropper-srgb.tentative.html`: the page reports PASS when the six
    swatches, picked in order, each return within ±4 per channel of the
    painted sRGB value.
  - `eye-dropper-repeated-open.tentative.html`: the page reports PASS when
    20 open/select round trips complete without the picker hanging.
- `idlharness.https.window.js` stays 9/9. It is a `.js` file, so it is not
  part of the file score, but it must not regress.
- The three pages carry no `testharness.js` and no machine-readable result:
  they write `PASS` or `FAIL` in their own DOM (a `span.passed` /
  `span.failed` next to the action text). The harness must drive them and
  read that page-written result. A file passes only when the page itself
  writes PASS after the real clicks; a page that never reaches PASS is a
  failure or a timeout, never a skip.
- **What a pass proves and what it does not.** A headless pass proves the
  page path: the `EyeDropper` global, transient activation consumption, the
  engine picker request table, the host completion, the promise settlement
  with `{sRGBHex}`, the hex formatting and repeated open. It does not prove
  the macOS `NSColorSampler`, the P3-to-sRGB conversion on a wide-gamut
  display, or the OS picker freeze of crbug.com/509627745. Those remain
  manual and are recorded as limits in `docs/conformance/gaps.md`.
- **The other honest ceiling.** If the project decides that a headless host
  picker and a synthetic user cannot count as a pass for a manual page, the
  area stays at 1 scored file pass plus 3 manual skips; no engine work
  remains in that case. Decisions 1 and 5 below are the route to 4 of 4.

## Where eyedropper stands

Present on 2026-12-23:

- `zip-js`: `src/eyedropper.ts` builds the `[Exposed=Window,
  SecureContext]` interface in secure page realms only; `open()` validates
  `options.signal`, rejects `AbortError` when the signal is already aborted,
  checks `frameActive` and `userActivationActive`, consumes the activation,
  rejects `InvalidStateError` on a second open of the same object, calls
  `__zipEyeDropperOpen` and settles on `__zipEyeDropperResult(id, hex | null)`.
  `src/eyedropper.rs` exposes those host functions and `pump()`, which drains
  `WindowHost::take_color_picker_result` and delivers it to the realm.
- `zip-engine`: `WindowBridge` implements `open_color_picker`,
  `dismiss_color_picker` and `take_color_picker_result` over bounded queues
  (`PICKER_LIMIT`). `Page` exposes `next_color_picker_request`,
  `next_color_picker_dismissal` and `complete_color_picker(page, id, hex)`,
  plus the take-all variants. `ColorPickerResult` data is plain (`#rrggbb`
  text or none).
- `zip-ffi` and `zip-shell`: the next-request, next-dismissal and complete
  calls exist in the header and the C ABI; the Swift shell serves each
  request with `NSColorSampler`, converts the picked `NSColor` to sRGB
  `#rrggbb`, and answers dismissals. The shell does not run page scripts
  during navigation yet, so this path is not reachable from a loaded page in
  the shell (`gaps.md`).
- `zip-wpt-harness`:
  - It opens the page realm with `Page::open_script_realm()`, so the realm's
    window host is the page's own `WindowBridge`. The default
    `WindowHost::open_color_picker` returns `None`, so a request in a suite
    run stays pending until its signal aborts. This is what
    `eye-dropper-abort-signal.tentative.https.html` test 2 relies on: it
    opens with a signal, waits 500 ms, aborts, and expects `AbortError`.
  - A document with no `testharness.js` script is skipped in
    `src/runner/scripts.rs` with `not a testharness test`. The generic
    manual skip (`manual test: needs a user`) only matches files named
    `-manual.html` or carrying `<meta name=flags content="...interact...">`;
    the three eyedropper pages match neither, hence the current skip text.
  - The harness has a trusted click path used by `testdriver.js` `clickOn`
    (`windowState(globalThis).userActivationActive = true` and a real
    pointer/mouse event sequence in `harness.js`), but the suite runner
    injects no driver into a page that does not load `testdriver.js`.
  - `run_realm` holds `ScriptRealm<'_>`, which borrows the `Page` mutably for
    the whole script loop. The runner cannot call `Page`'s picker API or
    `Page::render()` while the realm is open.
  - The manual pages were written for a person: click `#color`, then click
    the red canvas or each swatch in turn, with a real screen sampler behind
    `EyeDropper.open()`.

Missing:

- A headless host picker that can answer a request during a suite run with a
  color taken from the page, reachable while the realm holds the `Page`.
- A driver that supplies the user's clicks for the three manual pages in
  suite mode, and a result rule that turns the page's own PASS/FAIL DOM state
  into a real `FileOutcome`.
- The record updates for the three files (expectation lines, area page,
  global table, gaps, topic docs).

## Decisions, before any code

1. **100 % is reached through a headless host picker and a manual-page
   driver.** The three pages stay read-only in `tests/wpt`. The harness
   supplies the two things a person supplies: the clicks and the screen
   color. Any pass comes from the page's own PASS logic after the
   `EyeDropper.open()` promise resolved with a color the host sampled. No
   test-specific color constant, no page DOM edit, no forced resolution.
2. **The headless picker is enabled only for the driven manual pages.** The
   default host stays picker-less, so `eye-dropper-abort-signal.tentative.https.html`
   test 2 still sees a pending promise until its abort at 500 ms; a picker
   that answered every page would resolve that promise early and turn the
   abort test red. Enable the picker through an explicit driver mode that
   names the three manual pages; every other suite file keeps tonight's
   behaviour.
3. **Give the engine one small host handle for the picker queue.**
   `ScriptRealm` borrows the `Page` for the whole loop, so `Page`'s picker
   methods cannot be called from `run_realm`. Add a cheap, cloneable
   `ColorPickerHost` handle in `zip-engine` that shares the page's existing
   bounded picker queues and exposes `next_request()`, `next_dismissal()`,
   `complete(request, Some(hex) | None)` and `dismiss(request)` (or the same
   names as the `Page` methods). `Page` creates the shared queue once; its
   `next_*`/`complete_color_picker` methods and the realm bridge act on the
   same queue; the harness takes a handle from the `Page` before
   `open_script_realm()` and keeps its clone while the realm runs. The realm's
   `pump()` still delivers completions through `take_color_picker_result`.
   Keep the type plain data, keep the existing limits, and keep the handle
   out of the C ABI (the shell's `Page` calls already cover it).
4. **The sampled color comes from the page at the pointer point, never from
   the test's expected value.** The driver computes the center of the target
   box from layout (the `#canvas` rectangle, or the current `.swatch`
   rectangle) and places the synthetic pointer there. The headless picker then
   reads the color under that point from the page. Because the realm holds
   the `Page`, paint access is not reachable mid-realm; in the first pass the
   sampler reads the element under the point (`document.elementsFromPoint`)
   and walks its computed `background-color`, stopping at the first opaque
   color, as a page renderer would stack it. Record this as a limit in
   `gaps.md`: the headless pass proves the API, activation, request,
   completion and color formatting path plus the page's own check; it does
   not prove painter pixels, and it does not replace the real
   `NSColorSampler` check. If Phase 0 shows a clean way to sample rendered
   pixels without widening the realm boundary, prefer it; do not add a
   render hook to `zip-js` only for this.
5. **A bounded manual-page driver owns the three pages' clicks and result
   read.** The pages have no testharness API, so the suite needs a small
   explicit driver for the `eyedropper/manual/` scope, documented in the
   harness `AGENTS.md` the way `wpt-annotation` documents its form filler:
   - perform the first click on the page's picker button (`#color`) through
     the existing trusted click path, so transient activation is present and
     consumed by `open()`, not a bare DOM `click()` with no activation;
   - when a picker request arrives, choose the target the page asks the user
     to sample: `#canvas` for `eye-dropper.tentative.html` and
     `eye-dropper-repeated-open.tentative.html`, the next `.swatch` in DOM
     order for `eye-dropper-srgb.tentative.html`; sample at its center;
   - answer the host request with the sampled `#rrggbb`; pump the realm so
     the promise can settle; click again while the page still asks for
     input, up to a bounded cycle count (32 opens, and the file's 20 s
     limit; each page's own target is 1, 6 or 20 successful picks);
   - stop when the page shows its own PASS marker (`span.passed`, or the
     action text it writes on success) or FAIL marker (`span.failed`); PASS
     records a pass for the file, FAIL records a failure with the page's
     text, and no marker before the bound is a failure/timeout.
   - the driver injects only clicks and the host answer; it never rewrites
     the page's assertion or passes a result on the page's behalf.
   Keep the page list explicit (path and target rule), not a broad heuristic,
   and keep the generic `not a testharness test` skip for every other
   testharness-less page.
6. **The three driven files count as real `.html` test files.** The driver
   returns a normal `FileOutcome` (tests, passed, failed, detail) that the
   results writer records as `pass` or `fail`, so the existing compare and
   `conformance-pages.py` pick them up with no scoring change. `eyedropper/`
   stays in `tests/tools/longtail-areas.txt`; no dedicated runner, CI list or
   `merge-scoped.sh` change is needed.
7. **The record changes only after the real run.** The three skip lines go
   from `tests/zip-expectations/wpt.eyedropper.expectations` only when the
   fresh run reports `pass` for each file. `docs/conformance/eyedropper.md`
   is regenerated from the run with `tests/tools/conformance-pages.py`; the
   recorded in-scope summary and the global table do not move, because the
   scope rule excludes files with no testharness script and no reftest link.
   No number is written by hand.
8. **Honest limits stay written down.**
   - `docs/conformance/gaps.md`: the headless harness sampler reads layout
     and computed style, not screen pixels; the real `NSColorSampler`, the
     P3-to-sRGB conversion (`eye-dropper-srgb.tentative.html` on a wide-gamut
     display) and the repeated-open freeze regression are verified by hand in
     the shell, and the shell does not run page scripts during navigation
     yet.
   - `zip-engine/AGENTS.md` (or the topic file that owns the picker
     invariant): the `ColorPickerHost` handle, that it shares the bounded
     queue with `Page` and the realm bridge, and that it exposes no DOM type.
   - `tests/tools/wpt-harness/AGENTS.md`: the manual-page driver contract,
     its path list, its click/activation rule, its bounds, and that the
     headless picker is off for every other page.

## Phase 0: a fresh baseline and feasibility check

No behaviour change. Only honest numbers and the facts the phases depend on.

- Run `tests/tools/run-subdir.sh eyedropper` and record the result and
  compare lines. Confirm 5 files, 2 pass, 3 skip, 11/11 tests, and that the
  three skips say `not a testharness test` with 0 tests.
- Record the expectation and area-page state, and confirm `git status` (the
  workspace currently holds an unrelated uncommitted
  `docs/plan/webrtc-identity-plan.md`; do not stage it).
- Read the three manual pages and confirm their PASS/FAIL DOM markers, their
  target boxes (`#canvas` 300×300 at 250,0 or 250,200; six 120×120
  `.swatch` boxes created in order) and their instruction flow (click
  `#color`, then the box/swatch).
- Confirm with a scratch run in the harness (no commit, no upstream edit)
  that: the pages load and run their inline scripts; a trusted click on
  `#color` reaches `EyeDropper.open()` and records one picker request; the
  realm loop stays alive while the promise is pending and ends as a timeout
  when no host answers; the `ColorPickerHost` handle shape can be polled
  from `run_realm` while `ScriptRealm` holds the `Page`.
- Confirm the abort-signal test stays green only while the headless picker
  is off for its page.
- Gate: baseline recorded; the two fast suites (`url/`, html5lib) are green;
  the picker/borrow design is verified against the current code.

## Phase 1: engine picker host handle and headless picker in the harness

- In `zip-engine`, add the shared `ColorPickerHost` handle (Decision 3):
  one queue per page shared by `Page`, the realm's `WindowBridge` and this
  handle; same `PICKER_LIMIT`, same dismissal rules, typed returns, no DOM
  types. Keep the existing `Page` methods and the C ABI unchanged. Add the
  few lines of topic documentation.
- In `tests/tools/wpt-harness`, add the headless picker mode used only by
  the manual-page driver:
  - take a `ColorPickerHost` handle before `open_script_realm()`;
  - in `run_realm`, while the driver is active, poll
    `next_request()`/`next_dismissal()`, sample the color at the driver's
    target point through a realm evaluation (computed background under the
    point), call `complete(request, Some(hex))`, and let `realm.pump()`
    deliver it; answer a dismissal with `complete(request, None)` or the
    dismissal call as the API provides;
  - never complete a request when the driver is off; never return a color
    for an unknown or dismissed id.
- Gate, before and after:
  - `eye-dropper-abort-signal.tentative.https.html` still passes 2/2 with
    harness status 0 (the pending-until-abort path is unchanged);
  - `idlharness.https.window.js` still passes 9/9;
  - a scratch diagnostic run of `eye-dropper.tentative.html` with the driver
    reaches the page's own PASS marker with a `#rrggbb` near `#ff0000`, and
    pointing the sampler at a wrong box makes the page write FAIL;
  - other harness areas that use activation (`html/` picker-adjacent cases,
    the `showPicker`/activation subsets named in the previous plan) do not
    move.

## Phase 2: the manual-page driver and the suite outcome

- Add the three-entry manual-page driver in `zip-wpt-harness` (Decision 5):
  trusted clicks on `#color`, target centre per page, bounded cycles, and a
  result read of the page's own PASS/FAIL marker. Give the driver a clear
  name in the runner (for example a `manual: Option<ManualDriver>` on the
  realm job) rather than a loose string check scattered in the runner.
- Make the runner classify a driven page as a real `FileOutcome`
  (Decision 6). On success report the page's checks as the file's pass; on a
  page-written FAIL include its text in the detail; on no PASS within the
  bound record a failure (or the file-limit timeout) with the last page
  state. Never convert a driven page that did not reach PASS into a skip.
- Keep the generic `not a testharness test` skip for every other page
  without `testharness.js`, and keep the generic manual skip
  (`manual test: needs a user`) for `-manual`/interact-marked files.
- Run the scope before and after the driver:
  `tests/tools/run-subdir.sh eyedropper`, then
  `cargo run -p zip-conformance -- compare --expectations
  tests/zip-expectations/wpt.eyedropper.expectations --results
  target/wpt.eyedropper.results --complete`.
- Gate: a fresh run reports `pass` for all four `.html` files with 0 fail
  and 0 skip (the three manual files now carry real test counts and pass),
  and the compare is green against an expectation file with no manual skip
  lines. A scratch run with the sampler forced onto the wrong element makes
  `eye-dropper.tentative.html` report FAIL and be recorded as a failure, so
  the pass is not vacuous. Check the run's wall time and memory; the three
  driven pages must stay well inside the 20 s per-file limit.

## Phase 3: record, docs and completion

- Remove the three `skip` lines for `eyedropper/manual/` from
  `tests/zip-expectations/wpt.eyedropper.expectations` only after the fresh
  run passes them; the file keeps only its header then.
- Run the full `eyedropper/` scope again, regenerate
  `docs/conformance/eyedropper.md` (and any other page that moves) with
  `tests/tools/conformance-pages.py`, and update the global table in
  `docs/conformance/README.md` with the numbers from that run. Expect the
  subfolder table to show `eyedropper/` 1 pass and `eyedropper/manual` 3
  pass with total 4 pass, 0 fail, 0 skip; the in-scope summary stays
  `1 test files: 1 pass`.
- Update the docs that own the invariants:
  - `docs/conformance/gaps.md`: replace the current "the 3
    `eyedropper/manual/` cases stay manual skips" sentence with the real
    state and the limits of Decision 8 (headless sampler reads layout and
    computed style; no screen capture, P3 conversion or OS freeze check; the
    shell does not run page scripts on navigation yet).
  - `zip-engine/AGENTS.md`: the `ColorPickerHost` handle and its shared
    bounded queue.
  - `tests/tools/wpt-harness/AGENTS.md`: the manual-page driver contract and
    its scope.
  - `docs/plan/eyedropper-plan.md`: mark it closed and point to this plan.
- Run the workspace checks: `cargo fmt --all -- --check`,
  `cargo clippy --workspace --all-targets -- -D warnings`,
  `cargo test --workspace`, the two fast suites (`url/`, html5lib) and the
  full `eyedropper` compare. No `zip-ffi` ABI change is expected, so the C
  smoke test is only needed if the ABI changes during the work.
- Gate: checks green, no upstream file edited, expectations, area page,
  global table and gaps agree with the fresh run, and the only test files
  still skipped anywhere in the area are none.

## Phase 4 (manual, not scored): the real shell sampler

No new automation is proposed here. Once the shell runs page scripts during
navigation, open the three manual pages by hand in `zip-shell/`, click the
picker icon and the target box/swatch, and check: the `NSColorSampler` opens,
the picked sRGB color shows in the page result, the six swatches pass ±4 on
a P3 display, and 20 repeated opens do not freeze the sampler. Record the
result of that manual check (or the fact that it was not run) in the task
report and `gaps.md`; do not move the automated score for it.

## Work order

| Step | Gate (run before and after) | Expected result |
|---|---|---|
| 0. Fresh baseline and feasibility | `run-subdir.sh eyedropper`, fast suites; scratch driver check | baseline and picker/borrow facts recorded |
| 1. Picker host handle and headless picker | abort-signal, idlharness, scratch manual page, activation subsets | abort stays pending; a driven page gets a real sampled color |
| 2. Manual-page driver | `run-subdir.sh eyedropper` + compare; wrong-sample scratch run | 3 manual files pass by their own PASS marker; wrong sample fails |
| 3. Record and docs | full `eyedropper/` run, workspace checks, fast suites | area page 4 pass/0 fail/0 skip, expectations empty, gaps and topic docs updated |
| 4. Shell hand check | manual run once shell runs page scripts | OS sampler verified or explicitly unverified |

Every step follows the same ritual as the other areas: the filtered run
before the change is the failing test (§16), then the touched crate's checks
(`cargo fmt --check`, `cargo clippy -p zip-engine --all-targets -- -D
warnings`, the same for `zip-wpt-harness`), the scope run, and the
expectation file, record and topic docs updated in the same change. The two
fast suites stay green before every commit.

## Risks

- **A vacuous pass from a hardcoded or expected color.** The headless picker
  must read the color from the page at the pointer point, and the page's own
  PASS/FAIL check must decide the outcome. Prove it in a scratch run by
  sampling the wrong element or returning a wrong color: the page must show
  FAIL and the file must be recorded as failing. Never return the page's
  expected `#ff0000` or swatch constant from the harness.
- **Breaking the abort test.** `eye-dropper-abort-signal.tentative.https.html`
  test 2 depends on the promise staying pending until the abort at 500 ms.
  A headless picker that answers every page resolves it early and turns that
  file red. Keep the picker strictly inside the manual-page driver mode and
  rerun the abort file before and after every change.
- **Clicking without transient activation.** A bare DOM `click()` does not
  set activation; `open()` then rejects with `NotAllowedError`, the page
  logs its catch text and never writes PASS, so the driver would time out.
  Use the harness's existing trusted-click/activation path for `#color` and
  check that each `open()` consumes exactly one activation (20 opens need 20
  clicks).
- **The realm borrow.** `ScriptRealm` holds the `Page` for the script loop,
  so calling `Page`'s picker methods or `Page::render()` there cannot
  compile. Use the shared `ColorPickerHost` handle for the queue and a realm
  evaluation for the page color; do not add unsafe access or a render hook
  to `zip-js` to get around the borrow.
- **A driver that matches too much.** The manual-page driver must name the
  three files and their target rules explicitly, keep the generic
  `not a testharness test` skip for every other harness-less page, and never
  edit the page DOM or upstream file. Check that no other area's result line
  moves.
- **Pending promises and loop bounds.** The harness loop ends a pending
  promise as a timeout after its stall budget; the driver must answer each
  request promptly and click again only after the previous promise settled.
  Cap cycles (32 opens) and keep the 20 s per-file limit. A stuck picker
  must end as a failure, not hang the run.
- **The headless sampler is not a screen.** It reads layout and computed
  style, so it proves the page API and host path, not the painter's pixels.
  Do not describe the area as covering `NSColorSampler`, wide-gamut
  conversion or the macOS freeze. Keep those in `gaps.md` and verify them by
  hand when the shell runs page scripts.
- **Scoring change.** Turning three skips into passes moves the area
  subfolder table and removes the expectation lines; the in-scope summary and
  the global table stay unchanged because those pages carry no testharness
  script. Regenerate the area page with `conformance-pages.py` from the fresh
  run, update the expectation file in the same change, and never edit a
  number by hand.
- **Unrelated uncommitted work.** The workspace holds an unrelated
  `docs/plan/webrtc-identity-plan.md` change. Stage only the files of this
  plan's work.

## Done when

- A fresh `eyedropper/` run reports the four `.html` files passing whole, 0
  fail, 0 skip, with the three manual pages passing by their own PASS
  markers; `idlharness.https.window.js` stays 9/9 and
  `eye-dropper-abort-signal.tentative.https.html` stays 2/2 with harness
  status 0.
- `tests/zip-expectations/wpt.eyedropper.expectations` has no line for the
  manual files; `docs/conformance/eyedropper.md` carries the numbers from the
  fresh run (subfolder table 4 pass, 0 fail, 0 skip; the recorded in-scope
  summary stays `1 test files: 1 pass`).
- The `ColorPickerHost` handle and the shared queue invariant are documented
  in the owning `zip-engine` topic doc; the manual-page driver contract,
  its bounds and its scope are in `tests/tools/wpt-harness/AGENTS.md`;
  `gaps.md` states what the headless pass does and does not prove; the old
  plan is marked closed.
- Workspace checks, the two fast suites, the touched crate checks and the
  area compare pass, and no upstream file under `tests/wpt` was edited.

## Not this plan

- Automating the macOS `NSColorSampler`, a real screen capture, a wide-gamut
  P3 display check, or the OS picker freeze reproduction. Those need a
  desktop session and a person and stay manual checks.
- Making the Swift shell run page scripts during navigation; the sampler
  path there is verified by hand only after that work exists.
- New `EyeDropper` surface beyond `tests/wpt/interfaces/eyedropper-api.idl`,
  worker exposure, or any new IDL.
- Other picker or color APIs (`showPicker`, `input type=color`), or a
  general host UI toolkit.
- Changing `zip-ffi` or the C ABI, or touching any brick under
  `third-party/`.
