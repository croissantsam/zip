# Conformance status

Everything about Zip's tests: the suites, the runners, the result, and what does
not run yet.

The rules live in [`07-testing.md`](07-testing.md) (§16) and
[`../tests/README.md`](../tests/README.md). All counts live in the two tables of
this record and nowhere else. Update them in the same change that moves a
number, and keep the other sections free of counts.

## The record

Counts from runs on 2026-12-14, 2026-12-15, 2026-12-16, 2026-12-17, 2026-12-18, 2026-12-19, 2026-12-20 and 2026-12-21, at pin `3d7a5a5`.
Take new counts from a new run, never from this page.

**WPT progress: 22,323 of 64,648 test files pass whole = 34.5 %.**

The scope is every `.html`, `.htm`, `.xhtml`, `.xht` or `.svg` file under `tests/wpt`
except `tools/`, excluding support and reference files (names with `-ref.`,
`-notref.` or `-expected.`, paths under `resources/`, `support/` or `reference/`,
and `.mjs` files) and files that carry neither a `testharness` script nor a
`match` or `mismatch` reftest link. The `conformance-checkers/` files stay in
scope. A file passes only when every test it declares passes.

### The test files

| State | Test files | Share of all | Share of remaining |
|---|---:|---:|---:|
| Pass whole | 22,323 | 34.5 % | — |
| Fail | 27,462 | 42.5 % | 64.9 % |
| Skip | 6,404 | 9.9 % | 15.1 % |
| Not run | 8,459 | 13.1 % | 20.0 % |
| **Total** | **64,648** | **100 %** | **100 %** |

A skipped file ran in a runner that could not test it. A file that is not run
has no runner yet.

### Remaining test files by part

| Part | Test files | Pass | Fail | Skip | Not run | Remaining | Share of remaining |
|---|---:|---:|---:|---:|---:|---:|---:|
| `css/` reftests | 26,320 | 8,209 | 15,064 | 2,898 | 149 | 18,111 | 42.8 % |
| Areas with no runner | 8,309 | 0 | 0 | 0 | 8,309 | 8,309 | 19.6 % |
| `css/` testharness | 8,522 | 896 | 7,174 | 452 | 0 | 7,626 | 18.0 % |
| `html/` outside parser | 8,949 | 3,676 | 3,401 | 1,872 | 0 | 5,273 | 12.5 % |
| `conformance-checkers/` | 4,172 | 4,081 | 0 | 91 | 0 | 91 | 0.2 % |
| `svg/` | 1,587 | 808 | 34 | 745 | 0 | 779 | 1.8 % |
| `referrer-policy/` | 1,483 | 1,397 | 85 | 1 | 0 | 86 | 0.2 % |
| `content-security-policy/` | 899 | 728 | 162 | 9 | 0 | 171 | 0.4 % |
| `mathml/` | 500 | 268 | 195 | 37 | 0 | 232 | 0.5 % |
| `navigation-api/` | 494 | 356 | 138 | 0 | 0 | 138 | 0.3 % |
| `shadow-dom/` | 396 | 79 | 289 | 28 | 0 | 317 | 0.7 % |
| `webvtt/` | 328 | 0 | 74 | 254 | 0 | 328 | 0.8 % |
| `service-workers/` | 278 | 3 | 274 | 1 | 0 | 275 | 0.6 % |
| `fetch/` | 278 | 50 | 217 | 11 | 0 | 228 | 0.5 % |
| `xhr/` | 245 | 159 | 86 | 0 | 0 | 86 | 0.2 % |
| `dom/` | 693 | 582 | 105 | 5 | 1 | 111 | 0.3 % |
| `wasm/` | 323 | 223 | 100 | 0 | 0 | 100 | 0.2 % |
| `cookies/` | 82 | 36 | 46 | 0 | 0 | 46 | 0.1 % |
| `domparsing/` | 96 | 86 | 10 | 0 | 0 | 10 | 0.0 % |
| `webaudio/` | 301 | 298 | 3 | 0 | 0 | 3 | 0.0 % |
| `url/` | 6 | 3 | 3 | 0 | 0 | 3 | 0.0 % |
| `mixed-content/` | 387 | 385 | 2 | 0 | 0 | 2 | 0.0 % |
| **Total** | **64,648** | **22,323** | **27,462** | **6,404** | **8,459** | **42,325** | 100 % |

Rows are rounded to one decimal place, so the shares may not add to exactly
100 %. The parser cases and the `url/` cases are outside the test-file score:
the parser reads `.dat` files and the `url/` runner reads JSON files.

The `Areas with no runner` row expands by top-level area, under the same
scope rule and pin — counted with the whole-suite scope script in
[the reproduce commands](conformance/reproduce.md). It is the long tail: 218
top-level areas, none dominant. Every file here is `Not run` by
definition — no runner has ever executed it — so Pass, Fail and Skip
are 0 and Remaining equals Test files throughout:

| Area | Test files | Pass | Fail | Skip | Not run | Remaining | Share of remaining |
|---|---:|---:|---:|---:|---:|---:|---:|
| `scroll-animations/` | 271 | 0 | 0 | 0 | 271 | 271 | 0.7 % |
| `wai-aria/` | 270 | 0 | 0 | 0 | 270 | 270 | 0.7 % |
| `trusted-types/` | 235 | 0 | 0 | 0 | 235 | 235 | 0.6 % |
| `workers/` | 232 | 0 | 0 | 0 | 232 | 232 | 0.6 % |
| `webrtc/` | 225 | 0 | 0 | 0 | 225 | 225 | 0.5 % |
| `custom-elements/` | 212 | 0 | 0 | 0 | 212 | 212 | 0.5 % |
| `speculation-rules/` | 211 | 0 | 0 | 0 | 211 | 211 | 0.5 % |
| `editing/` | 199 | 0 | 0 | 0 | 199 | 199 | 0.5 % |
| `upgrade-insecure-requests/` | 195 | 0 | 0 | 0 | 195 | 195 | 0.5 % |
| `pointerevents/` | 194 | 0 | 0 | 0 | 194 | 194 | 0.5 % |
| `accname/` | 181 | 0 | 0 | 0 | 181 | 181 | 0.4 % |
| `webxr/` | 174 | 0 | 0 | 0 | 174 | 174 | 0.4 % |
| `core-aam/` | 169 | 0 | 0 | 0 | 169 | 169 | 0.4 % |
| `intersection-observer/` | 164 | 0 | 0 | 0 | 164 | 164 | 0.4 % |
| `web-animations/` | 162 | 0 | 0 | 0 | 162 | 162 | 0.4 % |
| `selection/` | 157 | 0 | 0 | 0 | 157 | 157 | 0.4 % |
| `infrastructure/` | 150 | 0 | 0 | 0 | 150 | 150 | 0.4 % |
| `resource-timing/` | 142 | 0 | 0 | 0 | 142 | 142 | 0.3 % |
| `websockets/` | 127 | 0 | 0 | 0 | 127 | 127 | 0.3 % |
| `encoding/` | 116 | 0 | 0 | 0 | 116 | 116 | 0.3 % |
| `permissions-policy/` | 112 | 0 | 0 | 0 | 112 | 112 | 0.3 % |
| `client-hints/` | 107 | 0 | 0 | 0 | 107 | 107 | 0.3 % |
| `webmessaging/` | 106 | 0 | 0 | 0 | 106 | 106 | 0.3 % |
| `encrypted-media/` | 99 | 0 | 0 | 0 | 99 | 99 | 0.2 % |
| `media-source/` | 96 | 0 | 0 | 0 | 96 | 96 | 0.2 % |
| `fullscreen/` | 92 | 0 | 0 | 0 | 92 | 92 | 0.2 % |
| `soft-navigation-heuristics/` | 92 | 0 | 0 | 0 | 92 | 92 | 0.2 % |
| `resources/` | 90 | 0 | 0 | 0 | 90 | 90 | 0.2 % |
| `webmcp/` | 85 | 0 | 0 | 0 | 85 | 85 | 0.2 % |
| `html-ruby-extensions/` | 84 | 0 | 0 | 0 | 84 | 84 | 0.2 % |
| `layout-instability/` | 83 | 0 | 0 | 0 | 83 | 83 | 0.2 % |
| `fedcm/` | 82 | 0 | 0 | 0 | 82 | 82 | 0.2 % |
| `encoding-detection/` | 75 | 0 | 0 | 0 | 75 | 75 | 0.2 % |
| `largest-contentful-paint/` | 75 | 0 | 0 | 0 | 75 | 75 | 0.2 % |
| `preload/` | 73 | 0 | 0 | 0 | 73 | 73 | 0.2 % |
| `uievents/` | 73 | 0 | 0 | 0 | 73 | 73 | 0.2 % |
| `event-timing/` | 72 | 0 | 0 | 0 | 72 | 72 | 0.2 % |
| `forced-colors-mode/` | 68 | 0 | 0 | 0 | 68 | 68 | 0.2 % |
| `payment-request/` | 66 | 0 | 0 | 0 | 66 | 66 | 0.2 % |
| `png/` | 65 | 0 | 0 | 0 | 65 | 65 | 0.2 % |
| `jpegxl/` | 63 | 0 | 0 | 0 | 63 | 63 | 0.2 % |
| `clipboard-apis/` | 61 | 0 | 0 | 0 | 61 | 61 | 0.1 % |
| `mediacapture-streams/` | 60 | 0 | 0 | 0 | 60 | 60 | 0.1 % |
| `signed-exchange/` | 60 | 0 | 0 | 0 | 60 | 60 | 0.1 % |
| `navigation-timing/` | 59 | 0 | 0 | 0 | 59 | 59 | 0.1 % |
| `long-animation-frame/` | 57 | 0 | 0 | 0 | 57 | 57 | 0.1 % |
| `quirks/` | 56 | 0 | 0 | 0 | 56 | 56 | 0.1 % |
| `paint-timing/` | 55 | 0 | 0 | 0 | 55 | 55 | 0.1 % |
| `close-watcher/` | 53 | 0 | 0 | 0 | 53 | 53 | 0.1 % |
| `element-timing/` | 52 | 0 | 0 | 0 | 52 | 52 | 0.1 % |
| `webauthn/` | 52 | 0 | 0 | 0 | 52 | 52 | 0.1 % |
| `container-timing/` | 51 | 0 | 0 | 0 | 51 | 51 | 0.1 % |
| `import-maps/` | 49 | 0 | 0 | 0 | 49 | 49 | 0.1 % |
| `sanitizer-api/` | 49 | 0 | 0 | 0 | 49 | 49 | 0.1 % |
| `compat/` | 47 | 0 | 0 | 0 | 47 | 47 | 0.1 % |
| `focus/` | 41 | 0 | 0 | 0 | 41 | 41 | 0.1 % |
| `webrtc-encoded-transform/` | 41 | 0 | 0 | 0 | 41 | 41 | 0.1 % |
| `FileAPI/` | 40 | 0 | 0 | 0 | 40 | 40 | 0.1 % |
| `dpub-aam/` | 40 | 0 | 0 | 0 | 40 | 40 | 0.1 % |
| `resize-observer/` | 39 | 0 | 0 | 0 | 39 | 39 | 0.1 % |
| `animation-worklet/` | 37 | 0 | 0 | 0 | 37 | 37 | 0.1 % |
| `html-aam/` | 36 | 0 | 0 | 0 | 36 | 36 | 0.1 % |
| `domxpath/` | 35 | 0 | 0 | 0 | 35 | 35 | 0.1 % |
| `device-bound-session-credentials/` | 34 | 0 | 0 | 0 | 34 | 34 | 0.1 % |
| `orientation-event/` | 34 | 0 | 0 | 0 | 34 | 34 | 0.1 % |
| `digital-credentials/` | 33 | 0 | 0 | 0 | 33 | 33 | 0.1 % |
| `presentation-api/` | 33 | 0 | 0 | 0 | 33 | 33 | 0.1 % |
| `visual-viewport/` | 31 | 0 | 0 | 0 | 31 | 31 | 0.1 % |
| `file-system-access/` | 29 | 0 | 0 | 0 | 29 | 29 | 0.1 % |
| `inert/` | 29 | 0 | 0 | 0 | 29 | 29 | 0.1 % |
| `web-bundle/` | 29 | 0 | 0 | 0 | 29 | 29 | 0.1 % |
| `web-share/` | 29 | 0 | 0 | 0 | 29 | 29 | 0.1 % |
| `webidl/` | 28 | 0 | 0 | 0 | 28 | 28 | 0.1 % |
| `reporting/` | 27 | 0 | 0 | 0 | 27 | 27 | 0.1 % |
| `webgl/` | 27 | 0 | 0 | 0 | 27 | 27 | 0.1 % |
| `input-events/` | 26 | 0 | 0 | 0 | 26 | 26 | 0.1 % |
| `js-self-profiling/` | 26 | 0 | 0 | 0 | 26 | 26 | 0.1 % |
| `scroll-to-text-fragment/` | 26 | 0 | 0 | 0 | 26 | 26 | 0.1 % |
| `notifications/` | 25 | 0 | 0 | 0 | 25 | 25 | 0.1 % |
| `pointerlock/` | 24 | 0 | 0 | 0 | 24 | 24 | 0.1 % |
| `webstorage/` | 24 | 0 | 0 | 0 | 24 | 24 | 0.1 % |
| `cors/` | 23 | 0 | 0 | 0 | 23 | 23 | 0.1 % |
| `speech-api/` | 23 | 0 | 0 | 0 | 23 | 23 | 0.1 % |
| `density-size-correction/` | 22 | 0 | 0 | 0 | 22 | 22 | 0.1 % |
| `document-picture-in-picture/` | 22 | 0 | 0 | 0 | 22 | 22 | 0.1 % |
| `battery-status/` | 21 | 0 | 0 | 0 | 21 | 21 | 0.1 % |
| `geolocation/` | 21 | 0 | 0 | 0 | 21 | 21 | 0.1 % |
| `mediacapture-image/` | 21 | 0 | 0 | 0 | 21 | 21 | 0.1 % |
| `mediacapture-record/` | 20 | 0 | 0 | 0 | 20 | 20 | 0.0 % |
| `requestidlecallback/` | 20 | 0 | 0 | 0 | 20 | 20 | 0.0 % |
| `secure-payment-confirmation/` | 20 | 0 | 0 | 0 | 20 | 20 | 0.0 % |
| `worklets/` | 20 | 0 | 0 | 0 | 20 | 20 | 0.0 % |
| `entries-api/` | 19 | 0 | 0 | 0 | 19 | 19 | 0.0 % |
| `performance-timeline/` | 19 | 0 | 0 | 0 | 19 | 19 | 0.0 % |
| `shape-detection/` | 19 | 0 | 0 | 0 | 19 | 19 | 0.0 % |
| `longtask-timing/` | 17 | 0 | 0 | 0 | 17 | 17 | 0.0 % |
| `picture-in-picture/` | 17 | 0 | 0 | 0 | 17 | 17 | 0.0 % |
| `remote-playback/` | 17 | 0 | 0 | 0 | 17 | 17 | 0.0 % |
| `IndexedDB/` | 16 | 0 | 0 | 0 | 16 | 16 | 0.0 % |
| `eventsource/` | 16 | 0 | 0 | 0 | 16 | 16 | 0.0 % |
| `webusb/` | 16 | 0 | 0 | 0 | 16 | 16 | 0.0 % |
| `clear-site-data/` | 15 | 0 | 0 | 0 | 15 | 15 | 0.0 % |
| `credential-management/` | 15 | 0 | 0 | 0 | 15 | 15 | 0.0 % |
| `hr-time/` | 15 | 0 | 0 | 0 | 15 | 15 | 0.0 % |
| `old-tests/` | 15 | 0 | 0 | 0 | 15 | 15 | 0.0 % |
| `orientation-sensor/` | 15 | 0 | 0 | 0 | 15 | 15 | 0.0 % |
| `screen-orientation/` | 15 | 0 | 0 | 0 | 15 | 15 | 0.0 % |
| `touch-events/` | 15 | 0 | 0 | 0 | 15 | 15 | 0.0 % |
| `user-timing/` | 15 | 0 | 0 | 0 | 15 | 15 | 0.0 % |
| `xml/` | 15 | 0 | 0 | 0 | 15 | 15 | 0.0 % |
| `connection-allowlist/` | 14 | 0 | 0 | 0 | 14 | 14 | 0.0 % |
| `imagebitmap-renderingcontext/` | 14 | 0 | 0 | 0 | 14 | 14 | 0.0 % |
| `js/` | 14 | 0 | 0 | 0 | 14 | 14 | 0.0 % |
| `mediacapture-insertable-streams/` | 14 | 0 | 0 | 0 | 14 | 14 | 0.0 % |
| `webrtc-extensions/` | 14 | 0 | 0 | 0 | 14 | 14 | 0.0 % |
| `mediacapture-extensions/` | 13 | 0 | 0 | 0 | 13 | 13 | 0.0 % |
| `page-visibility/` | 13 | 0 | 0 | 0 | 13 | 13 | 0.0 % |
| `secure-contexts/` | 13 | 0 | 0 | 0 | 13 | 13 | 0.0 % |
| `web-based-payment-handler/` | 13 | 0 | 0 | 0 | 13 | 13 | 0.0 % |
| `webcodecs/` | 13 | 0 | 0 | 0 | 13 | 13 | 0.0 % |
| `accelerometer/` | 12 | 0 | 0 | 0 | 12 | 12 | 0.0 % |
| `network-error-logging/` | 12 | 0 | 0 | 0 | 12 | 12 | 0.0 % |
| `screen-wake-lock/` | 12 | 0 | 0 | 0 | 12 | 12 | 0.0 % |
| `web-locks/` | 12 | 0 | 0 | 0 | 12 | 12 | 0.0 % |
| `beacon/` | 11 | 0 | 0 | 0 | 11 | 11 | 0.0 % |
| `cookiestore/` | 11 | 0 | 0 | 0 | 11 | 11 | 0.0 % |
| `gamepad/` | 11 | 0 | 0 | 0 | 11 | 11 | 0.0 % |
| `html-media-capture/` | 11 | 0 | 0 | 0 | 11 | 11 | 0.0 % |
| `is-input-pending/` | 11 | 0 | 0 | 0 | 11 | 11 | 0.0 % |
| `mediacapture-fromelement/` | 11 | 0 | 0 | 0 | 11 | 11 | 0.0 % |
| `permissions/` | 11 | 0 | 0 | 0 | 11 | 11 | 0.0 % |
| `screen-capture/` | 11 | 0 | 0 | 0 | 11 | 11 | 0.0 % |
| `serial/` | 11 | 0 | 0 | 0 | 11 | 11 | 0.0 % |
| `streams/` | 11 | 0 | 0 | 0 | 11 | 11 | 0.0 % |
| `subresource-integrity/` | 11 | 0 | 0 | 0 | 11 | 11 | 0.0 % |
| `audio-output/` | 10 | 0 | 0 | 0 | 10 | 10 | 0.0 % |
| `document-policy/` | 10 | 0 | 0 | 0 | 10 | 10 | 0.0 % |
| `webrtc-stats/` | 10 | 0 | 0 | 0 | 10 | 10 | 0.0 % |
| `ambient-light/` | 9 | 0 | 0 | 0 | 9 | 9 | 0.0 % |
| `fenced-frame/` | 9 | 0 | 0 | 0 | 9 | 9 | 0.0 % |
| `gyroscope/` | 9 | 0 | 0 | 0 | 9 | 9 | 0.0 % |
| `loading/` | 9 | 0 | 0 | 0 | 9 | 9 | 0.0 % |
| `magnetometer/` | 9 | 0 | 0 | 0 | 9 | 9 | 0.0 % |
| `idle-detection/` | 8 | 0 | 0 | 0 | 8 | 8 | 0.0 % |
| `mediasession/` | 8 | 0 | 0 | 0 | 8 | 8 | 0.0 % |
| `server-timing/` | 8 | 0 | 0 | 0 | 8 | 8 | 0.0 % |
| `web-nfc/` | 8 | 0 | 0 | 0 | 8 | 8 | 0.0 % |
| `annotation-model/` | 7 | 0 | 0 | 0 | 7 | 7 | 0.0 % |
| `compute-pressure/` | 7 | 0 | 0 | 0 | 7 | 7 | 0.0 % |
| `keyboard-map/` | 7 | 0 | 0 | 0 | 7 | 7 | 0.0 % |
| `scheduler/` | 7 | 0 | 0 | 0 | 7 | 7 | 0.0 % |
| `subapps/` | 7 | 0 | 0 | 0 | 7 | 7 | 0.0 % |
| `svg-aam/` | 7 | 0 | 0 | 0 | 7 | 7 | 0.0 % |
| `video-rvfc/` | 7 | 0 | 0 | 0 | 7 | 7 | 0.0 % |
| `webnn/` | 7 | 0 | 0 | 0 | 7 | 7 | 0.0 % |
| `x-frame-options/` | 7 | 0 | 0 | 0 | 7 | 7 | 0.0 % |
| `ai/` | 6 | 0 | 0 | 0 | 6 | 6 | 0.0 % |
| `annotation-vocab/` | 6 | 0 | 0 | 0 | 6 | 6 | 0.0 % |
| `content-dpr/` | 6 | 0 | 0 | 0 | 6 | 6 | 0.0 % |
| `font-access/` | 6 | 0 | 0 | 0 | 6 | 6 | 0.0 % |
| `graphics-aam/` | 6 | 0 | 0 | 0 | 6 | 6 | 0.0 % |
| `https-upgrades/` | 6 | 0 | 0 | 0 | 6 | 6 | 0.0 % |
| `keyboard-lock/` | 6 | 0 | 0 | 0 | 6 | 6 | 0.0 % |
| `page-lifecycle/` | 6 | 0 | 0 | 0 | 6 | 6 | 0.0 % |
| `payment-method-basic-card/` | 6 | 0 | 0 | 0 | 6 | 6 | 0.0 % |
| `console/` | 5 | 0 | 0 | 0 | 5 | 5 | 0.0 % |
| `contenteditable/` | 5 | 0 | 0 | 0 | 5 | 5 | 0.0 % |
| `direct-sockets/` | 5 | 0 | 0 | 0 | 5 | 5 | 0.0 % |
| `storage/` | 5 | 0 | 0 | 0 | 5 | 5 | 0.0 % |
| `web-install/` | 5 | 0 | 0 | 0 | 5 | 5 | 0.0 % |
| `webrtc-svc/` | 5 | 0 | 0 | 0 | 5 | 5 | 0.0 % |
| `window-management/` | 5 | 0 | 0 | 0 | 5 | 5 | 0.0 % |
| `captured-mouse-events/` | 4 | 0 | 0 | 0 | 4 | 4 | 0.0 % |
| `device-posture/` | 4 | 0 | 0 | 0 | 4 | 4 | 0.0 % |
| `merchant-validation/` | 4 | 0 | 0 | 0 | 4 | 4 | 0.0 % |
| `virtual-keyboard/` | 4 | 0 | 0 | 0 | 4 | 4 | 0.0 % |
| `acid/` | 3 | 0 | 0 | 0 | 3 | 3 | 0.0 % |
| `appmanifest/` | 3 | 0 | 0 | 0 | 3 | 3 | 0.0 % |
| `delegated-ink/` | 3 | 0 | 0 | 0 | 3 | 3 | 0.0 % |
| `gpc/` | 3 | 0 | 0 | 0 | 3 | 3 | 0.0 % |
| `mst-content-hint/` | 3 | 0 | 0 | 0 | 3 | 3 | 0.0 % |
| `proximity/` | 3 | 0 | 0 | 0 | 3 | 3 | 0.0 % |
| `trust-tokens/` | 3 | 0 | 0 | 0 | 3 | 3 | 0.0 % |
| `vibration/` | 3 | 0 | 0 | 0 | 3 | 3 | 0.0 % |
| `viewport-segments/` | 3 | 0 | 0 | 0 | 3 | 3 | 0.0 % |
| `webhid/` | 3 | 0 | 0 | 0 | 3 | 3 | 0.0 % |
| `webrtc-identity/` | 3 | 0 | 0 | 0 | 3 | 3 | 0.0 % |
| `apng/` | 2 | 0 | 0 | 0 | 2 | 2 | 0.0 % |
| `audio-session/` | 2 | 0 | 0 | 0 | 2 | 2 | 0.0 % |
| `autoplay-policy-detection/` | 2 | 0 | 0 | 0 | 2 | 2 | 0.0 % |
| `avif/` | 2 | 0 | 0 | 0 | 2 | 2 | 0.0 % |
| `badging/` | 2 | 0 | 0 | 0 | 2 | 2 | 0.0 % |
| `bluetooth/` | 2 | 0 | 0 | 0 | 2 | 2 | 0.0 % |
| `ecmascript/` | 2 | 0 | 0 | 0 | 2 | 2 | 0.0 % |
| `generic-sensor/` | 2 | 0 | 0 | 0 | 2 | 2 | 0.0 % |
| `input-device-capabilities/` | 2 | 0 | 0 | 0 | 2 | 2 | 0.0 % |
| `media-capabilities/` | 2 | 0 | 0 | 0 | 2 | 2 | 0.0 % |
| `nav-tracking-mitigations/` | 2 | 0 | 0 | 0 | 2 | 2 | 0.0 % |
| `push-api/` | 2 | 0 | 0 | 0 | 2 | 2 | 0.0 % |
| `urlpattern/` | 2 | 0 | 0 | 0 | 2 | 2 | 0.0 % |
| `webrtc-priority/` | 2 | 0 | 0 | 0 | 2 | 2 | 0.0 % |
| `WebCryptoAPI/` | 1 | 0 | 0 | 0 | 1 | 1 | 0.0 % |
| `accessibility/` | 1 | 0 | 0 | 0 | 1 | 1 | 0.0 % |
| `annotation-protocol/` | 1 | 0 | 0 | 0 | 1 | 1 | 0.0 % |
| `dpub-aria/` | 1 | 0 | 0 | 0 | 1 | 1 | 0.0 % |
| `eyedropper/` | 1 | 0 | 0 | 0 | 1 | 1 | 0.0 % |
| `geolocation-sensor/` | 1 | 0 | 0 | 0 | 1 | 1 | 0.0 % |
| `gif/` | 1 | 0 | 0 | 0 | 1 | 1 | 0.0 % |
| `graphics-aria/` | 1 | 0 | 0 | 0 | 1 | 1 | 0.0 % |
| `hsts/` | 1 | 0 | 0 | 0 | 1 | 1 | 0.0 % |
| `mediacapture-region/` | 1 | 0 | 0 | 0 | 1 | 1 | 0.0 % |
| `netinfo/` | 1 | 0 | 0 | 0 | 1 | 1 | 0.0 % |
| `payment-method-id/` | 1 | 0 | 0 | 0 | 1 | 1 | 0.0 % |
| `storage-access-api/` | 1 | 0 | 0 | 0 | 1 | 1 | 0.0 % |
| `viewport/` | 1 | 0 | 0 | 0 | 1 | 1 | 0.0 % |
| `web-monetization/` | 1 | 0 | 0 | 0 | 1 | 1 | 0.0 % |
| `webrtc-ice/` | 1 | 0 | 0 | 0 | 1 | 1 | 0.0 % |
| `webtransport/` | 1 | 0 | 0 | 0 | 1 | 1 | 0.0 % |
| **Areas with no runner** | **8,309** | **0** | **0** | **0** | **8,309** | **8,309** | 20.0 % |

The html5lib parser cases in `html/syntax/parsing/resources/*.dat` pass whole,
and all 1,376 `url/` cases pass.

The `dom/`, `fetch/`, `domparsing/` and `mathml/` harnesses also read `.js`
variant files outside this scope; they are not counted here. The `css/`
harness reads the 82 `css/` directories that hold a `testharness.js` case, and
`zip-wpt-reftest` owns the `css/` reftests. `conformance-checkers/` validates
markup rather than browser behavior, so `zip-wpt-validator` runs it against the
`markup-validator` brick. The 4,081 passing files cover every HTML family
(URL attributes, microsyntaxes, content models, ARIA, RDFa and RDFa Lite, SVG
and media queries) and the 110 XHTML files (XML parser and XHTML schema). The 91
skipped files are the 90 `html-its/` files that upstream also ignores, and
`index.html`.

Progress is passing test files divided by all test files. The denominator is
fixed by the checkout and the scope rule above, so every file that starts to
pass moves the percentage. Round to one decimal place (§16).

`wpt.dom.expectations`, `wpt.domparsing.expectations`, `wpt.fetch.expectations`,
`wpt.html.expectations`, `wpt.url.expectations`, `wpt.url-harness.expectations`,
`wpt.conformance-checkers.expectations`, `wpt.css.expectations`,
`wpt.svg.expectations`, `wpt.webaudio.expectations` and `wpt.reftest.expectations` record every failing and every skipped file, so CI
fails on a new failure and reports a new pass. Zip runs the parser cases, the
`url/` JSON cases and documents, part of `dom/`, `fetch/`, `cookies/`,
`xhr/`, `domparsing/`, `mathml/`, `html/`, the eight area harnesses, the
`conformance-checkers/` documents, the `css/` testharness cases and the `css/`
reftests today, and nothing else of WPT.

The `fetch/` part counts the whole `fetch/` directory: the harness reads every
file of the area, and `wpt.fetch.expectations` records every failing and
skipped file of the run. The transport parts pass whole (`fetch/api/headers/`,
`fetch/content-length/`, `fetch/content-disposition/`,
`fetch/content-encoding/`) or nearly, and `fetch/http-cache/` passes every
file except the popup and post-patch cases. What is left falls into groups:
connections are not reused, so `fetch/connection-pool/` times out;
`FetchLater` and compression dictionaries are not implemented; the fetch
metadata headers are missing. `stale-while-revalidate` serves a stale entry
while it revalidates, and the stylesheet and image cases still need their
resource paths. The rest needs a page API, a popup, a worker or mixed content
handling. `request-consume-empty` and `response-consume-empty` expect an empty
`FormData` body, while the standard serializes its closing boundary; those two
WPT cases contradict each other.

## The suites

The WPT suite is a shallow submodule, pinned to one commit and read-only. Never
edit an upstream case. Record a known failure in `tests/zip-expectations/`
instead.

| Suite | Path | What runs today |
|---|---|---|
| WPT | `tests/wpt` | `html/syntax/parsing/resources/*.dat`; the `url/` cases; `dom/`, `domparsing/`, `mathml/`, `html/`, the `url/` documents, `fetch/`, eight other areas and the `css/` testharness cases through `zip-wpt-harness`; the `conformance-checkers/` documents through `zip-wpt-validator`; the `css/` reftests and a filtered `svg/` reftest scope through `zip-wpt-reftest` |

A pin changes in three places together: the submodule checkout, the `revision`
lines of the expectation files, and this page. `zip-conformance compare`
rejects a run whose revision differs from its expectation file.

WPT holds the areas `css/`, `html/`, `svg/`, `mathml/`, `dom/`,
`conformance-checkers/` and many more. `css/` and `html/` are the two largest.

## The tools

| Tool | Job |
|---|---|
| `zip-conformance` | Validates expectation files and compares a run with them |
| `zip-wpt-html-parser` | Runs the html5lib tree construction cases natively |
| `zip-wpt-url` | Runs the `url/` cases against the URL brick |
| `zip-wpt-validator` | Runs the `conformance-checkers/` documents against the `markup-validator` brick |
| `zip-wpt-harness` | Runs the `dom/`, `domparsing/`, `mathml/`, `html/`, `url/`, `css/`, eight other areas and `fetch/` `testharness.js` cases over loopback HTTP and HTTPS |
| `zip-wpt-reftest` | Renders and compares the `css/` reftests, the `mathml/` reftests and a filtered `svg/` scope, and records the reason of every skip |

Each runner writes one results file per run in the `zip-conformance` results
format. A comparison with the expectation file decides pass or fail. A runner
exits `0` when it finished, even when cases failed: failures are data.

## The suite parts

- Parser cases: [`conformance/parser.md`](conformance/parser.md).
- `dom/` cases: [`conformance/dom.md`](conformance/dom.md).
- `url/` cases: [`conformance/url.md`](conformance/url.md).
- What does not run yet: [`conformance/gaps.md`](conformance/gaps.md).
- Commands that reproduce every number: [`conformance/reproduce.md`](conformance/reproduce.md).

## The expectation files

`tests/zip-expectations/` holds one file per suite:

| File | Suite pin |
|---|---|
| `wpt.expectations` | WPT `3d7a5a5` |
| `wpt.url.expectations` | WPT `3d7a5a5` |
| `wpt.url-harness.expectations` | WPT `3d7a5a5` |
| `wpt.dom.expectations` | WPT `3d7a5a5` |
| `wpt.domparsing.expectations` | WPT `3d7a5a5` |
| `wpt.html.expectations` | WPT `3d7a5a5` |
| `wpt.mathml.expectations` | WPT `3d7a5a5` |
| `wpt.mathml-reftest.expectations` | WPT `3d7a5a5` |
| `wpt.conformance-checkers.expectations` | WPT `3d7a5a5` |
| `wpt.svg.expectations` | WPT `3d7a5a5` |
| `wpt.referrer-policy.expectations` | WPT `3d7a5a5` |
| `wpt.content-security-policy.expectations` | WPT `3d7a5a5` |
| `wpt.mixed-content.expectations` | WPT `3d7a5a5` |
| `wpt.service-workers.expectations` | WPT `3d7a5a5` |
| `wpt.shadow-dom.expectations` | WPT `3d7a5a5` |
| `wpt.navigation-api.expectations` | WPT `3d7a5a5` |
| `wpt.webvtt.expectations` | WPT `3d7a5a5` |
| `wpt.fetch.expectations` | WPT `3d7a5a5` |
| `wpt.css.expectations` | WPT `3d7a5a5` |
| `wpt.reftest.expectations` | WPT `3d7a5a5` |

An entry is `fail PATH OWNER REASON` or `skip PATH OWNER REASON`, under a
`suite` line and a `revision` line. `#` starts a comment. The path is relative
to the suite root. The owner starts with `@`. The reason names the failing or
skipped case count.

`zip-conformance compare` rules:

- An unexpected failure fails the run.
- An unexpected pass is reported and does not fail the run.
- A recorded failure that the runner skipped is reported as `skipped_by_runner`.
- A recorded skip that the runner executed is reported as a stale skip.
- A recorded expectation with no result fails a complete run (`--complete`).

Exit codes: `0` success, `1` unexpected failure, a missing result in a complete
run, or an unreadable file, `2` a command line usage error.

The format is documented in
[`../tests/zip-expectations/README.md`](../tests/zip-expectations/README.md).

For `mathml/`, the record row merges the two runners by path. The 217
`testharness.js` files take their state from `zip-wpt-harness` and
`wpt.mathml.expectations`; the 283 reftests take their state from
`zip-wpt-reftest --filter mathml` and `wpt.mathml-reftest.expectations`.
`zip-wpt-harness` writes a `skip` result for every reftest because it does not
compare pixels; that line does not decide the reftest file's final state.


## Update the record

When a change moves a count:

1. Run the suite again and take the numbers from the run.
2. Change the tables in "The record". Do not repeat a number in another section.
3. Update the `tests/zip-expectations/` entries. Remove an entry when Zip starts
   to pass it: an unexpected pass is reported and CI stays green.
4. State the new numbers in the task report.

## Where the work is

In order of what moves the number most:

1. The long tail of `dom/nodes`: most of the failing files lose only one or
   two checks, and many declare no test at all because the first line of their
   script throws. One file lost that way is worth many checks.
2. The stream API of `domparsing/` — `streamAppendHTML`, `streamReplaceWithHTML`
   and the sanitizer — which holds 1,545 of its remaining checks. A declarative
   shadow root does not attach, and an inserted `<script>` runs only through the
   `Unsafe` family.
3. The geometry of the tentative `OpaqueRange` suite, whose other files
   pass: `getBoundingClientRect` answers zero for every element, so a value
   range has no width, and `highlight` and `highlightsFromPoint` need the CSS
   Custom Highlight API.
4. A handler content attribute such as `onclick` set through `setAttribute`
   installs no listener: it costs `remove-unscopable` and others. A custom
   element still cannot upgrade, because `HTMLElement` is not constructible.
5. The XML leftovers above: the tag match, `lookupPrefix`, and `CDATASection`
   with its node type in the brick.
6. The flattened tree, `customElements`, `window.frames` as the window proxy,
   and the timer driver of the harness for a repeating interval.
