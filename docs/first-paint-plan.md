# First Paint Slice Plan — Driven by WPT Reftests

This is a plan, not a new part of the charter. The test rules stay in §16, the
brick rules in §4 and the rendering boundary in §3 and §18.

Status: steps 1 to 5 exist and the comparator is live. `zip-wpt-reftest` finds
the 18,990 case files under `css/` at the pin, renders each case and its
reference, and compares the pixels. A case reaches the comparison when neither
page needs a resource beyond a local stylesheet, holds an element the engine
cannot paint, or holds text in another font; a page with a script runs it in
the engine realm, waits for `load` and `reftest-wait`, and paints the final
state. The rest skip with a reason. A pass is still a candidate: the count in
`conformance-status.md` includes passes that Chromium has not confirmed.

A comparison of two uniform images is a skip with reason `blank`, never a pass.
Two blank images are equal whatever the engine paints, so a pass there would
inflate the number with nothing tested.

`--chromium` asks a real browser to paint the reference page. The comparison is
then the engine against Chromium instead of the engine against itself, which
tests the color as well as the shape.

## Why reftests

A WPT reftest is two documents. The runner renders the test page and its
reference page, then compares the pixels:

```html
<link rel="match" href="green-square-ref.html">
```

- `rel="match"` means the two images must be the same.
- `rel="mismatch"` means they must differ.
- `fuzzy` on the link relaxes the comparison for one case.
- `reftest-wait` on `<html>` tells the runner to wait for the page script.

The case is upstream code. We never write a test and we never edit a case: the
case is the failing test of the TDD loop. The pinned checkout holds 18,990
reftest case files under `tests/wpt/css`, and the reference pages are part of
WPT too.

Only a real `<link>` element counts, and the brick's HTML parser decides what is
one. One upstream file writes `<line rel="match">`, a typo in
`css/css-images/gradient/gradient-eval-010.html`, and two more write their
`<link rel="match">` inside an HTML comment. WPT does not treat those files as
reftests either, so the runner leaves them out.

## What the engine does today

- Layout holds the body box and its block children, at any depth, from the
  `zip-layout` crate. A `div` is block, any other child needs a declared
  `display: block`, and children stack from the top of the parent content box.
  A length may be a pixel value, a percentage or `auto`, and a horizontal
  `auto` margin centres a box of declared width. Inline text is laid out in
  Ahem metrics, so a body with `height: auto` takes the height of its lines.
- `zip-paint` paints a white canvas and, for every block box, its background
  color, its `linear-gradient`, its border and its corner radius. A translucent
  color blends over what is below it, a `dashed` or `dotted` border draws its
  pattern, and a radius clips everything its box paints. No display list and
  no images; Ahem text is painted.
- The runner reads the case, its reference and their local stylesheets, and
  runs a page script in the engine realm; it needs no WebDriver and no network.

So the first slice is not a paint step alone. It is one thin vertical cut:
block layout, background paint and a native runner, with a reftest as the test.

## Slice boundary

In the slice:

- Fixed viewport 800 by 600, device pixel ratio 1, 8-bit sRGB output.
- One block box: `body` and its block children, with inline text in Ahem
  metrics.
- Properties: `display` as `block` or `none`, `width`, `height`,
  `margin-top`, `margin-right`, `margin-bottom`, `margin-left`, `padding-top`,
  `padding-right`, `padding-bottom`, `padding-left`, `background-color`, and
  the text, border, shadow, outline and background-image properties that the
  cascade reads.
- The default user agent values of `body`: 8px margins, `display: block`.
- The document source is a local file that the runner reads. No network, no
  images, no fonts.

Out of the slice:

- Text outside Ahem: font loading, shaping and rasterization. Ahem itself is
  laid out and painted, because its metrics are fixed and its glyphs are
  squares.
- Images, borders, outlines, shadows, rounded corners, `overflow`.
- Floats, positioning, flex, grid, tables, columns.
- CSS animations and transitions. Scripts, timers, `requestAnimationFrame`
  and `reftest-wait` now run in the engine realm.
- Resize, scroll, DPI changes.
- The C ABI and the shell. The runner calls the public engine API directly.

## Pieces

| Piece | Where | Job |
|---|---|---|
| `RgbaImage` | `zip-paint/src/image.rs` | Width, height and RGBA8 bytes, with `fill_rect` |
| Color parse | `zip-layout/src/color.rs` | Every CSS color form, and a `linear-gradient` |
| Block layout | `zip-layout/src/lib.rs` | Body box and block children, in viewport coordinates |
| Paint | `zip-paint/src/` | White canvas, then each box: background, gradient, border, radius |
| `Page::render` | `zip-engine/src/page.rs` | Returns `Option<RgbaImage>` for the current viewport |
| Runner | `tests/tools/wpt-reftest/` | Discover cases, render both pages, compare, write results |
| Expectations | `tests/zip-expectations/wpt.reftest.expectations` | One `skip` or `fail` line per file |

Rules that hold:

- Layout types stay private to the engine. Only pixels leave the engine.
-   No new brick. §4 says a brick needs no page, no layout and no window, and
  paint needs layout. Layout lives in the engine crate `zip-layout`, and paint
  in `zip-paint`; neither is a brick. The reftests test them together, through
  pixels.
- The runner uses only the public `zip-engine` API, like `zip-cli`.
- One result per file, which is WPT's own granularity. A file passes only when
  its two pages match.

## The runner

```sh
cargo run -p zip-wpt-reftest -- --filter css/css-backgrounds \
  --out target/wpt.reftest.results
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.reftest.expectations \
  --results target/wpt.reftest.results --complete
```

- A case is found by its `<link rel="match">` or `<link rel="mismatch">`. A
  file with neither is not a reftest and gets no result.
- The reference page is the `href` of the link, resolved against the case path.
- A skip carries a reason that names what the slice does not support, so the
  gap is readable: `script`, `resource`, `text`, `blank`, `no-render`,
  `no-reference`, `chromium`.
- `blank` is the guard of the number: two uniform images are equal, so the
  comparison proves nothing and the case is a skip.
- Comparison: same size first, then exact RGBA equality, pixel by pixel. A
  `fuzzy` annotation is not read yet; a case that carries one compares exactly.
  A `mismatch` case passes when the images differ.
- The Chromium reference replaces the engine's render of the reference page and
  nothing else: `match` and `mismatch` keep their meaning. The screenshot is
  800 by 600 at ratio 1, cached as PNG under `--references`, and a second run
  reads the cache instead of starting the browser.
- The runner exits `0` when it finished, even with failures. Failures are data.
- It writes the `zip-conformance` results format, with the pinned revision.

## State of the comparator

Measured on 2026-12-17 at the pin `3d7a5a5`. Numbers are from the runs below,
never from reading the code.

| Run | Cases | Pass | Fail | Skip |
|---|---|---|---|---|
| `css/`, engine against engine | 18,990 | 5,668 | 9,858 | 3,464 |
| `css/css-text`, engine against engine | 1,547 | 642 | 744 | 161 |

- Full run: 5,668 pass, 9,858 fail and 3,464 skip with reason 615 `script`,
  958 `resource`, 731 `element`, 166 `text`, 977 `color` and 17 `missing`.
  The expectation file comes from that run, 13,322 entries, and
  `compare --complete` says `13322 expected outcomes matched`.
- The reftest runner now keeps a case when one page names Ahem and the other
  page names no font: the engine draws Ahem for both pages, so 619 cases leave
  the `text` skip. Self-collapsing block-in-inline margins collapse through
  their parent, so `css/CSS2/box-display` passes 30 of 30 cases. Containment
  sizing reads the logical `contain-intrinsic-inline-size` and
  `contain-intrinsic-block-size` properties, flex items, replaced elements,
  inline boxes, inline-grid and vertical writing modes, and grid tracks use
  the contained height when the grid has an automatic height; duplicate
  inline-flex painting is skipped. `css/css-sizing/contain-intrinsic-size`
  goes from 12 fail to 3 fail, with 25 pass and 0 skip. The full run gains 623
  pages net: 5,668 pass, 9,858 fail and 3,464 skip.
- Images and resources (lot 1.3): `zip-paint::decode_image` decodes PNG, JPEG
  and ICO bytes; `zip-layout` sizes replaced `img` elements from their HTML
  `width`/`height` attributes, CSS size, intrinsic ratio, `object-fit` and
  `object-position`, and builds `background-image` layers with
  `background-size`, `background-position`, `background-repeat` and
  `background-clip`. `zip-paint::paint_with_images` tiles and samples decoded
  images with rounded-corner clipping; `Page::set_resource_loader` lets a host
  resolve local image and font URLs, and the runner reads local PNG, JPEG, ICO,
  TTF and OTF files and loads local `@font-face` families into `FontSet`. The
  full run gains 129 passes: 4,581 pass, 9,346 fail and 5,063 skip; the 444
  new failures and 573 fewer skips are recorded in the expectation file.
  `css/css-backgrounds` gives 83 pass, 201 fail and 291 skip, `css/css-images`
  gives 84 pass, 116 fail and 303 skip, `css/css-masking` gives 53 pass, 88
  fail and 262 skip, and `css/css-lists` gives 92 pass, 77 fail and 36 skip.
- Scripts in the reftests: `zip-wpt-reftest` opens the engine realm of the page,
  parses the document with the live parser, runs inline and local external
  scripts through the script loader of the engine, and gives the page a
  prelude with timers, `requestAnimationFrame`, `DOMContentLoaded`, `load` and
  `pageshow` on a virtual clock. It waits for `reftest-wait` to leave the root
  element, then paints the final state. A module script, a script that does not
  finish, or a page that never releases `reftest-wait` keeps the `script` skip.
  The full run gains 917 passes and loses none: 4,452 pass, 8,902 fail and 5,636
  skip. `css/css-text` goes from 479 to 504 pass and from 378 to 438 fail,
  `css/css-text/white-space` from 162 to 168 pass, `css/css-display` from 12 to
  19 pass, and `css/css-ui/compute-kind-widget-generated` from 0 to 274 pass.
  The `getComputedStyle` path caches whether a document has animations, so an
  ordinary HTML element no longer runs the SVG presentation lookup for every
  property.
- Real fonts and the CSS `font-family` property: `zip-layout` parses TrueType
  and OpenType faces with `ttf-parser` and computes glyph advances and baseline
  metrics, `Page::set_default_font` registers the default face of a page, and
  `zip-paint` rasterizes glyph outlines with its own coverage scanlines. A
  page that names no font draws with the suite's Lato face; a page that
  declares Ahem keeps the synthetic Ahem metrics and squares, so no earlier
  pass changes. Both pages of a case are re-run with real text and compared.
  The full run gains 2,081 passes and loses none, all recorded: 3,535 pass,
  7,349 fail and 8,106 skip. `css/css-text` goes from 299 to 479 pass and from
  61 to 378 fail, and `css/css-text/white-space` goes from 122 to 162 pass
  with no loss.
- Grid vertical and safe alignment plus item track sizing fix failures in
  `css/css-grid`: the percentage-size cases resolve `calc()` and percentage
  items after track sizing, and vertical writing keeps `min-content` and
  `max-content` width keywords on grid items without changing block layout.
  The `border` shorthand now gives an omitted width `medium`, the HTML `dir`
  attribute sets `direction` (including `dir=auto` from the first strong
  character), and grid-container children skip horizontal shrink-to-fit.
  The safe-alignment and grid-lanes subgrid regressions are gone, and
  `css/css-grid` goes from 223 pass and 279 fail to 228 pass and 274 fail.
  The full run gains two pages net: 1,456 pass, 1,656 fail and 15,878 skip.
  The correct 3px border exposes missing anchor positioning in five
  anchor-position cases: one pass and four skips become fails, all recorded.
- Grid static-position alignment covers vertical writing modes and `safe`
  overflow. Vertical writing swaps grid tracks onto the physical axes, normal
  grid items follow the vertical block and inline directions and shrink to fit
  their cell when alignment is not `stretch`, and safe alignment uses an
  inset-modified containing block before it falls back to the start edge.
  `css/css-grid/abspos` goes from 47 pass and 18 fail to 65 pass and 0 fail,
  and `css/css-grid` goes from 204 pass and 298 fail to 223 pass and 279 fail.
  The full run gains 19 pages and loses none: 1,449 pass, 1,659 fail and
  15,882 skip.
- Grid abspos static positions are aligned in the grid area its placement names,
  or in the content box when the grid container is not its containing block,
  and right-to-left grid containers mirror their columns. The alignment reads
  `start`/`end` from the container direction, `self-start`/`self-end` from the
  child direction, physical `left`/`right`, `last baseline`, `safe` overflow
  and the container `align-items`/`justify-items` fallback; a vertical writing
  mode keeps the plain origin until the grid lays out vertical tracks.
  `css/css-grid/abspos` goes from 8 pass and 57 fail to 45 pass and 20 fail
  (`safe-001` now fails, recorded), and `css/css-grid` goes from 165 pass and
  337 fail to 202 pass and 300 fail. The full run gains 37 pages and loses
  none: 1,427 pass, 1,681 fail and 15,882 skip.
- The containing block of an absolutely positioned child of a grid container
  is its grid area, with an `auto` line on the padding edge (CSS Grid §9.1),
  including right-to-left grids; a float or positioned grid with fixed column
  tracks shrinks to fit their sum, and a positioned box with a definite height
  gives that height to its absolute descendants. `positioned-grid-items-025`,
  `positioned-grid-items-sizing-001`, `calc-offsets-absolute-top-1` and
  `calc-offsets-absolute-bottom-1` pass. `css/css-grid/abspos` goes from 45
  pass and 20 fail to 47 pass and 18 fail, and `css/css-grid` goes from 202
  pass and 300 fail to 204 pass and 298 fail. The full run gains 4 pages and
  loses 1: `preserve3d-overflow-percent` now skips because the resolved
  `top: calc()` paints the page blank without 3D transforms, and
  `preserve3d-button` moves from skip to fail, both recorded. The full run
  gives 1,430 pass, 1,678 fail and 15,882 skip.
- Flex gap decoration insets, breaks and lists are painted: `rule-break:
  intersection` splits rules at perpendicular gaps, the inset shorthands and
  logical `*-inset-start/end` values resolve lengths and percentages against
  the perpendicular gap at each junction, `overlap-join` joins rules across
  rows, and `repeat(auto, ...)` color lists assign colors per gap. Positioned
  boxes paint after the flow except negative `z-index` boxes, and side borders
  of positioned boxes paint when the page has no grid or multicol gap rules.
  `rule-overlap: column-over-row`, `flex-direction: *-reverse`,
  `flex-wrap: wrap-reverse`, vertical `writing-mode` and row and column
  multicol fragmentation (`column-count`, `column-width`, `column-fill`,
  `columns`) are covered. `css/css-gaps/flex` gives 79 pass, 0 fail and 39
  skip; `css/css-gaps/flex/fragmentation` gives 22 pass, 0 fail and 13 skip.
  All numbered `flex-gap-decorations-040` to `-070` pages pass. The full run
  gains 52 pages and loses 24, all recorded: 1,390 pass, 1,718 fail and 15,882
  skip. The 24 lost pages are 14 multicol cases and 10 grid and abspos cases.
- The white-space reftest lot reads the `css/css-text/white-space` cases:
  restored trailing spaces on ordinary last lines, hanging spaces in controls,
  block and inline clipping, float line obstacles, word breaking and the
  `word-wrap` alias, soft hyphens, `tab-size` lengths, intrinsic min/max-content
  sizing, shrink-to-fit absolute boxes, positive `z-index` paint order, logical
  `inline-size` keywords, grid item stretch and clipping, and
  `-webkit-text-fill-color`. `css/css-text/white-space` goes from 99 to 111 pass
  and from 23 to 11 fail. `css/css-text` goes from 262 to 283 pass and from 98
  to 77 fail. The run gains 40 pages and loses none: 41 failing pages leave the
  fail list, 40 pass and one skips as `color`.
- The last white-space lot fixes the 11 excluded bidi, right-to-left alignment
  and `text-wrap: balance` cases. It adds the bidi reordering pass and
  `unicode-bidi: bidi-override`, physical alignment for start/end/left/right
  with RTL lines and overflowing lines, hanging and `break-spaces` trailing
  spaces, `text-wrap: balance` wrapping, no-break-space glue, two background
  layers, positive `z-index` boxes above normal text inside their stacking
  context, and first-line `text-indent` in max-content sizing.
  `css/css-text/white-space` goes from 111 to 122 pass and from 11 to 0 fail;
  `css/css-text` goes from 283 to 294 pass and from 77 to 66 fail. The full run
  gains 14 pages and loses none (three `transform-stacking` cases also pass):
  1,280 pass, 1,832 fail and 15,878 skip.
- The positive `z-index` paint-order change sorts positive boxes and text runs
  by `z-index` and then document order, paints each layer's boxes and text
  together, carries descendants inside their stacking context, ignores
  `z-index` on non-positioned boxes unless they are flex or grid items, and
  recognizes transforms, `transform-style: preserve-3d`, `will-change`,
  `clip-path` and `contain` as stacking contexts. The full run gains one page,
  `css/css-will-change/will-change-stacking-context-opacity-2.html`, and loses
  none: 1,281 pass, 1,831 fail and 15,878 skip.
- Solo Lot 2 reads the `break-spaces` cluster: a preserved space or tab that
  does not fit moves the last glyph of a breakable pair to the next line with
  it, a tab takes its room on its line, `<wbr>` offers its break opportunity,
  an inline control keeps its horizontal margin, and U+2007/U+202F act as glue
  spaces with no break on either side. `css/css-text/white-space` goes from 79
  to 99 pass and from 43 to 23 fail, `css/css-text` goes from 242 to 262 pass
  and from 118 to 98 fail, and the full run gains 20 pages with no loss.
- Lot 2 gives the `body` its user agent margin of 8 pixels in the cascade
  before the author sheets, so an author `margin: 0` wins, and a declared zero
  length stays zero. The run gains 35 pages and loses 6: fifteen
  `css-will-change`, five `css-grid`, three `multicol`, three `grid`, three
  `css-transforms`, two `clip-path`, and one each in `flex`, `filter-effects`,
  `css-values` and `css-images`. The six losses are `css-page` print pages whose
  two images are now one uniform green after the body margin takes effect, so
  they skip as `color` (the `color` count moves from 254 to 266). The net gain
  is 29 pages.
- Lot 3 reads `z-index` and paints the text of a negative box before the text
  of the normal flow. The boxes keep document order, so a negative child still
  paints over the background of its parent. The run gains 13 pages and loses
  none: eleven `css-text/line-breaking` pages whose red reference layer was
  hiding the green text, and two `css-shapes` pages. `css/css-text` goes from
  216 to 227 pass and from 144 to 133 fail.
- Lot 4 reads the individual transform properties `translate`, `rotate` and
  `scale`: it combines them in the CSS order `translate * rotate * scale *
  transform` before `transform-origin`. All six `individual-transform` pages
  pass. It also reads `text-transform` for `uppercase`, `lowercase`,
  `capitalize` and `full-width`, with collapsed spaces handled before the
  full-width mapping and preserved spaces kept. The `letter-spacing` page with
  `ß` passes and the two `full-width` end-of-line pages `006` and `007` stay
  green; `008` and `009` still fail. The run gains seven pages and loses none.
  `css/css-text` goes from 227 to 228 pass and from 133 to 132 fail.
- Lot 5 reads `hanging-punctuation` for `first` and `last`. It stores the
  character of every glyph, shifts the first line when it starts with opening
  punctuation, and leaves closing punctuation of the last line out of the line
  width. A non-zero border on the hanging side blocks the hang. The run gains
  two pages (`last-ascii-quote` and `first-and-last-together`) and loses none.
  `css/css-text` goes from 228 to 230 pass and from 132 to 130 fail.
- Lot 6 reads `wrap-inside: avoid`. Inline boxes with `avoid` become groups of
  tokens in line building. A group that fits in the block width stays whole on
  one line, and a group that does not fit breaks before the box, then inside it
  as a last resort. Forced breaks are kept outside the grouping. All twelve
  failing `wrap-inside` pages pass, and the run gains twelve pages with no loss.
  `css/css-text` goes from 230 to 242 pass and from 130 to 118 fail.
- Lot 7 reads `background-clip: text` for boxes with a transparent text color
  and a background color or gradient. The box skips its normal background, and
  the painter paints it into a temporary canvas, then copies only pixels under
  the runs inside the box. The root and body background propagation skip such
  boxes. Five pages pass (`multi-line`, `inline-block-child`, `relative-child`,
  `on-body-not-propagated-to-root`, `stacking-context-child`), and the run gains
  five pages with no loss. `css/css-backgrounds` goes from 17 to 22 pass and
  from 44 to 39 fail.
- Lot 8 reads `contain-intrinsic-size` with `contain: size`. A block with size
  containment takes its intrinsic width and height when the size is automatic.
  A width of `min-content`, `max-content` or `fit-content` in a subtree with
  containment uses that intrinsic width. Intrinsic widths now include the
  edges of inline-block children. Eight `css-sizing` pages pass, and five
  `grid-lanes` pages pass too, with no loss. `css/css-sizing` goes from 34 to 42
  pass and from 32 to 24 fail. The run gains thirteen pages.
- Lot 1 of the solo reftest work fixes the text pass: inline elements now take
  their horizontal padding and margin in the line (`Token::Edge`); a preserved
  space at the end of a line hangs, keeps its advance only to paint its inline
  background, and is ignored by alignment and justification; `word-spacing`
  accepts percentages and a `calc()` with unitless numbers; `text-align:
  justify-all` reaches the cascade; a `<pre>` drops one leading line feed; and
  `text-decoration-thickness` reads `em`, percentages and `calc()`, with the
  line no longer capped at the line height. `css/css-text` goes from 205 to 216
  pass (`word-spacing` 1 to 3, `letter-spacing` 5 to 9,
  `white-space` 72 to 79, `text-align` 32 to 38), and `css/css-text-decor` goes
  from 24 to 26. Eleven pages that passed before now fail, all recorded in the
  expectation file: seven `text-autospace` pages pass negative space via inline
  margins, which now move their reference spans, so the missing `text-autospace`
  feature shows; two `clip-path` inline `padding-box` pages now see the inline
  padding, one `hanging-punctuation` and one `ruby` line-breaking page also
  changed. The net gain is 24 pages fixed and 11 lost.
- Grid containers are laid out: explicit tracks (a length, a percentage, `auto`,
  `fr`, simple `minmax()`), `repeat()` with a count or with `auto-fill` and
  `auto-fit`, implicit tracks from `grid-auto-*`, placement by line number,
  span, area and `order`, auto-placement with `dense`, `row-gap`/`column-gap`,
  and the `justify`/`align` items, self and content alignment. A `display` of
  `grid-lanes` or `inline-grid-lanes` falls back to the grid layout.
  `css/css-grid` goes from 91 to 149 pass and `css/css-gaps` from 11 to 109,
  because the grid tracks keep their gaps. Subgrid, named lines, baseline
  alignment and fragmentation stay out: 52 grid pages that passed while
  `display: grid` was ignored now fail, and `css/css-align` stays at 14 pass.
- Flex gap rules are laid out and painted: one `Rule` per gap with a
  `row-rule` or `column-rule`, and the painter draws the line in its style and
  color. `css/css-flexbox` goes from 23 to 26 pass (`flex-wrap: balance`,
  collapsed items, paint order, `row-reverse`). Five complex
  `css-gaps/flex` pages (rule break, inset, overlap-join) that passed while no
  gap rule painted now fail; the flex gap decoration lot above paints them,
  with `css/css-gaps/flex` at 46 pass.
- `box-sizing: border-box` reaches layout: a declared `width`, `height`,
  `min-width`, `max-width`, `min-height` and `max-height` include the padding
  and the border. The text pass transforms segment breaks, handles no-break and
  zero-width spaces, and keeps `pre` white space: `css/css-text` goes from 185
  to 205 pass. Seventeen text pages that passed before fail now: fifteen U+1680
  `break-spaces` pages, one `text-indent` page that uses `<pre>` and one
  `hanging-punctuation` page.
- Paint and geometry read more colors, relative colors, `calc()` colors, conic
  and repeating gradients, more `clip-path` shapes, shadows and border styles:
  `css/css-images` goes from 32 to 45 pass, `css/css-backgrounds` from 14 to
  17, `css/css-borders` from 25 to 26, `css/css-shapes` from 12 to 22 and
  `filter-effects` from 20 to 21. A floating box with `width: auto` shrinks to
  fit its content, and a wider list of block tags (`p`, `section`, `article`,
  headings, lists, ...) is block-level by the user agent.
- Ninety-three pages that passed before now fail and 300 pages that did not
  pass now pass (92 fail to pass and 208 skip to pass), all recorded in the
  expectation file. Besides the grid, flex gap and text groups named above:
  six `shape-outside` shape-box pages, two `flexbox` abspos safe-alignment
  pages, two `text-box-trim` inline pages, one `overflow` clip-margin page, one
  `box-shadow` multiple page and a handful of single pages in `css-break`,
  `css-contain`, `css-sizing`, `css-ui`, `css-will-change` and `motion`.
- `flex-wrap`, `align-content`, `clear` and `direction` reach layout again,
  through the flow values of the cascade. `flex-wrap: balance` splits lines by
  width in a row and by height in a column, and an item with `visibility:
  collapse` leaves the main axis. `css/css-flexbox` goes from 21 to 23 pass,
  `css/css-text` from 175 to 185, and `css/CSS2/floats` from 14 to 17.
- A float never starts above an earlier float, a float with `width: auto`
  shrinks to fit its content, and the rules of `clear` apply. The `lowest`
  lookup finds the deepest float of the band instead of the highest.
- `clip-path` reads the reference boxes, `rect()`, `xywh()` and part of
  `shape()`, and it masks the descendants and the text of its box. The root
  `clip-path` masks the canvas. `css/css-masking/clip-path` goes from 10 to 22
  pass and `css/css-transforms` from 80 to 81.
- The cascade stores `box-sizing` and flattens `@media` blocks that always
  apply (`all`, `screen`, `not print`). Layout did not read `box-sizing` at
  this point; it does now.
  Skip reasons name the missing detail, such as the font family, the missing
  `url()` or the tag of an element the painter cannot draw.
- Twelve cases that passed before now fail, all recorded in the expectation
  file. Four cases of `css/css-gaps/flex/fragmentation/` and three of
  `css/css-break/flexbox/` use `columns` fragmentation, which the engine does
  not lay out, and passed only while `flex-wrap` and `align-content` were
  dropped. Two `corner-shape` overflow cases fail now because the reference
  relies on a `clip-path` that the engine now applies. Two `css-overflow` cases
  and one `filter-effects` case also changed to fail.
- Floats are laid out: `float: left|right` keeps its margin box in the band of
  the flow, following content wraps beside the floats of its first band, a
  negative margin lets two floats overlap, and a box that starts a formatting
  context goes below the floats it meets. `css/CSS2/floats` goes from 3 to 14
  pass and `css/CSS2` from 7 to 17. The change costs 12 pages that passed while
  a float was laid out as a block, six of them `shape-outside` pages that need a
  real shape and one that needs text to wrap line by line beside a float. The
  two `calc-offsets-relative-*` pages are back: a percentage `top` inside a
  float now resolves against the height of the float.
- `css/motion` goes from 0 to 57 pass with `offset-path`, `offset-distance`,
  `offset-rotate`, `offset-position` and `offset-anchor`: a ray, a `path()` or a
  basic shape (`circle`, `ellipse`, `inset`, `rect`, `xywh`, `polygon`,
  `shape()`) places the box at its distance and turns it with the tangent. A
  curve is flattened into short segments, and the tangent is interpolated. A
  `url()` path gives no matrix rather than a guess, and so does a shape that
  needs `round` corners or a `<coord-box>`.
- `justify` no longer stretches the last line, and a kept space or tab that
  hangs at the end of a line pushes the next word to a new line. With that,
  `css/css-text` goes from 148 to 153 pass.
- `line-height: 1em` reached the layout as `normal`, so a line box above a
  1em Ahem glyph was 4 pixels too tall and its text sat 2 pixels too low. The
  cascade reads `em` there now. With `U+3000` kept as a hanging space instead of
  a glyph, `css/css-text` goes from 118 to 148 pass: `pre-wrap` and
  `break-spaces` keep their trailing spaces, and no page loses one. The cases
  that remain need a `textarea` box, `min-content` sizing or `text-wrap:
  balance`.
- `direction: rtl` comes from the property or from the `dir` attribute of the
  nearest ancestor, and `text-align: start`/`end` follow it: `css/css-text`
  goes from 153 to 164 pass, with `text-align` from 12 to 18 and `white-space`
  from 63 to 68, and no page loses one.
- A `textarea` gets a box of its own in the text pass (`text/control.rs`):
  `cols` and `rows` give its width and height, its text breaks inside that
  width, and the block continues under it. Eight `white-space` cases pass; six
  `trailing-space-and-text-alignment` cases fail now, because the text of a
  `textarea` used to join the line and its border is not painted.
- A conic gradient, a two-position stop (`blue 0% 50%`) and an `image-set()`
  around a gradient are read and painted: `css/css-images` goes from 20 to 32
  pass.
- `min()`, `max()` and `clamp()` resolve as lengths, with a percentage part
  kept apart: `css/css-values` goes from 7 to 9 pass.
- `min-width`, `max-width`, `min-height` and `max-height` clamp the used size of
  a block box (`flow/size.rs`). The four `calc-*-block` pages still fail on the
  position of their floating columns, not on the bound.
- A `textarea` is an inline box inside the line (`text/control.rs`): it carries
  its border, its background and its own width, and its text breaks inside the
  content box. The eight `textarea-pre-wrap-*` pages keep passing. The six
  `trailing-space-and-text-alignment-*` pages cannot come back until
  `display: inline-block` paints a real box: their reference needs one.
- `min()`, `max()` and `clamp()` take one argument or many, nest inside each
  other and inside a `calc()`. `css/css-values` goes from 9 pass / 38 fail to
  9 / 36: two pages move from fail to skip because their box is absolute.
- `flex-shrink` was written, measured and reverted: with a reduced width it
  gained three pages and lost four `css/css-gaps/flex` fragmentation pages and
  two `balance` pages, which passed only because the items overflowed. It waits
  for the gap rules to be painted.
- A `clip-path` polygon masks the background, the gradient, the border and
  the shadow of its box (`zip-paint/src/clip.rs`). `css/css-masking` goes from
  11 to 12 pass. Two `corner-shape` pages fail now because their reference
  uses a `clip-path`: they passed while the mask was ignored. The text of a
  masked box is not clipped yet.
- `display: inline-block` builds a real inline box in the text pass
  (`text/inline_box.rs`): its width from `width` or its content, its height
  from its content, and its own border and background. `css/css-text` goes
  from 166 to 175 pass, the six `trailing-space-and-text-alignment-*` pages
  come back, and `css/css-align` goes from 1 to 14 pass. Its block children
  still need the flow pass.
- `vw`, `vh`, `vmin` and `vmax` resolve against the viewport, which the `Flow`
  now carries (`length/viewport.rs`, `length/horizontal.rs`): `css/css-values`
  goes from 9 to 12 pass. Vertical margins and the offsets do not take the
  viewport yet.
- `background` and `flex-flow` reset the parts they omit (`background: none`
  clears the color): no page moves.
- A block child of an inline element (block-in-inline) is laid out by the
  block flow: the wrapper in the flow (`span` or `a`) yields the blocks it
  holds (`flow/inline_blocks.rs`), a zero-height box without border or padding
  collapses through, and an inline box honours `vertical-align` (`top`,
  `bottom`, `middle`, a length, a percentage). `css/CSS2` goes from 17 to 36
  pass, `box-display` from 0 to 16, and `css/css-inline` gains four
  `text-box-trim-block-in-inline-end` pages while losing three `-start` ones
  that passed only because the block was invisible.
- `attr(name)` is resolved at cascade time when it forms the whole value, or
  the only argument of `max()`. `css/css-values` goes from 12 to 19 pass.
  `color-mix()` in sRGB is read in `color.rs` but gains no page yet.
- The `clip-path` mask reads `circle()`, `ellipse()` and `inset()` as well as
  `polygon()`; no page moves, because most remaining cases use an SVG
  `url(#clip)` or the text of a masked box.
- Block-in-inline is complete: a block lifted out of a `span` keeps the text
  before and after it, and its top margin collapses with its parent
  (`margin.rs::first_block_child`). `css/CSS2/box-display` goes from 16 to 21
  pass and 0 fail, `css/CSS2` from 36 to 41. An `inline-block` lays out its
  block children inside its content box through the new
  `text::layout_inline_in`.
- `currentcolor` resolves inside `color-mix()` and relative colours, and the
  cascade applies `inherit` to any property. `css/css-color` goes from 2 to 18
  pass. The 15 relative-colour spaces live in `color/relative.rs`.
- The corner shapes are painted: `bevel`, `scoop`, `notch`, `square`, `round`
  and a `squircle` approximated by a superellipse, with the border band drawn as
  the difference of the outer and inner shapes. No page passes yet: most cases
  declare `box-sizing: border-box`, which the engine does not read, and the
  per-corner forms need four shapes instead of one.
- A tile smaller than a pixel paints its whole area, so
  `background-size-near-zero-gradient` passes, and an outer shadow keeps half
  its blur past the edge. `css/css-backgrounds` goes from 13 to 14 pass.
- A box whose `display` is `flex` lays its children out in a line:
  `flex-direction` (row or column), `justify-content`, `align-items`, the two
  gaps, `flex-basis` and `flex-grow`. `css/css-flexbox` goes from 10 to 20 pass
  and `css/css-gaps/flex` from 0 to 14, but `css/css-flexbox` also gains 29
  fails: the children of a flex container used to be dropped from the flow, so
  39 pages now paint a box where none was painted. The same child test costs
  `blank` 105 pages, which now render, and 32 pages that passed while a flex
  subtree was invisible fail now. `flex-wrap` then cuts the items into lines
  and `align-content` places them, a column container wraps too, `align-self`
  of an item wins over `align-items`, a `margin: auto` takes the free space,
  and the `flex-flow`, `flex` and `gap` shorthands are read. An item still
  cannot shrink below its declared width.
- An inline element that declares a background, a border or a padding paints a
  fragment per line under its runs. It changed no score: the pages that need it
  still disagree for another reason, but the paint is now there.
- Absolute units (`pt`, `in`, `cm`, `mm`), `em`, `ch`, `rem` and `calc()` with a
  percentage and a pixel part resolve now. `vw`, `vh`, `vmin`, `vmax` do not,
  because a length read has no viewport.
- A 2D `transform` paints: `translate`, `scale`, `rotate` and `skew`, composed in
  written order around `transform-origin`. A rotation or a skew paints the box
  as a parallelogram, without antialiasing, and does not rotate its text.
- `em`, `ch` and `rem` lengths resolve now, against the font size of the element
  for `em` and `ch`; `ch` is one `em` because every Ahem glyph advances one em.
  That was the cause of most text failures, where `width: 16ch` gave the box the
  whole parent width.
- A box whose `overflow` is not `visible` clips its descendants and its runs to
  its padding box. Nested clips meet, and the box itself paints outside its own
  clip.
- The background of a box paints as one tile of `background-size` at
  `background-position`, repeated by `background-repeat` and clipped by
  `background-clip`. `cover` and `contain` fill the layer, because a gradient
  has no intrinsic size, and one image layer is read.
- The decoration, the outline and the box shadow paint, and the bordered styles
  `double`, `groove`, `ridge`, `inset` and `outset` draw their pattern.
- The comparator reads a resource skip in two: `resource` names a file the
  harness cannot find (1,653), and `element` names an image, a frame or an
  inline `svg` that the engine cannot paint (1,317). A `blank` pair is a skip
  only when both images are uniform and the same color.
- Text is laid out in the metrics of Ahem, the test font of WPT: each glyph is
  a filled square of the font size, so the engine draws it exactly without
  reading a font file. A page whose text names another font keeps the `text`
  skip, because the engine would draw squares for letters.
- A local `/fonts/Ahem.css` is inserted and its `@font-face` is dropped, so the
  `url()` of the font file no longer counts as a missing resource. That moved
  1,788 files from `resource` to a measured result, and the `text` count grew
  because those pages now reach the text rule.
- The cascade reads `line-height`, `letter-spacing`, `word-spacing`,
  `white-space` and the simple `font` shorthand.
- Fails grew with the passes: a page that now renders can also disagree. Only a
  pass that a real browser confirms proves anything, and Chromium is a weak
  judge of a text page, because it draws the descriptive text of the case with
  a real font where the engine draws squares.
- A local `<link rel="stylesheet">` and a local `@import` become a `style`
  element before the checks, so a page whose only resource is a local sheet now
  renders. That moved two counts as well: a page that stopped at `resource` now
  reaches the next reason, and a page that painted one color now paints a box.
- The cascade expands `border`, `border-width`, `border-style`, `border-color`
  and `border-radius`, reads the image part of `background`, and keeps the top
  side of a border whose sides differ. Paint reads `border_style`,
  `border_radius` and `gradient` from the box, and layout fills them.
- A fail is not always a regression: a page that passed because both of its
  renders were wrong in the same way becomes a `fail` as soon as one side is
  right. `--verify-passes` says how many passes a real browser confirms, and
  that is the honest measure of the slice.
- A border style the painter does not draw, such as `double` or `groove`, still
  paints solid. A four-sided border keeps its top side, and a percentage radius
  stays square.
- A page whose only paint is the body background is uniform in both images, so
  it still skips as `blank`. Two boxes of two colors give a real comparison.
- Lot 2.1 covers `css/css-grid`: named grid lines and `<area>-start`/`-end` fall back through `grid-area`, `grid-column: span N` no longer collapses to one line, and `grid-lanes` gets column lanes and row lanes with shortest-lane placement, spans, gaps, virtual tracks, alignment containers and paint positions. Baseline keywords parse and item baseline alignment runs on regular grids; subgrid, fragmentation, full vertical baseline alignment and the complete grid-lanes rules stay out. Processing-instruction attribute methods move from `Node.prototype` to `ProcessingInstruction.prototype`, so a text node no longer throws "Illegal invocation" in the testharness. `css/css-grid` goes from 567 pass and 1,003 fail to 597 pass and 973 fail; the full run gains 61 pages and loses 36: 4,606 pass, 9,321 fail and 5,063 skip.
- CSS custom properties and `var()`, `@supports` flattening in `zip-style`, plus
  CSS `:dir()`, `:nth-child(An+B of S)` and `:nth-last-child(An+B of S)` in
  `zip-css`. `css/css-variables` reaches 162 pass, 5 fail and 16 skip, and
  `css/selectors` 145 pass, 56 fail and 25 skip. The tokenizer keeps CDATA
  blocks in styles and rejects bad strings and malformed declaration values, so
  XHTML reference styles now parse; 266 files that passed by comparing two
  unstyled pages become recorded failures. The full run gains 439 pages net:
  5,045 pass, 8,873 fail and 5,072 skip.

## Next steps

1. **Propagate the `body` background to the canvas. Done.** It is CSS, the
   oracle named it, and the check pair moved from a difference at `(0, 0)` to a
   `blank` skip.
2. **Lay out one block child. Done.** A `div` with `width`, `height`, margins,
   padding and a `background-color` gets a box under the body content box, and
   the paint fills it. The two-box check pair passes in both modes, and the full
   run moves from 0 to 25 pass, 2 of them against Chromium too.
3. **Read the `style` attribute and expand `background`. Done.** The cascade
   reads an inline `style` attribute and expands `margin`, `padding` and
   `background`, then `border` and `border-radius`.
4. **Keep `--chromium` on a filtered subset as the color oracle. Done.** The
   official number stays the engine against itself, because a screenshot
   brings the browser's own font raster and its own bugs.
5. **Paint text. Started.** Ahem, the test font, is laid out and painted, so
   the deterministic text cases run. A real font needs metrics, shaping and
   rasterization, and stays out of this slice.

## Verification of this state

- `cargo fmt --all -- --check`: clean.
- `cargo clippy --workspace --all-targets -- -D warnings`: clean.
- `cargo run -p zip-conformance -- check`: 13,322 entries, 9,858 known failures,
  3,464 skipped.
- `cargo run -p zip-conformance -- compare --complete`: 13,322 matched.
- `cargo run -p zip-wpt-reftest -- --verify-passes --jobs 4 --references
  target/reftest-references` (before Solo Lot 2): 1,206 passes, 255 confirmed,
  951 disproved, 0 unverified, in 709 s. The disproved set is large because Chromium draws the
  descriptive text of a page with a real font where the engine draws Ahem
  squares, so a text page reads as a false failure; judge the confirmed list,
  not the disproved total.

## Work order

1. **Runner skeleton. Done.** It discovers the cases and writes one `skip`
   line per file with reason `no-render`. The expectation file is generated
   from that run. Nothing renders yet and the comparison is green.
2. **`RgbaImage` and a white canvas. Done.** `Page::render` fills white at the
   viewport size. Every case still skips, because equal blank images would be a
   false pass: a `match` case needs its two pages to render their own
   background.
3. **Block layout. Done.** The body is a block box. `zip-style` now carries
   `width`, `height`, the four `margin-*` and the four `padding-*`, so a
   declared pixel length reaches the box; otherwise the box keeps the 8px
   default margin and the width the viewport leaves. 800 by 600 with no style
   gives `(8, 8, 784, 0)`, and `width: 50px; height: 100px` gives
   `(8, 8, 50, 100)`. Two approximations remain: `zip-style` has no user agent
   origin, so a declared zero margin counts as undeclared, and a shorthand such
   as `margin` is not expanded.
4. **Background paint. Started.** The body box fills with its
   `background-color` when the color reads and is not transparent: `#rgb`,
   `#rrggbb`, `transparent` and five named colors. Another form is a skip until
   value parsing exists. The color also covers the whole canvas, because CSS
   propagates the body background to it when the root element has none.
5. **Compare, and check the color.** Done. The runner renders both pages and
   compares the pixels, with the `blank` guard. With `--chromium` the reference
   page is a screenshot of a real browser, so a pass does not mean that two
   engine renders agree.
6. **First passing case.** Choose the smallest file of the filtered run that
   uses only `div` blocks, `px` lengths and no text. Remove its line from the
   expectation file. The run must show that pass and no unexpected failure.
   The Chromium oracle already names the first real gap: Chromium propagates the
   `body` background to the whole canvas, while the engine paints only the body
   box, so a page with a small red body is red everywhere in Chromium and white
   outside the box in Zip. A page whose only paint is the body background is
   therefore uniform, and a skip: propagation makes it match Chromium and still
   prove nothing. The first pass needs a second box or a second color.
7. **Widen.** Add `padding`, then a solid `border`, then `color` with text once
   fonts are deterministic. Each step starts by rendering a case that fails.

## Counts

- Scope: the reftest case files of the pinned checkout, 18,990 under `css/` at
  the pin.
- Completion: passing reftest files divided by all reftest files. Do not use
  the 78,097 WPT test file number: that number pairs with the parser cases.
  The row in `docs/conformance-status.md` says which scope it uses.
- The full run of the pin gives 5,668 pass, 9,858 fail and 3,464 skip: 977
  pairs paint the same single color (`color`), 166 have text in another font
  or font form, 958 need a resource, 731 hold an element the engine cannot
  paint, 615 keep the `script` skip and 17 lack the reference file. 5,668 of
  18,990 files is 29.8%, and every other file carries a stated reason, as §16
  requires.

## Risks

- **A reftest compares the engine to itself.** Two pages with the same wrong
  color pass. Run `--chromium` on a filtered subset to keep the color honest;
  the official number stays engine against engine, because a screenshot brings
  the browser's font raster and its own bugs.
- **Determinism.** No text means no font raster, which removes the largest
  source of difference. Keep 8-bit sRGB and ratio 1, and reject an image whose
  size differs.
- **Runtime.** Two renders per case and 25,955 cases is a nightly job. A pull
  request runs `--filter` on one directory only.
- **Pin moves.** The expectation file pins the revision, so a pin move needs a
  new full run and a new skip list.

## Done when

- One reftest passes, and the compare run with `--complete` is green.
- `cargo fmt --check`, `cargo clippy --workspace --all-targets` and
  `cargo test --workspace` pass, and the two fast suites stay green.
- `docs/conformance-status.md` carries the new row with numbers from a real
  run, and this plan says it is done.
- No upstream case is edited and no expectation line lacks a reason.

## Not this slice

- Frame delivery to the shell, Metal, compositing, threading.
- `zip-ffi` changes. The shell sees the page title today; the first pixels
  reach it in a later ABI version.
- Text, images, fonts, and every layout beyond one block box.
