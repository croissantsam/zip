# The HTML work plan

This plan continues the HTML work with one person, one step at a time, without
agents. Each step changes one behavior, runs the cases that cover it, and
updates the record. The rules of [`07-testing.md`](07-testing.md) (§16) apply:
the suite is the test, no case is edited, and the numbers come from a run.

## Where HTML stands

Taken from `tests/zip-expectations/wpt.html.expectations` and
`wpt.domparsing.expectations` on 2026-12-16, at pin `3d7a5a5`. Re-run before
you trust a number.

- The parser brick `third-party/html5lib-parser` passes all 1,973 html5lib
  cases through `zip-wpt-html-parser`. Keep that suite green.
- The image source selection step is done: `srcset`, `sizes`, `sizes="auto"`,
  candidate selection and `currentSrc` pass their main files. The small
  leftovers are listed in "Small leftovers" at the end.
- The `html/` harness has 3,667 failing files with 18,293 failed or timed-out
  checks (15,283 failed, 3,010 timed out). 5,952 files skip because they need
  HTTPS, a worker, a variant harness or are not testharness cases.
- In the test-file record, `html/` outside the parser has 3,213 passing
  files, 3,658 failing, 2,078 skipped and 5,736 remaining out of 8,949.
- The `domparsing/` harness fails 10 files. The stream API holds most of its
  remaining checks.

The largest failing groups are below. Each line gives the group size in files
and failed or timed-out checks, and the crate that owns the fix.

| Group | Files | Failed + timeout | Owner |
|---|---:|---:|---|
| `semantics/popovers` | 90 | 3,895 | `zip-js`, `zip-style`, `zip-layout` |
| `canvas/` and `canvas/offscreen` | 331 | 2,035 | `zip-js`, paint |
| `rendering/` (replaced and non-replaced) | 117 | 983 | `zip-layout`, `zip-style` |
| `forms` outside `input` and `select` | 150 | 868 | `zip-js`, `zip-dom` |
| `interaction/focus` (with `focusgroup`) | 189 | 658 | `zip-js`, `zip-style` |
| `<template for>` and partial updates | 65 | 560 | `zip-dom`, `zip-js`, `zip-engine` |
| `forms/the-input-element` | 65 | 529 | `zip-js`, `zip-style` |
| `semantics/scripting-1/the-script-element` | 185 | 527 | `zip-js`, `zip-engine` |
| `semantics/the-button-element` | 34 | 447 | `zip-js`, `zip-layout` |
| `interactive-elements/the-dialog-element` | 84 | 411 | `zip-js`, `zip-layout` |
| `customizable-select` and `selectedcontent` | 101 | 337 | `zip-dom`, `zip-js` |
| `semantics/document-metadata` | 89 | 299 | `zip-dom`, `zip-engine` |
| `syntax/parsing` leftovers and fragments | 43 | 261 | `html5lib-parser`, `zip-dom` |
| `webappapis/dynamic-markup-insertion` | 134 | 230 | `zip-engine`, `zip-dom` |
| `innerText`/`outerText` and `dir` attributes | 28 | 218 | `zip-dom`, `zip-js` |
| `semantics/permission-element` | 50 | 217 | `zip-js`, new API |
| `infrastructure/urls` | 11 | 193 | `zip-net`, `zip-js` |
| `the-select-element` outside `customizable-select` | 47 | 156 | `zip-js`, `zip-dom` |
| `semantics/interestfor` | 35 | 141 | `zip-js`, `zip-dom` |
| `dom/documents/dom-tree-accessors` | 34 | 133 | `zip-js` |
| `semantics/links` | 31 | 65 | `zip-engine`, `zip-net` |

The workable groups are taken in the steps below. Groups that need a new
subsystem wait and are listed at the end.

## Step 1: `<template for>` and HTML partial updates

65 files, 560 failed or timed-out checks. `template-for-multiple-cases.html`
holds 373 of them.

1. Implement the `<?start>` and `<?end>` processing instruction markers in
   `html5lib-parser`, suite first, and commit the change in the brick.
2. Carry the markers through `dom-tree`, then implement the patch engine in
   `zip-dom` and `zip-js`: patch targets, the `contentmethod` attribute, a
   `shadowrootmode` inside a patch, and the rule that a script in a patch
   runs only when `runScripts` allows it.
3. Cover `reflect-html-for.html` and the mutation observer cases after the
   basic patch path works.

## Step 2: parser and syntax leftovers

43 files, 261 failed or timed-out checks.

1. Start with `template-owner-document.html` (126 checks). It is mostly a
   `dom-tree` template owner-document bug, not a tokenizer bug.
2. Then fix the `clearing-the-stack-back-to-a-given-context` template cases
   (39 checks), `parser-text-node-coalescing-and-mutations.html` (23),
   `adoption-agency-remove-steps.html` (7), and foster parenting into a
   template or a document with an element child.
3. Add the 1,024-byte encoding prescan in `zip-net` and `zip-dom` for
   `the-input-byte-stream-*`, then the tokenizer modes of
   `parsing-html-fragments` (8 checks in `tokenizer-modes-001.html`).

## Step 3: forms

Do the input element first, then the encoders, then select.

1. **`the-input-element`, 65 files, 529 checks.** Start with `color.window.js`
   (182), `type-change-state.html` (86), `image-width-height.html` (29),
   `files.html` (23), `input-type-change-submit.html` (20), and `clone.html`
   (19). Fix value sanitization and state transitions once, then the small
   files.
2. **Form submission encoders, 6 files, 257 checks.** `form-autocomplete.html`
   (67), `multipart-formdata`, `text-plain` and `urlencoded2` (62 each).
3. **`customizable-select` and `selectedcontent`, 101 files, 337 checks.**
   `option-selectedness-wrapper.html` (32) first. `selectedcontent` must
   follow the selected option on selection, option removal, parser adoption
   and attribute changes. Scripts cloned into `selectedcontent` must not run.
4. **`the-select-element` rest, 47 files, 156 checks,** then
   `the-meter-element` and the smaller form elements.

## Step 4: focus, dialog and button

1. **Focus, 189 files, 658 checks.** `focusgroup` (133 files, 459 checks)
   first, then `focusreset` and sequential focus navigation with `tabindex`.
   These need a focusable element order over `zip-style` and autofocus.
2. **`the-dialog-element`, 84 files, 411 checks.** Start with
   `dialog-requestclose.html` (75), `dialog-focus-shadow.html` (50) and the
   `closedby` files (40, 30 and 27 checks). Implement the open/close state,
   `requestclose` and `closedby` before geometry. The top layer and focus
   behavior come next; `centering.html` (23) waits for layout.
3. **`the-button-element`, 34 files, 447 checks.** The activation and
   `command`/`commandfor` behavior can reuse the popover and dialog state.

## Step 5: documents, metadata and attributes

1. **`dom-tree-accessors`, 34 files, 133 checks.** Named properties on
   `document`, `Document.body` and the named-item rules.
2. **`innerText`/`outerText` and global attributes, 28 files, 218 checks.**
   `innertext-with-white-spaces.html` (79), the `dir` auto-direction files
   (41 + 22 + 21 + 17), `getter.html` (12), and `aria-element-reflection`.
3. **`document-metadata`, 89 files, 299 checks.** The `meta http-equiv=refresh`
   parsing file (85), the three `link-style-error` files (50), then `title`
   (22), `base` and `style`.
4. **`semantics/links` (31 files, 65 checks) and `infrastructure/urls` (11
   files, 193 checks).** Fix URL parsing and base URL updates in `zip-net` and
   `zip-js` before the link navigation cases.

## Step 6: scripts, events and markup insertion

1. **Handler content attributes and custom elements.** An `onclick` set
   through `setAttribute` must install a listener, and `HTMLElement` must be
   constructible so custom elements upgrade. This clears checks across many
   files in `html/dom` and `semantics`.
2. **`the-script-element`, 185 files, 527 checks.** Take classic inline
   scripts, `type`/`language`, ordering and the `onload`/`onerror` sequence
   first. Modules, import maps and `nomodule` wait for the module loader.
3. **`dynamic-markup-insertion`, 134 files, 230 checks.** `document.write`
   (86 files), `document.open` and closing the input stream (42 files), then
   `parseHTMLUnsafe` and `setHTMLUnsafe`. The work is the document stream and
   its navigation side effects.
4. **`webappapis/scripting`**, 102 files, 238 checks. Unhandled promise
   rejections, job-queue ordering and event handler browsing-context cases.

## Step 7: small leftovers from the image step

These are small and wait until the larger steps are done:

- 2D `sizes` files: `sizes-2d.tentative.html` and
  `sizes-auto-2d.tentative.html`.
- `ResizeObserver` removal of `sizes="auto"`:
  `sizes-auto-resize-observer-removes-auto.html`.
- The zoom and cache optional selection files.
- `image-maps`, which needs `document.elementFromPoint`.

## Step 8: not in this plan

These need a subsystem of their own and wait for it:

- `canvas/` (331 files, 2,035 checks).
- `semantics/popovers` (90 files, 3,895 checks).
- `semantics/embedded-content/media-elements` (track), image decoding and
  network loading of images.
- `semantics/permission-element` and `semantics/interestfor`.
- `html/syntax/speculative-parsing`, which needs a preload scanner and the
  network.
- `browsers/browsing-the-web` and `browsers/history`, which need navigation
  history.
- `editing/dnd`, workers, and `rendering/`: layout has its own plan, in
  [`first-paint-plan.md`](first-paint-plan.md).
- `webappapis/structured-clone` and cross-origin isolation, which wait for
  serialization and origin subsystems.
- The skipped files need HTTPS, a worker runtime or a variant harness. They
  are records, not work.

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
