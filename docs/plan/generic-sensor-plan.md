# The generic-sensor work plan

This plan finishes the `generic-sensor/` area on top of the surface added by
[`proximity-plan.md`](proximity-plan.md). Test rules stay in §16
([`07-testing.md`](../07-testing.md)): the suite is the test, no upstream case
changes, and every count comes from a run. The change stays in `zip-js`.

## Status

Done on 2026-12-23 at pin `3d7a5a5`: all three files pass. `Sensor`,
`SensorErrorEvent`, `Accelerometer` and `ProximitySensor` exist in secure page
and frame realms, and `navigator.permissions.query` accepts the four sensor
permission names. The area is 2 pass, 0 fail, 0 skip. The limits are in
[`conformance/gaps.md`](../conformance/gaps.md).

## Where generic-sensor stood

From the record at pin `3d7a5a5`, before this work:

- **2 document files, 0 pass, 2 fail.**
- `SensorErrorEvent-constructor.https.html` (`2 tests, 0 passed, 2 failed`):
  checks `SensorErrorEvent.length === 2`, the `TypeError` without the init
  dict, and `type`/`error` on a constructed event.
- `generic-sensor-permission.https.html` (`8 tests, 0 passed, 8 failed`):
  for `accelerometer`, `gyroscope`, `magnetometer` and `ambient-light-sensor`,
  sets the permission through `test_driver.set_permission` and checks
  `navigator.permissions.query({name})` returns a `PermissionStatus` with the
  set state. The harness driver calls `windowState.permissionSet`, but
  `permissions.ts` rejected every name outside `push`, `notifications` and
  `storage-access`.
- `idlharness.https.window.js` (`36 tests, 2 passed, 34 failed`): checks the
  `generic-sensor.idl` surface and builds `new Accelerometer()` to check the
  `Sensor` base interface. `Sensor` and the `Accelerometer` constructor were
  missing.

## What was done

1. The `proximity` work added `Sensor` and `SensorErrorEvent` in
   `zip-js/src/sensors.ts`. That fixed the constructor file (2/2) and most of
   the IDL harness.
2. Added `Accelerometer : Sensor` in the same module: constructor with the
   `AccelerometerSensorOptions` frequency and `referenceFrame` enum checks,
   read-only `x`, `y` and `z` getters that return `null`, and its global. The
   harness can now build an `Accelerometer` and check that `Sensor` is its base
   interface.
3. Added `accelerometer`, `gyroscope`, `magnetometer` and
   `ambient-light-sensor` to the accepted `navigator.permissions.query`
   names. These are permission names only: no sensor is started and no prompt
   exists.
4. Removed all three `fail` lines from
   `tests/zip-expectations/wpt.generic-sensor.expectations`, refreshed
   `docs/conformance/generic-sensor.md` and the global table, and recorded the
   limits in `docs/conformance/gaps.md`.

## Not this plan

- Real sensor readings, permission prompts and permissions-policy checks.
- `LinearAccelerationSensor`, `GravitySensor`, the other sensor interfaces and
  worker exposure.
- A virtual sensor backend in `tests/tools/wpt-harness`; it needs its own plan.
