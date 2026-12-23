# The web-install 100 % plan

This plan brings the `web-install/` WPT area to 100 % of its test files at the
pinned WPT revision. The rules stay in §16 ([`07-testing.md`](../07-testing.md)):
the suite is the test, no upstream case changes, and every count comes from a
fresh run. The engine boundary stays in
[`03-architecture.md`](../03-architecture.md): `navigator.install()` is a page
API, so the whole implementation belongs in `zip-js` (a TypeScript feature
module plus its Rust installer). No `zip-engine`, `zip-ffi`, shell or brick
change is expected.

## Status

**Done on 2026-12-23** at pin `3d7a5a5ccb0373abe7072dab20be08072ac99753`.
The fresh `zip-wpt-harness web-install --details --timeout 20` run reports
**5 files, 5 passed, 0 failed, 0 skipped; 19 tests: 19 passed, 0 failed,
0 timed out** (100 %):
`bad-inputs` 10/10, `defined` 1/1, `not-defined` 2/2, `sandboxed-iframe` 3/3,
`user-activation` 3/3. `zip-js/src/web_install.rs` and `web_install.ts`
implement the surface; `build.ts` now makes an HTTPS iframe under an HTTP
ancestor insecure, which fixed the second `not-defined` test. The expectation
file holds no `fail` line, and `docs/conformance/web-install.md` and the
global table carry the fresh counts. Limitation: no real install flow; a call
that passes the preconditions rejects with `NotSupportedError`.

Baseline recorded on 2026-12-22 at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753` from
`tests/zip-expectations/wpt.web-install.expectations` and
`docs/conformance/web-install.md`:

- **5 scored `.html` test files: 0 pass, 5 fail, 0 skip, 5 remaining**
  (0.0 % of all remaining), **19 tests: 1 passed, 18 failed, 0 timed out**:
  - `web-install/navigator-install-bad-inputs.tentative.https.html`:
    10 tests, 0 passed, 10 failed. Every `promise_rejects_js(..., TypeError,
    navigator.install(...))` fails because `navigator.install` does not exist
    (the call throws a synchronous `TypeError` "not a function" instead of
    returning a rejected promise).
  - `web-install/navigator-install-defined.tentative.https.html`:
    1 test, 0 passed, 1 failed. `'install' in navigator` is `false`.
  - `web-install/navigator-install-not-defined.tentative.http.html`:
    2 tests, 1 passed, 1 failed. The plain-HTTP test passes (`isSecureContext`
    is `false` and `navigator.install` is absent); the second test (an HTTPS
    iframe under an insecure HTTP ancestor must stay an insecure context, with
    no `navigator.install`) fails because the frame's message never arrives or
    does not report the expected flags — Phase 0 records the exact message.
  - `web-install/navigator-install-sandboxed-iframe.tentative.https.html`:
    3 tests, 0 passed, 3 failed. The helper page reacts to the missing
    `navigator.install` by posting a result without `errorName`; every
    `assert_equals(message.errorName, ...)` fails.
  - `web-install/navigator-install-user-activation.tentative.https.html`:
    3 tests, 0 passed, 3 failed. `navigator.install()` throws instead of
    rejecting with a `NotAllowedError` `DOMException`.
- The area runs through `tests/tools/run-longtail.sh web-install` and
  `tests/tools/run-subdir.sh web-install` (`tests/tools/longtail-areas.txt`,
  line 169, 20 second per-file limit). There is one scope: `web-install/`.
- Expectation file: `tests/zip-expectations/wpt.web-install.expectations`
  (5 `fail` lines). Area page: `docs/conformance/web-install.md`.

## Where web-install stands

The IDL is `tests/wpt/interfaces/install-element.idl` (Web Install,
`https://wicg.github.io/install-element/`):

- `partial interface Navigator { [SecureContext] Promise<WebInstallResult>
  install(); [SecureContext] Promise<WebInstallResult> install(InstallParams
  options); };`
- `dictionary InstallParams { required USVString manifest; USVString?
  manifestId; };` and `dictionary WebInstallResult {};`.
- The five pinned files test only `navigator.install()`. The rest of the IDL
  (`HTMLInstallElement`, `InstallResultEvent`, `oninstallresult`) has no test
  in this area and is out of scope.

What the engine already has:

- Feature modules in `zip-js/src/*.ts` with a small Rust installer
  (`src/*.rs`) that runs the built JS module in page and frame realms, listed
  in `scripts/bundles.json` and installed from `src/lib.rs`. Examples:
  `virtual_keyboard.rs` / `virtual_keyboard.ts`, `captured_mouse.rs` /
  `captured_mouse.ts`, `payment.rs` / `payment.ts`, `storage_access.rs` /
  `storage_access.ts`.
- Secure-context gating: modules skip installation when
  `globalThis.isSecureContext !== true` (`virtual_keyboard.ts`, `payment.ts`,
  `badging.ts`). `mixed.ts` installs the `isSecureContext` getter from
  `windowState(globalThis).secureContextOf()`, and `storage_access.ts` calls
  the same `secureContextOf(doc)` helper. The `not-defined` HTTP case already
  passes, so the insecure-context path works at top level.
- Transient user activation: `windowState(globalThis).userActivationActive`
  is the shared flag; `eyedropper.ts`, `window_management.ts`, fullscreen and
  `getDisplayMedia` read it and consume it by setting it to `false`. The
  harness `click` driver command sets it (through
  `tests/tools/wpt-harness/src/harness.js`, `activateTransiently`).
- Frame facts: `storage_access.ts` walks the `frameElement`/`parent` chain and
  reads the `sandbox` attribute (`allow-same-origin`), `frameActive`,
  `frameElement.isConnected`, `opaqueOrigin` and `topLevelContext` from window
  state. `badging.ts` has an `isFullyActive()` walk. `webhid.ts` and
  `shared/window-management.ts` read permissions policy (`__zipPermissionsPolicy`,
  the `allow` attribute, origin allowlists).
- WebIDL-shaped methods and errors: modules define methods with `name`/`length`
  descriptors, brand-check the receiver, build `DOMException`s with
  `new globalThis.DOMException(message, name)` and return rejected promises
  (`storage_access.ts`, `eyedropper.ts`).
- The URL parser is reachable from page script (`globalThis.URL`).
- The harness serves `.https.` files over its HTTPS listener
  (`tests/tools/wpt-harness/src/runner/document.rs`) and `test_driver.bless`
  is implemented in `tests/wpt/resources/testdriver.js` on top of
  `test_driver.click`.

What is missing:

- No `navigator.install` property and no `InstallParams` conversion anywhere
  in `zip-js`.
- No Web Install permissions-policy feature check (default allowlist `self`,
  so an opaque-origin frame fails), no sandbox-context rejection, no
  main-frame check, no transient-activation rejection and no argument
  validation for `install()`.
- Unverified prerequisites (Phase 0): whether the HTTPS iframe under an HTTP
  ancestor reports `isSecureContext === false` (ancestor chain in
  `secureContextOf`); whether `test_driver.bless` resolves in this harness and
  grants transient activation; whether a same-origin iframe helper's
  `window.top.postMessage` round trip and `onload` work in the frame realm.

## What 100 % means

- All five `.html` files pass whole in a fresh
  `tests/tools/run-longtail.sh web-install` run: **5 pass, 0 fail, 0 skip,
  0 remaining** and all 19 tests pass. The expectation file keeps no `fail`
  line for `web-install/`.
- The upstream files stay read-only. No test is passed by a harness shortcut
  or a fake result; the page's own `testharness.js` assertions decide.
- The API is real in the general case, not tuned to the five pages: exposure
  is `[SecureContext]` in every realm, argument conversion is the WebIDL
  rules for the two overloads, precondition checks run in a fixed general
  order, and the promise settles with the spec error names.
- Honest limits are recorded: no install UI, no manifest fetch, no install
  prompt, no `WebInstallResult` fields, no `HTMLInstallElement` and no
  `InstallResultEvent`. The pinned area tests only error and exposure paths;
  a successful install cannot be observed by them, so the promise rejects
  with `NotSupportedError` (or stays unsatisfied — decide in Phase 0 against
  the explainer) only after every pinned precondition passes, and that limit
  is written in `docs/conformance/gaps.md`.

## Decisions, before any code

1. **One feature module in `zip-js`.** Add `zip-js/src/web_install.ts` and
   `zip-js/src/web_install.rs` (install in page and frame realms, registered
   in `scripts/bundles.json`, installed from `src/lib.rs` beside the other
   page API modules, and recorded in `zip-js/agents/interfaces.md` and
   `script-modules.md` plus a new topic file `zip-js/agents/web-install.md`).
   No engine state is needed: the pinned tests only need exposure and
   rejection outcomes.
2. **Exposure is gated at install time.** When
   `globalThis.isSecureContext !== true`, the module installs nothing:
   `'install' in navigator` stays `false` and `typeof navigator.install` is
   `'undefined'`, matching the existing `[SecureContext]` modules. The
   `not-defined` case also requires an HTTPS iframe with an HTTP ancestor to
   be an insecure context; fix that in the shared `isSecureContext` path if
   Phase 0 shows it is wrong, never in the module.
3. **Argument conversion runs inside the promise-returning call, before the
   preconditions.** `navigator.install` is one function, not a JS overload
   pair. The WebIDL overload resolution for `install()` (no arguments) and
   `install(options)` (dictionary) means: with zero arguments, proceed with
   no options; with one argument, `undefined` or a non-object primitive
   (including a string) rejects with `TypeError` (dictionary conversion
   failure); a dictionary requires the `manifest` member, so a missing member
   rejects with `TypeError`, and an `installurl`-only object also rejects with
   `TypeError`; unknown members are ignored. Conversion and URL validation
   reject the promise, never throw synchronously, because the method returns
   a `Promise` (the pinned bad-inputs page comment says so).
4. **URL validation is spec-level, not string trimming.** `manifest` is a
   `USVString`: empty or whitespace-only text fails to parse as an absolute
   URL against the document base, and an invalid URL such as `https://[`
   fails too; both reject with `TypeError`. `manifestId` is optional and
   nullable: `null` or `undefined` is treated as omitted; otherwise it is a
   `USVString` that must parse as a URL (empty, whitespace-only and
   `https://[` reject with `TypeError`), resolved against the document base.
   Use the realm's URL parser; do not invent a regex check.
5. **Precondition order follows the pinned assertions.** After argument
   validation, check in this order and reject the promise with a
   `DOMException`:
   1. permissions policy for the `web-install` feature (default allowlist
      `self`; a sandboxed frame without `allow-same-origin` has an opaque
      origin, so it fails) → `SecurityError`;
   2. sandbox flags of the document or any ancestor frame (`sandbox`
      attribute present, with or without `allow-same-origin`) →
      `SecurityError`;
   3. the calling context is the top-level browsing context (not a frame,
      not a sandboxed frame) → `InvalidStateError`;
   4. transient user activation is active → `NotAllowedError` when absent,
      and consume it by setting `userActivationActive = false` when present.
   This order explains every pinned assertion: sandboxed helper frames get
   `SecurityError` even without activation, a same-origin non-sandboxed frame
   gets `InvalidStateError`, and the top-level calls without activation get
   `NotAllowedError`. Reuse the existing frame-chain helpers where they
   already give these facts (`storage_access.ts` `chainOf`, `secureOf`,
   `webhid.ts` policy parsing); extract a small shared helper in `zip-js` only
   if two callers need it, and keep it general (no `web-install` special
   case in a shared module).
6. **After the pinned preconditions, reject honestly.** No section of
   `zip-js` has an install host hook, and no test reaches a successful
   install. If all preconditions pass, reject with `NotSupportedError`
   ("Web install is not supported by this browser") rather than resolving a
   fake `WebInstallResult` or hanging. Record this in `gaps.md`. Do not add a
   host bridge or engine state "for later".
7. **Error construction stays standard.** Use
   `new globalThis.DOMException(message, 'SecurityError' | 'InvalidStateError'
   | 'NotAllowedError' | 'NotSupportedError')` and `new TypeError(...)`,
   matching `storage_access.ts` and `eyedropper.ts`. Promise rejections, not
   synchronous throws, for every failure path after `this` brand check.
8. **No new dependency, brick or engine crate.** `zip-js` only. If Phase 0
   finds a harness defect (bless activation or HTTPS-ancestor
   `isSecureContext`), fix it in the harness or `zip-js` shared code as a
   general fix with its own note, not as a `web-install/` special case.
9. **The record changes only after the real run.** Expectation lines are
   removed only for files the fresh run reports as `pass`. Regenerate
   `docs/conformance/web-install.md` (and the global table in
   `docs/conformance/README.md` when the whole score moves) with
   `tests/tools/conformance-pages.py`. Keep `web-install` in
   `tests/tools/longtail-areas.txt`; no dedicated runner, CI list or
   `merge-scoped.sh` change is needed.

## Phase 0: fresh baseline, page reading and feasibility

No behavior change. Only honest numbers and the facts the phases depend on.

- Check `git status` and do not overwrite other agents' uncommitted work.
- Run `tests/tools/run-subdir.sh web-install` (or
  `cargo run -p zip-wpt-harness -- web-install --out
  target/wpt.web-install.results --timeout 20 --details`) and compare with
  `tests/zip-expectations/wpt.web-install.expectations --complete`. Confirm
  5 files, 0 pass, 5 fail; 19 tests, 1 passed, 18 failed. Record wall time and
  the first failure of each file, especially the failing second test of
  `not-defined` (the HTTPS iframe under an HTTP ancestor).
- Confirm in the code and with a scratch harness run:
  - `isSecureContext` is `false` inside an HTTPS iframe whose ancestor is
    HTTP, and `isSecureContext` is `true` on the top-level `.https.` pages.
    Read `secureContextOf` in `zip-js/src/mixed.ts` for the ancestor walk.
  - `test_driver.bless()` resolves: `testdriver.js` appends a button and calls
    `test_driver.click(button)`; the harness `click` driver command must
    dispatch a trusted click and set `userActivationActive = true` on the
    clicked window. Run one bad-inputs test through the runner to see whether
    `bless` resolves or times out.
  - Same-origin and sandboxed iframe helpers load in the frame realm; their
    `window.onmessage` handler receives posted messages, `postMessage` to
    `window.top` arrives, and `iframe.onload` fires after the helper script
    has run (the sandboxed test's `with_iframe` pattern).
  - `windowState` exposes, for a frame realm, the `frameElement`/`parent`
    chain, `sandbox` attribute access, `opaqueOrigin`, `frameActive` and
    `userActivationActive` — the same facts `storage_access.ts` and
    `badging.ts` already read. Note any gap as a task in Phase 1.
- Check the `zip-js` build (`npm run build`, `npm run verify` in `zip-js/`)
  and the regression scopes to watch: `html/dom` reflection, `dom/` IDL
  checks on `Navigator`, and any page that enumerates `navigator` members.
- Gate: baseline recorded; prerequisites confirmed or listed as tasks; the two
  fast suites (`url/`, html5lib) green.

## Phase 1: the `navigator.install()` surface in `zip-js`

- Add `zip-js/src/web_install.ts` and `zip-js/src/web_install.rs`, register
  the bundle in `scripts/bundles.json` and install it in page and frame
  realms from `src/lib.rs`.
- Module contract:
  - do nothing outside a secure context (`isSecureContext !== true`);
  - define `install` on `Navigator.prototype` (the same prototype lookup that
    `virtual_keyboard.ts` uses), enumerable, writable, configurable, with
    `name` `"install"` and `length` `0`, and a receiver brand check that
    rejects (as a rejected promise or `TypeError`, as WebIDL does for a
    binding error) on a wrong `this`;
  - validate the arguments per Decisions 3–4 (zero args, one dictionary arg,
    string/non-object arg → `TypeError`, missing `manifest` → `TypeError`,
    `installurl`-only → `TypeError`, `manifestId` null/undefined omitted,
    empty/whitespace/invalid `manifest` and `manifestId` → `TypeError`), all
    as promise rejections;
  - reject `NotAllowedError` when there is no transient activation, and
    consume the activation when present;
  - reject `SecurityError` for a sandboxed document or ancestor, and
    `InvalidStateError` for a non-main-frame context, in the order of
    Decision 5;
  - reject `NotSupportedError` when every pinned precondition passes
    (Decision 6).
- Gate:
  - `web-install/navigator-install-defined.tentative.https.html`: 1/1.
  - `web-install/navigator-install-not-defined.tentative.http.html`: 2/2
    (fix the shared secure-context ancestor path first if Phase 0 showed it
    fails).
  - `web-install/navigator-install-bad-inputs.tentative.https.html`: 10/10.
  - `web-install/navigator-install-user-activation.tentative.https.html`:
    3/3.
  - `dom/` IDL cases and `html/dom` reflection do not move; the two fast
    suites stay green.

## Phase 2: frame and sandbox rejection

- Implement the permissions-policy, sandbox and main-frame checks of Decision
  5 using the existing frame facts:
  - walk the `frameElement` / `parent` chain (bounded, as in
    `storage_access.ts` `chainOf`), collect the `sandbox` attribute tokens of
    each frame, and detect any sandboxed frame or ancestor;
  - evaluate the `web-install` permissions policy with default allowlist
    `self` (the `allow` attribute, the document's
    `__zipPermissionsPolicy` header value and the frame origin), treating an
    opaque-origin caller as not allowed; reuse or extend the parsing pattern
    in `webhid.ts` without changing its behavior for `hid`;
  - a sandboxed context rejects `SecurityError` even with
    `allow-same-origin`;
  - a non-sandboxed same-origin iframe rejects `InvalidStateError`;
  - the top-level context passes these checks and then hits the activation
    check.
- Gate: `web-install/navigator-install-sandboxed-iframe.tentative.https.html`
  3/3, and the other four files stay green. Run the full scope:
  `tests/tools/run-subdir.sh web-install` and the compare with `--complete`.

## Phase 3: record, docs and completion

- After the full `web-install` run, the area has **5 pass, 0 fail, 0 skip,
  0 remaining** (100 %). Remove the five `fail` lines from
  `tests/zip-expectations/wpt.web-install.expectations`.
- Regenerate `docs/conformance/web-install.md` from the fresh results with
  `tests/tools/conformance-pages.py`, and update the global table in
  `docs/conformance/README.md` only if the whole-suite score moves (take the
  numbers from the run).
- Update the docs that own the invariants:
  - add `zip-js/agents/web-install.md` with the exposure rule, the argument
    conversion, the precondition order and the `NotSupportedError` limit;
    reference it from `zip-js/agents/interfaces.md` and
    `zip-js/agents/script-modules.md`;
  - `docs/conformance/gaps.md`: no install UI, no manifest fetch, no
    `WebInstallResult` data, no `HTMLInstallElement` / `InstallResultEvent`
    / `oninstallresult`; a successful install rejects `NotSupportedError`;
  - `tests/tools/wpt-harness/AGENTS.md` only if Phase 0 needs a harness fix.
- Run the workspace checks: `cargo fmt --all -- --check`,
  `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test
  --workspace`, the two fast suites (`url/`, html5lib), the `web-install`
  scope compare, and `npm run build` / `npm run verify` in `zip-js/`. No
  `zip-ffi` ABI change, so the C smoke test is not needed unless the ABI
  changes.
- Gate: checks green, no upstream file edited, expectations, area page,
  global table and gaps agree with the fresh run. Commit and push per the
  project git workflow, staging only this change.

## Work order

| Step | Gate (run before and after) | Expected result |
|---|---|---|
| 0. Baseline and prerequisites | `run-subdir.sh web-install` `--details`, fast suites; read `mixed.ts`, `storage_access.ts`, `webhid.ts`, harness `click` | baseline recorded; ancestor secure context and `bless` activation confirmed or listed |
| 1. Surface, argument conversion, activation | `defined`, `not-defined`, `bad-inputs`, `user-activation`; `dom/` IDL | 4 of 5 files pass whole |
| 2. Permissions policy, sandbox, main frame | `sandboxed-iframe`; full scope run + compare | 5 of 5 pass whole; expectations empty of fails |
| 3. Record, docs and checks | full scope run, workspace checks, fast suites, `npm run verify` | area page and global table from the fresh run; gaps and topic docs updated |

Every step follows the same ritual as the other areas: the filtered run before
the change is the failing test (§16), then the touched crate's checks
(`npm run verify` in `zip-js/`, `cargo fmt --check`),
the scope run, and the expectation file, record and topic docs updated in the
same change. The two fast suites stay green before every commit.

## Risks

- **Synchronous throws instead of rejections.** `navigator.install` returns a
  `Promise`, so every WebIDL binding failure (bad dictionary, missing required
  member, invalid URL) must reject the promise. The bad-inputs page comments
  on exactly this. A synchronous throw fails `promise_rejects_js`.
- **Wrong precondition order.** Activation checked before the sandbox or
  main-frame checks turns the sandboxed and iframe tests into
  `NotAllowedError` instead of `SecurityError` / `InvalidStateError`.
  Argument validation must run before all preconditions (`{installurl}`
  without activation expects `TypeError`, not `NotAllowedError`).
- **Sandbox without `allow-same-origin`.** That helper frame has an opaque
  origin; the `web-install` permissions policy default allowlist `self` must
  not match an opaque origin. Do not just test the sandbox tokens for the
  first case — the pinned comment expects the policy check to fail first with
  `SecurityError`.
- **Sandbox with `allow-same-origin`.** It passes the policy but must still
  reject `SecurityError` because the install API disallows all sandboxed
  contexts.
- **The HTTPS iframe under an HTTP ancestor.** The second `not-defined` test
  needs `isSecureContext === false` inside the frame (ancestor chain), and
  the helper's `postMessage` must reach the parent. If either is missing,
  fix the shared secure-context walk or frame messaging, not the test.
- **`test_driver.bless`.** `bless` is a `testdriver.js` helper built on
  `test_driver.click`. It only grants activation if the harness `click`
  command sets `userActivationActive` on the page window. Confirm this in
  Phase 0; a timeout here looks like an API failure.
- **`manifestId` null and undefined.** The pinned page says `null` and
  `undefined` mean "manifestId omitted" and must not reject; a truthiness
  check would treat `null` as a bad URL. Check explicitly for `null` and
  `undefined`.
- **A receiver or `navigator` property shape regression.** Installing a new
  enumerable `Navigator.prototype` member can move `dom/` IDL cases or
  `navigator` enumerations. Run the `dom/` IDL check after Phase 1.
- **Scope creep.** `HTMLInstallElement`, `InstallResultEvent` and a real
  install flow are not tested by the five pinned files. Do not build them;
  record them as gaps.
- **Unrelated uncommitted work.** The workspace holds many uncommitted
  changes from other agents. Stage only the files of this plan's work.

## Done when

- A fresh `web-install/` run reports **5 files, 5 pass, 0 fail, 0 skip,
  0 remaining** (19/19 tests), and `zip-conformance compare --complete` is
  green.
- `tests/zip-expectations/wpt.web-install.expectations` holds no `fail` line
  for `web-install/`; `docs/conformance/web-install.md` and the global table
  carry counts from the fresh run.
- `zip-js/agents/web-install.md`, the interface/script-module indexes and
  `docs/conformance/gaps.md` state the exposure rule, the precondition order
  and the missing install flow.
- Workspace checks, the `zip-js` build and verify, the two fast suites and
  the area compare pass, and no upstream file under `tests/wpt` was edited.

## Not this plan

- A real install flow: manifest fetch, install prompt, `WebInstallResult`
  data, a host handle, `zip-ffi` or shell UI.
- `HTMLInstallElement`, `InstallResultEvent`, `InstallResult` and
  `oninstallresult`, which no test in this area covers.
- Worker realms (`WorkerNavigator` has no `install` in the IDL).
- Any brick under `third-party/`, `zip-engine`, `zip-ffi` or `zip-shell`.

## Commands

```sh
tests/tools/run-subdir.sh --list web-install
tests/tools/run-subdir.sh web-install
cargo run -p zip-wpt-harness -- web-install --out target/wpt.web-install.results --timeout 20 --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.web-install.expectations \
  --results target/wpt.web-install.results --complete
(cd zip-js && npm run build && npm run verify)
tests/tools/conformance-pages.py
```
