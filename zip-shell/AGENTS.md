# zip-shell

## Responsibility

The macOS SwiftUI application. It owns windows, the tab strip, the address bar, the status row
and the event poll. It owns no HTML, CSS, script, layout or rendering logic.

It talks to the engine only through `CZip`, the Clang module over
`zip-ffi/include/zip.h`. Never import an engine crate from Swift.

## Files

| Path | Role |
|---|---|
| `CZip/module.modulemap` | Clang module over `zip-ffi/include/zip.h` |
| `Sources/ZipEngine.swift` | Engine wrapper and C ABI calls |
| `Sources/BrowserModel.swift` | Browser state, tabs, navigation, event poll and window geometry |
| `Sources/BrowserViews.swift` | SwiftUI views: tab strip, toolbar, status row and page view |
| `Sources/ZipShellApp.swift` | Application entry point |
| `build.sh` | Builds `build/Zip.app`, with `--open` to launch it |

## Rules

- The ABI is not thread-safe. Every `zip-ffi` call runs on the main actor.
- `BrowserModel` is the only type that calls the engine.
- Copy a `zip_engine_last_error` message at once; the pointer is borrowed.
- `zip_engine_copy_page_url`, `zip_engine_copy_page_title`,
  `zip_engine_copy_page_pixels` and `zip_engine_copy_page_full_pixels` need
  two passes: length first, then the buffer.
- Check the ABI version at startup and refuse to run on a mismatch.
- Read the page URL and state from the engine. Never keep a second copy as the
  source of truth.

## Performance and memory

The shell runs on the main actor and every FFI call is synchronous. Copy page
pixels only after a navigation or viewport change, not on every poll, and keep
no second copy of engine state. Avoid per-frame allocations in the view. Keep
scales and buffers bounded. Measure frame-copy cost when a change affects it.

## Testing

Smoke: build the bundle with `build.sh`. Regression: launch the shell and
exercise the affected window, page or font path. Full WPT runs stay in CI and
nightly; the shell owns no suite. Track pass, fail, skip and timeout results
separately and never count an unexecuted check as passed.

## Build and run

```sh
zip-shell/build.sh          # build the bundle
zip-shell/build.sh --open   # build and launch
```

The app needs `libzip_ffi.a` from `target/debug` and the macOS system libraries
`libc++` and `CoreFoundation`, because the engine carries V8.

## Limits

Tabs map one to one to pages of the shared context. The tab strip creates a
page with `zip_engine_create_page`, closes it with `zip_engine_close_page`,
selects it, and picks the neighbor after a close; closing the last tab opens a
fresh home tab. There is no favicon and no reload, stop, back or forward. The
page area shows the pixels of `zip_engine_copy_page_full_pixels` (viewport
width, whole content height) in an `NSScrollView` canvas whose document view is
sized in CSS pixels. The canvas sends pointer events to
`zip_engine_pointer_move`, `pointer_press` and `pointer_release`, and key
events to `zip_engine_key_press` and `key_release`, with DOM key names and
codes. A click on a link or a key typed into a focused control runs through
the live page realm. The hit test does not cross into child frames yet, and the
canvas does not invert CSS transforms. The frame is copied after a
navigation finishes, after a viewport change and when `zip_engine_tick_page`
reports work from the live page realm, not on every poll. Each poll calls
`zip_engine_tick_page` for every tab, so page timers and network responses run
in the live realm and a turn that changed the page copies a new frame. The shell registers system fonts through `zip_engine_set_page_font` and
`zip_engine_set_page_font_family`: the Arial regular, bold, italic and bold
italic faces as the default roles (`Arial.ttf` falls back to `Geneva.ttf`, then
`Helvetica.ttc`), then `Apple Symbols.ttf` and `Arial Unicode.ttf` as fallback
faces for characters the default font lacks, plus every face of the common
system font families enumerated from `NSFontManager`, each font file once, so
CSS `font-family` resolves to a real face at any weight and style and the
generic names pick Helvetica Neue, Times New Roman or Menlo. With no font file
the engine draws synthetic Ahem squares. The engine
paints block boxes, their background colours, borders, gradients, shadows and
outlines. An image still gives an approximate result. The shell polls the `EyeDropper` color picker requests of every tab with
`zip_engine_next_color_picker_request`, serves one with `NSColorSampler`,
converts the picked `NSColor` to sRGB `#rrggbb`, and answers with
`zip_engine_complete_color_picker`. A null color is a dismissal. A dismissed
request from `zip_engine_next_color_picker_dismissal` drops the sampler
reference. A loaded page keeps a live script realm with timers, so a page
timer and, through the page canvas input path, a click-driven request can
reach the sampler. The shell shows the app badge of the selected tab on the Dock tile: each
poll reads it with `zip_engine_page_badge` and sets
`NSApp.dockTile.badgeLabel` to the count, a dot for flag mode, or nil when
the tab has no badge. At start the shell sends the `NSScreen` list to the
engine with `zip_engine_set_screens` (top-left desktop pixels, the primary
screen first, real display names and backing scale). Each poll it applies the
selected tab's requested window bounds from `zip_engine_page_window_geometry`
to the main `NSWindow` (frame and floating level) and reports the real frame
back with `zip_engine_set_page_window_geometry`. Limits: the title bar is part
of the outer frame, popup windows are not separate OS windows, and the page
input path covers the top-level page only, not child frames. The shell sets the page device scale to the window's
`displayScale` through `zip_engine_set_page_device_scale`, so a Retina window
gets an image with two pixels per point and the view shows it at its point
size with no interpolation. Scrolling is vertical only; fixed and sticky boxes
scroll with the content.
