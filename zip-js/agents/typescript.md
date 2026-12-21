# TypeScript bindings

The JavaScript of `zip-js` is written in TypeScript under `src/`.
The Rust modules embed the generated JavaScript with `include_str!`.

## Bundles

- Each bundle is one complete `.ts` file, wrapped in its own function scope. It
  is valid on its own, so editors and language servers parse and check it
  directly.
- `scripts/bundles.json` lists every bundle with its `.ts` source (`entry`) and
  generated `.js` path (`out`).
- Do not edit a generated `.js` file. The `.js` files are not committed:
  `zip-js/build.rs` runs `node scripts/build.mjs` before the crate compiles.
  Node.js and `npm ci` in `zip-js/` are required to build the crate.

## Commands

Run them in `zip-js/`:

```sh
npm install    # once, installs tsrs and Oxc
npm run types  # write generated-types/ for the editor
npm run build  # transpile every bundle and write the .js files
npm run dev    # watch src/ and bundles.json, rebuild on each change
npm run check  # fail if a .js file is missing or out of date
npm run lint   # lint every bundle with Oxc (oxlint)
npm run typecheck # typecheck every bundle; no `any` type allowed
npm run webidl # print the DOM declarations generated from WPT WebIDL
```

`npm run typecheck -- <substring>` checks only the bundles whose output path
contains `<substring>`, for example `npm run typecheck -- src/attrs/js/core.js`.
`npm run lint -- <substring>` filters the lint pass the same way.

`npm run check` verifies that every generated `.js` matches the current `.ts`
sources. Cargo runs the build automatically through `build.rs`, so a committed
`.js` is never required.

## Editor and language server

- Open `zip-js/tsconfig.json`. It includes `src/**/*.ts` and
  `generated-types/**/*.d.ts`.
- `npm run types` writes `generated-types/webidl.d.ts` (browser types from the
  pinned WPT WebIDL) and `generated-types/host-globals.d.ts` (`__zip*` host
  bridges). The directory is ignored by Git. `npm run build` also creates it
  when it is missing; rerun `npm run types` after a WPT interface change.
- `npx tsrs --lsp -stdio` (or any TypeScript language server) works directly on
  every `src/**/*.ts` bundle. The compiler options come from `tsconfig.json`
  with the TypeScript DOM library replaced by the WebIDL declarations.

## Linting with Oxc

- `npm run lint` runs `oxlint` from `node_modules` directly on the bundle files
  with `.oxlintrc.json`. A diagnostic is printed at the file, line and column
  the caller edits.
- `.oxlintrc.json` turns on the `correctness` category as errors. Rules that
  contradict the WebIDL compatibility code (unused variables, `no-this-alias`,
  `no-eval`, control characters in regular expressions, and similar style
  rules) are off. Add a new rule only when the current bundles pass it.
- A lint failure blocks the `typescript` CI job, together with `check` and
  `typecheck`.

## Browser types from WebIDL

- The DOM types are generated from the pinned WebIDL in
  `tests/wpt/interfaces/*.idl` with the `webidl2` parser that ships in
  `tests/wpt/resources/webidl2`. `scripts/webidl-dts.mjs` builds them in memory
  on every `npm run typecheck`, so the checked signatures follow the same
  specification version as the conformance suite. No `.d.ts` is committed;
  `npm run types` writes them to `generated-types/` for the editor.
- `scripts/webidl-supplement.d.ts` holds the TypeScript helpers that TypeScript's
  DOM library adds and WebIDL does not model: generic `NodeListOf` and
  `HTMLCollectionOf`, generic selector and `createElement` overloads, the tag
  name maps, CSS property accessors, `Transferable`, `WebAssembly` and the
  `WindowProxy`/`EventListenerObject` names. Keep it small and say why a block
  cannot be generated.
- The generator also applies a few compatibility rules so code does not need
  casts: Trusted Types in a union with a string collapse to `string`; `parent`
  and `ownerDocument` are non-null as in `lib.dom`; `getComputedStyle` returns
  `CSSStyleDeclaration`; callback interfaces with one operation are callable
  interfaces; an argument marked `[LegacyNullToEmptyString]` accepts `null`;
  `[LegacyFactoryFunction]` emits a global constructor such as `Audio`; the
  `URL` constructor accepts `URL` objects.
- `npm run webidl -- <file>` writes the generated declarations to a file for
  inspection. `scripts/typecheck.mjs` includes them in the temporary project
  and reports any diagnostic that points at the declarations or the host
  globals.

## Typechecking

- The compiler is `tsrs` (the Rust port of TypeScript 7), run by
  `scripts/typecheck.mjs` over a temporary project. The compiler options come
  from `tsconfig.json` (ESNext target, ESNext module, bundler resolution,
  `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`,
  `noImplicitOverride`, `noPropertyAccessFromIndexSignature`,
  `useUnknownInCatchVariables`, `noImplicitReturns`,
  `noFallthroughCasesInSwitch`). `typecheck.mjs` forces `lib: ["ESNext"]` and
  disables `incremental`; the TypeScript DOM library is not loaded.
- Each bundle is copied to the temporary project with an `export {};` marker
  at the end, so it is a module without moving any line. Every parameter, `this`
  in a method, and local value must have a real type or a contextual type.
  Diagnostics point at the source file, line and column the caller edits.
- The `any` type is forbidden. `npm run typecheck` parses every bundle with
  `oxc-parser` and fails on every `TSAnyKeyword` node with its file, line and
  column.
- Fix a type error with a real type, a small local interface, `unknown` plus
  narrowing, or an assertion to a structural type. Never use `@ts-nocheck`,
  `@ts-ignore` or `@ts-expect-error`.
- The `__zip*` host bridges are installed by Rust at runtime. Their
  declaration is `(...args: unknown[]) => unknown`, generated by
  `scripts/typecheck.mjs`. Cast the result of a bridge call
  (`(__zipFoo(x) as string)`) and cast an object-like bridge before a property
  access. Declare no local `declare var` for a bridge.
- Browser globals come from the generated WebIDL declarations. Their
  signatures follow the WebIDL in `tests/wpt/interfaces`, not `lib.dom`; when
  our own behavior differs, fix the source or record the rule in
  `scripts/webidl-supplement.d.ts` when it is a TypeScript helper that WebIDL
  cannot express. Do not reintroduce `lib.dom` through a local declaration.
- When assigning our class to a global API fails, cast the target
  (`(globalThis as unknown as { Event: unknown }).Event = Event;`).
- For a generated method called with fewer arguments than its signature, cast
  the callee to a function type with optional parameters.

## Type-only fixes and emitted JavaScript

- Keep fixes type-only: annotations, assertions, local interfaces and types,
  optional trailing parameters (`b?: unknown`), non-null assertions. A default
  parameter value, a helper variable or a new statement changes runtime
  behavior.
- `tsrs` transpiles each bundle with target ESNext and module kind None,
  comments kept. It erases types and reformats the code; it does not downlevel
  syntax. `tsrs` adds a leading `"use strict";` prologue; `build.mjs` strips it
  so the emitted JavaScript keeps its previous form.
- `interface`, `type` and `declare` declarations are erased, and comments
  attached to them are dropped from the output. An assertion `(expr as T)` is
  erased but can leave its parentheses in the output.
- After a type-only change, the generated `.js` must be token-equivalent to
  the previous one. Compare the diff before committing the `.ts` change.
