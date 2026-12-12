# 11. JavaScript Architecture and ECMAScript Compliance

Use V8 through `rusty_v8` as the ECMAScript execution engine.

Do not reimplement ECMAScript features already provided by V8.

V8 is responsible for JavaScript parsing and execution, ECMAScript semantics, compilation, JIT optimization, JavaScript garbage collection and ECMAScript built-ins.

Zip provides the browser host environment around V8.

### Browser host environment

Implement Window, Document, DOM interfaces, HTMLElement, Event, EventTarget, Fetch, XMLHttpRequest, Web IDL bindings, timers, MutationObserver, IntersectionObserver, URL, Web Storage, Canvas and other browser APIs.

### Test262

Test262 must validate ECMAScript conformance.

- Run against the exact V8 version integrated into Zip.
- Pin the Test262 version.
- Use the official harness.
- Track unexpected failures.
- Never silently skip failing tests.
- Document V8 flags affecting conformance.
- Keep Test262 infrastructure independent from WPT.
- Re-run relevant subsets after JavaScript runtime changes.
- Work test-first (§16): run the failing Test262 case before the host change.

Do not assume that integrating V8 automatically makes Zip 100% Test262 compliant.

### ECMA-402

Validate `Intl`, locale-sensitive formatting, date and number formatting, collation, locale data and V8 internationalization configuration.

