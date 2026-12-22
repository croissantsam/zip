# What does not run yet

[Back to README.md](README.md)

Zip is in development. These gaps are work in progress, not technical debt.

- Web Monetization has no WPT case beyond the `monetization` link type on
  `<link>` (`web-monetization/rellist-supports.tentative.html`). The runtime
  (`document.monetization`, `MonetizationEvent`, the `monetization` event,
  Payment Pointer parsing and the payment request flow) is not implemented and
  has no suite to test it.


- `css/` testharness files that need ES modules or workers. The `css/` reftests
  carry their own skips in `wpt.reftest.expectations`.
- Every top-level WPT area now runs through `zip-wpt-harness`, recorded in
  `tests/zip-expectations/wpt.<area>.expectations` and listed in
  `tests/tools/longtail-areas.txt`. The largest of them,
  `scroll-animations/`, is planned in
  [`scroll-animations-plan.md`](../plan/scroll-animations-plan.md); its harness
  baseline exists but the scroll geometry and timeline model do not.
  `webaudio/` has its own row in "The record" and its plan is
  [`webaudio-plan.md`](../plan/webaudio-plan.md); `webvtt/` has its own row too and
  its plan is [`webvtt-plan.md`](../plan/webvtt-plan.md), with its 254 rendering
  reftests still needing a `webvtt` reftest scope.
- Tests that need a real browser through WebDriver, a worker runtime, a
  device or an external service (`webrtc/`, `webxr/`, `webauthn/`,
  `geolocation/`, media capture and similar) run, fail or time out in the
  harness and carry a recorded expectation line; they cannot pass until Zip
  implements the page API or a WebDriver bridge. The harness gives each file
  a 20 second limit and has no WebDriver harness.
- `webrtc-ice/` passes its one test file (31 tests). The ICE agent is
  deliberately small: one IPv4 loopback host candidate, no STUN or TURN server
  gathering, no `srflx` or `relay` candidate, no peer-reflexive candidate, no
  retransmission timer, and no media transport. The check loop is polled by the
  realm pump on real time. The `webrtc/` interface tests that compose this
  transport under `RTCPeerConnection` stay in `webrtc/` and its expectation
  file.
- Every area with a run now has its own expectation file, so no top-level
  WPT area is left `Not run`.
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
  an HTML page is still a skip with a reason; the full `svg/` reftest scope
  runs through `zip-wpt-reftest --filter svg` and
  `wpt.svg-reftest.expectations`, and each remaining reftest skip names the
  missing part. A page with a script runs
  it in the engine realm: the runner parses the document, runs inline and local
  external scripts, waits for `load` and for the removal of `reftest-wait`, and
  paints the final state. CSS animations and transitions are not implemented,
  so a page that waits for `animationend` or `transitionend` keeps the `script`
  skip. The passing files are in the record above and every other file
  carries a reason. The slice is planned in
  [`first-paint-plan.md`](../plan/first-paint-plan.md).

