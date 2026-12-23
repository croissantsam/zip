# The apng 100 % continuation plan

[`apng-plan.md`](apng-plan.md) closed the two APNG areas at pin `3d7a5a5`:
`apng/` is 2 of 2 test files pass and `png/apng/` is 29 of 29 automated
reftests pass, with the 8 `png/apng/manual/` files as manual skips outside the
recorded test files. This plan carries the remaining APNG-dependent work to
100 % of its scored files. The test rules stay in §16
([`07-testing.md`](../07-testing.md)): the suite is the test, no upstream case
changes, and every count comes from a run.

It covers one CSS scope and one cross-area dependency:

- `css/css-image-animation`: **23 scored files** (22 reftests and the
  testharness file `image-animation-pseudo-animated-image-dynamic.html`).
  Target: **23 pass, 0 fail, 0 skip**.
- `largest-contentful-paint/animated`: the APNG case
  `observe-animated-image.tentative.html` needs the first APNG frame before
  the rest of the file arrives. That is LCP work (entry emission, not APNG
  decoding); this plan lists it as a dependency and does not own it.

The work touches `zip-css`, `zip-style`, `zip-engine` (element image state and
paint time), `zip-js` when `:animated-image` or `CSSStyleDeclaration` needs a
member, and `tests/tools/wpt-reftest` (scripted reftests with
`requestAnimationFrame` and `waitForFrameTime`). No `zip-ffi`, `zip-shell` or
`third-party/` brick is involved.

## Status

Not started. Recorded on 2026-12-23 at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753`:

- `apng/`: 2 pass, 0 fail, 0 skip. `png/apng/`: 29 reftests pass, 8 manual
  skips. `png/`: 65 pass. No work remains in those areas except the limits
  this plan does not touch.
- `docs/conformance/css.md` row `css/css-image-animation`: reftests **22 test
  files: 1 pass, 15 fail, 6 skip**; testharness **1 test file: 0 pass, 1
  fail**. No `image-animation` property, no `:animated-image` pseudo-class
  and no per-element image time exists in `zip-style`, `zip-engine` or
  `zip-js`.
- `largest-contentful-paint/animated`: 7 test files, 0 pass. The whole area is
  0 of 75.

## What 100 % means

- `css/css-image-animation` has 22 reftests with a `match` link and 1
  testharness file; none is manual. 100 % is reachable: 23 pass whole, no skip.
- A reftest in this scope must render through the normal reftest path. A
  skip with reason `a page runs a script` or `a page holds an element the
  engine cannot paint: <img>` is an honest failure of the runner or the
  painter, not a pass. The 6 skips of the current record are such gaps.
- The manual APNG delay/play files in `png/apng/manual/` stay manual skips.
  They are not part of this plan's score.

## Where the scope stands

From `docs/conformance/css.md` and `target/wpt.reftest.results`:

- `image-animation-paused-exact-frame.html` passes today.
- 15 reftests fail on pixels: `img-paused`, `img-paused-normal-mixed`,
  `img-running`, `img-running-to-normal`, `img-stopped`, `background-paused`,
  `background-paused-late-add`, `background-paused-rounded`,
  `background-stopped`, `repeat-background-paused`,
  `root-background-paused`, `body-background-root-propagation-paused`,
  `display-none-reset`, `stopped-reset-frame`,
  `pseudo-animated-image`.
- 6 reftests skip: `background-paused-late-add`, `background-paused-rounded`,
  `background-paused`, `background-stopped`,
  `body-background-no-propagation-paused` (two skip reasons seen in the
  result files), `display-none-reset`, `img-paused`, `img-paused-normal-mixed`,
  `img-running`, `img-running-to-normal`, `img-stopped`,
  `paused-exact-frame`, `repeat-background-paused`,
  `root-background-paused`, `body-background-root-propagation-paused`,
  `stopped-reset-frame`. The recorded reasons are `a page runs a script` and
  `both pages paint the same color`; `pseudo-animated-image` skips with
  `a page holds an element the engine cannot paint: <img>`. The later full
  run supersedes the earlier list; Phase 0 records the exact current list.
- `image-animation-pseudo-animated-image-dynamic.html` fails in the harness.
  It checks `getComputedStyle(img).outlineColor` after `img.src` changes
  between an animated GIF, an animated PNG and a still PNG.

The cases exercise the CSS Image Animation Level 1 draft:

- `image-animation: running | paused | stopped`, initial `running`, not
  inherited, applies to all elements, animation type discrete.
  - `running` gives each element its own image timeline, starting when the
    image starts displaying, not when the file arrived.
  - `paused` freezes each animation at the frame of its current time; a
    later `paused` keeps that frame.
  - `stopped` resets to the first displayed frame. For `anim-gr.gif` and
    `anim-gr.png` the reference is the green frame, because the first frame
    has a zero delay; for `anim-rgb.gif` frame 1 (red, 20 ms) is shown.
  - `display: none` resets the animation; showing the element again with
    `paused` restarts it.
- `:animated-image` matches an element whose current image is animated: an
  `<img>` with an animated GIF or APNG, or a box with an animated
  `background-image`. It updates when `src` changes or becomes empty. A
  `video` poster counts for the poster cases.
- Covered surfaces: `img`, `background-image` on a block, the root and body
  background propagation, a repeated background, pseudo-elements
  (`::before`/`::after` `content: url(...)`), `display: none` reset and the
  dynamic `src` change.

The runner state matters: most cases use `/common/reftest-wait.js` plus
`resources/image-animation-utils.js` (`waitForFrameTime` loops on
`requestAnimationFrame`) and `takeScreenshotDelayed`. The reftest runner
already renders inline scripts on a virtual clock (it passed
`image-animation-paused-exact-frame.html`), but the skips show the loop or the
paint does not complete for the other files. Phase 0 names each cause.

## Decisions, before any code

1. **The animation clock is the page time, not a real clock.** The engine
   already has no real-time loop: `Page::render_at(milliseconds)` picks the
   frame. A per-element image timeline must therefore be derived from the
   page clock plus the element's own state, not from wall time. For a page
   rendered at time `t`, an element that has been `running` since page time
   `s` shows its image at `t - s`; a `paused` element shows the frame of
   `t_pause - s`; a `stopped` element shows time 0. The runner keeps passing
   one page time to `render_at`; the animations must agree with it.
2. **State lives where the cascade and the painter meet.** The parsed
   `image-animation` value is a computed style in `zip-style`. The per-element
   animation state (start time, pause time, reset) is page state in
   `zip-engine`, because it changes on style changes, `src` changes, DOM
   insertion and `display: none`, and because it needs the page clock. The
   painter receives the resolved frame time with the image, as it does today.
3. **`:animated-image` is a selector state derived from the element's
   current image source.** `zip-style` asks the document/page for an element's
   animation flag; `zip-engine` owns the flag and updates it when the image
   source resolves, changes or clears. The image cache knows whether a file
   is an animated GIF, APNG or AVIF. An element's current image is the `src`
   of an `<img>`, or the first `background-image` layer that resolves to an
   image; the video poster is out of scope unless a pinned case needs it.
4. **GIF, APNG and AVIF share one animation interface.** They already expose
   `frame_at(milliseconds)`. No decoder changes are needed except where a
   case shows one: Phase 0 checks `anim-gr.png` and `anim-rgb.gif` frame
   tables against the reference expectations.
5. **The reftest runner stays honest.** No test-specific file, no edit to an
   upstream case, no per-file rule. If `waitForFrameTime` skips, the cause is
   either the runner realm (missing `requestAnimationFrame`, timers not
   advancing, a script error) or the painter (`<img>` not painted); fix that
   general cause. Do not special-case `css-image-animation` in the runner.
6. **Bounds stay explicit.** Per-element image state is one small record in
   the page; no unbounded map of past times, no frames kept per element. The
   existing animation caps stay the only memory bound.

## Phase 0: a fresh baseline and the exact failure list

No behaviour change. Only honest numbers and verified facts.

- Check `git status` and do not overwrite other agents' uncommitted work.
- Confirm the local toolchain. The root build needs Node for `zip-js`; on a
  machine without Node the build script stops with
  `could not run node`. Install Node and run `npm ci` in `zip-js/`, or use a
  branch CI job (`conformance-wpt-areas`) for the runs.
- Run `tests/tools/run-subdir.sh css/css-image-animation` and record wall
  time, memory and every line. Re-run the reftests with `--details 9` to get
  the skip reason and the first pixel difference of each failure.
- Classify each of the 22 reftests: runner script/timer failure, `<img>` not
  painted, background image not animated, or a real pixel difference caused
  by missing `image-animation` behaviour. Confirm `image-animation-paused-exact-frame.html`
  still passes.
- Confirm the 1 harness file fails with the expected `outlineColor`
  assertions and record the first failing assertion.
- Read the pinned files `anim-gr.gif`, `anim-rgb.gif`, `anim-gr.png` frame
  tables (count, colors, delays) and write them down, so the expected frame
  at each time is explicit (the `stopped` green, the `running` ref pair, the
  paused `green` after 300 ms).
- Gate: the baseline is reproducible and written down, and the `url/` and
  html5lib fast suites are green.

## Phase 1: `image-animation` in the cascade and `:animated-image` matching

- Add `image-animation` to the CSS property table (`zip-css` longhand and
  value parsing for `running`, `paused`, `stopped`), the initial value
  `running`, no inheritance, discrete animation type, and all-element
  applicability.
- Add the computed value to `zip-style` and its serialization for
  `getComputedStyle(...).imageAnimation`.
- Add the `:animated-image` pseudo-class to selector parsing and matching,
  with a document-level query the engine answers (`is_animated_image(node)`).
  An element with no image, a still image, or no image source does not match.
- Expose the computed `imageAnimation` property in the realm if the CSSOM
  surface lacks it (`zip-js`, built with `npm run build`).
- Gate: `image-animation-pseudo-animated-image-dynamic.html` passes when the
  flag updates on `src` changes; existing selector and CSS property scopes do
  not move. Start with the pinned failing case, then check a small `css/cssom`
  or selector scope.

## Phase 2: the per-element image timeline in `zip-engine`

- Add the per-element animation state in the page: the element's animation
  state (`running`, `paused`, `stopped`), the page time when the current image
  started displaying, and the page time it paused. Reset the record when the
  image source changes, when the element leaves the tree or becomes
  `display: none`, and when the animation turns `stopped`.
- Resolve the frame time per element at paint: `running` uses the page time
  minus the element start, `paused` the pause time minus the start, `stopped`
  time 0. Pass that time to the image's `frame_at`, for `img` content,
  `background-image` boxes, root/body propagated backgrounds, repeated
  backgrounds and pseudo-element content images.
- Keep the existing image cache and the render cache keyed as today; the
  per-element time is applied at paint, as for the current GIF/AVIF/APNG
  paths.
- Do not add a real-time loop: the state is evaluated at the page time the
  host or runner passes.
- Gate: `img-paused`, `img-running`, `img-stopped`, `paused-exact-frame` and
  `stopped-reset-frame` pass or fail on real pixels; `gif/`, `avif/`, `apng/`
  and `png/` scopes do not move.

## Phase 3: backgrounds and element lifecycle

- Apply the same state to `background-image` on boxes: the box, the root, the
  body/root propagation pair, a repeated background tile, and pseudo-element
  content images.
- Implement the `display: none` reset and the late-added background case (an
  element that gains an image after load starts its own timeline at that
  page time).
- Gate: `background-paused`, `background-paused-late-add`,
  `background-paused-rounded`, `background-stopped`, `repeat-background-paused`,
  `root-background-paused`, `body-background-root-propagation-paused`,
  `body-background-no-propagation-paused`, `display-none-reset` and
  `pseudo-animated-image` pass; no skip reason remains in the scope.

## Phase 4: the reftest runner gaps

- Fix the general runner causes found in Phase 0: `requestAnimationFrame`
  driven by the virtual clock in the reftest realm, timers and promises
  settling in the right order, `waitForFrameTime` completing, and `<img>`
  painting when the case only needs a decoded image. Each fix must remove a
  general skip reason, not a file name.
- Re-check that other scripted reftest scopes (`css/css-animations`,
  `css/css-images`, `css/printing` and the `css-image-animation` neighbours)
  do not move in either direction without a recorded reason.
- Gate: `tests/tools/run-subdir.sh css/css-image-animation` reports
  **23 pass, 0 fail, 0 skip**; wall time and memory are recorded.

## Phase 5: record, completion and limits

- Remove the fail and skip lines of the scope from
  `tests/zip-expectations/wpt.css.expectations` and
  `tests/zip-expectations/wpt.reftest.expectations` only for files the fresh
  run reports as `pass`.
- Regenerate `docs/conformance/css.md` with
  `tests/tools/conformance-pages.py` from the fresh runs; update the global
  table in `docs/conformance/README.md` only if the whole score moves.
- Update the topic docs that own the invariants: `zip-style/AGENTS.md`
  (`image-animation`, `:animated-image`), `zip-engine/AGENTS.md` (per-element
  image timeline, reset rules, page-time semantics), `zip-paint/AGENTS.md` if
  a decoder rule changes, the `wpt-reftest` topic doc for the runner fixes,
  and the `AGENTS.md` command list if a command changes.
- Record the real limits in `docs/conformance/gaps.md`: the 8 manual
  `png/apng/manual/` files; colour management limits (iCCP, non-P3 cICP, HDR,
  16-bit colour); no real-time loop; video poster only if unpinned or not
  covered; intermediate-frame sampling only where the pinned cases observe
  it; the `largest-contentful-paint` APNG case belongs to the LCP plan.
- Run the workspace checks: `cargo fmt --all -- --check`,
  `cargo clippy --workspace --all-targets -- -D warnings`, the `url/` and
  html5lib fast suites, the `css/css-image-animation` scope compare, the
  `gif`, `avif`, `apng`, `png` and image CSS reftest scopes, and
  `npm run verify` if `zip-js/` was touched.
- Gate: checks green, no upstream case edited, expectations, area pages and
  gaps agree with the runs. Commit and push per the project git workflow.

## Work order

| Step | Gate (run before and after) | Expected result |
|---|---|---|
| 0. Baseline | `run-subdir.sh css/css-image-animation`, filtered reftest `--details 9` in CI | every failure and skip classified; fast suites green |
| 1. Property and pseudo-class | scope harness file, selector and CSSOM subset | `image-animation` parsed and computed; `:animated-image` matches and updates |
| 2. Per-element timeline | `img-*`, `paused-exact-frame`, `stopped-reset-frame` reftests | frames selected from page time; no other area moves |
| 3. Backgrounds and lifecycle | background, root/body, repeat, display-none, pseudo reftests | 0 skip in the scope |
| 4. Runner gaps | full scope run and neighbouring CSS scopes | 23 pass, 0 fail, 0 skip; no unrelated movement |
| 5. Record sync | full `css/` or scope runs, workspace checks | pages, record, expectations and gaps match the run |

Every step follows the same ritual as the other areas: the filtered run before
the change is the failing test (§16), then the touched crate's checks
(`cargo fmt --check` and `cargo clippy -p zip-style --all-targets -- -D warnings`,
and the same for `zip-engine`, `zip-css`, `zip-js` and `wpt-reftest` when
touched), the scope run, and the expectation file, record and topic docs
updated in the same change. The two fast suites stay green before every
commit.

## Risks

- **A vacuous pass from always showing the last frame or the first frame.**
  The paused/running/stopped references differ at the same page time, so a
  constant-frame implementation fails at least one of `img-paused` (green
  after 300 ms), `img-running` (red/green pair), `img-stopped` (green) and
  `stopped-reset-frame` (red). Check `frame_at` at 0, at 100 ms and at 300 ms
  while developing.
- **The runner clock and `requestAnimationFrame`.** Most cases wait with
  `waitForFrameTime`, which loops on `requestAnimationFrame` until the virtual
  time passes the delay. If the reftest realm advances timers without
  `requestAnimationFrame` callbacks or stops its frame loop early, the case
  skips with `a page runs a script`. Fix the clock, not the case, and check
  that the existing scripted reftests keep their result.
- **Pausing at the right time.** `paused` freezes at the frame of the time
  when the style changed; `stopped` resets to time 0; `running` starts each
  element at its own start time. A single global time for all elements fails
  `img-running` (per-element timelines) and `img-paused-normal-mixed`.
- **Zero-delay frames.** `anim-gr.gif` and `anim-gr.png` show green when
  stopped or paused at the start because frame 1 has a zero delay. Read the
  frame tables in Phase 0 before changing the decoder's frame selection; a
  change there can move `png/apng/` and `apng/` results.
- **Background propagation.** The root/body background reaches the canvas
  through CSS propagation; the animation state must follow the box whose
  background is displayed, not the element that painted it a second time.
- **Selector state staleness.** `:animated-image` must update on `src`
  changes, empty `src`, load completion and removal; `zip-style` caches
  computed styles per style change, so the flag must invalidate the same way.
- **Unrelated uncommitted work and Node.** The build needs Node; do not
  commit a machine-specific fix. Stage only this change's lines and check
  `git status` again before staging.

## Done when

- `css/css-image-animation` has **23 pass, 0 fail, 0 skip** in its fresh full
  run (22 reftests plus the 1 testharness file), and its expectation lines
  are removed for passed files.
- `docs/conformance/css.md` and, when the whole score moves, the global table
  in `docs/conformance/README.md` carry counts from the fresh runs; the
  expectation files, record and gaps agree.
- The `image-animation` property, `:animated-image` state and per-element
  image timeline invariants are in the topic docs that own them.
- The `gif`, `avif`, `apng`, `png` and image CSS reftest scopes, the two fast
  suites and the workspace checks pass, and no upstream case was edited.
- The commit is created and pushed per the project git workflow.

## Not this plan

- APNG encoding, or an APNG generator for tests.
- Features with no pinned automated case in these scopes: colour management
  beyond 8-bit sRGB (iCCP, non-P3 cICP, HDR, gamma), malformed-file recovery,
  and the 8 `png/apng/manual/` delay and play-count files.
- `image-animation` on `<canvas>` drawing, CSS animations of images, or a
  real-time animation loop with repaint scheduling: the engine still paints
  on demand at the page time its host or the runner passes to
  `Page::render_at`.
- `largest-contentful-paint/animated`: its APNG case needs the LCP entry API
  and first-frame emission before the file completes, which belongs to the
  `largest-contentful-paint` area plan (0 of 75 today).
- Any brick under `third-party/`, the embedding API, `zip-ffi` or the Swift
  shell.
