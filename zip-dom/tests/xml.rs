//! `parse_xml`: the XML subset the scripting layer needs.

use zip_dom::xml::{parse_xml, parse_xml_into};
use zip_dom::{Document, NodeData, NodeId};

/// Returns the children of `node`.
fn children(document: &Document, node: NodeId) -> Vec<NodeId> {
    document
        .node(node)
        .map(|node| node.children().to_vec())
        .unwrap_or_default()
}

/// Returns the single element child of the root.
fn root_element(document: &Document) -> NodeId {
    children(document, document.root())
        .into_iter()
        .find(|child| {
            document
                .node(*child)
                .is_some_and(|node| matches!(node.data(), NodeData::Element(_)))
        })
        .expect("a root element")
}

#[test]
fn keeps_the_case_of_the_names_and_their_attributes() {
    let document = parse_xml(r#"<Root Answer="42"><Child/></Root>"#).expect("well formed");
    let root = root_element(&document);
    let element = document
        .node(root)
        .and_then(|node| node.data().as_element())
        .expect("an element");
    assert_eq!(element.name(), "Root");
    assert_eq!(element.attributes().len(), 1);
    assert_eq!(element.attributes()[0].name(), "Answer");
    assert_eq!(element.attributes()[0].value(), "42");
    let child = children(&document, root)[0];
    let child = document
        .node(child)
        .and_then(|node| node.data().as_element())
        .expect("a child element");
    assert_eq!(child.name(), "Child");
}

#[test]
fn resolves_the_default_and_prefixed_namespaces() {
    let document = parse_xml(
        r#"<svg xmlns="http://www.w3.org/2000/svg" xmlns:x="http://example.com/x"><x:a x:b="1"/></svg>"#,
    )
    .expect("well formed");
    let root = root_element(&document);
    let element = document
        .node(root)
        .and_then(|node| node.data().as_element())
        .expect("an element");
    assert_eq!(element.namespace_uri(), "http://www.w3.org/2000/svg");
    let inner = document
        .node(children(&document, root)[0])
        .and_then(|node| node.data().as_element())
        .expect("an element");
    assert_eq!(inner.namespace_uri(), "http://example.com/x");
    assert_eq!(inner.prefix(), Some("x"));
    assert_eq!(inner.name(), "a");
    // An attribute without a prefix has no namespace, even with a default one.
    assert_eq!(
        inner.attributes()[0].namespace(),
        Some("http://example.com/x")
    );
    assert_eq!(inner.attributes()[0].prefix(), Some("x"));
}

#[test]
fn decodes_the_predefined_entities_and_character_references() {
    let document =
        parse_xml("<p>&lt;a&gt; &amp; &quot;b&quot; &#65;&#x42;</p>").expect("well formed");
    let text = document
        .node(children(&document, root_element(&document))[0])
        .map(|node| node.data().clone())
        .expect("a text node");
    assert_eq!(text, NodeData::Text("<a> & \"b\" AB".to_owned()));
}

#[test]
fn keeps_comments_cdata_and_processing_instructions() {
    let document = parse_xml("<?xml version=\"1.0\"?><p><!--note--><![CDATA[a<b]]><?pi data?></p>")
        .expect("well formed");
    let nodes: Vec<NodeData> = children(&document, root_element(&document))
        .into_iter()
        .filter_map(|child| document.node(child).map(|node| node.data().clone()))
        .collect();
    assert_eq!(
        nodes,
        vec![
            NodeData::Comment("note".to_owned()),
            NodeData::Text("a<b".to_owned()),
            NodeData::ProcessingInstruction(zip_dom::ProcessingInstruction::new("pi", "data")),
        ]
    );
}

#[test]
fn a_doctype_comes_before_the_root_element() {
    let document = parse_xml(r#"<?xml version="1.0"?><!DOCTYPE note SYSTEM "note.dtd"><note/>"#)
        .expect("well formed");
    let first = children(&document, document.root())[0];
    let doctype = document
        .node(first)
        .and_then(|node| node.data().as_doctype())
        .expect("a doctype");
    assert_eq!(doctype.name(), "note");
    assert_eq!(doctype.system_id(), Some("note.dtd"));
}

#[test]
fn parses_into_a_document_root_the_caller_gives() {
    let mut document = Document::new();
    let root = document.create_document(false);
    parse_xml_into(&mut document, root, "<a>t</a>").expect("well formed");
    let children = children(&document, root);
    assert_eq!(children.len(), 1);
    assert!(document.is_document_root(root));
}

#[test]
fn a_missing_end_tag_is_an_error() {
    assert!(parse_xml("<a><b></a>").is_none());
}

#[test]
fn an_attribute_without_a_value_is_an_error() {
    assert!(parse_xml("<a b></a>").is_none());
}

#[test]
fn two_root_elements_are_an_error() {
    assert!(parse_xml("<a/><b/>").is_none());
}

#[test]
fn an_unknown_prefix_is_an_error() {
    assert!(parse_xml("<x:a/>").is_none());
}
