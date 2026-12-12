# zip-html

## Responsibility

HTML tokenizer and tree builder. It turns HTML text into a `zip_dom::Document`.
No CSS, layout, scripting, networking, I/O or engine policy belongs here.

## Public API

- `parse_document`: the only public item. It parses a string into a
  `zip_dom::Document`.

Everything else is private to the crate.

## Module layout

| File | Responsibility |
|---|---|
| `lib.rs` | Crate docs, module declarations, re-exports |
| `token.rs` | The `Token` type |
| `character_references.rs` | Named, numeric and hex character reference decoding |
| `raw_text.rs` | Raw text and RCDATA element matching and end scanning |
| `tokenizer/mod.rs` | Tokenizer state, cursor, comments, doctype, raw text, main loop |
| `tokenizer/tag.rs` | Start tag, end tag and attribute value scanning |
| `tokenizer/tests.rs` | Tokenizer unit tests |
| `tree_builder/mod.rs` | `parse_document`, open element stack, scope and DOM helpers |
| `tree_builder/modes.rs` | Before head, in head and after head handlers |
| `tree_builder/body.rs` | In body handlers, formatting start tags |
| `tree_builder/formatting.rs` | List of active formatting elements and reconstruction |
| `tree_builder/adoption.rs` | Adoption agency algorithm, including the furthest-block step |
| `tree_builder/rules.rs` | Element predicates: void, heading, formatting, scope, block, whitespace, optional end tags |

Keep each file under roughly 400 lines. Split by responsibility, not by line
count.

## Invariants

- The tokenizer never fails on input. Malformed markup produces tokens that the
  tree builder can consume; the parser is error tolerant by design.
- Text is appended through `Document::append_text`, so adjacent text merges into
  one node.
- The open element stack is never empty: the `html` element is created before
  any body content is handled.
- Element and attribute names reach the DOM lowercase, and the document root is
  never attached as a child.
- A repeated `html` or `body` start tag adds only the attributes the element does
  not have yet, so the first value of each name wins. `merge_attributes` does
  this; `apply_attributes` overwrites and is for a new element only.
- Formatting elements stay in the active list after they leave the open stack.
  Reconstruction clones the name and attributes into a new element, so the
  clone is never the same node.
- Closing a formatting element removes it from the active list, so later text is
  not wrapped again.
- When a block element sits between a formatting element and its end tag, the
  block is the furthest block: the block's children move into a clone of the
  formatting element, the clone stays open below the block, and the active list
  holds the clone. `adoption.rs` keeps the open stack as a `Vec` with `html`
  first, so a node "below" another node means a larger index.
- Scope ends at `applet`, `caption`, `html`, `marquee`, `object`, `table`, `td`,
  `th` and `template`. Button scope adds `button`.
- A block start tag closes an open `p` only when the `p` is in button scope, so
  a `button` above the `p` keeps it open.
- The active list has no scope markers yet: table cells, `object`, `marquee`
  and templates are not parsed. Add markers together with the table modes.
- No `unwrap` or `expect` in production paths, except the existing documented
  stack and DOM guard invariants.
- This crate forbids `unsafe`.

## Supported subset (M1)

Doctype, comments, start and end tags, quoted and unquoted attributes, common
character references, `script` and `style` raw text, `title` and `textarea`
RCDATA, implied `html`, `head` and `body`, common optional end tags, active
formatting elements with reconstruction, and the adoption agency algorithm for
formatting end tags.

The adoption agency covers the current-node fast path, the stale-entry cleanup,
the scope check, the close with list removal, and the furthest-block step over a
special element. The marker entries of the active list are still absent, because
table cells, `object`, `marquee` and templates are not parsed.

Not implemented: foster parenting, templates, foreign content, table insertion
modes and the full named character reference table. Do not use this parser for
hostile or full-web content without those protections, and do not claim full
HTML support.

## Dependencies

`zip-dom` only. Never depend on `zip-engine`, `zip-ffi` or shell code.

## Tests

```sh
cargo test -p zip-html
cargo clippy -p zip-html --all-targets -- -D warnings
```

Tokenizer unit tests live in `tokenizer/tests.rs`. Parser integration tests live
in `tests/parse.rs` and cover implied elements, optional end tags, raw text,
comments, attributes, formatting reconstruction and adoption agency recovery.
Work test-first (§16): write the failing test, then the parser change. A case in
the WPT html5lib files is the test when it covers the behavior.
