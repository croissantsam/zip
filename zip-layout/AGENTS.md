# zip-layout

## Responsibility

Turns a parsed document and a viewport into block boxes: the `body` box and the
boxes of its block children, in viewport coordinates. It reads `width`,
`height`, the four `margin-*` and the four `padding-*` from the `<style>`
sheets of the document, plus `display` to decide which child is a block.

It produces geometry only. It never writes pixels, never reads a window and
never touches a script.

## Public API

- `layout_page(document, viewport) -> Layout`: one layout pass for one viewport.
- `Layout`: `body()` and `children()`, painted in that order.
- `BlockBox`: `x`, `y`, `width`, `height` and the optional `background`.
- `BODY_MARGIN`: the 8 pixel default margin of the body, in CSS pixels.

## Invariants

- Coordinates are viewport CSS pixels, with the origin at the top left.
- The box is the border box: content plus padding. There are no borders yet.
- A declared pixel length wins. Otherwise the body keeps an 8px margin and the
  width the viewport leaves; a child keeps no margin and the width its parent
  leaves.
- A `div` is a block child, and any other element needs `display: block`,
  because `zip-style` has no user agent stylesheet.
- A zero margin counts as undeclared: `zip-style` cannot tell it from the
  initial `0px`.
- A body or child with `height: auto` has a content height of zero until inline
  content exists.
- Children stack from the top of the body content box; margins do not collapse.
- This crate is part of the engine, not a brick: the reftests test it through
  the painter, not alone.

## Dependencies

`zip-base` for `ViewportSize`, `zip-dom` for the document, `zip-style` for the
computed styles. Never add `zip-engine`: the dependency goes the other way.

## Files

| Path | Role |
|---|---|
| `src/lib.rs` | Boxes, the layout pass and the style reads |
| `src/color.rs` | Reads `#rgb`, `#rrggbb`, `transparent` and five named colors |

## Commands

```sh
cargo fmt -p zip-layout -- --check
cargo clippy -p zip-layout --all-targets -- -D warnings
cargo run -p zip-wpt-reftest -- --filter css/css-backgrounds \
  --out target/wpt.reftest.results
```

There is no unit test. The reftests are the test: a layout change shows in the
pass and fail counts of a filtered run, and `--chromium` checks the geometry
against a real browser.
