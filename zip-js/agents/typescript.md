# TypeScript bindings

The JavaScript of `zip-js` is written in TypeScript fragments under `src/`.
The Rust modules embed the generated JavaScript with `include_str!`.

## Fragments and bundles

- A fragment is a plain `.ts` file, not a module. Several fragments form one
  script (a bundle), because the code shares one function scope across files.
- `scripts/bundles.json` lists every bundle: the generated `.js` path and the
  ordered `.ts` fragments that compose it. The first fragment names the
  output.
- A fragment alone is not a valid script: it can start or end inside a block.
  Do not expect an editor to parse a fragment by itself. Run the typecheck
  script instead.
- Do not edit a generated `.js` file. The `.js` files are committed so that
  `cargo build` needs no Node toolchain.

## Commands

Run them in `zip-js/`:

```sh
npm install    # once, installs TypeScript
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

`npm run check` is the guard for a commit: a changed `.ts` must be followed by
a rebuilt `.js`.

## Linting with Oxc

- `npm run lint` concatenates the fragments of each bundle in memory, writes
them to a temporary directory and runs `oxlint` from `node_modules` with
`.oxlintrc.json`. A diagnostic is printed at the fragment, line and column the
caller edits.
- Do not run `oxlint` on a single fragment: a fragment can start or end inside
a block, so it is not a valid file on its own.
- `.oxlintrc.json` turns on the `correctness` category as errors. Rules that
contradict the shared bundle scope or the WebIDL compatibility code (unused
variables, `no-this-alias`, `no-eval`, control characters in regular
expressions, and similar style rules) are off. Add a new rule only when the
current bundles pass it.
- A lint failure blocks the `typescript` CI job, together with `check` and
`typecheck`.

## Browser types from WebIDL

- The DOM types are generated from the pinned WebIDL in
  `tests/wpt/interfaces/*.idl` with the `webidl2` parser that ships in
  `tests/wpt/resources/webidl2`. `scripts/webidl-dts.mjs` builds them in memory
  on every `npm run typecheck`, so the checked signatures follow the same
  specification version as the conformance suite. No `.d.ts` is committed.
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
  inspection. `scripts/typecheck.mjs` checks the generated declarations once
  before the bundles and stops with their errors if they do not compile.

## Typechecking

- The compiler options come from `tsconfig.json` (ESNext target, ESNext
  module, bundler resolution, `strict`, `noUncheckedIndexedAccess`,
  `exactOptionalPropertyTypes`, `noImplicitOverride`,
  `noPropertyAccessFromIndexSignature`, `useUnknownInCatchVariables`,
  `noImplicitReturns`, `noFallthroughCasesInSwitch`). `typecheck.mjs` only forces
  the in-memory single-bundle loader and disables `incremental`. The TypeScript
  library is `lib.esnext.d.ts` plus the generated WebIDL declarations; the
  TypeScript DOM library is not loaded.
- Each bundle is typechecked in memory as one module. Every parameter, `this`
  in a method, and local value must have a real type or a contextual type.
- The `any` type is forbidden. `npm run typecheck` walks the syntax tree of
  every bundle and fails on every `any` with its fragment file, line and
  column.
- Fix a type error with a real type, a small local interface, `unknown` plus
  narrowing, or an assertion to a structural type. Never use `@ts-nocheck`,
  `@ts-ignore` or `@ts-expect-error`.
- The `__zip*` host bridges are installed by Rust at runtime. Their
  declaration is `(...args: unknown[]) => unknown`, declared in memory by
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
- Target is ESNext, module kind None, comments kept. TypeScript reformats the
  code and erases types; it does not downlevel syntax.
- `interface`, `type` and `declare` declarations are erased, and comments
  attached to them are dropped from the output. An assertion `(expr as T)` is
  erased but can leave its parentheses in the output.
- After a type-only change, the generated `.js` must be token-equivalent to
  the previous one. Compare the diff before committing.
