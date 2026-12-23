# The trust-tokens work plan

This plan brings the `trust-tokens/` area from its recorded baseline to 100 %
of its in-scope test files. The test rules stay in §16
([`07-testing.md`](../07-testing.md)): the suite is the test, no upstream case
changes, and every count comes from a run. The work is page JavaScript surface
in `zip-js` (the Private Token API of `trust-token-api.idl`); no `zip-net`,
`zip-engine`, `zip-ffi`, `zip-shell` or `third-party/` brick change is needed
for the pinned cases. Real token issuance, redemption and the network protocol
are recorded gaps because no pinned case in this area covers them.

## Status

Done on 2026-12-23 at pin `3d7a5a5`: phases 0 to 5. The shared `PrivateToken`
reader validates `RequestInit.privateToken` and
`XMLHttpRequest.setPrivateToken`; `Document.hasPrivateToken` and
`hasRedemptionRecord` resolve `false` for an active document and reject with
`InvalidStateError` from the document's realm when it is destroyed;
`HTMLIFrameElement.privateToken` reflects its content attribute in a secure
context. The full `trust-tokens/` run passes 3 of 3 files and all 15 tests.
The expectation file has no `fail` lines and the record pages are updated. The
validation-only and no-token-store limits are in
[`conformance/gaps.md`](../conformance/gaps.md).

## Where trust-tokens stands

Taken from `target/wpt.trust-tokens.results` and
`tests/zip-expectations/wpt.trust-tokens.expectations` at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753`:

- `trust-tokens/` holds **3 in-scope test files**: **0 pass, 3 fail, 0 skip,
  3 remaining**.
- `trust-tokens/end-to-end/has-trust-token-with-no-top-frame.tentative.https.html`
  (`1 tests, 0 passed, 1 failed`): reads `hasPrivateToken` on a cached
  `Document` of a removed iframe and expects a rejected promise with
  `InvalidStateError`.
- `trust-tokens/trust-token-parameter-validation.tentative.https.html`
  (`6 tests, 1 passed, 5 failed`): `new Request(url, { privateToken })` must
  throw `TypeError` for an unknown `refreshPolicy`, an empty `issuers` list,
  a non-string issuer, an invalid issuer URL and a non-secure issuer URL; an
  issuer of `http://localhost` must succeed.
- `trust-tokens/trust-token-parameter-validation-xhr.tentative.https.html`
  (`8 tests, 5 passed, 3 failed`): `request.setPrivateToken(...)` must throw
  `InvalidStateError` when the XHR is not open and when it has been sent, must
  apply the same `PrivateToken` validation as `Request`, and must accept
  `http://localhost` as an issuer. The 5 passes are vacuous: the missing
  method currently throws `TypeError` for the type checks.
- The area runs through `tests/tools/run-longtail.sh` and
  `tests/tools/run-subdir.sh` (`tests/tools/longtail-areas.txt`).
- The IDL (`tests/wpt/interfaces/trust-token-api.idl`) defines more than the
  three pinned files call: `enum RefreshPolicy`, `enum TokenVersion`,
  `enum OperationType`, `dictionary PrivateToken`, `RequestInit.privateToken`,
  `HTMLIFrameElement.privateToken`, `XMLHttpRequest.setPrivateToken`, and
  `Document.hasPrivateToken` / `hasRedemptionRecord`.
- Related but out of scope: the `permissions-policy/` cases that mention
  `privateToken` and `setPrivateToken`, and any `idlharness` for this IDL
  (none is pinned in `trust-tokens/`). They are not counted here.

What the engine already has:

- `Request` in `zip-js/src/net/js/intro/request.ts` validates `RequestInit`
  members with `TypeError` and stores the result in a per-object record; an
  unknown member such as `privateToken` is ignored.
- `XMLHttpRequest` in `zip-js/src/xhr/js/helpers/xhr.ts` has the ready-state
  checks (`readyState !== 1 || sent`) and the shared `domException` helper.
- `Document` methods live in `zip-js` under `src/bindings/document/`; a frame
  document has its own realm and is detached when its frame is removed.
- The URL parser (`new globalThis.URL`) and `isSecureContext` already exist;
  `mixed.ts` defines `isSecureContext` and other modules read it.
- The `trust-tokens` URL is `.https`, so the test documents have a secure
  context.

What is missing:

- **No `PrivateToken` conversion.** No shared validation of `version`,
  `operation`, `refreshPolicy` and `issuers`, and no potentially-trustworthy
  check for issuer URLs (`http://localhost` is accepted).
- **`Request` ignores `privateToken`.** Unknown `RequestInit` members are
  ignored, so no `TypeError` is thrown.
- **No `XMLHttpRequest.setPrivateToken`.** The method is absent; its state
  checks and validation do not exist.
- **No `Document.hasPrivateToken` / `hasRedemptionRecord`.** No promise is
  returned, and a destroyed document has no `InvalidStateError` path.
- **No `HTMLIFrameElement.privateToken` attribute.** The IDL member is not
  modeled.

## Decisions, before any code

1. **One shared `PrivateToken` reader in `zip-js`.** Put the WebIDL dictionary
   conversion in one module (for example `src/net/js/intro/private-token.ts`)
   and call it from both `Request` and `XMLHttpRequest.setPrivateToken`, so
   both surfaces accept and reject the same values with the same `TypeError`.
2. **Follow the WebIDL conversion order.** Convert `version` (required,
   `"1"`), `operation` (required, one of the three enum values),
   `refreshPolicy` (default `"none"`, one of two enum values), then `issuers`
   (`sequence<USVString>`). A missing required member, an unknown enum value,
   a non-sequence, a non-string item or a negative/NaN-length value throws
   `TypeError`.
3. **Validate issuers only for `send-redemption-record`.** An empty `issuers`
   sequence, an item that does not parse as an absolute URL, or an issuer URL
   that is not potentially trustworthy throws `TypeError`. `http://localhost`
   is potentially trustworthy and is accepted. `token-request` and
   `token-redemption` do not require issuers.
4. **Keep the request state private, and do not send anything for it.**
   `Request` stores the converted `PrivateToken` on its request record and
   exposes no new public attribute (the IDL adds no `Request.prototype`
   getter). `setPrivateToken` stores it on the XHR record. No network header,
   token store, or `zip-net` change is added: the pinned area tests parameter
   validation and document state only, and the real protocol has no pinned
   case. This limit goes in `docs/conformance/gaps.md`.
5. **XHR checks its own state first.** `setPrivateToken` throws
   `InvalidStateError` when `readyState` is not OPENED (1) or when the request
   has been sent, before converting the argument, exactly as the spec orders
   the steps. Reuse the existing `domException` helper.
6. **`hasPrivateToken` / `hasRedemptionRecord` return promises, not tokens.**
   Each converts the `USVString` issuer, rejects with `InvalidStateError` when
   the document has no active browsing context (a destroyed/detached frame
   document), and otherwise resolves to `false` because the engine stores no
   tokens. A rejected promise uses the realm's `DOMException` of the calling
   document's realm, which the harness checks against
   `frame.contentWindow.DOMException`.
7. **Model the remaining IDL surface minimally.** Add the `privateToken`
   attribute on `HTMLIFrameElement` as a reflected string property (with the
   secure-context gate as the IDL says) so the interface surface matches the
   spec; it has no network effect. Record that no pinned case exercises it.
8. **Do not add or change any upstream test, harness command or fake token
   store.** State that makes a test pass must come from the document lifecycle
   and parameter conversion only.

## Phase 0: a fresh baseline

No behavior change. Only honest numbers and the first failure messages.

- Check `git branch --show-current`, `git status` and uncommitted changes in
  the files this plan touches (`zip-js/src/net/js/intro/`,
  `zip-js/src/xhr/js/helpers/`, `zip-js/src/bindings/document/`); do not
  overwrite another agent's work.
- Run `tests/tools/run-subdir.sh trust-tokens` (or
  `cargo run -p zip-wpt-harness -- trust-tokens --out
  target/wpt.trust-tokens.results --timeout 20 --details`), record wall time,
  counts and the first failure of each file, and compare with
  `tests/zip-expectations/wpt.trust-tokens.expectations` using `--complete`.
- Gate: the baseline compare is green and the `url/` and html5lib fast suites
  stay green.

## Phase 1: shared `PrivateToken` conversion

- Add the `PrivateToken` reader and its tests through the ECMAScript/WebIDL
  rules of Decisions 2 and 3: enums, required members, default
  `refreshPolicy`, sequence conversion and issuer URL checks.
- Implement the potentially-trustworthy test for issuer URLs with the URL
  parser and the existing secure-context rules: `https:` and `http://localhost`
  (and loopback hosts) are accepted; `http://not-secure.com` and a relative
  or malformed URL throw `TypeError`. Do not depend on the test file's host.
- Gate: no test yet owns this module alone (level 3 only). The validation is
  proven by the Phase 3/4 runs; do not add a unit test.

## Phase 2: `Request` and `XMLHttpRequest` parameter validation

- In `Request`, read `init.privateToken` when it is present, convert it with
  the shared reader, and store it on the `RequestState` (extend `RequestInitLike`
  and `RequestState` types). A conversion failure throws `TypeError` from the
  constructor, as the other `RequestInit` members already do. Make sure a
  `Request` built from another `Request` does not lose the member without a
  spec reason; the pinned tests construct from a URL only.
- Add `XMLHttpRequest.prototype.setPrivateToken`: check OPENED and not sent
  (`InvalidStateError`), then convert and store on the XHR state (extend the
  XHR state type). Put the method on the prototype with the usual writable,
  configurable descriptor.
- Gate: `trust-token-parameter-validation.tentative.https.html` passes whole
  (6/6) and `trust-token-parameter-validation-xhr.tentative.https.html` passes
  all tests except any that need the document or remaining surface; run the
  whole `trust-tokens` scope and compare.

## Phase 3: `Document.hasPrivateToken` and `hasRedemptionRecord`

- Diagnose how a removed iframe's cached `Document` is represented in
  `zip-js` and how an active browsing context is detected (for example a
  detached document / missing window). The method must reject with
  `InvalidStateError` from the document's own realm when the document is no
  longer active, and resolve `false` otherwise.
- Add both methods to `Document.prototype` with promise returns and
  `USVString` issuer conversion. Do not return `true` for any issuer: the
  engine has no token or redemption-record store.
- Gate: `has-trust-token-with-no-top-frame.tentative.https.html` passes (1/1),
  and the two parameter-validation files stay green.

## Phase 4: remaining IDL surface

- Add `HTMLIFrameElement.privateToken` to the frame element interface with the
  `DOMString` attribute and the `[SecureContext]` exposure rule from the IDL.
  Keep it a reflected string attribute; it has no network behavior.
- Check whether `PrivateToken`/enum interface objects are needed by any pinned
  test; they are dictionary/enum types, not globals. Do not add extra globals
  that the IDL does not define.
- Gate: the whole `trust-tokens` scope passes, and the `iframe`/frame tests
  that use `HTMLIFrameElement` show no regression.

## Phase 5: record and completion

- After the full `trust-tokens` run, the area has **3 pass, 0 fail, 0 skip,
  0 remaining**. Remove the three `fail` lines from
  `tests/zip-expectations/wpt.trust-tokens.expectations` (leave the header
  lines).
- Regenerate `docs/conformance/trust-tokens.md` from the fresh run with
  `tests/tools/conformance-pages.py`, and update the global table in
  `docs/conformance/README.md` only with the numbers from that run.
- Update the `zip-js` topic file that owns the changed surface
  (`agents/xhr.md`, `agents/network.md` or the interface/document topic file)
  with the `PrivateToken` conversion rules, the XHR state order and the
  document promise behavior.
- Record the real limits in `docs/conformance/gaps.md`: no token issuance,
  redemption or storage; `hasPrivateToken` and `hasRedemptionRecord` always
  resolve `false`; issuer checking is client-side validation only; the
  `HTMLIFrameElement.privateToken` attribute keeps no state; the
  `permissions-policy/` private-state-token cases are out of this area.
- Run `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets
  -- -D warnings`, `npm run build` and `npm run verify` in `zip-js/`, the two
  fast suites, and the whole `trust-tokens` scope compare.
- Gate: checks green, no upstream case edited, and the expectation file,
  area page and gaps agree with the run.

## Work order

| Step | Gate (run before and after) | Expected gain |
|---|---|---|
| 0. Fresh baseline | `trust-tokens` scope run and compare with `--details` | counts match the record; first failures recorded |
| 1. Shared `PrivateToken` conversion | covered by phase 2/3 runs | one conversion path for enums, sequence and issuer URLs |
| 2. `Request` and XHR validation | `trust-token-parameter-validation*.https.html` | 6/6 and 8/8 tests pass |
| 3. Document methods | `has-trust-token-with-no-top-frame.tentative.https.html` | 1/1 test passes; destroyed document rejects `InvalidStateError` |
| 4. Remaining IDL surface | `trust-tokens` scope compare | `HTMLIFrameElement.privateToken` present |
| 5. Record sync | whole `trust-tokens` run and compare, workspace checks | 3 pass, 0 fail; expectation, page and gaps updated |

Every step follows the same ritual as the other areas: the filtered run before
the change is the failing test (§16), then the touched crate's checks
(`cargo fmt --check`, `cargo clippy -p zip-js --all-targets -- -D warnings`,
and the `zip-js` TypeScript build and verify), the area compare, and the
expectation file, record and topic docs updated in the same change. The two
fast suites stay green before every commit.

## Risks

- **Vacuous XHR passes.** Five XHR assertions currently pass because calling
  the missing method throws `TypeError`. After adding the method, a wrong
  state check or a missing `DOMException` type can turn them into failures.
  Check the exact error name and constructor realm, not just that something
  throws.
- **Wrong `DOMException` realm.** The destroyed-document test passes
  `frame.contentWindow.DOMException` as the expected type. The rejection must
  build its error from the document's realm, not from the top-level test
  realm.
- **Destroyed document detection.** A cached `Document` from a removed iframe
  must look inactive even though the JS wrapper still exists. Diagnose the
  real lifecycle flag; do not compare against `document` or catch missing
  fields heuristically.
- **Issuer URL trust rule.** `http://localhost` must pass and
  `http://not-secure.com` must fail; a scheme-only `https:` check would fail
  the localhost case, and a permissive URL parse would fail the relative-URL
  case. Use the URL parser plus the existing potentially-trustworthy helper.
- **Over-building the API.** There is no pinned case for real tokens, network
  headers or permissions policy. A fake token store or request header would be
  speculative and untested; keep validation and state only and record the gap.
- **IDL surface growth without tests.** `idlharness` is not pinned in this
  area; add only the IDL members named in `trust-token-api.idl` and verify the
  affected frame/document behavior by reading it, not by claiming a test ran.

## Done when

- `zip-conformance compare --complete` is green for `trust-tokens/` with all
  three files passing whole (3 pass, 0 fail, 0 skip, 0 remaining).
- `tests/zip-expectations/wpt.trust-tokens.expectations` has no `fail` lines,
  and `docs/conformance/trust-tokens.md` and the global table carry counts
  from the fresh run.
- `zip-js` invariants and `docs/conformance/gaps.md` state the validation-only
  and no-token-store limits.
- Workspace checks, the `zip-js` build and verify, and the two fast suites
  pass, and no upstream case was edited.

## Not this plan

- Real Private State Token issuance, redemption, storage or the network
  protocol; no pinned case in `trust-tokens/` covers them.
- The `permissions-policy/` private-state-token issuance and redemption cases,
  which belong to their own area and expectation file.
- Any `zip-net`, `zip-engine`, `zip-ffi`, `zip-shell` or `third-party/`
  change: the pinned area needs only the page JavaScript surface.
