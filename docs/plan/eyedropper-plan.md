# The eyedropper work plan

## Status

**Closed on 2026-12-23.** The continuation
[`eyedropper-100-plan.md`](eyedropper-100-plan.md) drives the three
`eyedropper/manual/` pages to pass in the harness; no work remains in this
plan.

Done on 2026-12-22 at pin `3d7a5a5`: phases 0 to 2. `EyeDropper` exists in
secure page realms with `open()`, transient user activation checks, abort
handling and a pending host request. `idlharness.https.window.js` passes 9/9,
`eye-dropper-abort-signal.tentative.https.html` passes 2/2 with harness status
0, and the area page shows 1 pass, 0 fail, 3 manual skips. The engine host
bridge (`WindowHost` picker methods and the `Page` take/complete API) is in
place, and the `zip-ffi` ABI and shell `NSColorSampler` handler exist. The
shell does not run page scripts yet, so the manual cases stay manual skips
and the sampler path is not exercised by an automated run.

This plan brings the `eyedropper/` area from its recorded baseline to its final
state, driven by its WPT cases. The test rules stay in §16
([`07-testing.md`](../07-testing.md)): the suite is the test, no upstream case
changes, and every count comes from a run. The engine boundary stays in
[`03-architecture.md`](../03-architecture.md): `EyeDropper` is a page API of
the realm; the screen color picker is a host capability, so the engine asks
for a color and the host (shell or tool) does the sampling. The engine never
depends on AppKit or Swift.

## Where eyedropper stands

Taken from `target/wpt.eyedropper.results` and
`tests/zip-expectations/wpt.eyedropper.expectations` at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753` on 2026-12-22 (fresh run with
`--details`):

- **4 files: 0 pass, 1 fail, 3 skip.** The area page counts 1 in-scope file
  (0 pass, 1 fail).
- `eyedropper/idlharness.https.window.js`: **9 tests, 2 passed, 7 failed**. The
  first failure is `self does not have own property "EyeDropper"`. The file
  loads `tests/wpt/interfaces/eyedropper-api.idl`:
  - `[Exposed=Window, SecureContext] interface EyeDropper` with a constructor
    and `Promise<ColorSelectionResult> open(optional ColorSelectionOptions
    options = {})`;
  - `dictionary ColorSelectionResult { DOMString sRGBHex; }`;
  - `dictionary ColorSelectionOptions { AbortSignal signal; }`.
- `eyedropper/eye-dropper-abort-signal.tentative.https.html`: **2 tests, 2
  passed, 0 failed**, but the file is `fail` with harness status 1. The click
  listener throws `ReferenceError: EyeDropper is not defined`, so the two
  `promise_test` callbacks finish without running their real assertions. Both
  tests must really run and pass once the global exists:
  - test 1: `open({signal})` with an already aborted signal rejects with
    `AbortError`;
  - test 2: `open({signal})` stays pending, and `controller.abort()` after
    500 ms dismisses the picker and rejects with `AbortError`.
- `eyedropper/manual/*.tentative.html`: **3 skipped** (`not a testharness
  test`). They are manual checks that need a real screen sampler and a user:
  `eye-dropper.tentative.html` picks `#ff0000` from a red box,
  `eye-dropper-srgb.tentative.html` picks six swatches and expects sRGB values
  (`±4` per channel), and `eye-dropper-repeated-open.tentative.html` does 20
  open/select round trips without freezing.

What the engine already has:

- `zip-js` installs page APIs as modules with `install(scope)` (Rust or TS) and
  lazy globals through `js_modules::register_lazy`; `src/region_capture.ts` and
  `src/payment.ts` are the closest models: lazy global, interface object,
  illegal constructor, `isSecureContext` gate, `Symbol.toStringTag`,
  `hide_interfaces` entry.
- `zip-js/src/abort.rs` provides real `AbortController`/`AbortSignal` objects
  with `aborted`, `reason` and `abort` events.
- A trusted click in the harness sets `windowState(...).userActivationActive`
  to `true` (`src/broadcast.rs`), and opening a picker consumes it
  (`src/interfaces/js/helpers/install-01.ts`, `install-04.ts`). The abort test
  clicks a button, so transient activation is present when `open()` is called.
- `WindowHost` (`src/window/mod.rs`) is the host bridge for window-level
  capabilities, with defaults for a host that has no window manager. The
  harness and CLI have no picker; the SwiftUI shell has one window over pixels.
- No color sampler exists anywhere: no engine request, no `zip-ffi` call, no
  `NSColorSampler` use in `zip-shell/Sources/ZipShell.swift`.

What is missing:

- **The `EyeDropper` global and its IDL surface** in secure page realms.
- **The `open()` algorithm**: option conversion, transient activation check,
  one open at a time, abort handling, pending state while the picker is open,
  resolution with `{sRGBHex}`, rejection with `AbortError` on cancel.
- **The host request path**: a way for a realm to ask its host to open a
  screen sampler and report a color or a dismissal, without blocking and
  without the engine knowing about AppKit. Without a host that answers, the
  request stays pending until the signal aborts (which is exactly what test 2
  checks).
- **A real sampler in the shell**: `NSColorSampler` on macOS, converted to an
  sRGB `#rrggbb` value, wired to the host request path. This serves the three
  manual cases only; no automated case exercises the sampling itself.

## Decisions, before any code

1. **Implement the API and its abort path first; the picker is a later
   phase.** Phases 1–2 make both automated files pass with no host sampler:
   `open()` validates, asks the host, and stays pending until the signal
   aborts. That is the real spec behavior, not a test shortcut. Do not resolve
   a fake color when no host answers, and do not make the harness
   auto-select.
2. **The screen sampler is a host capability, not engine code.** The engine
   stays platform independent: it records pending picker requests and takes a
   completion (color or dismiss) from the host. The host owns the UI. The
   harness/CLI simply never complete a request (so it stays pending until
   abort); the shell completes it with `NSColorSampler`.
3. **Follow the spec for `open()`, not the test shape.**
   - `[Exposed=Window, SecureContext]`: define `EyeDropper` only when
     `isSecureContext === true` and only in page realms (not workers).
   - Illegal constructor: `EyeDropper()` and `new EyeDropper()` without a
     valid construction path never construct directly; the interface object
     is a function of length 0 with `name` `"EyeDropper"`, prototype
     `constructor` and `Symbol.toStringTag`.
   - `open(options = {})`, method length 0: convert `options.signal` only when
     present; a non-`AbortSignal` throws `TypeError` synchronously as WebIDL
     requires. The returned promise rejects for the semantic cases below.
   - Reject with `DOMException("...", "NotAllowedError")` when the document is
     not fully active or has no transient user activation; consume the
     transient activation when the picker opens.
   - Reject with `DOMException("...", "InvalidStateError")` when an `open()`
     is already pending on the same `EyeDropper` object.
   - Reject with `DOMException("...", "AbortError")` at once when the signal
     is already aborted, without asking the host. Otherwise listen for
     `abort`, tell the host to dismiss the picker, and reject with the
     signal's reason (an `AbortError` when no reason is set).
   - Resolve with a fresh `{sRGBHex: "#rrggbb"}` object on a color result; a
     dismissal rejects with `AbortError`.
4. **Keep one pending operation per `EyeDropper` instance and let the realm
   track it.** The pending operation holds the realm, the request id, the
   signal listener and the promise resolvers. Completion is looked up by
   request id; a completion for an unknown, cancelled or already-settled
   request is ignored.
5. **Add the engine request path with typed errors and plain data.** Follow
   the existing engine pattern (`take_form_submissions`,
   `open_window_requests`): the engine stores bounded pending picker requests
   (one per page realm, capped with a typed limit error), exposed as
   `Page::take_color_picker_requests` and `Page::complete_color_picker(id,
   result)`. `ColorPickerResult` is `Selected(String)` or `Dismissed`. No DOM
   type crosses the API.
6. **Add the C ABI only when the shell needs it.** Phase 3 adds the matching
   `zip-ffi` calls and header entries together with the shell call. Do not add
   unused ABI surface ahead of that.
7. **The shell sampler is not automated.** Phase 3 wires `NSColorSampler`,
   converts the sampled color to sRGB `#rrggbb`, and completes or dismisses
   the request. Test it by hand with the three manual pages; state in the
   report that no automated WPT case covers sampling.
8. **Keep the runtime bounded.** At most one pending picker per realm, a
   bounded request table, and no leaked abort listener after settlement
   (remove it on resolve, reject, cancel and realm teardown).

## Phase 0: a fresh baseline

No behavior change. Only honest numbers and the first failure message.

- Run `tests/tools/run-subdir.sh eyedropper/` (or the harness with
  `--out target/wpt.eyedropper.results --details --timeout 20`) and compare
  with `tests/zip-expectations/wpt.eyedropper.expectations` using
  `--complete`.
- Confirm the counts above: `idlharness` 2/9, abort-signal `harness status 1`
  with the `EyeDropper is not defined` first failure, three manual skips.
- Gate: the compare is green on the baseline and the two fast suites (`url/`,
  html5lib) stay green.

## Phase 1: the `EyeDropper` interface and IDL surface

- Add a lazy page module in `zip-js` (`src/eyedropper.ts`, a small
  `src/eyedropper.rs` if Rust adds a host hook) registered through
  `js_modules::register_lazy`, with the bundle entry in
  `scripts/bundles.json` and `"EyeDropper"` in the `hide_interfaces` list.
- Define the interface object in secure page realms only:
  - function `EyeDropper` with `name` `"EyeDropper"` and length 0;
  - calling with `new` constructs a usable instance (the constructor is
    exposed); the prototype has `constructor`, `Symbol.toStringTag`
    `"EyeDropper"`, and `open` with `name` `"open"`, length 0,
    enumerable/configurable as the IDL harness expects;
  - `globalThis.EyeDropper` is writable, configurable, non-enumerable, as the
    other interface globals are.
- Do not create `ColorSelectionResult` or `ColorSelectionOptions` globals:
  they are WebIDL dictionaries, not interfaces.
- Gate: `eyedropper/idlharness.https.window.js` passes whole (9/9), and
  `npm run build && npm run verify` in `zip-js/` is green.

## Phase 2: `open()`, abort and the pending picker request

- Implement `EyeDropper.prototype.open(options)`:
  - convert `options` and `options.signal` (TypeError for a non-`AbortSignal`);
  - check fully active and transient activation (reject `NotAllowedError`);
  - check for an already pending open on this instance (reject
    `InvalidStateError`);
  - return a promise rejected with `AbortError` at once when `signal.aborted`
    is true;
  - otherwise consume transient activation, mark the operation pending, add
    the abort listener, and notify the host of a picker request with a fresh
    request id;
  - on host completion: resolve `{sRGBHex}` or reject with `AbortError` on
    dismissal, remove the listener, clear the pending state;
  - on abort: tell the host to dismiss, reject with the signal reason (an
    `AbortError` by default), remove the listener, clear the pending state.
- Add the realm→host notification through a `zip-js` host hook. With no host
  the request is recorded and never completed, so the promise stays pending
  until abort; do not add a fake host answer to `zip-wpt-harness`.
- Gate, before and after:
  `eyedropper/eye-dropper-abort-signal.tentative.https.html` passes whole
  (2/2 tests, harness status 0). Check that test 1 rejects without a request
  and test 2 leaves the request pending until the abort at 500 ms.
- Run a quick check of the related interfaces that also check
  `userActivationActive` and picker consumption (`html/` and
  `permissions/` cases that cover `showPicker`/activation) to confirm the
  new module does not change the shared activation flag outside `open()`.

## Phase 3: engine request path, C ABI and shell sampler

- `zip-engine`: add a bounded pending picker request table per page, with
  `Page::take_color_picker_requests` and `Page::complete_color_picker`, and a
  `ColorPickerRequest { id, page_id }` / `ColorPickerResult { Selected(String),
  Dismissed }` summary over the embedding API (no DOM types). The realm
  callback in `zip-js` records the request on the page. Clear pending requests
  when the realm or page closes.
- `zip-ffi`: add matching polling and completion calls to the C ABI, header
  and smoke test together; document ownership and the status codes. Build the
  static library and run the smoke test per the root `AGENTS.md`.
- `zip-shell`: poll or observe picker requests from the window
  (`zip-shell/Sources/ZipShell.swift`), open `NSColorSampler`, convert the
  chosen `NSColor` to sRGB (`#rrggbb`), and complete the request; complete it
  as `Dismissed` on cancel. Dismiss on abort when the engine reports a cancel.
  The shell stays a caller of `zip-ffi` only.
- Test by hand with the three manual pages:
  `eyedropper/manual/eye-dropper.tentative.html`,
  `eye-dropper-srgb.tentative.html` on a wide-gamut display, and
  `eye-dropper-repeated-open.tentative.html` (20 cycles). Record that no
  automated case covers sampling.
- Gate: abort-signal and idlharness still pass, the `zip-ffi` smoke test
  passes, and manual runs behave as described.

## Phase 4: record and completion

- After the automated files pass, remove the two `fail` lines for
  `eye-dropper-abort-signal.tentative.https.html` and
  `idlharness.https.window.js` from
  `tests/zip-expectations/wpt.eyedropper.expectations`. Keep the three
  manual `skip` lines, with a reason that names the desktop sampler
  requirement (the runner reports `not a testharness test`; if the skip line
  must carry the runner text, add the limit in the area page and gaps).
- Regenerate `docs/conformance/eyedropper.md` from the fresh run with
  `tests/tools/conformance-pages.py` (the area page counts the single
  in-scope file as passing when its two expectation lines are gone), and
  update the global table in `docs/conformance/README.md` only if the
  whole-suite score moves (take numbers from the run).
- Update the `zip-js` topic file that owns module install order and interface
  invariants (`agents/script-modules.md` and the owning window/interface
  topic) with `EyeDropper`: secure page realm only, activation consumption,
  pending request, abort rules.
- Update `zip-engine` and `zip-ffi` local `AGENTS.md` files for the picker
  request/complete API, and the shell note if it gains the sampler.
- Record the real limits in `docs/conformance/gaps.md`: sampling works only
  through a host that implements the picker (the shell), the headless
  harness/CLI leaves the request pending until abort, and the three manual
  cases are not automated.
- Run `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets
  -- -D warnings`, `npm run verify` in `zip-js/`, the two fast suites and the
  area compare.

## Work order

| Step | Gate (run before and after) | Expected gain |
|---|---|---|
| 0. Fresh baseline | `eyedropper/` run and compare with `--details` | exact counts and first failures recorded |
| 1. `EyeDropper` interface | `idlharness.https.window.js` | 9/9 tests pass; global only in secure page realms |
| 2. `open()`, abort, pending request | `eye-dropper-abort-signal.tentative.https.html` + activation regression | 2/2 tests, harness status 0; request pending until abort |
| 3. Engine request path + C ABI + shell sampler | ffi smoke test + manual pages | shell picks a color; harness stays headless; manual cases usable |
| 4. Record sync | full area run and compare | 1 pass, 0 fail, 3 manual skips; gaps recorded |

Every step keeps the same ritual as the other areas: the filtered run before
the change is the failing test (§16), then the touched crate's checks
(`cargo fmt --check`, `cargo clippy -p <crate> --all-targets -- -D warnings`,
`cargo test` for the touched crate, `npm run build`/`npm run verify` in
`zip-js/`, and the `zip-ffi` C ABI smoke test when the ABI changes), a full
`eyedropper` run, and the expectation file and record updated in the same
change. The two fast suites stay green before every commit.

## Risks

- **The abort test passes today for the wrong reason.** Its two tests pass
  only because the click listener throws before any assertion. Once
  `EyeDropper` exists the real assertions run; a synchronous throw from
  `open()`, an immediate resolution, or an abort that does not settle the
  promise turns both red. Run this file before and after every change.
- **Transient activation is consumed by opening a picker.** The harness click
  supplies activation and the `open()` call must check it inside the click
  task. Consuming it too early (or when the signal is already aborted) can
  break other picker cases that share the flag.
- **A pending promise with no host is correct.** Do not resolve a fake color
  in the harness or CLI to make a test green. The spec path is pending until
  abort; the shell supplies the real result.
- **Abort listener and state leaks.** Remove the `abort` listener on every
  settlement and on realm teardown; clear the pending operation so a later
  `open()` on the same object succeeds. A late host completion must be
  ignored.
- **Platform boundary leak.** Do not put `NSColorSampler`, AppKit or screen
  capture into `zip-engine`. The engine holds only plain request and result
  data; the shell owns the sampler.
- **Wide-gamut conversion.** `eye-dropper-srgb.tentative.html` checks sRGB
  values on a P3 display. Convert the sampled `NSColor` to the sRGB color
  space before formatting, not the device RGB values.
- **Repeated open and dismissal.** The repeated-open manual case targets a
  sampler freeze loop. Keep one sampler request per realm and dismiss the
  previous one on abort or new open (`InvalidStateError` on the same object).

## Done when

- `zip-conformance compare --complete` is green for `eyedropper/` with
  `idlharness.https.window.js` (9/9) and
  `eye-dropper-abort-signal.tentative.https.html` (2/2, harness status 0)
  passing whole, and the three manual lines carrying an explained skip.
- `docs/conformance/eyedropper.md` and the global table carry counts from the
  fresh run, and `tests/zip-expectations/wpt.eyedropper.expectations` has no
  `fail` lines.
- The touched `AGENTS.md` files state the `EyeDropper` invariants, the picker
  request/complete API and the shell sampler boundary; `docs/conformance/gaps.md`
  records that the manual sampling cases are not automated.
- Workspace checks, the `zip-js` build and verify, the `zip-ffi` smoke test
  and the two fast suites pass, and no upstream case was edited.

## Not this plan

- An automated test of real screen sampling: no WPT runner can drive
  `NSColorSampler` or check a host picker result. The three manual pages stay
  manual.
- EyeDropper outside secure contexts, worker exposure, or any new IDL beyond
  `eyedropper-api.idl`.
- A general host UI toolkit or other color APIs (EyeDropper is the only
  color-picker surface here).
- Any brick under `third-party/`: this needs the page realm, a host hook and
  the shell, not a standalone parser or tree.
