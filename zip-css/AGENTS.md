# zip-css

## Responsibility

CSS tokenizer and parser. It turns CSS text into tokens, qualified rules and
declaration lists. It answers "what does the text say", never "which
declaration wins". Selector matching, the cascade and computed styles belong to
`zip-style`. Layout and painting belong to later crates. Nothing here reads or
writes the DOM.

## Public API

- `tokenize`, `Tokens`, `Token`, `TokenKind`: the token stream.
- `decode_escapes`: decodes escapes in a token's source text on request.
- `parse_stylesheet`, `Stylesheet`, `QualifiedRule`, `Declaration`, `AtRule`:
  the rule structure.
- `ParseError`, `MAX_NESTING_DEPTH`: typed parse failures and the nesting bound.

## Module layout

| File | Responsibility |
|---|---|
| `lib.rs` | Crate docs, module declarations, re-exports |
| `token.rs` | `Token`, `TokenKind`, `Tokens` |
| `tokenizer/mod.rs` | Main tokenizer loop and dispatch |
| `tokenizer/chars.rs` | Whitespace, identifier and character-width predicates |
| `tokenizer/escapes.rs` | Escape boundaries and `decode_escapes` |
| `tokenizer/numbers.rs` | Number, percentage and dimension scanning |
| `tokenizer/string.rs` | Strings, `url(...)` and bad-url tokens |
| `parser/mod.rs` | `parse_stylesheet`, at-rules, block scanning |
| `parser/rule.rs` | `Stylesheet`, `QualifiedRule`, `AtRule` |
| `parser/declaration.rs` | `Declaration`, block splitting, `!important` |
| `parser/error.rs` | `ParseError` |
| `tests.rs` | Tokenizer and parser tests |

Keep each file at or below 400 lines and split by responsibility.

## Invariants

- Every token keeps the exact source slice, so `Token::end()` is always
  `start + text.len()`. Escapes are validated for boundaries and decoded only
  when asked.
- Rules and declarations hold `&str` slices of the input. A parse allocates one
  token vector plus one vector per rule and declaration list, and no strings.
- Malformed input never panics and never loops forever. Bad strings, bad URLs,
  unclosed comments and unbalanced blocks produce tokens and rules the caller
  can inspect.
- Nesting is bounded by `MAX_NESTING_DEPTH`; deeper input returns
  `ParseError::MaxNestingDepth`.
- Nothing is fetched: `@import` and `url()` stay text.
- This crate forbids `unsafe` and has no `unwrap` or `expect` in production
  paths.

## Supported subset (start of M2)

Tokens follow CSS Syntax Level 3 section 4. Qualified rules keep selector text
as an unparsed slice and a declaration list. At-rules stay raw, and an at-rule
inside a rule block is dropped. Selectors, values and shorthand expansion are
not parsed yet.

## Dependencies

None. Never depend on `zip-dom`, `zip-engine`, `zip-ffi` or shell code.

## Tests

```sh
cargo test -p zip-css
cargo clippy -p zip-css --all-targets -- -D warnings
```

Tests cover every token class, escapes, bad input, unbalanced blocks, several
declarations and `!important`. Work test-first (§16): write the failing test,
then the tokenizer or parser change.
