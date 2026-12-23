# The WebRTC SVC work plan

Status: phases 0 to 5 are done on 2026-12-23 at pin `3d7a5a5`. The area passes
both the 5 test files (67 tests), the expectation file has no `fail` line, and
the record pages come from the run. The deliberate limits of the loopback media
model are recorded in [`conformance/gaps.md`](../conformance/gaps.md) and
[`zip-js/agents/webrtc.md`](../../zip-js/agents/webrtc.md).

This plan brings the `webrtc-svc/` area from its recorded baseline to 100 % of
its in-scope test files. The test rules stay in §16
([`07-testing.md`](../07-testing.md)): the suite is the test, no upstream case
changes, and every count comes from a run. The engine boundary stays in
[`03-architecture.md`](../03-architecture.md): the WebRTC page API lives in
`zip-js`, and the shell and `zip-ffi` see nothing new.

## Where webrtc-svc stands

Taken from the record at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753` on 2026-12-22 (before the
`webrtc-priority/` work of 2026-12-23 finished):

- `webrtc-svc/` holds **5 in-scope test files**: **0 pass, 5 fail, 0 skip,
  0 not run** (0.0 % of all remaining).
- The five files and their recorded results:
  - `RTCRtpParameters-scalability.html` (5 tests, 0 passed, 5 failed).
  - `RTCRtpParameters-scalability-av1.html` (28 tests, 0 passed, 28 failed).
  - `RTCRtpParameters-scalability-vp9.html` (28 tests, 0 passed, 28 failed).
  - `RTCRtpParameters-scalability-vp8.html` (3 tests, 0 passed, 3 failed).
  - `RTCRtpParameters-scalability-h264.html` (3 tests, 0 passed, 3 failed).
- The expectation file `tests/zip-expectations/wpt.webrtc-svc.expectations`
  has these five `fail` lines and nothing else. The area runs through
  `tests/tools/run-longtail.sh` (`tests/tools/longtail-areas.txt`) and
  `tests/tools/run-subdir.sh`.
- The spec is the Scalable Video Coding (SVC) Extension for WebRTC
  (`https://w3c.github.io/webrtc-svc/`). The IDL in
  `tests/wpt/interfaces/webrtc-svc.idl` has one member:
  - `partial dictionary RTCRtpEncodingParameters { DOMString scalabilityMode; };`

What the engine already has:

- `zip-js/src/webrtc/` (`peer.ts`, `rtp.ts`, `sdp.ts`, `datachannel.ts`,
  `identity.ts`, `media.ts`, `bridge.rs`, `types.rs`) has a minimal
  `RTCPeerConnection` with loopback offer/answer signaling over private SDP
  lines, `addTransceiver`, `createDataChannel`, `getSenders`, `ontrack`,
  `RTCRtpSender.getParameters`/`setParameters`, and the shared WebRTC codec
  list in `shared/webrtc-codecs.ts` (`audio/opus`, `video/VP8`, `video/VP9`).
- `RTCRtpEncodingParameters` already carries `active`, `priority`,
  `networkPriority`, `maxBitrate`, `maxFramerate`, `rid` and
  `scaleResolutionDownBy`. It **does not** carry `scalabilityMode`.
- `navigator.mediaCapabilities.encodingInfo` answers `type: 'webrtc'` from the
  shared codec list; `scalabilityMode` is converted and echoed but does not
  affect the answer.
- `HTMLCanvasElement.captureStream`, `MediaStream`, `MediaStreamTrack`, canvas
  drawing and `drawImage` exist. `HTMLVideoElement` exists for files and
  `srcObject`, but has no `videoWidth`/`videoHeight` and no frame model.

What the five files check:

- `RTCRtpParameters-scalability.html` (5 tests, no video pipeline):
  1. `scalabilityMode` set in `sendEncodings` survives `getParameters()`,
     can be changed in `setParameters()`, and is read back.
  2. Without `sendEncodings`, `scalabilityMode` is absent from the encoding.
  3. With `sendEncodings: [{}]`, `scalabilityMode` is absent from the encoding.
  4. `addTransceiver('video', {sendEncodings: [{scalabilityMode:
     'TotalNonsense'}]})` throws `OperationError`.
  5. After loopback offer/answer where the receiver prefers `video/VP8`,
     the sender's `scalabilityMode` is not `'L3T3'` (VP8 does not support it).
  The test uses `pc2.ontrack`, `transceiver.setCodecPreferences([codec])`,
  `exchangeIceCandidates`, `exchangeOfferAnswer` and `getSenders()`. The
  existing peer object must expose the receiver `track` event and
  `setCodecPreferences`.
- `RTCRtpParameters-scalability-{vp8,vp9,h264,av1}.html` (62 tests) call
  `createScalabilityTest(mimeType, modes)` in
  `tests/wpt/webrtc-svc/svc-helper.js`. Each test:
  1. calls `assert_implements_optional(supportsScalabilityMode(...))`. The
     helper passes the **Promise** to a synchronous assert, so it is always
     truthy and the test never skips. The 62 codec-mode tests must really run.
  2. creates a noise video track: `getNoiseStream({video: {signal: 100,
     width: 60, height: 60}})` from `tests/wpt/webrtc/RTCPeerConnection-helper.js`,
     which draws colored frames and a constant box of value 100 on a canvas
     at 100 ms intervals and calls `canvas.captureStream()`.
  3. calls `pc1.addTransceiver(track, {sendEncodings: [{scalabilityMode}]})`
     and filters the receiver codecs with
     `e.transceiver.setCodecPreferences(RTCRtpReceiver.getCapabilities('video').codecs.filter(c => c.mimeType == mimeType))`.
  4. exchanges ICE candidates and offer/answer, waits for `pc2.ontrack`,
     sets `video.srcObject = new MediaStream([remoteTrack])`, waits for
     `loadedmetadata`, then calls `detectSignal(t, v, 100)`.
  5. `detectSignal` reads `v.videoWidth`/`v.videoHeight` (must be at least
     60×60), draws `v` into a 60×60 canvas and reads the pixel at (40, 40)
     until it is within ±2 of 100.
  6. asserts `pc1.getSenders()[0].getParameters().encodings[0].scalabilityMode`
     equals the requested mode.
  The codec list currently has no `video/H264` or `video/AV1`, so
  `getCapabilities('video')` cannot return a codec for those two files, and
  the `filter` yields no codec to set.

## Dependency and decisions, before any code

1. **`RTCPeerConnection` now exists, but the area baseline is stale.** Run the
   area fresh first. The 2026-12-22 run was made before the priority work
   finished. Some of the five tests may already pass on the existing peer;
   the fresh run decides the real starting point.
2. **Keep the model in `zip-js`.** `scalabilityMode` is a WebIDL string member
   on the sender's encoding dictionary, a validation rule, and a codec
   capability rule. No `zip-net`, `zip-ffi`, `zip-shell` or `zip-engine`
   change is needed. Do not add a new brick: the cases need page objects.
3. **The 62 codec tests need a loopback media path, not a real codec.** The
   pinned tests verify that a noise canvas produces a remote video track whose
   frames reach an `HTMLVideoElement` and `drawImage`, and that the requested
   `scalabilityMode` is returned. They do not inspect encoded bytes. Build a
   small deterministic **loopback media model** beside the existing
   `webrtc/media.ts` model:
   - the canvas capture track samples the source canvas pixels when the video
     element draws the frame;
   - the loopback sender copies the live frame (dimensions and pixel sample)
     to the remote receiver track;
   - `video.srcObject` fires `loadedmetadata` with the track dimensions;
   - canvas `drawImage(video)` reads the track's current pixels, so the
     signal box at (40, 40) becomes readable through `getImageData`.
   Document this as a model in `zip-js/agents/webrtc.md` and
   `docs/conformance/gaps.md`: it has no real VP8/VP9/AV1/H264 encoder, no
   DTLS, no SRTP and no media transport. The suite checks behavior, not
   encoding quality.
4. **Codec capability table.** Extend `shared/webrtc-codecs.ts` so
   `getCapabilities('video')` and Media Capabilities agree. Add the codecs and
   the scalability modes each supports:
   - `video/VP8`: `L1T1`, `L1T2`, `L1T3`;
   - `video/VP9`: the 28 modes of
     `RTCRtpParameters-scalability-vp9.html`, including `S2*`/`S3*` spatial
     modes and `*_KEY` modes;
   - `video/H264`: `L1T1`, `L1T2`, `L1T3`;
   - `video/AV1`: the 28 modes of the AV1 file.
   Media Capabilities `encodingInfo`/`decodingInfo` for `type: 'webrtc'` must
   answer from the same table and treat an unsupported `scalabilityMode` as
   unsupported, as the spec defines. Check this does not regress
   `media-capabilities/` and `media-capabilities-plan.md`.
5. **`scalabilityMode` validation and negotiation.**
   - `convertEncoding()` reads `scalabilityMode` as `DOMString`; absent stays
     absent (no `undefined` key in `getParameters()`).
   - `addTransceiver` validates the mode. An unknown or invalid mode string
     throws `OperationError` (test 4). The spec allows the UA to accept only
     modes it supports; validate the syntax and codec support.
   - `setParameters()` accepts a valid change and rejects an invalid one. The
     negotiation keeps the mode on the sender.
   - After offer/answer, if the selected codec (via `setCodecPreferences` on
     the receiver transceiver) cannot do the requested mode, replace the mode
     with a supported fallback for that codec (for test 5, `L3T3` on VP8);
     otherwise keep it (the codec files assert equality).
   - The sender's live track must reach the receiver: `ontrack` fires on the
     remote peer with a transceiver whose `receiver.track` is the loopback
     track, and `getSenders()` returns the sender.
6. **Model the IDL surface.** `scalabilityMode` is `DOMString`; an invalid
   dictionary value throws `TypeError` in conversion. The WebIDL metadata is
   not registered with the bindings helper yet; leave `idlharness` outside
   this area's scope.
7. **No per-test branches.** The behavior lives in the encoding dictionary,
   codec capability table, negotiation step and loopback media model. The five
   files stay untouched.

## Phase 0 — Fresh baseline

No behavior change. Confirm the numbers and the first failure.

- Run `tests/tools/run-subdir.sh webrtc-svc/` (both the expectation compare
  and a `--details` run through the harness) at the current pin.
- Confirm the counts file by file and the first failure of each file. Record
  which of the five now pass on the minimal peer from the priority work.
- **Exit:** the expectation file matches the fresh run; the failure list above
  is confirmed or corrected in this plan before code starts.

## Phase 1 — `scalabilityMode` on the sender encoding

Smallest change that covers the four non-media tests of
`RTCRtpParameters-scalability.html`.

- In `zip-js/src/webrtc/rtp.ts`:
  - add `scalabilityMode?: string` to `EncodingParameters`;
  - read it in `convertEncoding()` and copy it in `copyEncoding()`;
  - validate the string in `addTransceiver` and throw `OperationError` for a
    value that is not a valid mode string;
  - accept a valid change in `setParameters()`.
- Add the validation helpers beside the existing `support.ts` conversions
  (mode grammar: `L|S` + digits + `T` + digits + optional `h`/`_KEY`).
- Gate: `RTCRtpParameters-scalability.html` tests 1–4 pass; test 5 still
  needs Phase 2.
- **Exit:** absent mode stays absent; legal mode round-trips; invalid mode
  throws `OperationError`.

## Phase 2 — Codec table, negotiation and `setCodecPreferences`

- Extend `shared/webrtc-codecs.ts` with `video/H264`, `video/AV1` and the
  per-codec supported mode sets. Keep Media Capabilities and
  `getCapabilities` on the same table; update
  `media_capabilities/answer.ts` to downgrade/deny an unsupported mode.
- In `zip-js/src/webrtc/rtp.ts` and `peer.ts`:
  - add `RTCRtpReceiver.getCapabilities('video')` entries for all four codecs;
  - implement `RTCRtpTransceiver.setCodecPreferences(codecs)` and include the
    selected codec in the loopback SDP (`sdp.ts`);
  - during the answer/setLocalDescription step, map the sender's
    `scalabilityMode` to the selected codec's supported set (fallback when
    unsupported);
  - add `RTCPeerConnection.getSenders()` returning the transceivers' senders;
  - deliver `track` events on the remote peer with a receiver transceiver and
    track, so `pc2.ontrack` and `e.transceiver.setCodecPreferences` run.
- Gate: `RTCRtpParameters-scalability.html` passes 5/5.
- **Exit:** remove the file's expectation line; the other four files still
  fail on the media path, not on missing objects.

## Phase 3 — Loopback media model for the codec files

- Extend the model in `zip-js/src/webrtc/media.ts` (or a new small
  `src/webrtc/loopback.ts` beside it):
  - connect the canvas capture stream track to the live canvas pixels, with
    the existing `setInterval` drawing;
  - carry the frame (dimensions + pixel access) from the sender track to the
    receiver track over the loopback peer link;
  - make `HTMLVideoElement` accept `srcObject`, expose `videoWidth` and
    `videoHeight` from the track source, and fire `loadedmetadata`;
  - make canvas `drawImage(video)` read the track's current pixels, so
    `getImageData(40, 40)` sees the `signal` box within ±2 of 100;
  - keep the frame model bounded (no frame queue; draw reads the current
    canvas), following the performance rules.
- Gate: `RTCRtpParameters-scalability-vp8.html` passes 3/3.
- **Exit:** one codec file passes whole; `mst-content-hint/` and the other
  existing WebRTC areas stay green.

## Phase 4 — The 62 codec-mode cases

- With the codec table from Phase 2 and the media model from Phase 3, run the
  four codec files. Fix any mode-table or negotiation gap a file exposes by
  spec rule, not per-mode special cases.
- Gate: `RTCRtpParameters-scalability-{vp8,vp9,h264,av1}.html` pass whole
  (62/62 tests); `webrtc-priority/`, `webrtc-identity/`, `webrtc-ice/` and
  `mst-content-hint/` stay green; `media-capabilities/` and `webcodecs/`
  checks do not regress.
- **Exit:** all 62 tests pass.

## Phase 5 — Convergence and record

- Run `tests/tools/run-subdir.sh webrtc-svc/`; take the counts from the
  results file. Remove every passing line from
  `tests/zip-expectations/wpt.webrtc-svc.expectations` (keep the header).
- Regenerate `docs/conformance/webrtc-svc.md` with
  `tests/tools/conformance-pages.py` from the results file, and update the
  global table in `docs/conformance/README.md` when the whole score moves.
- Update the owning topic files: `zip-js/agents/webrtc.md` for the
  `scalabilityMode` member, the codec table and the loopback media model, and
  `docs/conformance/gaps.md` for the deliberate limits (no real codec, no
  DTLS/SRTP, model-based frames) and for the WebRTC areas still under their
  own plans.
- Run `cargo fmt --all -- --check`,
  `cargo clippy --workspace --all-targets -- -D warnings`,
  `cargo test --workspace`, `npm run verify` in `zip-js/`, and the two fast
  suites (`url/`, html5lib). Confirm `tests/wpt` is unchanged.
- Commit and push with a Conventional Commits message.
- **Exit:** `webrtc-svc/` is 5 pass, 0 fail, 0 skip; the page and the global
  table match the run; the other WebRTC areas are unchanged.

## Work order

| Step | Gate (run before and after) | Expected gain |
|---|---|---|
| 0. Fresh baseline | `webrtc-svc/` run and compare with `--details` | exact counts and first failure |
| 1. Sender `scalabilityMode` | `RTCRtpParameters-scalability.html` tests 1–4 | dictionary round-trip and validation |
| 2. Codec table and negotiation | `RTCRtpParameters-scalability.html` 5/5 | codec modes and fallback |
| 3. Loopback media model | `RTCRtpParameters-scalability-vp8.html` 3/3 | frame, video, drawImage path |
| 4. Codec-mode cases | four codec files 62/62; existing WebRTC areas green | AV1/VP9/VP8/H264 files pass |
| 5. Convergence | full `webrtc-svc/` run and workspace checks | record matches run |

Every step keeps the same ritual: the filtered run before the change is the
failing test (§16), then the touched crate's checks (`cargo fmt --check`,
`cargo clippy -p zip-js --all-targets -- -D warnings`, `npm run verify` in
`zip-js/`), the filtered run after, and the expectation file, the area page and
the touched `AGENTS.md` updated in the same change. The two fast suites stay
green before every commit.

## Risks

- **Stale baseline.** The recorded 0 % predates the completed priority work.
  Phase 0 must be a real run; never start from the old numbers.
- **The optional-skip trap.** `assert_implements_optional(supportsScalabilityMode(...))`
  receives a Promise, so it never skips. Do not try to make the helper answer
  `supported: false` to avoid the media path; the tests still run and fail.
- **`drawImage(video)` pixel path.** `detectSignal` reads `videoWidth`,
  `videoHeight` and a 60×60 canvas pixel at (40, 40). If the video element
  does not expose the track's current frame, every codec test times out
  instead of failing fast. Keep the frame read synchronous from the source
  canvas.
- **H264 and AV1 codecs.** Byte strings must match the helper's exact
  `mimeType == mimeType` filter (`video/H264`, `video/AV1`), and
  `mediaCapabilities.encodingInfo` must support them so the suite and the
  capabilities agree.
- **`L3T3` on VP8.** Test 5 negotiates with a receiver that prefers VP8. The
  codec preference must travel in the loopback SDP, and the sender must
  actually downgrade an unsupported mode; leaving `L3T3` fails the test.
- **Scope creep toward `webrtc/`.** Do not build real codecs, DTLS, SRTP or a
  general JSEP engine. The loopback media model is enough for these five
  files and stays documented as a model.
- **Build needs Node.js.** `zip-js/build.rs` runs `node scripts/build.mjs`; if
  the workspace was moved after a build, run `cargo clean -p zip-js` first,
  and if Node or `npm ci` is missing, use a branch CI job.

## Not this plan

- Real VP8/VP9/AV1/H264 encoders or decoders, media transport, DTLS, SRTP,
  RTCP, capture devices or full JSEP; those stay in `webrtc/` and its own plan.
- `webrtc-extensions/`, `webrtc-stats/` and `webrtc-encoded-transform/`;
  each area keeps its own expectation file.
- `webcodecs/` SVC encoding; separate area and plan.
- WebIDL metadata registration for the peer connection objects (`idlharness`).
- The Swift shell, `zip-ffi` or any native WebRTC stack.
- A new brick under `third-party/`: these tests need page objects, not a
  standalone spec crate.
