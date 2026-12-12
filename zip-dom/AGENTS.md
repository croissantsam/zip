# zip-dom

## Responsibility

Arena-based document object model for the Zip engine. It stores nodes, parent
and child links, attributes and text. No HTML parsing, CSS, layout, I/O, engine
policy or platform code belongs here.

## Public API

- `Document`: node creation, tree mutation, attribute access, text extraction
  and the first title with ASCII whitespace collapsed. Mutations are
  `append_child`, `insert_before`, `remove_child` and `replace_child`.
- `Node`, `NodeData`, `Element`, `Attribute`, `Doctype`,
  `ProcessingInstruction`, `Namespace`: read-only node views.
- `Document::create_element_in` and `Document::set_attribute_preserving_case`
  create SVG and MathML elements, whose names keep their own case.
- `DomError`: typed mutation failures, including `NotAChild`.
- `NodeId` (re-exported from `zip-base`).

`zip-dom` re-exports `NodeId` from `zip-base`; no other base type is part of
this crate's API yet.

## Invariants

- Nodes live in one `Vec` in insertion order. `NodeId` is the one-based slot, so
  lookup is `id - 1`. The `Document` owns every node; there is no
  `Rc<RefCell>` and no shared mutable state.
- The API never deletes a node. `remove_child` and `replace_child` unlink a
  node and keep it in the arena, so an identifier stays valid for the document
  lifetime and a detached node can be attached again.
- A node has at most one parent. The parent chain never cycles.
- `append_child`, `insert_before` and `replace_child` reject the document root
  as a child, a node that is already attached, a non-container parent, and any
  cycle. Cycles are checked by walking the parent chain before the link is made.
  They share one validation path, `check_attach`, so the rules cannot drift.
- `insert_before` needs its reference to be a child of the parent; otherwise it
  returns `DomError::NotAChild`. `remove_child` returns the same error when the
  node is not attached to that parent. `replace_child` may use the same node as
  the new and old child; that changes nothing and succeeds.
- `append_text` merges into a trailing text node instead of allocating a new
  one.
- HTML element and attribute names are stored lowercase. SVG and MathML names
  keep the case the caller gives, such as `foreignObject` and `viewBox`. Attribute
  lookup ignores ASCII case. Attribute order is insertion order, and
  `set_attribute` updates an existing name in place.
- An attribute keeps an optional namespace prefix apart from its local name.
  `set_attribute_with_prefix` stores `xlink:href` as the prefix `xlink` and the
  name `href`; `set_attribute` and `set_attribute_preserving_case` store the
  whole name without a prefix. `Attribute::prefix` returns it.
- `text_content` walks the subtree without recursion and ignores comments,
  doctype data and processing instructions.
- A processing instruction node holds a target and its data. An HTML document
  has none under the DOM standard; the node exists so the html5lib tree dumps
  of `zip-wpt-html-parser` can show `<?target data?>`. It is never a container.
- A document holds at most `u32::MAX` nodes. Reaching that limit is the only
  documented panic; engine resource limits must keep documents far below it.
- This crate forbids `unsafe`.

## Dependencies

`zip-base` only. Never depend on `zip-html`, `zip-engine`, `zip-ffi` or shell
code.

## Tests

```sh
cargo test -p zip-dom
cargo clippy -p zip-dom --all-targets -- -D warnings
```

Integration tests live in `tests/dom.rs` and cover tree building, text merging,
attribute handling, titles, insertion, removal, replacement and rejected
mutations in both directions. Work test-first (§16): write the failing test,
then the code.
