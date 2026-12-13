//! Raw text elements, script escaping and malformed markup at end of input.

use html5lib_parser::ParseOptions;
use zip_dom::{Document, NodeId};
use zip_dom::{parse_document, parse_document_with};

fn children(document: &Document, parent: NodeId) -> Vec<NodeId> {
    document
        .node(parent)
        .map(|node| node.children().to_vec())
        .unwrap_or_default()
}

fn names(document: &Document, parent: NodeId) -> Vec<&str> {
    children(document, parent)
        .into_iter()
        .filter_map(|node| document.element_name(node))
        .collect()
}

fn own_text(document: &Document, parent: NodeId) -> String {
    let mut text = String::new();
    for node in children(document, parent) {
        if let Some(value) = document.node(node).and_then(|node| node.data().as_text()) {
            text.push_str(value);
        }
    }
    text
}

fn comments(document: &Document, parent: NodeId) -> Vec<String> {
    children(document, parent)
        .into_iter()
        .filter_map(|node| {
            document
                .node(node)
                .and_then(|node| node.data().as_comment())
                .map(str::to_owned)
        })
        .collect()
}

fn child(document: &Document, parent: NodeId, name: &str) -> NodeId {
    children(document, parent)
        .into_iter()
        .find(|node| document.element_name(*node) == Some(name))
        .unwrap_or_else(|| panic!("missing child element {name}"))
}

fn html(document: &Document) -> NodeId {
    child(document, document.root(), "html")
}

fn head(document: &Document) -> NodeId {
    child(document, html(document), "head")
}

fn body(document: &Document) -> NodeId {
    child(document, html(document), "body")
}

#[test]
fn a_cut_off_end_tag_still_closes_a_raw_text_element() {
    for input in ["<script></script ", "<script></SCRIPT "] {
        let document = parse_document(input);
        let script = child(&document, head(&document), "script");
        assert!(
            children(&document, script).is_empty(),
            "the end tag is dropped: {input}"
        );
        assert!(
            children(&document, body(&document)).is_empty(),
            "the tag does not stay text: {input}"
        );
    }
}

#[test]
fn a_cut_off_end_tag_ends_the_escaped_script_states() {
    let cases = [
        ("<script><!--</script ", "<!--"),
        (
            "<script><!--<script </script </script ",
            "<!--<script </script ",
        ),
        (
            "<script><!--<script </script </script/",
            "<!--<script </script ",
        ),
        ("<script><!--<script --></script ", "<!--<script -->"),
        ("<script><!--<script --></script/", "<!--<script -->"),
    ];
    for (input, expected) in cases {
        let document = parse_document(input);
        let script = child(&document, head(&document), "script");
        assert_eq!(own_text(&document, script), expected, "{input}");
    }
}

#[test]
fn a_complete_end_tag_leaves_the_double_escaped_state() {
    let document = parse_document("<script><!--<script </script>--></script>x");
    let script = child(&document, head(&document), "script");
    assert_eq!(own_text(&document, script), "<!--<script </script>-->");
    assert_eq!(own_text(&document, body(&document)), "x");
}

#[test]
fn a_script_end_tag_keeps_quoted_attribute_text() {
    let document = parse_document("FOO<script></script foo=\">\" dd>BAR");
    let script = child(&document, body(&document), "script");
    assert!(children(&document, script).is_empty());
    assert_eq!(own_text(&document, body(&document)), "FOOBAR");
}

#[test]
fn raw_text_elements_keep_their_markup_as_text() {
    let cases = [
        ("<iframe><!--<iframe></iframe>--></iframe>", "iframe"),
        ("<xmp><!--<xmp></xmp>--></xmp>", "xmp"),
        ("<noembed><!--<noembed></noembed>--></noembed>", "noembed"),
    ];
    for (input, name) in cases {
        let document = parse_document(input);
        let element = child(&document, body(&document), name);
        assert_eq!(
            own_text(&document, element),
            format!("<!--<{name}>"),
            "{input}"
        );
        assert_eq!(own_text(&document, body(&document)), "-->", "{input}");
    }

    let document = parse_document("<noframes><!--<noframes></noframes>--></noframes>");
    let noframes = child(&document, head(&document), "noframes");
    assert_eq!(own_text(&document, noframes), "<!--<noframes>");
    assert_eq!(own_text(&document, body(&document)), "-->");
}

#[test]
fn raw_text_ignores_a_comment_start() {
    let document = parse_document("<xmp> <!-- > --> </xmp>");
    let xmp = child(&document, body(&document), "xmp");
    assert_eq!(own_text(&document, xmp), " <!-- > --> ");

    let document = parse_document("<iframe>...<!--X->...<!--/X->...</iframe>");
    let frame = child(&document, body(&document), "iframe");
    assert_eq!(own_text(&document, frame), "...<!--X->...<!--/X->...");
}

#[test]
fn xmp_closes_an_open_paragraph() {
    let document = parse_document("<p><xmp></xmp>");
    assert_eq!(names(&document, body(&document)), vec!["p", "xmp"]);
}

#[test]
fn a_noscript_in_the_head_keeps_markup_as_text_when_scripting_is_on() {
    let options = ParseOptions { scripting: true };
    let document = parse_document_with(
        "<noscript><!--</noscript>X<noscript>--></noscript>",
        options,
    );
    let noscript = child(&document, head(&document), "noscript");
    assert_eq!(own_text(&document, noscript), "<!--");
    assert_eq!(own_text(&document, body(&document)), "X");
    let second = child(&document, body(&document), "noscript");
    assert_eq!(own_text(&document, second), "-->");
}

#[test]
fn a_noscript_in_the_head_is_markup_when_scripting_is_off() {
    let document = parse_document("<noscript><!--</noscript>X<noscript>--></noscript>");
    let noscript = child(&document, head(&document), "noscript");
    assert_eq!(
        comments(&document, noscript),
        vec!["</noscript>X<noscript>"]
    );
    assert!(children(&document, body(&document)).is_empty());
}

#[test]
fn a_slash_and_a_non_letter_start_a_bogus_comment() {
    let document = parse_document("</#");
    assert_eq!(comments(&document, document.root()), vec!["#"]);
    assert!(names(&document, body(&document)).is_empty());

    let document = parse_document("</ COMMENT >");
    assert_eq!(comments(&document, document.root()), vec![" COMMENT "]);

    let document = parse_document("</ COM--MENT >");
    assert_eq!(comments(&document, document.root()), vec![" COM--MENT "]);
}

#[test]
fn a_cut_off_start_tag_creates_no_element() {
    let document = parse_document("<di");
    assert!(names(&document, body(&document)).is_empty());
    assert!(own_text(&document, body(&document)).is_empty());
}

#[test]
fn leading_whitespace_after_a_raw_text_element_stays_in_the_head() {
    let document = parse_document("<style> <!-- </style> --> </style>x");
    let style = child(&document, head(&document), "style");
    assert_eq!(own_text(&document, style), " <!-- ");
    assert_eq!(own_text(&document, head(&document)), " ");
    assert_eq!(own_text(&document, body(&document)), "--> x");
}
