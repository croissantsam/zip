# The web-monetization work plan

This plan brings the `web-monetization/` area from its recorded baseline to
100 % of its in-scope test files. The test rules stay in §16
([`07-testing.md`](../07-testing.md)): the suite is the test, no upstream case
changes, and every count comes from a run. The engine boundary stays in
[`03-architecture.md`](../03-architecture.md): the link type is realm state, the
shell sees nothing new, and no `zip-ffi` surface is needed.

## Status

Done on 2026-12-22 at pin `3d7a5a5`: phases 0 to 3. `relList.supports()` now
accepts `monetization` on `<link>` only (ASCII case-insensitive), `form` has
`rel` and `relList` with the `noreferrer`/`noopener`/`opener` token set, and
the single file passes whole (5/5 tests). The expectation file no longer
carries a fail line and the record pages are updated. The runtime gap is in
[`conformance/gaps.md`](../conformance/gaps.md).

## Where web-monetization stands

Taken from the record at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753` on 2026-12-22:

- `web-monetization/` holds **1 in-scope test file**: **0 pass, 1 fail,
  0 skip, 1 remaining** (0.0 % of all remaining).
- The only file is `web-monetization/rellist-supports.tentative.html`
  (`5 tests, 2 passed, 3 failed`). It checks `relList.supports('monetization')`
  only:
  - `<link>` supports `monetization`, ASCII case-insensitively;
  - `<a>` and `<area>` do not;
  - `<form>` does not (the test calls `form.relList.supports(...)`, so the
    list must exist and answer `false`; today `form.relList` is `undefined`
    and the call throws).
- `tests/zip-expectations/wpt.web-monetization.expectations` carries the one
  `fail` line. `web-monetization` runs through
  `tests/tools/run-longtail.sh` (`tests/tools/longtail-areas.txt`).
- The spec is `https://webmonetization.org/specification/` (`META.yml`).

What the engine already has:

- `zip-js/src/tokens/classes.ts` implements `DOMTokenList`, `relList` on HTML
  `a`, `area` and `link` (and SVG/MathML `a`), and `supports()` over
  `HTML_LINK_TYPES`, with ASCII lowercasing of the argument.
- `supports()` on `a` and `area` currently returns `true` for every
  `HTML_LINK_TYPES` token. Adding `monetization` to that list alone would
  break the `a` and `area` cases of the test.
- `HTMLFormElement` has no `relList` getter.

What is missing:

- **`monetization` link type on `<link>` only.** The `supports()` answer must
  depend on the element: `link` accepts the link types plus `monetization`;
  `a` and `area` accept their own set (no `monetization`).
- **`form.relList`.** The HTML spec defines `rel` and `relList` on
  `HTMLFormElement`. The list must be live over the `rel` attribute and
  `supports()` must return `false` for `monetization`.
- **The Web Monetization runtime is not implemented and no WPT case covers
  it.** There is no `document.monetization` (`MonetizationEvent`,
  `state: "stopped" | "pending" | "started"`), no `monetization` event, no
  Payment Pointer (`$wallet.example/alice`) parsing, no Open Payments
  request and no `<link rel="monetization">` fetch trigger. None of that is
  testable by the pinned suite today.

## Decisions, before any code

1. **Follow the spec for the link type, not the test shape.** The Web
   Monetization spec adds `monetization` as a link type on `<link>`. The
   `relList.supports()` answer belongs to the element interface: `HTMLLinkElement`
   gets the extended link-type set; `a` and `area` keep the HTML set. Do not
   add `monetization` to the shared `HTML_LINK_TYPES` array.
2. **Fix `form.relList` as the spec's form `rel` surface, not as a special
   case.** Implement the standard `HTMLFormElement.rel`/`relList` reflection
   with its own supported-token set, so the test's `assert_false` holds for
   the right reason.
3. **Do not build the monetization runtime speculatively.** The suite has
   one file and it tests `supports()` only. The runtime (`document.monetization`,
   events, Payment Pointer resolution, payment requests) is a later milestone
   and is out of this plan. Record the gap in
   [`conformance/gaps.md`](../conformance/gaps.md) when the link type lands.
4. **Keep the change in `zip-js` only.** No `zip-net`, `zip-engine`, `zip-ffi`
   or `zip-shell` change is needed for the area to reach 100 %.

## Phase 0: a fresh baseline

No behavior change. Only honest numbers.

- Run the area through the longtail runner (`tests/tools/run-longtail.sh`
  for `web-monetization`, or the harness with `--out
  target/wpt.web-monetization.results`) and compare with
  `tests/zip-expectations/wpt.web-monetization.expectations` using
  `--complete`.
- Record the wall time. The single file is fast; a slow line means the
  harness fallback is wrong, not the test.
- Confirm the per-test result detail (`5 tests, 2 passed, 3 failed`) matches
  the hand reading above.

Gate: `zip-conformance compare --complete` is green on the baseline and the
two fast suites (`url/`, html5lib) stay green.

## Phase 1: `link` supports `monetization`

- In `zip-js/src/tokens/classes.ts`, separate the token set per element
  rather than reusing one array. `link` answers over `HTML_LINK_TYPES` plus
  `monetization`; `a` and `area` keep the existing set and their
  `noreferrer`/`noopener`/`opener` tokens. SVG and MathML `a` stay
  unchanged.
- Keep the argument lowercasing so `MONETIZATION` and `Monetization` pass.
- Gate: `web-monetization/rellist-supports.tentative.html` before and after.
  Run one related gate (`html/` link-type and `dom/` token-list cases that
  exercise `relList`) to check for a regression in `supports()`.

## Phase 2: `form.relList`

- Add the `rel` content-attribute reflection and `relList` getter to
  `HTMLFormElement` with the form's supported-token set. `supports()` must
  return `false` for `monetization` and the other non-form tokens, and the
  list must stay live over `setAttribute('rel', ...)`.
- Wiring: use the existing `defineTokenList` helper, extended for the form
  token set, and register the interface on the form prototype that the realm
  already creates.
- Gate: the same file, then the `html/` form `rel` cases if any exist in the
  pinned suite; otherwise state in the report that only the single WPT case
  covers it and record the gap.

## Phase 3: record and completion

- After both phases the file passes whole: 1 pass, 0 fail, 0 skip, 0
  remaining.
- Remove the `fail` line from
  `tests/zip-expectations/wpt.web-monetization.expectations` and regenerate
  `docs/conformance/web-monetization.md` from the fresh run (use
  `tests/tools/conformance-pages.py`), and update the global table in
  `docs/conformance/README.md` if the whole score moves.
- Update `zip-js/AGENTS.md` if it records the link-type or form `relList`
  invariant; the topic file that owns token lists is the one to change.
- Record the unimplemented Web Monetization runtime in
  [`conformance/gaps.md`](../conformance/gaps.md): no suite case covers
  `document.monetization`, the `monetization` event, Payment Pointer parsing
  or the payment request flow.
- Run `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets
  -- -D warnings`, the TypeScript build in `zip-js/` (`npm run build`) and the
  two fast suites.

## Work order

| Step | Gate (run before and after) | Expected gain |
|---|---|---|
| 0. Fresh baseline | `web-monetization/` run and compare | exact counts, 1 failing file confirmed |
| 1. `link` token set | `rellist-supports.tentative.html` plus `relList` regression gate | `link` supports, case-insensitive passes |
| 2. `form.relList` | same file plus form `rel` cases | `form` returns `false` |
| 3. Record sync | full area compare and record pages | 1 pass, 0 fail; gap recorded |

Every step keeps the same ritual as the other areas: the filtered run before
the change is the failing test (§16), then the touched crate's checks, the
area compare, and the expectation file and record updated in the same change.
The two fast suites stay green before every commit.

## Risks

- **Adding the token to the shared array breaks `a` and `area`.** The test
  asserts they do not support `monetization`. Split the sets per element.
- **Making `form.relList` throwing count as "passing `assert_false`" is not
  enough.** The test fails today because the getter is missing; implement the
  real list instead of catching or stubbing the call.
- **Scope creep into the monetization runtime.** The single WPT file tests
  only `supports()`. Implementing `document.monetization` or payment flows
  now would be speculative and untested; record it as a gap instead.

## Done when

- `zip-conformance compare --complete` is green for `web-monetization/` with
  the file passing whole (1 pass, 0 fail).
- `docs/conformance/web-monetization.md` and the global table carry counts
  from the fresh run.
- Workspace checks, the `zip-js` build and the two fast suites pass.
- The Web Monetization runtime gap is recorded in
  [`conformance/gaps.md`](../conformance/gaps.md), and no upstream case was
  edited.

## Not this plan

- `document.monetization`, `MonetizationEvent`, the `monetization` event,
  Payment Pointer parsing and the Open Payments request flow: no pinned WPT
  case covers them, so they stay a recorded gap until a suite exists.
- Other areas, including the shared `common/` token-list helpers: only
  regression checks when the shared token-list code changes.
- Any brick under `third-party/`: this needs the realm's DOM, not a
  standalone parser or tree.
