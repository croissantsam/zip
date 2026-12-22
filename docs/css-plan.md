# The CSS work plan to 100 %

This plan continues the CSS work with one person and small steps, like
[`svg-plan.md`](svg-plan.md). It covers both `css/` rows of the record: the
`css/` reftests through `zip-wpt-reftest` and the `css/` testharness files
through `zip-wpt-harness css`. The goal is zero remaining files in both rows:
no fail, no skip and no not-run file. The gate is a full run of each row that
compares green with `--complete`.

Rules that do not change ([`07-testing.md`](07-testing.md), §16):

- The suite is the test. No unit or integration test, and no edit of
  `tests/wpt`.
- All counts live in the two tables of
  [`conformance-status.md`](conformance-status.md). This plan names order and
  causes, not counts. Read the counts from the record and the expectation
  files (`wpt.reftest.expectations`, `wpt.css.expectations`).
- One behavior per step. Run the cases that cover it before the change and
  after it.
- A file passes only when a real run shows it. A skip is not a pass, and a
  skip must carry the name of the missing feature.
- Update the expectations, the record, `first-paint-log.md` and this plan in
  the same change that moves the numbers.

## Where CSS stands

- `zip-wpt-reftest` renders both pages of a reftest and compares the pixels.
  It runs page scripts on a virtual clock, waits for `load` and
  `reftest-wait`, paints block, inline, flex, grid and multicol layout, Ahem
  and loaded TrueType/OpenType text, images, gradients, borders, radii,
  shadows, clip paths and a first slice of inline SVG, and reads a local
  stylesheet. A page with no script, no missing resource, no unpaintable
  element and no foreign text reaches the comparison.
- `zip-wpt-harness css` runs the `css/` testharness files over loopback HTTP.
- Every other CSS file carries a line in an expectation file with its reason:
  a first difference at a pixel for a fail, or the missing feature for a
  skip.
- The remaining work has two kinds of cause. Runner gaps hide cases (local
  `url()` resources, scripts, `canvas`, nested documents, fonts). Engine gaps
  make measured cases differ (layout, text, fragmentation, grid, flex,
  transforms, paint, CSSOM).
- The oracle is engine against engine. A pass can be two equal mistakes.
  `--verify-passes --chromium` checks a sample; judge its confirmed list, not
  the disproved total, because Chromium draws page text with a real font where
  the engine draws squares.
- The multi-agent lane split is in [`css-fix-plan.md`](css-fix-plan.md). The
  speed rules are in [`css-speed-plan.md`](css-speed-plan.md). This plan is
  the single-person roadmap.

## Step 0: baseline and queue (do this first)

1. Settle the working tree. Do not overwrite another agent's uncommitted
   files. Measure from a known commit.
2. Build the release runners:

   ```sh
   cargo build --release -p zip-wpt-reftest -p zip-wpt-harness -p zip-conformance
   ```

3. Run both full scopes in the background and compare with `--complete`:

   ```sh
   ./target/release/zip-wpt-reftest --jobs 4 --out target/css-full/wpt.reftest.results \
     --summary --fail-causes 2>target/css-full/reftest.log
   ./target/release/zip-conformance compare \
     --expectations tests/zip-expectations/wpt.reftest.expectations \
     --results target/css-full/wpt.reftest.results --complete

   ./target/release/zip-wpt-harness css --jobs 4 --out target/css-full/wpt.css.results \
     --details --failures 2>target/css-full/css-harness.log
   ./target/release/zip-conformance compare \
     --expectations tests/zip-expectations/wpt.css.expectations \
     --results target/css-full/wpt.css.results --complete
   ```

4. Write the working queue under `target/css-queue/` (not committed). Group
   every remaining file by directory, then by first difference or first failed
   test in the log. Name one shared cause per group. Put a file with no shared
   cause in a research bucket.
5. Keep `tests/tools/wpt-reftest/smoke.txt` as the fast gate for every layout
   or paint change.

Gate: both comparisons exit 0, and every remaining CSS file has one named
cause. Put the first ten steps below in order from the queue, not from memory.

## The loop for one step

1. Pick one cause from the queue and the directory that holds it.
2. Run that directory before the change:

   ```sh
   ./target/release/zip-wpt-reftest --filter css/<dir> --jobs 2 \
     --out target/one.results --fail-causes
   ./target/release/zip-wpt-harness css --filter css/<dir> --jobs 2 \
     --out target/one.results --details --failures
   ```

3. Fix one behavior in the crate that owns it (`zip-css`, `zip-style`,
   `zip-layout`, `zip-paint`, `zip-js`, `zip-engine`, or a runner in
   `tests/tools`).
4. Rebuild release, run the directory, run the smoke set if layout or paint
   changed, and run the full affected row when the change is wide.
5. Run the checks: `cargo fmt --all -- --check`,
   `cargo clippy --workspace --all-targets -- -D warnings`,
   `cargo test --workspace`, `cargo run -p zip-conformance -- check`, the
   `url/` suite and the html5lib parser cases.
6. Update the expectation lines that changed, the record tables from the run,
   the log, and the step state in this plan. Commit.
7. Every loss is reported. A fail that appears because a page is now rendered
   correctly is still recorded as a fail until the page passes.

## Phase 1: unlock the hidden cases

Each item turns skips into measured cases. Take them in the order the queue
shows from the expectation files:

1. **Same-color pairs.** Split "both pages paint the same color" into honest
   blank pairs and pages where layout painted no box. The second group is a
   layout or paint failure that now becomes visible.
2. **Local `url()` resources.** Serve local files and stylesheets that the
   runner rejects. Keep templated `{{hosts}}`/`{{ports}}` URLs as a named
   runner limit only when no local file exists.
3. **Scripts.** Find why a page keeps the `script` skip: a module script, a
   script that never settles, or a page that waits for `animationend` or
   `transitionend`. Fix what the engine can run (timers, frames, events) and
   keep a named reason for what needs the animation track.
4. **`<canvas>`.** A small software 2D canvas with fills, gradients, paths
   and Ahem text makes the canvas reftests measurable.
5. **Fonts and text.** Register more suite fonts, keep `@font-face` loading
   local, and resolve the font-family fallback so a page keeps the `text` skip
   only when the engine cannot draw its face.
6. **Nested documents.** Render `iframe`, `object` and `embed` content into
   its box; handle `video` and `audio` as a named track.
7. **Reference files.** The few cases with a missing reference file are a
   runner path or case-lookup gap.
8. **Harness skips.** The `css/` testharness files that report zero tests need
   the reason classified: missing API, module script, worker, or harness
   timeout. Layout API and Paint API files move to their feature track.

Gate: every skip in both rows carries the name of a missing feature, and no
skip says only "not triaged".

## Phase 2: the reftest failure clusters, in order

Work the largest shared cause first. The order below is the default; change
it only when the queue shows a bigger cause, and record why in this plan.

1. **CSS2 core layout.** `css/CSS2`: absolute positioning and containing
   blocks, floats and clearance, inline formatting, normal flow, margin
   collapsing, replaced elements, background and border on the root.
2. **Writing modes and logical properties.** `css/css-writing-modes`,
   `css/css-logical`: vertical text, logical-to-physical mapping, bidi,
   `text-orientation`, orthogonal flows, logical sizing.
3. **Fragmentation.** `css/css-break`, `css/css-multicol`, `css/css-page`:
   block and inline fragmentation, class A/B/C breaks, columns, `column-fill`,
   `box-decoration-break`, page size and margins, print pagination.
4. **Grid.** `css/css-grid`: track sizing, intrinsic minimums, `minmax()`,
   `repeat()` and auto-fit, placement, subgrid, grid lanes, alignment,
   baseline alignment, grid items and abspos, per-axis writing modes.
5. **Flexbox.** `css/css-flexbox`: shrink and grow with min/max, `flex-basis`,
   wrapping and `balance`, alignment, auto margins, abspos children, flex
   fragmentation.
6. **Inline text.** `css/css-text`, `css/css-inline`, `css/css-text-decor`,
   `css/css-ruby`: line breaking, `word-break`, `line-break`, wrapping,
   `text-align` and justification, `text-wrap: balance` and `pretty`,
   `text-autospace`, `text-box-trim`, bidi runs, decorations and shadows,
   ruby layout.
7. **Sizing and containment.** `css/css-sizing`, `css/css-contain`,
   `css/css-display`: intrinsic sizes, `aspect-ratio`, `min-content` and
   `max-content`, `contain: size` and `layout`, container queries,
   `content-visibility`.
8. **Positioning.** `css/css-position`, `css/css-anchor-position`,
   `css/css-sticky`: static position, `inset`, sticky offsets, anchor
   references and fallbacks, `position-area`, `position-try`.
9. **Transforms and motion.** `css/css-transforms`, `css/motion`,
   `css/css-viewport`: 3D transforms, `preserve-3d`, `backface-visibility`,
   transform origin and boxes, singular matrices, individual properties, path
   and shape offsets, zoom.
10. **Paint and effects.** `css/css-backgrounds`, `css/css-borders`,
    `css/css-images`, `css/css-shapes`, `css/css-masking`,
    `css/filter-effects`, `css/compositing`, `css/css-shadow`: background
    layers and clipping, corner shapes, gradients and images, `shape-outside`
    with real float shapes, `clip-path` and `mask` over text, filters and
    backdrop filters, blend modes, shadows and outlines.
11. **Tables.** `css/css-tables`, `css/CSS2/tables`: column and row sizing,
    border collapsing, captions, rowspan/colspan, anonymous table boxes.
12. **Generated content, lists and counters.** `css/css-content`,
    `css/css-counter-styles`, `css/css-lists`, `css/css-pseudo`:
    `::before`/`::after` boxes, quotes, counters and ranges, marker boxes,
    first-line and first-letter, selection and highlight pseudo-elements.
13. **Cascade, values and selectors.** `css/selectors`, `css/css-values`,
    `css/css-conditional`, `css/css-cascade`, `css/css-variables`,
    `css/css-nesting`, `css/css-mixins`, `css/css-properties-values-api`,
    `css/css-color`: selectors and specificity, `@supports` and `@media`,
    layers and scoping, custom properties and registered properties,
    nesting, value functions, color spaces and HDR.
14. **Animations and transitions.** `css/css-animations`,
    `css/css-transitions`, `css/css-view-transitions`: keyframes, timing
    functions, interpolation, events, transitions, view-transition
    snapshots on the virtual clock.
15. **UI and interaction.** `css/css-ui`, `css/css-highlight-api`,
    `css/css-scroll-snap`, `css/css-scroll-anchoring`,
    `css/css-overscroll-behavior`: box sizing, resizing, cursors, outlines,
    highlight ranges, scroll snapping and anchoring, scrollbars.
16. **Everything left.** Remaining small directories in the queue, each with
    a named cause.

Gate: each cluster moves the row by its shared cause, the smoke set stays
green, and every loss is recorded.

## Phase 3: the testharness row

The `css/` harness files test APIs and computed values, not pixels. Work them
in this order, in parallel with the reftest cluster that shares the code:

1. **Parser, cascade and values.** `selectors`, `css-values`,
   `css-conditional`, `css-cascade`, `css-variables`, `css-logical`,
   `css-nesting`, `css-color`: a fix here moves both rows.
2. **CSSOM.** `cssom`, `cssom-view`, `css-parser-api`: style declarations,
   rule objects, `getComputedStyle`, geometry queries. Layout-dependent
   queries wait for the matching layout cluster.
3. **Typed OM.** `css-typed-om`: value objects, `attributeStyleMap`,
   `computedStyleMap` over the existing parser and computed values.
4. **Registered properties.** `css-properties-values-api`.
5. **Layout-dependent assertions.** `css-grid`, `css-flexbox`, `css-align`,
   `css-sizing`, `css-anchor-position`, `css-overflow`, `css-scroll-snap`,
   `css-tables`, `css-shapes`, `css-position`: geometry and used values
   follow the reftest clusters.
6. **Animations and transitions.** `css-animations`, `css-transitions`,
   `css-view-transitions`: animation API, events and the virtual clock.
7. **Worklets.** `css-paint-api`, `css-layout-api`: run the worklet script in
   the engine realm and paint or lay out its result.
8. **The rest.** `css-fonts`, `css-mixins`, `css-shadow`, `css-ui`,
   `css-pseudo`, `filter-effects` and the small directories.

## Feature tracks

A track starts when a cluster cannot move without a missing subsystem. Each
track has one owner, a design note under `docs/conformance/`, and a named WPT
subset.

| Track | Exit condition |
|---|---|
| Fonts and WOFF2 | Local and suite faces load, metrics and shaping match the cases, `css/WOFF2` and `css/css-fonts` reach the comparison |
| Canvas and replaced content | Software 2D canvas, missing image formats, `object-fit` and video poster cases measure |
| Frames and embedded content | `iframe`, `object`, `embed` render into their boxes |
| Animations and view transitions | CSS animations, transitions and view transitions run on the virtual clock and fire their events |
| Houdini worklets | Paint API and Layout API worklets run in the realm |
| Print and pages | `css-page` pagination, page boxes and print media |
| Testharness harness gaps | Module scripts, workers and zero-test files settle or carry a named limit |

## First ten steps (one person)

1. Baseline both rows and write `target/css-queue/`.
2. Split the same-color skips; fix the largest "painted no box" cause.
3. Serve the local `url()` resources the runner rejects.
4. Classify the `script` skips; fix timers and frames; open the animation
   track for `animationend` waits.
5. `iframe` render into its box.
6. CSS2 absolute positioning and containing blocks.
7. Writing modes, logical properties and bidi.
8. Block fragmentation and multicol columns.
9. Text: line breaking, wrapping and alignment.
10. Grid track sizing and subgrid; then flex shrink.

Take the next steps from the queue after each full run.

## Done when

- Both `css/` rows of the record have zero fail, zero skip and zero not-run
  files, and both full runs compare green with `--complete`.
- `wpt.reftest.expectations` and `wpt.css.expectations` hold no `css/` line
  left for work, and the skip reasons that remain are documented limits only.
- `cargo fmt --all -- --check`,
  `cargo clippy --workspace --all-targets -- -D warnings`,
  `cargo test --workspace`, `cargo run -p zip-conformance -- check`, the
  `url/` suite and the html5lib parser cases pass.
- A Chromium sample of the new passes confirms them or names the confirmed
  share.

## Risks

- **Engine against engine can pass the same wrong page twice.** Sample with
  Chromium after each cluster and keep the confirmed share.
- **Unlocking a skip grows the fail list.** That is measured progress, not a
  regression; record it.
- **Some cases need a missing subsystem.** Do not hide a skip or edit a case.
  Open a feature track and keep the record honest.
- **The full harness run is long.** Run filtered directories while iterating
  and the full rows only at phase boundaries.
- **Another agent may edit the same files.** Check `git status` first, keep
  one writer per file, and never discard uncommitted work.
- **A pin move resets the baseline.** Take a new full run and a new queue.
