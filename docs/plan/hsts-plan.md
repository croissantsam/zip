# The hsts work plan

This plan brings the `hsts/` area from its recorded baseline to its final state
and adds the minimum real HSTS behavior the suite asks for. The test rules stay
in §16 ([`07-testing.md`](../07-testing.md)): the suite is the test, no upstream
case changes, and every count comes from a run. The state belongs in the HTTP
client of `zip-net`, beside cookies and the cache; the page, engine and shell
only pass the request context the client reads. No `zip-ffi` or `zip-shell`
change is needed, and no brick under `third-party/` is involved.

## Status

Done on 2026-12-22 at pin `3d7a5a5ccb0373abe7072dab20be08072ac99753`:
`hsts/third-party-subframe-hsts-upgrade.tentative.sub.html` passes whole (1
pass, 0 fail, 0 skip, 0 remaining).

- The timeout was a frame script issue, not HSTS: the first script's
  `document.write` replaced the frame document and detached the second script
  that registered the `load` message handler. A frame document now marks its
  initial parse-script run so `document.write` appends to the body.
- `zip-net` has `src/hsts.rs`: a bounded in-memory host store and
  `Strict-Transport-Security` parser, aged by `Client::advance_time`. Responses
  over verified `https:` set it; `http:` requests to a known host are rewritten
  to `https:` before the cache and at every redirect hop. A cross-site
  child-frame navigation is not upgraded, which is the behavior the one pinned
  case checks.
- The positive upgrade path has no pinned WPT case. A throw-away program over
  `HstsStore` checked parsing, clamping, `includeSubDomains`, `max-age=0`,
  invalid and repeated `max-age`, and expiry; the end-to-end upgrade is not
  exercised by the suite. The limits are recorded in
  [`conformance/gaps.md`](../conformance/gaps.md).

## Where hsts stands

Taken from `target/wpt.hsts.results` and
`tests/zip-expectations/wpt.hsts.expectations` at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753`:

- `hsts/` holds **1 in-scope test file**: **0 pass, 1 fail, 0 skip, 1
  remaining** (0.0 % of all remaining).
- The only test is
  `hsts/third-party-subframe-hsts-upgrade.tentative.sub.html`
  (`1 tests, 0 passed, 0 failed, 1 timed out, 0.5s`). It is a document test
  served over HTTP from the primary host. Its flow is:
  1. `promise_setup` fetches `hsts.py?set` on the HTTPS **alt** origin. The
     handler answers `200` with `Access-Control-Allow-Origin: *` and
     `Strict-Transport-Security: max-age=60`.
  2. The test appends a hidden iframe whose `src` is
     `/hsts/resources/is-upgraded.html` on the HTTP **alt** origin. The
     top-level page is on the primary host, so this is a cross-site
     (third-party) child frame.
  3. The frame document runs a script that posts
     `{name: 'iframe-protocol-check', protocol: location.protocol}` to
     `window.parent` on `load`.
  4. The test resolves only if the parent receives that message from
     `iframe.contentWindow` with `protocol === 'http:'`. A failed fetch or a
     wrong protocol rejects the test; no message at all times it out.
  5. `t.add_cleanup` fetches `hsts.py?remove` (`max-age=0`).
- The test is tentative: it asserts that an HSTS upgrade does **not** apply to
  a third-party subframe. It does **not** assert that an HSTS upgrade ever
  happens. With no HSTS implementation, a working frame and message path would
  make this single case pass without testing the positive upgrade path.
- The area runs through `run-longtail.sh` and `tests/tools/run-subdir.sh`
  (`tests/tools/longtail-areas.txt`). The expectation line names `@wpt.hsts`.
- Related but out of scope: `signed-exchange/sxg-hsts.tentative.html` is a
  `signed-exchange/` case with its own expectation file, not part of this
  plan.

What the engine already has:

- `zip-net`'s `Client` is shared by all requests of a page through an `Arc`,
  owns `Mutex`-protected state (cookie jar, cache, preflight cache), uses
  `rustls` for `https:`, trusts the suite CA through `with_root_certificate`,
  and maps suite host names to loopback through `with_host_suffix`. The
  harness serves two HTTP and two HTTPS loopback ports and maps the suite's
  primary, subdomain and alt hosts.
- The harness serves `.sub.` pages with `{{...}}` substitution, runs the
  Python `hsts.py` handler, and has a frame loader over the `zip-net` client.
  Its page network trusts the suite certificate, so the HTTPS alt fetch is
  expected to verify.
- Frame navigations carry a `FetchMetadata` built from the referrer origin,
  the target URL, the destination and the navigation flag; `Sec-Fetch-Site`
  is already `cross-site` for a primary-host page that frames the alt host.
  Frame requests also carry a `StorageAccessContext` with top-level origin,
  document origin and access flag.
- `Client::advance_time` moves the cache and preflight clocks for the harness.

What is missing:

- **No Strict-Transport-Security parser or state.** No response path reads the
  field, no host is remembered as an HSTS host, and no request is rewritten
  from `http:` to `https:`.
- **No third-party exemption.** The rule the tentative case checks has no
  code to apply.
- **No proof that the case reports at all.** The current record is a timeout
  with no message. That must be diagnosed before HSTS code can be judged: the
  message path, the cross-site frame load, `e.source === iframe.contentWindow`,
  or the HTTPS alt fetch may be the blocker.

## Decisions, before any code

1. **Keep the HSTS store in `zip-net`'s `Client`, behind a lock.** It is page
   state like the cookie jar, shared by `fetch`, XHR, frame loads and
   navigation through the same client. No engine, JS realm, shell or FFI type
   is added. `Client::advance_time` also advances the HSTS clock so a harness
   that compresses timers ages entries consistently.
2. **Bounded and in-memory only.** Store at most 1,024 host entries; evict
   expired entries first and the oldest entry when full. No disk persistence,
   no preload list, no profile sharing. The state lives as long as the client.
3. **Read the header only from a secure response.** Process
   `Strict-Transport-Security` only on a final or redirect response that was
   received over `https:` after TLS verification. Ignore it on `http:` and on
   a response failed by the client. Parse `max-age` as delta-seconds and
   `includeSubDomains` as a case-insensitive directive; ignore a field with no
   valid `max-age`, with more than one `max-age`, or with an unparsable value.
   `max-age=0` removes the host entry. Clamp an accepted lifetime to one year
   so a wild value cannot pin state forever. Key by lowercased host.
4. **Rewrite in the client, before the connection and on every hop.** An
   `http:` request whose host matches an HSTS entry is changed to `https:`
   before the cache lookup, the connection, and each redirect hop's send, so
   the effective URL, `Host`, origin, referrer calculation, cache key and
   progress URL all describe the upgraded request. For the port, follow RFC
   6797 §8.3: a default HTTP port becomes the default HTTPS port, while an
   explicit non-default port stays as written. Do not create a redirect
   response or expose an upgrade to the page.
5. **Apply the tested third-party exception, and only that exception.** Do not
   upgrade a child-frame navigation (`destination` `document`, `iframe`,
   `frame` or `object`) whose target site differs from the embedding page's
   site (existing `FetchMetadata.site == "cross-site"` or the frame's
   top-level origin against the target). Top-level navigations, which have no
   embedding page (`site == "none"`), and same-site and same-origin frames
   keep the upgrade. Reuse the metadata and storage-access context already on
   the request; do not add a test-only flag or a JavaScript bypass.
6. **The harness stays honest.** The test driver gets no HSTS command. State
   is created only by a real set response through the client and removed only
   by a real `max-age=0` response. A timeout is fixed by finding the real
   frame/message or fetch defect, not by skipping the frame or injecting the
   message.
7. **The positive upgrade path has no pinned case.** The single `hsts/` case
   checks only the third-party exemption. Implement parsing, storage and the
   upgrade rule because the exemption is meaningless without them and because
   the field is part of the HTTP client's contract, then record the untested
   positive path in [`conformance/gaps.md`](../conformance/gaps.md). Do not add
   a committed test of our own; if a local check is useful, keep it outside
   the checkout and delete it.

## Phase 0: a fresh baseline

No behavior change. Only honest numbers and the first failure details.

- Run `tests/tools/run-subdir.sh hsts` (or
  `cargo run -p zip-wpt-harness -- hsts --out target/wpt.hsts.results
  --timeout 20 --details`) with no parallel edits, and record wall time,
  counts and the first failure message. Compare with
  `tests/zip-expectations/wpt.hsts.expectations` using `--complete`.
- Check whether the checkout still builds and whether the existing
  uncommitted changes in the workspace touch the same files. Do not overwrite
  them; coordinate or rebase before editing shared network files.
- Gate: the baseline compare is green and the `url/` and html5lib fast suites
  stay green.

## Phase 1: make the case report

No HSTS code yet. The goal is a real assertion instead of a 0.5 s timeout.

- Run the one file with `--details 9` and `ZIP_HARNESS_DEBUG=1`. Separate the
  three stages:
  - **Setup fetch:** does `fetch(https://<alt-host>:<https-port>/hsts/resources/hsts.py?set)`
    resolve with status 200 and the CORS header? Check the certificate covers
    the alt host, the host mapping reaches the HTTPS listener, and the Python
    handler is served on the HTTPS server. A rejected `promise_setup` usually
    fails the file rather than timing it out; still confirm it.
  - **Frame load:** does the hidden iframe to
    `http://<alt-host>:<http-port>/hsts/resources/is-upgraded.html` build a
    document, run its scripts and fire `load`? A 4xx reply builds the error
    document without the script; a failed request builds nothing and
    `contentDocument` is `null`.
  - **Message delivery:** does `window.parent.postMessage(...)` from the
    frame realm reach the top window in a later task, and does the event's
    `source` equal `iframe.contentWindow`?
- Fix only real defects found, in the layer that owns them (harness frame
  driver/server, `zip-js` frame window or `postMessage` source identity, or
  the engine frame loader). Add the finding to the harness or `zip-js` topic
  invariant file when the behavior changes.
- Gate: running the test produces a pass or a failure assertion and no
  timeout. With no HSTS implementation it should assert `http:`; treat that
  pass as provisional and do not remove the expectation line yet.

## Phase 2: HSTS store and header parsing

- Add a small module `zip-net/src/hsts.rs` with the host store, entry
  (`include_subdomains`, expiry instant), the bounded eviction and the header
  parser following Decision 3. Keep the public surface minimal; the `Client`
  owns the store and the lock.
- Add `hsts` state to `Client` (shared across clones) and advance its clock in
  `Client::advance_time`. Put the store in the module layout table of
  `zip-net/AGENTS.md`.
- Process response heads once, on every path that receives a real network
  response: the whole-response path, the progress path, and redirect
  responses before the next hop. Store the state against the URL that
  answered, only when that URL is `https:`. Do not learn state from a cache
  hit or a `data:` URL.
- Gate: the `hsts` case still reports the same result; `fetch/h1-parsing/` and
  `fetch/api/headers/` show no change from touching the shared head path.

## Phase 3: upgrade rule and third-party exemption

- Add the rewrite to the request send path of `zip-net` so it runs before the
  cache lookup and the connection, and again for every redirect target. Keep
  the final URL, `Host`, `Origin`, `Referer`, cache key and progress head
  consistent with the rewritten URL. Do not rewrite `https:` again and do not
  run it on `data:` or non-HTTP schemes.
- Implement the exemption from Decision 5 from the request's existing
  metadata/context: a cross-site child-frame navigation to an HSTS host stays
  `http:`, while a top-level navigation and a same-site frame upgrade. Confirm
  that frame navigations reach `zip-net` with the embedder referrer/site and
  storage-access context they already carry; if one frame entry point drops
  that context, fix that entry point rather than guessing inside the client.
- Keep mixed-content and redirect checks ordered as they are: the rewrite is
  an upgrade of the target, not a redirect, and must not invent an
  `Origin` or `Referer` change other than what the effective URL implies.
- Gate, before and after each step: the `hsts` scope run and compare. Then
  check the shared paths for regressions: `fetch/api/headers/`,
  `fetch/api/redirect/`, `fetch/h1-parsing/`, `fetch/http-cache/`,
  `mixed-content/` (the redirect rule shares the scheme check) and the
  `cookies/` subset that uses the same client.
- Note in the task report that the one pinned case proves the exemption, not
  that an upgrade happened. Do not claim the positive path works from this
  case.

## Phase 4: record and completion

- After the full `hsts` run, the area has **1 pass, 0 fail, 0 skip, 0
  remaining**. Remove the `fail` line from
  `tests/zip-expectations/wpt.hsts.expectations` (leave the header lines) and
  keep it only if the run still fails for a documented reason.
- Regenerate `docs/conformance/hsts.md` from the fresh run with
  `tests/tools/conformance-pages.py`, and update the global table in
  `docs/conformance/README.md` only with the numbers from that run when the
  whole-suite score moves.
- Update `zip-net/AGENTS.md` with the HSTS invariants: secure-only header
  acceptance, parsing and clamping, bounded store, clock, rewrite placement
  and the third-party child-frame exemption. Update the harness or `zip-js`
  topic file only if Phase 1 changed those layers.
- Record the real limits in `docs/conformance/gaps.md`: state is in memory
  only, max-age is clamped to one year, hosts are lowercased ASCII without
  IDNA, a non-default port is kept as written, and the positive upgrade path
  and a top-level/same-site HSTS upgrade have no pinned WPT case.
- Run `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets
  -- -D warnings`, the `url/` and html5lib fast suites, and the `hsts` scope
  compare. Run `npm run verify` in `zip-js/` only if Phase 1 touched it.
- Gate: checks green, no upstream case edited, and the expectation file,
  area page and gaps agree with the run.

## Work order

| Step | Gate (run before and after) | Expected result |
|---|---|---|
| 0. Fresh baseline | `hsts` scope run and compare with `--details` | counts match the record; first failure recorded |
| 1. Diagnose and fix the timeout | `hsts` filtered run | test reports an assertion, no timeout |
| 2. Store and header parser | `hsts` run, `fetch/h1-parsing/`, `fetch/api/headers/` | HTTPS responses update bounded per-host state |
| 3. Upgrade and exemption | `hsts` scope compare, fetch/cookies/mixed-content subsets | third-party frame stays `http:`; other requests follow the rule; no regressions |
| 4. Record sync | full `hsts` run and compare, workspace checks | 1 pass, 0 fail; expectation, page and gaps updated |

Every step follows the same ritual as the other areas: the filtered run before
the change is the failing test (§16), then the touched crate's checks
(`cargo fmt --check`, `cargo clippy -p zip-net --all-targets -- -D warnings`,
and the same for any other touched crate), the `hsts` run, and the expectation
file, record and topic docs updated in the same change. The two fast suites
stay green before every commit.

## Risks

- **The timeout is not the HSTS behavior.** Fixing only the timeout can turn
  the case green with no HSTS code at all. That pass is vacuous; Phases 2 and
  3 still have to exist, and the report must say the positive upgrade path is
  not exercised by the pinned case.
- **Accepting the header over HTTP.** A header read from a plain response
  would let a network attacker set HSTS state. Check the scheme of the URL
  that answered after TLS verification, not the scheme the page asked for
  before any rewrite.
- **Missing one response path.** The client has a whole-response path, a
  progress path, redirect responses and a cache. Learn from every real
  network head, and never from a cache hit; the progress and redirect paths
  are the easy ones to forget.
- **Losing the embedding context.** A cross-site frame must be recognizable
  at the point of the rewrite. If a frame loader entry point drops the
  referrer or top-level context, the exemption fails open and upgrades the
  third-party frame. Check the frame loader path before adding heuristics.
- **The upgraded port.** The WPT server uses different HTTP and HTTPS ports.
  Rewriting the port blindly would connect to the wrong listener; keeping a
  non-default port as RFC 6797 says means no pinned test can observe a real
  upgrade here. Do not fake the port from test knowledge.
- **Unbounded growth.** HSTS hosts come from remote servers. Without a cap and
  expiry, a page that visits many hosts grows memory for the client's
  lifetime. Enforce the bound and record the limit.
- **Shared network files are busy.** The workspace currently has uncommitted
  changes in `zip-net/src/http/`, `zip-engine/src/net*` and harness files from
  other work. Stage only this change's lines and do not overwrite other
  agents' work.
- **Frame message identity.** `e.source !== iframe.contentWindow` depends on
  cross-realm window identity. A fix that makes the message arrive but gives
  it the wrong `source` still leaves the test rejected. Check the source
  identity in Phase 1.

## Done when

- `zip-conformance compare --complete` is green for `hsts/` with the single
  document test passing whole, and no expectation line lacks a reason.
- `tests/zip-expectations/wpt.hsts.expectations` has no `fail` lines for
  files that pass, and `docs/conformance/hsts.md` and the global table carry
  counts from the fresh run.
- `zip-net/AGENTS.md` states the HSTS invariants and `docs/conformance/gaps.md`
  states the in-memory, clamping, port, IDNA and untested-upgrade limits.
- Workspace checks, the two fast suites and the affected fetch/cookies/
  mixed-content subsets pass, and no upstream case was edited.

## Not this plan

- `signed-exchange/sxg-hsts.tentative.html` and the `signed-exchange/` area;
  it has its own expectation file and plan.
- HSTS preload lists, persistence across sessions or profiles, certificate
  transparency, HPKP or other transport-security policies.
- Public suffix list, IDNA host conversion, WebSocket `wss:` upgrades, or
  cross-site subresource HSTS behavior beyond the single tested frame rule.
- Any brick under `third-party/`, the engine embedding API, `zip-ffi` or the
  Swift shell: the state and rewrite belong to the HTTP client, and the
  current case needs no new page API.
