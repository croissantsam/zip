# Script modules and install order — zip-js invariants

[Back to zip-js/AGENTS.md](../AGENTS.md)

## Script modules

`src/` keeps one page API area per module: `range`, `mutation`,
`collections`, `iterator`, `traversal`, `events`, `attrs`, `tokens`,
`namespaces`, `implementation`, `interfaces`, `processing`, `dataset`,
`order` (document order, `isEqualNode`), `style` (`CSSStyleDeclaration`,
whose `element.style` property takes a string as `PutForwards=cssText`),
`parser` (`DOMParser`), `selection` (`Selection`, `getSelection`),
`move_before` (`Node.moveBefore`), `shadow` (`attachShadow`, `ShadowRoot`,
slots, declarative shadow roots, `ElementInternals`),
`net` (`Headers`, `Request`, `Response`, `fetch`),
`wasm` (`WebAssembly.compileStreaming`, `WebAssembly.instantiateStreaming`), `url_api` (`URL`),
`search_params` (`URLSearchParams`, `URL.prototype.searchParams`),
`blob` (`Blob`, `TextDecoder`, `TextEncoder`), `xhr` (`XMLHttpRequest`),
`cookie` (`document.cookie`, `document.URL`, the page location),
`encode` (`btoa`, `atob`), `crypto` (`crypto.subtle.digest`), `frame` (the
`iframe` document, its window, its
`load` and its `pagehide`/`unload`), `window` (`window.open`, `window.name`, `window.length` and the
`WindowHost` bridge), `history` (`window.history` and `popstate`), `xpath`
(`XPathResult`, `document.evaluate`), `named` (`window.frames`,
`window.<id>`, `window.<name>` and `window[<i>]`), `custom_elements`
(`customElements`) and `canvas` (`HTMLCanvasElement`, the 2D context). A
module offers `install(scope)` for its
classes and globals and `install_document(scope, object)` for its `document`
methods; `bindings` calls both. A module owns its file and its test file under
`tests/`. It uses the `pub(crate)` helpers of `bindings` to build or read a
wrapper, and never edits another module. The feature modules keep their classes
in JavaScript because those only need the `Node` surface, and the document
stays private to the session.

A module that runs after another one can redefine the same property. Keep the
`install` order and the `install_document` order the same, and do not leave two
definitions of one method: delete the stub when the real one arrives.

A module whose `install_document` compiles JavaScript must do it once per
realm, because a test creates documents by the hundred. `bindings` marks the
realm (`__zipRealmSurface`) after the first document and then calls only the
`install_document` functions that set a function on the object; `range`,
`iterator` and `processing` compile, so they run once. The class table and the
node cache belong to the realm, never to one document.

`range` keeps a journal of the tree and data mutations of the realm with an
absolute index, and a range replays it from its last read. A range costs its
reads, not its age. The journal is capped at 8,000 records: a range that falls
behind loses the oldest ones, which is the documented limit. A wrapper that
records a mutation must not walk the live child list for a first or last child;
`fastIndexOf` reads `firstChild`, `lastChild` or the length instead, or 10,000
appends cost a minute.

`src/bindings/` holds the shared Node and Element surface, one file per
responsibility: `support` (session reads, throws, property setters), `wrapper`
(the object and the cache of one node), `document` (the `document` object and
its creators), `node` (node reads and the `Node.prototype` table), `tree` (the
tree writes), `query` (the selectors) and `element` (the accessors).
`classes.ts` holds the TypeScript classes as an entry of the module registry
built from `scripts/bundles.json`; `src/js_modules.rs` embeds the registry and
runs that entry. Only `lib.rs` re-exports a helper for a feature module.

The registry keeps one private host object per realm. Engine modules import it
as `zip:host` (`import { host as zipHost } from 'zip:host'`). Its type is
declared in `src/zip-host.d.ts`. Cross-module state and hooks that are not read
by the page realm, the WPT harness or another realm use this object instead of
`globalThis.__zip*`. Cross-module hooks that need no host access use a module
under `src/shared/`. Rust bindings put their functions on the same host object
with `crate::js_modules::set_function(scope, name, callback)` and read a hook
with `crate::js_modules::lookup(scope, name)`; `lookup` checks the host first,
then `globalThis` for the names that must stay there.

