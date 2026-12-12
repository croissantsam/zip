//! Foreign content, CDATA sections and the newline rules around them.

use zip_dom::{Document, Namespace, NodeId};
use zip_html::parse_document;

fn element_children(document: &Document, parent: NodeId) -> Vec<NodeId> {
    match document.node(parent) {
        Some(node) => node
            .children()
            .iter()
            .copied()
            .filter(|child| document.element_name(*child).is_some())
            .collect(),
        None => Vec::new(),
    }
}

fn child(document: &Document, parent: NodeId, name: &str) -> NodeId {
    element_children(document, parent)
        .into_iter()
        .find(|node| document.element_name(*node) == Some(name))
        .unwrap_or_else(|| panic!("missing child element {name}"))
}

fn names(document: &Document, parent: NodeId) -> Vec<&str> {
    element_children(document, parent)
        .into_iter()
        .filter_map(|node| document.element_name(node))
        .collect()
}

fn body(document: &Document) -> NodeId {
    let html = child(document, document.root(), "html");
    child(document, html, "body")
}

fn first_comment(document: &Document, parent: NodeId) -> Option<String> {
    document
        .node(parent)
        .and_then(|node| node.children().first())
        .and_then(|node| document.node(*node))
        .and_then(|node| node.data().as_comment())
        .map(str::to_owned)
}

#[test]
fn a_second_doctype_is_dropped() {
    let document = parse_document("<!DOCTYPE html><!DOCTYPE html>");
    let root = document.node(document.root()).unwrap();
    let doctypes = root
        .children()
        .iter()
        .filter(|&&child| {
            document
                .node(child)
                .is_some_and(|node| node.data().as_doctype().is_some())
        })
        .count();
    assert_eq!(doctypes, 1);
}

#[test]
fn cdata_sections_are_text_in_foreign_content() {
    // `]]>` ends the section, so a `<` inside it stays text.
    let document = parse_document("<svg><![CDATA[<b>]]></svg>");
    let svg = child(&document, body(&document), "svg");
    assert_eq!(document.text_content(svg).as_deref(), Some("<b>"));

    let document = parse_document("<math><![CDATA[foo]]>");
    let math = child(&document, body(&document), "math");
    assert_eq!(document.text_content(math).as_deref(), Some("foo"));
}

#[test]
fn cdata_outside_foreign_content_is_a_bogus_comment() {
    let document = parse_document("<div><![CDATA[foo]]></div>");
    let div = child(&document, body(&document), "div");
    assert_eq!(
        first_comment(&document, div).as_deref(),
        Some("[CDATA[foo]]")
    );
}

#[test]
fn cdata_at_an_integration_point_is_text_and_drops_nuls() {
    // The character tokens of the section belong to HTML content, so a NUL is
    // dropped rather than replaced.
    let document = parse_document("<svg><foreignObject><![CDATA[a\0b]]></foreignObject></svg>");
    let object = child(&document, body(&document), "svg");
    let object = child(&document, object, "foreignObject");
    assert_eq!(document.text_content(object).as_deref(), Some("ab"));
}

#[test]
fn foreign_text_replaces_nuls_and_cdata_keeps_them_as_replacement() {
    let document = parse_document("<svg>\0filler\0text</svg>");
    let svg = child(&document, body(&document), "svg");
    assert_eq!(
        document.text_content(svg).as_deref(),
        Some("\u{fffd}filler\u{fffd}text")
    );

    let document = parse_document("<svg><![CDATA[\0filler\0text\0]]></svg>");
    let svg = child(&document, body(&document), "svg");
    assert_eq!(
        document.text_content(svg).as_deref(),
        Some("\u{fffd}filler\u{fffd}text\u{fffd}")
    );
}

#[test]
fn foreign_content_keeps_a_frameset_possible() {
    let document = parse_document("<svg><path></path></svg><frameset></frameset>");
    let html = child(&document, document.root(), "html");
    assert_eq!(names(&document, html), vec!["head", "frameset"]);

    // A NUL in foreign text is not content that rules out a frameset.
    let document = parse_document("<svg>\0</svg><frameset></frameset>");
    let html = child(&document, document.root(), "html");
    assert_eq!(names(&document, html), vec!["head", "frameset"]);

    // A breakout start tag such as `p` is not content either.
    let document = parse_document("<svg><p><frameset></frameset>");
    let html = child(&document, document.root(), "html");
    assert_eq!(names(&document, html), vec!["head", "frameset"]);
}

#[test]
fn pre_drops_the_first_newline_after_normalization() {
    let document = parse_document("<!DOCTYPE html><pre>\r\n\r\nA</pre>");
    let pre = child(&document, body(&document), "pre");
    assert_eq!(document.text_content(pre).as_deref(), Some("\nA"));
}

#[test]
fn text_normalizes_carriage_returns_to_line_feeds() {
    let document = parse_document("<p>a\r\nb\rc</p>");
    let paragraph = child(&document, body(&document), "p");
    assert_eq!(document.text_content(paragraph).as_deref(), Some("a\nb\nc"));
}

#[test]
fn svg_inside_annotation_xml_stays_svg() {
    let document =
        parse_document("<math><annotation-xml><svg><path></svg></annotation-xml></math>");
    let math = child(&document, body(&document), "math");
    let annotation = child(&document, math, "annotation-xml");
    let svg = child(&document, annotation, "svg");
    let element = document.node(svg).and_then(|node| node.as_element());
    assert_eq!(
        element.map(zip_dom::Element::namespace),
        Some(Namespace::Svg)
    );
}

#[test]
fn adjusts_the_svg_attribute_names_of_the_pinned_suite() {
    // The pinned corpus keeps these four names lowercase, so the table must
    // not adjust them.
    let document = parse_document(
        "<svg contentscripttype=a contentstyletype=b externalresourcesrequired=c filterres=d viewbox=e>",
    );
    let svg = child(&document, body(&document), "svg");
    assert_eq!(document.attribute(svg, "contentscripttype"), Some("a"));
    assert_eq!(document.attribute(svg, "contentstyletype"), Some("b"));
    assert_eq!(
        document.attribute(svg, "externalresourcesrequired"),
        Some("c")
    );
    assert_eq!(document.attribute(svg, "filterres"), Some("d"));
    assert_eq!(document.attribute(svg, "viewBox"), Some("e"));
}
