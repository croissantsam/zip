# The WebAudio work plan

This plan continues the `webaudio/` area, one behavior at a time, driven by its
WPT cases. The test rules stay in §16 ([`07-testing.md`](07-testing.md)): the
suite is the test, no upstream case changes, and every count comes from a run.
The engine boundary stays in [`03-architecture.md`](03-architecture.md): the
engine is platform independent, so no audio device, CoreAudio or shell type
enters it.

## Where WebAudio stands

Taken from a run on 2026-12-17 at pin `3d7a5a5`, with the uncommitted harness
change that stops skipping `.https.` and `.sub.` documents. Re-run before you
trust a number.

- The audio module exists: `zip-js/src/audio.rs` installs `audio/core.js`,
  `audio/nodes.js`, `audio/context.js` and `audio/worklet.js` in the page realm
  and in every frame realm (`zip-js/src/realm.rs:121`,
  `zip-js/src/realm.rs:595`). It covers the whole surface of
  `tests/wpt/interfaces/webaudio.idl` at the level of names: `AudioBuffer`,
  `AudioParam`, the 18 node interfaces, the offline render loop, a WAV
  `decodeAudioData`, a virtual-clock `AudioContext` and the AudioWorklet global
  scope.
- The harness runs the area with the HTTPS working tree. The run reports
  **203 pass, 105 fail, 10 skip** (318 outcomes). `the-audioworklet-interface/`
  is green: 42 pass, 0 fail.
- `tests/zip-expectations/wpt.webaudio.expectations` is regenerated from this
  run (105 failure lines, 10 skip lines, 203 passes not listed) and
  `zip-conformance compare --complete` is green. `cargo fmt --all -- --check`
  and `cargo clippy -p zip-js --all-targets -- -D warnings` pass.
- The root `AGENTS.md` now has the `webaudio` commands. `docs/conformance-status.md`
  still lists `webaudio/` under "Areas with no runner": its totals need a full
  all-area re-baseline after the HTTPS change and another worker edits that
  file, so its update is still open.

Progress from the current run:

- Phase 0 is done (record sync).
- Phase 1 is mostly done: `AudioNode` and `BaseAudioContext` inherit
  `EventTarget`; `onended`, `onstatechange`, `oncomplete`, `onsinkchange` are
  listeners; offline `suspend()/resume()` waits at a quantum boundary;
  realtime `AudioContext` auto-starts, changes state in request order and runs a
  bounded microtask pump on start and wake (resume, source start, worklet node
  or message); `DelayNode` feedback loops work with the one-quantum delay clamp;
  `AudioBufferSourceNode` tracks its position, sub-sample start, duration and
  loop bounds, ended state and buffer acquisition; closed contexts still allow
  construction of nodes where the spec permits it.
- Phase 2 is mostly done: the AudioParam timeline handles ramps, targets,
  curves, retrospective insertion and cancellation; parameters sum their input
  connections; a-rate and k-rate values are prepared once per quantum; NaN is
  flushed to `defaultValue`; `AudioBuffer` copy methods, connect/disconnect
  overloads, multi-output node buses and channel merger/splitter channels are
  fixed; the k-rate AudioWorklet cases pass.
- Phase 3a/3b/3c are partly done: biquad coefficients (Q in dB for
  lowpass/highpass, shelf formulas, edge frequencies), `getFrequencyResponse`
  validation, analyser pass-through and validation, waveshaper sequence
  curves and copying, convolver offset, delay input write, panner linear
  rolloff clamp.
- Phase 4 is partly done: WAV chunk sizes are read little-endian and padded,
  extensible format and float width are checked, and an oversized resample is
  rejected before allocation.
- Phase 5 is done: all 42 files under `the-audioworklet-interface/` pass,
  including the processor globals, message-port/blob/wasm cases, parameter map,
  error events, active lifetime, promises, suspend and renderSizeHint; the only
  worklet-related failure left is the media-policy file that needs visibility
  and autoplay policy.

The files by directory, from the run:

| Pass | Fail | Skip | Directory |
|---:|---:|---:|---|
| 32 | 15 | 0 | `the-audioparam-interface/` |
| 9 | 12 | 1 | `the-audiocontext-interface/` |
| 8 | 12 | 0 | `the-pannernode-interface/` |
| 5 | 9 | 0 | `the-convolvernode-interface/` |
| 4 | 7 | 0 | `the-offlineaudiocontext-interface/` |
| 23 | 6 | 1 | `the-audiobuffersourcenode-interface/` |
| 1 | 5 | 0 | `media-playback-while-not-visible-permission-policy/` |
| 11 | 5 | 0 | `the-biquadfilternode-interface/` |
| 0 | 5 | 2 | `the-mediaelementaudiosourcenode-interface/` |
| 2 | 4 | 1 | `the-iirfilternode-interface/` |
| 8 | 3 | 0 | `the-analysernode-interface/` |
| 7 | 3 | 0 | `the-audionode-interface/` |
| 0 | 3 | 0 | `the-mediastreamaudiosourcenode-interface/` |
| 3 | 3 | 0 | `the-oscillatornode-interface/` |
| 9 | 2 | 0 | `the-delaynode-interface/` |
| 0 | 2 | 0 | `the-periodicwave-interface/` |
| 0 | 2 | 0 | `the-scriptprocessornode-interface/` |
| 2 | 2 | 0 | `the-stereopanner-interface/` |
| 2 | 1 | 0 | `processing-model/` |
| 5 | 1 | 0 | `the-channelmergernode-interface/` |
| 5 | 1 | 0 | `the-constantsourcenode-interface/` |
| 0 | 1 | 0 | `the-destinationnode-interface/` |
| 1 | 1 | 0 | `webaudio/` root (`historical.html`, `idlharness.https.window.js`) |
| 1 | 0 | 0 | `the-audio-api/` root (`rendersizehint-smoke-tests.https.html`) |
| 0 | 0 | 5 | `crashtests/` |
| 6 | 0 | 0 | `the-audiobuffer-interface/` |
| 42 | 0 | 0 | `the-audioworklet-interface/` |
| 2 | 0 | 0 | `the-channelsplitternode-interface/` |
| 2 | 0 | 0 | `the-dynamicscompressornode-interface/` |
| 4 | 0 | 0 | `the-gainnode-interface/` |
| 2 | 0 | 0 | `the-mediastreamaudiodestinationnode-interface/` |
| 7 | 0 | 0 | `the-waveshapernode-interface/` |

Script tests inside the area also run: the AudioWorklet `.window.js` cases now
pass; `idlharness.https.window.js` still fails because `WebIDL2` is absent.

What the remaining failures are made of, from the first-failure lines of the
run:

- **AudioWorklet (1 media-policy file).**
  `media-playback-while-not-visible-permission-policy/audioworklet-addmodule-while-interrupted.tentative.https.html`
  needs the visibility/autoplay policy.
- **AudioParam (15).** `cancelAndHoldAtTime` ramp cuts, nominal-range
  introspection, k-rate input cases for panner and compressor, and several long
  automation tests that time out.
- **Context lifecycle (15+7+3 context/node files).** Page lifecycle
  (unload, detached or removed frames), incremental chunked offline rendering,
  `renderSizeHint` quantum sizes, `AudioPlaybackStats`, and the `sinkId` /
  media-policy group that needs the media and device milestones.
- **DSP precision and missing paths.** Biquad automation/notch/highpass
  threshold precision and no-dezippering; analyser FFT scaling and one timer
  limit; convolver channel configurations; IIR precision; panner equal-power
  stereo, cone/orientation automation, distance clamping and HRTF dataset;
  periodic-wave validation; oscillator phase; channel splitter and source
  null-buffer/output-channels/scheduling edges.
- **Decoding and detached buffers.** Non-WAV formats, callback/`DataCloneError`
  ordering, and detached-realm rejection.
- **Infrastructure gaps outside audio.** `idlharness` needs the WebIDL
  interface harness; one file needs ES module loading; media element and
  media stream nodes need the media and capture pipelines; `sinkId`,
  `renderSizeHint`, `AudioPlaybackStats` need the host device milestone;
  `media-playback-while-not-visible` needs visibility and autoplay policy.

## Decisions that stay

1. **Offline first, realtime second, audible output last.** Offline rendering
   is deterministic and sample exact. A realtime context is a state machine on
   a virtual clock, driven by the harness pump. The host owns the device in a
   later milestone; the shell and `zip-ffi` see nothing here.
2. **One feature module in `zip-js`, in JavaScript.** Keep `audio.rs` joining
   `audio/*.js` with `include_str!`, one file per responsibility. No brick: the
   suite is page scripts over a realm. The files have grown past 400 lines
   (`nodes.js` 2,023, `context.js` 1,055, `core.js` 807, `worklet.js` 775);
   split `nodes.js` by node family and `worklet.js` by responsibility before the
   next large change.
3. **DSP stays in JavaScript while it fits the time budget.** The cases compare
   float32 arithmetic (`audit.js`). `Float32Array` storage gives that rounding,
   and `zip-js` forbids `unsafe`. If a phase's renders miss their budget in
   the harness, move only the measured hot function behind a host callback and
   report the measurement.
4. **Pull rendering in 128-frame quanta.** Recursive pull from the destination,
   memoized per quantum, connections summed in `connect()` order. A cycle
   without a `DelayNode` renders silence. The quantum size follows the
   context's `renderSizeHint` when it honors one.
5. **Virtual clocks.** The render time is rendered frames over sample rate. A
   realtime clock advances only when the harness pumps the realm, never from
   the wall clock.

## Phase 0: sync the record

No audio behavior. Do this before any fix so every later comparison is clean.

- Let the harness HTTPS change land, then rerun `webaudio` and take the counts
  from that run. Regenerate `wpt.webaudio.expectations` with
  `baseline-areas.sh webaudio` (or `FORCE=1` only for the first overwrite) so
  the 71 stale fail lines disappear and the three out-of-scope entries stay
  out.
- Add the `webaudio` commands to the root `AGENTS.md` and to "Reproduce every
  number" in [`conformance-status.md`](conformance-status.md). Move the
  `webaudio/` row out of "Areas with no runner" into the main table with the
  new counts, and update the totals.
- Add the audio surface to the invariants of `zip-js/AGENTS.md`: the module
  files, what installs where, the bridge function, and the virtual clock rule.
- Gate: `zip-conformance compare --complete` is green for `webaudio/`, and the
  fast suites (`url/`, html5lib) stay green.

## Phase 1: the pump and the context lifecycle

Unblocks the "never finished" files, the realtime state cases and the source
end events.

- Pump the realm: while a realtime `AudioContext` is `running`, a bounded
  microtask pump renders up to 512 quanta on the virtual clock on auto-start
  and on wake (resume, source start, worklet node or message); a perpetual
  timer would starve the harness `step_wait`/`step_timeout` timers. `currentTime`
  advances only while running and freezes while suspended or closed. Promise
  jobs and events settle through the harness task queue, not inside the render
  call.
- `OfflineAudioContext.suspend(when)` / `resume()`: render as queued quanta
  between pumps instead of one synchronous loop, so the promise resolves when
  the render crosses `when`, `currentTime` reads the quantum being rendered,
  and `oncomplete` fires after the promise.
- `AudioScheduledSourceNode`: `start()` / `stop()` state machine
  (`InvalidStateError` on a second start, non-finite or negative arguments),
  `onended` queued for a null buffer, an unconnected source and a source that
  stops naturally.
- Page lifecycle: close an `AudioContext` when its document unloads or its
  frame is removed; constructors and `decodeAudioData` reject in a detached
  frame or a removed document with `InvalidStateError`; a closed context
  rejects `resume()`, `suspend()`, `close()` again and node creation.
- Context options and state: validate `latencyHint` (enum or non-negative
  number), `sampleRate` range, `sinkId` type; fire `statechange` in spec order
  and after the promise; `AudioContext` starts `suspended` with no user
  activation; `getOutputTimestamp()` returns a consistent pair across realms.
- `AudioNode` bookkeeping: `destination.numberOfOutputs` is 1, all `connect`
  and `disconnect` overloads with `InvalidAccessError` across contexts and
  `TypeError` for a bad destination, `AudioParam` destinations, channel mixing
  in `connect()` order, and a cycle without delay mutes.
- Gate: `the-audionode-interface/` (9), `the-audiocontext-interface/` state and
  lifecycle files, `processing-model/` (3), the source `onended` files,
  `the-offlineaudiocontext-interface/` incremental and suspend cases.

## Phase 2: AudioParam complete

The largest single lever (38 failing files) and the cause of many failures in
every other directory.

- Rewrite the timeline algorithm against the specification: ordered event
  list, value at time, `setValueAtTime`, `linearRampToValueAtTime`,
  `exponentialRampToValueAtTime` (throw only for a zero or sign-crossing
  endpoint where the spec says so; accept tiny non-zero values),
  `setTargetAtTime`, `setValueCurveAtTime` taking `Float32Array` **or** a
  `sequence<float>` with overlap and duration checks, `cancelScheduledValues`,
  and `cancelAndHoldAtTime` that cuts ramps and holds the value at the cancel
  time.
- Retrospective events: an insertion before the current time recomputes the
  ramp that follows it (`retrospective-*`, `adding-events`,
  `event-insertion`).
- Value rules: intrinsic value setter with an automation conflict check,
  clamp to nominal `minValue`/`maxValue` (all node tables), non-finite input
  handling (`nan-param`), writes within a block.
- Rate: a-rate per-sample evaluation, k-rate once per quantum and held for
  the quantum; `automationRate` setter and the fixed-rate flag.
- Summing junction: connections to an `AudioParam` add their signal to the
  timeline value, a-rate inputs sample-wise and k-rate inputs once per
  quantum, with the node's channel mixing. This also unblocks the k-rate node
  families.
- Gate: `the-audioparam-interface/` (46, minus the worklet ones), plus the
  `k-rate-*` files. Run before and after.

## Phase 3: the node families

Each sub-step runs its directories before and after and keeps the previous
gates green.

### 3a. Sources and simple nodes

- `AudioBufferSourceNode`: frame-exact scheduling, sub-sample start and
  offset, duration with loop, loop bounds including a one-sample loop,
  playbackRate and detune including negative and zero (sample-and-hold), null
  buffer channel count, ended event, buffer reuse and transfer
  (`acquire-the-content`).
- `OscillatorNode` and `PeriodicWave`: all basic waveforms from per-sample
  phase, detune limits, `type: custom` with `disableNormalization`, periodic
  wave validation (length match, finite values, non-zero harmonics).
- `ConstantSourceNode`, `GainNode`, `ChannelMergerNode`, `ChannelSplitterNode`
  input and channel rules.
- `StereoPannerNode` and `DelayNode`: equal-power pan with dezippering
  smoothing, delay time clamping and smoothing across quanta, feedback loops
  with a delay.
- Gate: `the-audiobuffersourcenode-interface/` (29),
  `the-oscillatornode-interface/` (6), `the-periodicwave-interface/` (2),
  `the-constantsourcenode-interface/` (6), `the-gainnode-interface/` (4),
  `the-channelmergernode-interface/` (5),
  `the-channelsplitternode-interface/` (2),
  `the-stereopanner-interface/` (4), `the-delaynode-interface/` (11).

### 3b. Filters, analyser, compressor, convolver

- `BiquadFilterNode`: all eight types with float64 coefficients and float32
  state, state carried across quanta, `getFrequencyResponse` analytically,
  automation and dezippering tail.
- `IIRFilterNode`: feedforward/feedback state and analytic response,
  normalization precision.
- `WaveShaperNode`: curve assignment accepting an array, linear
  interpolation, null curve, silent input, copy and limits; 2x/4x oversampling
  only if a case demands it (the expectation line names the gap).
- `AnalyserNode`: time-domain ring buffer, radix-2 FFT of `fftSize` with the
  Blackman window, smoothing, byte mappings through min/max decibels, output
  that passes the input through unchanged, validation of `fftSize` and
  decibel ranges.
- `DynamicsCompressorNode` is already green: keep it.
- `ConvolverNode`: impulse-response channel configurations, normalization
  energy factor, `setBuffer` once-only and null rules, upmixing response
  channels, transferred buffer, realtime path. Direct convolution first; FFT
  overlap-add only if the gate measures the need.
- Gate: `the-biquadfilternode-interface/` (16),
  `the-iirfilternode-interface/` (6), `the-waveshapernode-interface/` (7),
  `the-analysernode-interface/` (11), `the-convolvernode-interface/` (14).

### 3c. Panner and the destination

- `PannerNode`: equal-power panning, linear, inverse and exponential distance
  models, rolloff and distance clamping, cone gain, orientation and position
  automation, `setPosition`/`setOrientation` finite checks.
- `HRTF`: needs a measured impulse-response dataset (size and license are a
  separate decision). Until then the HRTF files keep a fail line naming the
  missing dataset; the already passing negative-elevation case must stay
  green.
- Destination node basic surface: max channel count and `channelCount`.
- Gate: `the-pannernode-interface/` (19 minus HRTF),
  `the-destinationnode-interface/` (1).

## Phase 4: decodeAudioData

- Fix the WAV parser: walk chunks by padded size, parse
  `WAVE_FORMAT_EXTENSIBLE` (`fmt ` size 40) to get the real channel count and
  sample format, and reject invalid headers with `EncodingError`.
- Reject an oversized resample when the output length exceeds
  `AudioBuffer.length` limits before allocating.
- Detachment and callback order: detach the input `ArrayBuffer`; the legacy
  callbacks receive the same rejection/resolution as the promise; a detached
  or invalid data path names `DataCloneError` vs `EncodingError` in the order
  the cases assert.
- Resampling: linear is accepted today; check the fidelity cases that remain
  and improve only where a case fails.
- Format decision from the baseline: count the files that decode MP3, OGG,
  FLAC or AAC; either add pure-Rust decoders behind the module boundary or
  stop at WAV and keep a fail line naming the format.
- Gate: the 8 files that call `decodeAudioData` directly, the buffer-loader
  users that need WAV, and `the-audiobuffersourcenode-interface/` multi-channel
  decode.

## Phase 5: AudioWorklet

The harness HTTPS change is the prerequisite; it should already be in the
baseline from phase 0.

- Worklet global scope: implemented in `zip-js/src/audio/worklet.js` as a
  per-context JavaScript scope object whose identifiers resolve dynamically
  from the context (`currentFrame`, `currentTime`, `sampleRate`,
  `renderQuantumSize`, `registerProcessor`, `AudioWorkletProcessor`, shared
  `port`, `globalThis`, `self`). `addModule(url)` reads `blob:` URLs through
  `__zipObjectUrl`/`Blob.__bytes` and other URLs through
  `__zipAudioWorkletLoad`, deduplicates modules by href, validates processor
  registration and descriptors and reports module errors.
- `AudioWorkletNode`: constructs from a registered name, validates
  `numberOfInputs`, `numberOfOutputs`, `outputChannelCount` against the
  processor, builds an iterable `AudioParamMap` from static parameter
  descriptors (iterable, `size`, `get`, range checks), accepts `parameterData`
  and rejects non-cloneable options (`DataCloneError`).
- Per-quantum `process(inputs, outputs, parameters)`: frozen input arrays,
  zero-length channel for unconnected inputs, zero outputs, active-source
  lifetime, processor error fires `onprocessorerror` with error metadata and
  renders silence for that node, asynchronous `port` messaging including
  transfer lists, SharedArrayBuffer and wasm modules, suspend/resume.
- Implemented and tested: `the-audioworklet-interface/` is 42 pass / 0 fail
  and the worklet cases in `the-audioparam-interface/` pass.

## Phase 6: the recorded tail

These files execute and fail with a named dependency until the owning area
lands. None blocks phases 0–5.

- Media element source (5 files): needs media decode and playback.
- Media stream source and destination (5 files + skips): needs `MediaStream`
  and capture. A silent destination stream can be decided later from the
  cases.
- `sinkId`, `setSinkId`, `AudioPlaybackStats`, `renderSizeHint` device sizing:
  host-device milestone.
- `media-playback-while-not-visible-permission-policy/` (6 files): visibility
  and autoplay policy.
- `idlharness.https.window.js`: WebIDL interface metadata harness, shared
  with other areas.
- `audiocontext-suspend-resume-close.html`: ES module test loading.

## Work order

| Step | Gate (run before and after) | Result |
|---|---|---|
| 0. Record sync | `webaudio` full run | expectations current, record and AGENTS updated, compare green |
| 1. Pump and lifecycle | audionode, audiocontext, processing-model | state, suspend and ended files pass |
| 2. AudioParam | audioparam, k-rate files | 38 files shrink, k-rate helpers work |
| 3a. Sources and simple nodes | eight node directories | sample-exact source and simple node files pass |
| 3b. Filters and analyser | biquad, iir, waveshaper, analyser, convolver | files pass whole |
| 3c. Panner | panner, destination | equalpower and distance files pass; HRTF named |
| 4. Decode | decode and loader files | WAV users pass |
| 5. Worklet | audioworklet | worklet files pass or name CORS |
| 6. Tail | n/a | fail lines name the owning area |

Every step keeps the same ritual: the filtered run before the change is the
failing test (§16), then `cargo fmt --check` and
`cargo clippy -p zip-js --all-targets -- -D warnings`, a full `webaudio`
compare, and the expectation file, [`conformance-status.md`](conformance-status.md)
and `zip-js/AGENTS.md` updated in the same change. Keep the two fast suites
(`url/`, html5lib) green before every commit.

## Risks

- **Sample exactness.** The audit helpers compare against float32 reference
  math. Accumulation order, oscillator phase, biquad coefficient precision,
  delay smoothing and analyser windowing each decide individual files. Tune
  per node against its directory; never round globally.
- **The event loop is the hidden dependency.** Most timeouts and "never
  finished" lines are not DSP bugs. Fixing the pump and promise ordering
  first makes every later gate honest.
- **AudioParam history is subtle.** Retrospective insertion and
  `cancelAndHoldAtTime` recompute the past; they get phase 2 instead of being
  smeared across node fixes.
- **HTTPS enablement changes every count.** Once the harness runs `.https.`
  documents, 65 webaudio skips become executed files and other areas move too.
  Land it alone, take a fresh baselines for all areas, and do not mix it with
  audio behavior.
- **Denormals and tails.** `no-dezippering`, biquad tail and worklet denormal
  cases measure how silence decays. A node that flushes or keeps state where
  the spec does not fails exactly those files.
- **JavaScript DSP time.** A long offline render in JavaScript can hit the
  harness timer budget. Measure per gate; move only the measured hot function
  to a host callback and write the number in the report.
- **`nodes.js` size.** It is 2,023 lines (with `context.js` 1,055, `core.js` 807
  and `worklet.js` 775). Split it by node family and split `worklet.js` before
  the next large change, so each file stays near 200–400 lines.

## Done when

- `zip-conformance compare --complete` is green for `webaudio/`, and every
  in-scope file either passes or carries a fail or skip line whose reason names
  the missing behavior or the owning area.
- `docs/conformance-status.md` carries the `webaudio/` row with counts from
  the last run, outside "Areas with no runner".
- `cargo fmt --all -- --check` and `cargo clippy --workspace --all-targets -- -D
  warnings` pass, and the two fast suites stay green.
- No upstream case was edited.

## Not this plan

- Audible output, device selection (`sinkId` devices), and the `zip-ffi` and
  shell side of audio playback.
- Media element playback and `MediaStream` capture; those areas own their
  pipelines and this plan only records the dependency.
- The `HRTF` dataset and encoding audio data (removed from the spec).
