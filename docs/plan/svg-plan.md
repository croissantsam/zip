# The SVG work plan

Reftests run only in CI, never locally.

This plan continues the SVG work with one person, one step at a time, without
agents. Each step changes one behavior, runs the cases that cover it, and
updates the record. The rules of [`07-testing.md`](../07-testing.md) (§16) apply:
the suite is the test, no case is edited, and the numbers come from a run.
For a faster loop, see [`svg-speed-plan.md`](svg-speed-plan.md).
For the remaining work to 100 % of the scored files, see
[`svg-100-plan.md`](svg-100-plan.md).

## Where SVG stands

From the `svg/` runs of 2026-12-22 at pin `3d7a5a5`; the totals live in the record (`conformance/README.md`, `svg/` row). The 844 non-reftest files take
their state from `zip-wpt-harness` and `tests/zip-expectations/wpt.svg.expectations`:
827 pass, 15 fail, 2 skip. The 743 reftests take their state from
`zip-wpt-reftest --filter svg` and
`tests/zip-expectations/wpt.svg-reftest.expectations`: 498 pass, 91 fail,
154 skip.

- The `svg/animations` reftest cluster now passes. The realm sends its SMIL
  animated presentation values to layout before it closes, an SVG image with a
  temporal media fragment is paused at that time in a small realm, and a
  simple `<set>` active at time zero covers external resources copied into a
  `<use>` tree. `svg/painting` gained calculated dash arrays, inherited
  `currentColor` for inline SVG and dash arrays that follow a viewBox change.

- The reftests now run in their own runner and own expectation file. The
  harness still writes a `skip` line for each reftest because it does not
  compare pixels; that line is not their final state, as for `mathml/`.
- `wpt.svg.expectations` also lists out-of-scope skipped support and reference
  files (`-ref.svg`, `resources/`, manual `.svg` files under `svg/import`).
  They need no work.
- The 154 reftest skips: 95 both pages paint the same color, 26 a page runs
  a script, 11 `<iframe>`, 8 `url()`, 4 `<object>`, 5 templated HTTPS
  resources, 2 `<embed>`, 2 `<canvas>`, 1 missing reference.
- Phase 1, stylesheet links: done. The reftest runner now inlines local
  stylesheets of SVG documents too, including `h:link` and `html:link` prefixed
  elements, with the CSS wrapped in CDATA. All 24 stylesheet skips reached the
  comparison: 7 pass, 8 fail, 9 become blank/blank skips (text pages that paint
  nothing yet).
- Phase 1, SVG text: done for Ahem text. `zip-layout/src/svg/walker/text.rs`
  paints each Ahem glyph as a filled square with the text `fill`, so `text`,
  `tspan` and `textPath` now render with `x`/`y`/`dx`/`dy` lists,
  `text-anchor`, `textLength`, `lengthAdjust`, `dominant-baseline`,
  `font-size`, `font-size-adjust`, `letter-spacing`, `word-spacing` and
  vertical writing modes, `::first-letter` rules, group opacity of nested
  text containers, and `auto` radii on referenced ellipses. Other fonts stay
  unpainted. Result: 8 failures and 10 skips now pass, and the 3 skips that
  became measurable failures (`ellipse-auto-rx-textpath.html`,
  `first-letter.svg`, `opacity.svg`) now pass too.
- Phase 1, SVG `<image>`: done for static images. `zip-layout/src/svg/walker/image.rs`
  emits the image rectangle with `x`/`y`/`width`/`height`, `preserveAspectRatio`
  and the `href` URL; `zip-paint` blits the decoded resource and `zip-engine`
  loads `<image>` hrefs, decodes SVG images at their painted size with the
  element's `preserveAspectRatio`, and data URLs drop their fragment before
  decoding. Result: 9 skips and 8 failures now pass, including HTML `img` cases
  with SVG preserveAspectRatio.
- Phase 1, scripts in SVG: done for SVG documents. The reftest script runner
  parses XML SVG documents with `parse_xml`, and SVG pages with scripts no
  longer return early. Result: 17 skips now pass and 7 skips became measurable
  failures; 26 script skips remain, mostly waiting for resource `load` events
  or missing SVG interfaces.
- The 95 blank/blank skips split into honest blanks by design (zero radius,
  zero width or height, zero `viewBox`, `display:none`) and pages that need a
  missing paint feature (SVG text, patterns, masks, foreignObject, `use`
  transitions). None can pass until that feature lands.
- Harness timer fix (2026-12-22): the 15 `svg/animations` files that ended
  with `1 tests never finished` and the two files that reached the 300 s limit
  (`pointer-events-fill-stroke-hittest.html`, `stroke-dasharray-composition.html`)
  now pass. `zip-wpt-harness` counted a run of zero-delay timers as stall turns,
  so the ten second testharness timeout fired while a test still chained
  zero-delay steps (`step_timeout(..., 0)` in the animation tests). The loop now
  counts a zero-delay timer that ran as progress and caps a busy zero-delay
  timer at 1,000 turns. `correct-events-for-short-animations-with-syncbases.html`
  also passes. The full harness run has 827 passed, 16 failed and 863 skipped
  rows, 16 failed case files in the record plus `idlharness.window.js`, which
  is outside the test-file scope.

What exists today:

- The XML parser in `zip-dom` (through the `dom-tree` brick) reads `.svg`
  documents into the SVG namespace; the harness loads them as XML documents.
  Inline scripts in the SVG namespace run during XML parsing.
- `zip-js/src/svg/` holds the SVG element interfaces, value types, animated
  wrappers, list interfaces, reflected attributes, path data, path length,
  shape geometry, `getBBox`, `getCTM`/`getScreenCTM`, hit testing and the
  text-metrics geometry scripts. `zip-js/src/smil/` holds the SMIL timeline,
  `set`/`animate`/`animateTransform`/`animateMotion`, syncbase, events and
  animated values.
- SVG CSS parsing and computed values live in `zip-js/src/style/`
  (`SVG_DEFS`): geometry, paint, stroke, marker, text and interaction
  properties, presentation attributes and `getComputedStyle` over the
  cascade. `zip-style` still has no SVG property table.
- `zip-layout/src/svg/` lays out a root `.svg` document into paint shapes:
  root viewport, `viewBox` with `preserveAspectRatio`, transforms, simple
  style rules, `rect`, `circle`, `ellipse`, `line`, `polyline`, `polygon` and
  flattened `path` data, with fill, stroke and opacity. `zip-paint/src/svg.rs`
  fills with the nonzero winding rule and strokes with flat caps. The XML
  entry point is `Page::from_xml` in `zip-engine`.
- `zip-wpt-reftest` accepts an `svg/` filter, reads `.svg` documents with the
  XML parser and renders them through `Page::from_xml`. Inline `<svg>` inside
  an HTML page is still a skip, and the full `svg/` reftest baseline has not
  moved into that runner yet: `wpt.svg.expectations` still owns those files
  through the harness run.

## The next slices, in order

SVG resource images (`img` and CSS background-image with `.svg` URLs, including
media fragments and fragment directives), markers and marker properties,
`transform-origin`/`transform-box`, nested `<svg>` sizing, viewport units,
`var()` on geometry attributes, CSS `d`/`path-length`, rectangular `clip-path`,
and SVG `color()` spaces are in the layout and paint slices. The full filtered
`svg/` reftest run at pin `3d7a5a5` on 2026-12-22 reached 743 case files: 415
passed, 112 failed, 216 skipped.

The two `use` event-handling files in `svg/struct/scripted` and
`svg/painting/animations/stroke-dasharray-composition.html` now pass. A full
run under heavy machine load still had two failures:
`svg/animations/correct-events-for-short-animations-with-syncbases.html` (one
failed test, too many `onend` events) and
`svg/interact/scripted/pointer-events-fill-stroke-hittest.html` (no tests
reported, stopped after 186.7 s). Both are timing-sensitive under contention;
`correct-events-for-short-animations-with-syncbases.html` passes alone when
the machine is quieter. `FILE_TIME_LIMIT` is now 300 seconds. The remaining
skips are the reftests, which need SVG layout and paint slices. Each slice
changes one behavior, runs the filtered case, then a full `svg/` run, then
updates the expectation file and the record.

Done in the 2026-12-17 pass: text metrics and character queries (items 1, 2),
textPath (item 3), SMIL integer pairs, additive values, `pathLength` animation
and discrete transitions (item 4), `historical.html`,
`disabled-shapes-not-hit.svg`, SVG scripts (`href` preference, `async` and
`defer`), embedded root focus, anchor fragment base URL and referrer policy,
SMIL events on a paused timeline, the escaped-dots syncbase flake and
`image-crossorigin.sub.html`, `foreignObject` `containing-block.html`, the
outer SVG intrinsic-size and resize files, `text-query-fragments.html`,
`use-script-not-executed.html`, the IDL harness, `historical.html`, shaped text
and bidi, SVG text-path geometry, `use-inline-event-handlers.tentative.html`,
`use-load-error-events.tentative.html`, anchor ping and `rel=noopener`,
dynamic `target`, autofocus, the zero `font-size-adjust` files and the full
`pointer-events-fill-stroke-hittest.html` matrix. The first SVG layout, paint
and reftest slice is also in: root `.svg` documents render basic shapes, and
the `svg/geometry/reftests` shape cases and the two painting fallback cases
pass in filtered reftest runs.

1. **SVG text metrics, simple cases first** (`zip-js/src/svg/`):
   `lengthadjust`, `lengthadjust-char-positions`, `getsubstringlength`,
   `getstartpositionofchar`, `getendpositionofchar`, `getextentofchar`,
   `getextentofchar-zoomed`, `getcharnumatposition`,
   `typographic-character-position-methods`. These need correct character
   selection, `textLength`/`lengthAdjust` scaling, `dx`/`dy`/`rotate` lists and
   zoom-aware coordinates.
2. **SVG shaped text and bidi** (`zip-js/src/svg/`): `getrotationofchar`,
   `text-query-bidi`, `text-query-fragments`, `text-query-ligature-dx`,
   `shaped-text-metrics`, `shaped-text-metrics-bidi`. These need font shaping
   data (ligatures, advances) and bidi runs. Start with the character-position
   queries that fail on the offset of a rotated or positioned glyph, then the
   bidi run order, then ligature clusters.
3. **textPath** (`zip-js/src/svg/`): `textpath-href-basic-shape-transform`,
   `textpath-path-attr-smil`, `textpath-pathlength-zero-startoffset`,
   `textpath-textlength-text-anchor-002/003`, `getcharnumatposition-slr`.
   They need text laid out on a referenced path or basic shape, path `d` and
   `pathLength` animation, and `textLength` with `text-anchor` along the path.
4. **SMIL and paint-expression leftovers**: `svg/animations`
   (`additive-type-by-animation`, `animate-pathLength`,
   `svginteger-animation-2`) and `svg/painting`
   (`color-interpolation-animation`, `fill-rule-no-interpolation`,
   `paint-stroke`). Additive values for paint, enum, integer and pathLength,
   animated `d`/`pathLength`, and no interpolation for discrete properties.
5. **`use` instances, events and shadow content** (`zip-js`):
   `svg/struct/scripted` (`use-event-handler-no-loss-of-events`,
   `use-event-listener-no-loss-of-events`, `use-inline-event-handlers`,
   `use-load-error-events`, `autofocus-attribute`), plus
   `svg/shapes/scripted/disabled-shapes-not-hit.svg`,
   `svg/historical.html` (6 of 68 checks) and `svg/idlharness.window.js`.
   These need a real `use` instance tree (events, inline handlers, scripts not
   run in the shadow tree), load-error events for missing references, focus on
   autofocus, and the remaining historical attributes and interfaces.
6. **SVG scripts and navigation** (`zip-js`, `zip-engine`):
   `svg/interact/scripted` (`async-01.svg`, `defer-01.svg`,
   `embedded-document-root-focus.html`) and `svg/linking/scripted`
   (`a-href-fragment-with-base`, `a-referrerpolicy-navigation`,
   `a.ping-functionality`, `a.rel-noopener-policy`,
   `a.rel-noreferrer-policy`, `a.target-dynamic-update`,
   `href-animate-element`, `href-mpath-element`,
   `href-script-element-markup`). These need `async`/`defer` script ordering
   in SVG documents, fragment navigation with `<base>`, and navigation of
   `SVGAElement` (target, `rel`, ping, referrer policy, `href` on animation
   elements).
7. **SVG layout, paint and the reftests** (`zip-layout`, `zip-paint`,
   `zip-wpt-reftest`): the 748 skips. Build it in slices, as
   [`first-paint-plan.md`](first-paint-plan.md) does for CSS:
   1. layout boxes for root `.svg` documents and inline `<svg>` elements,
      with default viewport, `width`/`height`, `viewBox` and transforms;
   2. painting for `rect`, `circle`, `ellipse`, `line`, `polyline`, `polygon`
      and `path`, with fill, stroke, caps/joins, dash, opacity, `transform`
      and `paint-order`;
   3. `zip-wpt-reftest` SVG scope: read `.svg` documents with the XML parser,
      accept `svg/` cases, and stop skipping a page with an inline `<svg>`
      once the paint slice can draw it;
   4. then the reftest groups in order: `svg/shapes`, `svg/painting`,
      `svg/styling`, `svg/struct`, `svg/coordinate-systems`, then `pservers`
      (gradients, patterns), `linking` (`use`, `symbol`), `text` last;
   5. paint servers, markers, `clip-path`, `mask`, filters and `foreignObject`
      stay skips with a reason until their slice.
8. **Layout-dependent testharness files** after slice 7:
   `svg/coordinate-systems/outer-svg-intrinsic-size-002`, `outer-svg-resize-001e/o`
   and `svg/extensibility/foreignObject/containing-block.html`.

The larger parts in step 8 of the step list (fonts, embedded images,
`foreignObject`, filters/masks/clip paths, focus over layout) follow the paint
slice and need their own subsystems first.

## Step 0: agree the baseline

Status: done on 2026-12-22. The `svg/` reftests now belong to
`zip-wpt-reftest --filter svg` and `wpt.svg-reftest.expectations`; the harness
expectation file no longer lists them. Steps 1-3 below stay as the reference
for the next pin change.

1. Settle the working tree. The 2026-12-17 tree has uncommitted changes in
   `docs/plan/html-plan.md`, `tests/tools/wpt-harness/` and the `tests/wpt`
   submodule. Commit or restore them before measuring, so a count belongs to a
   known commit.
2. Run the whole area and compare it with the expectation file. Take every
   number from that run, then update the two tables of
   [`conformance/README.md`](../conformance/README.md) and the expectation entries
   in the same change.
3. Decide who owns the `svg/` reftests. `zip-wpt-reftest` can now run a
   filtered `svg/` scope and render root `.svg` documents, but the full set is
   still recorded as skips in `wpt.svg.expectations` through the harness run.
   Move that ownership only with a full reftest baseline, so the `svg/` row and
   the expectation file keep agreeing on the paths.

```sh
cargo run -p zip-wpt-harness -- svg --out target/wpt.svg.results \
  --details --failures
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.svg.expectations \
  --results target/wpt.svg.results --complete
```

## Step 1: SVG interfaces and value types

Status: done; the IDL harness (`svg/idlharness.window.js`) passes 1,685 of
1,685 tests. This step stays as the reference for the interfaces the cases
name. Work in `zip-js`, in the bindings that already serve DOM nodes.

Progress: the first slice is in `zip-js/src/svg/`. It installs the element
interface constructors and their `instanceof` chain, `ownerSVGElement`,
`SVGSVGElement` factories, `SVGNumber`, `SVGLength`, `SVGAngle`, `SVGRect`,
`SVGPoint`, `SVGMatrix`, `SVGTransform`, the animated wrappers for length,
number, integer, angle, string, boolean, rect, length list, number list,
transform list and preserveAspectRatio, the list interfaces `SVGLengthList`,
`SVGNumberList`, `SVGPointList`, `SVGStringList` and `SVGTransformList`, plus
the reflected length, number, integer, angle, string, boolean, paired number,
length list, number list, point list, string list and transform list
attributes. The passing files include `SVGLength.html`, `SVGPoint.html`,
`SVGMatrix.html`, `SVGRect.html`, `SVGNumber.html`,
`SVGAngle-valueAsString.html`, `SVGAnimatedLength*-values.html`,
`SVGAnimatedNumber*-values.html`, `SVGAnimatedInteger*.html`,
`SVGAnimatedString.html`, `SVGAnimatedRect.html`,
`SVGAnimatedPreserveAspectRatio.html`, `SVGLengthList-*`,
`SVGAnimatedLengthList.html`, `SVGAnimatedNumberList.html`, `SVGList-*`,
`SVGTransformList.*`, `SameObject-identity.html`,
`SVGPointList-error-handling.html`, `svgtransformlist-replaceitem.html`,
`SVGGraphicsElement.getBBox-01/02/03/04/05/06/07/08/09/10`,
`use-with-base-001.html`, `path/error-handling/bounding.svg`,
`ownerSVGElement-01/02` and `script-invalid-script-type.html`. `getBBox`
covers the basic shapes, `points`, path data with tight curve and arc boxes,
container unions, transforms, stroke outlines, markers, clip paths, text
metrics and image intrinsic sizes.

Next in this step: the `SVGAnimatedEnumeration` tables and constants, the
remaining element interfaces and their reflected attributes that the
coordinate-system and list cases use.

Step 4 progress: the path parser, `getPathData`/`setPathData`, `getTotalLength`,
`getPointAtLength`, `getCTM`, `getScreenCTM`, `isPointInFill` and
`isPointInStroke` exist. The passing cases include the path parsing files, the
path length and point-at-length files, the CTM cases, the padding cases,
`getBBox-01..10`, `getPathData-*` and `setPathData-*` files that do not need
animation or CSS `d`, the five hit-testing files and `ellipse-auto-radii.svg`.
`getPathSegmentAtLength`, CSS `d` reflection and the remaining path data
interfaces are still open.

1. Shared value types: `SVGAngle`, `SVGLength`, `SVGNumber`, `SVGRect`,
   `SVGPoint`, `SVGMatrix`, `SVGTransform`, `SVGTransformList`, `SVGLengthList`,
   `SVGNumberList`, `SVGPointList`, `SVGStringList`, and the `SVGAnimated*`
   wrappers. Reflect their attributes, keep `animVal` equal to `baseVal` while
   no animation runs, honor `[SameObject]`, and throw the Web IDL errors and
   value limits the cases assert.
2. Element interfaces and their place in the prototype chain:
   `SVGElement`, `SVGGraphicsElement`, `SVGGeometryElement`, `SVGSVGElement`,
   `SVGPathElement`, the basic shapes, `SVGAElement`, `SVGStyleElement`,
   `SVGImageElement`, `SVGTextContentElement`, `SVGTextPositioningElement`,
   `SVGTextElement`, `SVGTSpanElement`, `SVGUseElement`, `SVGSymbolElement`,
   `SVGDefsElement`, and the paint-server, marker, mask, clip-path and filter
   element interfaces that the `SVGAnimatedEnumeration-*` cases name.
3. Attribute reflection: length, number, angle, boolean, integer, string,
   enumeration and list attributes, the `xlink:href` and `href` pair, and
   `ownerSVGElement`. The `idlharness` file is a checklist, not the first
   target.

Start with `svg/types/SVGElement.ownerSVGElement-01.html`,
`svg/types/SameObject-identity.html`, `scripted/SVGLength.html`,
`SVGPoint.html`, `SVGMatrix.html`, `SVGRect.html` and
`SVGTransform*`. Then run all of `svg/types`.

## Step 2: SVG CSS properties

Status: the property table moved into `zip-js/src/style/` (`SVG_DEFS`) for
parsing, presentation attributes and `getComputedStyle`; `zip-style` still has
no SVG property table. Keep the invalid-value files green when a property is
extended. Work in `zip-js` for now.

1. Geometry properties: `cx`, `cy`, `r`, `rx`, `ry`, `x`, `y`, `width`,
   `height`. They take `<length-percentage>`, while the presentation
   attribute also takes a bare number. Keep percentages in computed values as
   the cases require, and resolve `em`, `calc()` and viewport units.
2. Text properties: `text-anchor`, `inline-size`, `shape-margin`, the
   `text-decoration-*` family, and the historical names that must not parse
   (`dominant-baseline.historical.html`, `glyph-orientation-*`).
3. Painting and interaction properties: `fill`, `fill-opacity`, `fill-rule`,
   `stroke`, `stroke-width`, `stroke-opacity`, `stroke-linecap`,
   `stroke-linejoin`, `stroke-miterlimit`, `stroke-dasharray`,
   `stroke-dashoffset`, `marker`, `marker-start`, `marker-mid`, `marker-end`,
   `paint-order`, `color-interpolation`, `shape-rendering`,
   `image-rendering`, `text-rendering`, `vector-effect`, `pointer-events`,
   `stop-color`, `stop-opacity`.
4. Presentation attributes map to the same properties, and a declaration in a
   style sheet or the `style` attribute wins over the attribute. SVG
   selectors are case-sensitive for element and attribute names.
5. Style elements: `media`, `title` and `type` reflection, dynamic changes,
   and `attributeStyleMap`/`style` on SVG elements.

This covers the `*-valid.svg`, `*-computed.svg`, `inheritance.svg` and
`svg/styling` groups. Keep the invalid-value files green: they assert what
must not parse.

## Step 3: linking, style and embedded reflection

Status: reflection is in; the failures left in `svg/linking/scripted` are
navigation, ping, referrer policy and `rel` behavior (item 6 above). These need
only the interfaces and reflection, not layout.

1. `SVGAElement`: `href`, `hreflang`, `type`, `download`, `ping`,
   `referrerpolicy`, and the hyperlink mixin getters and setters.
2. `SVGStyleElement`: `media`, `title`, `type`, `disabled`.
3. `SVGImageElement`: `crossorigin`, `referrerpolicy`, `fetchpriority`,
   `decoding`, and load-error events where the image loader exists.
4. Script tests: script elements in the SVG namespace, moved or disconnected
   before their end tag, and scripts in a shadow tree.

## Step 4: geometry and layout-independent APIs

Status: items 1 to 5 are in `zip-js/src/svg/` and their cases pass, including
`disabled-shapes-not-hit.svg` and `pointer-events-fill-stroke-hittest.html`
(8,910 checks).

1. Path data parser and serializer for the `d` attribute and the CSS `d`
   property: `getPathData()`, `setPathData()`, `getPathSegmentAtLength()`,
   and the path data interfaces. Start with the empty, missing and malformed
   cases of `svg/path/interfaces`.
2. Path length algorithms: `getTotalLength()` and `getPointAtLength()` on
   paths, lines, polylines, polygons and basic shapes, including the `pathLength`
   attribute and arcs with tiny radii.
3. Bounding boxes and transforms: `getBBox()`, `getCTM()`, `getScreenCTM()`,
   the transform list and `consolidate()`, `viewBox` and
   `preserveAspectRatio`, and `currentTranslate`.
4. Shape geometry: `rx`/`ry` auto values, zero-length shapes, and the
   `svg/shapes` cases.
5. Hit testing: `isPointInFill()`, `isPointInStroke()`,
   `elementFromPoint` and the pointer-events matrix
   (`pointer-events-fill-stroke-hittest.html`, 8,910 checks). This needs the
   laid-out geometry from step 5 and 6, so leave it after them.

## Step 5: SVG text metrics

Status: character and substring metrics exist in `zip-js/src/svg/`. Simple
positioning, `lengthAdjust`, `rotate`, ligatures, `textPath`, shaped text and
bidi pass (`shaped-text-metrics*`, `text-query-bidi`, `text-query-fragments`,
`text-query-ligature-dx`).

1. Character and substring metrics: `getNumberOfChars()`,
   `getComputedTextLength()`, `getSubStringLength()`,
   `getStartPositionOfChar()`, `getEndPositionOfChar()`,
   `getRotationOfChar()`, `getCharNumAtPosition()`, `selectSubString()`.
2. Position attributes `x`, `y`, `dx`, `dy`, `rotate` as lists, `text-anchor`,
   `textLength`, `lengthAdjust`, `tspan` positioning and bidi ordering.
3. The `svg/text/scripted`, `svg/scripted/text-*` and `svg/text/parsing`
   files.

## Step 6: SVG layout, paint and the reftests

Status: the first slice is in. `zip-layout/src/svg/` lays out a root `.svg`
document: the root viewport, `viewBox` with `preserveAspectRatio`, transforms,
geometry attributes and CSS properties including percentages and `calc()`,
simple `<style>` rules, inherited fill and stroke, and `rect`, `circle`,
`ellipse`, `line`, `polyline`, `polygon` and flattened `path` outlines.
`zip-paint/src/svg.rs` fills with the nonzero winding rule and strokes with
flat caps. `Page::from_xml` parses the document, and `zip-wpt-reftest` accepts
an `svg/` filter. The `svg/geometry/reftests` shape cases pass (17 rendered
cases, 0 failed; the four blank `not-rendered-200-ref.svg` pairs stay skips,
the one scripted case stays a skip, and the three inline HTML SVG cases stay
unpainted skips) and the `svg/painting/reftests` fallback cases pass (2 of 2).
Inline `<svg>` layout, inline HTML SVG cases, dash patterns, caps and joins,
markers, paint servers, clipping and masks are not in yet. Take it in small
slices, as [`first-paint-plan.md`](first-paint-plan.md) does for CSS.

1. Layout boxes for root `.svg` documents and inline `<svg>` elements, with
   the default viewport, `width`/`height`, `viewBox` and transforms.
2. Painting for `rect`, `circle`, `ellipse`, `line`, `polyline`, `polygon` and
   `path`, with fill and stroke, stroke widths and caps/joins, opacity and
   `transform`.
3. Extend `zip-wpt-reftest` to accept an SVG scope, read `.svg` documents with
   the XML parser, and stop skipping a page that holds an `<svg>` element. A
   comparison of two blank images stays a skip.
4. Start with simple shape reftests in `svg/painting/reftests`, `svg/shapes`
   and `svg/styling/reftests`, then `svg/pservers/reftests` (gradients and
   patterns), `svg/struct/reftests` and `svg/linking/reftests` (`use` and
   `symbol`), and `svg/text/reftests` last.
5. Paint servers, markers, `clip-path`, `mask`, filters and `foreignObject`
   are later slices; keep them as skips with a reason until a slice handles
   them.

## Step 7: SMIL animations

Status: the timeline, the animation elements, syncbase, events and animated
values exist in `zip-js/src/smil/`. The `svg/animations` files and the three
paint-animation files in `svg/painting` now pass. The list below stays as the
reference for the subsystem.

1. The timeline and clock API: `pauseAnimations()`, `unpauseAnimations()`,
   `animationsPaused()`, `getCurrentTime()`, `setCurrentTime()`,
   `beginElement()`, `endElement()`, `beginElementAt()`, `endElementAt()`,
   and `SVGSVGElement` time methods. This ends most timeouts first.
2. One animation element: `set`, `animate`, `animateTransform`: `attributeName`,
   `from`, `to`, `by`, `values`, `dur`, `begin`, `end`, `repeatCount`,
   `repeatDur`, `fill`, `additive`, `accumulate`, `calcMode`, `keyTimes`,
   `keySplines`.
3. `animVal` and CSS property animation: an animated presentation attribute or
   property must not change the DOM attribute, and computed style must follow
   the animated value.
4. Events and timing: `beginEvent`, `endEvent`, `repeatEvent`, syncbase and
   event bases, `onbegin`/`onend`/`onrepeat`, accessKey as far as the input
   stack allows.
5. `animateMotion` with `mpath` and `rotate`, and path animation.

## Step 8: not in this plan

Status: still out of scope; these need another subsystem first:

- `svg/fonts`: a font stack with glyph metrics and `font-size-adjust`.
- `svg/embedded` image loading, referrer policy, CORS and `fetchpriority`:
  `image-crossorigin.sub.html` passes; the wider image resource stack of
  M4/M5 remains.
- `foreignObject` layout and `svg/extensibility/foreignObject`: HTML layout
  inside SVG; `containing-block.html` passes.
- Filters, masks, clip paths and `svg/render` non-rendered container cases:
  they follow the SVG paint slice.
- Focus and accessKey tests in `svg/interact`: focus navigation over layout.
- The 7 skipped testharness files that need HTTPS, server templating or a
  variant harness: they are records, not work.

## The rhythm of one step, without agents

1. Pick one failing file from `tests/zip-expectations/wpt.svg.expectations`.
   The line gives its failed and timed-out counts.
2. Reproduce it alone:

   ```sh
   cargo run -p zip-wpt-harness -- svg --filter <path-part> \
     --out target/wpt.one.results --details --failures
   ```

3. Read the first failure. It names the missing interface, the throwing script
   or the wrong computed value.
4. Fix the cause in the crate that owns it: `zip-js` for interfaces and
   bindings, `zip-style` for CSS, `zip-dom`/`dom-tree` for XML parsing,
   `zip-layout` and `zip-paint` for geometry and paint. A brick change goes in
   the brick, suite first, and is committed in the brick's repository.
5. Run the filtered file again. Then run all of `svg/`, then compare with the
   expectation file.
6. Write the record in the same change: remove the entries that now pass and
   update the two tables of [`conformance/README.md`](../conformance/README.md)
   from the run. No other page holds a number. For a reftest, also update
   `wpt.svg.expectations` or the reftest expectation file chosen in step 0.
7. Run the workspace checks: `cargo fmt --all -- --check`,
   `cargo clippy --workspace --all-targets -- -D warnings`,
   `cargo test --workspace`, and the checks of any brick touched.
8. Commit with one short message that says why.
