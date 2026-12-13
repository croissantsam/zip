//! Fragment parsing and the scripting flag.

use html5lib_parser::ParseOptions;
use zip_dom::{Document, NodeId};
use zip_dom::{parse_document, parse_document_with, parse_fragment};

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

fn text(document: &Document, parent: NodeId) -> Option<String> {
    document.text_content(parent)
}

#[test]
fn parses_content_in_a_div_context() {
    let document = parse_fragment("direct div content", "div", ParseOptions::default());
    let root = document.root();
    assert_eq!(names(&document, root), Vec::<&str>::new());
    assert_eq!(text(&document, root).as_deref(), Some("direct div content"));
}

#[test]
fn an_html_context_keeps_the_implied_head_and_body() {
    let document = parse_fragment("hello", "html", ParseOptions::default());
    let root = document.root();
    assert_eq!(names(&document, root), vec!["head", "body"]);
    let body = children(&document, root)[1];
    assert_eq!(text(&document, body).as_deref(), Some("hello"));
}

#[test]
fn a_raw_text_context_keeps_markup_as_text() {
    let document = parse_fragment(
        "content with <em>pseudo</em> <foo>markup",
        "textarea",
        ParseOptions::default(),
    );
    let root = document.root();
    assert_eq!(names(&document, root), Vec::<&str>::new());
    assert_eq!(
        text(&document, root).as_deref(),
        Some("content with <em>pseudo</em> <foo>markup")
    );
}

#[test]
fn a_raw_text_context_does_not_decode_references() {
    let style = parse_fragment("&#x0043;DATA", "style", ParseOptions::default());
    assert_eq!(text(&style, style.root()).as_deref(), Some("&#x0043;DATA"));

    let title = parse_fragment("&#x0043;DATA", "title", ParseOptions::default());
    assert_eq!(text(&title, title.root()).as_deref(), Some("CDATA"));
}

#[test]
fn a_plaintext_context_keeps_its_end_tag_as_text() {
    let document = parse_fragment("</plaintext>", "plaintext", ParseOptions::default());
    assert_eq!(
        text(&document, document.root()).as_deref(),
        Some("</plaintext>")
    );
}

#[test]
fn a_table_context_parses_cells() {
    let document = parse_fragment("<td>x", "tr", ParseOptions::default());
    let root = document.root();
    assert_eq!(names(&document, root), vec!["td"]);
    assert_eq!(
        text(&document, children(&document, root)[0]).as_deref(),
        Some("x")
    );
}

#[test]
fn a_foreign_context_keeps_its_namespace() {
    let document = parse_fragment("<g/>", "svg svg", ParseOptions::default());
    let root = document.root();
    let nodes = children(&document, root);
    assert_eq!(nodes.len(), 1);
    let element = document
        .node(nodes[0])
        .and_then(|node| node.as_element())
        .expect("an svg g element");
    assert_eq!(element.name(), "g");
    assert_eq!(element.namespace(), zip_dom::Namespace::Svg);
}

#[test]
fn a_foreign_context_does_not_treat_title_as_raw_text() {
    let document = parse_fragment("<div></div>", "svg title", ParseOptions::default());
    // The HTML `div` is a breakout tag, so it leaves the foreign content and
    // becomes a child of the fragment.
    assert_eq!(names(&document, document.root()), vec!["div"]);
}

#[test]
fn scripting_on_turns_noscript_content_into_text() {
    // With scripting off, a `p` leaves the `noscript` element as markup.
    let off = parse_document("<noscript><p>x");
    let noscript = find(&off, "noscript").expect("noscript element");
    assert_eq!(text(&off, noscript).as_deref(), Some(""));
    assert!(find(&off, "p").is_some());

    // With scripting on, the content is raw text, so no element is created.
    let on = parse_document_with("<noscript><p>x", ParseOptions { scripting: true });
    let noscript = find(&on, "noscript").expect("noscript element");
    assert_eq!(text(&on, noscript).as_deref(), Some("<p>x"));
    assert!(find(&on, "p").is_none());
}

fn find(document: &Document, name: &str) -> Option<NodeId> {
    fn walk(document: &Document, node: NodeId, name: &str) -> Option<NodeId> {
        if document.element_name(node) == Some(name) {
            return Some(node);
        }
        children(document, node)
            .into_iter()
            .find_map(|child| walk(document, child, name))
    }
    walk(document, document.root(), name)
}

#[test]
fn a_select_context_drops_an_input() {
    let document = parse_fragment("<input><option>", "select", ParseOptions::default());
    let root = document.root();
    assert_eq!(names(&document, root), vec!["option"]);
}
