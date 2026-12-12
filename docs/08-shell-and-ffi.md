# 17. ZipShell — Native Browser Application

`ZipShell` is a separate macOS application.

`ZipShell` is written in Swift and uses SwiftUI as its user-interface framework.
SwiftUI owns the windows, browser tabs, address bar, browser toolbar, menus and
settings views.

It consumes the engine through `zip-ffi`.

It owns application lifecycle, windows, browser tabs, address bar, browser toolbar, menus, user-facing settings, native interactions, browser UI and browser-level permission prompts.

It does not own DOM, HTML parsing, CSS, JavaScript, layout, web content painting or Web API implementations.

Never access internal engine crates from Swift.

Never duplicate engine logic in Swift.

Keep SwiftUI in the shell. The engine and `zip-ffi` must not import SwiftUI, use
SwiftUI types or require a SwiftUI application to run.

Use AppKit only where SwiftUI has no equivalent, such as a native view that
hosts the engine rendering surface. State the reason at that call site.

Keep the shell replaceable without rewriting the engine.

# 18. zip-ffi — Stable Integration Boundary

`zip-ffi` is the only supported bridge between the Rust engine and external consumers.

It exposes the public engine API, manages opaque handles, translates commands and events, manages ownership across the FFI boundary and provides error reporting.

- Never expose internal Rust implementation types.
- Avoid exposing Rust references across the boundary.
- Define ownership and destruction rules explicitly.
- Avoid unnecessary copies.
- Keep ABI compatibility in mind.
- Document exported functions.
- Add `// SAFETY:` comments to unsafe blocks.

Changes to internal engine implementation must not require changes to the shell unless the public API genuinely needs to evolve.

