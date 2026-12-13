# zip-dom

## Responsibility

Arena-based document object model for the Zip engine. It stores nodes, parent
and child links, attributes and text. No HTML parsing, CSS, layout, I/O, engine
policy or platform code belongs here.

## Public API

- `Document`: node creation, tree mutation, attribute access, text extraction
  and the first title with ASCII whitespace collapsed. Mutations are
  `append_child`, `insert_before`, `remove_child` and `replace_child`.
- `Document::create_fragment` creates a document fragment, and
  `Document::clone_node(node, deep)` copies a node into a new detached node.
  `Document::set_character_data` replaces the data of a text, comment or
  processing instruction node.
- `Document::set_attribute_node`, `Document::attribute_node` and
  `Document::remove_attribute` work with whole attribute nodes. `Attribute::new`
  builds one, and its `name`, `prefix` and `value` are public.
- `Node`, `NodeData`, `Element`, `Attribute`, `Doctype`,
  `ProcessingInstruction`, `Namespace`: read-only node views.
  `NodeData::is_document_fragment` is true for a fragment container.
- `Document::create_element_in` and `Document::set_attribute_preserving_case`
  create SVG and MathML elements, whose names keep their own case.
- `DomError`: typed mutation failures, including `NotAChild`,
  `NotCharacterData` and `CannotCloneDocument`.
- `NodeId` (re-exported from `zip-base`).
- `parse_document`, `parse_document_with`, `parse_document_with_scripts` and
  `parse_fragment` run `html5lib-parser` into a new `Document`. They are thin
  wrappers over `html5lib_parser::parse_into` and its two neighbours; the tree
  itself stays parser free.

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
- A document fragment is a detached container that holds children. It shares
  the `TemplateContents` container kind, because the DOM defines
  `template.content` as a document fragment. `create_template_contents` and
  `create_fragment` therefore create the same node kind.
- `clone_node` returns a detached node with the same data: elements keep their
  namespace, name case and attributes, and text, comments, doctype data and
  processing instructions keep their values. A deep clone copies the
  descendants too. Cloning the document root returns
  `DomError::CannotCloneDocument`.
- `set_attribute_node` replaces an attribute with the same local name and prefix
  in place, so the attribute order does not change. `remove_attribute` succeeds
  when the name is absent and returns `DomError::NotElement` for a non-element.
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

`zip-base`, and `html5lib-parser`, which `src/sink.rs` and `src/parse.rs` use and
no other module does. `Document` implements the `html5lib_parser::TreeSink`
trait, and the compiler allows that implementation only in the crate that
defines `Document`, so the parser cannot leave this crate's dependency list.
`src/parse.rs` holds the entry points that call the parser.
`html5lib-parser` is a brick of the project: when the document needs a parser
change, make it in the brick, test-first, and commit it there.
Never depend on `zip-engine`, `zip-ffi` or shell code.

## Tests

```sh
cargo test -p zip-dom
cargo clippy -p zip-dom --all-targets -- -D warnings
```

Integration tests live in `tests/dom.rs` and cover tree building, text merging,
attribute handling, titles, insertion, removal, replacement and rejected
mutations in both directions. They also cover document fragments, deep and
shallow cloning, character data replacement and attribute nodes.

The parser entry points have their own tests: `tests/parse.rs`,
`tests/foreign.rs`, `tests/fragment.rs`, `tests/raw_text.rs` and
`tests/script_hook.rs` parse real markup and read the tree back, and
`src/parse.rs` tests the sink through the trait alone. Work test-first (§16):
write the failing test, then the code.
