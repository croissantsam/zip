# zip-html

## Responsibility

HTML tokenizer and tree builder. It turns HTML text into a `zip_dom::Document`.
No CSS, layout, networking, I/O or engine policy belongs here. The crate never
executes a script: it calls the hook that the caller supplies.

## Public API

- `parse_document`: parses a string into a `zip_dom::Document`, with scripting
  off.
- `parse_document_with`: parses a document with `ParseOptions`. A `script`
  element keeps its text and runs no script.
- `parse_document_with_scripts`: parses a document and runs its scripts through
  a `ScriptRunner` hook. The parser calls the hook with the document and the
  script text at the end tag of a `script` element, and tokenizes the text the
  hook returns (`document.write` output) where the script ended.
- `parse_fragment`: parses the content of one context element, as an
  `innerHTML` setter does. The context is a tag name such as `div`, or a
  foreign element written as `svg path`. The returned document holds the
  fragment children directly, because a fragment has no document structure.
- `ParseOptions`: the scripting flag. With scripting on, `noscript` holds raw
  text; with scripting off, its children are markup.
- `ScriptRunner`: the hook that runs one script. A closure that takes
  `&mut Document` and the source, and returns the written text, implements it.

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
| `tree_builder/template.rs` | Template element and contents, the in template mode, foster target |
| `tree_builder/frameset.rs` | Body replacement, the frameset and after frameset modes |
| `tree_builder/after_body.rs` | After body and after after body modes |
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
- The foreign rules take every token while the current node is foreign, except a
  start tag or a character token at an integration point: those are HTML again.
  An end tag at an integration point stays foreign, so `</foreignObject>` closes
  the element.
- An end tag in foreign content pops the element it names. When the walk reaches
  an HTML element first, the body rules take the token, and a special element
  above the target ignores it.
- A breakout start tag pops the foreign elements above an HTML element or an
  integration point, so the tag is inserted inside that integration point.
- The parser adjusts the foreign attributes of the specification's list: the
  prefix and the local name are stored apart, so a dump shows `xlink href` and
  `xml lang`. The pinned corpus keeps `xml:base` as one name.
- A fragment's stack bottom is its context clone. A mode that would pop that
  clone ignores the token and keeps its mode, and fostered content goes into the
  fragment when the open table is the clone.
- Text is appended through `Document::append_text`, so adjacent text merges into
  one node.
- The parser never runs a script. With a `ScriptRunner` it records the source of
  the open `script` element, calls the hook when that element's end tag or the
  end of the input arrives, and inserts the returned text into the tokenizer at
  that point. The hook is a separate argument and not a `ParseOptions` field,
  because the parser owns the document and `ParseOptions` stays `Copy`.
- The tokenizer produces one text token per run of characters, whitespace
  included. A mode that keeps the whitespace where it is and moves the rest of
  the run elsewhere splits the run with `split_leading_whitespace`. The table
  modes do not split: a run that holds any other character is fostered whole,
  so the text keeps its leading and trailing spaces.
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
- The active list holds at most three entries with the same name and
  attributes: `push_formatting` drops the earliest of them, so a long run of one
  formatting element does not grow the list without limit.
- Formatting elements stay in the active list after they leave the open stack.
  Reconstruction clones the name and attributes into a new element, so the
  clone is never the same node.
- A list entry keeps the attributes of the token that created its element, not
  the attributes that the element has now. A script can change an element after
  the parser made it, and a later clone still gets the parse-time attributes.
- Fostered content whose target is the document root is dropped: a document
  holds one element child and no text, so the DOM rejects the insertion. A
  `script` that removes `html` and moves the table to the document makes the
  later table content vanish this way.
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
In the frameset mode only nested `frameset`, `frame` and `noframes` are kept. A
`noframes` after `</frameset>` or `</html>` still runs the head rules and keeps
its raw text, and only then do characters keep their whitespace alone.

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
element and the full named character reference table. Do not use this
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
`tests/script_hook.rs` covers the script hook: the source it receives, where the
written text goes, nested written scripts, and document changes.
Work test-first (§16): write the failing test, then the parser change. A case in
the WPT html5lib files is the test when it covers the behavior.
