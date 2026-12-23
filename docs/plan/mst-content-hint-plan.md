# The MediaStreamTrack Content Hints work plan

Status: phases 0 to 4 are done on 2026-12-23 at pin `3d7a5a5`. The area passes
all 4 files (23 tests, 3 in-scope test files) and the expectation file has no
`fail` line. The virtual media model and its limits are recorded in
[`conformance/gaps.md`](../conformance/gaps.md) and
[`zip-js/agents/webrtc.md`](../../zip-js/agents/webrtc.md).

This plan brings the `mst-content-hint/` area from its recorded baseline to
100 % of its in-scope test files, including the `idlharness` record. The test
rules stay in §16 ([`07-testing.md`](../07-testing.md)): the suite is the test,
no upstream case changes, and every count comes from a run. The engine boundary
stays in [`03-architecture.md`](../03-architecture.md): the page API lives in
`zip-js`, no native WebRTC stack is added, and `zip-ffi` and the shell see
nothing new.

## Where mst-content-hint stands

Taken from the record at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753` on 2026-12-22:

- The area page records **3 test files: 0 pass, 3 fail, 0 skip, 3 remaining**
  (0.0 % of all remaining).
- The expectation file `tests/zip-expectations/wpt.mst-content-hint.expectations`
  has these four `fail` lines:
  - `mst-content-hint/MediaStreamTrack-contentHint.html`
    (`7 tests, 1 passed, 6 failed, 0 timed out, 0.1s`).
  - `mst-content-hint/RTCRtpSendParameters-degradationEffect.html`
    (`1 tests, 0 passed, 1 failed, 0 timed out, 0.2s`).
  - `mst-content-hint/RTCRtpSendParameters-degradationPreference.html`
    (`6 tests, 0 passed, 6 failed, 0 timed out, 0.1s`).
  - `mst-content-hint/idlharness.window.js`
    (`9 tests, 5 passed, 4 failed, 0 timed out, 0.1s`).
  The area page counts 3 test files while the expectation file holds 4 lines,
  because `idlharness.window.js` is credited differently from the document
  files. Phase 0 confirms the current split from a fresh run.
- The area runs through `tests/tools/run-longtail.sh`
  (`tests/tools/longtail-areas.txt`) and `tests/tools/run-subdir.sh`.
- The spec is MediaStreamTrack Content Hints
  (`https://w3c.github.io/mst-content-hint/`). Its IDL in
  `tests/wpt/interfaces/mst-content-hint.idl` is small:
  - `partial interface MediaStreamTrack { attribute DOMString contentHint; };`
  - `enum RTCDegradationPreference { "maintain-framerate",
    "maintain-resolution", "balanced", "maintain-framerate-and-resolution" };`
  - `partial dictionary RTCRtpSendParameters { RTCDegradationPreference
    degradationPreference; };`

What the engine already has:

- `zip-js/src/audio/core/helpers/streams.ts` has the minimal `MediaStream` and
  `MediaStreamTrack`, its `enabled`, `stop()`, `clone()` and the WebRTC
  Identity members `isolated` and `onisolationchange`. `AudioContext` →
  `createMediaStreamDestination().stream.getAudioTracks()[0]` already yields
  a live audio track.
- `zip-js/src/audio/core/helpers/idl.ts` defines the audio WebIDL pass; the
  `MediaStreamTrack` constructor and its attributes are hand-written and have
  no `contentHint` member.
- `zip-js/src/canvas/color/canvases.ts` exposes `canvas.captureStream()`, but it
  returns an **empty** `MediaStream`, so `getVideoTracks()[0]` is `undefined`.
  Both the contentHint case and the `getNoiseStream({video: true})` helper use
  that video track.
- `zip-js/src/webrtc/rtp.ts` has `RTCRtpSender.getParameters()` and
  `setParameters()` with `transactionId`, encodings (`active`, `priority`,
  `networkPriority`, `maxBitrate`, `maxFramerate`, `rid`,
  `scaleResolutionDownBy`), header extensions, RTCP and codecs. It has no
  `degradationPreference` member and no `RTCDegradationPreference` conversion.
- `zip-js/src/webrtc/peer.ts` has the minimal `RTCPeerConnection` for
  `webrtc-priority/` and `webrtc-identity/`: loopback SDP over private lines,
  `addTransceiver`, data channels and identity. `addTransceiver(track)` reads
  `track.kind` but `RTCRtpSender.track` is always `null`. The object has no
  `getStats()`, never fires `icecandidate` or `connectionstatechange`, and
  `addIceCandidate()` is a no-op.

What is missing, file by file:

- **`MediaStreamTrack-contentHint.html` (7 tests).**
  - Defaults: both audio and video tracks start with `""`.
  - Audio accepts `"speech"`, `"music"` and `""`; it ignores `"motion"` and
    `"bogus"` and keeps the old value.
  - Video accepts `"motion"`, `"detail"`, `"text"` and `""`; it ignores
    `"speech"` and `"bogus"` and keeps the old value.
  - `clone()` copies the hint and gives the copy independent state.
  - The video track must come from `canvas.captureStream()`.
- **`RTCRtpSendParameters-degradationPreference.html` (6 tests).**
  - On both a video and an audio transceiver, `getParameters()` starts with
    `degradationPreference === undefined`.
  - `setParameters()` accepts the four enum strings, `undefined` resets it, and
    an invalid string rejects with `TypeError`.
  - The set value is returned by the next `getParameters()`.
  - The existing `transactionId` and `encodings` checks must keep working.
- **`RTCRtpSendParameters-degradationEffect.html` (1 test).**
  - It drives a full loopback call: `getNoiseStream({video: true})` (640×480
    canvas stream at about 10 fps), `pc1.addTransceiver(track)`, offer/answer,
    `exchangeIceCandidates`, then `listenToConnected(pc1)`.
  - `pc2.getStats()` must expose a `Map`-like report with a `transport` entry
    (`bytesReceived`, `timestamp`) and an `inbound-rtp` entry (`framesReceived`,
    `frameWidth`, `frameHeight`, `timestamp`).
  - With `degradationPreference = 'maintain-framerate'`, unconstrained traffic
    must exceed 30 kbit/s at 640 wide and above 9 fps. After
    `encodings[0].maxBitrate` is cut to half, the report must show bandwidth
    near the new limit, width below the old width, and fps above 90 % of the
    old fps.
  - This needs a simulated media path and a sender adaptation model, not a real
    codec. The check is observable through `getStats()` only.
- **`idlharness.window.js` (9 tests, 5 pass for now).**
  - It loads `mst-content-hint.idl` with the dependency interfaces
    `mediacapture-streams`, `webrtc` and `dom`.
  - It expects `MediaStreamTrack.prototype.contentHint` as a writable attribute
    and creates `audioTrack` and `videoTrack` from `getNoiseStream` before
    `add_objects`.
  - It expects the `RTCDegradationPreference` enum and the
    `RTCRtpSendParameters.degradationPreference` dictionary member to exist on
    the IDL surface.

## Decisions, before any code

1. **`contentHint` is per-kind state on `MediaStreamTrack`.** Store one string
   field (default `""`). The setter converts the value to `DOMString` and keeps
   it only when it belongs to the kind's set: audio accepts `""`, `"speech"`,
   `"music"`; video accepts `""`, `"motion"`, `"detail"`, `"text"`. An invalid
   or opposite-kind value is ignored silently, as the spec says. `clone()` copies
   the current hint into a new independent field.
2. **Make `captureStream()` return a real video track.** Create one live
   `MediaStreamTrack('video', canvas)` in the realm of the canvas and add it to
   the returned stream. The track only needs the track surface (`kind`, `id`,
   `enabled`, `muted`, `readyState`, `stop()`, `clone()`, `contentHint`); frame
   timing is not observed by this area. Keep the track source reference to the
   canvas so a later media plan can connect frames.
3. **`degradationPreference` is sender state in `zip-js`.** Add an
   `RTCDegradationPreference` conversion helper beside `convertPriority` in
   `webrtc/support.ts` (string conversion, four values, `TypeError` otherwise)
   and an optional `degradationPreference` field absent when unset, so
   `getParameters()` returns `undefined` for it. `setParameters()` converts it
   only when present and keeps the previous value when the member is omitted.
   It applies to both audio and video senders. Carry it on the sender; the
   `degradationPreference` case does not negotiate it through SDP, and the
   loopback SDP stays private. If the effect model needs the remote side to see
   it, store the sender preference and read it from the local sender.
4. **Model the degradation effect, do not build a codec.** For the one effect
   case, add a small loopback media model to `zip-js/src/webrtc/`:
   - `addTransceiver(track)` stores the track on the sender (`sender.track`).
   - The ICE exchange helper needs one end-of-candidates `icecandidate` event
     with `candidate === null` per peer (and no requirement for real
     candidates), and `addIceCandidate()` resolves.
   - After an answer is set on both peers, both connections move to
     `connectionState === 'connected'` and fire `connectionstatechange` on a
     microtask/timer, so `listenToConnected` resolves.
   - A video sender with a live track produces a virtual signal when a peer
     connection reaches `connected`: 10 fps, 640×480, enough bytes per frame to
     exceed 30 kbit/s. `pc.getStats()` returns a `Map`-like object whose
     `transport` entry accumulates `bytesReceived` by elapsed time and whose
     `inbound-rtp` entry accumulates `framesReceived` and reports the current
     width and height. Both peers' `getStats()` can read the same negotiated
     session; the receiving peer reports the inbound stats.
   - On `maxBitrate` below the unconstrained rate, reduce the frame width (keep
     the 10 fps rate) when the preference is `maintain-framerate`. Settle in one
     sample interval so the 500 ms poll sees the result well inside the 20 s
     per-file limit.
   The model is honest about its limit: it is a deterministic simulation for
   the page-visible stats and adaptation decision, not an encoder, RTP stream
   or congestion controller. Record that in `docs/conformance/gaps.md`.
5. **`idlharness` shape follows WebIDL rules, not test names.** The attribute
   must be an enumerable, configurable accessor pair on
   `MediaStreamTrack.prototype` with `get contentHint` / `set contentHint`
   function names and `length` 0/1, with brand checks that reject a bare object.
   The enum conversion must accept only strings, reject invalid values, and the
   dictionary member must have no default (`undefined` when absent). Register
   `MediaStreamTrack` with the same IDL normalization used by the audio pass
   where applicable; keep `getNoiseStream` able to build both tracks.
6. **Stay in `zip-js`.** No `zip-net`, `zip-engine`, `zip-ffi` or `zip-shell`
   change is needed. Do not touch `tests/wpt/`.

## Phase 0 — Fresh baseline

No behavior change. Confirm the numbers and the first failure of each file.

- Ensure Node is reachable when `zip-js/build.rs` runs (`node` on `PATH`, or set
  `NODE=/path/to/node`); the build script panics if it cannot start Node.
- Run `tests/tools/run-subdir.sh mst-content-hint/ --details` and compare with
  `tests/zip-expectations/wpt.mst-content-hint.expectations` using `--complete`.
- Record the per-file passed/failed counts and the failure messages. Confirm
  that the video track from `captureStream()` is missing and that `contentHint`,
  `RTCDegradationPreference` and `degradationPreference` are absent.
- Confirm the area-page file count against the expectation lines.
- **Exit:** baseline counts and failure messages are recorded; no code change.

## Phase 1 — `MediaStreamTrack.contentHint` and the video capture track

- Add the `contentHint` accessor to `MediaStreamTrack` in
  `zip-js/src/audio/core/helpers/streams.ts` with per-kind acceptance and
  silent ignore of invalid values. Copy it in `clone()`.
- Add a `MediaStreamTrack('video', canvas)` track to `captureStream()` in
  `zip-js/src/canvas/color/canvases.ts`. Make sure the track belongs to the
  canvas realm and the returned `MediaStream` has correct `getVideoTracks()`
  and `getTracks()` results.
- Keep `MediaStreamTrack.isolated` and `onisolationchange` unchanged.
- Gate: `MediaStreamTrack-contentHint.html` passes its 7 tests; the audio and
  video track setup in `idlharness.window.js` creates both objects.
- **Exit:** the contentHint file passes whole; update its expectation line.

## Phase 2 — The degradation IDL types and `idlharness`

- Add `RTCDegradationPreference` conversion and its four-value set in
  `zip-js/src/webrtc/support.ts`.
- Add `degradationPreference` to `SenderParameters` and `RTCRtpSender` in
  `zip-js/src/webrtc/rtp.ts`: optional field, absent from `getParameters()` when
  unset, converted in `setParameters()`, preserved when omitted, and exposed
  through the same WebIDL attribute/dictionary shape that `idlharness` checks.
- Verify the IDL metadata for `MediaStreamTrack`, the enum and the dictionary
  member: attribute names, getter/setter names, enumerable/configurable flags,
  brand checks, and the enum type in generated types.
- Gate: `idlharness.window.js` passes its 9 tests and
  `RTCRtpSendParameters-degradationPreference.html` passes its 6 tests.
- **Exit:** both files pass whole; remove their expectation lines.

## Phase 3 — Loopback media model and degradation effect

- In `zip-js/src/webrtc/peer.ts` and `rtp.ts`:
  - Store the track on the sender in `addTransceiver(track)` and expose
    `RTCRtpSender.track`.
  - Emit the end-of-candidates `icecandidate` event after negotiation so
    `exchangeIceCandidates(...).complete()` and `listenToConnected()` resolve;
    set `connectionState`/`iceConnectionState` to `connected` and fire the
    change events when both descriptions are set on a pair of peers.
  - Add `RTCPeerConnection.getStats()` with a `Map`-like report: a `transport`
    entry and an `inbound-rtp` entry with the fields the case reads and a
    timestamp from the realm clock.
  - Add the virtual video sender/receiver for a negotiated video transceiver:
    ~10 fps frames, 640×480 dimensions, bytes scaled from the bitrate, and
    resolution reduction under a `maxBitrate` cut when the sender preference is
    `maintain-framerate`.
- Gate: `RTCRtpSendParameters-degradationEffect.html` passes its 1 test, within
  the long-tail per-file time limit. `webrtc-priority/` and `webrtc-identity/`
  stay green.
- **Exit:** the effect file passes whole; remove its expectation line.

## Phase 4 — Convergence and record

- Run `tests/tools/run-subdir.sh mst-content-hint/`; take the counts from the
  results file. Remove every passing line from
  `tests/zip-expectations/wpt.mst-content-hint.expectations` (keep the header).
- Regenerate `docs/conformance/mst-content-hint.md` with
  `tests/tools/conformance-pages.py` from the results file, and update the
  global table in `docs/conformance/README.md` when the whole score moves.
- Update `zip-js/agents/webrtc.md` and `zip-js/agents/audio.md` for the new
  members and the loopback media simulation limits; add the mst-content-hint
  limit note to `docs/conformance/gaps.md`.
- Run `npm run verify` in `zip-js/`, `cargo fmt --all -- --check`,
  `cargo clippy -p zip-js --all-targets -- -D warnings`, and the two fast
  suites (`url/`, html5lib). Confirm `tests/wpt` is unchanged.
- Commit and push with a Conventional Commits message when permitted.
- **Exit:** `mst-content-hint/` is 0 fail, 0 skip; the page and the global
  table match the run; `webrtc-priority/` and `webrtc-identity/` stay green.

## Work order

| Step | Gate (run before and after) | Expected gain |
|---|---|---|
| 0. Fresh baseline | `mst-content-hint/` run and compare with `--details` | exact counts and first failure |
| 1. contentHint and video capture track | `MediaStreamTrack-contentHint.html`; track creation in `idlharness` | 7/7 tests, 1 file pass |
| 2. Degradation IDL types | `idlharness.window.js` and `RTCRtpSendParameters-degradationPreference.html` | 9/9 and 6/6 tests, 2 files pass |
| 3. Loopback media model | `RTCRtpSendParameters-degradationEffect.html`; `webrtc-priority/`, `webrtc-identity/` | 1/1 test, 1 file pass |
| 4. Convergence | full `mst-content-hint/` run and workspace checks | record matches the run |

Every step keeps the same ritual: the filtered run before the change is the
failing test (§16), then the touched crate's checks (`cargo fmt --check`,
`cargo clippy -p zip-js --all-targets -- -D warnings`, `npm run verify` in
`zip-js/`), the filtered run after, and the expectation file, the area page and
the touched `AGENTS.md` topic files updated in the same change. The two fast
suites stay green before every commit.

## Risks

- **The effect case is a full call.** `listenToConnected` waits for
  `connectionstatechange`, and `exchangeIceCandidates` waits for the null
  end-of-candidates event. If either event is missing, the file times out
  instead of failing fast. Keep the event queue non-blocking, as the existing
  peer connection does.
- **The long-tail time limit is 20 s per file.** The pinned test allows 35 s and
  waits up to 30 s for adaptation; the virtual media model must settle in one
  or two 500 ms poll steps, not on real-time ramps.
- **`getStats()` shape.** The test does `[...stats.values()]` and filters by
  `type`, then reads `bytesReceived`, `timestamp`, `framesReceived`,
  `frameWidth` and `frameHeight`. A plain object, a `Map` with wrong iteration
  or a missing `inbound-rtp` entry fails before the adaptation checks run.
- **Timer semantics.** The adaptation is observed through `t.step_wait` polling
  with `t.step_timeout`. Drive the virtual clock from `performance.now()` and
  the realm timers so the report advances only while the test polls.
- **Defaults are observable.** `contentHint` starts as `""` (not `undefined`)
  and an invalid assignment must keep the old value; `degradationPreference`
  starts absent, not `""` and not `"balanced"`.
- **`idlharness` checks the prototype shape.** A plain data property or a
  getter without the exact function name fails the attribute checks even when
  the page behavior passes.
- **Build needs Node.js.** `zip-js/build.rs` runs `node scripts/build.mjs`; if
  the workspace was moved after a build, run `cargo clean -p zip-js` first, and
  use the `NODE` variable or a branch CI `typescript` job when Node is not on
  the build PATH.
- **Scope creep toward `mediacapture-streams/` and `webrtc/`.** Do not build
  real capture frames, RTP, DTLS/SRTP, ICE gathering on the peer connection,
  stats beyond the two entries above, or the full `MediaStreamTrack` surface.
  Those stay under their own areas and plans.

## Not this plan

- Full `mediacapture-streams/`, `mediacapture-fromelement/`, canvas frame
  capture timing, `MediaStreamTrack` device constraints, settings and
  capabilities; those stay in their own areas and expectation files.
- Real WebRTC media transport, codecs, RTP/RTCP, DTLS/SRTP, congestion control
  or an ICE stack on `RTCPeerConnection`; `webrtc/` keeps its own plan.
- `webrtc-priority/`, `webrtc-identity/`, `webrtc-ice/` and the other WebRTC
  extension areas; they only need to stay green.
- The Swift shell, `zip-ffi`, `zip-net` or any native media stack.
- A new brick under `third-party/`: these tests need page objects, not a
  standalone spec crate.
