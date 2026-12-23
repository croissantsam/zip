# The audio-session work plan

This plan brings the `audio-session/` area to 100 %: all 3 test files pass
whole, the expectation file holds no `fail` line, and the area page counts
2 of 2 document files. The test rules stay in §16
([`07-testing.md`](../07-testing.md)): the WPT cases are the test, no upstream
case is edited, and every count comes from a run. The engine boundary stays in
[`03-architecture.md`](../03-architecture.md): `AudioSession` is page realm
state in `zip-js`. The shell and `zip-ffi` see nothing new.

## Status

Done on 2026-12-23 at pin `3d7a5a5`: phases 0, 1, 2 and 3. `zip-js/src/audio_session.ts`
installs `AudioSession` and `navigator.audioSession` in page and frame realms.
All 3 files pass whole (40/40 tests): 2 pass, 0 fail, 0 skip for the area. The
session keeps `state` `"inactive"` and never fires `statechange` because Zip
has no audio session host; the gap is in
[`conformance/gaps.md`](../conformance/gaps.md).

## Where the area stands

From a fresh run on 2026-12-23 at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753` (`target/debug/zip-wpt-harness
audio-session --details --failures`, 20 second per-file limit):

- **3 test files, 40 tests: 14 passed, 26 failed, 0 timed out.**
- The area page ([`conformance/audio-session.md`](../conformance/audio-session.md))
  counts the 2 document files: **2 test files, 0 pass, 2 fail**
  (0.0 % of all remaining).
- `tests/zip-expectations/wpt.audio-session.expectations` holds 3 `fail` lines
  and matches the results file.

| File | Tests | Failure |
|---|---:|---|
| `audiosession-default-values.https.html` | 4 | `assert_implements: navigator.audioSession is not supported` in all 4 tests |
| `audiosession-type-setter.https.html` | 6 | same failure for each valid `AudioSessionType` value |
| `idlharness.window.js` | 30 (14 pass, 16 fail) | `self` has no own property `AudioSession`; `navigator.audioSession` is missing |

`tests/wpt/interfaces/audio-session.idl` is the IDL source:

```webidl
[Exposed=Window]
interface AudioSession : EventTarget {
  attribute AudioSessionType type;

  readonly attribute AudioSessionState state;
  attribute EventHandler onstatechange;
};

enum AudioSessionType {
  "auto",
  "playback",
  "transient",
  "transient-solo",
  "ambient",
  "play-and-record"
};

enum AudioSessionState {
  "inactive",
  "active",
  "interrupted"
};

[Exposed=Window]
partial interface Navigator {
  readonly attribute AudioSession audioSession;
};
```

The spec is `https://w3c.github.io/audio-session/`. The area runs through
`tests/tools/run-longtail.sh` (`tests/tools/longtail-areas.txt`, line 189) and
`tests/tools/run-subdir.sh audio-session`.

What the engine already has:

- Every page and frame realm has an `EventTarget` with `addEventListener`,
  `removeEventListener` and `dispatchEvent`.
- The harness serves `.https.` files over its HTTPS listener. The IDL has no
  `[SecureContext]` marker, so the interface is exposed in every window.
- `zip-js/src/netinfo.ts` is the template for a small `EventTarget` subclass
  with an illegal constructor, prototype getters, an event-handler accessor
  and a `Navigator` getter. `zip-js/src/autoplay.ts` is the template for a
  `Navigator` partial interface with no global.
- The harness serves the three files with a plain page realm, so no network or
  media path is needed.

What the engine is missing:

- **No `AudioSession` interface** and no `AudioSessionType` or
  `AudioSessionState` enum globals (the enums are IDL only and add no global).
- **No `navigator.audioSession`** getter on `Navigator.prototype`.
- **No audio-session state.** Zip has no audio output device, no audio
  session host and no playback routing, so no session can become `active` or
  `interrupted` and no `statechange` event can fire.

## Decisions, before any code

1. **One small feature module, one global.** Add `zip-js/src/audio_session.rs`
   and `zip-js/src/audio_session.ts`, with a bundle entry in
   `zip-js/scripts/bundles.json`, and register it in `zip-js/src/lib.rs`.
   Install it in page realms (`realm/session.rs`) and frame realms
   (`realm/frames.rs`) after `autoplay` (so `Navigator.prototype` exists) and
   before the receiver pass and `hide_interfaces`. Do not install it in
   workers: the IDL is `[Exposed=Window]`.
2. **Model the IDL exactly.** Define `AudioSession` as an `EventTarget`
   subclass with an illegal constructor (`new AudioSession()` throws
   `TypeError`), prototype chain to `EventTarget.prototype`,
   `Symbol.toStringTag = "AudioSession"`, and `constructor` on the prototype,
   as `netinfo.ts` does for `NetworkInformation`.
   - `type`: prototype getter (name `get type`, length 0) and setter (name
     `set type`, length 1). The setter converts its argument to the
     `AudioSessionType` enum: a valid string is stored and read back; any other
     value throws `TypeError`, as WebIDL enum conversion requires. Default
     `"auto"`.
   - `state`: read-only getter (name `get state`, length 0), always
     `"inactive"`.
   - `onstatechange`: prototype accessor pair over an event-handler slot, as
     `onchange` in `netinfo.ts`. The getter returns the handler or `null`; the
     setter stores a function (or `null` for any non-callable value) and wires
     it to the `statechange` listener. No event is dispatched because state
     never changes.
   - Wrong receiver (`this !== the session object`) throws `TypeError` in every
     accessor, as other realm objects do.
3. **One instance per realm, `[SameObject]`.** Create one session object when
   the module installs and return the same object from the `audioSession`
   getter on `Navigator.prototype`. The getter checks
   `this === globalThis.navigator` and throws `TypeError` otherwise, as
   `getAutoplayPolicy` does.
4. **No made-up session state or events.** Zip has no audio session host: no
   audio output device, no category routing and no interruption source.
   `state` stays `"inactive"` and `statechange` never fires. The three pinned
   files check only the IDL surface, the default values and the `type`
   round-trip; they do not check state transitions. Record in
   `docs/conformance/gaps.md` that `AudioSession` has a recorded `type` and a
   fixed `state`, and that a real session state or interruption source is
   missing. Do not add a gate or hook in the audio, media or autoplay modules
   for this plan.
5. **Keep the runtime change in `zip-js` only.** No `zip-engine`, `zip-net`,
   `zip-ffi`, `zip-shell` or brick change is needed. No `WindowHost` hook is
   needed because no session state reaches the host.
6. **Add `"AudioSession"` to `hide_interfaces`** in
   `zip-js/src/bindings/mod.rs`, next to `NetworkInformation`, as the other
   feature-module interfaces do.
7. **The `.window.js` file is not in the area document count but is gated.**
   `idlharness.window.js` has a `fail` line in the expectation file, so
   `compare --complete` fails until it is green. Clear it in the same change.

## Phase 0: a fresh baseline

No behavior change. Only honest numbers and the full list of IDL failures.

- Run
  `tests/tools/run-subdir.sh audio-session --details --failures` (or
  `cargo run -p zip-wpt-harness -- audio-session --out
  target/wpt.audio-session.results --timeout 20 --details --failures`),
  record wall time, and compare with
  `cargo run -p zip-conformance -- compare --expectations
  tests/zip-expectations/wpt.audio-session.expectations --results
  target/wpt.audio-session.results --complete`.
- Capture the 16 failed assertions of `idlharness.window.js` by name. They
  should name the `AudioSession` interface object, prototype, constructor,
  `Symbol.toStringTag`, the 3 members and `Navigator.audioSession`; confirm
  before editing so no unexpected member is missed.
- Note the environment: on 2026-12-23 the harness printed a WebTransport
  server warning (`No module named 'aioquic'`) before the run, but the
  audio-session files still ran. The warning is not part of this area.
- Check `git status` first. The tree has uncommitted changes in
  `docs/conformance/*.md` from other work; do not overwrite or stage them.
- Gate: the baseline compare is green and the two fast suites (`url/`,
  html5lib) are green.

## Phase 1: `AudioSession` and `navigator.audioSession`

Gate: all 3 files pass whole.

- Add `zip-js/src/audio_session.rs` (shape of `autoplay.rs`) and
  `zip-js/src/audio_session.ts` (shape of `netinfo.ts` for the class and
  handler, `autoplay.ts` for the `Navigator` getter).
- Register the module in `zip-js/src/lib.rs`, add the bundle entry
  `{"out": "src/audio_session.js", "entry": "src/audio_session.ts"}` to
  `zip-js/scripts/bundles.json`, build with `npm run build` in `zip-js/`, and
  install it in the page and frame realms after `autoplay`, before the
  receiver pass and `hide_interfaces`.
- Add `"AudioSession"` to `hide_interfaces`.
- Implement the IDL model from decision 2 and the same-object getter from
  decision 3. Do not invent `active`/`interrupted` transitions or a
  `statechange` event.
- Re-run the whole `audio-session` scope with `--details`. Fix every remaining
  `idlharness` assertion against the IDL, not by test-specific stubs. Expect
  the work to be in the prototype chain, the constructor shape, the enum
  conversion and the `EventHandler` attribute descriptor.
- Gate: `audiosession-default-values.https.html` 4/4,
  `audiosession-type-setter.https.html` 6/6 and `idlharness.window.js` 30/30;
  run the scope compare with `--complete`.

## Phase 2: expectations and conformance record

Gate: the full area matches its expectation file with `--complete`, and
`tests/tools/run-subdir.sh audio-session` is green.

- With all 3 files passing, reduce
  `tests/zip-expectations/wpt.audio-session.expectations` to the header lines
  (`suite`, `revision`), as `wpt.push-api.expectations` does. Run
  `cargo run -p zip-conformance -- check`.
- Regenerate `docs/conformance/audio-session.md` and the global table in
  `docs/conformance/README.md` with `tests/tools/conformance-pages.py` from
  the new results. Expect the area to move from 0 of 2 to **2 of 2 document
  files** and the whole-suite pass count to gain 2 files. Take the numbers
  from the run.
- Update `zip-js/agents/script-modules.md` for the new module and its install
  order. Add a gap entry to `docs/conformance/gaps.md`: `AudioSession` records
  `type` and keeps `state` `"inactive"` because Zip has no audio session host,
  no audio output routing and no interruption source; `statechange` never
  fires.
- Do not touch the `webaudio/`, `autoplay-policy-detection/` or `audio-output/`
  expectation files or pages; this change does not alter playback.

## Phase 3: validation and close

- `cd zip-js && npm run verify` (format, lint, typecheck, build check, size).
- `cargo fmt --all -- --check`
- `cargo clippy --workspace --all-targets -- -D warnings`
- `cargo test --workspace`
- Keep the fast suites green: `url/` and the html5lib tree construction cases.
- Re-run `tests/tools/run-subdir.sh audio-session` after the last edit.
- Commit only the files of this change with a Conventional Commit, then push
  when the remote and branch state allow it. Do not stage the unrelated
  `docs/conformance/*.md` changes.

## Work order

| Step | Gate (run before and after) | Expected gain |
|---|---|---|
| 0. Fresh baseline | `audio-session` scope with `--details --failures`, compare `--complete` | exact counts and 16 failed IDL assertions recorded |
| 1. `AudioSession` surface and `navigator.audioSession` | the 3 files | 40/40 tests pass; 2 pass, 0 fail document files |
| 2. Record sync | whole `audio-session` run, `zip-conformance check`, `conformance-pages.py` | 0 `fail` lines, 2 of 2 area files, +2 whole-suite files |
| 3. Validation | workspace checks, `npm run verify`, fast suites | all green, no upstream case edited |

## Risks

- **Faking session state.** The IDL harness only checks the surface. Firing a
  `statechange` event or reporting `active` without a session host would be
  speculative and untested. Keep `state` `"inactive"`, never fire the event and
  record the gap.
- **Wrong enum conversion.** The IDL harness checks `type` as an
  `AudioSessionType` attribute and the setter test checks all six values. A
  setter that accepts any string would diverge from WebIDL; a setter that
  rejects a valid value fails 6/6. Check valid values and reject the rest with
  `TypeError`.
- **Missing `EventTarget` inheritance or `EventHandler` shape.** `idlharness`
  checks the `AudioSession : EventTarget` chain, the illegal constructor, the
  `Symbol.toStringTag` and the `onstatechange` attribute. Follow `netinfo.ts`
  and read the `idlharness` failures before guessing.
- **Installing in workers.** The IDL is `[Exposed=Window]`. Do not install the
  class or the `Navigator` getter in `WorkerNavigator`.
- **Touching neighboring audio areas.** No media, Web Audio or autoplay code
  needs to change. If a check suggests otherwise, stop and confirm the cause
  before editing shared audio code.
- **Stale record arithmetic.** The area page counts 2 document files while the
  expectation file holds 3 lines. Clear all 3 lines, and take the page and
  global numbers from the fresh run.

## Done when

- `zip-conformance compare --complete` is green for `audio-session/` with all
  3 files passing whole: 40/40 tests.
- The expectation file holds only the header lines, and
  `docs/conformance/audio-session.md` and the global table carry counts from
  the fresh run: 2 pass, 0 fail, 0 skip for the area.
- `zip-js` module docs and `docs/conformance/gaps.md` state the fixed session
  state and the missing audio session host.
- Workspace checks, `zip-js` `npm run verify`, and the two fast suites pass,
  and no upstream case was edited.

## Not this plan

- An audio session host, audio output routing, category mapping to a platform
  audio API (`AVAudioSession` in the shell) or interruption sources: no pinned
  WPT case can run here and the engine has no host audio device.
- A `statechange` pipeline tied to media playback or `AudioContext` start:
  speculative without a case; record it in `docs/conformance/gaps.md` and plan
  it separately if the `webaudio/` or `audio-output/` work needs it.
- Any brick under `third-party/`, the engine, the FFI or the shell: this needs
  only the page JavaScript surface.
