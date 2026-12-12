# 2. Project Philosophy

Zip is an independent web browser engine written in Rust, with a native Swift macOS browser application.

The primary objective is to build the fastest possible browser engine while consuming the least possible RAM.

The project has four additional architectural priorities:

1. **Performance first:** minimize CPU usage, execution time, rendering latency, and unnecessary work.
2. **Memory first:** minimize RAM consumption, allocations, copies, retained resources, and memory fragmentation.
3. **AI-friendly architecture:** make every subsystem understandable, testable, and independently modifiable.
4. **Strict separation of concerns:** the browser application and the web engine must remain independent components.

Correctness remains mandatory. Performance optimizations must never introduce incorrect browser behavior.

Zip must not depend on WebKit, Blink, Gecko, Servo, Chromium, or another browser engine.

The Rust engine implements its own web platform.

The Swift application is an embedder of the engine, not part of the engine itself.

# 3. Core Architectural Principle: Browser Application vs. Web Engine

Zip must follow a strict architecture inspired by the separation between Chromium and Blink.

The browser application and the web engine are two independent components.

## 3.1 Zip Browser Application

The browser application is responsible for the browser experience and native application integration.

The macOS implementation is called `ZipShell`.

`ZipShell` is a Swift application that uses SwiftUI for its user interface.
SwiftUI is a shell choice: it shapes how the browser windows and controls are
built, and it must not shape the engine.

Its responsibilities include:

- Windows and window lifecycle.
- Browser tabs and tab management.
- Address bar and browser navigation controls.
- Browser toolbar.
- Bookmarks and history interfaces.
- Download management interface.
- Browser menus and keyboard shortcuts.
- Browser preferences and settings.
- Native macOS integration.
- Permission prompts and browser-level UI.
- Managing browser profiles and user-facing configuration.
- Connecting browser tabs to engine pages.

The shell must not implement HTML parsing, DOM management, CSS parsing, layout, JavaScript execution, Web APIs or web content rendering.

These responsibilities belong exclusively to the web engine.

## 3.2 Zip Web Engine

The web engine is an independent Rust library.

It is responsible for everything required to load, interpret, execute, lay out, and render web content.

Its responsibilities include:

- HTML parsing.
- DOM.
- CSS parsing and style computation.
- Layout.
- Painting.
- Rasterization and compositing.
- JavaScript execution through V8.
- Browser Web APIs.
- Networking and resource loading.
- Navigation and document lifecycle.
- Frames and page lifecycle.
- Web security policies.
- Rendering surfaces.
- Web platform compatibility.

The engine must not know about Swift, AppKit, SwiftUI, NSWindow, browser address bars, browser tabs UI, browser menus, browser toolbar or macOS application lifecycle.

The engine must remain usable without a graphical interface.

## 3.3 The Engine Must Be Embeddable

Expected consumers:

```text
Zip
├── ZipShell
│   └── Native macOS browser
├── ZipCLI
│   └── Headless browser
├── ZipWebDriver
│   └── Automated browser testing
└── Future embedders
    ├── Alternative browser UI
    ├── Development tools
    └── Other applications
```

None of these consumers should need to modify the engine to integrate it.

The engine must expose a stable and well-defined public API.

