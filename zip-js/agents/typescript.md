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
npm run typecheck # typecheck every bundle; no `any` type allowed
```

`npm run typecheck -- <substring>` checks only the bundles whose output path
contains `<substring>`, for example `npm run typecheck -- src/attrs/js/core.js`.

`npm run check` is the guard for a commit: a changed `.ts` must be followed by
a rebuilt `.js`.

## Typechecking

- Each bundle is typechecked in memory as one module against the standard DOM
  types (`lib.esnext.d.ts`, `lib.dom.d.ts`, `lib.dom.iterable.d.ts`), with
  `strict: true` and `noImplicitAny: true`. Every parameter, `this` in a
  method, and local value must have a real type or a contextual type.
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
- Browser globals come from `lib.dom`. Our own classes can differ from the
  standard DOM signatures: when assigning our class to a global API fails,
  cast the target (`(globalThis as unknown as { Event: unknown }).Event = Event;`).
- For a `lib.dom` method called with fewer arguments than its signature, cast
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
