# The HTML work plan

This plan continues the HTML work with one person, one step at a time, without
agents. Each step changes one behavior, runs the cases that cover it, and
updates the record. The rules of [`07-testing.md`](07-testing.md) (§16) apply:
the suite is the test, no case is edited, and the numbers come from a run.

## Where HTML stands

Taken from the record and the expectation files on 2026-12-16:

- The parser brick `third-party/html5lib-parser` passes 1,973 of 1,973 html5lib
  cases. Its suite is closed and stays green.
- The `html/` harness passes 88,572 of 107,467 tests (82%). 3,645 files fail and
  5,814 skip. The failing files carry 18,884 failed or timed-out checks.
- The `domparsing/` harness passes 1,180 of 2,774 tests (43%). The stream API
  holds 1,545 of the remaining checks.

Some documentation is stale and must not steer the work:

- `third-party/html5lib-parser/README.md` still says the `select` mode, the
  template mode for table markup and the named character reference table are
  missing. `src/tree_builder/select.rs`, `src/tree_builder/template.rs` and the
  generated `src/character_references/table.rs` exist.
- `third-party/html5lib-parser/AGENTS.md` lists the named table as missing in
  its "Not implemented" paragraph.

## Step 0: agree the baseline

Do this before any change.

1. The working tree holds uncommitted changes in `docs/` and
   `tests/zip-expectations/`. Commit them, or confirm them with a run first.
2. Fix the stale paragraphs above in the brick, then run the brick checks and
   commit and push. A push to `main` publishes a patch release.
3. Run the parser cases and the `html/` harness and compare both. Take every
   number from that run.

```sh
cd third-party/html5lib-parser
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
```

## Step 1: markup and parser leftovers

These are close to the parser and the DOM tree, and most need no new subsystem.
Work in this order:

1. `html/syntax/parsing-html-fragments` and `parsing-xml-fragments`: the
   byte-stream encoding pre-scan, tokenizer modes and a form in a template
   context. The `the-input-byte-stream-*` files need the 1,024-byte prescan and
   the `meta` charset declaration, in `zip-net` and `zip-dom`.
2. `html/syntax/parsing`: the adoption agency remove and reparenting files, and
   `DOMContentLoaded-defer`.
3. `html/semantics/scripting-1/the-template-element` (77 files, 1,043 checks):
   template contents owner document, clone and import, XML serialization and the
   template element in an XML document.
4. `domparsing/` (1,594 remaining checks in files): the stream API
   `streamAppendHTML`, `streamReplaceWithHTML` and the sanitizer hold 1,545
   checks. Then the replacement algorithm of `innerHTML` in an XML document
   that has already started.
5. `html/semantics/interfaces.html`: done. The interface table, the custom
   element names and the class strings of nodes live in `zip-js`.
6. A handler content attribute such as `onclick` set through `setAttribute`
   installs no listener. A custom element upgrade path also fails because
   `HTMLElement` is not constructible.

## Step 2: markup insertion and scripts

Larger changes, once step 1 is done:

1. `webappapis/dynamic-markup-insertion`: `document.write` (86 files) and
   `document.open` / `document.close` (42 files).
2. `html/semantics/scripting-1/the-script-element` (269 files, 1,443 checks).
   Take `type`, `language`, inline scripts and ordering first. External scripts,
   `defer`, `async`, `module` and `nomodule` come when the page loader allows.
3. `html/semantics/forms/the-select-element` (150 files, 505 checks) and the
   copy of the selected option into a `selectedcontent` element.
4. `html/semantics/forms/the-input-element` (65 files, 898 checks) and
   `textfieldselection` (9 files, 423 checks).
5. `html/dom/` documents and tree accessors, `html/semantics/links` and
   `html/infrastructure/urls` (267 checks).

## Step 3: not in this plan

These need a subsystem of their own and wait for it:

- `canvas/` (about 2,300 checks).
- `semantics/popovers/` (about 2,600 checks), `interaction/focus/focusgroup`
  (468) and `semantics/interactive-elements/the-dialog-element` (380).
- `semantics/embedded-content/media-elements` (532) and `the-img-element` (676):
  they need a media stack and an image decoder.
- `html/syntax/speculative-parsing`: it needs a preload scanner and the network.
- `browsers/browsing-the-web/` and `browsers/history/`: they need navigation
  history.
- `editing/dnd`, workers, and `rendering/`: layout has its own plan, in
  [`first-paint-plan.md`](first-paint-plan.md).

The 5,814 skipped files need HTTPS, a worker runtime or a variant harness. They
are records, not work.

## The rhythm of one step, without agents

1. Pick one failing file from `tests/zip-expectations/wpt.html.expectations`.
   The line gives its failed and timed-out counts.
2. Reproduce it alone:

   ```sh
   cargo run -p zip-wpt-harness -- html --filter <path-part> \
     --out target/wpt.one.results --details --failures
   ```

3. Read the first failure. It names the missing API, the throwing script or the
   wrong tree.
4. Fix the cause in the crate that owns it. A parser case change goes in
   `third-party/html5lib-parser`, suite first, and is committed in the brick.
5. Run the filtered file again. Then run the whole area, then compare with the
   expectation file.
6. Write the record in the same change: remove the entries that now pass and
   update the two tables of [`conformance-status.md`](conformance-status.md)
   from the run. No other page holds a number.
7. Run the workspace checks: `cargo fmt --all -- --check`,
   `cargo clippy --workspace --all-targets -- -D warnings`,
   `cargo test --workspace`, and the brick checks in its own directory.
8. Commit with one short message that says why.
