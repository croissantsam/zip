# First Paint Slice Plan — Driven by WPT Reftests

This is a plan, not a new part of the charter. The test rules stay in §16, the
brick rules in §4 and the rendering boundary in §3 and §18.

Status: steps 1 and 2 exist. `zip-wpt-reftest` finds the 18,990 case files
under `css/` at the pin and records every one as a skip with reason `no-render`;
its expectation file lists them. `zip-engine` has `RgbaImage` and `Page::render`,
which returns the white canvas of the viewport. There is no layout, no paint of
content and no comparison yet.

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

## What blocks the slice today

- There is no layout: `zip-engine/src` has `context`, `engine`, `error`,
  `event`, `ids`, `page`, `script` and `url`, and no box tree.
- There is no image type, no display list, no paint and no raster.
- There is no reftest runner. The WPT runner needs WebDriver, and Zip has no
  WebDriver harness.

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
| `RgbaImage` | `zip-engine/src/render/image.rs` | Width, height and RGBA8 bytes, with `fill` |
| Block layout | `zip-engine/src/layout/` | Box tree for the slice, in viewport coordinates |
| Paint | `zip-engine/src/render/paint.rs` | White canvas, then each box background |
| `Page::render` | `zip-engine/src/page.rs` | Returns `Option<RgbaImage>` for the current viewport |
| Runner | `tests/tools/wpt-reftest/` | Discover cases, render both pages, compare, write results |
| Expectations | `tests/zip-expectations/wpt.reftest.expectations` | One `skip` or `fail` line per file |

Rules that hold:

- Layout types stay private to the engine. Only pixels leave the engine.
- No new brick. §4 says a brick needs no page, no layout and no window, and
  paint needs layout. Paint and layout stay in the engine.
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
  gap is readable. Today the runner writes `no-render`, or `no-reference` when
  the reference file does not exist. `script`, `text` and `image` arrive with
  the render step.
- Comparison: same size first, then a per-channel difference of at most 3.
  A `fuzzy` annotation replaces that limit for its case. A `mismatch` case
  passes when the images differ.
- The runner exits `0` when it finished, even with failures. Failures are data.
- It writes the `zip-conformance` results format, with the pinned revision.

## Work order

1. **Runner skeleton. Done.** It discovers the cases and writes one `skip`
   line per file with reason `no-render`. The expectation file is generated
   from that run. Nothing renders yet and the comparison is green.
2. **`RgbaImage` and a white canvas. Done.** `Page::render` fills white at the
   viewport size. Every case still skips, because equal blank images would be a
   false pass: a `match` case needs its two pages to render their own
   background.
3. **Block layout.** The viewport becomes one block box with the default body
   margins and the declared width and height.
4. **Background paint.** The cascade value of `background-color` fills the
   content and padding rectangle.
5. **First passing case.** Choose the smallest file of the filtered run that
   uses only `div` blocks, `px` lengths and no text. Remove its line from the
   expectation file. The run must show that pass and no unexpected failure.
6. **Widen.** Add `padding`, then a solid `border`, then `color` with text once
   fonts are deterministic. Each step starts by rendering a case that fails.

## Counts

- Scope: the reftest case files of the pinned checkout, 18,990 under `css/` at
  the pin.
- Completion: passing reftest files divided by all reftest files. Do not use
  the 78,097 WPT test file number: that number pairs with the parser cases.
  The row in `docs/conformance-status.md` says which scope it uses.
- The first run records every discovered file as a skip, so the table starts at
  0% with a stated reason, as §16 requires.

## Risks

- **A reftest compares the engine to itself.** Two pages with the same wrong
  color pass. Keep the `mismatch` cases and check a few colors by hand against
  the CSS Color cases that already exist.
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
