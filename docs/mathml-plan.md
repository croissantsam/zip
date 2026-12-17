# The MathML work plan

This plan brings the `mathml/` area from its recorded baseline to 100 % of the
in-scope files, one behavior at a time, driven by its WPT cases. The test rules
stay in §16 ([`07-testing.md`](07-testing.md)): the suite is the test, no
upstream case changes, and every count comes from a run. The engine boundary
stays in [`03-architecture.md`](03-architecture.md): MathML is parsed by
`html5lib-parser`, laid out and painted by the engine, and measured by the page
bindings; the shell and `zip-ffi` see nothing new.

## Where MathML stands

Taken from the record of 2026-12-17 at pin `3d7a5a5ccb0373abe7072dab20be08072ac99753`:

- `mathml/` holds **500 in-scope test files**: **5 pass, 212 fail, 283 skip**.
  It is 1.2 % of the remaining WPT files.
- The 500 split into **217 `testharness.js` files** and **283 reftests** with a
  `match` or `mismatch` link. The `crashtests/` documents and the `-ref`,
  support and tools files carry no suite link and are outside the score.
- The 283 skip lines are exactly the reftests. `zip-wpt-harness` does not run
  reftest comparisons and records every reftest file as a skip.
  `zip-wpt-reftest` runs them only when given `--filter mathml/...`, and no
  `mathml` expectation file exists for it yet.
- The current record has no mathml plan and no count from a fresh run; treat
  the numbers above as a starting point and re-run in phase 0.

Probes taken today:

- `zip-wpt-reftest --filter mathml/relations/css-styling/color-001.html` and
  `--filter mathml/relations/html5-tree/class-1.html` **pass** already: the
  generic inline/block painter, Ahem text and CSS backgrounds carry simple
  reftests without any MathML layout.
- `--filter mathml/presentation-markup/fractions/frac-bar-001.html` **skips**
  with `a page needs a resource: url()`: the page names
  `src: url("/fonts/math/fraction-rulethickness10000.woff")`, an absolute
  suite path that the reftest resource resolver does not read.
- `zip-wpt-harness --filter mathml/relations/css-styling/displaystyle-1.html`
  **fails at load** with `TypeError: document.fonts is not iterable`, because
  `mathml/support/fonts.js` does `Promise.allSettled([...document.fonts]...)`.
- `zip-wpt-harness --filter mathml/relations/html5-tree/a-keydown-enter.html`
  fails: Enter on a focused MathML `<a>` dispatches no click.
- 622 lines of `presentation-markup/` cases call `getBoundingClientRect`,
  `loadAllFonts()` or `MathMLFeatureDetection`. Feature detection itself
  measures `mspace` width, `mfrac` height and `munderover` width, so no
  `presentation-markup` test can pass before MathML layout exists.

What exists today:

- The parser and DOM brick already build MathML elements in the MathML
  namespace, with the HTML integration points and `annotation-xml` rules; the
  `template_for` and streaming paths know MathML; MathML `a` gets the link
  attributes and namespace-aware attribute adjustment.
- `zip-wpt-harness` serves the whole suite over loopback HTTP/HTTPS, runs
  `testharness.js` on V8, loads local scripts and fonts with `FontFace`, and
  records one outcome per file.
- `zip-wpt-reftest` renders page and reference in `zip-engine`, runs page
  scripts (including `reftest-wait`), reads local stylesheets, loads local
  `@font-face` files, paints block boxes, CSS backgrounds/borders/text and
  decodes images, and can verify passes against Chromium with `--chromium`.
- `zip-js/src/svg/geometry_layout.js` already computes HTML and SVG boxes for
  `getBoundingClientRect` in the realm, with `style.rs` CSS parsing and
  `document.fonts` stubbed.

What is missing:

- **Fonts and font metrics.** `document.fonts` is not iterable and has no
  `FontFace.load()`, `add`/`delete`, `ready` or `load()`. The engine font loader
  reads TTF/OTF but not WOFF, and exposes no OpenType `MATH` constants (axis
  height, fraction rule thickness and gaps, script scaling, limit gaps,
  radical constants), no glyph advances/bounds for math layout in the realm,
  and no size-variant or stretchy-assembly data.
- **MathML DOM and CSS.** There is no `MathMLElement` interface, no anchor
  activation by keyboard, no MathML user-agent defaults, no presentation
  attribute mapping (`displaystyle`, `scriptlevel`, `mathsize`, `mathcolor`,
  `mathbackground`, `dir`, `mathvariant`, …) and none of the MathML Core CSS
  properties (`math-style`, `math-depth`, `math-shift`, `display` on the math
  root, `math` font defaults, `math` token scaling). `zip-style` has no MathML
  property table.
- **Layout.** Neither `geometry_layout.js` nor `zip-layout` has a MathML box:
  no token metrics, `mrow`/`mstyle`, `mspace`, `mpadded`, `mfrac`, script
  attachments, radicals, `mtable`, `menclose`, phantom, or operator spacing
  and stretching. `getBoundingClientRect` answers generic HTML boxes, so the
  feature-detection probes fail.
- **Operators.** No operator dictionary defaults (lspace/rspace, largeop,
  movablelimits, symmetric, stretchy, accent, fence, separator, form), no
  character mirroring, no stretchy glyph assembly, no accent placement.
- **Painting.** `zip-paint` paints text with the page font but has no MathML
  box painter (baseline-aligned math glyphs, fraction bars, radical rules,
  enclose notation, stretchy stacks, math box backgrounds/borders).
- **Reftest scope and bookkeeping.** No `mathml` reftest expectation file, no
  `--scope`/baseline path for it, no absolute `/fonts/...` `url()` in
  `@font-face`, and the record's `mathml/` row currently hides all reftests in
  the skip column.

## Decisions, before any code

1. **Two consumers, one set of rules.** The realm measures through
   `geometry_layout.js` (`getBoundingClientRect` used by testharness and by
   `loadAllFonts`, feature detection and layout comparison). The reftest
   painter uses `zip-layout`/`zip-paint`. The two models implement the same
   MathML Core formulas from one shared table set: OpenType `MATH` constants,
   glyph metrics and the operator dictionary. The engine owns the font tables
   and exposes the numbers to the realm through one binding, so only the box
   arithmetic is transcribed per layer, never the font data. Every layout phase
   is gated on both a testharness file and a reftest of the same construct.

2. **Fonts are the first dependency.** `loadAllFonts()` is called by almost
   every layout test, and every math test names a WOFF font in `/fonts/math/`.
   Implement `FontFace`/`FontFaceSet` and WOFF decoding once, before any MathML
   layout. Use the existing `@font-face` reader of `zip-wpt-reftest` as the
   engine path, not a harness shortcut.

3. **The operator dictionary is project data, not an upstream test file.** The
   Core dictionary is a specification table. Keep one checked-in data file
   used by the layout code (embedded at build time), regenerated from the spec;
   never read `tests/wpt/mathml/support/operator-dictionary.json` at runtime as
   engine input. The upstream copy stays only what the tests compare against.

4. **Reftests belong to `zip-wpt-reftest`, with a `mathml` scope.** Give the
   area its own expectation file (`wpt.mathml-reftest.expectations`) and keep
   `wpt.mathml.expectations` for the 217 testharness files. A reftest file's
   outcome comes from the reftest runner, a testharness file's outcome from the
   harness; the record merges by path and states that rule. Never count the
   harness's skip line for a reftest as the file's final state.

5. **No brick.** MathML needs a page, layout and paint to be tested, so the
   brick rule excludes it. The work lives in `zip-js`, `zip-style`,
   `zip-layout`, `zip-paint`, `zip-engine` (font tables) and the two runners.

6. **A pass must mean something.** A reftest that paints two identical blank or
   wrongly-simplified pages is not a pass. Keep the existing blank-image skip,
   and verify each new family of passing reftests with
   `--chromium auto` on a sample before the expectation line is removed.

## Phase 0: baseline and runner bookkeeping

No math behavior. Make the two runners see every in-scope file and record the
truth before any fix.

- Run the 217 testharness files and the 283 reftests:
  `cargo run -p zip-wpt-harness -- mathml --out target/wpt.mathml.results --details`
  and `cargo run -p zip-wpt-reftest -- --filter mathml --out
  target/wpt.mathml-reftest.results --details`, and write the missing
  `tests/zip-expectations/wpt.mathml-reftest.expectations` (extend
  `tests/tools/baseline-areas.sh` or add the same pattern for a reftest scope).
- Stop emitting `skip` lines for the 283 reftest files in
  `wpt.mathml.expectations`, or move them to the reftest baseline, so each file
  has exactly one owning runner and one expectation line.
- Update the record's `mathml/` row from the two runs, add the mathml reftest
  command to the root `AGENTS.md` and to "Reproduce every number" in
  [`conformance-status.md`](conformance-status.md), and state the merge rule.
- Fix the reftest resource resolver so a local `@font-face src: url("/fonts/...")`
  resolves against the suite root, and check `url("/mathml/...")` in styles.
- Record the wall time of both runs; the operator files already reach 14 s in
  the harness, so keep per-file filters for iteration.

Gate: `zip-conformance compare --complete` is green for both mathml
expectation files, and the two fast suites (`url/`, html5lib) stay green.

## Phase 1: fonts, FontFace and MathML DOM

Unblocks almost every test file, because `loadAllFonts()` runs on the load
event and MathML interfaces are asserted by `relations/html5-tree/`.

- **WOFF and font metrics (`zip-engine`, `zip-paint` font loader, `zip-js`):**
  decode WOFF alongside TTF/OTF (zlib decompression of the `glyf`/`loca`/`hmtx`
  tables or the whole sfnt), parse the OpenType `MATH` table (`MathConstants`,
  `MathGlyphInfo` italic corrections and vertical variants, `MathVariants`
  glyph assemblies), and expose advances, x-height, glyph bounds and the
  constants to layout and to the realm through one binding. Local suite URLs,
  `data:` URLs and page `@font-face` all use it.
- **FontFace and FontFaceSet (`zip-js`):** `new FontFace(family, source)` with
  `load()`, `loaded`, `status`, `family`; `document.fonts` is iterable
  (`[Symbol.iterator]`, `entries`, `keys`, `values`, `forEach`, `size`), with
  `add`, `delete`, `clear`, `ready`, `load(font, text)` and `check`. Loading a
  font registers it with the engine so computed `font-family` and paint use it.
- **MathML element interfaces (`zip-js`):** `MathMLElement` for every MathML
  namespace element, with `MathMLAnchorElement` behaviour on MathML `<a>`
  (href/xlink reflection, hyperlink utilities mixin, focusability, click and
  Enter activation, default focus ring/target), global event handler attributes,
  `tabindex`, `autofocus`, and the `Element` prototype distinctions asserted by
  `html-or-svg-or-mathml-element-interfaces.html`. The `idlharness.window.js`
  file names the interfaces.
- **Page plumbing:** `getComputedStyle` and `style` on MathML elements,
  MathML elements created by the HTML parser, `DOMParser`, XML and fragments
  carry the same interface and owner document rules as SVG.

Gate, before and after: `mathml/idlharness.window.js`,
`relations/html5-tree/a-keydown-enter.html`, `a-ping.html`, `a-rel-*`,
`maction-click.html`, `math-global-event-handlers.html`, `unique-identifier-*`,
`integration-point-*` and `displaystyle-1.html` (its failure must move from
`document.fonts` to the next missing MathML behavior).

## Phase 2: MathML CSS, attributes and relations

Turns the `relations/css-styling/` and `relations/html5-tree/` styles into
computed values and painted boxes.

- **User-agent defaults (`zip-js/src/style.rs` and the engine cascade):**
  `math` is inline, `math[display="block"]` is block with its margins; token
  and layout elements are inline; `annotation`/`annotation-xml` are hidden;
  `semantics` shows only its first child; `maction` shows only its selected
  child; `mtable`/`mtr`/`mtd` use the internal table formatting context; the
  math root gets the `math` font-family, `math-style` from `displaystyle`,
  `math-depth` from `scriptlevel`, and token defaults (`mi` italic for one
  character, `mn`/`mtext` normal, `ms` string quoting).
- **Presentation attributes:** map and reflect `dir`→`direction`,
  `mathcolor`→`color`, `mathbackground`→`background-color`,
  `mathsize`→`font-size`, `displaystyle`→`math-style`,
  `scriptlevel`→`math-depth`, `mathvariant`, `linethickness`, `width`,
  `height`, `depth`, `lspace`, `rspace`, `movablelimits`, `stretchy`,
  `symmetric`, `largeop`, `minsize`, `maxsize`, `accent`, `accentunder`,
  `columnalign`, `columnspacing`, `rowspacing`, `columnspan`, `rowspan`,
  `fence`, `separator`, `form`, … in both directions: setting the attribute
  changes the computed value, setting the CSS property updates the attribute,
  `style` wins over the attribute, and removing either restores the default
  (`attribute-mapping-001`, `attribute-mapping-002`, `legacy-mstyle-attributes`,
  `legacy-mrow-like-elements-001`).
- **MathML Core CSS properties:** `math-style`, `math-depth`, `math-shift` in
  `zip-js/src/style.rs` and, where the cascade needs them for paint, as
  `PropertyId`s of `zip-style`. `font-size` scaling by `math-depth`
  (script size multiplier and minimum, display style), `direction` and
  `writing-mode` on math boxes, `display: none`/`contents`, floats, out-of-flow,
  min/max size, multi-column on token elements.
- **Selectors and styling:** ensure namespace-less and MathML selectors, class
  and style attributes, `:hover`/link colours, inherited colour and background
  on math boxes; skip painting rules that belong to `relations/css-styling`
  reftests (those come in phase 5).

Gate: `relations/css-styling/` testharness files that check computed values and
attributes (`default-*`, `attribute-mapping-*`, `displaystyle-*`,
`mathvariant-*`, `lengths-*`, `direction-*`, `anchor-*` testharness, `math*`
property files), plus the `relations/html5-tree/` files that do not measure
layout. Reftests in these directories that need no math glyph layout (colour,
background, display, clip, filter, out-of-flow, floats) run here too.

## Phase 3: MathML box layout and measurements

The core of the work. Implement MathML Core layout so `getBoundingClientRect`
answers real math boxes in the realm and the same boxes can feed the painter in
phase 5.

- **Box model:** every MathML element produces a box with inline size, ascent
  (`height`), descent (`depth`) and baseline; a math root sits on the baseline
  of the surrounding line (inline) or is a block with its margins; child boxes
  align horizontally on the baseline unless a construct says otherwise.
- **Tokens (`mi`, `mn`, `mo`, `mtext`, `ms`):** text advance and glyph bounds
  from the loaded font (Ahem and the WOFF math fonts), automatic italic `mi`,
  `mathvariant` styles (normal, bold, italic, bold-italic, double-struck,
  script, fraktur, sans-serif, monospace, and the single-character auto rule),
  `math-depth` font-size scaling, `ms` quote marks, `dir`/RTL.
- **Layout constructs:** `mrow`/`mstyle` (inline children with operator
  spacing), `mspace` (`width`, `height`, `depth` attributes and length units),
  `mpadded` (`width`, `height`, `depth`, `lspace`, `voffset`, percentages and
  legacy pseudo-units), `mphantom`, `merror`, `maction`, `semantics`;
  `mfrac` (axis, rule thickness from `linethickness`, numerator/denominator
  gaps and shifts from `MATH`, padding, inline vs display size, preferred
  width); scripts (`msub`, `msup`, `msubsup`, `munder`, `mover`, `munderover`,
  `mmultiscripts`, `mprescripts`, `none`) with shifts, gaps, accent/
  accentunder placement, script size scaling, and the `movablelimits`/display
  style swap; radicals (`msqrt`, `mroot`) with radical glyph, degree placement
  and rule thickness; `mtable`/`mtr`/`mtd` grid layout with alignment, spacing,
  spans and frames; `menclose` with the Core notation list; token and math box
  backgrounds, borders, padding and margins.
- **Measured by the page:** replace the generic HTML box fallback for MathML in
  `geometry_layout.js` with the math box model. `MathMLFeatureDetection`
  (`has_mspace`, `has_mfrac`, `has_msqrt`, `has_munderover`,
  `has_movablelimits`, `has_operator_spacing`) must turn true from real
  measurements.
- **One metric source:** read `MATH` constants, advances and glyph bounds from
  the engine binding of phase 1; do not copy font numbers into JS.

Gate, before and after, directory by directory:
`presentation-markup/tokens/`, `spaces/`, `mpadded/`, `mrow/`, `fractions/`
(`frac-1`, `frac-parameters-*`, `frac-linethickness-*`, default padding),
`radicals/`, `scripts/`, `tables/`, `mpadded/`, `direction/` testharness files;
then the layout-comparison files of `relations/css-styling/` and
`relations/text-and-math/`.

## Phase 4: operators, spacing and stretching

The largest failing group (`presentation-markup/operators/`, 55 testharness
failures) and the reason many script and fraction boxes are slightly off.

- **Operator dictionary:** embed the Core dictionary and resolve `mo` properties
  in this order: explicit attribute > dictionary entry for the form > default
  (infix for a lone operator, prefix as first child of `mrow`, postfix as last
  child; `form` attribute overrides). Entries cover `lspace`, `rspace`,
  `largeop`, `movablelimits`, `symmetric`, `stretchy`, `accent`, `fence`,
  `separator`, `maxsize`, `minsize`.
- **Spacing:** `lspace`/`rspace` in `mrow` and inside script/radical/fraction
  bases, CSS lengths and math units, scriptlevel-relative em sizes, spacing
  suppressed at line/row edges as the spec says; character-level mirroring
  under RTL.
- **Large operators:** `largeop` growth in display style from the `MATH` glyph
  variants (`displayOperatorMinHeight`), `maxsize`/`minsize` clamping, matching
  the Ahem and math test fonts.
- **Stretching:** pick the smallest glyph variant that reaches the target
  height, else assemble from `MathVariants` parts/advances; vertical stretching
  of `mo` as the base of `munder`/`mover`/`munderover` and inside `msqrt`, and
  horizontal stretching where the spec requires; `symmetric` centring on the
  math axis; `stretchy="false"` and `maxsize` limits; `accent`/`accentunder`
  shrink and shift.
- **Movable limits:** `munder`/`mover`/`munderover` place limits as scripts
  when `movablelimits` is true and the style is not display, and stack them
  otherwise; `accent` selects the accent gap rules.
- **Dynamic changes:** attribute and style changes re-run layout
  (`embellished-operator-dynamic-*`, `stretchy-*` dynamic cases).

Gate, before and after: `presentation-markup/operators/` in directory order:
`lspace-rspace-*`, `operator-dictionary-*`, `largeop-*`, `stretchy-*`,
`embellished-*`, `mo-*`, `accent-*`, `character-level-mirroring.html`,
`animated-operator-*`; then re-run the phase 3 gate to keep it green.

## Phase 5: engine paint and the 283 reftests

Now make the engine paint MathML boxes so the reftest half of the score moves.

- **`zip-layout`:** port the phase 3/4 box model and operator rules into the
  engine layout (same `MATH` metrics and dictionary tables), including inline
  math in HTML text flow, block math, writing modes, floats, out-of-flow,
  padding/border/margin, min/max size, overflow clipping and multi-column on
  math boxes.
- **`zip-paint`:** paint math boxes: glyphs at the math baseline with the
  resolved font and `mathvariant`, stretchy variant glyphs and assembled
  stacks, fraction bars, radical rules and glyphs, `menclose` notations, box
  backgrounds/borders/padding, RTL mirroring, and CSS text colour. Reuse the
  existing text rasterizer.
- **`zip-wpt-reftest` scope:** run `--filter mathml` consistently, read local
  WOFF `@font-face` files (including absolute `/fonts/math/...` URLs from
  phase 0), allow pages whose scripts use `FontFace`/`document.fonts`
  (`loadAllFonts`) and `getBoundingClientRect`, and drop the `resource` skip
  for URLs the suite holds. Pages with MathML must no longer take an
  "element the engine cannot paint" skip.
- **Verification:** for each family that starts passing, run
  `--chromium auto` on a sample (fractions, scripts, operators, tables,
  radicals, css-styling) so a pass is not two equally wrong paints.

Gate: run the whole reftest scope by directory:
`relations/css-styling/` (incl. `floats`, `out-of-flow`,
`padding-border-margin`, `writing-mode`), `relations/html5-tree/`,
`relations/text-and-math/`, `presentation-markup/direction/`,
`tokens/`, `spaces/`, `mpadded/`, `mrow/`, `fractions/`, `radicals/`,
`scripts/`, `tables/`, `menclose/`, `operators/`. Each directory is run before
and after its supporting change.

## Phase 6: convergence to 100 %

- Run both suites whole, take the counts from the runs, remove every passing
  line from both expectation files, and keep only lines whose reason names a
  concrete missing behavior. The target is no fail and no skip line for
  `mathml/`.
- Update the `mathml/` row in [`conformance-status.md`](conformance-status.md)
  to `500 pass, 0 fail, 0 skip, 0 remaining`, with the merge rule and the two
  expectation files named; update the totals in the same change. Update the
  root `AGENTS.md` commands and the `zip-style`, `zip-layout`, `zip-paint`,
  `zip-js` invariants.
- Run the workspace checks and the fast suites; confirm no `tests/wpt` file was
  edited.

## Work order

| Step | Gate (run before and after) | Result |
|---|---|---|
| 0. Baseline and scope | both full mathml runs, compare | one owning runner per file, real counts, record and AGENTS updated |
| 1. Fonts and MathML DOM | idlharness, html5-tree testharness, font probes | `loadAllFonts` works; `MathMLElement`/anchor interfaces exist |
| 2. CSS and attributes | css-styling testharness, simple html5-tree reftests | computed values and attribute mapping match Core |
| 3. Box layout | presentation-markup testharness by directory | `getBoundingClientRect` answers math boxes; feature detection true |
| 4. Operators | operators/ by family | spacing, largeop, stretchy, accents and limits pass |
| 5. Paint and reftests | reftests by directory, Chromium sample | all 283 reftests pass whole |
| 6. Convergence | both full runs, record | 500 of 500 pass, 100 % |

Every step keeps the same ritual: the filtered run before the change is the
failing test (§16), then the touched crate's checks (`cargo fmt --check`,
`cargo clippy -p <crate> --all-targets -- -D warnings`), a filtered run after,
and the expectation files, the record and the touched `AGENTS.md` updated in
the same change. The two fast suites (`url/`, html5lib) stay green before every
commit.

## Risks

- **Font metrics decide almost everything.** The tests use Ahem and generated
  WOFF fonts whose `MATH` constants and glyph boxes are checked to the pixel.
  WOFF decoding, glyph advances, `MATH` parsing and glyph assembly are the
  hidden dependency of phases 3 to 5; validate them with a font probe before
  writing layout rules on top.
- **Two layout layers drift.** The realm measures in JS geometry and the
  engine paints in Rust. One binding must supply the font numbers; each phase
  gate pairs a testharness box check with a reftest paint of the same
  construct, and the reftest `--chromium` check catches shared mistakes.
- **Feature detection masks failures.** A failed detection inserts a red
  square or returns early, so a half-done layout can produce misleading
  passes/failures. Always run feature-detection probes directly after a layout
  change.
- **Zero-test failures are load errors.** Many files show `0 tests` until
  `document.fonts`, `FontFace` or the error path is right; read `--failures`
  each time and fix the first error before counting checks.
- **Reftest passes can be hollow.** Two pages can both omit math paint and
  compare equal, or both be blank (already a skip). Remove pass lines only
  after a Chromium sample confirms the paint, and keep the blank skip.
- **Operator coverage is wide.** Do not hand-type the dictionary; generate one
  checked-in table from the Core data and test it through the dictionary cases.
- **Percentages and pseudo-units.** `mpadded` and `mspace` percentages resolve
  against different bases; keep the resolution basis in the box struct and test
  it with the `mpadded-percentage-*` and `legacy-orthogonal-pseudo-units`
  files.
- **Timeouts in big operator files.** `embellished-operator-*` already take
  3–14 s with no layout; adding layout can push the harness budget. Keep the
  realm layout cheap (no full page relayout per probe, cache per read) and
  measure the file time when a gate slows down.
- **Out-of-scope crashtests.** The 125 crashtest skip lines in the old
  expectation file are not part of the 500; do not chase them or count them in
  the score.

## Done when

- 500 of 500 in-scope `mathml/` files pass: 217 testharness files pass whole in
  `zip-wpt-harness`, 283 reftests pass in `zip-wpt-reftest`, with both
  expectation files carrying no `fail` or `skip` line for the area.
- `zip-conformance compare --complete` is green for both files, and the
  record's `mathml/` row reads 500 pass, 0 fail, 0 skip, 100 % with counts
  taken from the final runs.
- The root `AGENTS.md` and `docs/conformance-status.md` carry the mathml
  commands and the merge rule; the touched `AGENTS.md` files state the MathML
  invariants (font metrics source, CSS defaults, layout boxes, operator table).
- `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets -- -D
  warnings` and the fast suites pass, and no upstream case was edited.

## Not this plan

- `crashtests/` as a score (they carry no suite link) and any new crash-test
  runner.
- MathML beyond MathML Core: Content MathML semantics, annotation content
  execution, MathML 4 additions not covered by the pinned WPT.
- Accessibility tree exposure, VoiceOver or MathML-to-speech, and any `zip-ffi`
  or `zip-shell` surface for math.
- A general rewrite of the realm geometry model for HTML/SVG; only MathML
  boxes are added to it here.
