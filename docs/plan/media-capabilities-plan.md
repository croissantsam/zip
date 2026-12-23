# The Media Capabilities work plan

Status: phases 0 to 6 are done on 2026-12-23 at pin `3d7a5a5`. All seven files
pass (2 document files and 5 script tests, 158 tests), the expectation file has
no `fail` lines and the record pages come from the run. The fixed answers, the
single stub key system and the `Screen` limit are recorded in
[`conformance/gaps.md`](../conformance/gaps.md) and the `zip-js` topic files.

This plan brings the `media-capabilities/` area from its recorded baseline to
100 % of its in-scope test files. The test rules stay in §16
([`07-testing.md`](../07-testing.md)): the suite is the test, no upstream case
changes, and every count comes from a run. The engine boundary stays in
[`03-architecture.md`](../03-architecture.md): `navigator.mediaCapabilities`
and its objects are realm state in `zip-js`; the shell and `zip-ffi` see nothing
new.

## Where media-capabilities stands

Taken from the record at pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753` on 2026-12-22:

- `media-capabilities/` holds **2 in-scope document files**: **0 pass, 2 fail,
  0 skip, 0 not run** (0.0 % of all remaining).
  - `media-capabilities/decodingInfoEncryptedMedia.http.html`
    (`1 tests, 0 passed, 1 failed, 0 timed out, 0.2s`).
  - `media-capabilities/decodingInfoEncryptedMedia.https.html`
    (`21 tests, 0 passed, 21 failed, 0 timed out, 0.2s`).
- The expectation file `tests/zip-expectations/wpt.media-capabilities.expectations`
  also carries five script-test `fail` lines. A `.any.js` file is not counted on
  the area page, which counts documents only, but it gates
  `zip-conformance compare` for the area:
  - `decodingInfo.any.js` (`37 tests, 0 passed, 37 failed`);
  - `decodingInfo-webrtc.any.js` (`16 tests, 0 passed, 16 failed`);
  - `encodingInfo.any.js` (`30 tests, 0 passed, 30 failed`);
  - `encodingInfo-webrtc.any.js` (`15 tests, 0 passed, 15 failed`);
  - `idlharness.any.js` (`38 tests, 22 passed, 16 failed`).
- The area runs through `tests/tools/run-longtail.sh`
  (`tests/tools/longtail-areas.txt`, line 197) and
  `tests/tools/run-subdir.sh`.
- The spec is `https://w3c.github.io/media-capabilities/` (`META.yml`). The IDL
  in `tests/wpt/interfaces/media-capabilities.idl` is:
  - `MediaConfiguration`, `MediaDecodingConfiguration`
    (`required MediaDecodingType type`, optional `keySystemConfiguration`) and
    `MediaEncodingConfiguration` (`required MediaEncodingType type`);
  - enums `MediaDecodingType` (`file`, `media-source`, `webrtc`) and
    `MediaEncodingType` (`record`, `webrtc`);
  - `VideoConfiguration` (`contentType`, `width`, `height`, `bitrate`,
    `framerate`, `hasAlphaChannel`, `hdrMetadataType`, `colorGamut`,
    `transferFunction`, `scalabilityMode`, `spatialScalability`) and
    `AudioConfiguration` (`contentType`, `channels`, `bitrate`, `samplerate`,
    `spatialRendering`);
  - enums `HdrMetadataType` (`smpteSt2086`, `smpteSt2094-10`,
    `smpteSt2094-40`), `ColorGamut` (`srgb`, `p3`, `rec2020`) and
    `TransferFunction` (`srgb`, `pq`, `hlg`);
  - `MediaCapabilitiesKeySystemConfiguration` (`required keySystem`,
    `initDataType`, `distinctiveIdentifier`, `persistentState`, `sessionTypes`,
    `audio`, `video`) and `KeySystemTrackConfiguration` (`robustness`,
    `encryptionScheme`);
  - `MediaCapabilitiesInfo` (`supported`, `smooth`, `powerEfficient`),
    `MediaCapabilitiesDecodingInfo` (`keySystemAccess`, `configuration`) and
    `MediaCapabilitiesEncodingInfo` (`configuration`);
  - `MediaCapabilities` exposed on `(Window, Worker)` with
    `decodingInfo(configuration)` and `encodingInfo(configuration)`, both
    `[NewObject] Promise<...>`; `[SameObject] readonly attribute
    MediaCapabilities mediaCapabilities` on `Navigator` and
    `WorkerNavigator`.
- `idlharness.any.js` checks the IDL over `['html', 'cssom-view']` and adds the
  objects `Navigator: ['navigator']`, `MediaCapabilities:
  ['navigator.mediaCapabilities']`, `Screen: ['screen']` and
  `ScreenLuminance: ['screen.luminance']`. The 16 current failures therefore
  include the missing `MediaCapabilities` surface and possibly the `Screen` /
  `ScreenLuminance` objects that `screen` does not model yet.

What the engine already has:

- Every page, frame and worker realm has a `navigator` object. `sw::install`
  creates `Navigator` / `WorkerNavigator` and resets the navigator prototype;
  feature modules add getters to that prototype after `sw` (see
  `src/netinfo.rs`, `src/netinfo.ts` and `agents/script-modules.md`).
- `src/viewport/js/core/index.ts` defines `window.screen` as a plain object with
  the viewport size, `colorDepth`, `pixelDepth`, `orientation` and no
  `luminance`. There is no `ScreenLuminance` interface object and no
  `Screen` interface object registered with the bindings helper.
- `src/webrtc/rtp.ts` defines `RTCRtpSender`, `RTCRtpReceiver` and
  `RTCRtpTransceiver`, but neither sender nor receiver has the static
  `getCapabilities(kind)` method. The two `*-webrtc.any.js` files call
  `RTCRtpReceiver.getCapabilities("audio"|"video")` and
  `RTCRtpSender.getCapabilities("audio"|"video")` at load time to build their
  codec lists, so they fail before any promise runs.
- `isSecureContext` is already defined per document in `src/mixed.ts`; the
  harness serves `.http.html` over the plain listener and `.https.html` over
  the HTTPS listener (`tests/tools/wpt-harness/AGENTS.md`).
- The harness serves `/resources/WebIDLParser.js` and the IDL files, and
  `src/bindings/mod.rs` `hide_interfaces` hides interface globals from
  `for...in`.

What the engine is missing:

- **No Media Capabilities API at all.** `navigator.mediaCapabilities` does not
  exist and `globalThis.MediaCapabilities` does not exist. That is the first
  failure of the four configuration files and of `idlharness`.
- **No configuration validation or content-type parsing** for the Media
  Capabilities rules: required `type`, at least one of `audio` or `video`,
  positive finite `framerate`, a valid MIME type string with at most one
  parameter and only `codecs`, a single codec that matches the track type, and
  the per-type member restrictions (HDR members and `colorGamut` /
  `transferFunction` on `webrtc` and, for encoding, on `record`;
  `scalabilityMode` rejected for `record` but accepted for `webrtc`;
  `keySystemConfiguration` rejected for `webrtc`).
- **No `MediaCapabilitiesInfo` results.** `decodingInfo` and `encodingInfo` must
  return a promise with `supported`, `smooth`, `powerEfficient` booleans, plus
  `keySystemAccess` (`null` unless a key system is requested and supported) and
  `configuration` for the decoding result.
- **No `RTCRtpSender.getCapabilities` / `RTCRtpReceiver.getCapabilities`** and no
  shared WebRTC codec list. The two `*-webrtc` files require
  `decodingInfo`/`encodingInfo` with `type: 'webrtc'` to say `supported: true`
  for every codec in those lists (except `audio/CN`,
  `audio/telephone-event`, `audio/red`, `video/rtx`, `video/red`,
  `video/ulpfec`, `video/flexfec-03`) and `false` for container content types
  such as `video/webm; codecs="vp09.00.10.08"` and `audio/webm; codecs="opus"`.
- **No key system support.** `decodingInfoEncryptedMedia.https.html` needs
  `org.w3.clearkey` to be reported as supported (with a `keySystemAccess`
  object that has `getConfiguration()` returning a configuration with
  `videoCapabilities[0].encryptionScheme` echoed back), unknown key systems to
  give `supported: false` and `keySystemAccess: null`, and
  `keySystemConfiguration` validation: `persistentState` and
  `distinctiveIdentifier` must be `optional` / `required` / `not-allowed` (the
  test rejects `"foobar"`), `sessionTypes` must be a sequence (a string is
  rejected), `robustness` and `audio`/`video` presence must match the
  configuration, and unknown member values such as `keySystem: {}` must not
  reject. There is no `MediaKeySystemAccess` or `requestMediaKeySystemAccess`
  in `zip-js`.
- **No secure-context check.** `decodingInfo` with `keySystemConfiguration`
  must reject with a `SecurityError` `DOMException` on a non-secure context
  (the `.http.html` case) and accept the same call on HTTPS.
- **No `ScreenLuminance` / `screen.luminance`** with the `min`, `max`, `maxAverage`
  and `current` luminance attributes, and no `Screen` interface object for the
  IDL harness.

## Decisions, before any code

1. **Answer a small, documented capability table; do not probe hardware or
   codecs.** The engine has no media decode stack and no GPU/hardware query.
   Return fixed answers that satisfy the suite and state them in
   `agents/` and `docs/conformance/gaps.md`. No crate outside `zip-js` is
   involved, no host bridge is added and no native codec is probed.
2. **Model the IDL surface, not just the assertions.** `MediaCapabilities` is
   an interface object with an illegal constructor, a prototype with
   `Symbol.toStringTag` `"MediaCapabilities"`, and methods `decodingInfo` and
   `encodingInfo` on the prototype. `navigator.mediaCapabilities` is an
   enumerable, configurable `[SameObject]` getter on `Navigator.prototype` (and
   `WorkerNavigator.prototype`) returning one realm instance and throwing
   `TypeError` for a foreign receiver. Add `"MediaCapabilities"` and
   `"ScreenLuminance"` to the `hide_interfaces` list if they are registered as
   globals.
3. **Share the WebRTC codec list with `src/webrtc/`.** Put the codec entries
   (at least `audio/opus` and `video/VP9`, plus any codec that `getCapabilities`
   reports) in one helper. `RTCRtpSender.getCapabilities(kind)` and
   `RTCRtpReceiver.getCapabilities(kind)` return that list, and
   `decodingInfo`/`encodingInfo` with `type: 'webrtc'` answer `supported: true`
   exactly for those codecs. Do not build a second list in the media module, or
   the two tests will disagree with `getCapabilities`.
4. **Parse the content type per the Media Capabilities rules, not per case.**
   Parse `contentType` as a MIME type string with at most one parameter, and
   that parameter must be `codecs`; no parameter is allowed only when the
   container implies a single codec (`audio/mp3`, `application/ogg; codecs=...`
   stay valid, `video/webm` and `audio/webm` without `codecs` are invalid);
   split `codecs` on commas and reject zero, multiple or mixed-type codecs;
   the codec must match the track type (`video/` for video and `audio/` for
   audio; `application/ogg` with a matching codec is valid). A failing rule
   rejects the promise with `TypeError`.
5. **Validate dictionaries before answering.** Required members and enum
   members convert with WebIDL semantics: `type` must be one of the decoding or
   encoding enums (a missing, `undefined`, `null`, empty or unknown value throws
   `TypeError`), `framerate` must be finite and positive, and each member that
   the spec allows only for some types is rejected with `TypeError` when present
   on the wrong type:
   - decoding:`hdrMetadataType`, `colorGamut`, `transferFunction` rejected for
     `webrtc`; `keySystemConfiguration` rejected for `webrtc`;
   - encoding: `scalabilityMode`, `colorGamut`, `transferFunction` and
     `hdrMetadataType` rejected for `record`; HDR members rejected for `webrtc`;
     `scalabilityMode` accepted for `webrtc`.
   `framerate: 0`, negative and `Infinity` reject the promise.
6. **Use one documented capability answer for `file` and `media-source`.** For
   a valid configuration of these types, report `supported: true`,
   `smooth: true`, `powerEfficient: false` and `keySystemAccess: null`. The one
   test that requires a specific value is the VP9 color-space mismatch: a
   `video/webm; codecs="vp09.00.10.08"` configuration with `hdrMetadataType`,
   `colorGamut: 'rec2020'` and `transferFunction: 'pq'` must report
   `supported: false`. Implement that by reading the VP9 codec string's color
   fields and comparing them with the requested `hdrMetadataType`, `colorGamut`
   and `transferFunction`; do not special-case the test's literal string.
   `keySystemAccess` is `null` when no key system is requested, which JS
   `typeof` already reports as `"object"`.
7. **Minimal key system support, one stub key system.** Implement
   `MediaKeySystemAccess` enough for this area: an object with
   `getConfiguration()` that returns the negotiated configuration, with
   `videoCapabilities` / `audioCapabilities` arrays that echo the requested
   `robustness` and `encryptionScheme`. Support exactly `org.w3.clearkey`; any
   other key system name, and any `encryptionScheme` outside `cenc`, `cbcs`,
   `cbcs-1-9` and `null`, returns `supported: false`, `smooth: false`,
   `powerEfficient: false` and `keySystemAccess: null`. Do not implement actual
   decryption or `requestMediaKeySystemAccess` in this plan; `encrypted-media/`
   keeps its own area and expectation file.
8. **Read the secure-context flag, do not guess it.** `decodingInfo` with a
   `keySystemConfiguration` rejects with `DOMException("...", "SecurityError")`
   when the realm's `isSecureContext` is not `true`. In Phase 0 confirm that
   the harness gives the `.http.html` document `isSecureContext === false` and
   the `.https.html` document `true`; if the harness classifies the plain
   listener as secure, fix the classification in `zip-js` from `location.protocol`
   the same way `mixed.ts` does, not in the test.
9. **Keep the change in `zip-js` only.** No `zip-net`, `zip-engine`, `zip-ffi`
   or `zip-shell` change, and no brick under `third-party/`. The module is a
   TypeScript feature module in the `src/netinfo.ts` style (one bundle entry in
   `scripts/bundles.json`, installed in page, frame and worker realms after
   `sw::install`). If it must be split, use one bundle per responsibility, not
   a new crate.

## Phase 0: a fresh baseline

No behavior change. Only honest numbers and the first failure messages.

- Run `tests/tools/run-subdir.sh media-capabilities/` (or
  `cargo run -p zip-wpt-harness -- media-capabilities --out
  target/wpt.media-capabilities.results --timeout 20 --details`), record wall
  time and compare with `tests/zip-expectations/wpt.media-capabilities.expectations`
  using `--complete`.
- Take the first failure and the list of failing assertion names of each of the
  seven files with `--details`, especially:
  - the 16 failing assertions of `idlharness.any.js` (missing interface, getter,
    enum, dictionary, `Screen` and `ScreenLuminance` members);
  - the first failure of each `*-webrtc.any.js` (likely
    `RTCRtpReceiver.getCapabilities` / `RTCRtpSender.getCapabilities`);
  - whether the `.http.html` page has `isSecureContext === false`.
- Gate: `zip-conformance compare --complete` is green on the baseline and the
  two fast suites (`url/`, html5lib) stay green.

## Phase 1: the IDL surface and `navigator.mediaCapabilities`

- Add a `MediaCapabilities` interface object with illegal constructor, the
  prototype methods `decodingInfo` and `encodingInfo` (initially rejecting
  with a placeholder that the next phases replace, or a working skeleton) and
  `Symbol.toStringTag` `"MediaCapabilities"`.
- Add the `[SameObject]` `mediaCapabilities` getter to `Navigator.prototype` and
  `WorkerNavigator.prototype` through the same install pattern as `netinfo`,
  after `sw::install` in `realm/session.rs`, `realm/frames.rs` and
  `worker/install.rs`. Keep one instance per realm.
- Model the objects that `idlharness` adds:
  - give `screen` a `luminance` object with `min`, `max`, `maxAverage` and
    `current` attributes (fixed in-range values, documented as constants) and
    the `ScreenLuminance` interface object, with `Screen` registered if the
    bindings helper requires it;
  - confirm `ScreenLuminance` and `Screen` pass `idlharness`'s object shape
    check; if `Screen` is already checked by another area, extend it rather than
    replace it.
- Gate: `media-capabilities/idlharness.any.js` passes whole (38/38); check that
  the `idlharness` files of areas that also add `Screen` or `screen.luminance`
  do not regress.

## Phase 2: configuration validation and content-type parsing

- Implement the dictionary conversions and validations of Decision 5:
  required `type` enum, `audio`/`video` presence, `framerate` finite and
  positive, required `contentType`, `width`, `height`, `bitrate`, integer
  conversions, enum conversions for `hdrMetadataType`, `colorGamut`,
  `transferFunction` (`""` and wrong types reject with `TypeError`).
- Implement the content-type parser of Decision 4: valid MIME type string,
  at most one parameter, `codecs` only, single codec matching the track type,
  and the container-implies-single-codec exception.
- Implement the per-type member restrictions of Decision 5 for decoding and
  encoding (`webrtc` rejects HDR members, `colorGamut`, `transferFunction` and
  `keySystemConfiguration`; `record` rejects `scalabilityMode`, `colorGamut`,
  `transferFunction` and `hdrMetadataType`; `scalabilityMode` is accepted for
  `webrtc` encoding).
- Gate: the rejection tests of `decodingInfo.any.js`, `decodingInfo-webrtc.any.js`,
  `encodingInfo.any.js` and `encodingInfo-webrtc.any.js` run to the result
  assertions; record which result assertions still fail.
- **Exit:** validation failures are `TypeError` promise rejections; valid
  configurations reach the answer function; the invalid `type` loop

  (`undefined`, `null`, `''`, `'foobar'`, `'mse'`, ...) rejects every entry.

## Phase 3: results for `file` and `media-source`

- Return `MediaCapabilitiesDecodingInfo` / `MediaCapabilitiesEncodingInfo`
  with `supported`, `smooth`, `powerEfficient` booleans, `keySystemAccess`
  (`null` when no key system is requested) and `configuration` on the decoding
  result, as a new object per call (`[NewObject]` promise).
- Implement the fixed `file`/`media-source` answer of Decision 6, including
  the VP9 codec-string color-space comparison that makes the mismatched
  `bt709` configuration report `supported: false`, and accept
  `spatialRendering` on audio and `hdrMetadataType`/`colorGamut`/
  `transferFunction` on video for `file` and `media-source`.
- Gate: `decodingInfo.any.js` passes whole (37/37) and `encodingInfo.any.js`
  except the `webrtc` lines that Phase 4 owns, or passes whole if the WebRTC
  answer is already routed through the shared codec helper.
- **Exit:** all non-WebRTC result assertions pass.

## Phase 4: the WebRTC codec path

- Add a shared WebRTC codec list and the static `getCapabilities(kind)` methods
  on `RTCRtpSender` and `RTCRtpReceiver` in `src/webrtc/rtp.ts`. They return an
  object with `codecs` entries that have at least `mimeType`, and
  `sdpFmtpLine` where it applies, matching the codec names that Media
  Capabilities accepts.
- Answer `decodingInfo`/`encodingInfo` with `type: 'webrtc'` from that list:
  `supported: true` (with `smooth`/`powerEfficient` booleans) for a codec entry
  in the list, and `supported`, `smooth`, `powerEfficient` all `false` for a
  container content type (`video/webm; codecs=...`, `audio/webm; codecs=...`)
  or any codec not in the list. Accept `scalabilityMode` on `webrtc` video
  encoding; reject HDR members and `keySystemConfiguration` on `webrtc`.
- Gate: `decodingInfo-webrtc.any.js` passes whole (16/16) and
  `encodingInfo-webrtc.any.js` passes whole (15/15). Keep `webrtc-ice/` and
  `webrtc-priority/` green: the `RTCRtpSender`/`RTCRtpReceiver` classes gain
  only the static method.
- **Exit:** the two WebRTC files pass, and the non-WebRTC files stay green.

## Phase 5: encrypted media

- Implement the `keySystemConfiguration` conversion and validation of
  Decision 7: required `keySystem` string, `distinctiveIdentifier` and
  `persistentState` enums (`optional`, `required`, `not-allowed`),
  `sessionTypes` as a sequence of strings, `audio`/`video` track objects with
  `robustness` and `encryptionScheme`, and the robustness/presence mismatch
  rejections. Unexpected member values (`keySystem: {}`, `initDataType: {}`,
  `keySystemConfiguration` with both tracks) must not reject; convert them per
  WebIDL coercion.
- Add the `SecurityError` rejection on a non-secure context (Decision 8) and
  the `org.w3.clearkey` supported answer with a `MediaKeySystemAccess` object
  whose `getConfiguration()` echoes `robustness` and accepts `cenc`, `cbcs`,
  `cbcs-1-9` and `null` as `encryptionScheme`; unknown key systems and unknown
  schemes return `supported: false`, `keySystemAccess: null`. Reject
  `keySystemConfiguration` on `type: 'webrtc'` with `TypeError`.
- Gate: `decodingInfoEncryptedMedia.http.html` passes whole (1/1) and
  `decodingInfoEncryptedMedia.https.html` passes whole (21/21).
- **Exit:** both document files pass, so the area's two in-scope files are
  green.

## Phase 6: convergence and record

- Run `tests/tools/run-subdir.sh media-capabilities/`; take the counts from the
  results file. Remove every passing line from
  `tests/zip-expectations/wpt.media-capabilities.expectations` (keep the
  header; the area has no `fail` lines when all seven files pass).
- Regenerate `docs/conformance/media-capabilities.md` with
  `tests/tools/conformance-pages.py` from the results file, and update the
  global table in `docs/conformance/README.md` when the whole score moves (two
  document files move it; take the numbers from the run).
- Update the owning topic files: the `zip-js` window/interfaces topic for the
  new module, install order, `ScreenLuminance` and the WebRTC
  `getCapabilities` list (a topic file beside `agents/webrtc.md` and
  `agents/window.md`, following `agents/script-modules.md`), and
  `docs/conformance/gaps.md` for the fixed capability answers, the single stub
  key system, the constant screen luminance and the lack of real decoding or
  encryption.
- Run `cargo fmt --all -- --check`,
  `cargo clippy --workspace --all-targets -- -D warnings`,
  `cargo test --workspace`, `npm run verify` in `zip-js/`, and the two fast
  suites (`url/`, html5lib). Confirm `tests/wpt` is unchanged.
- Commit and push with a Conventional Commits message.
- **Exit:** `media-capabilities/` is 2 pass, 0 fail, 0 skip; the page and the
  global table match the run; `webrtc-ice/` and `webrtc-priority/` stay green.

## Work order

| Step | Gate (run before and after) | Expected gain |
|---|---|---|
| 0. Fresh baseline | `media-capabilities/` run and compare with `--details` | exact counts and first failures recorded |
| 1. IDL surface and `navigator.mediaCapabilities` | `idlharness.any.js` | 38/38 tests pass |
| 2. Validation and content-type parsing | four configuration files' rejection tests | `TypeError` rejections pass |
| 3. `file`/`media-source` results | `decodingInfo.any.js`, `encodingInfo.any.js` | 37/37 and 30/30 or the equivalent non-WebRTC part |
| 4. WebRTC codec path | both `*-webrtc.any.js` files, `webrtc-ice/`, `webrtc-priority/` | 16/16 and 15/15, no WebRTC regression |
| 5. Encrypted media | both `decodingInfoEncryptedMedia.*.html` files | 1/1 and 21/21, 2 document files pass |
| 6. Record sync | whole `media-capabilities/` run and workspace checks | 2 pass, 0 fail; gaps recorded |

Every step keeps the same ritual: the filtered run before the change is the
failing test (§16), then the touched crate's checks (`cargo fmt --check`,
`cargo clippy -p zip-js --all-targets -- -D warnings`, the `zip-js`
TypeScript build and verify), the filtered run after, and the expectation
file, the area page and the touched `AGENTS.md` updated in the same change.
The two fast suites stay green before every commit.

## Risks

- **Scope creep toward `encrypted-media/`.** The plan needs only the key system
  validation and one stub `org.w3.clearkey` answer that
  `decodingInfoEncryptedMedia.*.html` checks. Do not implement
  `requestMediaKeySystemAccess`, `MediaKeys`, sessions or decryption; the 99
  `encrypted-media/` files stay in their own area and expectation file.
- **Scope creep toward `webrtc/`.** `RTCRtpSender/Receiver.getCapabilities`
  must return a codec list that is consistent with the Media Capabilities
  answers. Do not add media transport, SDP codec negotiation or real encoding
  support to make it "complete"; the two `*-webrtc.any.js` files only compare
  the codec MIME types.
- **The two WebRTC files read `getCapabilities` at load time.** If the static
  method is missing or returns an empty `codecs` list, the file fails at the
  top before any test body runs. Check the list has at least the two minimal
  codecs and that `sdpFmtpLine` is included only when the codec has one.
- **`codecs` parsing is easy to get wrong.** The tests check multiple
  codecs (`"vp09.00.10.08, vp8"`, `"vorbis, opus"`, mixed audio+video),
  unknown parameters (`foo="bar"`), a single codec with a container that
  implies several (`video/webm`), and a container that implies one
  (`audio/mp3`, `application/ogg; codecs=...`). Follow the spec rules once in
  the parser instead of matching test strings.
- **`typeof keySystemAccess === "object"` is `null` without a key system.**
  Do not invent a fake key system access object when the configuration has no
  `keySystemConfiguration`.
- **Secure-context classification is a harness fact, not a guess.** Verify
  `isSecureContext` on the `.http.html` and `.https.html` cases in Phase 0.
  If the `.http.html` page reports `true` in Zip, the fix belongs in the
  realm's secure-context detection (`mixed.ts` / document origin), not in the
  media module and never in the test.
- **Install order.** `sw::install` creates `Navigator` and resets the
  prototype of `navigator`. Install the media capabilities module after it in
  page, frame and worker realms, and add `mediaCapabilities` to the existing
  prototypes; do not create a second `Navigator`.
- **`Screen` / `ScreenLuminance` overlap with `cssom-view`.** Check which area
  owns the current `screen` object (`viewport`). Extend that object instead of
  replacing it, and re-run the `viewport/` and any `screen`-related
  `idlharness` cases after the change.
- **Build needs Node.js.** `zip-js/build.rs` runs `node scripts/build.mjs`; if
  the workspace was moved after a build, run `cargo clean -p zip-js` first, and
  if Node or `npm ci` is missing, use a branch CI job (`typescript`, `rust`).

## Done when

- `zip-conformance compare --complete` is green for `media-capabilities/` with
  both document files and all five script tests passing whole (2 pass, 0 fail,
  0 skip on the area page; 7 files with no `fail` lines in the expectation
  file).
- `tests/zip-expectations/wpt.media-capabilities.expectations` has no `fail`
  lines, and `docs/conformance/media-capabilities.md` and the global table
  carry counts from the fresh run.
- `zip-js` invariants and `docs/conformance/gaps.md` state the fixed capability
  answers, the single stub key system (`org.w3.clearkey`), the constant screen
  luminance and the absence of real decoding or encryption.
- Workspace checks, the `zip-js` build and verify, the two fast suites,
  `webrtc-ice/` and `webrtc-priority/` pass, and no upstream case was edited.

## Not this plan

- Real codec or hardware capability probing, real media decoding, the
  `encrypted-media/` API (`requestMediaKeySystemAccess`, `MediaKeys`, sessions,
  decryption), and real HDR or color management: no pinned WPT case in this
  area covers them, so they stay a recorded gap.
- The `encrypted-media/` area and its 99 files, its expectation file and its
  record page; only `decodingInfoEncryptedMedia.*.html` is in this area.
- The `webrtc/` area's media transport, SDP negotiation, DTLS/SRTP and codec
  selection; only the shared capability list and the two static
  `getCapabilities` methods are added here.
- Any brick under `third-party/`, the engine, `zip-net` or the shell: this needs
  only the page and worker JavaScript surface.
