# What does not run yet

[Back to conformance-status.md](../conformance-status.md)

Zip is in development. These gaps are work in progress, not technical debt.


- `css/` testharness files that need ES modules or workers. The `css/` reftests
  carry their own skips in `wpt.reftest.expectations`.
- The long tail of WPT areas that has no suite of its own (expanded in
  "The record"). The largest of them, `scroll-animations/`, is planned in
  [`scroll-animations-plan.md`](../scroll-animations-plan.md): the harness
  already runs it, and neither scroll geometry nor a timeline model
  exists yet. `webaudio/` now has its own row in "The record" and its plan
  is [`webaudio-plan.md`](../webaudio-plan.md).
- `.worker.js` files, which need a worker runtime, and the variant `.sub.*`
  files, which another file includes.
- Tests that need a popup, a worker runtime, ES modules or a second origin.
- Anything that needs WebDriver. There is no WebDriver harness. The layout and
  paint tests run through a native runner instead. `zip-wpt-reftest` finds the
  cases, renders both pages and compares the pixels, and `--chromium` makes a
  real browser paint the reference page so the comparison is not the engine
  against itself. A comparison of two uniform images is a skip, never a pass:
  it would prove nothing. The engine paints a white canvas and, for every block
  box, its background, its gradient, its border, its corner radius, its shadow
  and its outline; it decodes PNG, JPEG and ICO resources and paints `img`
  content with `width`/`height`, `object-fit` and `object-position` and CSS
  `background-image` tiles with `background-size`, `background-position`,
  `background-repeat` and `background-clip`. It lays out text in the metrics of
  the Ahem test font, or in the metrics and outlines of a TrueType/OpenType font
  the host registers as the page default, and `zip-wpt-reftest` registers Lato
  from the suite for a page that names no font and loads local `@font-face` files,
  so a page that names another font keeps the `text` skip; and it reads a local
  stylesheet of the suite. Root `.svg` documents render through the XML parser
  and an SVG paint slice: root viewport, `viewBox` with `preserveAspectRatio`,
  transforms, `rect`, `circle`, `ellipse`, `line`, `polyline`, `polygon` and
  `path` with fill, stroke, opacity and simple style rules. Inline `<svg>` in
  an HTML page, and the full `svg/` reftest baseline, are still skips; the
  slice is run today with `zip-wpt-reftest --filter svg/...`. A page with a script runs
  it in the engine realm: the runner parses the document, runs inline and local
  external scripts, waits for `load` and for the removal of `reftest-wait`, and
  paints the final state. CSS animations and transitions are not implemented,
  so a page that waits for `animationend` or `transitionend` keeps the `script`
  skip. The passing files are in the record above and every other file
  carries a reason. The slice is planned in
  [`first-paint-plan.md`](../first-paint-plan.md).

