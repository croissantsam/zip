# zip-layout

## Responsibility

Turns a parsed document and a viewport into block boxes: the `body` box and the
boxes of its block children, in viewport coordinates. It reads `width`,
`height`, the four `margin-*` and the four `padding-*` from the `<style>` sheets
of the document, plus `display` to decide which child is a block, and
`border-style`, `border-radius`, `background-color` and `background-image` for
what the painter draws.

It produces geometry only. It never writes pixels, never reads a window and
never touches a script.

## Public API

- `layout_page(document, viewport) -> Layout`: one layout pass for one viewport.
- `Layout`: `root()`, `body()` and `children()`, painted in that order.
  `root()` is the `html` box; CSS paints its background on the canvas, and the
  body background reaches the canvas only when the root has none.
- `BlockBox`: `x`, `y`, `width`, `height` and the optional `background`.
- `BODY_MARGIN`: the 8 pixel default margin of the body, in CSS pixels.

## Invariants

- Coordinates are viewport CSS pixels, with the origin at the top left.
- The box is the border box: content plus padding plus the border. A uniform
  border is read from `border-width`, `border-style` and `border-color`, and
  exists only when the style is not `none` and the width is positive. When the
  four sides differ, the top side wins.
- A length is a pixel value, a percentage or `auto`. A percentage of a width,
  of a margin or of a padding resolves against the width of the containing block
  content box; a percentage of a height resolves against the height of that box,
  which must be definite, and against the viewport on the root. A declared length
  wins. Otherwise the body keeps an 8px margin and the width the viewport leaves,
  and a child keeps no margin and the width its parent leaves.
- `auto` on a horizontal margin centres a box of declared width in its containing
  block, with half of the free space on each side and no negative margin. `auto`
  on a vertical margin counts as zero, and so does `auto` on a margin of a box
  whose width is also `auto` and fills its containing block.
- `border-style` reaches `BlockBox::border_style` as `Solid`, `Dashed` or
  `Dotted`. A style the painter does not draw, such as `double` or `inset`,
  becomes `Solid`. `border-radius` reaches `BlockBox::border_radius` as one
  uniform radius in pixels, bounded to half of the smaller side. A percentage
  radius stays square for now.
- `background-color` reads a hex triplet or pair with or without alpha, `rgb()`,
  `rgba()`, `hsl()`, `hsla()`, the 148 named colors and `transparent`.
  `background-image` reads a `linear-gradient` with its direction and its stops.
  A form the reader does not know paints nothing, never a wrong color.
- A `div` is a block child, and any other element needs `display: block`,
  because `zip-style` has no user agent stylesheet.
- A zero margin counts as undeclared: `zip-style` cannot tell it from the
  initial `0px`.
- A body or block child with `height: auto` takes the used height of its
  children, margins included. Inline content is not laid out, so it adds
  nothing.
- Children stack inside the content box of their parent, at any depth, and a
  parent box comes before its descendants in `children()`, so that order is a
  paint order.
- Adjacent sibling margins collapse to the larger value, and so do the top
  margin of a parent and of its first child when the parent has no border and
  no top padding. The bottom margin of the last child does not collapse yet.
- This crate is part of the engine, not a brick: the reftests test it through
  the painter, not alone.

## Dependencies

`zip-base` for `ViewportSize`, `zip-dom` for the document, `zip-style` for the
computed styles. Never add `zip-engine`: the dependency goes the other way.

## Files

| Path | Role |
|---|---|
| `src/lib.rs` | Boxes, the layout pass and the style reads |
| `src/color.rs` | Reads a color in every CSS form, and a `linear-gradient` |

## Commands

```sh
cargo fmt -p zip-layout -- --check
cargo clippy -p zip-layout --all-targets -- -D warnings
cargo run -p zip-wpt-reftest -- --filter css/css-backgrounds \
  --out target/wpt.reftest.results
```

There is no unit test. The reftests are the test: a layout change shows in the
pass and fail counts of a filtered run, and `--chromium` checks the geometry
against a real browser. The pixel comparator also runs in CI through
`zip-wpt-reftest`.
