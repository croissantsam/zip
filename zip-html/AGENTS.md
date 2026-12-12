# zip-html

## Responsibility

HTML tokenizer and tree builder. It turns HTML text into a `zip_dom::Document`.
No CSS, layout, scripting, networking, I/O or engine policy belongs here.

## Public API

- `parse_document`: parses a string into a `zip_dom::Document`, with scripting
  off.
- `parse_document_with`: parses a document with `ParseOptions`.
- `parse_fragment`: parses the content of one context element, as an
  `innerHTML` setter does. The context is a tag name such as `div`, or a
  foreign element written as `svg path`. The returned document holds the
  fragment children directly, because a fragment has no document structure.
- `ParseOptions`: the scripting flag. With scripting on, `noscript` holds raw
  text; with scripting off, its children are markup.

Everything else is private to the crate.

## Module layout

| File | Responsibility |
|---|---|
| `lib.rs` | Crate docs, module declarations, re-exports |
| `token.rs` | The `Token` type |
| `character_references/mod.rs` | Named, numeric and hex character reference decoding |
| `character_references/table.rs` | Generated WHATWG named reference table (do not edit) |
| `raw_text.rs` | Raw text and RCDATA element matching and end scanning |
| `tokenizer/mod.rs` | Tokenizer state, cursor, comments, doctype, raw text, main loop |
| `tokenizer/tag.rs` | Start tag, end tag and attribute value scanning |
| `tokenizer/tests.rs` | Tokenizer unit tests |
| `tree_builder/mod.rs` | `parse_document`, open element stack, scope and DOM helpers |
| `tree_builder/modes.rs` | Before head, in head and after head handlers |
| `tree_builder/body.rs` | In body handlers, formatting start tags |
| `tree_builder/formatting.rs` | List of active formatting elements and reconstruction |
| `tree_builder/adoption.rs` | Adoption agency algorithm, including the furthest-block step |
| `tree_builder/foreign.rs` | SVG and MathML names, integration points, breakouts |
| `tree_builder/fragment.rs` | Fragment setup, the context mode and the finished tree |
| `tree_builder/table.rs` | Table insertion modes and foster parenting |
| `tree_builder/rules.rs` | Element predicates: void, heading, formatting, scope, block, whitespace, optional end tags |
| `tree_builder/select.rs` | Select and "in select in table" insertion modes |

Keep each file under roughly 400 lines. Split by responsibility, not by line
count.

## Invariants

- The tokenizer never fails on input. Malformed markup produces tokens that the
  tree builder can consume; the parser is error tolerant by design.
- Raw text belongs to HTML elements. The tokenizer sets it for a start tag, and
  the tree builder cancels it when the element is foreign, so an SVG `title`
  keeps its children as markup.
- A foreign element has no HTML name: the scope checks, the implied end tags and
  the table parts count HTML elements only. `TreeBuilder::element_name` returns
  `None` for them.
- A fragment's stack bottom is its context clone. A mode that would pop that
  clone ignores the token and keeps its mode, and fostered content goes into the
  fragment when the open table is the clone.
- Text is appended through `Document::append_text`, so adjacent text merges into
  one node.
- A `<![CDATA[ ... ]]>` section reaches the tree builder as a comment token with
  a leading NUL marker. It is text when the adjusted current node is not an HTML
  element, even at an HTML integration point, and a bogus comment elsewhere. The
  tokenizer ends the section at `]]>`, so `<` and `>` stay inside it.
- A NUL in foreign text becomes U+FFFD and does not rule out a frameset; a NUL
  at an HTML integration point is dropped like body text. Only a non-NUL,
  non-whitespace character clears the frameset-ok flag there.
- The tokenizer normalizes CR and CRLF to LF before it produces a token, and a
  `pre` or `listing` element drops one newline that directly starts its content.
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
- `rb`, `rt`, `rtc` and `rp` close the previous ruby text when a `ruby` element
  is in scope. `rt` and `rp` stop at an open `rtc`, so they nest inside it.
  `close_implied_end_tags` pops the elements that an implied end tag closes.
- The active list holds a marker per open cell or caption as a length. A close
  truncates the list back to that length. `object`, `marquee` and templates do
  not add markers yet.
- No `unwrap` or `expect` in production paths, except the existing documented
  stack and DOM guard invariants.
- This crate forbids `unsafe`.

## Supported subset (M1)

Doctype, comments, start and end tags, quoted and unquoted attributes, common
character references, `script` and `style` raw text, `title` and `textarea`
RCDATA, implied `html`, `head` and `body`, common optional end tags, active
formatting elements with reconstruction, and the adoption agency algorithm for
formatting end tags.

A `script` element tracks the escaped states of the specification: `<!--`
enters the escaped state, `<script` there enters the double escaped state, and
`-->` leaves them. `</script` closes the element only in the plain or the
single escaped state.

A comment ends at `-->` or at the `--!>` form, and `<!-->` and `<!--->` close an
empty comment at once. A doctype identifier may follow `PUBLIC` or `SYSTEM` with
no space.

A legacy doctype puts the document in quirks mode, and a `table` start tag then
keeps an open `p` open. `doctype_is_quirks` holds the list.

A `frameset` start tag replaces the body with the frameset, and the document then
has no body. Content before the frameset, other than whitespace, a hidden
`input` or form and iframe markup, keeps the body and the frameset is ignored.
In the frameset mode only nested `frameset`, `frame` and `noframes` are kept.

A NUL in body text is dropped, and a NUL in raw text, RCDATA or a comment becomes
U+FFFD. `plaintext` keeps the rest of the input as text; it has no end tag.

`<?target data?>` becomes a processing instruction node, because the html5lib
tree dumps show them. A target that is empty, starts with `xml`, or holds a
character outside ASCII letters, digits, `-` and `_` falls back to a bogus
comment that keeps the `?`. An unterminated target at end of input is dropped. A
comment or instruction after `</body>` belongs to `html`, and after `</html>` to
the document.

The adoption agency covers the current-node fast path, the stale-entry cleanup,
the scope check, the close with list removal, and the furthest-block step over a
special element. The marker entries of the active list are still absent, because
table cells, `object`, `marquee` and templates are not parsed.

Foreign content is supported for `svg` and `math`: children stay in the foreign
namespace, the SVG and MathML names and attributes get their own case, an HTML
start tag such as `b` or `p` leaves the foreign content, and the children of an
integration point such as `foreignObject` are HTML again.

Tables use their own insertion modes: `table`, `tbody`/`thead`/`tfoot`, `tr`,
`td`/`th`, `colgroup` and `caption`. A cell or caption records a marker in the
active formatting list and clears back to it when it closes. Content that does
not belong in a table is foster parented: it goes before the table, in the
parent of the table.

A `template` element owns a contents node, which the tree dump shows as
`content` below the template. The template children go into that node, and
`</template>` closes the template and clears the active formatting list back to
its marker.

A `select` element has its own insertion mode. A start tag closes the option or
optgroup that it replaces, `hr` closes both, a second `select` closes the open
one and is then dropped, and an `input` leaves the select. Every other token
runs through the body rules, so an option keeps its text and its markup. An end
tag closes the select through the "any other end tag" rule: an element that is
not special may sit above it, and a special one keeps the select open. A select
that sits inside an open table uses the "in select in table" mode, where a table
part closes the select and then runs again in the table mode. A fragment whose
context is a `select` keeps its context clone open, so an `input` in it is
dropped.

Fragment parsing follows the specification for every context of the corpus:
the context clone picks the insertion mode, a raw text context keeps the whole
input as text, and the finished document holds the clone's children.

Not implemented: the copy of the selected option into a `selectedcontent`
element, the template insertion mode for table markup, and the full named
character reference table. Do not use this
parser for hostile or full-web content without those protections, and do not
claim full HTML support.

## Dependencies

`zip-dom` only. Never depend on `zip-engine`, `zip-ffi` or shell code.

## Tests

```sh
cargo test -p zip-html
cargo clippy -p zip-html --all-targets -- -D warnings
```

Tokenizer unit tests live in `tokenizer/tests.rs`. Parser integration tests live
in `tests/parse.rs` and cover implied elements, optional end tags, raw text,
comments, attributes, formatting reconstruction, the select modes and adoption
agency recovery.
`tests/fragment.rs` covers the fragment contexts, the raw text contexts and the
scripting flag.
Work test-first (§16): write the failing test, then the parser change. A case in
the WPT html5lib files is the test when it covers the behavior.
