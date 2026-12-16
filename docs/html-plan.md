# The HTML work plan

This plan continues the HTML work with one person, one step at a time, without
agents. Each step changes one behavior, runs the cases that cover it, and
updates the record. The rules of [`07-testing.md`](07-testing.md) (§16) apply:
the suite is the test, no case is edited, and the numbers come from a run.

## Where HTML stands

Taken from `tests/zip-expectations/wpt.html.expectations`,
`wpt.domparsing.expectations` and `wpt.expectations` on 2026-12-16, at pin
`3d7a5a5`. Re-run before you trust a number.

- The parser brick `third-party/html5lib-parser` passes 1,959 of 1,973 html5lib
  cases in its own `cargo test`. The 14 `#script-on` cases are skipped there
  because the brick has no JavaScript engine. The host runner
  `zip-wpt-html-parser` runs those 14 through V8 and passes all 1,973. The
  parser suite is closed and stays green.
- The `html/` harness has 3,667 failing files with 18,293 failed or timed-out
  checks (15,283 failed, 3,010 timed out). 5,952 files skip because they need
  HTTPS, a worker, a variant harness or are not testharness cases.
- The `domparsing/` harness fails 12 files. The stream API holds 1,545 of its
  remaining checks.
- `third-party/dom-tree` has uncommitted changes for the CDATA node kind
  (`src/document.rs`, `src/node.rs`). Settle those before measuring.

The largest failing groups are below. Each line gives the group size in files
and failed or timed-out checks, and the crate that owns the fix.

| Group | Files | Failed + timeout | Owner |
|---|---:|---:|---|
| `img` source selection leftovers (`2d` sizes, resize) | 11 | 102 | `zip-js`, `zip-layout` |
| `<template for>` and HTML partial updates | 63 | 581 | `zip-dom`, `zip-js`, `zip-engine` |
| `syntax/parsing` leftovers and fragments | 42 | 135 | `html5lib-parser`, `zip-dom` |
| `forms/the-input-element` | 65 | 529 | `zip-js`, `zip-style` |
| `customizable-select` and `selectedcontent` | 88 | 297 | `zip-dom`, `zip-js` |
| `interaction/focus/focusgroup` | 133 | 459 | `zip-js`, `zip-style` |
| `interactive-elements/the-dialog-element` | 84 | 411 | `zip-js`, `zip-layout` |
| `document-metadata` (`meta`, `link`, `style`, `title`, `base`) | 80 | 287 | `zip-dom`, `zip-engine` |
| `dom/documents/dom-tree-accessors` | 35 | 144 | `zip-js` |
| `webappapis/dynamic-markup-insertion` | 134 | 253 | `zip-engine`, `zip-dom` |
| `semantics/scripting-1/the-script-element` | 164 | 505 | `zip-js`, `zip-engine` |
| `semantics/popovers` | 90 | 3,895 | `zip-js`, `zip-style`, `zip-layout` |
| `canvas/` and `canvas/offscreen` | 326 | 2,030 | `zip-js`, paint |

The canvas, popovers, media and navigation groups need a subsystem of their
own. The first eleven groups can be worked in the engine as it stands.

## Step 0: agree the baseline

Do this before any change.

1. Commit or finish the uncommitted work in `third-party/dom-tree`. Push it in
   the brick repository so the engine pin is clean.
2. Run the parser cases and the `html/` and `domparsing/` harnesses, and
   compare all three with their expectation files. Take every number from that
   run.
3. If a table row differs from the run, fix the row and the expectation entry
   in the same change, as [`conformance-status.md`](conformance-status.md)
   says.

```sh
cd third-party/dom-tree
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test

cd ../..
cargo run -p zip-wpt-html-parser -- --out target/wpt.results
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.expectations \
  --results target/wpt.results --complete
cargo run -p zip-wpt-harness -- html --out target/wpt.html.results --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.html.expectations \
  --results target/wpt.html.results --complete
cargo run -p zip-wpt-harness -- domparsing --out target/wpt.domparsing.results --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.domparsing.expectations \
  --results target/wpt.domparsing.results --complete
```

## Step 1: large blocks with no new subsystem

Each item fixes one cause and can turn whole files green. Work from the top.

1. **Image source selection (done 2026-12-16).** The `srcset` and `sizes`
   parsers, the candidate list, source selection and the `currentSrc` getter
   are in `zip-js` (`src/image_source.js`). The passing files include
   `parse-a-srcset-attribute`, `parse-a-sizes-attribute-*`, `update-the-source-set`,
   `select-an-image-source`, the `sizes-auto-*` files and `fail-to-resolve`.
   Remaining: 2D sizes (`sizes-2d.tentative`, `sizes-auto-2d.tentative`),
   `ResizeObserver` removals (`sizes-auto-resize-observer-removes-auto`), the
   zoom/cache optional selection files, and `image-maps`, which needs
   `document.elementFromPoint`.
2. **`<template for>` and HTML partial updates.** `template-for` loses 535
   checks in 62 files, and `reflect-html-for.html` 38. The cases assert the
   `<?start>` and `<?end>` processing instructions, patch targets, the
   `contentmethod` attribute, `shadowrootmode` inside a patch, and the rule
   that a script in a patch runs only when `runScripts` allows it. Implement
   the processing instruction markers in the tokenizer and tree builder first
   (brick change, suite first), then the patch engine in `zip-dom` and
   `zip-js`.
3. **Parser and syntax leftovers.** `syntax/parsing` and
   `parsing-html-fragments` lose 130 checks and 5 timeouts in 42 files. Start
   with the adoption agency
   remove and reparenting cycles, foster parenting into a template or a
   document that has an element child, `doctype-system-identifier-distinction`,
   text node coalescing, and the `clearing-the-stack-back-to-a-given-context`
   template cases. Then add the 1,024-byte encoding prescan in `zip-net` and
   `zip-dom` for `the-input-byte-stream-*`, and the tokenizer modes of
   `parsing-html-fragments`. A parser case change goes in the brick, suite
   first, and is committed in the brick repository.
4. **`customizable-select` and `selectedcontent`.** The group loses 273 checks
   in 88 files, and many files lose one check. The contents of `selectedcontent`
   must follow the selected option synchronously on selection, option removal,
   parser adoption and `selectedcontentelement` attribute changes. Scripts
   cloned into `selectedcontent` must not run. The group depends on the
   `html5lib-parser` select rules staying green.
5. **`domparsing` stream API.** `streamAppendHTML` and
   `streamReplaceWithHTML` with the sanitizer hold 1,545 checks. Then fix the
   replacement of `innerHTML` in an XML document that has started, and
   `createContextualFragment` and `XMLSerializer-serializeToString`.
6. **Handler content attributes and custom elements.** An `onclick` set through
   `setAttribute` installs no listener, and `HTMLElement` is not constructible,
   so custom elements do not upgrade. This clears checks across many files of
   `html/dom` and `semantics`.

## Step 2: forms and interactive elements

1. `the-input-element` (65 failing files, 529 failed or timed-out checks):
   `color.window.js` loses
   182, `type-change-state.html` 86, `files.html` 23, `clone.html` 19,
   `checkbox-defaultIndeterminate` 18, plus the `pattern_attribute`,
   `input-list`, `defaultValue` and radio focus files. Fix value sanitization,
   the state transitions and file input once, then the smaller files.
2. Form submission encoders: `multipart/formdata`, `text-plain` and
   `urlencoded2` lose 62 checks each, and `form-autocomplete` 67.
3. `the-select-element` beyond `selectedcontent`, the `option-text-spaces`
   file (49), and `the-meter-element` (44).
4. `the-dialog-element` (235 failed, 176 timed out) and the button element
   activation files. The dialog cases need focus and the top layer; take the
   `.show()`/`.showModal()` state and close behavior before geometry.

## Step 3: documents, metadata and focus

1. `html/dom/documents/dom-tree-accessors` (144 checks), the `innerText` and
   `outerText` files (79 + 12), the `dir` global attributes (about 100), and
   `aria-element-reflection` (22).
2. `document-metadata` (287 failed or timed-out checks): `link` loses 94,
   `meta` 30 failed and 89 timed out, `style` 26 + 18, `title` 24 and `base`
   5. Most are attribute reflection, resource links and `load` events.
3. Focus: `focusgroup` (133 files, 454 failed), `focusreset` (52), sequential
   focus navigation and `tabindex` (about 57), autofocus and the focus
   processing model. These need a focusable element order over `zip-style`.
4. `semantics/links` (57 timed out, 12 failed) and the URLs under
   `infrastructure/urls` (154 failed, 43 timed out).

## Step 4: scripts and markup insertion

1. `the-script-element` (164 files, 505 failed or timed-out checks): the
   `json`, `text` and `css` module cases hold 256 failed checks, the module
   directory 61, and `execution-timing` 75 in 77 files.
   Take classic inline scripts, `type`/`language`, ordering and the
   `onload`/`onerror` sequence first. Modules, import maps and `nomodule` come
   after the module loader exists.
2. `webappapis/dynamic-markup-insertion`: `document.write` (86 files),
   `document.open`/`closing-the-input-stream` (42), and the `parseHTMLUnsafe`
   and `setHTMLUnsafe` cases. The parser already runs its scripts through the
   host hook; the work is the document stream and its navigation side effects.
3. `webappapis/scripting/processing-model-2` and the microtask ordering cases.

## Step 5: not in this plan

These need a subsystem of their own and wait for it:

- `canvas/` (about 1,676 failed or timed-out checks).
- `semantics/popovers/` (90 files, 3,895 checks).
- `semantics/embedded-content/media-elements` (track 142 files), image
  decoding and network loading of images.
- `html/syntax/speculative-parsing`, which needs a preload scanner and the
  network.
- `browsers/browsing-the-web/` and `browsers/history/` (about 360 files),
  which need navigation history.
- `editing/dnd`, workers, and `rendering/`: layout has its own plan, in
  [`first-paint-plan.md`](first-paint-plan.md).
- `webappapis/structured-clone` (77 failed) and the cross-origin isolation
  areas wait for the serialization and origin subsystems.
- The 5,814 skipped files need HTTPS, a worker runtime or a variant harness.
  They are records, not work.

## The rhythm of one step, without agents

1. Pick one failing file from `tests/zip-expectations/wpt.html.expectations`.
   Prefer one where a single cause unlocks other files in the same group. The
   line gives its failed and timed-out counts.
2. Reproduce it alone:

   ```sh
   cargo run -p zip-wpt-harness -- html --filter <path-part> \
     --out target/wpt.one.results --details --failures
   ```

3. Read the first failure. It names the missing API, the throwing script or the
   wrong tree.
4. Fix the cause in the crate that owns it. A parser case change goes in
   `third-party/html5lib-parser`, suite first, and is committed in the brick.
   A brick change in `dom-tree` follows the same rule.
5. Run the filtered file again. Then run the whole area, then compare with the
   expectation file.
6. Write the record in the same change: remove the entries that now pass and
   update the two tables of [`conformance-status.md`](conformance-status.md)
   from the run. No other page holds a number.
7. Run the workspace checks: `cargo fmt --all -- --check`,
   `cargo clippy --workspace --all-targets -- -D warnings`,
   `cargo test --workspace`, and the checks of any brick touched.
8. Commit with one short message that says why.
