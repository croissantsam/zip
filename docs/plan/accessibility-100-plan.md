# The accessibility 100 % plan

This plan continues [`accessibility-plan.md`](accessibility-plan.md) (phases 0 to 3
are done) to bring every **automated** WPT test file of the accessibility areas to
pass. The test rules stay in §16 ([`07-testing.md`](../07-testing.md)): the suite is
the test, no upstream case changes, and every count comes from a fresh run.

## What "100 %" means here

- **Target**: every non-manual test file of the accessibility areas passes whole
  (every test in it passes). That is the only achievement this plan claims.
- **Out of target**: manual files stay `skip` with the `manual test: needs a user`
  reason. No plan can automate a page that waits for a screen reader and a person.
  The 10 `core-aam/arianotify/` files are the same kind: they wait for a screen
  reader announcement and stay skipped with that exact reason.
- **Honesty rule**: Zip has no engine accessibility tree and no platform mapping
  (ATK, AXAPI, IAccessible2, UIA). The `test_driver` accessibility bridges live in
  the WPT harness (`tests/tools/wpt-harness/src/harness.js`) and compute role, label
  and properties in page script over the DOM and computed styles. A pass proves the
  bridge agrees with the spec, not that Zip exposes an accessible object. State
  this in `docs/conformance/gaps.md` and never move an AAM count as engine support.

## Baseline (2026-12-22 run at pin `3d7a5a5`)

Run each scope again before the first change and take every new number from that
run.

| Area | Automated files | Pass | Fail | Manual skip | API the failures need |
|---|---:|---:|---:|---:|---|
| `accessibility/` | 60 | 58 | 2 | 0 | `accessibilityController`, Web Animations `finish` |
| `graphics-aria/` | 1 | 1 | 0 | 0 | done |
| `dpub-aam/` | 1 | 1 | 0 | 39 | done (automated) |
| `dpub-aria/` | 0 | 0 | 0 | 1 | manual only |
| `graphics-aam/` | 0 | 0 | 0 | 6 | manual only |
| `accname/` | 22 | 0 | 22 | 159 | `get_computed_label` |
| `wai-aria/` | 37 | 23 | 14 | 233 | role, label, properties, ARIA IDL |
| `core-aam/` | 1 | 0 | 1 | 168 (+10 arianotify) | `get_accessibility_properties_for_element` |
| `html-aam/` | 36 | 1 | 35 | 0 | `get_computed_role`, `get_computed_label` |
| `svg-aam/` | 7 | 0 | 7 | 0 | `get_computed_role`, `get_computed_label` |
| **Total** | **164** | **83** | **81** | **606 (+10)** | 81 files remaining |

`aria/` and `mathml-aam/` hold only `aamtests` Python support files, so they have no
test-file record and no target.

What the harness already has: `get_computed_role` (explicit role, native HTML role,
focusgroup inference, menu-tree fallback, hidden and closed popover as `none`), and
the test helpers `/wai-aria/scripts/aria-utils.js` call
`get_computed_role`, `get_computed_label`,
`get_accessibility_properties_for_element` and
`get_accessibility_properties_for_accessibility_node`. Only the first exists today.

## Work order

Work by subfolder scope (`tests/tools/run-subdir.sh SCOPE`) and take the failing
case as the test before each change. Every step updates, in the same change, the
expectation file, `docs/conformance/<area>.md` and the global table when the score
moves; generate the pages with `tests/tools/conformance-pages.py`.

### Phase 1: `get_computed_role` to the full HTML-AAM and SVG-AAM tables

Touches `harness.js` only (plus `AGENTS.md` for the bridge contract).

1. **`html-aam/` (35 files)**. Start with `html-aam/roles.html` and
   `roles-generic.html`, then `html-aam/accname-computation-by-element/` and
   `html-aam/heading/`. Fill the native role table for every HTML element, the
   `role` attribute parsing and fallback (invalid role, first valid token,
   abstract roles), the presentational conflict resolution (focusable, tabindex,
   global ARIA), and contextual roles (table cells, list items, headings, links
   with and without `href`). Keep one table in `harness.js`, not per-file special
   cases.
2. **`svg-aam/` (4 role files)**. Map SVG elements: `<a href>` and
   `<a xlink:href>` to `link`, `<title>`/`<desc>` rules, graphics elements with
   and without `role`, `aria-label` giving tree inclusion, `role-img`,
   `roles-generic` and the tentative variants.
3. **`wai-aria/role/`, `heading/`, `checked/`, `pressed/`, `subtree/` (5 files)**.
   Role conflict resolution (`role_none_conflict_resolution`), heading nesting,
   `aria-checked`/`aria-pressed` default and mixed states, and `tablist` subtree
   structure. These are role/property answers, not new APIs.

Gates: each area scope before and after; the two fast suites (`url/`, html5lib)
before the commit; `fmt` and `clippy -p zip-wpt-harness --all-targets -- -D warnings`.

### Phase 2: `get_computed_label` (accname 2.1)

Touches `harness.js` only. Gate: `accname/basic.html` first, then one
`accname/name/` file at a time.

1. **Author and host language**: `aria-label`, `aria-labelledby`, `title`, HTML
   `<label for>`, wrapping `<label>`, `alt`, `<figcaption>`, `<caption>`,
   `<legend>`, input `value`/`placeholder` (`comp_label`, `comp_labelledby`,
   `comp_host_language_label`, `comp_name_from_heading`).
2. **Name from content**: text nodes, whitespace collapse, block vs inline
   separation, nested elements, `display: contents`, CSS generated content
   markers (`comp_name_from_content`, `comp_text_node`,
   `comp_name_from_content_display_contents`, `comp_content_visibility`,
   `comp_name_from_pseudo_content_marker`).
3. **Hidden and referenced nodes**: hidden subtree inclusion only when directly
   referenced, `aria-labelledby` loops and missing ids, multiple ids
   (`comp_labelledby_hidden_nodes`, `comp_name_from_content_alt_counter_*`).
4. **Embedded controls and tooltip**: range value text for inputs, embedded
   combobox/listbox, `comp_embedded_control`, `comp_tooltip`.
5. **Shadow DOM**: slots and composed tree (`accname/name/shadowdom/basic.html`,
   `slot.html`).

Gates: `accname/` scope, then the label consumers: `html-aam/` name files,
`svg-aam/name/`, `wai-aria/aria-actions/*accname*`.

### Phase 3: accessibility properties and `aria-actions`

Touches `harness.js` only. Build one small tree summary in page script:
element -> { role, name, description, properties, nodeId, children }.

1. `get_accessibility_properties_for_element` and
   `get_accessibility_properties_for_accessibility_node` with the exact shape
   `aria-utils.js` expects (see `tests/wpt/wai-aria/scripts/aria-utils.js` lines
   204-300).
2. Run `wai-aria/accessibility_properties_basic.tentative.html`,
   `wai-aria/aria-actions/` (7 files), `wai-aria/subtree/tablist.tentative.html`
   and `core-aam/role/roles-contextual.html`.
3. Record in `gaps.md` that this is a DOM-derived summary in the harness, not an
   engine accessible tree, and that it is not exposed to pages.

Gates: the three scopes above, then `wai-aria/` whole area.

### Phase 4: ARIA IDL reflection in `zip-js`

Not a harness bridge. This is the ARIA reflection API of the DOM.

1. `wai-aria/idlharness.window.js` and
   `wai-aria/aria-actions/idl-reflection.tentative.html`: the `ARIAMixin`
   `aria*` attributes on `Element`, `id` references (`ariaLabelledByElements`,
   `ariaOwnsElements`, ...), and role/state value reflection (`ariaChecked`,
   `ariaPressed`, `ariaHidden`).
2. Run the IDL scope, then the reflection consumers in `html-aam/`, `accname/`
   and `svg-aam/` that already pass once the bridges exist.

Gates: `wai-aria/` scope, the `dom/` reflection cases touched, `url/` and html5lib
fast suites.

### Phase 5: the last two `accessibility/crashtests/`

1. **`animated-textarea.html`**: add the Web Animations `finish` event and
   `Animation` completion in `zip-js` (or record it as the blocker if the needed
   subset is too large; the crashtest must clear `test-wait` on its own, never by
   a longer wait).
2. **`activedescendant-crash.html`**: it uses Chromium's
   `accessibilityController.focusedElement`. Decide once, in the plan's log:
   either the harness answers `focusedElement` from the page's real focused node
   (an honest answer for the crash page, not a stub), or the file keeps its
   recorded failure with the Chromium-only reason. Do not fake the command.

Gate: `accessibility/crashtests` scope and the whole `accessibility/` area.

### Phase 6: close the record

- Regenerate every affected area page and the global table from a fresh run.
- Update `tests/zip-expectations/wpt.<area>.expectations` to the fresh outcomes:
  no `fail` line in any of the 8 automated areas; manual files keep
  `skip ... manual test: needs a user`; the 10 `arianotify` files get that same
  reason when they are reclassified as manual.
- Add one `gaps.md` paragraph: 100 % of automated accessibility files pass
  through harness bridges and DOM reflection; Zip still has no accessibility
  tree, no computed role or label in the engine and no platform mapping.
- Update this plan with the final counts, the run date and the pin.

## Step table

| Step | Scope gate | Remaining after |
|---|---|---|
| 0. Record sync | all 10 areas, fresh baseline | 81 |
| 1a. HTML-AAM roles | `html-aam/`, `html-aam/accname-computation-by-element`, `html-aam/heading` | 46 |
| 1b. SVG-AAM roles | `svg-aam/role` | 42 |
| 1c. WAI-ARIA roles | `wai-aria/role`, `heading`, `checked`, `pressed`, `subtree` | 37 |
| 2. `get_computed_label` | `accname/` (5 name groups), `svg-aam/name` | 6 |
| 3. Properties and aria-actions | `wai-aria/aria-actions`, `wai-aria/` whole, `core-aam/` | 0 |
| 4. ARIA IDL reflection | `wai-aria/` (idlharness, idl-reflection) | 0 |
| 5. Last two crashtests | `accessibility/` | 0 |
| 6. Record close | all areas `--complete` | 0 |

## Risks and limits

- **A bridge pass can be mistaken for accessibility support.** It is not. The
  record and `gaps.md` must say so at each step.
- **One table, not per-case fixes.** A special case per test file would pass a
  file and fail the next sibling. Each phase extends the shared model.
- **Label computation depends on CSS computed styles and shadow DOM.** If a
  visibility or generated-content rule is missing in the engine, fix the cause or
  record the gap; do not approximate it in the bridge silently.
- **Scope budget.** Do not run the whole WPT suite locally per step. Use the
  subfolder scope, the two fast suites, and CI on a branch for a whole area.
- **Manual files stay manual.** Reaching 100 % never includes the 606 manual
  files (and the 10 `arianotify` ones). Any claim of "100 %" must say
  "100 % of automated files".
- **Concurrent work.** Other agents may have uncommitted changes in the tree;
  stage only the files of the step.
