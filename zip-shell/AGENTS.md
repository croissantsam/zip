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
- `zip_engine_copy_page_url` and `zip_engine_copy_page_title` need two passes:
  length first, then the buffer.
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

There is no rendering surface, no page input, no favicon and no reload, stop,
back or forward. The page area shows the page title from
`zip_engine_copy_page_title` and a placeholder. `PageView` work and ABI v2 calls
arrive with the M6 paint work; the plan is in `docs/m7-shell-plan.md`.
