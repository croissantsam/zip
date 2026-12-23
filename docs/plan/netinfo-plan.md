# The netinfo work plan

This plan brings the `netinfo/` area from its recorded baseline to 100 % of its
in-scope test files. The test rules stay in §16
([`07-testing.md`](../07-testing.md)): the suite is the test, no upstream case
changes, and every count comes from a run. The engine boundary stays in
[`03-architecture.md`](../03-architecture.md): `navigator.connection` and its
objects are realm state in `zip-js`; the shell and `zip-ffi` see nothing new.

## Status

Done on 2026-12-23 at pin `3d7a5a5`: phases 0 to 3. `NetworkInformation` and
`navigator.connection` exist in page, frame and worker realms, with constant
values and the `onchange` handler. `netinfo/netinfo-basics.html` passes 6/6,
`netinfo/idlharness.any.js` passes 39/39, and the related
`savedata/idlharness.any.js` passes 5/5. The expectation file has no `fail`
lines and the record pages are updated. The constant-value and no-`change`-event
limit is in [`conformance/gaps.md`](../conformance/gaps.md).

## Where netinfo stands

Taken from `target/wpt.netinfo.results` and
`tests/zip-expectations/wpt.netinfo.expectations` at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753` on 2026-12-22:

- `netinfo/` holds **1 in-scope test file**: **0 pass, 1 fail, 0 skip, 1
  remaining** (0.0 % of all remaining).
- The recorded document test is `netinfo/netinfo-basics.html`
  (`6 tests, 0 passed, 6 failed`). It checks:
  - `navigator.connection.type` is one of the nine `ConnectionType` values;
  - `navigator.connection.saveData` is a boolean;
  - `navigator.connection.downlinkMax >= 0`;
  - `navigator.connection.effectiveType` is one of `slow-2g`, `2g`, `3g`, `4g`;
  - `navigator.connection.rtt` is in `[0, 3000]` and a multiple of 50;
  - `navigator.connection.downlink * 1000` is in `[0, 10000]` and a multiple
    of 50 kbps.
- The expectation file also carries a `fail` line for the script test
  `netinfo/idlharness.any.js` (`39 tests, 17 passed, 22 failed`). A `.any.js`
  file is not counted in the area page, which counts documents only, but it
  gates `zip-conformance compare` for the area. It checks the `netinfo.idl`
  surface over `['html', 'dom']`:
  - `Navigator includes NavigatorNetworkInformation`, with `[SameObject]
    readonly attribute NetworkInformation connection`;
  - `WorkerNavigator includes NavigatorNetworkInformation`;
  - `NetworkInformation : EventTarget` is exposed on `(Window, Worker)`;
  - its members `type`, `effectiveType`, `downlinkMax`, `downlink`, `rtt` and
    `onchange`.
- `netinfo` runs through `tests/tools/run-longtail.sh` and
  `tests/tools/run-subdir.sh` (`tests/tools/longtail-areas.txt`).
- The spec is `https://wicg.github.io/netinfo/` (`META.yml`).
- Related: `savedata/idlharness.any.js` also loads the `netinfo` IDL and adds
  `NetworkInformation: ['navigator.connection']`. `savedata` has no expectation
  file, is not in `tests/tools/longtail-areas.txt`, and has no record page yet.
  It is a useful extra gate for Phase 2, not part of this area's score.

What the engine already has:

- Every page, frame and worker realm has a `navigator` object. `zip-js`'s
  service-worker module (`src/sw/js/10-container.ts`) installs the `Navigator`
  interface object on a document realm and `WorkerNavigator` on a worker realm,
  and sets the navigator object's prototype to it. `src/bindings/mod.rs`
  `hide_interfaces` hides interface globals from `for...in`.
- `EventTarget` and its `addEventListener`/`removeEventListener` helpers exist,
  and an `EventHandler` attribute is already modeled by `BroadcastChannel`
  (`onmessage` in `src/broadcast.rs`).
- The harness serves `/resources/WebIDLParser.js` (rewritten to the bundled
  `webidl2.js`) and the `interfaces/*.idl` files, so `idlharness.any.js` runs
  and already passes 17 of its 39 assertions (the `Navigator`/`HTML`/`DOM`
  baseline ones).

What the engine is missing:

- **No Network Information API at all.** `navigator` has no `connection`
  getter, `globalThis.NetworkInformation` does not exist, and no realm holds a
  `NetworkInformation` object.
- **`saveData` is part of the same object.** `netinfo-basics.html` reads
  `navigator.connection.saveData`, which the Save Data API adds to
  `NetworkInformation` through `NetworkInformationSaveData` in `savedata.idl`.
  It is not in `netinfo.idl`, so an implementation of `netinfo.idl` alone still
  fails 1 of the 6 basics tests.
- **No `onchange` event handler support on that interface**, and no event
  source changes the values.

## Decisions, before any code

1. **Answer constant values; do not invent a network-quality model.** The
   engine has no measurement of connection type or quality, and no WPT case
   here checks a change event or a host-provided value. Use fixed, in-range
   values that are legal for a browser with unknown network conditions and
   document them: `type = "unknown"`, `effectiveType = "4g"`,
   `downlinkMax = 10`, `downlink = 10` (Mbps, so 10,000 kbps), `rtt = 50`,
   `saveData = false`. Every value sits inside the bounds
   `netinfo-basics.html` checks. Do not add a network probe, a `zip-net`
   measurement, a host bridge or a `change` event source.
2. **Model the IDL surface, not just the two tests.** `NetworkInformation` is
   an interface object with an illegal constructor, a prototype whose parent
   is `EventTarget.prototype`, `Symbol.toStringTag` `"NetworkInformation"`, and
   read-only accessor properties for its attributes. `onchange` is a real
   event-handler accessor (getter returns `null` or the stored function;
   setter swaps the listener), with no event ever fired. `navigator.connection`
   is a getter on `Navigator.prototype` and `WorkerNavigator.prototype`, not a
   data property on `navigator`, so the `SameObject` and `readonly` rules hold
   and mixin installation matches the IDL.
3. **One instance per realm, returned by the getter.** The `[SameObject]`
   attribute must return the same object on every read
   (`navigator.connection === navigator.connection`), and the prototype chain
   must make `navigator.connection instanceof NetworkInformation` and
   `instanceof EventTarget` true.
4. **Keep the change in `zip-js` only.** No `zip-net`, `zip-engine`, `zip-ffi`
   or `zip-shell` change is needed for the area to reach 100 %. No brick under
   `third-party/` is involved.
5. **Respect module install order.** `sw::install` creates `Navigator` and
   `WorkerNavigator` and replaces the prototype of `navigator`. A new netinfo
   module must run after it in `realm/session.rs`, `realm/frames.rs` and
   `worker/install.rs`, and add `connection` to the existing prototypes rather
   than create new `Navigator` constructors. Add `NetworkInformation` to the
   `hide_interfaces` name list.
6. **Use the TypeScript fragment rules if the module is written in TS.**
   Prefer one small `src/netinfo.ts` module with `install(scope)` following
   the feature-module contract in `src/lib.rs` and
   `agents/script-modules.md`; add its bundle to `scripts/bundles.json`, then
   run `npm run build`, `npm run verify` and the crate checks. No new
   `globalThis.__zip*` bridge is needed because no host data is read.

## Phase 0: a fresh baseline

No behavior change. Only honest numbers and the first failure messages.

- Run `tests/tools/run-subdir.sh netinfo` (or
  `cargo run -p zip-wpt-harness -- netinfo --out
  target/wpt.netinfo.results --timeout 20 --details`), record wall time, and
  compare with `tests/zip-expectations/wpt.netinfo.expectations` using
  `--complete`.
- Confirm the per-file details match the record: `netinfo-basics.html` 6
  failed; `idlharness.any.js` 17 passed, 22 failed. Keep the first failure of
  each file in the report so Phase 2 can check its 22 failures against the IDL
  list above (missing interface, mixin member, prototype, toStringTag, event
  handler, enum validation).
- Gate: `zip-conformance compare --complete` is green on the baseline and the
  two fast suites (`url/`, html5lib) stay green.

## Phase 1: the `NetworkInformation` object and values

- Add the `NetworkInformation` interface object in a new `zip-js` feature
  module installed in page, frame and worker realms after `sw::install`:
  illegal constructor (throws `TypeError`), prototype inheriting
  `EventTarget.prototype`, `constructor` property, `Symbol.toStringTag`.
- Define one object per realm with the constant attributes from Decision 1:
  `type`, `effectiveType`, `downlinkMax`, `downlink`, `rtt` and `saveData` as
  enumerable, configurable, read-only getters. `onchange` uses the
  event-handler accessor pattern (`null` by default, setter stores one
  function and swaps the listener).
- Define `connection` on `Navigator.prototype` (page/frame realms) and
  `WorkerNavigator.prototype` (worker realms) as an enumerable, configurable
  getter returning the realm's single instance. Make the getter throw
  `TypeError` for a receiver that is not the realm's `navigator`, as other
  navigator members do. Ensure `navigator.connection` is not an own data
  property of `navigator`.
- Add `"NetworkInformation"` to the `hide_interfaces` name list so the
  interface object is not enumerable.
- Do not touch the `navigator` object created in `window/js/events.ts` or
  `worker/js/preamble.ts`; the prototype getter serves every realm.
- Gate: `netinfo/netinfo-basics.html` passes whole (6/6), and
  `navigator.connection === navigator.connection`,
  `navigator.connection instanceof EventTarget` and the prototype property
  checks hold in the realm.

## Phase 2: the IDL harness surface

- Run `netinfo/idlharness.any.js` with `--details` and fix every remaining
  assertion against the actual spec, not by test-specific stubs. Expect the
  work to be in:
  - the `Navigator` mixin relationship: `connection` on `Navigator.prototype`
    (and `WorkerNavigator.prototype`) with the `[SameObject]` behavior;
  - `NetworkInformation` interface object presence, `EventTarget` inheritance
    of both the constructor and the prototype, and `Symbol.toStringTag`;
  - the attribute accessors and their `enumerable`/`configurable` descriptor
    shape, including `onchange` as an event-handler attribute;
  - `NetworkInformation` exposed on `Window` and available in worker realms.
- Check the related `savedata/idlharness.any.js` once by running the harness
  with `--filter savedata/idlharness.any.js` (the area has no expectation file
  or record entry yet). It must not fail for a reason owned by this plan; do
  not add a new longtail area or expectation file as part of this work.
- Gate: `netinfo/idlharness.any.js` passes whole (39/39). Then run the whole
  `netinfo` scope and compare with `--complete`.

## Phase 3: record and completion

- After the full `netinfo` run, the area has **1 pass, 0 fail, 0 skip, 0
  remaining** and both expectation lines are gone. Remove the two `fail` lines
  from `tests/zip-expectations/wpt.netinfo.expectations` (leave the header
  lines).
- Regenerate `docs/conformance/netinfo.md` from the fresh run with
  `tests/tools/conformance-pages.py`, and update the global table in
  `docs/conformance/README.md` only if the whole-suite score moves (one
  document file does move it; take the numbers from the run).
- Update the `zip-js` topic file that owns navigator and interface invariants
  (`agents/window.md` and/or `agents/interfaces.md`, plus
  `agents/script-modules.md` for the new module and its install order) with
  the constant values, the `sameObject` getter and the `onchange` behavior.
- Record the real limitation in `docs/conformance/gaps.md`: the Network
  Information values are constants, `saveData` is always `false`, and no
  `change` event ever fires because the engine has no network-quality source
  and no pinned WPT case covers a change or a measured value.
- Run `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets
  -- -D warnings`, `npm run verify` in `zip-js/`, the two fast suites and the
  `netinfo` scope compare.
- Gate: workspace checks green, fast suites green, and no upstream case edited.

## Work order

| Step | Gate (run before and after) | Expected gain |
|---|---|---|
| 0. Fresh baseline | `netinfo` scope run and compare with `--details` | exact counts, first failure messages recorded |
| 1. Interface, object and values | `netinfo-basics.html` | 6/6 tests pass; `navigator.connection` exists with valid values |
| 2. IDL surface | `idlharness.any.js`, then `savedata/idlharness.any.js` | 39/39 tests pass; mixin on Navigator and WorkerNavigator |
| 3. Record sync | whole `netinfo` run and compare | 1 pass, 0 fail; gap recorded |

Every step follows the same ritual as the other areas: the filtered run before
the change is the failing test (§16), then the touched crate's checks
(`cargo fmt --check`, `cargo clippy -p zip-js --all-targets -- -D warnings`,
the `zip-js` TypeScript build and verify), the area compare, and the
expectation file and record updated in the same change. The two fast suites
stay green before every commit.

## Risks

- **Forgetting `saveData`.** It comes from `savedata.idl`, not `netinfo.idl`.
  Without it, the IDL harness for `netinfo` can pass while
  `netinfo-basics.html` still fails one test.
- **Prototype clobbering.** `sw::install` creates `Navigator` and resets the
  prototype of `navigator`. A netinfo module installed before it, or one that
  creates its own `Navigator`, loses the `connection` getter or clashes with
  the service-worker module. Fix the install order and extend the existing
  prototypes.
- **Wrong descriptor shape for `[SameObject] readonly`.** A data property on
  `navigator` or on the prototype breaks the readonly IDL check and can make
  `navigator.connection` writable or a different object on each read. Use a
  getter on the prototype over one realm instance.
- **Over-building the API.** There is no network information source in the
  engine and no WPT case for a measured value or a `change` event. A probe,
  host bridge or event source would be speculative and untested; keep the
  values constant and record the gap.
- **Worker exposure is not exercised by the current harness.** The harness
  runs `.any.js` in a window only, so `WorkerNavigator` mixin work is checked
  by reading the realm code and the IDL surface, not by a worker WPT run. Do
  not claim a worker test passed; state the limit in the report.
- **The `savedata` area is unrecorded.** `savedata/idlharness.any.js` uses the
  same objects but has no expectation file or longtail entry. Do not add the
  area to `longtail-areas.txt` or the record in this plan; only check its
  `idlharness` file does not regress and record the observation.

## Done when

- `zip-conformance compare --complete` is green for `netinfo/` with the
  document file and the script test passing whole (1 pass, 0 fail, 0 skip).
- `tests/zip-expectations/wpt.netinfo.expectations` has no `fail` lines, and
  `docs/conformance/netinfo.md` and the global table carry counts from the
  fresh run.
- `zip-js` invariants and `docs/conformance/gaps.md` state the constant-value
  and no-`change`-event limit.
- Workspace checks, the `zip-js` build and verify, and the two fast suites
  pass, and no upstream case was edited.

## Not this plan

- Real network-type, downlink or RTT measurement, the Network Information
  `change` event source, and host-provided connection quality: no pinned WPT
  case covers them, so they stay a recorded gap.
- Adding `savedata/` to the longtail areas, its expectation file or its record
  page; only its existing `idlharness.any.js` is used as an extra check.
- Any brick under `third-party/`, the engine or the shell: this needs only the
  page and worker JavaScript surface.
