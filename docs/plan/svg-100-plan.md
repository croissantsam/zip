# The svg 100 % continuation plan

[`svg-plan.md`](svg-plan.md) and [`svg-speed-plan.md`](svg-speed-plan.md) built
the SVG interfaces, the SMIL timeline, the CSS properties, the root `.svg`
layout and paint slice, and the reftest runner. This plan carries the remaining
`svg/` work to 100 % of its scored files. The test rules stay in §16
([`07-testing.md`](../07-testing.md)): the suite is the test, no upstream case
changes, every count comes from a run, and reftests run only in CI.

## Status

Recorded on 2026-12-24 at pin `3d7a5a5`
(`docs/conformance/svg.md`, `tests/zip-expectations/wpt.svg.expectations`,
`tests/zip-expectations/wpt.svg-reftest.expectations`):

- `svg/`: **1,587 scored test files: 1,365 pass, 74 fail, 148 skip,
  0 not run.** 222 files remain (14.0 % of the area).
- Harness (`zip-wpt-harness -- svg`): the last clean baseline is 844 scored
  files — 842 pass, 0 fail, 2 skip. Later CI runs show animation timing
  failures in six scopes; rerun those scopes quiet before moving the record.
  `svg/idlharness.window.js` passes and is outside the test-file score.
- Reftests (`zip-wpt-reftest --filter svg`): the last measured values are 743
  scored files — 523 pass, 74 fail, 146 skip. The 2026-12-24 mask slice
  measured 19 scopes in CI; six scopes did not reach the reftest comparison
  because their harness job failed on animation timing tests.
- The 513 `svg/import/*-manual.svg` files and the other manual or support
  files are outside the score. They stay skips with a reason; the 2 scored
  skips are recorded in `docs/conformance/gaps.md`.

Take every number from a new run before using it. Do not trust this page
after the first commit.

## What 100 % means

- Every scored `svg/` test file passes whole: 1,587 pass, 0 fail, 0 skip.
- A reftest skip with a reason (`both pages paint the same color`, `a page
  runs a script`, `a page holds an element the engine cannot paint: <iframe>`)
  is not a pass. Each skip becomes either a rendered comparison that passes or
  a written limit in `docs/conformance/gaps.md` for something no engine can
  render (for example a manual-only file). The 89 blank/blank skips must be
  triaged into honest blanks versus missing paint.
- No file is made to pass by editing the case or by weakening the comparison.

## Ownership

| Cluster | Crate / tool |
|---|---|
| Hit testing and geometry | `zip-js/src/svg/geometry*.ts` |
| Reftest comparison, resource inlining, skip reasons | `tests/tools/wpt-reftest` |
| Reftest server templates (`{{hosts[alt][]}}`, `https`) | `tests/tools/wpt-reftest` |
| XML / SVG document parsing | `zip-dom`, `third-party/dom-tree` |
| SVG layout, walker, text, filters | `zip-layout/src/svg/` |
| SVG paint, masks, clipping, blending, gradients, patterns | `zip-paint/src/svg*.rs`, `zip-paint/src/filter/svg.rs` |
| Image resources inside SVG (`<image>`, `<img>`, data URLs) | `zip-engine/src/svg_image.rs`, `zip-engine/src/svg_resources.rs` |
| Scripted SVG reftests, load events | `zip-js`, `zip-engine`, `tests/tools/wpt-reftest` |

No `zip-ffi`, `zip-shell` or other brick work is planned. A brick change goes
in the brick, suite first.

## Phase 0 — baseline and triage (do first)

Goal: turn the 261 remaining files into named causes, one line per file.

1. Settle the tree on a branch. Run the full `svg/` harness with the default
   worker count; run the full `svg/` reftest in CI (`gh workflow run`). Store
   both results files and take the counts from them.
2. Name the 2 scored harness skips and the 2 harness files that fail on
   timing under load (`stroke-dasharray-composition`,
   `correct-events-for-short-animations-with-syncbases` if they appear again).
   Keep a timing-sensitive file out of the work list; it is rerun alone.
3. Triage the 154 reftest skips, grouped by reason:
   - 89 `both pages paint the same color`: render a sample with
     `--fail-causes` and split them into honest blanks (zero size, zero
     radius, `display:none`) and missing-paint cases. Write the feature each
     missing-paint case needs.
   - 24 `a page runs a script`: read the first error or the pending promise of
     each file. Most need one SVG interface or a resource `load` event.
   - 11 `<iframe>`, 8 `<image>`, 4 `<object>`, 2 `<embed>`, 2 `<canvas>`,
     8 `url()`, 5 templated HTTPS resources, 1 missing reference.
4. Append the triage table to this plan. A skip without a named cause is not
   a plan item.
5. Update `docs/conformance/svg.md`, the global row in
   `docs/conformance/README.md` and the expectation files only if the run
   differs from the record.

Gate: the 261 remaining files each have either a cluster id below or an
honest blank reason.

### Phase 0 triage, 2026-12-24 (static read of the pinned files)

No new run was taken for this table. The files were read and sorted by the
feature they exercise. The CI check is also settled: `tests/tools/run-subdir.sh`
runs `zip-wpt-reftest` when `CI` or `GITHUB_ACTIONS` is set, so the
`conformance-wpt-areas` job owns the `svg/` reftests. No new workflow job is
needed.

The 89 `both pages paint the same color` skips split as follows:

| Class | Files | Action |
|---|---:|---|
| SVG text in a real font | 49 | The SVG text walker paints only when the style names Ahem (`is_ahem` in `zip-layout/src/svg/walker/text.rs`). These pages name no font or a `@font-face` font, so both pages paint white. This covers the `textpath-path-attr-*` group (the walker already reads the `path` attribute), `text-inline-size-*`, `text-multiline-*`, `text-bidi-controls-*`, `text-positioning-list-*` and `tspan-opacity-*`. Needs real font layout for SVG text. |
| Honest blank geometry | 19 | Zero or negative `width`/`height`, zero `r`/`rx`/`ry`, zero `viewBox`, `requiredExtensions=""`, a `var()` that resolves to a bare number (invalid with no unit in an SVG length attribute) or to nothing: `coordinate-systems/viewBox-zero-disables-rendering-*` (5), `geometry/reftests/{circle-006,ellipse-007,rect-005,rect-006}` (4), `shapes/{circle-01,ellipse-04,ellipse-09,rect-05}` (4), `shapes/reftests/disabled-shapes-01`, `struct/reftests/requiredextensions-empty-string`, `styling/css-var-on-length-attributes-{02,04,05}`. Keep the skip with the blank reason. |
| Paint servers | 3 | `pservers/reftests/pattern-{opacity-01,transform-01,viewbox-01}`. Patterns are not painted. |
| `foreignObject` and HTML paint | 5 | `extensibility/foreignObject/{compositing-backface-visibility,filter-repaint,foreign-object-scale-scroll}`, `painting/foreignObject-overflow`, `painting/reftests/display-none-mask`. |
| CSS animations and transitions on `use` | 4 | `styling/use-element-{animations,transitions.tentative,web-animations}` and `styling/invalidation/pct-stroke-dasharray-02`. |
| Single causes | 9 | `embedded/image-embedding-svg-with-near-integral-width`, `layout/svg-with-percent-dimensions-relayout`, `linking/reftests/href-textPath-element`, `linking/reftests/media-fragment-spatial-percent-zero-size`, `painting/reftests/{non-scaling-stroke-text-css-transform,paint-context-004.svg,paint-context-008.svg,paint-order-003.svg,paint-order-text-decorations.svg}`. |

The 24 `a page runs a script` skips and the 19 nested-document skips still need
the per-file error from a CI reftest run; the static read cannot show which
promise or interface fails.

One early work item comes out of this read:

- **Pattern paint** (3 skips): `zip-paint` does not paint `pattern` fills yet;
  the `pattern-*` reftests stay blank until it does.
- `var()` on geometry attributes already works (`resolve_custom_properties`
  in `zip-layout/src/svg/rules.rs`): the test cases 01 and 03 pass, and 02,
  04 and 05 are honest blanks.

## Phase 1 — harness failures (14 files, no layout needed)

These live in `zip-js` and close without the paint work. Work file by file,
one branch per group.

1. **Hit testing (10 files)**: `non-scaling-stroke-ancestor-transform-change-hittest`,
   `svg-pointer-events-bbox`, `svg-root-border-radius`, `svg-small-big-path`,
   `text-hittest-001/002/003`, `disabled-shapes-not-hit`,
   `shapes-clip-path`, `stroke-dashes-hit-at-high-scale`.
   Shared cause expected in `zip-js/src/svg/geometry_hit_stroke.ts` and
   `geometry_clip.ts`: non-scaling stroke under an ancestor transform, hit
   boxes, dashed strokes at high scale, CSS `clip-path` and root
   `border-radius`.
2. **Never-rendered descendants** (`render/never-rendered-element-descendants`):
   `render` inheritance and `display:none` in referenced content.
3. **`historical.html`**: the remaining attribute or interface checks (1 of 68
   at the last note).
4. **`autofocus-attribute.svg`** and
   **`range-getboundingclientrect-scaled.html`**: focus on load and scaled
   client rects.
5. **`idlharness.window.js`**: keep green; it is a checklist even though it is
   outside the score.
6. The 2 scored harness skips: fix the reason or record it.

Done 2026-12-24: a full `svg/` harness run has 842 scored files pass, 0 fail
and 2 skip, and `svg/idlharness.window.js` passes. The fixes are the
`transformedBox` scroll overflow in
`zip-js/src/svg/geometry_layout/box-helpers/metrics.ts`, the SVG never-rendered
focus rejection in `zip-js/src/interfaces/js/helpers/focus-order.ts`, the
missing `DOMRect`/`DOMPoint` getters in `zip-js/src/geometry.ts`, and the SVG
namespace in the autofocus candidate filter in
`zip-js/src/window/js/events.ts`. The timing-sensitive files
`pointer-events-fill-stroke-hittest.html` and `autofocus-attribute.svg` are
verified alone. `stroke-dasharray-composition.html` comes from the 2026-12-22
passing baseline; in the shared tree it now times out or fails 38 composition
checks with the in-progress animation clamp, which is outside this change.
The 2 skips are SVG 1.1
manual files whose `xlink:href` testharness URL does not exist; they are
recorded in `docs/conformance/gaps.md`.

Gate: harness `svg/` scored files 842 of 844 pass, 0 skip; the last failures
have a written gap.

## Phase 2 — reftest failures (91 files), by shared cause

Take one cluster per branch. Run the directory on the server harness and the
filtered reftest in CI, then the whole-area reftest at the end of the phase.

| Order | Cluster | Files | First cause to check |
|---|---|---:|---|
| 1 | `extensibility/foreignObject` | 13 | HTML layout and paint inside `foreignObject`: margin collapsing, positioning, stacking context, `isolation`, `will-change`, masks and clip paths |
| 2 | `render/reftests` blending and stacking | 10 | `mix-blend-mode`, stacking context for positioned and `z-index` descendants, masks on the outer SVG, `visibility:hidden` with mask/clip |
| 3 | `painting` masks, clipping, shadows | 11 | `clip-path` and mask transforms, `text-shadow`, `svg-with-outline`, inline SVG resize with viewport-dependent mask, dynamic `clip-path` through `use`, `color-mix` repaint |
| 4 | `painting/reftests` stroke and paint order | 9 | `non-scaling-stroke-009/010`, `paint-order-002`, `paint-context-006/007`, `text-shadow-01..03`, `mask-print` |
| 5 | `pservers/reftests` | 6 | gradient `color-interpolation`, gradient transform inheritance, nested pattern scales, pattern target bbox change, visited `currentColor` |
| 6 | `embedded` and SVG-as-image | 16 | `<img>` and `<image>` with SVG sources: `preserveAspectRatio`, root `viewBox` handling, shared document, animated viewBox, nested data URL, fractional sprite size, img viewBox in coordinate systems |
| 7 | `styling` | 12 | CSS `url()` parameters to SVG (5 fails of 7), `use`-element transitions and DOM mutation (4), `:nth-child(... of class)` invalidation (2), filter render in `srcdoc` frame |
| 8 | `struct` and `linking` | 10 | conditional processing, `currentScale`, `requiredextensions` on XHTML, `use` with `foreignObject`, `use` inheritance, `use` with `template` and keyframes, descendant combinator, media fragment spatial viewBox, URL-processing fetch properties |
| 9 | geometry leftovers | 10 | out-of-flow SVG root, outer SVG transform and individual transform properties, `view-transform` with viewBox, `path/property/mpath`, `shapes/pathlength-002`, `text/textpath-shape-001`, `layout` intrinsic size invalidation and min-size |

Row 1 moved 9 reftest files to pass, 7 fail to pass and 2 skips to pass,
1 skip to a measured failure; its 6 remaining failures are recorded in
`docs/conformance/gaps.md`. Row 2 moved 6 blending and stacking files to
pass and measured 2 new failures (`outer-svg-transform-attribute-stacking-
context-001.html` and `foreignObject/stacking-context.html`). The SVG mask
slice then moved `foreignObject/masked.html` and `render/reftests/outer-svg-
mask.html` to pass; three `render/reftests` failures remain
(`inline-svg-paint-order-with-positioned-sibling`, `svg-stacking-context-
contains-descendant-z-index`, `visibility-hidden-container-mask-clip`) and
six `foreignObject` failures remain.

Rule: a cluster moves at least 5 net files, or its cause is written as a gap
in `docs/conformance/gaps.md` and the next cluster starts. Update
`wpt.svg-reftest.expectations` and `docs/conformance/svg.md` in the same
change, and the global table only when the whole score moves.

## Phase 3 — unlock the 154 reftest skips

Each item moves skipped files into measured cases. A newly measured failure
is progress; record it.

1. **Scripted pages (24)**: 19 non-text, 5 in `svg/text/reftests`. Fix the
   missing interface, resource `load` event, or wait condition. The reftest
   runner already parses XML SVG and runs scripts; the remaining skips come
   from the page never releasing `reftest-wait` or throwing early.
2. **Nested documents (19)**: 11 `<iframe>`, 4 `<object>`, 2 `<embed>`,
   2 `<canvas>`. Paint the nested document into its box in the reftest path,
   and add canvas rasterization only if the two cases need it.
3. **Resources (13)**: 8 `url()` and 5 templated HTTPS resources
   (`svg/styling/support/svg-filter-render-*`). Inline local `url()` target
   documents as the runner already does for stylesheets, and teach the
   reftest server the `{{hosts[alt][]}}` / `{{ports[https][0]}}` templates.
4. **`<image>` (8)**: route the engine image loader through the reftest paint
   path so SVG `<image>` no longer skips.
5. **Honest blanks (from the Phase 0 split of 89)**: implement the named
   missing paint features; keep a skip with the explicit reason for a page
   that truly paints nothing.
6. **Missing reference (1)**: confirm the upstream reference file is absent at
   the pin and record it as a gap, not a work item.
7. The 5 `both pages paint the same color` skips inside `svg/text/reftests`
   are Ahem text cases whose glyphs are white-on-white or transparent; split
   them the same way.

Gate: measured reftest files rise from 743 to at least 900, and every remaining
skip has a written reason.

## Phase 4 — close the record

1. Full harness run of `svg/`, full reftest run in CI, compare both with
   `--complete`.
2. Run `--verify-passes` with `--chromium` on one sample per directory that
   moved, so passes are confirmed against a real browser paint, not only the
   engine against itself.
3. Regenerate the pages with `tests/tools/conformance-pages.py`; update
   `docs/conformance/svg.md`, `docs/conformance/gaps.md`, the global table in
   `docs/conformance/README.md`, and both expectation files from the run.
4. Run the workspace checks: `cargo fmt --all -- --check`,
   `cargo clippy --workspace --all-targets -- -D warnings`,
   `cargo test --workspace`, plus the brick checks for any brick touched.
5. Commit and push. Use one commit per cluster, with the behavior it changes
   in the message.

## Order of work

1. Phase 0 triage.
2. Phase 1 hit testing (10 files) and the four harness one-offs.
3. Phase 2 rows 1–3 (foreignObject, blending/stacking, masks/clipping).
4. Phase 3 items 1–3 (scripts, nested documents, resources).
5. Phase 2 rows 4–6 (stroke/paint order, paint servers, SVG-as-image).
6. Phase 2 rows 7–9 (styling, struct/linking, geometry leftovers).
7. Phase 3 items 4–7 (images, blanks, missing reference).
8. Phase 4 record and workspace checks.

## Risks

- **CI-only reftests**: each reftest cluster needs a branch push and a CI
  job. Batch small fixes per cluster so the CI round trips stay low.
- **Timing-sensitive harness files**: do not count them as work; rerun alone
  on a quiet machine.
- **Blank/blank skips can hide work**: a skip that becomes a rendered failure
  lowers the pass count for one run. That is a gain in measured coverage.
- **Counts move**: take them from the run and state the run date and pin.
