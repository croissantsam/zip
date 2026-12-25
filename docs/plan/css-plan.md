# The CSS work plan to 100 %

This plan continues the CSS work with one person and small steps, like
[`svg-plan.md`](svg-plan.md). It covers both `css/` rows of the record: the
`css/` reftests through `zip-wpt-reftest` and the `css/` testharness files
through `zip-wpt-harness css`. The goal is zero remaining files in both rows:
no fail, no skip and no not-run file. The gate is a full run of each row that
compares green with `--complete`.

Rules that do not change ([`07-testing.md`](../07-testing.md), §16):

- The suite is the test. No unit or integration test, and no edit of
  `tests/wpt`.
- All counts live in the two tables of
  [`conformance/README.md`](../conformance/README.md). This plan names order and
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
- Recent steps that are done: line clamp across block children, zoom and
  `sign()` lengths, viewport-segment media queries and `env()`, fallback boxes
  for form widgets and the generated-widget paint gap (all
  `css-ui/compute-kind-widget-generated` skips are gone), the split of
  paint-gap skips from blank pairs, `ch` against the monospaced advance,
  script skip classification by missing feature and script error detail, the
  writing modes computed values and logical size mapping in the harness row,
  initial and inherited values from the property table, align keyword
  validation, and the gap and `place-*` shorthands in `css/css-align/parsing`
  and `css/css-align/gaps` (both parse scopes pass; the gap failures left are
  animation interpolation), and grid parsing plus the `grid-row`,
  `grid-column`, `grid-area`, `grid-template` and `grid` shorthands in
  `css/css-grid/parsing` (38 pass, 22 fail, 1 skip; the failures left need
  layout-computed grid tracks or computed grid-line math), and flex shorthands
  (`flex`, `flex-flow`), `flex-basis` validation and computed calc(), `order`
  validation and the `-webkit-` flex aliases in `css/css-flexbox/parsing` and
  `css/css-flexbox/getcomputedstyle`, plus canonical `calc()` serialization
  and numeric/length `calc()` evaluation for flex (parsing scope now passes
  whole), and numeric `calc()` evaluation for `opacity`, `tab-size` and
  `z-index` (`calc-numbers` and `calc-integer` pass whole), and `width` and
  `height` now validate their grammar (`calc-invalid-parsing` passes whole),
  `transform: scale()` evaluates `abs()`/`sign()` with infinity and NaN, and
  `letter-spacing` validates and computes its `calc()` (`signs-abs-serialize`
  and `calc-letter-spacing` pass whole), and the shared math evaluator reads
  `pow()`, `sibling-index()`, `min()`, `max()` and `clamp()` for number
  properties (  `calc-complex-unresolved-serialize` passes whole), and `round()`, `mod()`
  and `rem()` evaluate for `opacity` and `transform: scale()`
  (`round-mod-rem-serialize` passes whole), and percentages keep their own
  math type (`round-mod-rem-invalid` passes whole), and the evaluator resolves
  used math for length, angle, time, resolution, flex and number properties
  (`signs-abs-computed` and `round-mod-rem-computed` pass whole), and
  `min()`, `max()`, `clamp()` and `progress()` validate, fold, serialize and
  compute across math properties, length math and `rgb()` channels (the
  `minmax`, `clamp` and `progress` scopes pass whole, and invalid `color`
  values are rejected). Start the next step from the queue, not from those
  done.

- The computed-style harness work (writing modes, logical sizes, initials,
  align parsing) lives in `zip-js/src/style/js/values/core/`, not in
  `zip-style`. Check `docs/first-paint-log.md` and `git log` before editing:
  the log is the owner of what moved and why.
- The oracle is engine against engine. A pass can be two equal mistakes.
  `--verify-passes --chromium` checks a sample; judge its confirmed list, not
  the disproved total, because Chromium draws page text with a real font where
  the engine draws squares.
- The multi-agent lane split is in [`css-fix-plan.md`](css-fix-plan.md). The
  speed rules are in [`css-speed-plan.md`](css-speed-plan.md). This plan is the
  single-person roadmap.

## Step 0: baseline and queue (already done)

The tree is clean and the baseline is current at pin `3d7a5a5`: the full
reftest and testharness comparisons are green against their expectation
files. Start directly at the first work step below. Take a fresh baseline
only when the pin moves or a wide change makes the queue stale: rebuild the
release runners in `target/release`, run both full scopes with `--jobs 4`,
compare with `--complete`, and rewrite the working queue under
`target/css-queue/` (not committed), grouping every remaining file by
directory and naming one shared cause per group.

Reftests run only in CI, never locally. CI uses
`tests/tools/wpt-reftest/smoke.txt` as the fast gate for every layout or print
change; do not run it locally.

## The loop for one step

1. Pick one cause from the queue and the directory that holds it.
2. Run that directory before the change (the reftest part runs only in CI,
   never locally):

   ```sh
   ./target/release/zip-wpt-harness css --filter css/<dir> --jobs 2 \
     --out target/one.results --details --failures
   ```

3. Fix one behavior in the crate that owns it (`zip-css`, `zip-style`,
   `zip-layout`, `zip-paint`, `zip-js`, `zip-engine`, or a runner in
   `tests/tools`).
4. Rebuild release, run the harness directory, and check the reftests and the
   smoke set in CI. Run the full affected row when the change is wide.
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

1. **Fonts and WOFF2.** `WOFF2` is all skip today, and `css-fonts` holds the
   next large skip group. Register the suite fonts, decode WOFF2, keep
   `@font-face` loading local, and resolve the font-family fallback so a page
   keeps the `text` skip only when the engine cannot draw its face.
2. **Generated widgets. Done for skips.** The fallback widget boxes and the
   generated-widget paint gap landed: `css/css-ui/compute-kind-widget-generated`
   has no skip left and `css/css-ui` measures its reftests. Keep the remaining
   `css-ui` failures in reftest cluster 19, not here.
3. **`<img>`, `<canvas>` and local `url()` resources.** Serve local files and
   stylesheets that the runner rejects; add a small software 2D canvas with
   fills, gradients, paths and Ahem text. Keep templated `{{hosts}}`/`{{ports}}`
   URLs as a named runner limit only when no local file exists.
4. **Nested documents.** Render `iframe`, `object` and `embed` content into
   its box; handle `video` and `audio` as a named track.
5. **Scripts.** The `script` skip is split by cause: module script, Layout
   API and Paint API worklets, view transitions, animation-event waits, and
   unnamed script failures. Fix what the engine can run (timers, frames,
   events) and keep a named reason for what needs the animation track.
6. **Same-color pairs. Split done.** Keep the honest blanks and move every
   "painted no box" case into the layout or paint cluster that owns it.
   A same-color skip whose page holds visible content is still a layout or
   paint gap, not a pass.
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
The order was set on 2026-12-23 from the remaining `fail` and `skip` lines of
`wpt.reftest.expectations`; counts stay in the record and the expectation
file, not here. This refresh puts CSS2 back first because it is the largest
remaining fail block after the writing-modes computed-value work moved the
harness row, and it drops the generated-widget skip cluster because the
fallback boxes unlocked it. Previous orders (2026-12-22, then the earlier
2026-12-23 order) are kept in the commit history.

1. **CSS2 core layout.** `css/CSS2` (`abspos`, `floats`, `floats-clear`,
   `linebox`, `tables`, `normal-flow`, `positioning`, `backgrounds`,
   `box-display`, `fonts`, `generated-content`, `syntax`): absolute
   positioning and containing blocks, floats and clearance, inline
   formatting, vertical-align, margin collapsing, tables, replaced elements,
   backgrounds. Largest remaining fail block in the reftest row.
2. **Writing modes and logical properties.** `css/css-writing-modes`,
   `css/css-logical`: vertical text, logical-to-physical mapping, bidi,
   `text-orientation`, orthogonal flows, logical sizing. The computed-value
   harness part moved; the reftest layout part is still open.
3. **Grid lanes.** `css/css-grid/grid-lanes`: lane placement, virtual tracks,
   span and track sizing.
4. **Flexbox and grid fragmentation.** `css/css-break/flexbox`,
   `css/css-break/grid`, `css/css-break/table`, and the rest of
   `css/css-break`: fragmentation of flex, grid and table containers, then
   block and line fragmentation.
5. **Flexbox layout.** `css/css-flexbox`: flex item sizing, alignment,
   wrapping and gaps.
6. **Multicol.** `css/css-multicol`: columns, `column-fill`,
   `box-decoration-break`, column spanners.
7. **View transitions.** `css/css-view-transitions`: view-transition
   snapshots on the virtual clock, navigation transitions.
8. **Inline text.** `css/css-text`, `css/css-text-decor`, `css/css-ruby`:
   `word-break`, `line-break`, wrapping, preserved space, `text-align` and
   justification, `text-wrap: balance` and `pretty`, `text-autospace`, bidi
   runs, decorations and shadows, ruby layout.
9. **Float shapes and overflow left.** `css/css-shapes`,
   `css/css-overflow` outside the line-clamp part already done:
   real float shapes, scroll markers, the remaining line-clamp boxes.
10. **Sizing and containment.** `css/css-sizing`, `css/css-contain`,
    `css/css-display`, `css/css-inline`: intrinsic sizes, `aspect-ratio`,
    `min-content` and `max-content`, `contain: size` and `layout`, container
    queries, `content-visibility`, run-in boxes.
11. **Fragmentation and pages.** `css/css-page`, `css/css-break` leftovers,
    `css/printing`, `css/css-rhythm`: page size and margins, print pagination,
    `box-decoration-break`.
12. **Positioning and anchor positioning.** `css/css-position`,
    `css/css-anchor-position`: static position, `inset`, sticky offsets,
    anchor references and fallbacks, `position-area`, `position-try`.
13. **Transforms, motion and zoom.** `css/css-transforms`, `css/motion`,
    `css/css-viewport`: 3D transforms, `preserve-3d`,
    `backface-visibility`, transform origin and boxes, singular matrices,
    individual properties, path and shape offsets, zoom.
14. **Paint and effects.** `css/css-backgrounds`, `css/css-borders`,
    `css/css-images`, `css/css-masking` outside `clip-path`,
    `css/filter-effects`, `css/compositing`, `css/css-shadow`: background
    layers and clipping, corner shapes, gradients and images, masks over
    text, filters and backdrop filters, blend modes, shadows and outlines.
15. **Generated content, lists and counters.** `css/css-content`,
    `css/css-counter-styles`, `css/css-lists`, `css/css-pseudo`,
    `::before`/`::after` boxes, quotes, counters and ranges, marker boxes,
    first-line and first-letter, selection and highlight pseudo-elements.
16. **Grid gaps and grid leftovers.** `css/css-gaps/grid`,
    `css/css-gaps/grid-lanes`, `css/css-grid/subgrid`,
    `css/css-grid/alignment`: gutters, subgrid, baseline alignment.
17. **Cascade, values and selectors.** `css/selectors`, `css/css-values`,
    `css/css-conditional`, `css/css-cascade`, `css/css-variables`,
    `css/css-nesting`, `css/css-mixins`, `css/css-properties-values-api`,
    `css/css-color`: selectors and specificity, `@supports` and `@media`,
    layers and scoping, custom properties and registered properties,
    nesting, value functions, color spaces and HDR.
18. **Animations and transitions.** `css/css-animations`,
    `css/css-transitions`, `css/css-view-transitions` harness: keyframes,
    timing functions, interpolation, events, transitions.
19. **UI and interaction.** `css/css-ui` failures left after the
    generated-widget unlock, `css/css-highlight-api` outside painting,
    `css/css-scroll-snap`, `css/css-scroll-anchoring`,
    `css/css-overscroll-behavior`: box sizing, resizing, cursors, outlines,
    highlight ranges, scroll snapping and anchoring, scrollbars.
20. **Everything left.** Remaining small directories in the queue, each with
    a named cause.

Gate: each cluster moves the row by its shared cause, the smoke set stays
green, and every loss is recorded.

## Phase 3: the testharness row

The `css/` harness files test APIs and computed values, not pixels. Work them
in this order, in parallel with the reftest cluster that shares the code.
The order was set on 2026-12-22 from the directories with the most `fail`
lines in `wpt.css.expectations`; counts stay in the record and the
expectation file, not here.

1. **Grid alignment and geometry.** `css/css-grid/alignment`, then the other
   `css/css-grid` harness directories: geometry of alignment and used grid
   values, on the same engine work as reftest cluster 16. Largest harness
   fail group.
2. **Typed OM.** `css/css-typed-om/the-stylepropertymap`,
   `css/css-typed-om/stylevalue-subclasses`: value objects,
   `attributeStyleMap`, `computedStyleMap` over the existing parser and
   computed values.
3. **Container queries and conditional.**
   `css/css-conditional/container-queries` and the rest of
   `css/css-conditional`: style and size queries, `@supports` and `@media`
   over the computed values, with the containment work of Phase 2 item 10.
4. **CSSOM and values.** `cssom`, `cssom-view`, `css-parser-api`,
   `css-values`, `css-cascade`, `css-variables`, `css-logical`,
   `css-nesting`, `css-color`, `css-fonts/parsing`: a fix here moves both
   rows. The initial/inherited answer path in `zip-js/src/style` is the place
   to extend before adding new engine surface.
5. **Selectors.** `css/selectors`, `css/selectors/old-tests`,
   `css/selectors/invalidation`: matching and invalidation, on the parser
   and style work that moves both rows. The selector matcher stays in
   `zip-css` until the whole `css/selectors` suite can test it alone; only
   then is it a brick candidate under `third-party/`.
6. **Align geometry.** `css/css-align/abspos` and the align geometry files:
   parsed alignment and gap values now compute, so the used values follow the
   reftest clusters. `css/css-align/parsing` and `default-alignment` pass
   whole; the gap files left in `css/css-align/gaps` are animation
   interpolation (track 4), and `content-distribution` keeps one
   scroll-container layout failure.
7. **Text analysis and i18n.** `css/css-text/i18n`, `css/css-text/parsing`:
   bidi, vertical text and value parsing.
8. **Registered properties and layout-dependent assertions.**
   `css-properties-values-api`, `css-flexbox`, `css-sizing`,
   `css-anchor-position`, `css-overflow`, `css-scroll-snap`, `css-tables`,
   `css-shapes`, `css-position`, `css-borders`, `css-fonts`: geometry and
   used values follow the reftest clusters.
9. **Animations and transitions.** `css-animations`, `css-transitions`,
   `css-view-transitions`: animation API, events and the virtual clock.
10. **Worklets.** `css-paint-api`, `css-layout-api`: run the worklet script
    in the engine realm and paint or lay out its result.
11. **The rest.** `css-mixins`, `css-shadow`, `css-ui` outside the manual
    skips, `css-pseudo`, `filter-effects` and the small directories.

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

Order set on 2026-12-23 from the remaining lines of
`tests/zip-expectations/wpt.reftest.expectations` and
`wpt.css.expectations`, then checked against the Phase 2 order. The form
widget fallback boxes (`98c141d`) and line clamp are done; continue from the
remaining part of each item.

1. CSS2 core layout in the reftests: `abspos`, `floats`, `floats-clear`,
   `linebox`, `tables`, `normal-flow`, `positioning`.
2. Writing modes layout left in the reftests: vertical text,
   logical-to-physical layout, orthogonal flows, bidi.
3. Grid lanes: lane placement, virtual tracks, span and track sizing.
4. Fragmentation of flex, grid and table containers in `css/css-break`,
   then multicol.
5. Flexbox layout left in `css/css-flexbox`.
6. Unlock skips that hide measured cases, in this order: `<canvas>` (small
   software 2D canvas), local `url()` resources and `<img>`, `<iframe>`,
   `<object>` and `<embed>` and `<video>` rendering, the animation-event and
   view-transition script waits, then the Layout API worklets.
7. Inline text and decorations: `css/css-text/white-space`, i18n and
   parsing, `css/css-text-decor`, `css/css-ruby`.
8. Sizing, containment and shapes: `css/css-sizing`, `css/css-contain`,
   `css/css-shapes/shape-outside`, the remaining `css/css-overflow` cases.
9. Fonts: loading of the suite faces, WOFF2 decode and metrics.
10. Anchor positioning: references, fallbacks, `position-area`,
    `position-try`.
11. Parallel harness steps that share the code: grid alignment geometry,
    align abspos geometry, CSSOM/CSS values, selectors, and Typed OM.

Then the rest of the Phase 2 order, and the testharness row in its own order
(Phase 3). Take the next steps from the queue after each full run. The queue
for the 2026-12-23 pin is in the expectation files:
`tests/zip-expectations/wpt.reftest.expectations` and
`tests/zip-expectations/wpt.css.expectations`. Rebuild the working queue
(`target/css-queue/queue.md`, not committed) after a full run that moves a
large cluster or after a pin move.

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
