# The conformance-checkers work plan

This plan starts the `conformance-checkers/` work with one person, one step at
a time. Each step adds one rule family, runs the files that cover it, and
updates the record. The rules of [`07-testing.md`](07-testing.md) (§16) apply:
the suite is the test, no case is edited, and the numbers come from a run.

Status: all slices are done except the XHTML part of slice 5. `zip-wpt-validator`
runs all 4,172 files through the `markup-validator` brick: 3,971 pass, 0 fail
and 201 are skipped (110 XHTML files, the 90 `html-its/` files that upstream
ignores, and `index.html`). The HTML URL attributes, microsyntaxes, content
models, characters and parse errors, ARIA, RDFa, RDFa Lite, SVG and media
queries are covered. XHTML waits for an XML parser in a brick.

## Where conformance-checkers stands

Taken from the record and the pinned tree at `3d7a5a5`:

- `conformance-checkers/` holds 4,172 in-scope test files: 0 pass, 4,172 not
  run. It is 8.2 % of the remaining WPT test files, the fifth largest group.
- The files are not browser tests. They are markup documents for conformance
  checkers (validator.nu, the W3C Nu Markup Validator). WPT itself does not run
  them; upstream's runner is `nu.validator.client.TestRunner`, with the expected
  messages in `messages.json`.
- The tree splits into ten parts:

  | Part | Files | What it covers |
  |---|---:|---|
  | `html/` | 2,551 | HTML elements, attributes, microsyntaxes, content models, characters |
  | `html-aria/` | 623 | `role` and `aria-*` rules; 595 of these are plain documents expected valid |
  | `html-svg/` | 517 | SVG inside HTML |
  | `html-rdfa/` | 212 | RDFa attributes |
  | `xhtml/` | 110 | XHTML documents and the XHTML schema |
  | `html-its/` | 90 | ITS 2.0 input data, ignored by the upstream Makefile |
  | `html-rdfalite/` | 56 | RDFa Lite schema |
  | `select/`, `textarea/` | 12 | `autocomplete` tokens |
  | root | 1 | `index.html`, a description page, not a test |

- The name rule decides the expectation: a path with `novalid` must make the
  checker report an error; a path with `haswarn` must report a warning that
  matches its `messages.json` text; a path with `hasinfo` (none in the pin) must
  report an info message; every other checkable `.html`, `.htm` or `.xhtml`
  file must produce no error. `messages.json` holds 2,490 expected messages, and
  the text is part of the test.
- The directory picks the schema: `html-rdfalite/` uses the RDFa Lite schema,
  `xhtml/` the XHTML schema, and every other directory the HTML schema.
- `zip-wpt-harness` has no support for this part, so
  `wpt.conformance-checkers.expectations` lists every file as
  `skip ... 0 tests` ("not a testharness test"). That file has 4,400 entries:
  230 are `html-its/` `.xml` files outside the record's scope, and the 2 `.htm`
  files in scope are missing because the harness does not discover `.htm`. Fix
  this in step 0.
- Zip has no markup checker. It has the `html5lib-parser` brick (tree
  construction, no parse error list), the `dom-tree` brick and the
  `whatwg-url-parser` brick, whose parser and datatypes cover many attribute
  values.

## The decision: the checker is a brick

A markup checker takes markup text and returns diagnostics. It needs no page,
no layout and no window, so by [`brick-chain-plan.md`](brick-chain-plan.md) it
is a brick, not engine code: `third-party/markup-validator` (the name is still
to settle), with its own repository, its own suite and its own `cargo test`. It
depends on published bricks (`html5lib-parser`, `whatwg-url-parser`) and on
nothing from the engine. The engine never calls it; only a new runner calls it,
the way `zip-wpt-url` calls the URL brick.

The alternative is to declare that a validator is not part of Zip and remove
the 4,172 files from the record's scope. The record keeps them in scope on
purpose, so this plan builds the brick.

## Step 0: the runner, the rule and an honest baseline

Do this before any rule.

1. Write the exact pass rule from the upstream `TestRunner` into the runner's
   `AGENTS.md`: what a valid file, a `novalid` file and a `haswarn` file must
   see, how messages are compared, and which files are ignored. Do not infer it
   from the file names alone.
2. Add `tests/tools/wpt-validator` (crate `zip-wpt-validator`), a native runner
   like `zip-wpt-url`: it reads the files under `tests/wpt/conformance-checkers`,
   applies the name rule and `messages.json`, asks the brick for diagnostics and
   writes one result per file in the `zip-conformance` format. It starts no
   server and no script realm, so a full run stays fast. Its command line
   matches the other runners: `--out`, `--details`, `--failures`, `--filter`,
   `--revision`.
3. Guard the count against a checker that does nothing. A file passes only when
   the rule family it tests is enabled in the brick and the brick reports work
   done (nodes and attributes checked, not zero). A file whose family is not
   written yet stays `skip` with the reason "rule family not implemented".
   Without this guard, a checker that always answers "no error" would pass 991
   `isvalid` files and 595 `html-aria` documents and prove nothing.
4. Fix the scope bookkeeping in the same change: decide whether `.htm` is in the
   scope and make the runner and the record agree; skip `html-its` with the
   upstream reason; drop the `.xml` entries that the scope does not count.
   Regenerate the expectation file with `zip-conformance baseline` from a real
   run, update the record tables and `tests/README.md`, and replace the part 2f
   loop in `docs/conformance-status.md` with the new runner.

Baseline after step 0: 0 pass, every other file a `skip` or a `fail` whose
reason names the missing rule family.

## The slices, in order

Each slice adds one rule family and its message templates, runs the whole area
and updates the record. The brick keeps each message template next to its rule,
in the wording that `messages.json` expects.

1. **URL-valued attributes: about 1,662 files, 40 % of the area.** About 25
   attribute directories carry the same URL corpus, 65 files each in most
   (`a/href`, `area/href`, `img/src`, `iframe/src`, `embed/src`, `source/src`,
   `track/src`, `audio/src`, `video/src`, `video/poster`, `form/action`,
   `button/formaction`, `input/type-image-src`, `input/type-image-formaction`,
   `input/type-submit-formaction`, `script/src`, `link/href`, `ins/cite`,
   `del/cite`, ...); `base/href` has 155 files and `input/type-url-value` 75.
   The parser of `whatwg-url-parser` decides most cases; the validator adds the
   per-attribute rules: empty and whitespace-only values, allowed schemes,
   whether a fragment is allowed (`scheme-data-contains-fragment-haswarn`),
   relative URLs and the message text.
2. **Microsyntaxes: `ins`/`del` (318 files), `picture` (197), `input` (288),
   microdata (140).** Global date and time, dates, leap years, time zones,
   durations and the `haswarn` cases of imprecise dates; `srcset` and `sizes`
   with the `picture` and `source` rules; `autocomplete` tokens (`input`,
   `select`, `textarea`); `itemid` and `itemtype` URL and token rules.
3. **Content model: 96 `model-*` files plus the rules the valid files rely
   on.** The HTML categories (metadata, flow, sectioning, heading, phrasing,
   embedded, interactive), the elements that take no content, and the special
   content models (`a`, `p`, `dl`, `menu`, `select`, `table`, `ruby`, ...),
   checked over the tree from `html5lib-parser`.
4. **Characters and parse errors.** `html/parser` and the `u00..` and unassigned
   character reference cases. Decide first whether the parser brick must expose
   its parse errors; if so, add the error sink in the brick, keep its 1,973
   cases green, and commit it in the brick repository.
5. **The specialized directories, one at a time:** `xhtml/` with the XML parse
   and the XHTML schema; `html-svg/` with SVG elements, attributes and the HTML
   integration points; `html-rdfa/` and `html-rdfalite/` with the RDFa
   attributes and their schema; `html-aria/` with `role` and `aria-*` allowed on
   HTML elements, the ARIA value rules and the `haswarn` messages; `html-its/`
   stays skipped, as upstream ignores it.

## First working milestone

Slice 1 alone is worth about 40 % of the area. Start with one attribute
directory (`a/href`), pass its 65 files with messages matched, then add the same
checker to `area/href`, `img/src` and the rest of the URL corpus, then
`base/href`. Take the new numbers from the run and update the record in the same
change.

## Commands

```sh
# Validate the expectation files.
cargo run -p zip-conformance -- check

# Run the markup checker over conformance-checkers, then compare.
cargo run -p zip-wpt-validator -- --out target/wpt.conformance-checkers.results --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.conformance-checkers.expectations \
  --results target/wpt.conformance-checkers.results --complete

# The brick's own checks.
cd third-party/markup-validator
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test
```
