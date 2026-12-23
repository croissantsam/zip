# The gif work plan

This plan brings the `gif/` area from its recorded baseline to its final state:
the one pinned reftest passes whole. The test rules stay in §16
([`07-testing.md`](../07-testing.md)): the suite is the test, no upstream case
changes, and every count comes from a run. The work touches the GIF decoder of
`zip-paint`, the paint-time hook of `zip-engine` and the reftest runner
(`tests/tools/wpt-reftest`). No `zip-ffi`, `zip-shell` or `third-party/` brick
is involved.

## Status

Done on 2026-12-22 at pin `3d7a5a5ccb0373abe7072dab20be08072ac99753`:
`gif/reset-no-gce-1.html` passes whole (1 pass, 0 fail, 0 skip, 0 remaining).
`zip-wpt-reftest` owns the area; `tests/tools/run-subdir.sh gif/` runs it and
compares against `tests/zip-expectations/wpt.gif-reftest.expectations`.

- The skip was the runner's idleness cutoff: a timer due 1,000 ms ahead kept
  the prelude clock ticking, but `tick` reported no work, so the loop stopped
  after 50 idle frames (800 ms) and kept the `script` skip. `tick` now reports
  work while a timer is pending. With the old first-frame decoder the case then
  failed at (8, 8) — red against the lime reference — which proved the
  comparison is not vacuous.
- `zip-paint` now decodes every GIF frame, with per-frame GCE scope (a frame
  without one has no transparent index), delay, disposal and the NETSCAPE2.0
  loop count, bounded to 1,024 frames, a 16,777,216 pixel screen and
  67,108,864 decoded frame pixels. `decode_image` still returns frame 0.
- `Page::render_at(milliseconds)` selects the animated frame at page time;
  the reftest runner reads the page clock after `reftest-wait` leaves. The
  frame at 0 ms is the red first frame and at 1,000 ms the opaque green third
  frame, which matches the reference.
- The limits are recorded in [`conformance/gaps.md`](../conformance/gaps.md):
  disposal 2 and 3, looping, intermediate frames and `image-rendering` have no
  pinned WPT case.

## Baseline

Baseline on 2026-12-22 at pin `3d7a5a5ccb0373abe7072dab20be08072ac99753`:
`gif/` holds **1 test file: 0 pass, 0 fail, 1 skip, 1 remaining** (0.0 % of all
remaining). The skip line in `tests/zip-expectations/wpt.gif.expectations`
reads `0 tests, 0 passed, 0 failed, 0 timed out, 0.0s`, because the long-tail
harness skipped the file as a reftest. Nothing in the area has been run by the
runner that owns it yet.

## Where gif stands

- `gif/` has one file, `gif/reset-no-gce-1.html`, and it is a **reftest**:
  `<link rel="match" href="reset-no-gce-ref.html">`, not a `testharness.js`
  test. Its reference paints a 400×400 `lime` div at the body margin of the
  800×600 viewport. The case paints a 400×400 `<img>` of
  `gif/reset-no-gce.gif` scaled by `image-rendering: pixelated` in the same
  place. Both pages are white canvas around that box, so the pair is not
  uniform and the blank-pair rule does not skip it.
- The test waits for `TestRendered`, then calls `takeScreenshotDelayed(1000)`.
  `takeScreenshotDelayed` is defined in the pinned `common/reftest-wait.js`;
  it schedules `takeScreenshot()` 1,000 ms later, which removes
  `reftest-wait` from `<html>`.
- The resource, from the file's own comment: a 2×2 non-looping GIF with 3
  frames of 200 ms each, global palette 0=black, 1=red, 2=green, 3=blue.
  Frame 1 is all red, GCE transparent index 0 (black), so opaque red. Frame 2
  is all green, GCE transparent index 2 (green), so fully transparent. Frame 3
  is all green with **no GCE**, so the transparent index is none and the frame
  is opaque green. At 1000 ms the animation has ended and the last frame is
  shown: solid lime green. The case therefore tests that a frame without a
  GCE does not keep the previous frame's transparent index.
- The area runs today through `tests/tools/run-longtail.sh` via
  `tests/tools/longtail-areas.txt`, which sends every area to
  `zip-wpt-harness`. The harness does not run reftests, so the file is a skip.
  `tests/tools/run-subdir.sh` has reftest branches for `css`, `mathml`, `svg`
  and `webvtt`, and none for `gif`. `docs/conformance/gif.md` still lists
  `run-subdir.sh --list gif` and `run-subdir.sh gif/SCOPE`.

What the engine already has:

- `zip-paint/src/decode/gif.rs` parses the header, a global palette, the
  extension blocks and the first image block. It returns the first frame as an
  RGBA canvas with transparent background. It reads the GCE transparent index
  but never clears it when a later frame has no GCE, ignores the delay and the
  disposal method, skips the NETSCAPE2.0 application extension with the other
  extensions, and returns after the first image block. `decode_image` is its
  only entry point.
- `zip-engine`'s `Page::render` and `Page::render_full` pass the decoded images
  map to `zip_paint::paint_with_images`. The page has no paint time, and the
  images map holds one `RgbaImage` per URL, keyed by URL and content hash in
  `image_cache`.
- The reftest runner renders a page with a script in
  `tests/tools/wpt-reftest/src/script.rs`. Its prelude keeps a virtual clock
  `state.time` advanced by `__FRAME_MILLIS__` per `reftest.tick()`, runs
  `setTimeout`/`setInterval` and frame callbacks on it, and stops when
  `reftest-wait` leaves the root. `takeScreenshotDelayed(1000)` releases after
  the clock reaches 1000 ms, but the runner then calls `page.render()`, which
  has no time, and drops the realm without reading `state.time`.
- `image-rendering: pixelated` is not implemented in the painter. For this
  case it cannot change the result: the frame that is shown at 1000 ms is one
  uniform color, so nearest and bilinear sampling agree. It stays a recorded
  gap unless a later case needs it.

What is missing:

- **No reftest scope for `gif/`.** No runner runs the file as a reftest, and
  the expectation file belongs to the wrong runner.
- **No animated GIF model.** The decoder has one frame, no delays, no disposal
  and no loop count, and the GCE scope rule is not implemented.
- **No paint time.** Even with a full frame model, the engine paints one
  decoded bitmap with no notion of elapsed page time.
- **No proof that the case renders at all.** The runner must be shown to
  discover the file, run `reftest-wait.js`, release `reftest-wait` on the
  virtual clock, and compare a non-uniform pair before GIF code is judged.

## Decisions, before any code

1. **`zip-wpt-reftest` owns `gif/`.** The file is a reftest, so the reftest
   runner is its owner, as for `css`, `mathml`, `svg` and `webvtt`. Add a
   `gif` branch to `tests/tools/run-subdir.sh` that runs
   `zip-wpt-reftest --filter gif` and compares against a new
   `tests/zip-expectations/wpt.gif-reftest.expectations`; drop `gif` from
   `tests/tools/longtail-areas.txt` and retire the harness expectation
   `tests/zip-expectations/wpt.gif.expectations` with that change. The area
   page and the CI steps that run `zip-wpt-reftest --filter mathml` and
   `--filter svg` gain the same `gif` run.
2. **The GIF frame model lives in `zip-paint`.** The decoder stays platform
   independent and takes bytes, not a page. `decode_image` keeps its contract
   (first frame, same output for every existing caller). A new entry point
   returns the animation: logical screen size, frames with delay in
   milliseconds, disposal method, and a frame selector `frame_at(milliseconds)`
   that returns the composed RGBA canvas at that page time. No new dependency.
3. **Frame semantics follow GIF89a and the HTML rendering rule.** The GCE
   applies to the next image block only; a frame with no GCE has no transparent
   index and no disposal override. Disposal `0`/`1` leaves the previous canvas
   (pixels the frame does not write stay), disposal `2` clears the frame
   rectangle to the transparent background, disposal `3` restores the canvas
   before the frame. The logical screen starts transparent. A delay of 0 or
   1 centiseconds is 100 ms. The NETSCAPE2.0 loop count (`0` = forever, absent
   = play once) decides the time modulo the total duration; a non-looping
   animation holds its last frame after the end. Local color tables, the
   transparent index and interlace apply per frame as they do today.
4. **Bounds are explicit.** Cap the frame count and the total composed pixels
   of one animation, and reject a file over the cap with `None` instead of
   growing memory. Decode frames on first use and keep at most the composed
   canvas of the selected time, not one full RGBA canvas per frame. Record the
   caps in `docs/conformance/gaps.md`.
5. **The page gets a paint time, not a wall clock.** Add
   `Page::render_at(milliseconds: u64)` (and `render_full_at` if needed);
   `Page::render` is `render_at(0)`. The render path passes the time to
   `zip-paint`, which asks each image source for its frame at that time. The
   time is part of the render cache key, so a later render at another time
   re-decodes the selected frame and does not reuse an older bitmap. A static
   image ignores the time. Nothing reads `std::time` for animation.
6. **The reftest runner reads the page clock.** After `reftest-wait` leaves,
   `script.rs` reads `state.time` from the realm (the same value the prelude
   used to fire `takeScreenshotDelayed`) and calls `page.render_at(time)`.
   That is the time WPT means by "take the screenshot after the delay": the
   page's own elapsed time, not the runner's real elapsed time. Pages without
   a script and pages that finish without `reftest-wait` keep time 0 unless
   they run the clock, and the existing `script`/`paint` results must not move
   for other areas.
7. **The harness stays honest.** No GIF flag, no test-specific PNG, no change
   to `takeScreenshotDelayed` or `reftest-wait.js` (both stay read-only
   upstream). The case passes only from a real composed frame at the real page
   time.

## Phase 0: a fresh baseline

No behavior change. Only honest numbers and the first real result.

Reftests run only in CI, never locally. Run the reftest steps below in CI.

- In CI, run `cargo run -p zip-wpt-reftest -- --filter gif --out
  target/wpt.gif-reftest.results --details` with no parallel edits and record
  wall time and the result per case. The runner discovers reftests by their
  `<link rel="match">`, so the file should be found even now. Record whether
  it reports a `script` skip (the realm watchdog or the frame loop), a
  `paint` fail, or a `resource` skip.
- Run `tests/tools/run-subdir.sh gif` to confirm today's skip and the missing
  runner branch. Check whether the workspace has uncommitted changes in the
  files this plan touches (`zip-paint/src/decode/`, `zip-paint/src/lib.rs`,
  `zip-engine/src/page/render.rs`, `tests/tools/wpt-reftest/src/`,
  `tests/tools/run-subdir.sh`, `tests/tools/longtail-areas.txt`). Do not
  overwrite them.
- Gate: the baseline is reproducible and the `url/` and html5lib fast suites
  are green.

## Phase 1: give `gif/` its reftest scope

- Add the `gif` branch to `tests/tools/run-subdir.sh` and create
  `tests/zip-expectations/wpt.gif-reftest.expectations` with the unchanged
  revision header and one line for the case from the Phase 0 run. Remove `gif`
  from `tests/tools/longtail-areas.txt` and delete the harness expectation
  file only after CI uses the new one.
- Add the `gif` reftest job to the CI workflow next to the `mathml` and
  `svg` reftests. Do not add a local reftest command. Update
  `docs/conformance/gif.md` through
  `tests/tools/conformance-pages.py` after a real run.
- Gate: the `gif` scope run reports the file through `zip-wpt-reftest`, the
  compare is green against the new expectation, and no other area's reftest
  results change.

## Phase 2: make the case render and compare

No GIF animation yet. The goal is a real pixel result instead of a skip.

- Run the one case with `--details 9` and, if needed, a temporary debug print
  of the realm wait loop. Separate the three stages:
  - **Discovery and probe:** does the runner find `gif/reset-no-gce-1.html`,
    treat `reset-no-gce.gif` as a supported local image, and pass the text and
    blank checks?
  - **Script and clock:** does `reftest-wait.js` load from `/common/`, does
    `TestRendered` fire, does `takeScreenshotDelayed(1000)` schedule on the
    virtual clock, and does `reftest.tick()` advance `state.time` to 1000 ms
    and release `reftest-wait` within `MAX_FRAMES`?
  - **Paint:** with the script done, the current first-frame decoder paints
    solid red, and the reference paints solid lime green. That must be a
    `paint` failure with a first differing pixel, not a skip.
- Fix only real defects, in the layer that owns them (harness probe, script
  prelude, or the runner's wait loop). Do not add a special case for this
  file.
- Gate: the case renders and reports a paint difference; the `url/` and
  html5lib fast suites stay green.

## Phase 3: animated GIF frames in `zip-paint`

- Restructure `zip-paint/src/decode/gif.rs` to read the whole block stream:
  loop over extensions and image blocks until the trailer `0x3B` (not stop at
  the first image), collect per-frame descriptor, palette, transparent index,
  disposal, delay and LZW data, and the NETSCAPE2.0 loop count. Keep the parser
  total and bounded: every slice read uses `get`, a malformed file returns
  `None`, no `unwrap`/`expect`.
- Implement the GCE reset between frames (Decision 3), disposal, delay, loop
  count and composition into the logical screen, and `frame_at(milliseconds)`.
  Leave `decode_image` returning the composed first frame.
- Split the code by responsibility if it grows past the 200–400 line target:
  for example a block reader, the LZW decoder and the frame composer in
  separate modules under `zip-paint/src/decode/`.
- Gate: the `gif` case fails on the first frame at time 0 and would pass at
  1000 ms only if the frame model is right. Check the `css/` reftest subset
  that paints images (`css/css-images/`, `css/css-backgrounds/`) for
  regressions, and the `png/` area through the harness. Record the caps in
  `docs/conformance/gaps.md`.

## Phase 4: paint time through engine and reftest runner

- Add the time parameter to `zip-paint`'s paint entry points (a static image
  path keeps the old signature if that keeps the diff small) and to `Page`
  (`render_at(milliseconds: u64)`; `render` calls it with 0). Decide whether
  the images map holds a source that can answer `frame_at`, or whether the
  engine selects the frame before calling the painter; keep the decision at
  the code that carries it and document it. Include the time in the render
  cache key so a stale bitmap is never reused.
- In `tests/tools/wpt-reftest/src/script.rs`, read `state.time` from the realm
  after the wait loop (before dropping the realm) and call `page.render_at`. A
  realm that cannot report its clock keeps time 0; do not fail the page for
  that.
- Gate: the `gif` scope run reports **1 pass, 0 fail, 0 skip**. Re-run the
  affected reftest scopes (`css/css-images/`, `css/css-backgrounds/`,
  `svg/`, `mathml/` filtered as needed) and confirm their results do not
  move; the two fast suites stay green. Check that a page with no script still
  renders at time 0 and with the same pixels.

## Phase 5: record and completion

- After the full `gif` run, the area has **1 pass, 0 fail, 0 skip, 0
  remaining**. Remove the skip line from
  `tests/zip-expectations/wpt.gif-reftest.expectations` (keep the header
  lines) only when the run passes whole.
- Regenerate `docs/conformance/gif.md` with
  `tests/tools/conformance-pages.py` and update the global table in
  `docs/conformance/README.md` only with the numbers from that run.
- Update `zip-paint/AGENTS.md` (or the topic file that owns it) with the GIF
  frame invariants: GCE scope, disposal, delay, loop, composition, caps, and
  the paint-time rule. Update the `wpt-reftest` topic file with the page-clock
  rule. Update the `AGENTS.md` command list and the long-tail list.
- Record the real limits in `docs/conformance/gaps.md`: `image-rendering:
  pixelated` is still nearest-neighbor unsupported (no effect on this pair);
  disposal modes 2 and 3, looping and intermediate frames have no pinned WPT
  case, so they are implemented from the specification and are exercised only
  by this one final-frame case; the animated GIF canvas tests
  (`html/canvas/.../animated-gif*.html`, `2d.drawImage.animated.gif.html`,
  `largest-contentful-paint/animated/observe-animated-image-gif.tentative.html`)
  belong to other areas and stay in their expectation files.
- Run `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets
  -- -D warnings`, the `url/` and html5lib fast suites, the `gif` scope
  compare, and the affected reftest subsets. Run `npm run verify` only if
  `zip-js/` was touched (it should not be).
- Gate: checks green, no upstream case edited, and the expectation file, area
  page and gaps agree with the run.

## Work order

| Step | Gate (run before and after) | Expected result |
|---|---|---|
| 0. Fresh baseline | `zip-wpt-reftest --filter gif --details`, `run-subdir.sh gif` | baseline redocumented; fast suites green |
| 1. Reftest scope | `gif` scope run and compare | the case runs through `zip-wpt-reftest`; no other area moves |
| 2. Render and compare | filtered `gif` run | paint failure with a first differing pixel, no skip |
| 3. GIF frame model | filtered `gif` run, image/css reftest subsets | frame composition, GCE scope, delay and dispose implemented; no regressions |
| 4. Paint time | filtered `gif` run, affected reftest scopes | case passes at 1000 ms; time-0 pages unchanged |
| 5. Record sync | full `gif` run and compare, workspace checks | 1 pass, 0 fail, 0 skip; expectation, page and gaps updated |

Every step follows the same ritual as the other areas: the filtered run before
the change is the failing test (§16), then the touched crate's checks
(`cargo fmt --check`, `cargo clippy -p zip-paint --all-targets -- -D warnings`,
and the same for `zip-engine` and `wpt-reftest`), the `gif` run, and the
expectation file, record and topic docs updated in the same change. The two
fast suites stay green before every commit.

## Risks

- **A vacuous pass from always painting the last frame.** At 1000 ms the
  expected image is the third frame. A decoder that ignores time and always
  returns the last frame would pass this single case without a clock or
  disposal. Verify during development that `frame_at(0)` is red and
  `frame_at(250)` is mid-animation, not only the final state. There is no
  pinned WPT case for intermediate frames; record that gap. Do not add a
  committed test of our own; a local check outside the checkout is fine and
  must be deleted.
- **Keeping the old transparent index.** The case's point is the missing GCE
  on frame 3. If the decoder keeps `transparent = Some(2)` from frame 2, frame
  3 is fully transparent and the page stays blank where the reference is
  green. Reset the GCE state after each frame it applies to, and reset the
  disposal and delay too.
- **A uniform pair is skipped.** The blank-pair rule skips two pages that
  paint one color. This pair has a white margin around the 400×400 box, so it
  must not be skipped; if a change to the painter fills the whole viewport,
  the case turns into a skip instead of a failure. Keep the page geometry.
- **A clock that never settles.** `takeScreenshotDelayed(1000)` releases on
  the virtual clock, and the wait loop stops after `MAX_FRAMES`. A frame step
  that is too small or a timer that is dropped turns the case back into a
  `script` skip. Check the `state.time` value the runner observed when the
  case fails.
- **The time in the cache key.** If `render_at` reuses the render cache
  without the time, a second render at another time paints the old bitmap. A
  single-run harness hides it. Add the time to the cache key when it is
  introduced.
- **Memory on a hostile GIF.** A frame model stores more than one image and
  composes canvases. Without the frame and pixel caps a small file can claim a
  large logical screen or thousands of frames. Enforce the caps in the block
  reader before allocation.
- **Unrelated uncommitted work.** The workspace currently has uncommitted
  changes in harness files, `zip-engine/src/net*` and `zip-js/`. Stage only
  this change's lines and do not overwrite other agents' work.

## Done when

- `zip-conformance compare --complete` is green for `gif/` with the single
  reftest passing whole, and no expectation line lacks a reason.
- `tests/tools/run-subdir.sh gif` runs the reftest through `zip-wpt-reftest`,
  the long-tail list no longer names `gif`, and the old harness expectation is
  gone.
- `docs/conformance/gif.md` and the global table carry counts from the fresh
  run.
- The paint-time rule, the GIF frame invariants and the caps are written in
  the topic docs that own them, and `docs/conformance/gaps.md` states the
  untested disposal/looping/intermediate-frame and `image-rendering` limits.
- Workspace checks, the two fast suites and the affected image/CSS reftest
  subsets pass, and no upstream case was edited.

## Not this plan

- Animated GIF painting on `<canvas>` (`html/canvas/.../animated-gif*.html`,
  `2d.drawImage.animated.gif.html`), the worker offscreen variant, or the
  `largest-contentful-paint` animated-image case; those belong to their own
  areas and expectation files.
- GIF encoding, APNG/WebP/AVIF animation, or a generator of animated images.
- A real-time animation loop in the engine, requestAnimationFrame-driven GIF
  playback, or repaint scheduling: the engine still paints on demand at the
  time its host or the runner asks for.
- `image-rendering: pixelated` and `crisp-edges` sampling unless another case
  needs them.
- Any brick under `third-party/`, the embedding API, `zip-ffi` or the Swift
  shell. The frame model belongs to `zip-paint`, the time hook to
  `zip-engine`, and the clock read to the reftest runner.
