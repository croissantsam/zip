# The SVG work plan

This plan continues the SVG work with one person, one step at a time, without
agents. Each step changes one behavior, runs the cases that cover it, and
updates the record. The rules of [`07-testing.md`](07-testing.md) (§16) apply:
the suite is the test, no case is edited, and the numbers come from a run.

## Where SVG stands

Taken from the record and the `svg/` expectation file at pin `3d7a5a5`:

- The `svg/` area has 1,587 in-scope test files: 175 pass whole, 663 fail, 749
  skip. It is 2.8 % of the remaining WPT test files.
- 844 in-scope files are `testharness.js` cases. The harness runs 838 of them
  (175 pass, 663 fail) and skips 6 that need HTTPS, server templating or a
  variant harness.
- 743 in-scope files are reftests with a `match` or `mismatch` link. The
  harness skips every one of them ("not a testharness test"), and
  `zip-wpt-reftest` does not render `svg/`: its default scope is `css/`, and it
  skips a page that holds an `<svg>` element. Almost half of the area is not
  run at all yet.
- The 175 passing files include invalid-value parsing tests, crash tests, small
  script tests, the `getBBox`, `getCTM`/`getScreenCTM`, path length, path data
  and `isPointInFill`/`isPointInStroke` cases. They are the first thing to keep
  green when SVG CSS properties are added.
- The expectation file also records 873 skipped support and reference files
  (`-ref.svg`, resources and plain `.svg` documents). They are outside the
  scope count and need no work.

A full run of `svg/` on 2026-12-16 against the current working tree gives
7,165 failed checks and 128 timed-out checks in 663 failing files, with 6,125
passed checks. The rule that runs SVG-namespace inline scripts during XML
parsing, the first slice of SVG interfaces, the SVG list interfaces, the
`getBBox` implementation, `getCTM`/`getScreenCTM`, path lengths, path data and
point hit testing cleared the baseline regressions: the expectation file and
the record now match that run.

The failures group into a small number of causes:

| Cause | Where it shows |
|---|---|
| No SVG interfaces in `zip-js` | 354 files stop at an "is not a function" or an undefined `baseVal`/`animVal`: `svg/types` (106 files, 1,020 failed checks), `svg/coordinate-systems`, `svg/struct`, `svg/shapes`, `svg/linking/scripted` |
| No SVG CSS properties in `zip-style` | geometry, painting, text, pserver and pointer-events parsing and computed-style files (`svg/geometry`, `svg/painting`, `svg/text`, `svg/pservers`, `svg/interact/parsing`, `svg/styling`) |
| No SVG geometry or layout | remaining path data APIs (`svg/path`), pointer events (`svg/interact`), full text layout (`svg/text`) |
| No SMIL timeline | 305 failing files in `svg/animations`, 361 checks, 71 timeouts: `pauseAnimations` and `setCurrentTime` are missing, so animation tests wait or throw |
| No SVG paint | the 743 reftests, plus `getComputedStyle` of non-rendered containers (`svg/render`) |

What exists today:

- The XML parser in `zip-dom` (through the `dom-tree` brick) reads `.svg`
  documents into the SVG namespace, and the harness loads them as XML
  documents. The basic file loading works.
- `zip-css` matches SVG element names case-sensitively, and `zip-js` installs
  the SVG element interfaces, value types and animated wrappers. The geometry
  scripts in `zip-js/src/svg/` provide `getBBox`, `getCTM`, `getScreenCTM`,
  `getTotalLength`, `getPointAtLength`, `getPathData` and `setPathData` over a
  path parser, shape geometry and a CSS/HTML layout approximation.
- `zip-style` holds HTML and a few generic properties. It has no `fill`,
  `stroke`, `cx`, `cy`, `r`, `x`, `y`, `width`, `height` or `text-anchor`.
- `zip-layout` and `zip-paint` have no SVG box or paint; hit testing and SVG
  rendering rely on the geometry scripts only.

## The next slices, in order

The `svg/` run of 2026-12-16 has 663 failing files with 7,165 failed checks,
and 342 of those files fail on one check only. The order below gives the most
passing files for the least code. Each slice ends with a full `svg/` run and
the record update.

1. `SVGAnimatedEnumeration` and its tables: the 14 `svg/types/scripted/`
   enumeration files, then `SVGAnimatedEnumeration.html`, `-initial-values`,
   `-invalid-values` (52 checks) and `-keywords` (32 checks). Add the enum
   constants on the element prototypes and the `baseVal`/`animVal` setter.
2. `SVGLength` units and context: `-cap`, `-ch`, `-ex`, `-ic`, `-lh`, `-rem`,
   `-rlh`, `-viewport`, `-px-with-context`, `-px`, the four
   `convertToSpecifiedUnits-*` files, `-value-setter-font-change` and
   `-invalid-value-initial-value` (32 checks left). They need a font and
   viewport context for the relative units and a read-only check on `value`.
3. SVG CSS properties and computed style: geometry and painting parsing
   (about 100 files, `svg/geometry/parsing`, `svg/painting/parsing`),
   `inheritance.svg` files, `required-properties.svg` (72 checks),
   `svg-element-attributeStyleMap.html` (61 checks) and
   `presentation-attributes-*`. Start with `cx`/`cy`/`r`/`x`/`y`/`width`/
   `height`, then `fill`/`stroke` and their sub-properties, then the text
   properties.
4. Reflection leftovers after step 3: `svg/struct/scripted/element-*`,
   `svg/linking` (24 files), `svg/styling/attr-style-*` and
   `SVGStyleElement` fields, plus `currentTranslate` and `currentScale`.
5. Hit testing: `pointer-events-fill-stroke-hittest.html` alone has 4,608
   failed checks of the 7,165. Add `pointer-events` parsing and computed
   value first, then the hit-test matrix, `rect-hittest-*`,
   `transformed-group-hittest` and the text hit tests. This needs the
   layout geometry of step 4b.
6. SMIL: start with the timeline API (`pauseAnimations`, `setCurrentTime`,
   `getCurrentTime`) to clear the 71 timeouts, then `set`, `animate` and
   `animateTransform`, then events and syncbase, then `animateMotion`.
7. Reftests: decide who owns the 743 `svg/` reftests (step 0), then extend
   `zip-wpt-reftest` with an SVG scope and a first shape paint slice.

Two baseline notes from the 2026-12-16 tree: `third-party/dom-tree` has
uncommitted changes, and the bold WPT total in `conformance-status.md`
(6,334) differs from its table (6,362). Settle both before taking new numbers.

## Step 0: agree the baseline

Do this before any change.

1. Settle the working tree. It holds uncommitted changes in `docs/`,
   `tests/zip-expectations/`, the harness and engine crates. Commit them, or
   restore the recorded state, before measuring. The 39 regressions and 11
   unexpected passes above come from that state.
2. Run the whole area and compare it with the expectation file. Take every
   number from that run, then update the two tables of
   [`conformance-status.md`](conformance-status.md) and the expectation entries
   in the same change.
3. Decide who owns the 743 `svg/` reftests. Keep them as skips of
   `wpt.svg.expectations` until step 6, then let `zip-wpt-reftest` run them.
   The record counts them in the `svg/` row, so the runner and the expectation
   file must agree on the paths.

```sh
cargo run -p zip-wpt-harness -- svg --out target/wpt.svg.results \
  --details --failures
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.svg.expectations \
  --results target/wpt.svg.results --complete
```

## Step 1: SVG interfaces and value types

This unblocks the most files per line of code. Work in `zip-js`, in the
bindings that already serve DOM nodes.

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

Work in `zip-style` for parsing, inheritance and computed values, and in
`zip-js` for presentation attributes and `getComputedStyle`.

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

These need only the interfaces and reflection, not layout.

1. `SVGAElement`: `href`, `hreflang`, `type`, `download`, `ping`,
   `referrerpolicy`, and the hyperlink mixin getters and setters.
2. `SVGStyleElement`: `media`, `title`, `type`, `disabled`.
3. `SVGImageElement`: `crossorigin`, `referrerpolicy`, `fetchpriority`,
   `decoding`, and load-error events where the image loader exists.
4. Script tests: script elements in the SVG namespace, moved or disconnected
   before their end tag, and scripts in a shadow tree.

## Step 4: geometry and layout-independent APIs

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

This needs text layout in Ahem metrics from `zip-layout`.

1. Character and substring metrics: `getNumberOfChars()`,
   `getComputedTextLength()`, `getSubStringLength()`,
   `getStartPositionOfChar()`, `getEndPositionOfChar()`,
   `getRotationOfChar()`, `getCharNumAtPosition()`, `selectSubString()`.
2. Position attributes `x`, `y`, `dx`, `dy`, `rotate` as lists, `text-anchor`,
   `textLength`, `lengthAdjust`, `tspan` positioning and bidi ordering.
3. The `svg/text/scripted`, `svg/scripted/text-*` and `svg/text/parsing`
   files.

## Step 6: SVG layout, paint and the reftests

This is the M5/M6 part. Take it in small slices, as
[`first-paint-plan.md`](first-paint-plan.md) does for CSS.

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

`svg/animations` is a subsystem of its own (305 failing files, 71 timeouts).
Do it after the interface and property work, and split it:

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

These need another subsystem first:

- `svg/fonts`: a font stack with glyph metrics and `font-size-adjust`.
- `svg/embedded` image loading, referrer policy, CORS and `fetchpriority`: the
  image resource stack of M4/M5.
- `foreignObject` layout and `svg/extensibility/foreignObject`: HTML layout
  inside SVG.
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
   update the two tables of [`conformance-status.md`](conformance-status.md)
   from the run. No other page holds a number. For a reftest, also update
   `wpt.svg.expectations` or the reftest expectation file chosen in step 0.
7. Run the workspace checks: `cargo fmt --all -- --check`,
   `cargo clippy --workspace --all-targets -- -D warnings`,
   `cargo test --workspace`, and the checks of any brick touched.
8. Commit with one short message that says why.
