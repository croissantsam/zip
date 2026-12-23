# The proximity work plan

This plan brings the `proximity/` area from its recorded baseline to its
reachable 100 % of in-scope test files. The test rules stay in §16
([`07-testing.md`](../07-testing.md)): the suite is the test, no upstream case
changes, and every count comes from a run. The engine boundary stays in
[`03-architecture.md`](../03-architecture.md): the sensor interfaces are realm
state in `zip-js`; the shell and `zip-ffi` see nothing new.

## Status

Done on 2026-12-23 at pin `3d7a5a5`: phases 0, 1, 2, 4, 5, 6 and 7. `zip-js/src/sensors.ts`
installs `Sensor`, `SensorErrorEvent` and `ProximitySensor` in secure page and
frame realms. `proximity/idlharness.https.window.js` passes 16/16 and
  `proximity/ProximitySensor_insecure_context.html` keeps passing; the area is
2 pass, 1 fail, 0 skip. The two runtime sensor files stay blocked (upstream
call-signature mismatch and no virtual sensor backend). The limit is in
[`conformance/gaps.md`](../conformance/gaps.md).

Phase 5 ran on 2026-12-23: the fresh `proximity` run found a regression in
`zip-js/src/bindings/dom-receivers.ts` (accessor guards dropped getter and
setter `name` and `length`). The fix restored `idlharness` to 16/16 and the
scope compare is green. The two runtime expectation lines now name the
upstream signature mismatch and the missing virtual sensor backend.

Prerequisites found while preparing Phase 6 and Phase 7: the engine has no
`document.hidden`/`visibilityState`, no permissions-policy model for an
iframe `allow` attribute, and no focused-frame state in `zip-js`; the harness
has no `test_driver.bidi` permissions bridge, no virtual sensor commands and
no `minimize_window`/`set_window_rect` driver. Each is a small host or driver
piece, and each needs a WPT case before it is added.

Phase 6 and Phase 7 ran on 2026-12-23: `zip-js/src/sensors.ts` now implements
the Generic Sensor reading pipeline over a host sensor hook (permission check,
events, frequency capping, shared platform sensor, rounding, screen
reference-frame remapping, visibility stashing and iframe `allow` policy), with
`document.hidden`/`visibilityState` and `screen.orientation` records. The
harness gained the virtual sensor store and the BiDi permission, screen
orientation and window visibility driver commands. Gate:
`accelerometer/Accelerometer.https.html` passes 20/20 (was 1 passed, 19
failed), the `accelerometer/` area moves to 2 pass, 10 fail, and
`generic-sensor/` stays 3 pass (46 tests). `proximity/` is unchanged: its two
runtime files still fail before registering tests on the pinned upstream
signature, so phase 8 waits for a pin update.

## Where proximity stands

Taken from `target/wpt.proximity.results` and
`tests/zip-expectations/wpt.proximity.expectations` at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753` on 2026-12-22:

- `proximity/` holds **3 in-scope test files**: **1 pass, 2 fail, 0 skip,
  2 remaining** (0.0 % of all remaining).
- `proximity/ProximitySensor_insecure_context.html` passes. It checks that
  `ProximitySensor` is not in `window` outside a secure context; it passes
  today because the interface does not exist at all.
- `proximity/idlharness.https.window.js` fails: `16 tests, 2 passed,
  14 failed`. It checks `proximity.idl` over `['generic-sensor', 'dom']`:
  - `ProximitySensor : Sensor`, `[SecureContext, Exposed=Window]`;
  - `constructor(optional SensorOptions sensorOptions = {})`;
  - `readonly attribute double? distance`, `double? max`, `boolean? near`;
  - `idl_array.add_objects({ ProximitySensor: ['new ProximitySensor();'] })`,
    so the constructor must build a real object;
  - the base interfaces `Sensor` and `SensorErrorEvent` from
    `generic-sensor.idl`, because the harness also checks the included IDL.
- `proximity/ProximitySensor.https.html` fails: `0 tests, 0 passed, 0 failed`.
  The file crashes before it registers a test. It calls
  `runGenericSensorTests('ProximitySensor', kReadings,
  verifyProximitySensorReading, ['proximity'])`, but the current
  `generic-sensor/generic-sensor-tests.js` takes a `sensorData` object, and
  `validate_sensor_data` on a string throws `TypeError` ("Cannot use 'in'
  operator"). The test also depends on
  `test_driver.bidi.permissions.set_permission(...)`,
  `test_driver.create_virtual_sensor(...)`,
  `test_driver.update_virtual_sensor(...)` and
  `test_driver.get_virtual_sensor_information(...)`.
- `proximity/ProximitySensor-iframe-access.https.html` fails: `0 tests, 0
  passed, 0 failed`. It calls
  `run_generic_sensor_iframe_tests('ProximitySensor')`, and
  `validate_reading_data(undefined)` reads `readingData.readings` and throws.
  It also depends on the same virtual-sensor driver and on a cross-origin
  HTTPS iframe.
- The spec is `https://w3c.github.io/proximity/` (`META.yml`).
- `proximity` runs through `tests/tools/run-longtail.sh` and
  `tests/tools/run-subdir.sh` (`tests/tools/longtail-areas.txt`, 20 second
  per-file limit).
- Related: `generic-sensor/` has 2 failing files
  (`SensorErrorEvent-constructor.https.html` and
  `generic-sensor-permission.https.html`) and its `idlharness` fails 34 of 36.
  The `Sensor` and `SensorErrorEvent` interfaces this plan adds are shared
  with that area. Do not change the `generic-sensor` expectation file or
  record page unless its own run moves; it is an extra gate, not part of this
  area's score.

What the engine already has:

- Every page and frame realm has an `EventTarget` with `addEventListener`,
  `removeEventListener` and `dispatchEvent`.
- The harness serves `.https.` files over its HTTPS listener, so
  `isSecureContext` is true for the `.https.` cases and false for the
  insecure-context case.
- A secure-context gate exists in `zip-js` (`isSecureContext` from
  `mixed.ts`), used by other `[SecureContext]` interfaces such as
  `EyeDropper` and `PaymentRequest`.
- `zip-js/src/netinfo.ts` is the current template for a small interface module
  with an illegal constructor, an event-handler accessor, prototype getters
  and a `hide_interfaces` entry.
- The harness has a `test_driver` shim, but no virtual sensor backend: there
  is no `create_virtual_sensor`, `update_virtual_sensor` or BiDi permission
  command.

What the engine is missing:

- **No Generic Sensor base interfaces.** `globalThis.Sensor`,
  `globalThis.SensorErrorEvent` and their prototypes do not exist, and no
  realm installs them.
- **No `ProximitySensor` interface** and no `distance`, `max` or `near`
  attributes.
- **No virtual sensor backend in the harness**, so the two runtime sensor
  files cannot pass even with the interface in place.

## Decisions, before any code

1. **Model the IDL surface, not test stubs.** Add the `Sensor` base interface
   and `SensorErrorEvent`, then `ProximitySensor : Sensor`, each with the
   prototype chain, `Symbol.toStringTag`, illegal-constructor rules where the
   IDL has no constructor, constructor `name`/`length`, and attribute
   descriptors that the IDL harness expects.
2. **Gate on the secure context.** `ProximitySensor`, `Sensor` and
   `SensorErrorEvent` are `[SecureContext]`. Install them only when
   `isSecureContext === true`, so `ProximitySensor_insecure_context.html` keeps
   passing for the right reason.
3. **No hardware, no permissions store, no reading source.** The engine has
   no proximity sensor and no permission prompt. `new ProximitySensor()` builds
   a valid object; `distance`, `max` and `near` are `null` until a reading
   exists. `start()` and `stop()` change `activated` only as far as the spec
   requires for an object with no platform sensor. Do not invent readings,
   error events or a permission prompt. Document the limit in
   `docs/conformance/gaps.md`.
4. **Do not fake the virtual-sensor driver.** `test_driver.create_virtual_sensor`
   and `test_driver.update_virtual_sensor` exist to drive a real sensor
   abstraction. A test-only stub in the harness would hide the missing
   platform sensor and would not cover the spec behavior (frequency capping,
   shared platform sensor, visibility stashing, iframe permissions policy). The
   two runtime files stay recorded failures until a virtual sensor backend is
   built with its own plan. The IDL surface is still the right first step,
   because it is spec-correct and it is what `idlharness` checks.
5. **The two runtime files are broken upstream at this pin, independently of
   the engine.** Their call signatures do not match the current
   `generic-sensor-tests.js` and `generic-sensor-iframe-tests.sub.js`. Never
   edit `tests/wpt`; record the reason in the expectation file and in
   `docs/conformance/gaps.md`. Check the failure detail in Phase 0 to confirm
   the exact exception before writing the reason.
6. **Keep the runtime change in `zip-js` only.** No `zip-net`, `zip-engine`,
   `zip-ffi` or `zip-shell` change is needed. No brick under `third-party/`
   is involved.
7. **Respect module install order.** Follow the feature-module contract in
   `zip-js/src/lib.rs` and `zip-js/agents/script-modules.md`: one small
   fragment module installed in page and frame realms after the event and
   secure-context setup, its bundle added to `scripts/bundles.json`, then
   `npm run build` and `npm run verify`. Add each new interface name to the
   `hide_interfaces` list.

## Phase 0: a fresh baseline

No behavior change. Only honest numbers and the first failure messages.

- Run `tests/tools/run-subdir.sh proximity` (or
  `cargo run -p zip-wpt-harness -- proximity --out
  target/wpt.proximity.results --timeout 20 --details`), record wall time, and
  compare with `tests/zip-expectations/wpt.proximity.expectations` using
  `--complete`.
- Capture the first exception of each failing file with `--details`:
  `idlharness.https.window.js` failures by missing interface, and the exact
  `TypeError` thrown in each of the two runtime files.
- Gate: `zip-conformance compare --complete` is green on the baseline and the
  two fast suites (`url/`, html5lib) stay green.

## Phase 1: the Generic Sensor base interfaces

- Add a `zip-js` feature module that installs, only in secure contexts:
  - `Sensor`, an `EventTarget` subclass with an illegal constructor,
    `activated`, `hasReading`, `timestamp` read-only accessors,
    `start()` and `stop()` methods, and the `onreading`, `onactivate`,
    `onerror` event-handler accessors;
  - `SensorErrorEvent`, a `constructor(type, init)` event class with
    `readonly attribute DOMException error`, validated against
    `SensorErrorEventInit`.
  - the `SensorOptions` dictionary is IDL only and adds no global.
- In an insecure context, neither `Sensor` nor `SensorErrorEvent` is a global.
- Gate: the `generic-sensor/idlharness.https.window.js` failure count drops
  for the Generic Sensor part, and `generic-sensor/SensorErrorEvent-constructor.https.html`
  is re-checked as an extra gate (it should pass 2/2; do not update its
  expectation file in this plan unless the whole area is re-run and recorded).
- Gate: `proximity/ProximitySensor_insecure_context.html` still passes.

## Phase 2: `ProximitySensor`

- Add `ProximitySensor : Sensor` in a `zip-js` module, secure-context only:
  - constructor `(optional SensorOptions sensorOptions = {})`, with
    `name = "ProximitySensor"` and `length = 0`, that builds a real object
    with the `ProximitySensor.prototype` and `Sensor.prototype` chain;
  - invalid `frequency` values (`'invalid'`, `NaN`, `Infinity`, `-Infinity`,
    `{}`) throw `TypeError`, matching `SensorOptions` conversion and the
    `generic-sensor-tests.js` case;
  - `distance`, `max`, `near` as read-only prototype getters returning `null`
    until a reading exists;
  - `Symbol.toStringTag` `"ProximitySensor"`.
- Add `"Sensor"`, `"SensorErrorEvent"` and `"ProximitySensor"` to
  `hide_interfaces`.
- Gate: `proximity/idlharness.https.window.js` passes whole (16/16). Fix every
  remaining assertion against the IDL, not by test-specific stubs. Expect the
  work to be in the prototype chain, the constructor shape, the nullable
  attribute types and the `[SecureContext, Exposed=Window]` exposure.
- Gate: run `generic-sensor/idlharness.https.window.js` once as an extra
  check and report its count; do not claim a worker test.
- Gate: the whole `proximity` scope, compared with `--complete`.

## Phase 3: the runtime sensor files (blocked)

This phase is not started by this plan. It is listed so the next agent knows
the boundary.

- `ProximitySensor.https.html` and `ProximitySensor-iframe-access.https.html`
  need a virtual sensor backend in `tests/tools/wpt-harness` (permission state
  and virtual sensor commands backed by a mock sensor that feeds the realm)
  and a fix upstream for the call-signature mismatch. Editing `tests/wpt` is
  forbidden, so the second part cannot be done here.
- Write a separate plan for the virtual sensor backend if the harness is to
  gain it. Until then both files keep a `fail` line whose reason states:
  - the upstream test calls the generic-sensor helpers with the old string
    signature;
  - the harness has no virtual sensor backend.
- Do not add a test-only `test_driver` stub to make the file exit early with
  a passing state.

## Phase 4: record and completion

- After the full `proximity` run, the area has **2 pass, 1 fail, 0 skip, 1
  remaining**. Remove the `idlharness` `fail` line from
  `tests/zip-expectations/wpt.proximity.expectations` and keep the two
  runtime lines with an updated reason (tests and counts from the fresh run).
- Regenerate `docs/conformance/proximity.md` from the fresh run with
  `tests/tools/conformance-pages.py`, and update the global table in
  `docs/conformance/README.md` only if the whole-suite score moves (one
  document file moves it; take the numbers from the run).
- Update the `zip-js` topic file that owns interfaces and secure-context
  exposure, plus `agents/script-modules.md` for the new module and its install
  order.
- Record the real limitations in `docs/conformance/gaps.md`: no proximity
  sensor source, no reading, no permission prompt, and no virtual sensor
  backend in the harness; the two runtime files stay blocked with the
  upstream call-signature mismatch.
- Run `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets
  -- -D warnings`, `npm run verify` in `zip-js/`, the two fast suites and the
  `proximity` scope compare.
- Gate: workspace checks green, fast suites green, and no upstream case
  edited.

## Work order

| Step | Gate (run before and after) | Expected gain |
|---|---|---|
| 0. Fresh baseline | `proximity` scope run and compare with `--details` | exact counts and first failure messages recorded |
| 1. `Sensor` and `SensorErrorEvent` | `generic-sensor` IDL checks, `SensorErrorEvent` constructor, insecure context | base IDL surface present |
| 2. `ProximitySensor` | `proximity/idlharness.https.window.js` | 16/16 tests pass |
| 3. Runtime files | blocked: upstream call-signature mismatch, no virtual sensor backend | reason recorded, no gain yet |
| 4. Record sync | whole `proximity` run and compare | 2 pass, 1 fail; gaps recorded |

Every step follows the same ritual as the other areas: the filtered run before
the change is the failing test (§16), then the touched crate's checks
(`cargo fmt --check`, `cargo clippy -p zip-js --all-targets -- -D warnings`,
the `zip-js` TypeScript build and verify), the area compare, and the
expectation file and record updated in the same change. The two fast suites
stay green before every commit.

## Risks

- **Imitating a sensor with constants.** The IDL harness only checks the
  surface, and the runtime files cannot run. Returning made-up readings or
  firing `activate`/`reading` events would be speculative and untested. Keep
  the attributes `null` and `activated` false and record the gap.
- **Installing in insecure contexts.** The insecure-context file passes today
  because the interface is absent. Adding `ProximitySensor` unconditionally
  would break that file. Gate on `isSecureContext`.
- **Using `Sensor` in a worker.** The IDL is `Exposed=(DedicatedWorker,
  Window)`, but the harness does not run a worker case for this area. Decide
  by reading the worker install code whether worker exposure is cheap and
  correct; do not claim a worker test passed.
- **Touching the `generic-sensor` area.** Its `idlharness` also includes
  `Accelerometer`, which this plan does not add. Its expectation file and
  record page must not move unless its full area run moves. Use it only as a
  check.
- **Faking the virtual sensor driver.** A permissive `test_driver` stub that
  resolves sensor commands would turn real failures into hidden passes and
  could affect `generic-sensor` and other sensor areas. Keep the backend out
  of this plan.
- **Upstream test mismatch.** The two runtime files do not match the helper
  signatures at this pin. Confirm the exact exception in Phase 0 and state it
  in the expectation reason; never patch the test.

## Done when

- `zip-conformance compare --complete` is green for `proximity/` with
  `idlharness.https.window.js` and `ProximitySensor_insecure_context.html`
  passing whole, and the two runtime files staying as recorded failures with
  the updated reason (2 pass, 1 fail, 0 skip).
- `docs/conformance/proximity.md` and the global table carry counts from the
  fresh run, and `tests/zip-expectations/wpt.proximity.expectations` matches.
- `zip-js` invariants and `docs/conformance/gaps.md` state the missing sensor
  source, the missing permissions prompt and the missing virtual sensor
  backend.
- Workspace checks, the `zip-js` build and verify, and the two fast suites
  pass, and no upstream case was edited.

## Not this plan

- A virtual sensor backend in `tests/tools/wpt-harness`, the WebDriver BiDi
  permission and virtual sensor commands, and the reading pipeline (frequency
  capping, shared platform sensor, visibility stashing, iframe permissions
  policy): needs its own plan and a real mock sensor source.
- Real hardware proximity data, a permission prompt or a permissions store
  change: no pinned WPT case can run here and the engine has no host sensor.
- The other generic sensor interfaces (`Accelerometer`, `Gyroscope`,
  `AmbientLightSensor`, orientation sensors) and the `generic-sensor/` record:
  only regression checks when shared `Sensor` code changes.
- Any brick under `third-party/`, the engine or the shell: this needs only the
  page JavaScript surface.

## Continuation plan: the sensor runtime (phases 5–8)

Added on 2026-12-23, after phases 0, 1, 2 and 4 were merged. Phases 0–4 are
closed. This continuation lists what it takes to go further.

### Boundary at this pin

- `proximity/` has nothing reachable left at pin `3d7a5a5`. Its two runtime
  files call `runGenericSensorTests('ProximitySensor', ...)` and
  `run_generic_sensor_iframe_tests('ProximitySensor')` with the old string
  signature, while the pinned helpers take an object. They throw before they
  register a test in every browser. Never edit `tests/wpt`.
- No change in `zip-js` can move the `proximity/` score at this pin. A
  proximity-only task can only confirm the baseline and keep the record
  honest.
- The reachable work is the Generic Sensor runtime that the blocked files
  exercise, shared with `accelerometer/`, `ambient-light/`, `gyroscope/`,
  `magnetometer/`, `orientation-sensor/` and `orientation-event/`. Those
  areas call the helpers with the current object signature and have 19 to 38
  failing tests each. When they pass on that runtime, the proximity runtime
  files need no new engine code: they pass if and when the WPT pin updates.

### Phase 5: a fresh baseline and an honest record

No behavior change.

- Run `tests/tools/run-subdir.sh proximity --details` (or the harness command
  with `--timeout 20 --details`), record wall time, and compare with
  `tests/zip-conformance compare --complete` on
  `tests/zip-expectations/wpt.proximity.expectations`.
- Confirm the two runtime files stay `0 tests` and record the exact exception
  in the expectation reason: the upstream call-signature mismatch, and the
  missing virtual sensor backend.
- Gate: `compare --complete` is green, the two fast suites (`url/`, html5lib)
  are green, and no number in `docs/conformance/` changes.

### Phase 6: the sensor reading pipeline in `zip-js`

Make `zip-js/src/sensors.ts` a real Generic Sensor implementation over a host
sensor source, not a surface with null attributes.

- Clone `Sensor`/`SensorErrorEvent`/`ProximitySensor` work the same way for
  every sensor type in the module. Read the spec state machine before coding:
  `start()` and `stop()`, `activated`, `hasReading`, `timestamp`, the
  `activate`, `reading` and `error` events, the `on*` handler dispatch, and
  the reading attributes (`distance`/`max`/`near`, accelerometer axes).
- Permission check on `start()` through the existing `navigator.permissions`
  store (the four sensor names are already accepted): `denied` fires `error`
  with `NotAllowedError`, `granted` connects to the sensor.
- Construction checks: the permissions policy (`SecurityError` when the
  document or its frame is disallowed) and the `SensorOptions` checks already
  present.
- Frequency rules: default 60 Hz cap, clamp to the platform sensor's
  `minSamplingFrequency` and `maxSamplingFrequency`, and one shared platform
  sensor per sensor type that takes the highest requested frequency of its
  active sensors.
- Visibility and focus rules: stash readings while the document is hidden,
  deliver the stashed reading after `visibilitychange`, and suspend a sensor
  in an unfocused frame. These need `document.hidden`/`visibilityState` and
  a focused-frame notion. Check which of them the engine and the harness have
  before writing code; add only the host state they lack, in `zip-engine` if
  it is page state.
- Sensor source boundary: the page side asks a host hook on the page/window
  host for sensor readings, as `EyeDropper` uses `WindowHost`. The headless
  harness and CLI have no sensor, so the hook answers "no sensor" and
  `start()` fires `NotReadableError`. The virtual sensor lives only behind
  that hook (Phase 7). No mock behavior belongs in `zip-js`.
- Gate: no pinned `proximity/` file covers this, so the gate is
  `accelerometer/Accelerometer.https.html` after Phase 7, plus
  `proximity/idlharness.https.window.js` and
  `proximity/ProximitySensor_insecure_context.html` staying green, and
  `generic-sensor/` staying 2 pass.

### Phase 7: the virtual sensor backend in `tests/tools/wpt-harness`

- Fill the driver commands the sensor helpers call: `test_driver.click`
  (exists), `test_driver.bidi.permissions.set_permission`,
  `create_virtual_sensor`, `update_virtual_sensor`, `remove_virtual_sensor`
  and `get_virtual_sensor_information`, in `src/harness.js` and
  `src/runner/frame_driver.rs`.
- The backend is a per-file mock sensor store (sensor type, connection state,
  min/max frequency, current reading and timestamp). It answers the driver
  commands and feeds the Phase 6 host hook; it is test-driver state, never an
  engine API. Add `minimize_window` and focus control only if Phase 6 needs
  them, and document any new bridge in `tests/tools/wpt-harness/AGENTS.md`.
- Gate: `accelerometer/Accelerometer.https.html` and its sibling runtime files
  move from `1 passed, 19 failed` toward passing; `generic-sensor/` stays
  2 pass; `proximity/` stays at its baseline; record every area that moves.

### Phase 8: close proximity when the pin moves

- When the WPT pin is updated and the two `proximity/` runtime files use the
  object signature, rerun the `proximity` scope. If Phase 6 and Phase 7 are
  complete, they should pass with no proximity-specific code. Update
  `wpt.proximity.expectations`, regenerate `docs/conformance/proximity.md` and
  the global table from that run.
- If the pin does not move, keep both runtime files as recorded failures and
  keep the reason in `docs/conformance/gaps.md` (upstream signature mismatch,
  virtual sensor backend state). Do not fake a bypass.

### Work order

| Step | Gate (run before and after) | Expected gain |
|---|---|---|
| 5. Baseline and record | `proximity` scope compare `--complete`, `--details` | exact counts and exception recorded |
| 6. Reading pipeline in `zip-js` | `proximity` IDL and insecure-context stay green; `generic-sensor` stays 2 pass | spec state machine and host sensor hook |
| 7. Virtual sensor backend | `accelerometer/Accelerometer.https.html`, sibling runtime files | runtime sensor tests start to pass outside `proximity/` |
| 8. Close `proximity` on a new pin | whole `proximity` scope compare `--complete` | 3 pass, 0 fail if upstream is fixed |

### Risks

- **Working on proximity alone.** No proximity file can pass at this pin.
  Every phase that changes behavior must name the sibling area that proves
  it.
- **Adding a test-only stub in `zip-js`.** The virtual sensor belongs to the
  harness and reaches the page through a host hook. A constant reading or a
  fake event in `zip-js` would be speculative and would hide the missing
  source.
- **Broad scope creep.** The runtime is shared by several areas; keep each
  phase scoped to the shared `Sensor` code and the harness driver, and do not
  change an area's expectation file until its own run moves.
- **Engine contact.** Phase 6 may need `document.hidden`, frame focus or a
  permissions-policy check from `zip-engine`; add the smallest page-state
  hook that proves it with a WPT case, and keep the brick boundaries.

## Plan toward 100 %: phases 9–13

Added on 2026-12-23, after phases 5, 6 and 7 were merged. The goal is every
`proximity/` test file passing: the three `.html` files of the record
(`ProximitySensor_insecure_context.html`, `ProximitySensor.https.html` and
`ProximitySensor-iframe-access.https.html`) and the `.window.js` IDL test
`idlharness.https.window.js`. The fresh `target/wpt.proximity.results` has
2 pass (`ProximitySensor_insecure_context.html` and
`idlharness.https.window.js`) and 2 fail (`ProximitySensor.https.html` and
`ProximitySensor-iframe-access.https.html`). The two failures are the whole
remaining gap.

Read all of this section before starting. Phases 10 to 12 can run before the
WPT fix, but the area cannot reach 100 % until phase 9 is merged upstream and
the checkout moves to a revision that contains it.

### What blocks 100 % at this pin

Checked against `tests/wpt` at pin `3d7a5a5` and against WPT `master` on
2026-12-23. Upstream `master` still has the same stale files.

1. `proximity/ProximitySensor.https.html` calls
   `runGenericSensorTests('ProximitySensor', kReadings,
   verifyProximitySensorReading, ['proximity'])`. The pinned
   `generic-sensor/generic-sensor-tests.js` takes `(sensorData, readingData)`
   where `sensorData` is an object `{sensorName, permissionName,
   testDriverName, permissionsPolicyNames}`. A string throws `TypeError` in
   `validate_sensor_data` before any test registers. Also
   `verifyProximitySensorReading` is not defined anywhere in the checkout, and
   `kReadings` uses array rows and unrounded expectations.
2. `proximity/ProximitySensor-iframe-access.https.html` calls
   `run_generic_sensor_iframe_tests('ProximitySensor')`. The helper now takes
   `(sensorData, readingData)`; `validate_reading_data(undefined)` throws before
   any test registers. It also lacks the `testdriver.js?feature=bidi` and
   `testdriver-vendor.js` scripts that the `accelerometer/` files load.
3. `generic-sensor/generic-sensor-permissions-policy-test.sub.js` has no
   `ProximitySensor` entry in `permissions_policies`, so
   `get_permissions_policies_for_sensor('ProximitySensor')` returns `undefined`
   and `.join(...)` throws. The spec feature name is `proximity-sensor`
   (Proximity Sensor spec §4), not `proximity`.
4. `generic-sensor/resources/generic-sensor-helpers.js` maps
   `ProximitySensor` to `['x', 'y', 'z']` in
   `get_sensor_reading_properties`, not to `['distance', 'max', 'near']`.
5. The Proximity Sensor spec (`https://www.w3.org/TR/proximity/`) gives the
   interface permission name `proximity`, virtual sensor type `proximity`,
   feature name `proximity-sensor`, and a reading with `distance`, `max` and
   boolean `near`. The current `zip-js/src/sensors.ts` checks
   `policyAllows('proximity')` and transforms array rows, and its generic
   rounding rounds every numeric reading to one decimal.
6. The harness has no frame-side `test_driver` bridge for
   `generic-sensor/resources/iframe_sensor_handler.html`: the child calls
   `test_driver.set_test_context(window.parent)`,
   `test_driver.message_test({command, result})` and
   `test_driver.bidi.permissions.set_permission(...)`. `frame_driver.rs` fills
   only the cookie and click commands. The iframe test also loads the handler
   from a cross-origin `www1` origin.
7. `zip-js/src/sensors.ts` has no focused-frame model. It stashes readings for
   a hidden document, but it does not suspend sensors in unfocused frames.
   The iframe test calls `window.focus()` and `iframe.contentWindow.focus()`
   and expects only the focused frame to receive readings, with no crash after
   the frame is removed or after `start()` in a non-fully-active document.
8. The iframe test needs the `iframe.allow` permissions policy of the
   embedding frame, including `proximity-sensor; focus-without-user-activation;`,
   to reach the child realm. `policyAllows` reads `globalThis.frameElement`,
   which is not a reliable cross-origin input; the child realm needs the
   inherited policy from the frame load.

### Phase 9 — repair the upstream proximity tests (blocking)

No edit under `tests/wpt`. Work in a branch or fork of
`web-platform-tests/wpt` and open a pull request. Do not commit the patch into
`tests/wpt`.

- Update `proximity/ProximitySensor.https.html` to the current helper:
  define `kSensorData = {sensorName: 'ProximitySensor', permissionName:
  'proximity', testDriverName: 'proximity', permissionsPolicyNames:
  ['proximity-sensor']}` and a `kReadings` with object readings
  `{distance: 1.12345, max: 2.12345, near: true}` (and the expected readings
  the spec and WPT agree on), then call
  `runGenericSensorTests(kSensorData, kReadings)`. Remove the undefined
  `verifyProximitySensorReading` argument.
- Update `proximity/ProximitySensor-iframe-access.https.html` to load
  `testdriver.js?feature=bidi`, `testdriver-vendor.js` and a shared
  `resources/sensor-data.js` (or inline `kSensorData` and `kReadings`), then
  call `run_generic_sensor_iframe_tests(kSensorData, kReadings)`.
- Add `ProximitySensor: ['proximity-sensor']` to
  `generic-sensor/generic-sensor-permissions-policy-test.sub.js` and fix
  `get_sensor_reading_properties` for `ProximitySensor` to return
  `['distance', 'max', 'near']`.
- Decide with the WPT run whether the expected readings keep the raw values
  or the rounded values. Keep Zip aligned with the merged upstream test; do
  not add a Zip-only tolerance.
- Gate: the upstream pull request is merged and its CI is green; the pinned
  checkout contains the merged revision. Until then, record the blocker in
  `docs/conformance/gaps.md` and keep the two `fail` lines in
  `tests/zip-expectations/wpt.proximity.expectations` with the exact missing
  upstream fix. If upstream does not accept the patch, 100 % is unreachable
  under §16 without editing a suite test; stop and report that limit instead
  of adding a bypass.

### Phase 10 — the frame driver and cross-origin sensor frames

Make `iframe_sensor_handler.html` work in a frame realm, cross-origin
included.

- In `tests/tools/wpt-harness/src/runner/frame_driver.rs`, fill the commands
  the handler calls from the frame realm: `set_test_context` (remember the
  target parent window), `message_test` (post `{command, result}` or
  `{command, error}` to that parent with `postMessage`, so the page's
  `send_message_to_iframe` listener resolves), and
  `driver.bidi.permissions.set_permission` (write the top window permission
  store, as the page driver does). Make the `testdriver.js?feature=bidi`
  object expose the same `bidi.permissions` namespace in a frame. Keep the
  virtual sensor store in the top window state, where `zip-js/src/sensors.ts`
  already reads it.
- Check the cross-origin frame path: the `www1` frame needs its own origin,
  working cross-origin `postMessage` with plain-object clone, working
  `contentWindow.focus()` from the parent, and the `iframe.allow` attribute
  visible to the frame-load policy decision. Do not widen same-origin access
  just to pass the test.
- Gate: run `accelerometer/Accelerometer-iframe-access.https.html` (its
  sibling file already calls the new object-signature helper) with
  `--details` and confirm its tests register and its messages reach the page;
  this is the bridge gate before the proximity pin moves. Run the
  `generic-sensor/` scope and confirm it stays 3 pass. Do not change the
  accelerometer expectation or record page unless its whole area run moves.

### Phase 11 — permissions policy and the focused frame area

Implement the two frame rules the iframe test checks.

- Rename the ProximitySensor policy feature check to `proximity-sensor` in
  `zip-js/src/sensors.ts`, keeping the permission name `proximity`. Pass the
  embedding frame's inherited policy to the child realm instead of reading
  cross-origin `frameElement`: default allowlist `self`, `'none'` disallows,
  and an explicit `allow` delegation permits the cross-origin child. Keep the
  `srcdoc` policy cases of `generic-sensor-tests.js` passing.
- Add focused browsing-context state for `window.focus()` and
  `iframe.contentWindow.focus()` (parent, same-origin child and cross-origin
  child) and make sensors suspend delivery in an unfocused frame area. Model
  the spec Focused Area rules before coding; the pinned tests expect an
  unfocused cross-origin iframe sensor not to update, while same-origin frames
  both update when one is focused. On a detached frame with an active sensor,
  clean up without a crash; `start()` in a non-fully-active document must not
  crash.
- Gate: `accelerometer/Accelerometer-iframe-access.https.html` (same helper,
  same focus and policy paths) reports improving tests, and the proximity
  iframe file after phase 9 moves from 0 registered tests to its real count.
  Also keep `accelerometer/Accelerometer.https.html` at 20/20 and the two fast
  suites green.

### Phase 12 — ProximitySensor reading semantics

- Transform proximity readings as the spec states: keys `distance`, `max` and
  boolean `near`; accept the WebDriver object shape the updated helper sends.
  Apply one-decimal rounding only where the sensor tests require it
  (Accelerometer expects `1.1`); keep the precision the merged Proximity test
  expects.
- Keep `distance` and `near` `null` until a reading exists.
- Gate: after phase 9's pin, `proximity/ProximitySensor.https.html` passes all
  its subtests with `--details`; `generic-sensor/` and
  `accelerometer/Accelerometer.https.html` stay green. If a proximity reading
  rule has no pinned case and no sibling case, record it in
  `docs/conformance/gaps.md` instead of inventing one.

### Phase 13 — record and close proximity

- Run the whole `proximity` scope with `--details` and compare with
  `tests/zip-expectations/wpt.proximity.expectations --complete`. Remove the
  remaining `fail` lines only when the files pass whole; keep any failure with
  its real reason and count.
- Regenerate `docs/conformance/proximity.md` with
  `tests/tools/conformance-pages.py`, update the global table in
  `docs/conformance/README.md` only if the whole-suite score moves, and record
  the new numbers in the report. Fix the summary line of the proximity page
  from the same run if it disagrees with the table.
- Update `docs/conformance/gaps.md`: remove the upstream signature blocker,
  keep the limits that remain (no hardware proximity source outside the
  harness, no permission prompt, no worker exposure; the virtual sensor is
  test-driver state). Update the `zip-js` topic file for the sensor runtime
  and `tests/tools/wpt-harness/AGENTS.md` for the frame driver commands.
- Run `cargo fmt --all -- --check`,
  `cargo clippy --workspace --all-targets -- -D warnings`, the `zip-js`
  `npm run verify`, the `proximity` scope compare and the two fast suites
  (`url/` and html5lib). Commit and push only validated work.
- Done: 3 scored `.html` files pass, `idlharness.https.window.js` passes,
  0 fail, 0 skip in the scope compare, and the record, expectations and gap
  notes all match the fresh run.

### Work order

| Step | Gate (run before and after) | Expected gain |
|---|---|---|
| 9. Upstream repair | upstream PR merged, new pin, `proximity` run registers tests | removes the `0 tests` crash, the true long pole |
| 10. Frame driver and cross-origin frame | `accelerometer/Accelerometer-iframe-access.https.html`, `generic-sensor/` | iframe handler messages and permissions work |
| 11. Policy and focused frame | `accelerometer/Accelerometer.https.html` and its iframe file, then `proximity/ProximitySensor-iframe-access.https.html` | unfocused-frame suspension and allow policy |
| 12. Proximity reading semantics | `proximity/ProximitySensor.https.html`, `accelerometer/Accelerometer.https.html` | distance/max/near values and precision |
| 13. Record and close | full `proximity` scope compare `--complete`, workspace checks | 3/3 scored pass, 0 fail, 0 skip |

### Risks

- **Upstream is the long pole.** The pinned files and current `master` still
  fail in every browser. Track the upstream PR; if it is not merged, the first
  line of this plan is not achievable without violating the no-test-edit rule.
- **Faking the frame bridge.** A permissive `message_test` or permission stub
  that resolves everything would hide missing cross-origin or focus support
  and could break `accelerometer/` or `generic-sensor/`. Keep every command
  tied to real frame state and gate it with the sibling area.
- **Wrong feature name.** The spec feature is `proximity-sensor`, while the
  permission and virtual sensor type stay `proximity`. Do not rename all
  three together.
- **Rounding mismatch.** Object readings and the generic rounder can conflict
  with the proximity expectations. Resolve it with the merged WPT case, not
  with a special tolerance in the engine.
- **Stale record arithmetic.** The proximity summary line and table do not
  agree today. Take the phase 13 numbers from the fresh run before changing
  the page or the global table.
