# The WebAudio work plan

This plan brings the `webaudio/` area into the record, one behavior at a
time, driven by its WPT cases. The test rules stay in §16
([`07-testing.md`](07-testing.md)): the suite is the test, no upstream case
changes, and every count comes from a run. The engine boundary stays in
[`03-architecture.md`](03-architecture.md): the engine is platform
independent, so no audio device, CoreAudio or shell type enters it.

## Where WebAudio stands

Taken from the record and the tree at pin `3d7a5a5ccb0373abe7072dab20be08072ac99753`
on 2026-12-16:

- `webaudio/` holds 301 in-scope test files, all of them `Not run`: the
  largest area with no runner, and 0.7 % of the remaining WPT files. There is
  no `wpt.webaudio.expectations` file yet.
- `zip-js` has no audio surface at all: no `AudioContext`, `AudioBuffer` or
  `AudioNode` symbol exists in the crate. The interface a future module
  needs is the Web Audio IDL in `tests/wpt/interfaces/webaudio.idl`
  (BaseAudioContext, the 18 node interfaces, AudioParam, AudioBuffer,
  AudioWorklet).
- The harness already runs the area with no audio-specific code:
  `zip-wpt-harness` takes any suite-relative directory. A probe run on
  `ctor-offlineaudiocontext.html` declares its 23 tests through
  `audit.js` and fails on the first one with
  `ReferenceError` where a `TypeError` belongs (7 passed, 16 failed, 0.2 s).
  `gain.html` and `osc-basic-waveform.html` fail the same way, fast. The
  one classification that bites is `.https.html`: `discover.rs` skips those
  files (`tests/tools/wpt-harness/src/discover.rs:95`), and 60 of the 301
  files carry `.https.`, mostly AudioWorklet, `renderSizeHint` and
  `sinkId` cases.
- `audit.js` (1,445 lines in `tests/wpt/webaudio/resources/`) is a task
  runner over `testharness.js`, not a replacement for it: it wraps `test`
  and `promise_test`, forbids `done()`, and reads samples with the
  `should(...).beCloseToArray` helpers. The current harness drives it
  unchanged, as the probe shows.

The files by directory, in scope:

| Files | Directory |
|---:|---|
| 46 | `the-audioparam-interface/` |
| 39 | `the-audioworklet-interface/` |
| 29 | `the-audiobuffersourcenode-interface/` |
| 21 | `the-audiocontext-interface/` |
| 19 | `the-pannernode-interface/` |
| 16 | `the-biquadfilternode-interface/` |
| 14 | `the-convolvernode-interface/` |
| 11 each | `the-offlineaudiocontext-interface/`, `the-analysernode-interface/`, `the-delaynode-interface/` |
| 9 | `the-audionode-interface/` |
| 8 and under | the other 14 directories, plus `historical.html` |

199 of the files name `OfflineAudioContext` somewhere. That is the
deterministic path, and it is also where most of the score is.

What the area needs that Zip does not have anywhere yet:

- A secure-context signal. `AudioContext` options such as `sinkId`, the
  `AudioWorklet` and the `.https.html` files all presuppose one, and the
  realm installs no `isSecureContext` today.
- Media pipelines. `HTMLMediaElement` exists as an interface
  (`zip-js/src/interfaces.rs:121`) but nothing decodes or plays media, and
  there is no `MediaStream` or `getUserMedia`. The media-element and
  media-stream source nodes (8 files) stay blocked on those areas.
- An offline rendering model: a graph that renders 128-frame quanta on
  demand, with channel mixing, `AudioParam` timelines and source
  scheduling. Nothing in `zip-js` renders samples today; the canvas module
  is the closest precedent for a self-contained numeric surface.

## Decisions, before any code

1. **Offline first, realtime second, audible output last.** Offline
   rendering is deterministic and testable sample by sample. A realtime
   `AudioContext` with no device is a state machine on a virtual clock;
   real output belongs to the host, the way `zip-js` already treats the
   network: the host owns the device, this crate owns the graph and the
   promises. A future `AudioDevice` host trait follows the `Network`
   pattern in `zip-js/AGENTS.md` and is a separate milestone; the shell
   and `zip-ffi` see nothing in this plan.

2. **One feature module in `zip-js`, in JavaScript, like `canvas`.**
   `zip-js/src/audio.rs` joins `audio/*.js` with `include_str!` exactly as
   `zip-js/src/canvas.rs:18` does, one file per responsibility (buffer,
   context, param, nodes, render). The module installs at both realm
   sites, page (`zip-js/src/realm.rs:586`) and frame
   (`zip-js/src/realm.rs:113`); the AudioWorklet global scope gets its own
   install in phase 5. Its interface names join the `hide_interfaces`
   list (`zip-js/src/bindings/mod.rs:111`) so `for (var name in window)`
   stays clean. No brick: the suite is page scripts over a realm, which
   the brick rule excludes, the same blocker as the selector matcher in
   [`brick-chain-plan.md`](brick-chain-plan.md).

3. **DSP in JavaScript first.** The spec's arithmetic is float32, and the
   cases measure it (`gain.html` demands a signal-to-noise ratio of
   148.71 dB). `Float32Array` storage gives that rounding for free, a pull
   render stays inside one realm, and `zip-js` forbids `unsafe`
   (`zip-js/src/lib.rs:25`), which a Rust block processor reading typed
   arrays across V8 would be fighting. The decision gate is measured, not
   argued: if a phase's renders miss their time budget in the harness,
   the hot block functions (FFT, convolution, decode) move behind host
   callbacks and the measurement goes in the phase report.

4. **Pull rendering, in quanta of 128.** `renderQuantumSize` is 128
   frames in every context. Rendering pulls the destination recursively
   per quantum, memoized within the quantum, summing connections in
   `connect()` order because float addition is not associative. A cycle
   renders silence, except a `DelayNode` in the loop, whose state carries
   the previous quantum: that is how feedback delays work in the spec,
   and `delaynode.html` covers it.

5. **Clocks are virtual.** An `OfflineAudioContext` clock is rendered
   frames over sample rate, read inside the quantum that renders them.
   A realtime `AudioContext` advances only when the harness pumps the
   realm, never from the wall clock, so a test that polls `currentTime`
   settles the same way on every run. The harness already compresses
   its timers; the audio clock rides the same steps.

## Phase 0: the runner entry and the baseline

No audio code. The probe above shows the mechanics work.

- Run the whole area and keep the results:
  `tests/tools/baseline-areas.sh webaudio` writes
  `tests/zip-expectations/wpt.webaudio.expectations` with owner
  `@wpt.webaudio`. Files that await a promise nothing settles will take
  the harness timeout path; run per directory with `--filter` if the
  full run is slow, and record the wall time in the report.
- Add the commands beside the other areas: the loop in the root
  `AGENTS.md`, the reproduce block and the suite table in
  [`conformance-status.md`](conformance-status.md), and the `webaudio`
  row moves out of "Areas with no runner" into the main table with counts
  from this run.
- The 60 `.https.html` files land as skips with the discover reason.
  The 8 `.window.js` files run as script tests; `idlharness` among them
  needs the interfaces area server surface and will fail until phase 1
  names exist.

Gate: `zip-conformance compare --complete` is green on the baseline, and
the fast suites (`url/`, html5lib) still pass.

## Phase 1: constructors, buffer, graph bookkeeping, silent render

The cheapest files in the area are the `ctor-*.html` cases and the
option-validation helpers (`audionodeoptions.js` is included by 15 files).
They need correct names, prototype chains and throw order, not samples.

- `AudioBuffer`: the dictionary constructor with its validation order
  (`TypeError` for a wrong shape, `NotSupportedError` `DOMException` for
  out-of-range channels, length or sample rate), `getChannelData`
  returning the one live `Float32Array` per channel, `copyToChannel` and
  `copyFromChannel` with their bounds errors.
- `BaseAudioContext` and `OfflineAudioContext`: both constructor forms
  (the legacy three arguments and the options dictionary), the
  destination node with `channelCount` set from `numberOfChannels` in
  `explicit`/`speakers` mode, `length` answering `null` when the
  dictionary omits it, and `createBuffer`.
- Every `createX()` factory and node constructor returns an object on the
  right prototype (`AudioContext` and `OfflineAudioContext` share
  `BaseAudioContext`, which extends `EventTarget`), validates its
  `AudioNodeOptions` (channel count, mode, interpretation, with the
  per-node defaults the spec table gives), and rejects a foreign or
  closed context. This is one shared options reader, written once.
- `AudioNode.connect` in all overloads, including return of the
  destination node for chaining (`source.connect(gain).connect(out)` is
  how `gain.html` writes it) and `AudioParam` as a destination;
  `disconnect` in all eight overloads with the spec's error cases.
  Connections are recorded as (node, output, node-or-param, input)
  tuples; nothing renders through them yet.
- `AudioParam` intrinsic surface only: `value`, `defaultValue`,
  `minValue`, `maxValue`, `automationRate`, and the scheduling methods
  present and returning the param. Timelines arrive in phase 2.
- `OfflineAudioContext.startRendering()` renders silence of the right
  length and channel count, resolves its promise with an `AudioBuffer`,
  and fires `oncomplete` with an `OfflineAudioCompletionEvent`.
  `suspend()`, `resume()` and `close()` exist with promise behavior;
  incremental timing is phase 2d.

Gate, per directory: `the-offlineaudiocontext-interface/` (minus the
incremental files), `the-audiobuffer-interface/`, and every `ctor-*`
file. Each run starts from its baseline failure, and the expectation
file loses exactly the lines that now pass.

## Phase 2: the offline DSP core

Rendering becomes real, node family by node family. Each step runs its
directory before and after.

### 2a. Sources that produce samples, and two simple nodes

- `Rendering` walks the graph from the destination in 128-frame quanta.
  A shared mixer implements the spec's channel rules once (up-mix,
  down-mix, `speakers` against `discrete`, the three `channelCountMode`
  adjustments per node), because `processing-model/` (3 files) and
  `audionode-channel-rules.html` test that helper through every node.
- `AudioBufferSourceNode`: `start(when, offset, duration)` scheduled in
  frames, `stop()`, linear resampling at `playbackRate` times
  `2^(detune/1200)`, `loop` with `loopStart`/`loopEnd`, a null buffer
  rendering silence, and `onended` queued when the quantum that ends
  the source renders.
- `GainNode` (the `gain` param as an a-rate multiplier),
  `ChannelMergerNode`, `ChannelSplitterNode`, `StereoPannerNode`
  (equal-power pan law), `ConstantSourceNode`, `OscillatorNode` basic
  waveforms with incremental phase, `DelayNode` with its smoothed
  `delayTime` (the `no-dezippering` case measures the smoothing).
- `AudioParam` timeline v1: `setValueAtTime`,
  `linearRampToValueAtTime`, `setTargetAtTime`,
  `cancelScheduledValues`, evaluated per sample when an event falls in
  the quantum and held constant otherwise. Multiple inputs sum with the
  timeline value (the summing junction).

Gate directories: `the-gainnode-interface/` (4),
`the-delaynode-interface/` (11), merger and splitter (8),
`the-stereopanner-interface/` (4), `the-constantsourcenode-interface/`
(6), basic oscillator and buffer-source cases, and the
`the-audioparam-interface/` subset (`setValueAtTime`,
`linearRampToValueAtTime`, `setTargetAtTime`, `summingjunction`,
`method-chaining`).

### 2b. Filters and the analyser

- `BiquadFilterNode`: all eight types with RBJ coefficients, state kept
  across quanta, and `getFrequencyResponse` computed analytically.
- `IIRFilterNode`: feedforward/feedback from its options, with the same
  analytic response method.
- `WaveShaperNode`: curve lookup with linear interpolation between
  curve points. The 2x/4x oversamplers wait until a case demands them;
  the expectation line names the gap.
- `AnalyserNode`: a time-domain ring buffer, an FFT of `fftSize` with a
  Blackman window, exponential smoothing between successive spectra,
  and the byte mappings through `minDecibels`/`maxDecibels`. A small
  radix-2 FFT in JavaScript is enough at these sizes; the gate measures
  it before anything moves to Rust.
- `DynamicsCompressorNode`: the spec's envelope (attack and release
  smoothing coefficients), the soft-knee gain computer, and the
  `reduction` attribute.

Gate directories: biquad (16), IIR (6), waveshaper (7), analyser (11),
compressor (2).

### 2c. Convolution, panner, periodic wave, source edges

- `ConvolverNode`: direct convolution while the impulse response is
  short, FFT overlap-add only if the gate measures the need;
  `normalize` scales by the spec's energy factor,
  `disableNormalization` skips it.
- `PeriodicWave` and `OscillatorNode` `type: "custom"` through
  `setPeriodicWave`, with `disableNormalization` honored.
- `PannerNode` in `equalpower` mode with the linear, inverse and
  exponential distance models and the cone gains. `HRTF` needs a
  measured head-related impulse response set, which is a data decision
  of its own; those files (3 name `HRTF`) keep a fail line naming the
  missing dataset.
- Buffer-source edges: non-finite and negative rates and offsets,
  detune limits, loop bounds, sub-sample starts
  (`sub-sample-start.html` is the delicate one: scheduling is frame
  exact, phase is not).

Gate directories: convolver (14), panner (19, minus HRTF),
periodicwave (2), the rest of buffer-source (29) and oscillator (6).

### 2d. Automation edges and rendering lifecycle

- `exponentialRampToValueAtTime` with its zero and sign-crossing
  exceptions, `setValueCurveAtTime`, `cancelAndHoldAtTime` (the held
  value is the timeline value at the cancel time, computed through the
  ramps it cuts), and retrospective events: an event inserted before
  the current time recomputes the ramp that follows it (the five
  `retrospective-*` files).
- k-rate parameters: the value is computed once per quantum and held,
  which is what the `k-rate-*` files measure outside the worklet.
- `OfflineAudioContext` incremental rendering: `suspend(t)` resolves
  its promise when the render passes `t`, `resume()` continues, and
  `currentTime` inside a callback reads the quantum being rendered.
  Rendering therefore runs as queued quanta between harness pumps, not
  as one synchronous loop, while staying deterministic in the harness
  and resumable in real time later.

Gate directories: the rest of `the-audioparam-interface/` (46 total),
`processing-model/` (3), `the-audionode-interface/` (9), and the
incremental and suspend cases of `the-offlineaudiocontext-interface/`.

## Phase 3: `decodeAudioData`

- The promise form and the legacy success/error callbacks, detachment
  of the input `ArrayBuffer` (`callback-detached-buffer.html` checks
  `byteLength` after the call), a rejection named `EncodingError` for
  unsupported data, and resampling to the context sample rate.
- A WAV decoder first (integer and float PCM, up to 32 channels):
  `js/buffer-loader.js` feeds `.wav` files to buffer-source tests
  through it, and `audiobuffersource-multi-channels.html` decodes
  directly. Parsing in JavaScript over `DataView` is enough.
- A format decision after WAV, from the baseline: count the files that
  decode MP3, OGG, FLAC or AAC, then choose between pure-Rust decoder
  crates behind the `zip-js` boundary and stopping at WAV. One test
  builds a FLAC stream in JavaScript (`flac-builder.js`); nobody writes
  three decoders by hand. Unsupported formats keep a fail line naming
  the format.

Gate: the eight files that call `decodeAudioData` directly, plus the
buffer-loader users that turn green with WAV.

## Phase 4: the realtime `AudioContext`, silent

- Constructor options validated (`sampleRate` in range else
  `NotSupportedError`, `latencyHint` as enum or non-negative number;
  `sinkId` and `renderSizeHint` accepted and recorded, devices are
  phase 5's host question). The context starts `suspended` in the
  harness, because no user activation exists (`navigator.userActivation`
  answers false today), which is the state the creation cases expect.
- `resume()`, `suspend()` and `close()` with their promises and
  `statechange` events in spec order; creating a node on a closed
  context throws `InvalidStateError`; `currentTime` follows the virtual
  clock of decision 5 and freezes while suspended or closed.
- `getOutputTimestamp()` returns a consistent pair, `baseLatency` and
  `outputLatency` answer 0, and `destination` is a real node.
- While `running`, the harness pump renders quanta into it, so an
  `AnalyserNode` or a `ScriptProcessorNode` in a realtime graph
  observes samples instead of silence. No sound leaves the process.

Gate: `the-audiocontext-interface/` (21 files) minus the `sinkId` and
HTTPS cluster, which phase 5 records honestly instead of skipping
silently.

## Phase 5: secure context and the AudioWorklet

Two prerequisites, in this order, because the second is useless without
the first: most worklet cases are `.https.html` (the worklet is
`[SecureContext]`), and the harness skips every `.https.html` document
today (`discover.rs:95`).

### 5a. HTTPS documents, as its own change

4,009 `.https.html` files exist across the suite, so enabling them is a
cross-area change, not a webaudio one. It runs its own full
re-baseline: HTTPS documents load over the HTTPS listener, the realm
answers `isSecureContext` true for secure origins (HTTPS, and loopback
origins the spec treats as trustworthy), and every area's expectation
file is regenerated in the same change, because files that skipped now
execute and fail. Do this once, measure the flip per area first, and
never bundle it with audio behavior.

### 5b. The worklet global scope

- `audioWorklet.addModule(url)` loads the module script into a separate
  V8 context, reusing the worker realm machinery
  (`zip-js/src/worker.rs:789` installs a worker context with its own
  preamble and script loader): `registerProcessor`,
  `currentFrame`, `currentTime`, `sampleRate`, `renderQuantumSize` and
  a `MessagePort`. The construction cases in
  `the-audioworklet-interface/processors/` (calling the base
  constructor twice, missing `super()`, registering a non-constructor)
  pin down the validation.
- `AudioWorkletNode` for a registered name: `numberOfInputs`,
  `numberOfOutputs` and `outputChannelCount` validated against the
  processor, `parameters` an `AudioParamMap` built from the static
  `paramDescriptors()`, each descriptor param k-rate or a-rate.
  `process(inputs, outputs, parameters)` runs per quantum during
  offline rendering; a processor error fires `onprocessorerror` and
  renders silence for that node.
- Module loading stays same-origin through the harness server; the
  cross-origin module cases keep fail lines naming CORS.

Gate: `the-audioworklet-interface/` (39) minus the `renderSizeHint`
files, and the worklet cases inside `the-audioparam-interface/`.

## Phase 6: the recorded tail

These files execute and fail with a named dependency until the area
that owns the dependency lands. None of them blocks phases 0–5.

- Media element source (5 files, plus 2 crash cases outside the
  scope): rendering samples needs media decode and playback; the
  constructor's element-type check lands in phase 1.
- Media stream sources and destination (5 files): needs `MediaStream`
  objects from the capture area. A destination that mints a silent
  stream is possible in phase 4; decide from `silence-detector.js`
  then, not before.
- `sinkId`, `setSinkId()`, `AudioPlaybackStats` and the
  `renderSizeHint` cluster (9 files): device enumeration and render
  sizing. They belong to the host-device milestone of decision 1.
- Panner `HRTF`: a measured impulse-response dataset, sized and
  licensed as its own decision.
- `media-playback-while-not-visible-permission-policy/` (6 files):
  autoplay and visibility policy, which the engine does not model yet.

## Work order

| Step | Gate (run before and after) | Expectation |
|---|---|---|
| 0. Baseline | yes | `wpt.webaudio.expectations` exists, compare green |
| 1. Skeleton | offline-context, buffer, `ctor-*` | constructor files pass |
| 2a–2d. DSP core | one directory per step | files pass whole, no new timeouts |
| 3. Decode | decode and loader files | WAV users pass |
| 4. Realtime state | audiocontext directory | state cases pass |
| 5a. HTTPS docs | all areas, own change | every baseline regenerated |
| 5b. Worklet | audioworklet directory | worklet files pass |
| 6. Tail | n/a | fail lines name the owning area |

Every step keeps the same ritual as the other areas: the filtered run
before the change is the failing test (§16), then `cargo fmt --check`
and `cargo clippy -p zip-js --all-targets -- -D warnings`, a full
`webaudio` compare, and the expectation file, the record in
[`conformance-status.md`](conformance-status.md) and the invariants in
`zip-js/AGENTS.md` updated in the same change. The two fast suites
(`url/`, html5lib) stay green before every commit.

## Risks

- **Sample exactness.** The audit helpers compare against float32
  reference math. Accumulation order (connection order), oscillator
  phase (increment per sample against `sin(2πft)`), biquad coefficient
  precision (float64 coefficients, float32 state) and the delay
  smoothing curve each decide individual files. Expect to tune per
  node against its directory, never to round globally.
- **Channel mixing is the largest spec surface.** It touches every
  node, so the mixer is written once against `processing-model/` in
  step 2a, before the node families spread it.
- **Automation edges are subtle.** Retrospective insertion and
  `cancelAndHoldAtTime` recompute history; they get their own step
  (2d) instead of being smeared across the simple cases.
- **The realtime clock can leak harness time.** Timers are compressed
  10x by the harness; if the audio clock reads `Date.now`, the state
  cases become flaky. Decision 5 exists for this reason.
- **HTTPS enablement has a blast radius.** 4,009 files in other areas
  flip from skip to executed. Step 5a is therefore a standalone change
  with per-area measurements, taken before the worklet, never inside
  the same commit as audio behavior.
- **Denormals and tails.** `no-dezippering`, biquad tail and worklet
  denormal cases measure how silence decays; a node that flushes or
  keeps state where the spec does not will fail exactly those files.

## Done when

- `zip-conformance compare --complete` is green for `webaudio/`, and
  every one of the 301 files either passes or carries a fail or skip
  line whose reason names the missing behavior or owning area.
- `docs/conformance-status.md` carries the `webaudio/` row with counts
  from the last run, moved out of "Areas with no runner".
- `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets
  -- -D warnings` and the two fast suites pass.
- No upstream case was edited, and no expectation line lacks a reason.

## Not this plan

- Audible output, device selection (`sinkId` devices), and the
  `zip-ffi` and shell side of audio playback.
- Media element playback and `MediaStream` capture; those areas own
  their pipelines and this plan only records the dependency.
- The `HRTF` dataset, `renderSizeHint` sizing, and encoding audio data
  (removed from the spec).
