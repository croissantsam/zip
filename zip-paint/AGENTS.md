# zip-paint

## Responsibility

The canvas and the painter. It turns the block boxes of `zip-layout` into the
pixels of an 8-bit sRGB image. It knows no document, no cascade and no page, so
one geometry produces the same pixels in any host.

## Public API

- `paint(layout, viewport) -> Option<RgbaImage>`: paints one laid-out page into
  a new canvas.
- `RgbaImage`: the canvas. Four bytes per pixel, row-major, red, green, blue,
  alpha; the first row is the top of the page.

## Invariants

- The canvas starts white.
- The background of the root box covers the whole canvas. The body background
  reaches the canvas only when the root box has none, which is what CSS
  propagates, and a body that painted the canvas does not paint its background
  a second time. A transparent color paints nothing.
- Each block box paints its background over its border box, then its border
  frame inside that box, on the four sides, in `border_width` pixels. A box with
  a zero side, or no border color, paints no border.
- A translucent color blends source over the pixels below, in 8-bit sRGB, with
  one rounding per channel. An opaque color copies its bytes.
- A rectangle is clipped to the image, so a negative origin or a size past the
  edge paints only the part inside it.
- The viewport is the image size. A zero side, or a buffer that does not fit in
  memory, returns `None`.
- Every border paints solid. `Dashed`, `Dotted`, `border_radius` and a gradient
  are read by `zip-layout` but not painted yet, and text and images are not
  painted.

## Dependencies

`zip-base` for `ViewportSize` and `zip-layout` for `Layout` and `BlockBox`.
Never depend on `zip-dom`, `zip-engine`, `zip-ffi` or shell code: the painter
never reaches a document.

## Tests: level 3 only

```sh
cargo fmt --check
cargo clippy -p zip-paint --all-targets -- -D warnings
```

`zip-wpt-reftest` compares the pixels of a reference page with the paint of the
same page, so it is the suite of a paint change. This crate holds no test of its
own; `docs/conformance-status.md` records what runs.
