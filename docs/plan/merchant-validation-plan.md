# The merchant-validation work plan

This plan brings the `merchant-validation/` area from its recorded baseline to
100 % of its in-scope test files at the pinned WPT revision. The test rules
stay in §16 ([`07-testing.md`](../07-testing.md)): the suite is the test, no
upstream case changes, and every count comes from a run. The engine boundary
stays in [`03-architecture.md`](../03-architecture.md): `MerchantValidationEvent`
and the `onmerchantvalidation` attribute are page APIs of the realm in `zip-js`,
`zip-ffi` and the shell see nothing new, and no native payment code is added.

## Status

Done on 2026-12-23 at pin `3d7a5a5`: all four phases. `MerchantValidationEvent`
and `PaymentRequest.onmerchantvalidation` exist in the `payment` module, the
area passes whole (**4 files, 17 tests**), the expectation file has no `fail`
line, and the record pages and `docs/conformance/gaps.md` are updated. The
secure-context check moved into `payment::install_lazy` in Rust, because a lazy
global accessor is an own property of the window and would make
`"MerchantValidationEvent" in Window` true in an insecure realm where the
interface must be absent.

Original baseline: no `MerchantValidationEvent` interface and no
`onmerchantvalidation` attribute existed in `zip-js` at pin `3d7a5a5`.
`PaymentRequest` existed for construction and payment method identifier (PMI)
validation only (`zip-js/src/payment.ts`, `zip-js/src/payment.rs`; see
[`payment-method-id-plan.md`](payment-method-id-plan.md)), and the six payment
event classes (`PaymentMethodChangeEvent`, `PaymentRequestUpdateEvent`,
`MerchantValidationEvent`, ...) were all absent.

## Where merchant-validation stands

Taken from `tests/zip-expectations/wpt.merchant-validation.expectations` and
`docs/conformance/merchant-validation.md` at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753` on 2026-12-22:

- **4 test files: 1 pass, 3 fail, 0 skip, 0 not run; 3 remaining** (0.0 % of
  all remaining):
  - `merchant-validation/constructor.tentative.http.html` passes (it is not in
    the expectation file): in an insecure context
    `assert_false("MerchantValidationEvent" in Window)` holds only because the
    global does not exist at all. It must stay passing after Phase 1.
  - `merchant-validation/complete-method.tentative.https.html`
    (`1 tests, 0 passed, 1 failed`). It builds
    `new MerchantValidationEvent("test")` and calls `event.complete("")`,
    expecting a `InvalidStateError` `DOMException` because a script-built event
    has `isTrusted` false.
  - `merchant-validation/constructor.tentative.https.html`
    (`11 tests, 0 passed, 11 failed`). It checks:
    - `new MerchantValidationEvent("test")` works in a secure context;
    - with an `EventInitDict` (`bubbles`, `cancelable`, `composed`), the event
      copies those flags, `isTrusted` is false, `target` is null and `type` is
      the given string;
    - the event can be dispatched on a `PaymentRequest` (it is an event
      target and its `addEventListener` receives a script-built event);
    - `validationURL` is an IDL attribute: `https://pass.com` reads back as
      `https://pass.com/` (URL parsing normalises it);
    - an invalid URL (`http://[`) throws `TypeError` at construction;
    - relative `validationURL` values (`""`, `"."`, `"/test"`) resolve against
      `document.location.href`;
    - with a `<base href="https://pass.com">` added to `document.head`, the
      relative value `pass` resolves to `https://pass.com/pass` (the base is
      removed afterwards);
    - `methodName` is an IDL attribute, defaults to `""`, and accepts valid
      PMIs: the URL form (`https://example.com/pay?version=1`, ...), the
      standardized form (`secure-payment-confirmation`), and the empty string
      as the default value;
    - invalid PMIs throw `RangeError`: Unicode outside the valid ranges
      (`secure-💳`, `¡secure-*-payment-confirmation!`), uppercase
      (`Secure-Payment-Confirmation`), `http://user:pass@example.com/pay`
      (wrong scheme, credentials) and `unknown://example.com/pay`.
  - `merchant-validation/onmerchantvalidation-attribute.https.html`
    (`4 tests, 0 passed, 4 failed`). It checks:
    - `assert_idl_attribute(request, "onmerchantvalidation")` on a
      `PaymentRequest`;
    - the attribute is a handler for the `"merchantvalidation"` event, both
      with a plain `Event` and with a `MerchantValidationEvent`;
    - the attribute handler and an `addEventListener` listener both receive the
      same event object.
- The expectation file has the three `fail` lines for the failing files; the
  insecure `.http.html` file is a pass.

The spec is Merchant Validation
(`https://w3c.github.io/merchant-validation/`), originally part of the Payment
Request API. The pinned `tests/wpt/interfaces/` has **no** `merchant-validation.idl`
and WPT's `payment-request.idl` also omits `MerchantValidationEvent` and
`PaymentRequest.onmerchantvalidation`. The interface shape therefore comes
from the spec and the cases:

- `[SecureContext, Exposed=Window] interface MerchantValidationEvent : Event`
  with `constructor(DOMString type, optional MerchantValidationEventInit
  eventInitDict = {})`, readonly `USVString validationURL`, readonly
  `DOMString methodName`, and `undefined complete(MerchantValidationResponse
  merchantSession)`;
- `dictionary MerchantValidationEventInit : EventInit { USVString validationURL
  = ""; DOMString methodName = ""; }`;
- `PaymentRequest` gains `attribute EventHandler onmerchantvalidation`.

What the engine already has:

- `zip-js/src/payment.ts` (TypeScript bundle entry `src/payment.js`) and
  `zip-js/src/payment.rs`: the `PaymentRequest` class, installed lazily in
  page and frame realms only, gated on `isSecureContext === true`, and the
  host function `__zipPaymentMethodValid(value)` that classifies a PMI with
  the `whatwg-url-parser` brick through `zip-net` (`https` URL without
  credentials, or the lowercase standardized form).
  `PaymentRequest.prototype` already inherits `EventTarget.prototype`.
- The `Event` class and the `on*` handler pattern: `zip-js/src/events/`
  defines `Event`, the `isTrusted` unforgeable accessor (false for
  script-built events, true only when the host marks the event) and
  `EventTarget.prototype.addEventListener` / `removeEventListener` /
  `dispatchEvent`. `audio_session.ts` shows the hand-rolled handler pattern
  used by a standalone bundle (a `WeakMap` plus a getter/setter pair that
  adds and removes a listener), and `events/js/listeners/handlers.ts` has the
  generic `installHandler(proto, name)` used by `EventSource`, `WebSocket` and
  `WebTransport` for their `on*` attributes.
- `document.baseURI` reflects the document base URL including a `<base href>`
  in the head, and the `URL` global exists in page and frame realms.
- `zip-js` can throw a realm `DOMException` with a given name (used by the
  DOM and payment code); `InvalidStateError` is already constructed elsewhere.
- The harness serves `.https.` files over its HTTPS listener, so their realms
  report `isSecureContext === true`; `.http.` pages report `false`.
- `merchant-validation` runs through `tests/tools/run-longtail.sh` and
  `tests/tools/run-subdir.sh` (`tests/tools/longtail-areas.txt`, 20 second per
  file limit). `tests/tools/run-subdir.sh --list merchant-validation` shows
  one scope, `merchant-validation/`.

What the engine is missing:

- **The `MerchantValidationEvent` interface**, its constructor, the
  `validationURL` and `methodName` getters and the `complete` method.
- **`PaymentRequest.prototype.onmerchantvalidation`**.
- **The argument rule for `complete`.** The spec declares
  `complete(MerchantValidationResponse merchantSession)`, but the pinned case
  calls `event.complete("")` on an untrusted event and expects
  `InvalidStateError`. The implementation must therefore check `isTrusted`
  before it converts or validates the argument, so a bogus argument type does
  not hide the state error.
- **An empty `methodName` rule.** The default `""` is accepted for
  `MerchantValidationEvent.methodName`, while `PaymentRequest`'s
  `supportedMethods` must keep rejecting the empty string as it does today.
- **No IDL harness in the area.** The 4 files are plain `testharness.js`
  cases; nothing checks interface descriptor shape except the two
  `assert_idl_attribute` calls (`validationURL`, `methodName`,
  `onmerchantvalidation` must be `in` the object).

## Decisions, before any code

1. **Extend the `payment` module, no new bundle.** Add the
   `MerchantValidationEvent` class and the `onmerchantvalidation` attribute to
   `zip-js/src/payment.ts` and keep the bundle entry `src/payment.js`. Install
   both `PaymentRequest` and `MerchantValidationEvent` through the same lazy
   installer, so accessing either name first installs both, and only in a
   secure page or frame realm (`isSecureContext === true`). No worker realm
   gets them (`[Exposed=Window]`).
2. **Keep the PMI rule in Rust and add only the empty-string exception in
   JavaScript.** Reuse `__zipPaymentMethodValid` for `methodName`: treat `""`
   as valid before calling the host function, and throw `RangeError` for any
   other value the host rejects. Do not loosen `valid_identifier` itself,
   because `PaymentRequest` construction and the `payment-method-id/` cases
   depend on it rejecting `""`.
3. **Resolve `validationURL` with the realm's `URL` and `document.baseURI`.**
   At construction, convert the `validationURL` dictionary member to a string
   and parse it with `new URL(value, base)` where `base` is
   `document.baseURI` (falling back to `document.location.href` when the
   document is absent). Store the resolved `href`. A `TypeError` from the URL
   parser becomes the constructor's `TypeError`. Read `document.baseURI` at
   construction time, never at module load: the `<base>` case adds and removes
   a `<base>` element around the call.
4. **`complete` checks trust first.** The method exists with the right
   `name` (`"complete"`) and `length` (1). Its first step reads
   `this.isTrusted`; when it is not `true`, throw a realm `DOMException` with
   name `InvalidStateError` before any argument conversion, which is what the
   pinned case asserts. Zip has no payment sheet, so a trusted event is never
   built and the rest of `complete` stays unimplemented; record that gap in
   [`conformance/gaps.md`](../conformance/gaps.md). Do not add the
   `MerchantValidationResponse` dictionary or a merchant session fetch.
5. **Wire `onmerchantvalidation` as a real event handler attribute.** Define
   `onmerchantvalidation` on `PaymentRequest.prototype` with a getter that
   returns the current handler (or `null`) and a setter that accepts a
   function or non-callable (`null`), stores it and adds or removes a
   `"merchantvalidation"` listener with `addEventListener` /
   `removeEventListener`. Follow the `audio_session.ts` pattern with named
   getter/setter functions (`get onmerchantvalidation`, length 0;
   `set onmerchantvalidation`, length 1), making one `WeakMap` from request
   object to handler. Do not special-case the event type: a plain `Event` and
   a `MerchantValidationEvent` both reach the handler and the listener.
6. **Model the event as an `Event` subclass.** Build the class from
   `globalThis.Event` at install time (prototype chain
   `MerchantValidationEvent.prototype -> Event.prototype`), call the `Event`
   constructor from the subclass constructor, copy `validationURL` and
   `methodName` into the event state, define the two getters on the prototype,
   `Symbol.toStringTag = "MerchantValidationEvent"`, correct constructor
   `name`/`length` and the inherited `isTrusted` false. Do not call any
   internal trust-mark hook: a script-built event must read `isTrusted ===
   false` and must be dispatchable on a `PaymentRequest`.
7. **No brick, no dependency, no shell.** No crate under `third-party/`,
   `zip-net`, `zip-ffi` or `zip-shell` changes. The URL parser and the PMI
   classifier are already reachable.
8. **Do not touch other areas' records.** `payment-request/` shares
   `PaymentRequest` and its `idlharness.https.window.js` constructs
   `new MerchantValidationEvent("merchantvalidation")` as an object for the
   IDL test (which has no IDL declaration for it in the pinned checkout). Use
   `payment-request/` and `payment-method-id/` as regression gates and update
   only `merchant-validation/`'s expectation file from its own run.

## Phase 0: a fresh baseline and prerequisite check

No behavior change. Only honest numbers and the first failure messages.

- Run `tests/tools/run-subdir.sh merchant-validation` (or
  `cargo run -p zip-wpt-harness -- merchant-validation --out
  target/wpt.merchant-validation.results --timeout 20 --details`), record wall
  time, and compare with
  `tests/zip-expectations/wpt.merchant-validation.expectations --complete`.
- Capture with `--details` the first failure of each of the three failing
  files: the missing `MerchantValidationEvent` global for the constructor and
  complete cases, and the missing `PaymentRequest` constructor or
  `onmerchantvalidation` attribute name for the handler case.
- Confirm in the realm and harness code:
  - the `.https.` cases see `isSecureContext === true` and the `.http.` case
    sees `false`, so the existing secure-context gate in `payment.ts` works
    for this area;
  - `new PaymentRequest(...)` returns an object whose `addEventListener` and
    `dispatchEvent` work with a script-built `Event` (the prototype is set to
    `EventTarget.prototype` but no `EventTarget.call` is made; check listener
    storage is keyed by target identity and not by a constructor slot);
  - `document.baseURI` picks up a `<base href>` appended to `document.head`
    and reverts when it is removed, as the constructor case expects;
  - `new URL(path, document.baseURI).href` gives the same strings as the test's
    `new URL(path, document.location.href).href` for `""`, `"."`, `"/test"` and
    `"pass"` under the base element;
  - the realm's `DOMException` helper can raise `InvalidStateError` with a
    message from the `payment` bundle;
  - `js_modules::register_lazy` accepts the second global name
    (`MerchantValidationEvent`) alongside `PaymentRequest` and runs the
    installer once for either.
- Gate: `zip-conformance compare --complete` is green on the baseline and the
  two fast suites (`url/`, html5lib) stay green.

## Phase 1: `MerchantValidationEvent` in `zip-js`

Add the interface, the constructor conversion and the `complete` method:

- In `zip-js/src/payment.rs`, register `MerchantValidationEvent` in the same
  lazy entry as `PaymentRequest` (both names, one installer) and install the
  class from the same bundle. Nothing else changes on the Rust side; the PMI
  host function stays `__zipPaymentMethodValid`.
- In `zip-js/src/payment.ts`:
  - keep the secure-context and page/frame-realm gate: when
    `isSecureContext !== true`, define neither `PaymentRequest` nor
    `MerchantValidationEvent`;
  - add a `MerchantValidationEvent` constructor:
    - `new.target` check and a required `type` argument (`TypeError` when
      called without `new` or without `type`, matching the `Event` class);
    - treat `eventInitDict` as a dictionary (undefined/null means `{}`);
    - convert `type` and `validationURL`/`methodName` as strings (symbols
      throw `TypeError` as WebIDL does);
    - resolve `validationURL` (default `""`) against the document base URL with
      `URL`, and throw `TypeError` when the URL is invalid (for example
      `http://[`);
    - validate `methodName` (default `""`): allow `""`; for any other value
      call the PMI host function and throw `RangeError` when it returns false;
    - call the `Event` constructor with the type and init so the inherited
      `bubbles`, `cancelable`, `composed`, `type`, `target = null` and
      `isTrusted = false` behave as the case checks;
    - store the resolved URL and method name in the event state and expose
      `validationURL` and `methodName` as enumerable getters on
      `MerchantValidationEvent.prototype`; add `constructor`,
      `Symbol.toStringTag`, constructor `name` and `length`, and the `name`
      and `length` of each getter and method;
    - add `complete(merchantSession)`: when `this.isTrusted !== true` throw a
      realm `DOMException` named `InvalidStateError`; the trusted branch stays
      a documented no-op with no payment sheet behind it.
  - install the class only when `Event` exists in the realm (it does in page
    and frame realms), and check the existing `PaymentRequest` constructor
    does not change.
- Register the class under the global property descriptor shape the other
  interfaces use (`writable: true`, `enumerable: false`, `configurable: true`).

Gate: `merchant-validation/constructor.tentative.https.html` passes whole
(11/11) and `merchant-validation/complete-method.tentative.https.html` passes
whole (1/1); `merchant-validation/constructor.tentative.http.html` stays
passing (1/1) because the interface is absent in an insecure realm. Also run
`payment-method-id/` to confirm `PaymentRequest` construction and PMI checks
still pass.

## Phase 2: the `onmerchantvalidation` handler attribute

- Add `onmerchantvalidation` to `PaymentRequest.prototype` in
  `zip-js/src/payment.ts`, with the `WeakMap` from request to handler and a
  named getter/setter pair (`get onmerchantvalidation` length 0, `set
  onmerchantvalidation` length 1). The setter removes the previous
  `"merchantvalidation"` listener before adding the new one, stores `null` for
  a non-callable value and clears the listener.
- The getter returns the stored handler or `null`. The handler receives the
  dispatched event object itself (`event === evt`), whether it is a plain
  `Event` or a `MerchantValidationEvent`, and the same event reaches an
  `addEventListener("merchantvalidation", ...)` listener.
- Keep the attribute present on every `PaymentRequest`, including one built
  before the test sets the property.
- Document the attribute and the event class in `zip-js/agents/script-modules.md`
  (the `payment` entry) and in `zip-js/agents/events.md` where the event
  classes are listed.

Gate: `merchant-validation/onmerchantvalidation-attribute.https.html` passes
whole (4/4), and all four files of the area pass.

## Phase 3: record and completion

- After the full `merchant-validation` run the area is **4 pass, 0 fail, 0
  skip, 0 not run** (100 %). Remove the three `fail` lines from
  `tests/zip-expectations/wpt.merchant-validation.expectations`; the insecure
  file keeps its pass state without a line.
- Regenerate `docs/conformance/merchant-validation.md` from the fresh run with
  `tests/tools/conformance-pages.py`, and update the global table in
  `docs/conformance/README.md` only if the whole-suite score moves (take the
  numbers from the run).
- Update [`conformance/gaps.md`](../conformance/gaps.md): `MerchantValidationEvent`
  exists with its constructor, `validationURL`, `methodName` and `complete`,
  and `PaymentRequest.onmerchantvalidation` exists, but no payment sheet or
  merchant-validation flow exists, so a trusted `MerchantValidationEvent` is
  never built and `complete` has no trusted path; `PaymentRequest.show`,
  `abort`, `canMakePayment`, `PaymentResponse`, `PaymentMethodChangeEvent`,
  `PaymentRequestUpdateEvent` and `onpaymentmethodchange` remain
  unimplemented.
- Run `cd zip-js && npm run build && npm run verify`, `cargo fmt --all --
  --check`, `cargo clippy --workspace --all-targets -- -D warnings`, the
  `merchant-validation` scope compare, the two fast suites (`url/` and
  html5lib), and the sibling regression scopes `payment-method-id/` and
  `payment-request/` compared on their own without changing their record.
- Gate: workspace checks green, fast suites green, `merchant-validation` 100 %,
  and no upstream case edited.

## Work order

| Step | Gate (run before and after) | Expected gain |
|---|---|---|
| 0. Fresh baseline and prerequisites | `merchant-validation` scope run `--details` and compare `--complete` | exact counts, first failures, dispatch and base-URL checks recorded |
| 1. `MerchantValidationEvent` class | `constructor.tentative.https.html`, `complete-method.tentative.https.html` | 2 more files pass, 12/12 tests |
| 2. `onmerchantvalidation` attribute | `onmerchantvalidation-attribute.https.html` | last file passes, 4/4 tests, 100 % |
| 3. Record sync and checks | whole area run, fast suites, workspace checks, sibling scopes | 4 pass, 0 fail; gaps recorded |

Every step follows the same ritual as the other areas: the filtered run before
the change is the failing test (§16), then the touched crate's checks
(`cargo fmt --check`, `cargo clippy -p zip-js --all-targets -- -D warnings`, the
`zip-js` TypeScript build and verify), the area compare, and the expectation
file and record updated in the same change. The two fast suites stay green
before every commit.

## Risks

- **Accepting the empty PMI everywhere.** The `methodName` default is `""` and
  must pass, while `PaymentRequest` `supportedMethods` must keep rejecting
  `""`. Add the empty-string exception in the `MerchantValidationEvent`
  constructor only; never inside `valid_identifier`.
- **A cached base URL.** The `<base>` case appends a `<base href>` to the head,
  constructs the event and removes the element. Resolve `validationURL` against
  `document.baseURI` at construction time; do not cache the document URL at
  module install.
- **Argument conversion before the trust check.** `complete("")` must throw
  `InvalidStateError`, not `TypeError`, even though the spec's argument type is
  `MerchantValidationResponse`. Check `isTrusted` first; do not invent a
  conversion that rejects the string.
- **Leaking the interface into an insecure context.** The `.http.html` case
  passes today because the global is missing. The new lazy registration must
  also stay behind `isSecureContext === true` in page and frame realms, and
  must never register in a worker realm.
- **Marking the event trusted.** `__zipTrustEvent` is for host-built events.
  A script-constructed `MerchantValidationEvent` must read `isTrusted` false
  and its `complete()` must throw `InvalidStateError`.
- **Dispatch on a prototype-only event target.** `PaymentRequest` inherits
  `EventTarget.prototype` without calling the `EventTarget` constructor. Phase
  0 confirms listener storage works by target identity; if it does not, fix
  the target setup in the payment module, not the shared event system.
- **Handler semantics.** The `onmerchantvalidation` setter must remove the
  previous listener and add exactly one; the third case checks that the
  attribute handler and an explicit listener both fire. Keep the handler
  object identity stable for the getter.
- **`payment-request/` side effects.** That area's `idlharness` constructs a
  `MerchantValidationEvent` as an object. It may start producing a different
  failure once the global exists; run the scope as a regression gate and do
  not edit its expectation file from this plan.
- **Adding a payment flow.** No pinned case needs a payment sheet, a merchant
  session fetch or a `MerchantValidationResponse` conversion. Leave them out
  and record the gap.

## Done when

- `zip-conformance compare --complete` is green for `merchant-validation/`
  with all four files passing whole; the area is **4 pass, 0 fail, 0 skip, 0
  not run** (100 %).
- `docs/conformance/merchant-validation.md` and the global table carry counts
  from the fresh run, and `tests/zip-expectations/wpt.merchant-validation.expectations`
  has no `fail` line left for the area.
- `zip-js/agents/script-modules.md` and `zip-js/agents/events.md` state the
  `payment` module extension and the event class, and
  `docs/conformance/gaps.md` states the missing payment flow and trusted
  `complete` path.
- Workspace checks, the `zip-js` build and verify, the two fast suites and the
  sibling regression scopes (`payment-method-id/`, `payment-request/`) pass,
  and no upstream case was edited.

## Not this plan

- A payment sheet, a merchant-validation network flow, `PaymentRequest.show`,
  `abort`, `canMakePayment`, `id`, the shipping attributes, `PaymentResponse`,
  `PaymentMethodChangeEvent`, `PaymentRequestUpdateEvent` and
  `onpaymentmethodchange`: their cases live in `payment-request/` and other
  areas and stay recorded failures until a later plan.
- `payment-method-basic-card/`, `payment-method-manifest/`,
  `secure-payment-confirmation/`, `web-based-payment-handler/` and the
  permissions-policy payment cases.
- Worker exposure of `PaymentRequest` or `MerchantValidationEvent`, a brick
  under `third-party/`, and any `zip-ffi` or shell API.

## Commands

```sh
tests/tools/run-subdir.sh --list merchant-validation
tests/tools/run-subdir.sh merchant-validation
cargo run -p zip-wpt-harness -- merchant-validation --out target/wpt.merchant-validation.results --timeout 20 --details
cargo run -p zip-conformance -- compare \
  --expectations tests/zip-expectations/wpt.merchant-validation.expectations \
  --results target/wpt.merchant-validation.results --complete
(cd zip-js && npm run build && npm run verify)
tests/tools/conformance-pages.py
```
