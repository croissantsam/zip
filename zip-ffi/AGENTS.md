# zip-ffi

## Responsibility

The only supported bridge between the Rust engine and external consumers such
as the future Swift shell. It translates the public engine API to a stable C
ABI and owns no browser logic.

## Public API

`include/zip.h` is the contract. It defines opaque `ZipEngine` handles, status
codes, event and page-state structs, and the exported functions.

Keep these rules:

- Never expose internal Rust engine types or references.
- All handles are caller-owned and destroyed exactly once.
- Context and page identifiers belong to one engine.
- Never unwind across the ABI. Functions catch engine errors and return status
  codes.
- Error message pointers are borrowed and valid only until the next call on the
  engine or destruction.
- The header and Rust declarations must change together.

## ABI rules

- `ZipStatus`, `ZipEventKind`, `ZipDocumentLifecycle` and `ZipFontKind` are
  `int32` values.
- `ZipEvent` and `ZipPageState` are `#[repr(C)]`; keep Rust and C field order
  identical.
- ABI version 2 is reported by `zip_abi_version` and adds the page pointer
  and key input calls (`zip_engine_pointer_move`, `pointer_press`,
  `pointer_release`, `key_press`, `key_release`). Change the version for any
  layout or behavior break.
- The ABI is single-threaded. Document this in the header.
- Every unsafe function needs a `# Safety` section, and every unsafe block needs
  a `// SAFETY:` comment.

## Performance and memory

The ABI must not copy buffers more than the contract needs. Keep the two-pass
copy pattern for URL, title and pixels, avoid temporary allocations per call
and keep returned message pointers borrowed. Measure a hot FFI call before and
after a change; do not add a copy for convenience.

## Dependencies

`zip-engine` only. Never depend on `zip-cli`, the shell or platform crates.

## Tests

```sh
cargo test -p zip-ffi
cargo clippy -p zip-ffi --all-targets -- -D warnings
cargo build -p zip-ffi
cc -std=c11 -Wall -Wextra -Werror -I zip-ffi/include \
  zip-ffi/tests/header_smoke.c target/debug/libzip_ffi.a \
  -lc++ -framework CoreFoundation -o /tmp/zip_ffi_smoke
/tmp/zip_ffi_smoke
```

On macOS, link the static library without `-ldl`, and add
`-lc++ -framework CoreFoundation`, because the library carries V8. CI adds the
Linux system libraries. The ABI has no suite, so a change to it is checked by
the header check and the smoke test above, and by nothing else.
The C smoke test links and runs against the real library and checks events,
page state, URL and title copying, pixel copying and error mapping. Keep both
current when the ABI changes. An added function keeps the ABI version; only a layout or
behavior break changes it.

Follow the three test levels: smoke (header check and smoke binary), regression
(the related suite subset through the engine), and full WPT in CI/nightly.
Track passed, failed, skipped and timed-out cases separately; never count a
skipped test as passed. Report failures and the exact push or validation status.
