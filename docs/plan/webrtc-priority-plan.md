# The WebRTC Priority Control work plan

Status: phases 0 to 5 are done on 2026-12-23 at pin `3d7a5a5`. The area passes
both test files (9 tests), the expectation file has no `fail` line, and the
record pages come from the run. The deliberate limits of the minimal
`RTCPeerConnection` are recorded in [`conformance/gaps.md`](../conformance/gaps.md)
and [`zip-js/agents/webrtc.md`](../../zip-js/agents/webrtc.md).

This plan brings the `webrtc-priority/` area from its recorded baseline to 100 %
of its in-scope test files. The test rules stay in §16
([`07-testing.md`](../07-testing.md)): the suite is the test, no upstream case
changes, and every count comes from a run. The engine boundary stays in
[`03-architecture.md`](../03-architecture.md): the WebRTC page API lives in
`zip-js`, the ICE socket and STUN codec stay in `zip-net`, and the shell and
`zip-ffi` see nothing new.

## Where webrtc-priority stands

Taken from the record at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753` on 2026-12-22:

- `webrtc-priority/` holds **2 in-scope test files**: **0 pass, 2 fail,
  0 skip, 0 not run** (0.0 % of all remaining).
- The two files and their recorded results:
  - `webrtc-priority/RTCPeerConnection-ondatachannel.html`
    (`2 tests, 0 passed, 2 failed, 0 timed out, 0.1s`).
  - `webrtc-priority/RTCRtpParameters-encodings.html`
    (`7 tests, 0 passed, 7 failed, 0 timed out, 0.1s`).
- The expectation file `tests/zip-expectations/wpt.webrtc-priority.expectations`
  has these two `fail` lines and nothing else. The area runs through
  `tests/tools/run-longtail.sh` (`tests/tools/longtail-areas.txt`) and
  `tests/tools/run-subdir.sh`.
- The spec is the WebRTC Priority Control API
  (`https://w3c.github.io/webrtc-priority/`). The IDL in
  `tests/wpt/interfaces/webrtc-priority.idl` is small:
  - `enum RTCPriorityType { "very-low", "low", "medium", "high" };`
  - `partial dictionary RTCRtpEncodingParameters { RTCPriorityType priority = "low"; RTCPriorityType networkPriority; };`
  - `partial interface RTCDataChannel { readonly attribute RTCPriorityType priority; };`
  - `partial dictionary RTCDataChannelInit { RTCPriorityType priority = "low"; };`

What the engine already has:

- `zip-js/src/webrtc/` (`ice.ts`, `candidate.ts`, `support.ts`, `bridge.rs`,
  `types.rs`) exposes `RTCIceTransport` and `RTCIceCandidate`.
- `zip-net/src/ice/` (`mod.rs`, `agent.rs`, `stun.rs`) is the ICE agent:
  loopback host candidate, STUN Binding checks, selected pair.
- `zip-engine/src/ice.rs` (`EngineIce`) bridges the agent into the realm pump.
- The `webrtc-ice/` area passes its one file (31 tests).

What is missing:

- **`RTCPeerConnection` does not exist** in `zip-js`. The only WebRTC objects
  are the two ICE ones above. A page that runs either priority case stops at
  `ReferenceError: RTCPeerConnection is not defined`. That is the first failure
  in both files.
- **SDP offer/answer and the description methods** do not exist:
  `createOffer`, `createAnswer`, `setLocalDescription`, `setRemoteDescription`,
  `localDescription`, `remoteDescription`. The helpers `exchangeOfferAnswer`
  and `doOfferAnswerExchange` in `tests/wpt/webrtc/RTCPeerConnection-helper.js`
  and `RTCRtpParameters-helper.js` call them on both peers.
- **Data channels** do not exist: `createDataChannel`, `RTCDataChannel`,
  `RTCDataChannelInit`, the `ondatachannel` event, and in-band (DCEP)
  negotiation of channel options between two peers. The first file checks that
  `dc.priority` is `'high'` on the creator and on the remote channel, and
  `'low'` when no priority is given.
- **Transceivers, senders and RTP parameters** do not exist:
  `addTransceiver(kind, {sendEncodings})`, `RTCRtpSender.getParameters()` and
  `setParameters()`, `RTCRtpEncodingParameters` validation. The second file
  checks that `active`, `priority`, `networkPriority`, `maxBitrate`,
  `maxFramerate` and `rid` survive `addTransceiver` + offer/answer and
  `getParameters`, that the full `validateSenderRtpParameters` shape is
  present (`transactionId`, `encodings`, `headerExtensions`, `rtcp.cname`,
  `rtcp.reducedSize`, `codecs`), and that `setParameters` accepts a change of
  `active`, `priority` and `networkPriority` and returns the new value.
- **No `RTCPriorityType` validation or defaults** exist anywhere.

## Dependency and decision, before any code

1. **The two cases need the base `webrtc/` stack, not only the priority
   fields.** `webrtc-ice-plan.md` explicitly leaves `RTCPeerConnection`, SDP,
   data channels and media to the `webrtc/` area. Priority is a small set of
   attributes on top of that base. The work order below therefore starts with
   the smallest `RTCPeerConnection` that the two helpers drive on loopback:
   constructor and `close()`, `createDataChannel` with in-band negotiation,
   `addTransceiver` with `sendEncodings`, the four SDP methods with a real
   offer/answer exchange, and `RTCRtpSender.getParameters`/`setParameters`.
   Do not wait for video, DTLS, SRTP or capture; the helper exchanges SDP and
   tracks state, and nothing in these two files checks media bytes.
2. **Reuse the existing ICE transport.** The new `RTCPeerConnection` owns one
   `EngineIce` (or the existing ICE bridge) per peer; candidates flow through
   `onicecandidate` and `addIceCandidate` as in `exchangeIceCandidates`. Do
   not add a second socket layer.
3. **Priority lives in `zip-js`.** It is WebIDL types and state on top of the
   base objects: enum validation, defaults, the `RTCDataChannel.priority`
   getter, the init dictionary field and the two encoding fields. No crate
   outside `zip-js` needs a priority-specific type; the ICE and network code
   are untouched.
4. **Model the IDL surface.** `RTCPriorityType` is an enum over the four
   strings; an invalid string in a dictionary or a setter is a `TypeError`.
   The defaults are `"low"` for `RTCDataChannelInit.priority` and for
   `RTCRtpEncodingParameters.priority`; `networkPriority` has no default and
   stays absent when not set. `RTCDataChannel.priority` is read-only.
5. **Preserve values across negotiation.** The priority is part of the
   channel/encoding state that the offer/answer exchange must not reset: the
   first file reads the priority on the remote channel, the second reads it
   back after `doOfferAnswerExchange`. Carry the value in the SDP (as the spec
   defines for the data-channel and RTP encoding priorities) and keep it in
   the sender's `[[SendEncodings]]` for `setParameters`.
6. **Fix by spec, not by test name.** Validate and store all four priority
   fields in the shared dictionary and negotiation paths, not in per-test
   branches.
7. **Keep the change in `zip-js` and its host bridge.** No `zip-net`,
   `zip-ffi` or `zip-shell` change for priority. If the base peer connection
   needs a new engine seam for the ICE pump, it follows the `EngineIce`
   pattern in `zip-engine/src/ice.rs`.

## Phase 0 — Fresh baseline

No behavior change. Confirm the numbers and the first failure.

- Run `tests/tools/run-subdir.sh webrtc-priority/` (or the harness with
  `--out target/wpt.webrtc-priority.results --details`) and compare with
  `tests/zip-expectations/wpt.webrtc-priority.expectations` using `--complete`.
- Confirm `2 files, 0 pass, 2 fail` and that both fail at the missing
  `RTCPeerConnection`. Record the wall time.
- **Exit:** the expectation file matches the run; the failure list above is
  confirmed.

## Phase 1 — Minimal `RTCPeerConnection` base for the two helpers

Scope is set by what the two files and their helpers call, nothing more.

- In `zip-js/src/webrtc/` (new module beside the ICE files, same bundle and
  realm install):
  - `RTCPeerConnection(config)` with `close()`, `onicecandidate` and
    `addIceCandidate`; one ICE transport per peer over the existing bridge.
  - `createOffer()`, `createAnswer()`, `setLocalDescription()`,
    `setRemoteDescription()`, `localDescription`, `remoteDescription`, with
    a loopback SDP exchange and the `signalingState` changes the helpers
    await. SDP writing and parsing stay small and typed; do not build a full
    JSEP engine.
  - `addTransceiver(kind, init)` returning `{ sender, receiver, ... }` with
    `sendEncodings` stored on the sender.
  - `createDataChannel(label, init)` with `ordered`, `maxRetransmits`,
    `protocol` and `priority`; in-band negotiation between two peers that
    fires `ondatachannel` on the remote peer with the same configuration.
  - `RTCRtpSender.getParameters()` and `setParameters()` returning and
    accepting the `validateSenderRtpParameters` shape: unique
    `transactionId`, `encodings`, `headerExtensions`, `codecs`,
    `rtcp.cname`, `rtcp.reducedSize`.
- Reuse `RTCRtpParameters-helper.js`'s `validateEncodingParameters` rules so
  the returned dictionaries pass the existing validators.
- Gate: `webrtc-priority/RTCRtpParameters-encodings.html` and
  `RTCPeerConnection-ondatachannel.html` run past the missing-global error;
  record which checks still fail. Keep `webrtc-ice/` green.
- **Exit:** the two files execute their tests and fail only on priority or
  encoding fields, not on missing objects.

## Phase 2 — The priority IDL types

- Add `RTCPriorityType` validation with the four values from
  `tests/wpt/interfaces/webrtc-priority.idl`; reject anything else with
  `TypeError` in the dictionary conversions, not after the fact.
- Add `RTCDataChannelInit.priority` with default `"low"`, and the read-only
  `RTCDataChannel.priority` getter.
- Add `RTCRtpEncodingParameters.priority` (default `"low"`) and
  `networkPriority` (optional, no default) to the sender's encoding
  dictionary and its `getParameters` copy.
- Gate: `--details` on both files shows the priority-specific checks run;
  `RTCPeerConnection-ondatachannel.html` reaches its two
  `assert_equals(dc.priority, ...)` checks.
- **Exit:** validation, defaults and getters exist and are exercised.

## Phase 3 — Data channel priority end to end

- Store the init `priority` on the local channel and carry it through in-band
  negotiation so the remote channel created on `ondatachannel` has the same
  `priority`; the default without the option is `"low"`.
- Gate: `RTCPeerConnection-ondatachannel.html` passes whole (2/2 tests).
- **Exit:** the file passes; remove or update its expectation line.

## Phase 4 — Encoding priority end to end

- `addTransceiver(kind, {sendEncodings: [...]})` keeps `active`, `priority`,
  `networkPriority`, `maxBitrate`, `maxFramerate` and `rid` on the sender's
  `[[SendEncodings]]` and returns them from `getParameters()` after offer/answer.
- `setParameters()` accepts a changed `active`, `priority` and
  `networkPriority` and returns the new values on the next `getParameters()`,
  both when the encoding was set in the init and when it was not (the two
  variants of `test_modified_encoding`).
- Gate: `RTCRtpParameters-encodings.html` passes whole (7/7 tests).
- **Exit:** the file passes; remove or update its expectation line.

## Phase 5 — Convergence and record

- Run `tests/tools/run-subdir.sh webrtc-priority/`; take the counts from the
  results file. Remove every passing line from
  `tests/zip-expectations/wpt.webrtc-priority.expectations` (keep the header).
- Regenerate `docs/conformance/webrtc-priority.md` with
  `tests/tools/conformance-pages.py` from the results file, and update the
  global table in `docs/conformance/README.md` when the whole score moves.
- Update the owning topic files: `zip-js/AGENTS.md` (or its WebRTC topic file)
  for the new peer connection module and its limits, and
  `docs/conformance/gaps.md` for the deliberate limits of the minimal base
  (no media, no DTLS/SRTP, loopback signaling only) and for the
  `webrtc/`, `webrtc-extensions/`, `webrtc-svc/` and `webrtc-stats/` lines
  that remain under their own plans.
- Run `cargo fmt --all -- --check`,
  `cargo clippy --workspace --all-targets -- -D warnings`,
  `cargo test --workspace`, `npm run verify` in `zip-js/`, and the two fast
  suites (`url/`, html5lib). Confirm `tests/wpt` is unchanged.
- Commit and push with a Conventional Commits message.
- **Exit:** `webrtc-priority/` is 2 pass, 0 fail, 0 skip; the page and the
  global table match the run; `webrtc-ice/` is still green.

## Work order

| Step | Gate (run before and after) | Expected gain |
|---|---|---|
| 0. Fresh baseline | `webrtc-priority/` run and compare with `--details` | exact counts and first failure |
| 1. Minimal peer connection | both files past the missing global; `webrtc-ice/` green | base objects and SDP exchange |
| 2. Priority IDL types | `--details` on both files | enum, defaults, getters |
| 3. Data channel priority | `RTCPeerConnection-ondatachannel.html` | 2/2 tests, 1 file pass |
| 4. Encoding priority | `RTCRtpParameters-encodings.html` | 7/7 tests, 1 file pass |
| 5. Convergence | full `webrtc-priority/` run and workspace checks | record matches the run |

Every step keeps the same ritual: the filtered run before the change is the
failing test (§16), then the touched crate's checks (`cargo fmt --check`,
`cargo clippy -p zip-js --all-targets -- -D warnings`, `npm run verify` in
`zip-js/`), the filtered run after, and the expectation file, the area page and
the touched `AGENTS.md` updated in the same change. The two fast suites stay
green before every commit.

## Risks

- **Scope creep toward `webrtc/`.** The base peer connection is the bulk of the
  work. Keep it to what the two helper files call: loopback signaling, data
  channel in-band negotiation and sender parameters. Do not add media
  encoding, DTLS, SRTP, capture, ICE restart or full JSEP; every
  `webrtc/` line stays under its own area and expectation file.
- **SDP is easy to oversimplify.** The helpers parse `createOffer`/`createAnswer`
  and pass descriptions between peers. If the SDP does not round-trip the
  channel configuration and the sender encodings, the priority checks fail
  after negotiation even though the local setters work.
- **`validateSenderRtpParameters` is strict.** It requires a unique
  `transactionId`, populated `encodings`, `headerExtensions`, `codecs`,
  `rtcp.cname` and `rtcp.reducedSize`. A partial dictionary fails the test
  before any priority assertion runs.
- **Defaults are observable.** Omitting `priority` must give `"low"` on both
  sides. Do not leave it `undefined`.
- **Immutable fields in `setParameters`.** `test_modified_encoding` changes one
  field at a time and expects it to stick. Changing a different field must not
  reset `priority`/`networkPriority`, and an unchanged parameter set must
  still succeed.
- **Build needs Node.js.** `zip-js/build.rs` runs `node scripts/build.mjs`; if
  the workspace was moved after a build, run `cargo clean -p zip-js` first, and
  if Node or `npm ci` is missing, use a branch CI job.
- **Harness timing.** The 0.1–0.3 s baseline is tight; the ICE pump must stay
  non-blocking and the signaling exchange must resolve through promises the
  harness can pump, not by blocking the script thread.

## Not this plan

- The full `webrtc/` base (media tracks, DTLS, SRTP, RTCP, simulcast, ICE
  restart, stats, full JSEP); those files stay in `webrtc/` and its own plan.
- `webrtc-extensions/`, `webrtc-stats/`, `webrtc-svc/`, `webrtc-identity/`
  and `webrtc-encoded-transform/`; each area keeps its own expectation file.
- New STUN/TURN gathering or IPv6 candidates in `zip-net/src/ice/`; that is
  `webrtc-ice-plan.md` work.
- The Swift shell, `zip-ffi` or any native WebRTC stack.
- A new brick under `third-party/`: these tests need page objects, not a
  standalone spec crate.
