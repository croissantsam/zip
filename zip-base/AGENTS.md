# zip-base

## Responsibility

Dependency-free value types shared by engine crates: identifiers, generational
arenas, string interning and finite units. No DOM, CSS, layout, I/O, engine
policy or platform code belongs here.

## Public API

- `NodeId`: non-zero DOM node identifier.
- `Arena<T>`, `ArenaId`: generational storage with stale-handle rejection.
- `Interner`, `InternedStr`: stable string identifiers, one stored copy.
- `CssPx`, `DevicePx`: always-finite f32 lengths.
- `ViewportSize`: u32 width and height; zero is allowed for hidden viewports.

## Invariants

- A slot generation increments on removal. Old handles never resolve to new
  values. A slot is retired instead of wrapping its generation.
- `Arena::len` equals the number of live values.
- Interned identifiers stay stable for the interner lifetime. The hasher is
  randomly keyed, and strings are compared when hash buckets collide; the hash
  is never trusted alone.
- `CssPx` and `DevicePx` never contain NaN or infinity.
- This crate forbids `unsafe`.

## Dependencies

None. Do not add engine crates or external dependencies without a measured
need.

## Tests

```sh
cargo test -p zip-base
cargo clippy -p zip-base --all-targets -- -D warnings
```

Unit tests live beside the type they cover. Work test-first (§16): write the
failing test, then the code. Keep the crate free of allocation patterns that are
not measured and justified.
