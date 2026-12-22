# The WebRTC ICE work plan

This plan brings the `webrtc-ice/` area from its recorded baseline to 100 % of
its files, one behavior at a time, driven by its WPT case. The test rules stay
in §16 ([`07-testing.md`](../07-testing.md)): the suite is the test, no upstream
case changes, and every count comes from a run. The engine boundary stays in
[`03-architecture.md`](../03-architecture.md): the ICE agent is Rust code in the
engine, it opens no platform UI, and `zip-js` owns no socket.

## Where WebRTC ICE stands

At pin `3d7a5a5ccb0373abe7072dab20be08072ac99753`, `webrtc-ice/` holds one
test file and 20 tests. The record in
[`conformance/webrtc-ice.md`](../conformance/webrtc-ice.md) shows **0 pass, 1 fail**
of 1 file; the run of 2026-12-22 reports 20 tests, 0 passed, 20 failed, 0
timed out, 0.2 s. The single expectation line is in
`tests/zip-expectations/wpt.webrtc-ice.expectations`.

The cause is total: Zip has no WebRTC page API at all. `RTCIceTransport`,
`RTCIceCandidate`, `RTCIceCandidatePair`, `RTCIceParameters`, `RTCPeerConnection`
and every `RTC*` enum are undefined, so every test fails before its first
assertion. The area is in `tests/tools/longtail-areas.txt` and runs through
`zip-wpt-harness` like the other top-level areas.

The only case is `webrtc-ice/RTCIceTransport-extension.https.html`. Its 20
tests cover:

| Group | Tests | Needs |
|---|---:|---|
| Constructor and initial properties | 2 | `RTCIceTransport`, `RTCIceCandidate`, `RTCIceParameters`, enums, `get*` |
| `gather()` validation and state | 6 | `RTCIceGatherOptions`, `RTCIceServer` parsing, `gatheringState`, `InvalidStateError`, `icecandidate` + `gatheringstatechange` order |
| Local candidates | 3 | host candidate generation, `getLocalCandidates()`, `gatherPolicy: "relay"` with no TURN server gives no candidates |
| `start()` validation and state | 7 | `usernameFragment`/`password` syntax, `SyntaxError`/`TypeError`/`InvalidStateError`, role attribute, remote parameter change flushes candidates and returns to `new`, `checking` on first remote candidate |
| `addRemoteCandidate()` | 2 | candidate string parsing, `OperationError` on an invalid candidate |
| Two transports connect | 5 | real connectivity: selected pair event, `connected` state, role conflict resolution, `stop()` clears the pair |

The case exchanges candidates through `onicecandidate` and starts two
`RTCIceTransport`s in one page with host candidates on loopback. No STUN
server, no TURN server and no media are needed for the 20 tests: the STUN and
TURN URLs in the `gather()` cases only have to be accepted (or produce no
candidates for `relay`).

`webrtc/RTCIceTransport.html` also tests this interface, but through
`RTCPeerConnection`, SDP and data channels. That is the `webrtc/` area's own
work; this plan only keeps the transport type reusable for it.

## Decisions, before any code

1. **No brick.** The WPT case tests `RTCIceTransport` through page scripts,
   events and the realm, so it needs a page. The brick rule excludes it.
2. **Split by layer, not by API.**
   - `zip-js/src/webrtc/` holds the JavaScript surface: classes, WebIDL
     metadata, option conversion, candidate string parsing, state machine
     checks and event dispatch, in TypeScript fragments built by
     `npm run build`. It owns no socket.
   - A host bridge trait in `zip-js` (like `Network` and `CookieBridge`) lets
     the realm ask the host to gather, send a check, and turn socket traffic
     into callbacks. `zip-js` keeps the rule from `zip-js/AGENTS.md`: no
     socket and no network dependency inside the realm.
   - A new ICE module in Rust (a `zip-net` module or a dedicated crate used by
     `zip-engine`) holds the UDP sockets, STUN message encoding and decoding,
     candidate pairing and the connectivity-check timers. `zip-engine`
     implements the bridge over it. `zip-net` is the owner of network protocols,
     so the STUN/ICE code belongs there rather than in `zip-js` or the shell.
3. **Host candidates over real UDP sockets, loopback first.** Candidate
   generation opens a UDP socket per interface family, takes its local
   address, and forms a host candidate with foundation, component, priority,
   transport, address, port and type. In the harness only loopback (`127.0.0.1`,
   `::1`) is reachable, so gathering may limit itself to loopback when the
   process has no routable interface, but the code must use real sockets, not
   an in-process shortcut: the selected pair, the STUN check exchange and the
   `stop()` behavior must be the same as in a browser.
4. **Minimal STUN for connectivity, no external dependency first.**
   Implement only the STUN messages ICE needs: Binding request, response and
   error, with `USERNAME`, `PRIORITY`, `USE-CANDIDATE`, `ICE-CONTROLLING`,
   `ICE-CONTROLLED`, `MESSAGE-INTEGRITY` (HMAC-SHA1 with the remote password)
   and `FINGERPRINT`. This is a small pure-Rust piece. Add a STUN or ICE crate
   only if a case needs a message the manual encoder cannot cover, and measure
   that need first.
5. **The role conflict rule is in band.** Both transports may start with the
   same role (`controlling`/`controlling` or `controlled`/`controlled`). The
   agent compares the tie-breaker from the STUN attributes and switches role if
   the peer's tie-breaker wins. The WPT case asserts that both connect after
   the conflict.
6. **Event order follows the spec, not the test.** `gatheringstatechange` to
   `gathering` fires after `gather()`; each candidate fires `icecandidate`,
   then a `null` candidate, then `gatheringstatechange` to `complete`. When
   connected, `selectedcandidatepairchange` fires before the `statechange` to
   `connected`. `stop()` clears the selected pair synchronously and fires no
   later events.
7. **Timers follow the existing realm pump.** The harness drives a virtual
   clock and a task queue. ICE retransmission and connectivity-check timeouts
   go through the host's pumped event loop, not a wall-clock sleep on the
   script thread. The tests assert synchronous state at call time and event
   waits through `EventWatcher`, so the pump must deliver socket events between
   tasks.
8. **Reuse the event module and WebIDL metadata.** `RTCIceTransport` extends
   `EventTarget` through the existing `events` module so `addEventListener`,
   `onicecandidate`, `onerror`, `onstatechange` and `onselectedcandidatepairchange`
   work without a new dispatcher. Interface metadata comes from the existing
   bindings helper so `idlharness` in `webrtc/` can pass later.

## Phase 0: record and scope

No behavior change. Confirm the baseline and the ownership before any fix.

- Run `tests/tools/run-subdir.sh webrtc-ice/` and read `--details`: all 20
  tests fail with `RTCIceTransport is not defined`. Keep the single existing
  expectation line; do not split it until the first tests pass.
- Add the plan to the conformance index if needed and name the `webrtc-ice`
  commands in the root `AGENTS.md` and
  [`conformance/reproduce.md`](../conformance/reproduce.md) only if they differ
  from the longtail loop already recorded.
- Decide the module path for the Rust ICE agent (proposal: `zip-net/src/ice/`
  with a bridge type that `zip-engine` adapts), and write that invariant in
  `zip-net/AGENTS.md` and `zip-js/AGENTS.md` (or its `agents/` topic file).
- Gate: `zip-conformance compare --complete` is green for
  `wpt.webrtc-ice.expectations`, and the fast suites (`url/`, html5lib) stay
  green.

## Phase 1: the API surface in `zip-js`

No sockets yet; this phase makes the first 14 tests honest and names the next
missing method instead of `RTCIceTransport is not defined`.

- **Module layout:** `zip-js/src/webrtc/ice.ts` (class and state machine),
  `ice-candidate.ts` (candidate parser, `RTCIceCandidate` fields),
  `ice-parameters.ts` (`RTCIceParameters`, `RTCIceCandidatePair`,
  `RTCIceGatherOptions` conversion), `ice-install.ts` (registration and
  globals), built through `scripts/bundles.json`. Install lazily on first
  access in page and frame realms, as the other page modules do.
- **Types and enums:** `RTCIceTransport`, `RTCIceCandidate`,
  `RTCIceCandidatePair`, `RTCIceParameters` (including the extension's
  `iceLite`), `RTCIceGatherOptions`, `RTCIceServer`, `RTCIceTransportPolicy`,
  `RTCIceRole`, `RTCIceComponent`, `RTCIceTransportState`,
  `RTCIceGathererState`, `RTCIceProtocol`, `RTCIceCandidateType`,
  `RTCIceTcpCandidateType`, `RTCIceServerTransportProtocol`. Values and
  defaults from `tests/wpt/interfaces/webrtc.idl` and `webrtc-ice.idl`.
- **Constructor and initial state:** `role` is `null` before `start()` or
  after a reset, `state` is `"new"`, `gatheringState` is `"new"`, candidate
  lists are empty, `getSelectedCandidatePair()` is `null`, and
  `getLocalParameters()` returns generated local `usernameFragment` (4 ice
  characters) and `password` (22 ice characters) with no `iceLite` key unless
  set.
- **`gather(options)`:** WebIDL dictionary conversion: `iceServers: null`
  throws `TypeError` (sequence conversion), `iceServers: undefined` succeeds,
  each `RTCIceServer.urls` is a string or sequence of strings, username and
  credential are strings. `InvalidStateError` after `stop()` or after a
  second `gather()`. Valid gathering sets `gatheringState` to `"gathering"`
  and queues the event. Reject `gatherPolicy` values not `"all"`/`"relay"` as
  `TypeError`.
- **`start(remoteParameters, role)`:** `TypeError` when `usernameFragment`
  or `password` is missing; `SyntaxError` when `usernameFragment` is outside
  4..256 or `password` outside 22..256 or contains a character outside the
  ice-char set (letters, digits, `+`, `/`); `InvalidStateError` when closed;
  default role `"controlled"`; a later `start()` with a different role throws
  `InvalidStateError`; a later `start()` with the same role but different
  remote parameters clears `getRemoteCandidates()`, resets `state` to `"new"`,
  stores the new remote parameters and keeps the role; a new remote candidate
  while started moves `state` to `"checking"`.
- **`addRemoteCandidate(candidateInit)`:** default empty init accepted as a
  no-op? Follow the spec: parse the candidate string, accept the standard
  `candidate:` grammar (foundation, component, transport, priority, address,
  port, `typ`, optional raddr/rport, extensions), throw `OperationError` for
  an invalid string, `InvalidStateError` when closed, keep the original
  `RTCIceCandidate` object in `getRemoteCandidates()`.
- **`stop()`:** sets state and gatheringState to `"closed"`, cancels the
  host work, clears the selected pair, fires no `statechange` for this
  synchronous close (matches the connection test), and makes later
  `gather()`, `start()` and `addRemoteCandidate()` throw
  `InvalidStateError`.
- **Event handler attributes:** `onicecandidate`, `onerror`, `onstatechange`,
  `ongatheringstatechange`, `onselectedcandidatepairchange` as `EventHandler`
  attributes, plus `RTCPeerConnectionIceEvent`-like candidate event carrying
  `candidate` (the extension tests read `e.candidate` and `candidate.candidate`).
- **Gate:** run `webrtc-ice/` before and after; the validation and state
  tests (14 of 20) pass, and the five connection tests fail at the first
  socket/connection step, not at a missing property.

## Phase 2: the Rust ICE agent and the host bridge

The largest block and the only one that opens a socket.

- **Bridge trait in `zip-js`:** a small host trait, like `Network`, with
  `gather(transport_id, options)`, `start(transport_id, remote)`,
  `add_remote_candidate(transport_id, candidate)`, `stop(transport_id)`, and
  an event sink that reports gathered candidates, selected pair, state changes
  and errors back into the realm that owns the transport. The transport id is
  a per-realm handle; no Rust type leaks into script.
- **Socket layer (`zip-net`):** UDP socket binding per address family, local
  host candidate formation, send/receive loop with a bounded queue and a
  bounded receive buffer (one datagram up to 2 KiB, fixed-size control
  messages), no `unsafe`, typed errors. Reuse the existing loopback handling
  and the platform-independent rule from `zip-net` (std only, no platform UI).
- **STUN codec:** parse and encode Binding request/response/error, attributes
  above, HMAC-SHA1 integrity, FINGERPRINT CRC-32; reject malformed datagrams
  without failing the transport; use the existing SHA-1/CRC code in `zip-net`
  if present, otherwise add the minimal routine there.
- **ICE agent state machine:** local/remote parameters, candidate pairing
  (same transport and address family, priorities sorted), check list with a
  paced schedule, role conflict handling, nomination on the controlling side,
  selected pair, keepalive, failed/closed behavior, and cancellation on
  `stop()`. Runs on the engine's worker/timer path and posts events to the
  realm pump.
- **Engine adapter (`zip-engine`):** implement the bridge over a per-page
  ICE registry, wire it into `Page`/the harness same as `Network`, and close
  all transports when the page or realm closes. Neither the shell nor
  `zip-ffi` sees a new API.
- Gate: the connection tests in `webrtc-ice/` (`Two RTCIceTransports connect`,
  the role conflict pair, selected-pair change, `stop()` clears pair) pass on
  loopback; run the adapter once with `--details` to confirm both sides select
  each other's host candidate and the pair event fires before `connected`.

## Phase 3: candidate gathering and `gather()` completion

- Emit one host candidate (UDP, component `rtp`, loopback address) per socket
  family that binds; assign a stable foundation derived from type, base
  address and protocol; priority per the ICE formula; the `candidate` string
  matches the standard format.
- After the last candidate, queue the `null` candidate and then the
  `gatheringstatechange` to `complete`, in that order. `gatherPolicy: "relay"`
  with no TURN server gathers no candidate: fire `null` and `complete`
  without candidates.
- STUN/TURN server entries in `iceServers` are validated and stored; server
  reachability is out of scope for this case (no srflx candidate is asserted),
  so a configured server that cannot be reached must not block
  `gatheringstatechange` to `complete`.
- `getLocalCandidates()` returns the same objects that `icecandidate` carried,
  in emission order.
- Gate: `gather() returns at least one host candidate`, the null-candidate
  ordering test, the relay test, and the two `eventually ... complete` tests.

## Phase 4: convergence and the record

- Run `tests/tools/run-subdir.sh webrtc-ice/` whole, take the counts from the
  run, and remove the `fail` line from
  `wpt.webrtc-ice.expectations` when all 20 tests pass. Regenerate
  `docs/conformance/webrtc-ice.md` with
  `tests/tools/conformance-pages.py`; update "The record" in
  [`conformance/README.md`](../conformance/README.md) only if the whole-suite
  score moves.
- Update `zip-net/AGENTS.md`, `zip-js/AGENTS.md` and its topic file,
  `zip-engine/AGENTS.md` with the ICE module, the bridge and its limits
  (loopback host candidates, no TURN relay, no srflx yet). Record the limits
  in [`conformance/gaps.md`](../conformance/gaps.md).
- Run the related `webrtc/` smoke subset that touches ICE transport
  (`RTCIceTransport.html`) only to check for cross-area regressions; it stays
  failing until `RTCPeerConnection` exists and its expectation line stays.
- Workspace checks: `cargo fmt --all -- --check`,
  `cargo clippy --workspace --all-targets -- -D warnings`,
  `cargo test --workspace`; in `zip-js/`: `npm run verify`; the fast suites
  (`url/`, html5lib); confirm no `tests/wpt` file changed.
- Done when `webrtc-ice/` reads 1 pass, 0 fail, 0 skip and the expectation
  file has no line for the area.

## Work order

| Step | Gate (run before and after) | Result |
|---|---|---|
| 0. Record and scope | `webrtc-ice/` run, compare | baseline confirmed, module ownership written in AGENTS files |
| 1. API surface in `zip-js` | `webrtc-ice/` (14 validation/state tests) | no `RTCIceTransport is not defined`; next missing step named |
| 2. Rust ICE agent and bridge | 5 connection tests | two transports connect on loopback, selected pair events ordered |
| 3. Gathering and completion | gather, relay and order tests | candidates emitted with null then `complete` |
| 4. Convergence | full `webrtc-ice/` run, record | 20 of 20 tests, 1 of 1 file, 100 % |

Every step keeps the same ritual: the filtered run before the change is the
failing test (§16), then `cargo fmt --check` and
`cargo clippy -p zip-js --all-targets -- -D warnings` (and the changed crate),
a filtered run after, and the expectation file, the area page and the touched
`AGENTS.md` updated in the same change. Keep the two fast suites green before
every commit.

## Risks

- **No WebRTC baseline hides the first error.** Every one of the 20 tests
  fails before its first assertion. Phase 1 must make failures name the next
  missing attribute or method, as MathML and WebVTT did.
- **Sockets in the harness.** The harness runs cases over loopback HTTP in a
  worker thread and drives a virtual clock. UDP sockets need a polled receive
  path that wakes the realm pump; a blocking receive on the script thread
  would freeze the page and time out the file. Add the poll first and measure
  the file time against the 0.2 s baseline.
- **Role conflict.** The pair of tests where both sides start with the same
  role needs in-band conflict resolution with tie-breakers. A simplified
  "both controlling is an error" fails exactly those two tests.
- **The candidate address in the fixture is TEST-NET.** `203.0.113.100` is
  only used to assert state transitions; the implementation must not try to
  reach it or wait for a check to succeed there.
- **Event ordering.** `selectedcandidatepairchange` must fire before
  `statechange` to `connected`, and `gatheringstatechange` must come after the
  `null` candidate. Both are asserted by `EventWatcher` order; queue events in
  the spec order, never emit synchronously from the socket callback.
- **`stop()` must be quiet.** The tests expect no event after the synchronous
  close and a cleared selected pair. Cancel the agent before clearing the
  pair, or a late socket event can fire after the test ends.
- **Crypto dependencies.** HMAC-SHA1 and CRC-32 for STUN must not pull in a
  heavyweight dependency without a measured need; reuse the existing SHA-1 or
  write the small routine in `zip-net` behind the codec.
- **Scope creep toward `webrtc/`.** Do not add `RTCPeerConnection`, SDP or
  DTLS to pass this case. Keep the transport class reusable so
  `RTCPeerConnection` can compose it later, and keep `webrtc/` lines recorded
  against that area.

## Not this plan

- `RTCPeerConnection`, SDP offer/answer, data channels, media tracks, DTLS and
  SRTP; those belong to `webrtc/` and its own plan.
- TURN relaying, peer-reflexive candidates and STUN/TURN server reachability,
  which no test in `webrtc-ice/` asserts.
- The Swift shell, `zip-ffi` or any native WebRTC stack; the API stays inside
  the engine and the page realm.
- `webrtc-extensions/`, `webrtc-stats/`, `webrtc-svc/`, `webrtc-identity/` and
  `webrtc-priority/`; each area keeps its own expectation file.
