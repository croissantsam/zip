# The mediacapture-region work plan

This plan brings the `mediacapture-region/` area from its recorded baseline to
100 % of its in-scope test files. The test rules stay in §16
([`07-testing.md`](../07-testing.md)): the suite is the test, no upstream case
changes, and every count comes from a run. The engine boundary stays in
[`03-architecture.md`](../03-architecture.md): `CropTarget` is a page API of
the realm; `zip-ffi` and the shell see nothing new.

## Status

Done on 2026-12-22 at pin `3d7a5a5`: phases 0 to 2. `CropTarget` exists as a
lazy page global and `fromElement` is exposed in secure page realms only. The
single file passes whole (6/6 tests), 1 pass and 0 fail in the area, the
expectation file has no `fail` line, and the record pages are updated. The
missing `BrowserCaptureMediaStreamTrack`, `cropTo()`, display capture, worker
exposure and serialization are recorded in
[`conformance/gaps.md`](../conformance/gaps.md).

## Where mediacapture-region stands

Taken from the record at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753` on 2026-12-22:

- `mediacapture-region/` holds **1 in-scope test file**: **0 pass, 1 fail,
  0 skip, 1 remaining** (0.0 % of all remaining).
- The only file is `mediacapture-region/CropTarget-fromElement.https.html`
  (`6 tests, 0 passed, 6 failed, 0 timed out, 0.2s`). It checks:
  - `CropTarget.fromElement` exists on the `CropTarget` global;
  - `await CropTarget.fromElement(iframe)` and `await CropTarget.fromElement(div)`
    resolve to an object whose `constructor.name` is `"CropTarget"`;
  - `CropTarget.fromElement(undefined)` and `CropTarget.fromElement(123)`
    reject with `TypeError` (checked with `promise_rejects_js`);
  - two distinct elements, and a clone made with `cloneNode(true)` plus
    `appendChild`, produce different `CropTarget` objects.
- `tests/zip-expectations/wpt.mediacapture-region.expectations` carries the one
  `fail` line. The area runs through `tests/tools/run-longtail.sh`
  (`tests/tools/longtail-areas.txt`) and `tests/tools/run-subdir.sh`.
- The spec is Region Capture (`https://w3c.github.io/mediacapture-region/`),
  IDL in `tests/wpt/interfaces/mediacapture-region.idl`:
  - `[Exposed=(Window,Worker), Serializable] interface CropTarget` with
    `[Exposed=Window, SecureContext] static Promise<CropTarget> fromElement(Element element);`
  - `[Exposed=Window] interface BrowserCaptureMediaStreamTrack : MediaStreamTrack`
    with `cropTo(CropTarget?)` and `clone()`.

What the engine already has:

- `zip-js` installs a page API as a module with `install(scope)` (Rust or TS)
  and lazy globals through `js_modules::register_lazy`; interface objects in
  TypeScript fragments bundle through `scripts/bundles.json`
  (`agents/script-modules.md`). `src/payment.ts` and `src/payment.rs` are the
  closest model: a lazy global, a constructor with an illegal-constructor
  check, a host function for Rust-side validation and a secure-context gate
  through `isSecureContext`.
- `Element` exists in the page realm (`bindings/classes`), so the Element
  argument conversion can check `element instanceof Element`.
- `.https.html` runs over the HTTPS listener of `zip-wpt-harness`, so
  `isSecureContext` is `true` in this case.

What is missing:

- **The `CropTarget` global and its interface object.** A page that reads it
  gets `ReferenceError: CropTarget is not defined`, which is why all six tests
  fail.
- **`CropTarget.fromElement`.** The element check, the promise, and one new
  `CropTarget` object per call.
- **`BrowserCaptureMediaStreamTrack` and `cropTo`.** Not tested by this area.
  The related case lives in `mediacapture-streams/`
  (`BrowserCaptureMediaStreamTrack-cropTo.https.html`, 3 tests) and needs
  `getDisplayMedia`, a test driver click and a live display track. That case
  stays under the `mediacapture-streams/` plan.

## Decisions, before any code

1. **Implement only the `CropTarget` global and `fromElement`.** The area's
   single file tests nothing else. Do not add `BrowserCaptureMediaStreamTrack`,
   `cropTo`, display capture or `MediaStreamTrack` changes for this area; record
   them as gaps.
2. **Reject the promise for a non-Element argument.** The test calls
   `promise_rejects_js(t, TypeError, CropTarget.fromElement(undefined))`. The
   argument is evaluated before `promise_rejects_js` runs, so a synchronous
   throw fails the test as an uncaught error. Return a promise rejected with a
   `TypeError` when the argument is not an `Element` of the realm. Accept any
   `Element` subtype (`div`, `iframe`, ...), because both are tested.
3. **One new object per call.** `fromElement` resolves to a new `CropTarget`
   each time, so distinct elements and cloned elements give distinct objects.
   Do not key a cache by element identity.
4. **Model the IDL surface.** `CropTarget` is an interface object with an
   illegal constructor (throws `TypeError` without `new` or with `new`),
   a prototype with `constructor` and `Symbol.toStringTag` `"CropTarget"`, and
   a static `fromElement` whose `name` is `"CropTarget"` so
   `crop_target.constructor.name` is `"CropTarget"`.
5. **Expose per the IDL.** `CropTarget` is `[Exposed=(Window,Worker)]`; install
   it in page realms. `fromElement` is `[Exposed=Window, SecureContext]`: expose
   it only in a secure page realm (`isSecureContext === true`). Worker exposure
   and `Serializable` are not exercised by any case; note them as limits in
   `agents/script-modules.md` and `docs/conformance/gaps.md`.
6. **Keep the change in `zip-js` only.** No `zip-net`, `zip-engine`, `zip-ffi`
   or `zip-shell` change, and no brick under `third-party/`.
7. **Follow the module pattern.** Add one small module (`src/region_capture.ts`
   and `src/region_capture.rs`, or one of them when Rust adds nothing), register
   it as a lazy global through `js_modules::register_lazy` in the page realm,
   add its bundle entry in `scripts/bundles.json`, add `"CropTarget"` to the
   `hide_interfaces` list, and run `npm run build` and `npm run verify` in
   `zip-js/`.

## Phase 0: a fresh baseline

No behavior change. Only honest numbers and the first failure message.

- Run `tests/tools/run-subdir.sh mediacapture-region/` (or the harness with
  `--out target/wpt.mediacapture-region.results --details --timeout 20`) and
  compare with `tests/zip-expectations/wpt.mediacapture-region.expectations`
  using `--complete`.
- Confirm `6 tests, 0 passed, 6 failed` and that the first failure is the
  missing `CropTarget` global. Record the wall time.
- Gate: the compare is green on the baseline and the two fast suites (`url/`,
  html5lib) stay green.

## Phase 1: the `CropTarget` interface and `fromElement`

- Add the `region_capture` module in `zip-js` and install it lazily in page
  realms before the tests read `CropTarget`.
- Build the `CropTarget` interface object:
  - calling it as a function or with `new` throws `TypeError`;
  - `CropTarget.prototype.constructor === CropTarget`;
  - `CropTarget.prototype[Symbol.toStringTag]` is `"CropTarget"`;
  - `Object.getOwnPropertyDescriptor(globalThis, "CropTarget")` is writable,
    enumerable `false`, configurable `true` (match the other interface
    globals).
- Build `CropTarget.fromElement(element)`:
  - when `arguments.length < 1` or the argument is not an `Element` of the
    realm (check `element instanceof globalThis.Element`), return
    `Promise.reject(new TypeError(...))`;
  - otherwise return `Promise.resolve(new CropTarget(...))`, where the object
    is a plain instance of the `CropTarget` prototype (no public constructor,
    no exposed properties) and each call creates a new one;
  - do not cache in a `WeakMap`: the test wants distinct objects for distinct
    elements, and one object per call satisfies that and the clone case.
- Only define `fromElement` when `isSecureContext === true`; if the realm is
  not secure, `CropTarget` keeps only its prototype and the illegal
  constructor.
- Add `"CropTarget"` to the `hide_interfaces` list in `bindings/mod.rs`.
- Gate: `mediacapture-region/CropTarget-fromElement.https.html` passes whole
  (6/6), and `npm run build && npm run verify` in `zip-js/` is green.

## Phase 2: record and completion

- Remove the `fail` line from
  `tests/zip-expectations/wpt.mediacapture-region.expectations` (keep the
  header lines).
- Regenerate `docs/conformance/mediacapture-region.md` from the fresh run with
  `tests/tools/conformance-pages.py`, and update the global table in
  `docs/conformance/README.md` if the whole score moves (take the numbers from
  the run).
- Update the topic file that owns the new module
  (`zip-js/agents/script-modules.md`) with the module name, install order and
  the secure-context exposure rule.
- Record the real limits in `docs/conformance/gaps.md`:
  `BrowserCaptureMediaStreamTrack` and `cropTo()` are not implemented, there is
  no display capture, no worker exposure, and `CropTarget` has no serialization
  steps.
- Run `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets
  -- -D warnings`, `npm run verify` in `zip-js/`, the two fast suites and the
  area compare.
- Gate: workspace checks green, fast suites green, no upstream case edited.

## Work order

| Step | Gate (run before and after) | Expected gain |
|---|---|---|
| 0. Fresh baseline | `mediacapture-region/` run and compare with `--details` | exact counts and first failure recorded |
| 1. `CropTarget` + `fromElement` | the area file | 6/6 tests pass, 1 file pass |
| 2. Record sync | full area compare and record pages | 1 pass, 0 fail; gap recorded |

Every step keeps the same ritual as the other areas: the filtered run before
the change is the failing test (§16), then the touched crate's checks
(`cargo fmt --check`, `cargo clippy -p zip-js --all-targets -- -D warnings`,
the `zip-js` TypeScript build and verify), the area compare, and the
expectation file and record updated in the same change. The two fast suites
stay green before every commit.

## Risks

- **Sync throw instead of rejected promise.** The test passes the result of
  `CropTarget.fromElement(undefined)` straight into `promise_rejects_js`. A
  synchronous `TypeError` fails the test; return a rejected promise.
- **Accepting too much as an Element.** A loose check (`typeof x === "object"`)
  would accept `123` as the boxed number or plain objects and fail the two
  rejection tests. Use the realm's `Element` constructor.
- **Constructor name.** `constructor.name` must be `"CropTarget"`. A class
  expression or anonymous function breaks the two tests that read it.
- **Caching by element.** A `WeakMap<Element, CropTarget>` would still pass the
  distinct-element test but the spec creates a new target per call; keep one
  object per call.
- **Scope creep toward media capture.** `getDisplayMedia`, a fake video track
  or `cropTo()` is a different stack and its case
  (`mediacapture-streams/BrowserCaptureMediaStreamTrack-cropTo.https.html`) is a
  separate area with its own expectation line. Leave it out.
- **Build needs Node.js.** `zip-js/build.rs` runs `node scripts/build.mjs`; if
  the machine has no Node or `npm ci` was not run in `zip-js/`, do the build and
  test through a branch CI job.

## Done when

- `zip-conformance compare --complete` is green for `mediacapture-region/` with
  the file passing whole (1 pass, 0 fail, 0 skip).
- `tests/zip-expectations/wpt.mediacapture-region.expectations` has no `fail`
  lines, and `docs/conformance/mediacapture-region.md` and the global table
  carry counts from the fresh run.
- `zip-js/agents/script-modules.md` names the module and its limits, and
  `docs/conformance/gaps.md` records the missing `BrowserCaptureMediaStreamTrack`,
  `cropTo()`, display capture, worker exposure and serialization.
- Workspace checks, the `zip-js` build and verify, and the two fast suites
  pass, and no upstream case was edited.

## Not this plan

- `BrowserCaptureMediaStreamTrack`, `cropTo()` and `clone()`; the related case
  in `mediacapture-streams/` stays in that area.
- Display capture (`navigator.mediaDevices.getDisplayMedia`), real video
  tracks and WebDriver input.
- `RestrictionTarget` and Element Capture (`tests/wpt/interfaces/element-capture.idl`).
- Worker exposure of `CropTarget` and its `Serializable` steps: no pinned WPT
  case in this area covers them.
- Any brick under `third-party/`, the engine or the shell: this needs only the
  page JavaScript surface.
