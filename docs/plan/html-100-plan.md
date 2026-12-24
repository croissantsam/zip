# HTML 100 % plan

This plan continues the HTML work to the objective of 100 %. It replaces the
"Objectif 100 %" section of [`html-plan.md`](html-plan.md) as the roadmap; the
batch rhythm, triage method and workstream details of that page still apply.
The rules of [`07-testing.md`](../07-testing.md) (§16) apply: the suite is the
test, no upstream case is edited, and every number comes from a run.

## Goal and definition of done

The goal is the `html/` row of [`conformance/README.md`](../conformance/README.md):

- No in-scope file is `fail`, and no file is `Not run`.
- Every remaining `skip` is either a manual test (a person must click, type or
  press a key) or an explicitly named missing runner capability that has its
  own work item in this plan. A skip is never counted as a pass.
- The parser brick `third-party/html5lib-parser` keeps all 1,973 html5lib cases
  green in its own `cargo test`.
- Every expectation line that stays carries a reason and an owner.
- The counts in `docs/conformance/html.md` and `docs/conformance/README.md`
  come from the last full `html` run.

## Where HTML stands

From the record of 2026-12-23 and the full run of 2026-12-22 at pin `3d7a5a5`
(`docs/conformance/html.md`):

- 8,949 in-scope files: **3,714 pass (41.5 %), 3,269 fail, 1,966 skip**.
- Remaining: **5,235 files = 15.3 % of all remaining WPT files**.
- The parser cases (`html/syntax/parsing/resources/*.dat`) pass outside the
  test-file score.

By root subfolder (`fail` / `skip` from the run):

| Subfolder | Fail | Skip | Main blocker |
|---|---:|---:|---|
| `semantics/` | 1,381 | 876 | select, iframe/img/script, dialog, permission-element |
| `webappapis/` | 185 | 28 | scripting, `document.write`, input stream, events |
| `syntax/` | 177 | 45 | speculative parsing, xhtml syntax |
| `interaction/` | 153 | 10 | focusgroup, autofocus, focus order |
| `editing/` | 136 | 825 | dnd, contenteditable, editing geometry |
| `rendering/` | 114 | 393 | layout and paint |
| `browsers/` | 446 | 285 | navigation, history, popups, frames |
| `canvas/` | 402 | 631 | 2D context, OffscreenCanvas and workers, manual cases |
| `dom/` | 93 | 140 | render-blocking, partial updates, global attributes |
| `cross-origin-opener-policy/` | 112 | 0 | cross-origin policies and reporting |
| `cross-origin-embedder-policy/` | 46 | 2 | cross-origin policies and reporting |
| `document-isolation-policy/` | 32 | 0 | cross-origin policies and reporting |
| `user-activation/` | 52 | 0 | activation timing with input |
| `infrastructure/` | 42 | 3 | structured data, encoding |
| `the-xhtml-syntax/` | 13 | 3 | XML entry points |
| `capability-delegation/`, `obsolete/`, `links/`, `meta/` | 17 | 12 | new APIs at the pin |

The largest single cause groups in the current expectation file: media-elements
295 fail lines, canvas manual draw-element-image 172, script element 218,
customizable select 85 fail + 96 skip, speculative parsing 124, navigating
across documents 44 (plus 40 in `replace-before-load`), iframe 79, img 56,
popovers 73, render-blocking 55, focusgroup 108. The 96 manual files are
skipped with the reason `manual test: needs a user`; they stay skips.

Work that is already in and must not regress: form-control core and partial
updates (`setHTML`, `appendHTML`, ...), image source selection, the
`testdriver` click and key bridge, Fullscreen API basics, and the resource
loader in `zip-js/src/connection/`.

## Strategy

1. **One cause per batch.** A batch picks 3 to 5 files that fail for the same
   reason, reproduces them with `--filter`, fixes the cause in the owning crate,
   and reruns the filter. A full `html` run happens once per 3 to 5 batches,
   not per fix.
2. **Fix the shared blocker before the directory.** `testdriver` and the
   script/document lifecycle unlock files in every other wave, so they run
   first and in parallel.
3. **Runner capabilities are work too.** A skip that waits for a runner (worker,
   reftest paint, variant harness, second origin) gets a runner step, not a
   code fix in the engine. Audit the skip lines first.
4. **No subsystem is hidden behind a file count.** A directory that needs a
   new subsystem (media, canvas, cross-origin browsing contexts) is a named
   wave with its own plan and gates, never a fail line without a reason.
5. **Keep the two fast suites green** (`url/` and html5lib) before each commit.

## Wave 0: skip triage (1 day)

Classify every in-scope `skip` line of `wpt.html.expectations` into:

- **manual**: a person is needed; keep the skip, per rule.
- **runner**: worker, module-only loading, reftest link, variant harness,
  second origin, HTTPS/port capability.
- **support**: an in-scope file that is not a test; fix the scope filter or the
  expectation, not the engine.

Write the counts into a table in this page. Each `runner` group becomes a work
item in Wave 8 (workers and reftests). This turns the 1,966 skips from a
number into a checklist.

Gate: no skip line is unclassified.

## Wave 1: testdriver bridge (parallel with Waves 2 and 3)

527 failing files call `testdriver`, one in five of the remaining files. The
bridge in `tests/tools/wpt-harness` already runs `click`, `send_keys` and some
keyboard and pointer events. It must cover the WebDriver action model:

- `pointerAction`, `actionSequence` with several sources (mouse, pen, touch,
  keyboard), key down/up, pointer move/up/cancel, implicit release.
- Trusted event flags, `isPrimary`, pointer id and type, coordinate mapping
  against layout boxes and scroll, focus and activation order, pointer capture.
- `get_top_layer_elements`, `minimize_window`/window commands that a test needs,
  and `bidi` commands actually used by `html/` files.

Order by directory: `interaction/focus/focusgroup` (108 fail), `popovers` (73),
`user-activation` (52), `customizable-select` (51), `menu`, `interestfor`,
`editing/dnd`.

Gate: every failing file that names `testdriver` either passes or its new
failure no longer comes from the driver.

## Wave 2: forms, select and validation

Owner: `zip-js`, `zip-dom`, `zip-style`; `zip-layout` only where geometry is
observed.

1. **Select model**: option list through wrappers, selectedness fixup after
   insertion/removal/attribute change/parser adoption, `selectedOptions`,
   `selectedIndex`, `HTMLOptionsCollection`, named getter, dirtiness, reset,
   `label`/`text`/`value`. Start with `option-selectedness-wrapper.html` and
   `option-selectedness-script-mutation.html`.
2. **Customizable select and combobox** (`customizable-select` 85 + 96 skip,
   listbox, multiple popup, filterable): `appearance: base-select`, `showPicker`,
   open state, keyboard and pointer paths through Wave 1. Record files that
   observe paint or geometry against `first-paint-plan.md` with that reason.
3. **Input value modes**: sanitization and state transitions (clone/import
   state, `color`, `url`, `datetime-local`, type-change state, checkedness,
   radio groups, form owner, reset). Start with `clone.html` and
   `type-change-state.html`.
4. **Submission and validation**: data-set entry list and the three encoders,
   `SubmitEvent`, `submitter`, double-submit protection, constraint validity
   flags and messages, `pattern`/`maxlength` edge cases.
5. **State pseudo-classes**: `html/semantics/selectors` 26 files over the state
   built above (`:checked`, `:indeterminate`, `:valid`, `:invalid`, `:required`,
   `:placeholder-shown`, `:default`), split with `zip-style`.

Gate: `the-select-element` non-popup files pass; `the-input-element` files
without a picker pass; encoder files pass whole.

## Wave 3: elements, focus and document metadata

Owner: `zip-js`, `zip-dom`, `zip-style`, `zip-engine`.

1. **Focus**: `focusgroup` (108 fail) once Wave 1 delivers directional input,
   then autofocus (14), focus order, `focusreset`. One focusable-element order
   over `tabindex`, disabled, inert, hidden; geometry-dependent navigation waits
   for Wave 6.
2. **Dialog, details, menu, button commands**: open/close state machine,
   `show`/`showModal`/`close`/`requestclose`/`closedby`, `name` accordion,
   `command`/`commandfor` and the `command` event. Top-layer geometry and
   `centering.html` go to Wave 6 with a reason.
3. **Metadata and global attributes**: `dom-tree-accessors` named properties,
   `dir=auto`, `innerText` whitespace, `meta refresh` parsing, `title`, `base`,
   `link.relList` tokenization, `style` element surface. The fetch side of each
   element is Wave 4.
4. **Tables and links**: `HTMLTableElement` collections, `insertRow`/
   `deleteRow`, `cellIndex`, `tHead`/`tFoot`/`tBodies`; `download`, `ping` and
   link types.

Gate: dialog state files, details/summary and command files pass; the focus
files that need no box geometry pass.

## Wave 4: resource model, scripts and speculative parsing

Owner: `zip-js`, `zip-engine`, `zip-net`, `zip-paint`, and
`third-party/html5lib-parser` for the preload scanner.

1. **One document resource loader**: destination, referrer policy, credentials,
   CORS mode, error and completion callbacks, and a pending count that holds
   `window.load` until stylesheets, images and scripts settle. Extend the
   existing image loader and script hook; do not add a third path.
2. **Stylesheets and render blocking**: `the-link-element` 17, `the-style-element`
   12, `dom/render-blocking` 55, `document.styleSheets`, `blocking="render"`,
   parser-inserted vs script-inserted blocking.
3. **Scripts**: `the-script-element` 218 fail + 169 skip. Classic loads, MIME
   and `nosniff`, `crossorigin`, `async`/`defer` order, parser-blocking timing,
   `load`/`error`, execution timing (72), moving between documents (56),
   modules and import maps (32 + 97 skip).
4. **Speculative parsing** (124 fail): preload scanner in the parser brick
   behind a callback trait, host records discovered resources. Keep the brick's
   `cargo test` green and commit the brick change in its own repository.
5. **Images, frames, embedded content**: `the-img-element` 56 + 22 skip
   (`load` ordering, lazy loading against a viewport, `decode()`, natural
   dimensions from bytes in `zip-paint`), `the-iframe-element` 79 + 42 skip,
   `embed`, `object`, `area`, `srcdoc`/`src` replacement and `contentWindow`
   lifecycle.

Gate: `link-load-event.html` passes, `window.load` waits for pending sheets,
image eager loading passes, and the classic external-script files pass.

## Wave 5: scripting model and document lifecycle

Owner: `zip-js`, `zip-engine`.

- `webappapis/scripting` 185 fail: events, `processing-model-2`, unhandled
  promise rejections, event handler attributes and ordering.
- `webappapis/dynamic-markup-insertion`: `document.write` 44, opening the input
  stream 31, document stream and `document.open`/`write`/`close` job queue.
- `syntax/parsing` and `the-xhtml-syntax` 13: document assembly, XML entry
  points, encoding.
- `dom/partial-updates` 12: fragment and template cases.
- Custom element upgrade, scoped registries and flattened tree where a file
  needs them.

Gate: `document-write` files that use one document pass; the remaining
cross-document `open` files carry a Wave 7 reason.

## Wave 6: layout, paint and top layer

Owner: `zip-layout`, `zip-paint`, `zip-style`, `zip-js`; plan details in
[`first-paint-plan.md`](first-paint-plan.md).

- `rendering/` 114 fail + 393 skip: non-replaced elements (fieldset/legend 24,
  tables 12, lists, the page), replaced element attributes 17.
- Box geometry, `getBoundingClientRect`, hit testing, scroll, top layer and
  modal dialog geometry, popovers 73, sequential focus with visible boxes,
  editing geometry and `contenteditable`.

Gate: each `rendering/` directory either passes or has a fail line naming the
missing paint feature; dialog/popover files pass or name top layer.

## Wave 7: browsing contexts, history and cross-origin policies

Owner: `zip-engine`, `zip-js`, `zip-net`.

- `browsers/` 446 fail + 285 skip: navigating across documents 44, location 47,
  history 37, initial empty document 14, scroll to fragment 20, window
  open/close 27, browsing-context names 13, remote-context-helper tests 24,
  unloading, back/forward cache, origin-keyed agent clusters.
- Cross-origin suites: COOP 112, COEP 71, document-isolation-policy 44,
  anonymous-iframe 14, plus their reporting directories. This needs several
  origins served by the harness, per-document realms, history traversal,
  sandboxing and the policy report queue.
- `editing/dnd` 136 fail + 825 skip: drag-and-drop data model, events, selection
  and platform behaviour.

Gate: `browsers/` keeps only files that need WebDriver or a separate process,
each with a precise reason; COOP/COEP reporting files pass or name the missing
report type.

## Wave 8: canvas

Owner: `zip-paint`, `zip-js`, `zip-engine`.

1. **2D context** over `zip-paint`: state, paths, fill/stroke styles, text with
   system font metrics, `drawImage` (169 manual draw-element-image files need
   image decoding and drawing), compositing, shadows, filters, layers,
   `color-type`, `imageData`, `toDataURL`/`toBlob`. Start with the
   `canvas/element` files that need no worker and no system font.
2. **`OffscreenCanvas`**: after the worker runtime of Wave 9; `canvas/offscreen`
   is the largest skip block (2D context parity plus worker transfer).

Gate: `canvas/element` files without a worker pass; the remaining ones name
the missing paint or font feature.

## Wave 9: media

Owner: new media stack, with its own plan like [`webaudio-plan.md`](webaudio-plan.md).

`media-elements` 295 fail: track 142, loading the media resource 39,
interfaces 33, plus `video` 24 and `audio` 9. Needs a decoder, demuxer for the
codecs the suite serves, playback state machine and text tracks. This is the
largest single fail directory and does not block any other wave.

## Wave 10: workers, reftests and runners

Owner: `tests/tools/wpt-harness`, `zip-wpt-reftest`, `zip-engine`, `zip-js`.

- **Workers**: `.worker.js` files, module workers, `OffscreenCanvas` transfer,
  `SharedArrayBuffer` (structured data 21). Unblocks Wave 8's skip block and
  the module skips.
- **Reftests**: `html/` reftests stay skipped by the harness; add them to a
  reftest scope through `zip-wpt-reftest` or a paint-capable harness. Reftests
  run only in CI.
- **Variants and origins**: `.sub.*` variants and files that need a second
  origin, driven by the harness.

Gate: every skip line names a manual test or a runner capability that the plan
has an item for; no unclassified skips remain.

## Wave 11: new APIs at the pin

`permission-element` (install 16, geolocation-element 13, usermedia 13),
`interestfor`, `capability-delegation` 7, `obsolete` 7, `links` 2, `meta` 1.
Implement when the API is stable at the pin; otherwise record the gap in
[`conformance/gaps.md`](../conformance/gaps.md) with the pinned revision.

## Order and parallelism

```
Wave 0 (skip triage)
Wave 1 (testdriver)  ||  Wave 2 (forms)     [agents on disjoint files]
Wave 3 (elements)    ||  Wave 4 (resources) || Wave 5 (scripting)
Wave 6 (layout)      ||  Wave 7 (browsing contexts)
Wave 8 (canvas)      ||  Wave 9 (media)     || Wave 10 (workers/reftests)
Wave 11 (new APIs)
```

One integration session owns full runs, the expectation file and the
conformance pages. Each worker owns its files and its crates; no two workers
edit the same file.

## First ten batches

1. **D1**: `action_sequence` with mouse and keyboard sources in the harness,
   proven on one `focusgroup/tentative` file.
2. **D2**: pointer actions (move, down, up, cancel), capture and coordinates,
   proven on one `customizable-select` file.
3. **A1**: option list and selectedness fixup, `option-selectedness-wrapper` and
   `option-selectedness-script-mutation`.
4. **A2**: clone/import state and value modes in `the-input-element`.
5. **A3**: select state pseudo-classes in `zip-style`.
6. **B1**: dialog open/close/requestclose/closedby state machine.
7. **C1**: one document resource loader and `link-load-event.html`.
8. **C2**: `render-blocking` parser-inserted flags.
9. **C3**: preload scanner trait in `third-party/html5lib-parser` and one
   speculative-parsing file.
10. **E1**: `document.write` inside one document and `document-write` files.

For each batch: pick 3 to 5 files with one cause, run
`cargo run -p zip-wpt-harness -- html --filter <part> --out target/wpt.one.results --details --failures`,
fix the cause, rerun, then after the fourth or fifth batch run the whole area
once, compare with `--complete`, and update the expectation file and pages from
that run.

## Risks and limits

- **A full `html` run takes about 80 minutes.** Use filtered runs for every
  batch and one full run per batch group; use `--jobs` and the short limits
  for known timeouts.
- **Manual tests cannot pass.** The 96 manual files stay skips; reaching
  "100 %" means no fail and no unexplained skip, not counting a skip as a pass.
- **Out-of-scope work is large.** Media, canvas, workers and cross-origin
  browsing contexts are subsystems of their own; the plan names them so they
  do not hide behind directory counts.
- **Parser brick rule**: the parser change goes in
  `third-party/html5lib-parser`, suite first, committed in its own repository;
  never copy brick code into the engine.
- **Numbers drift**: take every count from a new run, never from this page.
