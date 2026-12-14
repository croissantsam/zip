# zip-shell

## Responsibility

The macOS SwiftUI application. It owns windows, the address bar, the status row
and the event poll. It owns no HTML, CSS, script, layout or rendering logic.

It talks to the engine only through `CZip`, the Clang module over
`zip-ffi/include/zip.h`. Never import an engine crate from Swift.

## Files

| Path | Role |
|---|---|
| `CZip/module.modulemap` | Clang module over `zip-ffi/include/zip.h` |
| `Sources/ZipShell.swift` | Engine wrapper, browser model and views |
| `build.sh` | Builds `build/Zip.app`, with `--open` to launch it |

## Rules

- The ABI is not thread-safe. Every `zip-ffi` call runs on the main actor.
- `BrowserModel` is the only type that calls the engine.
- Copy a `zip_engine_last_error` message at once; the pointer is borrowed.
- `zip_engine_copy_page_url`, `zip_engine_copy_page_title` and
  `zip_engine_copy_page_pixels` need two passes: length first, then the buffer.
- Check the ABI version at startup and refuse to run on a mismatch.
- Read the page URL and state from the engine. Never keep a second copy as the
  source of truth.

## Build and run

```sh
zip-shell/build.sh          # build the bundle
zip-shell/build.sh --open   # build and launch
```

The app needs `libzip_ffi.a` from `target/debug` and the macOS system libraries
`libc++` and `CoreFoundation`, because the engine carries V8.

## Limits

There is no page input, no favicon and no reload, stop, back or forward. The
page area shows the pixels of `zip_engine_copy_page_pixels` at the page
viewport size, and the title with a placeholder when no frame exists. The frame
is copied after a navigation finishes and after a viewport change, not on every
poll. The engine paints block boxes, their background colours, borders,
gradients, shadows, outlines and Ahem text. An image or another font still
gives an approximate result.
