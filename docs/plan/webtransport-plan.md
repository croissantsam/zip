# The WebTransport work plan

This plan brings the `webtransport/` area from its stub to real behavior, one
group of WPT cases at a time. The test rules stay in §16
([`07-testing.md`](../07-testing.md)): the suite is the test, no upstream case
changes, and every count comes from a run. The engine boundary stays in
[`03-architecture.md`](../03-architecture.md): WebTransport is network and realm
state, the shell and `zip-ffi` see nothing new.

## Goal

The in-scope files of `webtransport/` pass whole, and every remaining line of
`tests/zip-expectations/wpt.webtransport.expectations` names a concrete
missing behavior. The area also covers the dependent cases:

- `content-security-policy/connect-src/connect-src-webtransport-*`
- `connection-allowlist/tentative/webtransport-*`
- `fetch/local-network-access/webtransport.tentative.https.html`
- `infrastructure/server/webtransport-h3.https.sub.any.js`

## Where WebTransport stands

Taken from the record at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753` on 2026-12-22:

- The whole-suite score counts **2 in-scope `.html` files**: 0 pass, 1 fail
  (`in-removed-iframe.https.html`), 1 skip (`.sub.` variant).
  `wpt.webtransport.expectations` holds 48 `fail` or `skip` lines, including
  the `.any.js`, `.window.js` and `.https.sub.any.js` files outside the file
  score.
- What exists is a stub in `zip-js/src/events/js/listeners/sources.ts`:
  the constructor, `url`, an always-resolved `ready`, a `closed` promise
  resolved by `close()`, and the `connect-src` CSP check with
  `'unsafe-webtransport-hashes'`. It opens no socket, has no stream, datagram,
  error, stats or event surface.
- `zip-net` has an HTTP/1.1 client over TCP and `rustls`, and no QUIC or
  HTTP/3 code. No QUIC crate is in the workspace.
- The harness serves HTTP and HTTPS only. The WPT helper builds
  `https://{{host}}:{{ports[webtransport-h3][0]}}/webtransport/handlers/...`,
  and the harness does not substitute that port. `tests/wpt/tools/webtransport`
  holds the Python HTTP/3 WebTransport server and handler API, which needs
  `aioquic` (not installed in the local `python3`).
- The harness skips every `.sub.` variant file, so the certificate-hashes,
  constructor, idlharness and historical files never run.

## Decisions, before any code

1. **Transport lives in `zip-net`.** Add one module with a QUIC and HTTP/3
   client and the WebTransport-over-HTTP/3 session: extended `CONNECT` with
   `:protocol: webtransport`, bidirectional and unidirectional streams,
   datagrams, reset and stop codes. Use `quinn` (QUIC) and `h3`/`h3-quinn`
   (HTTP/3) with the `rustls` provider the crate already uses. The dependency
   is justified by the suite and stays inside `zip-net`.
2. **The JS surface stays in `zip-js`.** A new `zip-js/src/webtransport/`
   area defines `WebTransport`, `WebTransportError`, `WebTransportSendGroup`,
   `WebTransportSendStream` and `WebTransportReceiveStream`, backed by host
   bridge calls. Streams reuse the existing `ReadableStream` and
   `WritableStream` classes in `zip-js/src/streaming/`.
3. **V8 never blocks on QUIC.** `zip-engine/src/net.rs` runs WebTransport
   sessions on the existing network worker pool, as it does for `fetch`, and
   the realm reads results by pumping. Do not call into `zip-net` from the
   script thread.
4. **No DOM, layout or transport type crosses the embedding API.** The page
   owns the session; `zip-engine` keeps only its current network seam.
5. **The test server is a harness concern.** Give the harness a loopback
   WebTransport over HTTP/3 listener on the `webtransport-h3` port and teach
   the `{{ports[...]}}` substitution that name. First choice: start the WPT
   Python server of `tests/wpt/tools/webtransport` from a pinned virtual
   environment with `aioquic`, so the handlers in `webtransport/handlers/` run
   as the suite intends. Fallback if CI cannot carry that dependency: a small
   Rust listener in the harness that calls the same Python handler callbacks.
   Decide after a real handler run in Phase 1; do not implement both.
6. **Classify by the spec, not by test name.** Fix the rule in the shared
   session, stream and datagram paths; no per-test branches.

## Phase 0 — Fresh baseline

- Read `git status` and `git diff` for the WebTransport, harness and
  expectation files; do not discard another agent's uncommitted work.
- Run `tests/tools/run-longtail.sh webtransport` and compare it with the
  expectation file.
- Run a few files with `--details` (`connect.https.any.js`,
  `streams-echo.https.any.js`, `datagrams.https.any.js`,
  `webtransport-error.https.any.js`, `in-removed-iframe.https.html`) to read
  the real first failure.
- **Exit:** the expectation file matches the run; the failure groups below are
  confirmed or corrected.

## Phase 1 — QUIC, HTTP/3 and one working session

- Add the QUIC and HTTP/3 client in `zip-net`, a WebTransport session that
  opens the extended `CONNECT` and exchanges one bidirectional stream with an
  `echo.py` handler.
- Add the harness WebTransport server and the `webtransport-h3` port
  substitution, with the `tools/certs` certificate.
- Add the `Network`-side session seam in `zip-js` and its worker bridge in
  `zip-engine/src/net.rs`.
- Gate: a manual run of `connect.https.any.js` and `streams-echo.https.any.js`
  through the harness, then the touched files. Do not raise the file limit to
  hide a hang.
- **Exit:** `new WebTransport(url).ready` resolves and one echo stream returns
  its bytes.

## Phase 2 — The API shape and validation

- Constructor validation: URL scheme and host, `serverCertificateHashes`
  (`WebTransportHash` value type, `ArrayBuffer` only, no shared buffer, hash
  length), duplicate `WebTransport` use, options dictionary.
- `WebTransportError` with `streamErrorCode`, `source` (`stream`/`session`),
  `name`, `message`; `error` and `close` events; the `ready` and `closed`
  promises with their rejections and order.
- `close()` with code and reason, repeated close, close before ready.
- CSP: complete `connect-src` for WebTransport and the
  `'unsafe-webtransport-hashes'` rule.
- Gate: `constructor*.https*`, `webtransport-error.https.any.js`,
  `close.https.any.js`, `close2.https.any.js`, `csp-fail`, `csp-pass`, and
  `content-security-policy/connect-src/connect-src-webtransport-*`.
- **Exit:** the stub lines are gone and the validation cases pass.

## Phase 3 — Harness `.sub.` variants

- Run `.https.sub.any.js` and `.https.sub.window.js` files, substituting
  their `{{...}}` placeholders from the test URL as the WPT server does.
- Gate: `constructor.https.sub.any.js`,
  `constructor-certificate-hashes.https.sub.any.js`,
  `idlharness.https.sub.any.js`, `idlharness-writer.https.sub.any.js`,
  `historical.https.sub.any.js`.
- **Exit:** the `skip` lines for `.sub.` files are removed or name a concrete
  missing behavior (for example an IDL check that needs a missing attribute).

## Phase 4 — Streams

- `createBidirectionalStream`, `createUnidirectionalStream`,
  `incomingBidirectionalStreams`, `incomingUnidirectionalStreams`, the
  `WebTransportSendStream`/`WebTransportReceiveStream` types, `sendOrder`,
  `WebTransportSendGroup`, `createSendGroup`.
- Error codes mapped through `webtransport_code_to_http_code`; reset, stop
  sending, stop receiving, cancel, pull/backpressure, large streams and
  multiple incoming streams.
- Gate by group: `streams-echo`, `streams-close`, `anticipated-streams`,
  `anticipated-concurrent-incoming-streams`, `incoming-multiple-streams`,
  `echo-large-bidirectional-streams`, `sendorder`, `sendgroup`,
  `receive-stream-pull`, `streams-reset-bidi-keeps-writing`,
  `streams-stop-sending-bidi-keeps-reading`, `sendstream-bad-chunk`,
  `bidirectional-cancel-crash`, `receive-stream-stats`,
  `send-stream-stats`, `stream-stats`.
- **Exit:** the stream group passes; check memory and stream cleanup after a
  large echo.

## Phase 5 — Datagrams

- Datagram reader and writer, `maxDatagramSize`, `datagramsReadableType`,
  writable `bytes`/chunk rules, bad chunks, cleanup and cancel crash.
- Gate: `datagrams.https.any.js`, `datagrams-writable`,
  `datagrams-cleanup`, `datagram-bad-chunk`, `datagram-cancel-crash`.
- **Exit:** the datagram group passes with bounded buffers.

## Phase 6 — Session lifecycle and remaining surface

- Request and response headers (`headers`, `response-headers`), the
  `connect` file's negotiated settings (`congestion-control`, `reliability`,
  `draining`), `export-keying-material`, `server-certificate-hashes`,
  `stats.https.any.js`, `in-removed-iframe`, the four
  `back-forward-cache-*` files and `connection-allowlist`, plus
  `fetch/local-network-access/webtransport.tentative.https.html` and
  `infrastructure/server/webtransport-h3.https.sub.any.js`.
- BFCache and removed-iframe behavior depend on the page lifecycle; make only
  the WebTransport part of the close, and record a line with a reason for the
  part that belongs to the page model.
- Gate: one file per step with `--details`, then the whole area.
- **Exit:** every file either passes or carries a line that names the missing
  page behavior.

## Phase 7 — Convergence

- Run `tests/tools/run-longtail.sh webtransport` and compare with
  `--complete`; remove every passing line from
  `wpt.webtransport.expectations`.
- Remove the entries from `tests/tools/wpt-harness/src/short-limits.txt` for
  files that no longer wait on a missing capability.
- Regenerate `docs/conformance/webtransport.md` with
  `tests/tools/conformance-pages.py` from the run; update the
  `webtransport/` numbers and the `webtransport-plan.md` note in
  `docs/conformance/gaps.md`. Update `zip-net/AGENTS.md`,
  `zip-js/AGENTS.md`, `zip-engine/AGENTS.md` and
  `tests/tools/wpt-harness/AGENTS.md` for new invariants.
- Run `cargo fmt --all -- --check`,
  `cargo clippy --workspace --all-targets -- -D warnings`,
  `cargo test --workspace`, the two fast suites (`url/` and html5lib), and
  confirm `tests/wpt` is unchanged.
- Commit and push with a Conventional Commits message.
- **Exit:** the area run is green against the expectation file and the
  conformance page matches the run.

## Work order

| Step | Gate (run before and after) | Expected gain |
|---|---|---|
| 0. Baseline | full `webtransport` run and compare | exact counts and first failures |
| 1. QUIC/HTTP/3 and server | `connect`, `streams-echo` | first working session |
| 2. API shape and CSP | constructor, error, close, CSP files | validation group |
| 3. `.sub.` variants | five `.https.sub.any.js` files | skip lines drop |
| 4. Streams | stream group by file | largest group |
| 5. Datagrams | five datagram files | datagram group |
| 6. Lifecycle and rest | one file per step, then full area | remaining lines explained |
| 7. Convergence | full run, checks, page regen | area done |

Lanes: the `zip-net` transport (phases 1 and 4-6 transport parts), the harness
server and substitution (phases 1 and 3), and the `zip-js` surface (phase 2)
touch separate files and can proceed in parallel. One integrator owns
`wpt.webtransport.expectations` and the conformance page and runs the full
area at the end.

## Risks

- **New dependency cost.** QUIC and HTTP/3 add build size and runtime memory.
  Keep them in `zip-net`, measure the harness build time and the area run
  memory before and after, and keep buffers bounded.
- **Blocking the realm.** A blocking QUIC call in V8 stalls every timer and
  promise; the worker pool seam is required from Phase 1.
- **Server dependency.** `aioquic` is not installed locally and may be absent
  in CI. Pin it in a script or use the Rust fallback listener; decide once in
  Phase 1.
- **Timeouts hide behavior.** The 20 s limit and compressed timers can turn an
  unfinished promise into a timeout. Fix the behavior; do not raise the limit.
- **BFCache and iframe lifecycle cross areas.** They touch the page model;
  keep the WebTransport close correct and record a line with a reason for the
  part that belongs to another plan.
- **Stale baseline.** Several expectation lines carry 0 tests and 0.0 s; they
  say nothing about current behavior. Regenerate before comparing a slice.

## Not this plan

- WebSocket, WebRTC or HTTP/3 general navigation.
- WebTransport for dedicated or shared workers and service workers beyond the
  connection-allowlist cases.
- WebTransport in `zip-shell`, `zip-ffi` or a persistent profile.
