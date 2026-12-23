# The autoplay-policy-detection work plan

This plan brings the `autoplay-policy-detection/` area to 100 %: every test
file passes and the expectation file holds no `fail` line. The test rules stay
in §16 ([`07-testing.md`](../07-testing.md)): the WPT cases are the test, no
upstream case is edited, and every count comes from a run. The engine boundary
stays in [`03-architecture.md`](../03-architecture.md): autoplay policy is page
realm state in `zip-js`. The shell and `zip-ffi` see nothing new.

## Status

Done on 2026-12-23 at pin `3d7a5a5`: all four phases. The three files pass
whole: `autoplaypolicy.html` (3/3), `autoplaypolicy_media_element.html` (2/2)
and `idlharness.window.js` (17/17), 22/22 tests. `zip-js/src/autoplay.ts` adds
`navigator.getAutoplayPolicy()` with its three `Navigator` overloads and
reports the policy the engine enforces (`"allowed"` for a media element and an
`AudioContext`). The area moves from 0 of 2 to 2 of 2 document files, and the
expectation file is back to its header. The missing autoplay restriction and
user-activation state are recorded in `docs/conformance/gaps.md`.

## Where the area stands

From the recorded run at pin `3d7a5a5ccb0373abe7072dab20be08072ac99753` on
2026-12-22 (`target/wpt.autoplay-policy-detection.results`):

- **3 test files, 22 tests: 14 passed, 8 failed, 0 timed out.**
- The area page ([`conformance/autoplay-policy-detection.md`](../conformance/autoplay-policy-detection.md))
  counts only the 2 document files: **2 test files, 0 pass, 2 fail**
  (0.0 % of all remaining).
- `tests/zip-expectations/wpt.autoplay-policy-detection.expectations` has
  **3 `fail` lines** and matches the results file.

| File | Tests | Failure |
|---|---:|---|
| `autoplaypolicy.html` | 3 | `navigator.getAutoplayPolicy is not a function` in all 3 tests |
| `autoplaypolicy_media_element.html` | 2 | `getAutoplayPolicy` missing; the tests also wait for `loadedmetadata` and call `video.play()` |
| `idlharness.window.js` | 17 (14 pass, 3 fail) | `Navigator` partial interface: the 3 `getAutoplayPolicy` overloads are missing |

`tests/wpt/interfaces/autoplay-detection.idl` is the IDL source:

```webidl
enum AutoplayPolicy { "allowed", "allowed-muted", "disallowed" };
enum AutoplayPolicyMediaType { "mediaelement", "audiocontext" };

[Exposed=Window]
partial interface Navigator {
  AutoplayPolicy getAutoplayPolicy(AutoplayPolicyMediaType type);
  AutoplayPolicy getAutoplayPolicy(HTMLMediaElement element);
  AutoplayPolicy getAutoplayPolicy(AudioContext context);
};
```

What the engine already has:

- `zip-js/src/audio/core/helpers/media-element-*.ts` and `zip-js/src/media.ts`
  implement `HTMLMediaElement`, `<audio>`/`<video>`, `play()`, `pause()`,
  `muted`, source loading through `__zipFetchMedia` and `loadedmetadata`
  dispatch. `media/movie_5.mp4` and `.webm` exist in the checkout.
- `zip-js/src/audio/core/helpers/audio-context.ts` implements `AudioContext`.
  It starts running from a timer with no user activation.
- `Navigator.prototype` exists; partial members such as `navigator.connection`
  and `navigator.mediaCapabilities` are installed by feature modules after
  `sw::install`.
- The harness serves the media files, and `tests/tools/run-subdir.sh` runs the
  area (listed in `tests/tools/longtail-areas.txt`, 20 second per-file limit).

What the engine is missing:

- **No `getAutoplayPolicy`** on `Navigator.prototype`.
- **No autoplay policy model.** Zip does not block audible media playback or
  `AudioContext` start, and it has no sticky user activation state for the
  page. `audioRealmPlaybackBlocked()` in
  `zip-js/src/audio/core/helpers/render.ts` only handles a hidden frame with a
  restricted policy.

## Decisions, before any code

1. **One small feature module, no new global.** Add `zip-js/src/autoplay.rs`
   and `zip-js/src/autoplay.ts`, with a bundle entry in
   `zip-js/scripts/bundles.json`, and install it after `media_capabilities` in
   the page realm (`realm/session.rs`) and frame realms (`realm/frames.rs`).
   The partial interface adds only `Navigator.prototype.getAutoplayPolicy`;
   there is no interface object and no global to hide. Do not install it in
   workers: the IDL is `[Exposed=Window]`.
2. **Model the IDL exactly.** Define one function `getAutoplayPolicy` with
   `name = "getAutoplayPolicy"` and `length = 1` (all 3 overloads require one
   argument). Select the overload as WebIDL does:
   - a string: the `AutoplayPolicyMediaType` enum, so only `"mediaelement"`
     and `"audiocontext"` are valid; any other string throws `TypeError`;
   - an `HTMLMediaElement` instance (`instanceof` in the realm);
   - an `AudioContext` instance (`instanceof` in the realm);
   - anything else throws `TypeError`.
   The first branch checks the string before the object cases. A wrong
   receiver (`this !== navigator`) throws `TypeError`, as other navigator
   methods do.
3. **Report the policy the engine enforces, from one shared predicate.** The
   engine allows audible media playback and starts `AudioContext` without
   user activation. So the policy predicate returns `"allowed"` for a media
   element and `"allowed"` for an `AudioContext`, and `"allowed-muted"` is
   never returned because muted playback is not treated differently. Expose
   that predicate from the module and have media element `play()` and
   `AudioContext` start consult the same predicate only if a later change
   adds a restriction. Do not add a gate in this plan: a no-activation gate
   would change `AudioContext` behavior across the `webaudio/` area and the
   `html/` media-element files, which is not needed by any case here.
4. **No made-up activation or permission state.** The two runtime files
   accept any value inside the enum range and check consistency with the
   actual `play()` result. Returning `"allowed"` matches the real playback
   path. Record in `docs/conformance/gaps.md` that Zip has no autoplay
   restriction, no user-activation model for autoplay and no site-preference
   store; the policy answer therefore does not vary by activation or origin.
5. **Keep the runtime change in `zip-js` only.** No `zip-engine`, `zip-net`,
   `zip-ffi`, `zip-shell` or brick change is expected. If the media element
   file needs a host hook, first check the existing `__zipFetchMedia` path and
   the Web Audio media element path before adding anything.
6. **The `.window.js` file is not in the area count but is gated.**
   `idlharness.window.js` has a `fail` line in the expectation file, so
   `compare --complete` fails until it is green. Clear it in the same change
   so the area page and the expectation file agree.

## Phase 0: a fresh baseline

No behavior change. Only honest numbers and the first exception of each file.

- Run
  `cargo run -p zip-wpt-harness -- autoplay-policy-detection --out target/wpt.autoplay-policy-detection.results --timeout 20 --details --failures`
  and compare with `tests/zip-conformance compare --expectations
  tests/zip-expectations/wpt.autoplay-policy-detection.expectations --results
  target/wpt.autoplay-policy-detection.results --complete`. Record wall time.
- Confirm the exact exception of each failing file. For
  `autoplaypolicy_media_element.html`, check whether it fails at
  `getAutoplayPolicy`, or earlier at the `loadedmetadata` wait or `play()`
  (then the fix in Phase 2 is part of this area).
- Gate: the baseline compare is green and the two fast suites (`url/`,
  html5lib) are green.

## Phase 1: `Navigator.prototype.getAutoplayPolicy`

Gate: `autoplaypolicy.html` passes 3/3 and `idlharness.window.js` passes 17/17.

- Add `zip-js/src/autoplay.rs` and `zip-js/src/autoplay.ts` (shape of
  `netinfo`), register the module in `zip-js/src/lib.rs`, add the bundle
  entry, and install it in the page and frame realms after
  `media_capabilities`, before `install_receivers` and `hide_interfaces`.
- Define `getAutoplayPolicy` on the `Navigator.prototype` object obtained from
  `globalThis.navigator`, with the overload resolution, `name`, `length` and
  receiver check from decision 2.
- Implement the policy predicate from decision 3 in one function that the
  other audio modules can import or read through a shared hook. Keep it
  independent of test-only state.
- Build the module with `npm run build` in `zip-js/` and check the generated
  bundle is the one the Rust module loads.
- Check the 3 remaining `idlharness` assertions against the IDL: the
  overloaded operation, its argument types and the `Navigator` membership.
  Fix the prototype surface, not a harness stub.
- Re-run the whole `autoplay-policy-detection` scope.

## Phase 2: media element consistency

Gate: `autoplaypolicy_media_element.html` passes 2/2.

- The two tests load `getVideoURI('/media/movie_5')`, which picks `.mp4`
  because `canPlayType` returns `""`, wait for `onloadedmetadata`, call
  `video.play()` (once audible, once `muted = true`) and then require that
  `getAutoplayPolicy(video)` agrees: success means `"allowed"` for audible and
  `"allowed"` or `"allowed-muted"` for muted; rejection means `"disallowed"`
  or `"allowed-muted"` for audible and `"disallowed"` for muted.
- If `play()` or `loadedmetadata` is the blocker, fix only the media element
  path the test uses (`audio/core/helpers/media-element-a.ts` / `b.ts` and
  `media.ts`). Check why the file fails with `--details` before editing.
- Do not change the policy answer to match a broken play path. If playback is
  allowed without activation, `"allowed"` is the honest answer.
- Check the neighboring media areas for regressions after any edit to the
  media element path: at least the media element files of `html/` that cover
  `loadedmetadata` and `play()`, and the media element source files of
  `webaudio/`. Do not update their expectation files unless their own full
  runs move.

## Phase 3: expectations and conformance record

Gate: the full area matches its expectation file with `--complete`, and
`tests/tools/run-subdir.sh autoplay-policy-detection/` is green.

- With all 3 files passing, reduce
  `tests/zip-expectations/wpt.autoplay-policy-detection.expectations` to the
  header lines (`suite`, `revision`), as `wpt.push-api.expectations` does.
  Run `cargo run -p zip-conformance -- check`.
- Run the whole area again with `--details` after the final edit and compare
  with `--complete`.
- Regenerate `docs/conformance/autoplay-policy-detection.md` and the global
  table in `docs/conformance/README.md` with
  `tests/tools/conformance-pages.py` from the new results. Expect the area to
  move from 0 of 2 to **2 of 2 document files** and the whole-suite pass count
  to gain 2 files. Take the numbers from the run.
- Update `zip-js/agents/script-modules.md` for the new module and its install
  order. Add a gap entry to `docs/conformance/gaps.md`: Zip reports a policy
  that always allows playback because it has no autoplay restriction or
  user-activation state.
- If Phase 2 touched a media element file, update the `zip-js` topic file
  that owns the media element path.

## Phase 4: validation

- `cd zip-js && npm run verify` (format, lint, typecheck, build check, size).
- `cargo fmt --all -- --check`
- `cargo clippy --workspace --all-targets -- -D warnings`
- `cargo test --workspace`
- Keep the fast suites green: `url/` and the html5lib tree construction cases.
- Re-run `tests/tools/run-subdir.sh autoplay-policy-detection/` after the last
  edit.
- Commit only the files of this change with a Conventional Commit, then push.
  Other agents' uncommitted files are not part of this change.

## Summary of gates

| Phase | Gate file(s) | Result to reach |
|---|---|---|
| 0 | whole area + `--details` | baseline recorded, exact exceptions known |
| 1 | `autoplaypolicy.html`, `idlharness.window.js` | 3/3 and 17/17 pass |
| 2 | `autoplaypolicy_media_element.html` | 2/2 pass, no media regression |
| 3 | expectations + conformance pages | 0 `fail` lines, 2 of 2 area files, +2 whole-suite files |
| 4 | workspace checks + fast suites | all green |

## Risks

- **Policy that disagrees with playback.** `getAutoplayPolicy` must answer
  from the same rule that lets `play()` and `AudioContext` start. A constant
  answer that disagrees with a later autoplay gate would make the two tests
  fail again. Keep one shared predicate.
- **Adding a real autoplay gate by mistake.** Blocking audible playback or
  `AudioContext` start without user activation would break existing
  `webaudio/` and media-element tests and is not needed by this area. Keep the
  gate out of this plan.
- **Overload shape.** The IDL harness checks operation name, `length`, the
  argument types and the receiver. A second JS function or a wrong `length`
  fails `idlharness` even when the runtime tests pass.
- **Media load path.** If `movie_5.mp4` does not reach `loadedmetadata` in the
  harness, the fix belongs to the shared media element path and needs the
  neighboring media checks. Confirm the exact failure in Phase 0 before
  changing it.
- **Record arithmetic.** The area page counts document files (2) while the
  expectation file holds 3 lines. Clear all 3 lines, and take the page and
  global numbers from the fresh run.

## Done when

- `zip-conformance compare --complete` is green for
  `autoplay-policy-detection/` with all 3 files passing whole: 22/22 tests.
- The expectation file holds only the header lines, and
  `docs/conformance/autoplay-policy-detection.md` and the global table carry
  counts from the fresh run: 2 pass, 0 fail, 0 skip for the area.
- `zip-js` module docs and `docs/conformance/gaps.md` state the missing
  autoplay restriction and user-activation model.
- Workspace checks, `zip-js` `npm run verify`, and the two fast suites pass,
  and no upstream case was edited.
