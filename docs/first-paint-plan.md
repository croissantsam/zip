# First Paint Slice Plan — Driven by WPT Reftests

This is a plan, not a new part of the charter. The test rules stay in §16, the
brick rules in §4 and the rendering boundary in §3 and §18.

Status: steps 1 to 4 exist and the comparator is live. `zip-wpt-reftest` finds
the 18,990 case files under `css/` at the pin, renders each case and its
reference, and compares the pixels. A case reaches the comparison only when
neither page runs a script, needs a resource, or holds text; the rest skip with
a reason. No case passes yet: one body box cannot paint a whole page.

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

- Layout holds the body box and its block children, from the `zip-layout`
  crate. A `div` is block, any other child needs a declared `display: block`,
  and children stack from the top of the body content box. Inline content is
  missing, so a body with `height: auto` still has a zero content height.
- `Page::render` paints a white canvas and the `background-color` of the body,
  over the whole canvas as CSS propagates it and over the body box, then the
  background of each block child (`zip-engine/src/page.rs`). No display list,
  no text, no images.
- The runner reads the case, the reference and the stylesheet itself; it needs
  no WebDriver, no network and no script.

So the first slice is not a paint step alone. It is one thin vertical cut:
block layout, background paint and a native runner, with a reftest as the test.

## Slice boundary

In the slice:

- Fixed viewport 800 by 600, device pixel ratio 1, 8-bit sRGB output.
- One block box: `body` and its block children. No inline content.
- Properties: `display` as `block` or `none`, `width`, `height`,
  `margin-top`, `margin-right`, `margin-bottom`, `margin-left`, `padding-top`,
  `padding-right`, `padding-bottom`, `padding-left`, `background-color`.
- The default user agent values of `body`: 8px margins, `display: block`.
- The document source is a local file that the runner reads. No network, no
  images, no fonts.

Out of the slice:

- Text, text layout, line boxes, font loading and shaping. A page with text is
  a skip at first.
- Images, borders, outlines, shadows, rounded corners, `overflow`.
- Floats, positioning, flex, grid, tables, columns.
- Scripts, animations, transitions, `reftest-wait`.
- Resize, scroll, DPI changes.
- The C ABI and the shell. The runner calls the public engine API directly.

## Pieces

| Piece | Where | Job |
|---|---|---|
| `RgbaImage` | `zip-engine/src/render.rs` | Width, height and RGBA8 bytes, with `fill_rect` |
| Color parse | `zip-layout/src/color.rs` | `#rgb`, `#rrggbb`, `transparent` and five names |
| Block layout | `zip-layout/src/lib.rs` | Body box and block children, in viewport coordinates |
| Paint | `zip-engine/src/page.rs` | White canvas, then the body box background |
| `Page::render` | `zip-engine/src/page.rs` | Returns `Option<RgbaImage>` for the current viewport |
| Runner | `tests/tools/wpt-reftest/` | Discover cases, render both pages, compare, write results |
| Expectations | `tests/zip-expectations/wpt.reftest.expectations` | One `skip` or `fail` line per file |

Rules that hold:

- Layout types stay private to the engine. Only pixels leave the engine.
- No new brick. §4 says a brick needs no page, no layout and no window, and
  paint needs layout. Layout lives in the engine crate `zip-layout`, and paint
  in `zip-engine`; neither is a brick. The reftests test them together, through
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

Measured on 2026-12-14 at the pin `3d7a5a5`. Numbers are from the two runs
below, never from reading the code.

| Run | Cases | Pass | Fail | Skip |
|---|---|---|---|---|
| `css/`, engine against engine | 18,990 | 284 | 834 | 17,872 |
| `css/css-borders`, Chromium | 228 | 1 | 88 | 139 |

- Full run: 284 pass, 834 fail and 17,872 skip with reason 7,767 `text`, 4,941
  `resource`, 4,086 `script`, 1,061 `blank` and 17 `no-reference`. The
  expectation file comes from that run, 18,706 entries, and `compare
  --complete` says `18706 expected outcomes matched`.
- Five changes moved the number from 25 pass and 71 fail: the cascade reads an
  inline `style` attribute and expands `margin`, `padding` and `background`;
  layout recurses into nested blocks, gives `height: auto` the height of the
  children and collapses adjacent margins; paint fills the root background and
  blends translucent colours; borders reach the cascade, the border box and the
  painter; the runner reads `fuzzy` and can replay the passes with Chromium. A
  page that paints something wrong is now a `fail` instead of a skip, so the
  fail count grows with the pass count.
- Chromium confirms 1 pass in `css/css-borders`
  (`border-width-pixel-snapping-001-b.html`) and 1 in `css/css-backgrounds`
  (`background-size-near-zero-color.html`). The other engine passes agree on
  paint the slice does not have: gradients, radius, shadows and images.
- `--verify-passes --jobs 4` replays all 284 passes of `css/` with Chromium in
  55 s: 28 are confirmed, 256 are disproved, none is left unverified. A pass is
  a candidate, not a proof. The confirmed ones include
  `css-animations/animation-duration-infinite.html`,
  `css-backgrounds/background-size/background-size-near-zero-color.html`,
  `css-borders/border-width-pixel-snapping-001-b.html` and
  `css-scrollbars/scrollbar-color-012.html`.
- A border is painted `solid` whatever the style says: `dashed` and `dotted`
  need a style field on the box, which the next slice adds. A four-sided border
  keeps its top side.
- A page whose only paint is the body background is uniform in both images, so
  it skips as `blank`. Two boxes of two colors give a real comparison.
- The cases that still differ at `(0, 0)` in `css/css-backgrounds` write a
  `linear-gradient` on `html`, which the colour reader does not parse, so the
  canvas stays white there.
- Shorthands are not expanded: `background: green` paints nothing, while
  `background-color: green` works.

## Next steps

1. **Propagate the `body` background to the canvas. Done.** It is CSS, the
   oracle named it, and the check pair moved from a difference at `(0, 0)` to a
   `blank` skip.
2. **Lay out one block child. Done.** A `div` with `width`, `height`, margins,
   padding and a `background-color` gets a box under the body content box, and
   the paint fills it. The two-box check pair passes in both modes, and the full
   run moves from 0 to 25 pass, 2 of them against Chromium too.
3. Read the `style` attribute and expand `background`, so the many cases that
   write one declaration inline stop skipping as `blank` or failing on a
   shorthand. Then re-run and check the new passes against Chromium.
4. Keep `--chromium` on a filtered subset as the color oracle. The official
   number stays the engine against itself, because a screenshot brings the
   browser's own font raster and its own bugs.

## Verification of this state

- `cargo fmt --all -- --check`: clean.
- `cargo clippy --workspace --all-targets -- -D warnings`: clean.
- `cargo run -p zip-conformance -- check`: 18,990 entries, 0 known failures.
- `cargo run -p zip-conformance -- compare --complete`: 18,990 matched.
- `cargo test --workspace` is not dependable while another cargo build runs in
  this checkout: the `zip-engine` doctest stops on a missing `zip_style` rlib.
  `cargo test -p zip-engine --doc` alone passes. Run the workspace test again on
  a quiet tree before a commit.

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
- The full run of the pin gives 284 pass, 834 fail and 17,872 skip: 1,061
  pairs paint one color (`blank`), 7,767 have text, 4,941 need a resource, 4,086
  run a script and 17 lack the reference file. 284 of 18,990 files is 1.5%, and
  every other file carries a stated reason, as §16 requires.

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
