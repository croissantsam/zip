# The payment-method-id work plan

This plan brings the `payment-method-id/` area from its recorded baseline to
100 % of its in-scope test files. The test rules stay in §16
([`07-testing.md`](../07-testing.md)): the suite is the test, no upstream case
changes, and every count comes from a run. The engine boundary stays in
[`03-architecture.md`](../03-architecture.md): `PaymentRequest` is a page API
of the realm, the shell sees nothing new, and no `zip-ffi` surface is needed.

## Status

Done on 2026-12-22 at pin `3d7a5a5`: phase 1. The `PaymentRequest` global is
installed lazily in page and frame realms of a secure context, the constructor
converts its WebIDL arguments and validates each `supportedMethods` payment
method identifier against the URL and standardized forms, and the single file
passes whole (4/4 tests). The expectation file no longer carries a fail line,
the record pages are updated, and the rest of the Payment Request API is
recorded in [`conformance/gaps.md`](../conformance/gaps.md).

## Where payment-method-id stands

Taken from the record at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753` on 2026-12-22:

- `payment-method-id/` holds **1 in-scope test file**: **0 pass, 1 fail,
  0 skip, 1 remaining** (0.0 % of all remaining).
- The only file is
  `payment-method-id/payment-request-ctor-pmi-handling.https.sub.html`
  (`4 tests, 0 passed, 4 failed`). It only builds `PaymentRequest` objects and
  checks the payment method identifier (PMI) of `supportedMethods`:
  - valid URL PMIs do not throw (`https://wpt`, `https://host/payment?x=y#z`,
    explicit `:443`, empty credentials `https://:@host/...`, leading/trailing
    whitespace, IDN hosts `https://點看` and punycode);
  - syntactically valid standardized PMIs do not throw even when Zip does not
    support them (`e`, `m-u`, `s-l5`, `k9-f`, `secure-payment-confirmation`,
    and the array `["secure-payment-confirmation"]` which stringifies first);
  - invalid standardized PMIs throw `RangeError` (`0`, `-`, `a--b`, `a-b-`,
    `0-a`, `a-0`, `A-B`, whitespace, `secure-payment-confirmation?x`, ...);
  - invalid URL PMIs throw `RangeError` (user or password in the URL, `http://`,
    a port over 65535, relative URLs, `not-https://...`, `https://`).
- `tests/zip-expectations/wpt.payment-method-id.expectations` carries the one
  `fail` line. `payment-method-id` runs through
  `tests/tools/run-longtail.sh` (`tests/tools/longtail-areas.txt`).
- The spec is the Payment Request API (`tests/wpt/interfaces/payment-request.idl`).
- The same file also exists at
  `payment-request/payment-request-ctor-pmi-handling.https.sub.html`; it fails
  for the same reason, so a pass moves one file in `payment-request/` too.

What the engine already has:

- `zip-js` has no `PaymentRequest` global, and no payment module at all. A test
  that reads the constructor gets `ReferenceError: PaymentRequest is not
  defined`, which is why all four tests fail.
- The URL parser of the `whatwg-url-parser` brick is reachable from `zip-js`
  through `zip-net` (`src/url_api.rs` already uses it for `URL`). It parses
  HTTPS URLs, IDN hosts, ports, credentials and whitespace the way the URL PMI
  rule needs.
- `.https.sub.html` runs over the HTTPS listener of `zip-wpt-harness`, and the
  server substitutes `{{domains[nonexistent]}}`, so the test sees a secure
  context and real host names.
- `zip-js` installs a page API as a module with `install(scope)` (Rust or TS)
  and lazy globals through `js_modules::register_lazy`. Interfaces live in
  TypeScript fragments under `src/` and bundle through `scripts/bundles.json`
  (`agents/script-modules.md`).

What is missing:

- **The `PaymentRequest` interface.** Constructor exposed on `Window` in a
  secure context (`[SecureContext, Exposed=Window]`), with WebIDL argument
  conversion for `sequence<PaymentMethodData>` and `PaymentDetailsInit`.
- **The PMI check.** Parse and classify `supportedMethods` as either a valid
  standardized PMI or a valid URL PMI, and throw `RangeError` otherwise.
- **The rest of the Payment Request API.** `show`, `abort`, `canMakePayment`,
  `id`, shipping attributes, `onpaymentmethodchange`,
  `PaymentResponse`, `PaymentMethodChangeEvent` and
  `PaymentRequestUpdateEvent`. The suite has cases for them in
  `payment-request/`, but none of the four tests of this area reach them.

## Decisions, before any code

1. **Implement only what the area's suite tests, in the spec's shape.** The
   `PaymentRequest` constructor converts its arguments, validates each
   `supportedMethods` PMI, validates `details.total` and then builds the
   object. The other methods and attributes are out of this plan: leave them
   out and record the gap in
   [`conformance/gaps.md`](../conformance/gaps.md). Do not add `show`, `abort`
   or a payment sheet with no case to drive them.
2. **PMI validation follows the Payment Request spec, not the test shape.**
   - First parse `supportedMethods` (after WebIDL `DOMString` conversion, so
     a one-element array becomes its string) with the WHATWG URL parser.
   - If it parses as an absolute URL, it is a URL-based PMI: the scheme must be
     `https`, the username and password must be empty, and the port must be
     valid. Otherwise throw `RangeError`.
   - If it does not parse as a URL, it is a standardized PMI: it must match
     `^[a-z][a-z0-9]*(-[a-z][a-z0-9]*)*$` (lowercase letter first, then
     lowercase letters or digits in single-hyphen-separated groups; no
     leading/trailing hyphen, no double hyphen, no uppercase, no spaces, no
     `?`, `://` or other suffix).
   - Do not special-case the names in the test (`secure-payment-confirmation`,
     `basic-card`, ...). A syntactically valid PMI is kept even when Zip
     supports no handler for it.
3. **Keep the change in `zip-js` only.** The URL parser is already there
   through `zip-net`; no `zip-net`, `zip-engine`, `zip-ffi` or `zip-shell`
   change is needed for the area to reach 100 %.
4. **No new brick.** This needs the realm, the WebIDL conversion and the
   `Window` global, so by
   [`brick-chain-plan.md`](brick-chain-plan.md) it stays in the engine.

## Phase 0: a fresh baseline

No behavior change. Only honest numbers.

- Run the area through the longtail runner (or the harness with `--out
  target/wpt.payment-method-id.results --details`) and compare with
  `tests/zip-expectations/wpt.payment-method-id.expectations` using
  `--complete`.
- Confirm the per-test detail (`4 tests, 0 passed, 4 failed`) and that the
  first failure names the missing `PaymentRequest` global.
- Note that `cargo build` of `zip-js` needs Node.js in `PATH` and
  `npm ci` in `zip-js/` (the build script runs `node scripts/build.mjs`); on a
  machine without Node, do the build and test through a branch in CI.

Gate: `zip-conformance compare --complete` is green on the baseline and the
two fast suites (`url/`, html5lib) stay green.

## Phase 1: the `PaymentRequest` interface and the PMI check

1. **Install a `payment` module.** Add `zip-js/src/payment/` (a TypeScript
   fragment plus a small Rust `install`/`install_lazy` entry, following
   `crypto.rs` / `src/crypto.ts`) and its bundle entry in
   `scripts/bundles.json`. Register `PaymentRequest` as a lazy global of the
   page realm only (not worker realms), and only when the realm is a secure
   context if the realm already tracks that flag; otherwise expose it in page
   realms and record the secure-context exposure gap.
2. **WebIDL conversion in the constructor.** `methodData` is a sequence of
   `PaymentMethodData`: read each item's `supportedMethods` (required, throws
   `TypeError` when missing), convert it to a string (arrays stringify with a
   comma, which makes `["secure-payment-confirmation"]` valid and
   `["visa","mastercard"]` invalid), and read the optional `data` object.
   `details` is a dictionary with a required `total` and required
   `amount.currency` / `amount.value`; missing required members throw
   `TypeError`. `options` is optional. The constructor must not throw for the
   valid inputs of the test.
3. **The PMI check.** Implement the classifier above in the TypeScript
   module, using a small host function that returns the parsed URL parts of
   `supportMethods` from the `whatwg-url-parser` brick through `zip-net`
   (scheme, username, password, port and whether the input is an absolute
   URL). Keep the host function narrow: it takes the string and returns a
   plain record, so no URL type crosses into the realm.
4. **Throw order.** Validate each `supportedMethods` before reading `details`
   when the spec's constructor steps do; verify the error kind against the
   test (`RangeError` for a bad PMI, `TypeError` for a wrong WebIDL type).
5. **Store the validated methods on the object** (internal slots behind the
   interface's private state), so a later phase can build on them without
   re-parsing.
6. **Record the gap.** Note in `docs/conformance/gaps.md` that
   `PaymentRequest` exists for construction and PMI validation only: `show`,
   `abort`, `canMakePayment`, `PaymentResponse`, `PaymentMethodChangeEvent`
   and the payment sheet are not implemented.

Gate: `payment-method-id/payment-request-ctor-pmi-handling.https.sub.html`
before and after. Then run one related gate: the matching
`payment-request/payment-request-ctor-pmi-handling.https.sub.html` and the
`payment-request/constructor_convert_method_data.https.html` detail line, to
see what moves and to confirm no new time-out in `payment-request/`.

## Phase 2: record and completion

- After phase 1 the file passes whole: 1 pass, 0 fail, 0 skip, 0 remaining.
- Remove the `fail` line from
  `tests/zip-expectations/wpt.payment-method-id.expectations` (and update the
  `payment-request/` expectation line for the same file only if its counts
  changed on the fresh run).
- Regenerate `docs/conformance/payment-method-id.md` from the fresh run with
  `tests/tools/conformance-pages.py`, and update the global table in
  `docs/conformance/README.md` if the whole score moves.
- Update `zip-js/AGENTS.md` or the topic file under `zip-js/agents/` that
  owns the new module in `agents/script-modules.md`, and the
  `roles/interfaces` topic if exposure rules are recorded there.
- Run `cd zip-js && npm run build && npm run verify`, `cargo fmt --all --
  --check`, `cargo clippy --workspace --all-targets -- -D warnings`, the
  TypeScript build, and the two fast suites.

## Work order

| Step | Gate (run before and after) | Expected gain |
|---|---|---|
| 0. Fresh baseline | `payment-method-id/` run and compare | exact counts, 4 failing tests confirmed |
| 1. `PaymentRequest` global + constructor | the area file | `ReferenceError` gone; conversion errors surface |
| 2. PMI classifier (URL + standardized) | the area file | 4/4 tests pass, 1 file pass |
| 3. Record sync | full area compare and record pages | 1 pass, 0 fail; gap recorded |

Every step keeps the same ritual as the other areas: the filtered run before
the change is the failing test (§16), then the touched crate's checks, the
area compare, and the expectation file and record updated in the same change.
The two fast suites stay green before every commit.

## Risks

- **Over-building the Payment Request API.** Only construction and PMI checks
  are tested here. A payment sheet, a browser-side handler or network
  manifests are out of scope and would be speculative; record them as gaps.
- **A loose or wrong PMI grammar.** The test has 30 invalid standardized
  values and 9 invalid URL values. Follow the spec regex and let the URL
  parser decide URL cases; do not hand-roll URL validation in TypeScript.
- **Array stringification of `supportedMethods`.** The WebIDL conversion runs
  before the check: `["secure-payment-confirmation"]` must pass and
  `["visa","mastercard"]` must throw `RangeError`. Do not reject non-string
  values early.
- **Exposing `PaymentRequest` in worker realms.** `payment-request-not-exposed`
  checks that it is `[Exposed=Window]`; keep the lazy global in page realms
  only.
- **The build needs Node.js.** `zip-js/build.rs` fails without `node` and
  `npm ci`; plan the local run or use a branch CI job (`job=typescript` or
  the longtail job) when the machine has no Node.

## Done when

- `zip-conformance compare --complete` is green for `payment-method-id/` with
  the file passing whole (1 pass, 0 fail).
- `docs/conformance/payment-method-id.md` and the global table carry counts
  from the fresh run.
- Workspace checks, the `zip-js` build and the two fast suites pass.
- The unimplemented parts of the Payment Request API are recorded in
  [`conformance/gaps.md`](../conformance/gaps.md), and no upstream case was
  edited.

## Not this plan

- `PaymentRequest.show`, `abort`, `canMakePayment`, `id`, shipping
  attributes, events, `PaymentResponse`, `PaymentMethodChangeEvent`,
  `PaymentRequestUpdateEvent`, `payment-method-basic-card/`,
  `payment-method-manifest/`, `secure-payment-confirmation/` and
  `web-based-payment-handler/`: their cases live in other areas and stay
  recorded failures until a later plan.
- Service worker payment handlers and connection-allowlist payment manifest
  cases.
- Any brick under `third-party/`: the URL parser already exists there and is
  called through `zip-net`.
