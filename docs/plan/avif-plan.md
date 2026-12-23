# The avif work plan

This plan brings the `avif/` area from its recorded baseline to its final state:
the two pinned reftests pass whole (2 pass, 0 fail, 0 skip, 0 remaining). The
test rules stay in §16 ([`07-testing.md`](../07-testing.md)): the suite is the
test, no upstream case changes, and every count comes from a run. The work
touches the AVIF decoder of `zip-paint`, the image cache and paint path of
`zip-engine`, the reftest runner (`tests/tools/wpt-reftest`), the harness and
the conformance tooling. No `zip-ffi`, `zip-shell` or `third-party/` brick is
involved.

## Status

Done on 2026-12-23 at pin `3d7a5a5ccb0373abe7072dab20be08072ac99753`:
`avif/` passes both reftests whole (**2 pass, 0 fail, 0 skip, 0 remaining**).
`zip-wpt-reftest` owns the area; `tests/tools/run-subdir.sh avif` runs it and
compares against `tests/zip-expectations/wpt.avif-reftest.expectations`.

- The baseline run through `zip-wpt-reftest --filter avif` gave two skips with
  `1 case not rendered: a page holds an element the engine cannot paint: <img>`,
  because `.avif` was not a supported resource extension.
- The AVIF decoder lives in `zip-paint/src/decode/avif.rs`. It uses the
  pure-Rust `heifer` crate (`default-features = false`, feature `avif`, MSRV
  1.85, MIT/Apache-2.0) for the ISOBMFF/HEIF container, the AV1 bitstream and
  the 8-bit sRGB conversion; `heifer` also decodes the image sequence and
  handles the `lsel` property with `layer_id = 0xffff`. The container reader
  and the AV1 decoder are therefore a dependency, not code in this workspace.
  One decoder thread and a 16,777,216 pixel cap are passed to the decoder;
  the sequence caps are 4,096 frames and a 1 ms floor per frame.
- `decode_avif_animation` reads the `avis` track timing and decodes only the
  frame of the requested page time; `Page::render_at` and the image cache use
  it beside the GIF animation through one `ImageAnimation` enum.
- At 0 ms `animated-avif.avif` is red and at 1,000 ms (frame 25) it is green;
  the reference `green.avif` decodes to a green close to it within the
  declared `maxDifference=3` allowance.
- `avif` is a reftest-owned area in `run-subdir.sh`, `merge-scoped.sh`,
  `conformance-pages.py` and the CI area list; it is no longer in
  `longtail-areas.txt`, and the old harness expectation file is gone.
- The untested AVIF features stay in [`conformance/gaps.md`](../conformance/gaps.md).

## Baseline

Baseline on 2026-12-22 at pin `3d7a5a5ccb0373abe7072dab20be08072ac99753`:
`avif/` holds **2 test files: 0 pass, 0 fail, 2 skip, 2 remaining** (0.0 % of
the area; 0.0 % of all remaining). Both lines in
`tests/zip-expectations/wpt.avif.expectations` are skips from the long-tail
harness with reason `not a testharness test`. Nothing in the area has been run
by the runner that owns it.

## Where avif stands

- `avif/` has two files, both **reftests** with `<link rel="match">`:
  - `avif/lsel-layer-id-ffff.html`: a 100×100 green AVIF at its intrinsic
    size, compared with `avif/lsel-layer-id-ffff-ref.html`, which paints
    `../images/green-100x100.png`. The resource
    `avif/resources/lsel-layer-id-ffff.avif` (331 bytes) is a still AVIF: one
    item in `meta` with `ispe`, `pixi`, `av1C`, `colr` and an **essential
    `lsel` property with `layer_id = 0xffff`**. The file comment states that
    `0xffff` selects no particular layer (it enables progressive rendering
    without requiring it), so the decoder must accept the property and paint
    the item instead of rejecting an unknown essential property.
  - `avif/animated-avif-timeout.html`: an `<img>` of
    `../images/animated-avif.avif`, scaled to `height:500px` with
    `image-rendering:crisp-edges`, waits 1,000 ms after `onload` on a
    `reftest-wait` page, then removes `reftest-wait`. The reference paints
    `../images/green.avif` at the same height. The case has
    `<meta name="fuzzy" content="maxDifference=0-3; totalPixels=0-250000">`.
    The resource is an **AVIF image sequence** (`ftyp` brands `avis`, `avif`,
    `msf1`, `iso8`, `mif1`, `miaf`, `MA1A`; 42,404 bytes): one still item in
    `meta` plus a `moov` track whose `stsd` sample entry is `av01`, `stts`
    with one entry of 1,801 samples at 512 ticks (40 ms at the 12,800
    timescale), and 1,801 chunk offsets in `stsz`/`stco` into `mdat`. The first
    frame is red and the second frame is green; the case proves that the
    second frame replaces red with green quickly, within the 1,000 ms timeout,
    instead of leaving the first frame or a blank image.
- The area runs today through `tests/tools/run-longtail.sh` via
  `tests/tools/longtail-areas.txt` (line 191), which sends it to
  `zip-wpt-harness`. `zip-wpt-harness/src/http/handlers/reply.rs` has no
  `image/avif` content type, and the harness does not run reftests, so both
  files are skips.
- `tests/tools/run-subdir.sh` has reftest branches for `css`, `gif`, `mathml`,
  `svg` and `webvtt`, and none for `avif`. `tests/tools/merge-scoped.sh`,
  `tests/tools/conformance-pages.py` (`SOURCES` and `DEDICATED_JOBS`) and the
  CI areas list name `gif` and the other reftest areas, not `avif`.
- `zip-paint/src/decode.rs` decodes PNG, JPEG, ICO and GIF by signature.
  `zip-paint/Cargo.toml` has `png` and `zune-jpeg` only; no AV1 or AVIF crate
  is in `Cargo.lock`. `decode_image` returns `None` for an AVIF signature.
- `tests/tools/wpt-reftest/src/resources/urls.rs` (`supported_extension`) and
  `tests/tools/wpt-reftest/src/resources/data.rs` (`data_url_bytes`) accept
  PNG, JPEG, ICO, GIF, SVG and fonts, not AVIF. The reftest runner reads local
  images through `Page::set_resource_loader`.
- `Page::render_at(milliseconds)` and the page-clock read of
  `tests/tools/wpt-reftest/src/script.rs` already exist from the GIF work, and
  the reftest comparison already reads `<meta name="fuzzy">`. The only other
  pinned file that names `.avif` outside `avif/` is
  `webcodecs/image-decoder.https.any.js`, which belongs to `webcodecs/` and
  stays there.

What is missing:

- **No reftest scope for `avif/`.** No runner owns the area, and the
  expectation file belongs to the wrong runner (same situation as `gif/` in
  [`gif-plan.md`](gif-plan.md) Phase 1).
- **No AVIF or AV1 decoder.** The container (ISOBMFF/HEIF) and the AV1
  bitstream are both unread. No crate in the workspace decodes AV1.
- **No animated AVIF model.** The GIF frame model in
  `zip-paint/src/decode/gif.rs` is GIF-specific; an AVIF image sequence is a
  timed track of AV1 samples, not a list of self-contained images.
- **No engine path for an animated AVIF.** The image cache holds one decoded
  bitmap per URL keyed by URL and content hash; the GIF time hook must be
  shared with the new animation type without changing existing GIF or still
  image results.
- **No proof the cases render.** Both cases must reach a real comparison: the
  lsel case fails on white against green if the image is not decoded, and the
  animated case must not become a `same-color` skip or a vacuous pass.

## Decisions, before any code

1. **`zip-wpt-reftest` owns `avif/`.** Both files are reftests, so the reftest
   runner is their owner, as for `css`, `gif`, `mathml`, `svg` and `webvtt`.
   Add an `avif` branch to `tests/tools/run-subdir.sh` (reuse the direct-in-root
   guard that `gif` uses), create
   `tests/zip-expectations/wpt.avif-reftest.expectations`, drop `avif` from
   `tests/tools/longtail-areas.txt`, and retire
   `tests/zip-expectations/wpt.avif.expectations` in the same change. Add
   `avif` to `merge-scoped.sh`, `conformance-pages.py` (`SOURCES`, the
   expectation mapping and `DEDICATED_JOBS`) and the CI areas list next to
   `gif`.
2. **The decoder lives in `zip-paint` and stays platform independent.** It
   takes bytes and returns RGBA pixels, like the PNG, JPEG, ICO and GIF
   decoders. `decode_image` recognises AVIF by its `ftyp` major brand
   (`avif`, `avis`) and returns the first frame of a still or animated file, so
   every existing caller keeps its contract.
3. **Pick one AV1 decoder dependency, with a measured build.** The chosen
   crate is `heifer` 1.9.0 (`default-features = false`, features `["avif"]`):
   it builds on the workspace toolchain, is pure Rust with no C library, and
   decodes the three pinned files (`lsel-layer-id-ffff.avif`, `green.avif`
   and the 1,801-frame `animated-avif.avif`) in one dependency. The other
   candidates considered were:
   - a pure-Rust AV1/AVIF crate (for example `avif-decode`, `zenavif`,
     `oxideav-avif`, `heifer`), preferred because it keeps the engine free of
     C build steps and works on macOS and Linux CI without system packages;
   - `dav1d`/libavif bindings only if no pure-Rust option decodes both pinned
     files correctly.
   The candidate must build with the workspace's Rust 1.85 minimum, add no
   runtime system library, pass `cargo clippy -D warnings` and have a license
   compatible with the project. Record the chosen crate and its version in
   `zip-paint/AGENTS.md` and `Cargo.lock`. If no candidate meets the bar,
   report the blocker instead of writing an AV1 decoder by hand.
4. **The container reader follows the same dependency.** `heifer` reads the
   ISOBMFF/HEIF boxes (`meta`, `pitm`, `iloc`, `iinf`, `iprp`, `ispe`, `pixi`,
   `av1C`, `colr`, `lsel`) and the `moov` track of an image sequence, and it
   maps malformed or unsupported files to `None`. Our code checks the `ftyp`
   brand, applies the pixel and frame caps, converts durations to whole
   milliseconds and returns the `RgbaImage`; it never calls `unwrap` on the
   decoder result.
5. **Property rules follow AVIF.** An unknown **essential** item property
   fails the item, except the ones the spec defines. `lsel` is parsed: its
   `layer_id` selects a layer, and `0xffff` (and `0x0000`) select all layers,
   so the item decodes normally. `ispe` gives the display size and must match
   the decoded frame or stay inside the image; `colr` (nclx with sRGB defaults)
   and `pixi` are read but the pinned cases are 8-bit sRGB (`green` is uniform,
   the lsel item is uniform green), so colour conversion stays the AV1
   decoder's standard 8-bit YUV-to-RGB. Alpha auxiliary items, grids, rotation,
   mirror, clean aperture and gain maps are not required by the pinned cases;
   implement only what a pinned case needs and record the rest in
   `docs/conformance/gaps.md`.
6. **An image sequence is timed samples, not GIF-style disposal.** For the
   pinned file each sample is a complete frame of the same `ispe` size; the
   timing is `stts` sample count and delta over `mdhd` timescale, rounded to
   milliseconds. Provide `decode_avif_animation(data) -> Option<AvifAnimation>`
   with `width()`, `height()` and `frame_at(milliseconds)`, and have the engine
   treat GIF and AVIF animations through one small enum/source in the image
   cache. Decode frames on demand up to the asked frame and keep only the
   selected frame's RGBA canvas; do not keep 1,801 RGBA canvases of a 500 px
   image (the pinned file is 500×500 at CSS size; the decoded frame size comes
   from `ispe`). A non-looping sequence holds its last frame at or after its
   total duration; a looping one follows the sequence loop/`edts` if present,
   otherwise plays once. The pinned case asks for 1,000 ms: frame 25 at 40 ms
   per frame, which must be green. Also verify at 0 ms that the frame is red,
   so the pass is not vacuous.
7. **Bounds are explicit.** Cap the number of frames (at least 1,024 is needed
   for the pinned file's 1,801 samples — set the cap to 4,096), the image
   dimension, the logical screen pixels (16,777,216), the total decoded frame
   pixels (67,108,864, or a documented bound that allows two 500×500 frames per
   requested time) and the total duration used for modulo. Reject a file over a
   cap with `None` instead of growing memory. Record the caps in
   `docs/conformance/gaps.md`.
8. **The runner and engine stay honest.** Add `"avif"` to
   `supported_extension` in `wpt-reftest/src/resources/urls.rs` and
   `"image/avif"` to `data_url_bytes` in `resources/data.rs` (and
   `image/avif` to `wpt-harness`'s content-type table for completeness). No
   special case for the two files: the lsel case passes from a decoded green
   image compared with the green PNG, the animated case from a decoded timed
   frame at the page clock's 1,000 ms compared with `green.avif` (which needs
   the same still decoder). Do not edit upstream `reftest-wait.js`, the
   references or the fuzzy meta.

Reftests run only in CI, never locally. Every `zip-wpt-reftest` run below
happens in a CI job.

## Phase 0: a fresh baseline and a decoder choice

No behaviour change. Only honest numbers and a build decision.

- In CI, run `cargo run -p zip-wpt-reftest -- --filter avif --out
  target/wpt.avif-reftest.results --details` with no parallel edits. Today the
  runner discovers both reftests but the page-need check reports a `resource`
  skip because `.avif` is not a supported extension (the reference of the lsel
  case is a PNG, so the test page is the one that fails the check). Confirm
  whether it is `resource` or `element` and record it.
- Run `tests/tools/run-subdir.sh avif` and confirm today's harness skip and the
  missing runner branch.
- Evaluate the AV1 decoder candidates of Decision 3 in a scratch build or by
  trying the dependency on a branch: do they decode the `mdat` item of
  `avif/resources/lsel-layer-id-ffff.avif`, the still item of
  `tests/wpt/images/green.avif`, and at least one sample of
  `tests/wpt/images/animated-avif.avif`? Record build time, binary size,
  license and MSRV. Delete any scratch check afterwards.
- Gate: the baseline is reproducible, a decoder choice is written down, and the
  `url/` and html5lib fast suites are green.

## Phase 1: give `avif/` its reftest scope

- Add the `avif` branch to `tests/tools/run-subdir.sh` (direct-in-root like
  `gif`), an `avif` branch to `tests/tools/merge-scoped.sh`, `avif` entries to
  `tests/tools/conformance-pages.py` (`SOURCES`,
  `[("reftests", "wpt.avif.reftest.results")]`, the expectation mapping and
  `DEDICATED_JOBS`), and `avif` to the CI areas list next to `gif`.
- Create `tests/zip-expectations/wpt.avif-reftest.expectations` with the unchanged
  revision header and one skip line per case from the Phase 0 run. Remove
  `avif` from `tests/tools/longtail-areas.txt` and retire
  `tests/zip-expectations/wpt.avif.expectations` once CI uses the new one.
- Add the `avif` reftest CI job; do not add a local reftest command.
- Gate: the `avif` scope run reports both files through `zip-wpt-reftest`, the
  compare is green against the new expectations, and no other area's reftest
  results change.

## Phase 2: the still AVIF decoder and the lsel case

- Add the chosen AV1 decoder dependency to `zip-paint/Cargo.toml`.
- Write `zip-paint/src/decode/avif.rs` (split into a container module and an
  item/frame module if it grows past the 200–400 line target):
  - detect the `ftyp` box signature and parse the major brand/compatible brands;
  - parse `meta` boxes with a total, bounded offset reader: `hdlr` must be
    `pict`/`pict` handler; `pitm` gives the primary item id; `iinf`/`infe` maps
    ids to item types (`av01`); `iloc` gives the base offset and extents of the
    item into `mdat`; `iprp`/`ipco` and `ipma` attach properties to the primary
    item;
  - read `ispe` (width, height), `av1C` (configuration record: profile, level,
    bit depth, chroma subsampling; the decoder may also take the raw OBU
    stream), `pixi`, `colr` and `lsel`. An essential property that is unknown
    rejects the file; `lsel` is known once parsed and `layer_id == 0xffff`
    selects all layers;
  - feed the item bytes to the AV1 decoder, convert the planes to 8-bit RGBA
    (`RgbaImage::from_pixels`), and reject dimensions over the caps or a
    decoded size that does not match `ispe`.
- Wire `decode_image` to the AVIF branch by signature/`ftyp` brand; it returns
  the first frame.
- Add `avif` to the reftest runner's supported extensions. No other runner
  change yet.
- Gate (in CI): `cargo run -p zip-wpt-reftest -- --filter avif` makes
  `lsel-layer-id-ffff.html` pass (green image against green PNG) or shows a
  measured pixel difference; it is no longer a `resource` skip. The animated
  case still fails (red first frame vs green reference) or is still a skip on
  the sequence path — record which. Check the `png/` area and the other
  image-bearing reftest subsets have not moved. Record the caps and the
  unsupported AVIF properties in `docs/conformance/gaps.md`.

## Phase 3: AVIF image sequences and the animated case

- Extend the AVIF reader to an `avis` file: after the still `meta`, read
  `moov` → `trak` → `mdia` → `mdhd` (timescale) and
  `minf`/`stbl`: `stsd` (`av01` entry with the same `av1C` and `ispe`),
  `stts` (sample count and delta), `stsc` (sample-to-chunk runs),
  `stsz`/`stz2` (sample sizes) and `stco`/`co64` (chunk offsets). Resolve each
  sample to its byte range in `mdat`. Reject truncated or inconsistent tables.
- Add `AvifAnimation` with `width()`, `height()` and
  `frame_at(milliseconds)` as in Decision 6. Decode only the sample selected by
  the time (monotonic decode up to it), compose it onto a transparent or black
  canvas per spec (each sample is a complete image; no GIF disposal), and hold
  the last frame after the end for a non-looping sequence.
- Unify the engine image cache source: a static bitmap, a GIF animation or an
  AVIF animation, selected by `Page::render_at(milliseconds)`. Keep the time in
  the render cache key as the GIF work does. A still image ignores the time.
  Do not change pixels of existing pages at time 0 without an animated image.
- Gate: `avif` scope run gives **2 pass, 0 fail, 0 skip**. During development
  check that `frame_at(0)` of `animated-avif.avif` is red and `frame_at(1000)`
  (or the page-clock value the runner reports) is green, so the pass does not
  come from painting the last frame or the reference's still image. The page
  clock of the animated case must reach 1,000 ms via `setTimeout` on the
  virtual clock (it already does for reftest scripts). Re-run the `gif/` scope
  and the image-bearing CSS reftest subsets to prove no regression.

## Phase 4: verify with Chromium and record the result

- Run the two cases with `--chromium auto` (one reference screenshot each:
  `lsel-layer-id-ffff-ref.html` and `animated-avif-timeout-ref.html`) and
  confirm the engine render matches the browser within the declared fuzzy
  allowance. The animated reference needs the still AVIF decoder too, so this
  also verifies it independently.
- Remove the two skip lines from
  `tests/zip-expectations/wpt.avif-reftest.expectations` (keep the header)
  only when the full scope run passes whole.
- Regenerate `docs/conformance/avif.md` with
  `tests/tools/conformance-pages.py` and update the global table in
  `docs/conformance/README.md` only with the numbers from that run.
- Update `zip-paint/AGENTS.md` with the AVIF invariants (container rules, lsel,
  sequence timing, caps, chosen decoder and why), the `zip-engine` topic doc
  with the shared animation source, and the `wpt-reftest` topic doc with the
  `.avif` resource rule. Update the `AGENTS.md` command list. Record the real
  limits in `docs/conformance/gaps.md`: alpha auxiliary items, grids, rotation,
  mirror, clean aperture, gain maps, 10/12-bit and non-sRGB colour are not
  covered by a pinned `avif/` case; `image-rendering: crisp-edges` is still not
  implemented and does not affect these uniform-color pairs; the engine has no
  real-time animation loop, only the host-supplied page time.
- Run `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets
  -- -D warnings`, the `url/` and html5lib fast suites, the `avif` scope
  compare, the `gif` scope compare, and the affected image/CSS reftest subsets.
  Run the C ABI smoke test only if `zip-ffi` was touched (it should not be).
- Gate: checks green, no upstream case edited, and the expectation file, area
  page, record and gaps agree with the run.

## Work order

| Step | Gate (run before and after) | Expected result |
|---|---|---|
| 0. Fresh baseline + decoder pick | `zip-wpt-reftest --filter avif --details`, `run-subdir.sh avif`, candidate checks | baseline redocumented; decoder build decision recorded; fast suites green |
| 1. Reftest scope | `avif` scope run and compare | the two cases run through `zip-wpt-reftest`; no other area moves |
| 2. Still AVIF + lsel | filtered `avif` run, `png/` and image reftest subsets | lsel case passes or shows a real pixel failure; no `resource` skip; no regressions |
| 3. Image sequence | filtered `avif` run, `gif` scope, image CSS subsets | both cases pass whole; time 0 red and time 1,000 ms green verified |
| 4. Chromium + record | `--chromium auto` on the two refs, full `avif` scope, workspace checks | 2 pass, 0 fail, 0 skip; expectation, page, record and gaps updated |

Every step follows the same ritual as the other areas: the filtered run before
the change is the failing test (§16), then the touched crate's checks
(`cargo fmt --check`, `cargo clippy -p zip-paint --all-targets -- -D warnings`,
and the same for `zip-engine` and `wpt-reftest`), the `avif` run, and the
expectation file, record and topic docs updated in the same change. The two
fast suites stay green before every commit.

## Risks

- **A decoder crate that does not build on the workspace toolchain.** The
  candidates have different MSRV, SIMD and build-script needs. Measure the
  build in Phase 0 before design work; do not add a C toolchain requirement to
  macOS/Linux CI without a measured need.
- **A vacuous pass from both sides decoding the same wrong pixels.** The lsel
  pair is green AVIF against green PNG, so an undecoded image fails (white
  against green); the animated pair is green AVIF against green AVIF, so a
  decoder that paints white for both would hit the uniform-pair rule: since
  both pages hold an `<img>`, that is a `same-color` skip, not a pass. The
  `--chromium` check of Phase 4 and the 0 ms red check keep the pass honest.
  Check that the blank/same-color rules give a skip or fail, never a pass.
- **The 1,801-sample sequence.** Decoding every frame would be slow and use
  too much RAM. Decode only up to the selected sample; keep one composed
  canvas; set and document the frame cap above 1,801. Measure wall time and
  memory of the filtered `avif` run and report both.
- **Timing rounding.** `stts` delta × 1,000 / timescale can round a frame
  boundary. Use integer math (delta × 1,000 / timescale) and check the
  selected frame at the exact page time the runner reports; the 1,000 ms
  timeout and the fuzzy allowance leave room, but a rounding bug at 40 ms
  boundaries would change the frame.
- **The `lsel` essential property.** Rejecting an unknown essential property is
  correct in general; rejecting `lsel` with `layer_id = 0xffff` is the bug this
  case tests. Implement `lsel` explicitly and keep the unknown-essential
  rejection for everything else.
- **The engine image cache source enum.** Touching the cache path that GIF and
  still images share can move CSS and `png/` results. Keep `render_at(0)`
  identical for still images and animations, compare the full `gif` scope and
  the image CSS subsets, and check the render cache key includes time.
- **Memory on a hostile AVIF.** A container can claim a huge `ispe`, a large
  sample count or many chunks pointing into `mdat`. Enforce the caps in the
  box reader before allocation; every extent is range-checked against the
  file length; malformed input returns `None`.
- **Unrelated uncommitted work.** Check `git status` first; stage only this
  change's lines and do not overwrite other agents' work.

## Done when

- `zip-conformance compare --complete` is green for `avif/` with the two
  reftests passing whole, and no expectation line lacks a reason.
- `tests/tools/run-subdir.sh avif` runs the reftests through `zip-wpt-reftest`,
  the long-tail list no longer names `avif`, the old harness expectation is
  gone, and the CI areas list and `merge-scoped.sh` include `avif`.
- `docs/conformance/avif.md` and the global table carry counts from the fresh
  run: 2 test files, 2 pass, 0 fail, 0 skip, 0 remaining (100 % of the area).
- The AVIF container invariants, the chosen decoder dependency, the sequence
  timing model and the caps are written in the topic docs that own them, and
  `docs/conformance/gaps.md` states the untested AVIF features and the
  `image-rendering` limit.
- Workspace checks, the two fast suites, the `gif` scope and the affected
  image/CSS reftest subsets pass, and no upstream case was edited.

## Not this plan

- AVIF encoding, or an AVIF generator for tests.
- Features with no pinned `avif/` case: alpha auxiliary items, derived image
  grids, `irot`/`imir`/`clap` transforms, gain maps, 10/12-bit color, HDR
  color conversion, and the full AV1 profile matrix. Add them only when a
  pinned WPT case needs them, or record them as gaps.
- `webcodecs/` `ImageDecoder` for AVIF and other areas that mention `.avif`;
  they belong to their own areas and expectation files.
- A real-time animation loop in the engine, repaint scheduling or
  requestAnimationFrame-driven AVIF playback: the engine still paints on
  demand at the page time its host or the runner passes to `Page::render_at`.
- `image-rendering: crisp-edges` sampling, unless another case needs it.
- Any brick under `third-party/`, the embedding API, `zip-ffi` or the Swift
  shell. The decoder belongs to `zip-paint`, the cache/paint time to
  `zip-engine`, and the resource extension and clock read to the reftest
  runner.
