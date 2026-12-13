//! The script hook: the source a script gets, and where its written text goes.
//!
//! The parser never runs a script itself. It calls the hook that the caller
//! supplies when it reaches the end tag of a `script` element, and tokenizes
//! the text that the hook returns at that point.

use html5lib_parser::ParseOptions;
use zip_dom::{parse_document_with, parse_document_with_scripts};
use zip_dom::{Document, NodeId};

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

fn texts(document: &Document, parent: NodeId) -> Vec<String> {
    children(document, parent)
        .into_iter()
        .filter_map(|node| document.node(node)?.data().as_text().map(str::to_owned))
        .collect()
}

fn body(document: &Document) -> NodeId {
    let html = children(document, document.root())[0];
    children(document, html)[1]
}

fn find(document: &Document, parent: NodeId, name: &str) -> Option<NodeId> {
    for child in children(document, parent) {
        if document.element_name(child) == Some(name) {
            return Some(child);
        }
        if let Some(found) = find(document, child, name) {
            return Some(found);
        }
    }
    None
}

#[test]
fn the_hook_receives_the_script_source() {
    let mut sources: Vec<String> = Vec::new();
    let mut runner = |_document: &mut Document, source: &str| {
        sources.push(source.to_owned());
        None
    };

    let document = parse_document_with_scripts(
        "<div><script>if (a < b) { write() }</script></div>",
        ParseOptions::default(),
        &mut runner,
    );

    assert_eq!(sources, ["if (a < b) { write() }"]);
    // The script element and its text stay in the tree.
    let div = children(&document, body(&document))[0];
    assert_eq!(names(&document, div), ["script"]);
    assert_eq!(
        document
            .text_content(children(&document, div)[0])
            .as_deref(),
        Some("if (a < b) { write() }")
    );
}

#[test]
fn written_text_is_tokenized_where_the_script_ended() {
    let mut runner = |_document: &mut Document, _source: &str| Some("2".to_owned());

    let document = parse_document_with_scripts(
        "<div>1<script>write()</script>3</div>",
        ParseOptions::default(),
        &mut runner,
    );

    let div = children(&document, body(&document))[0];
    assert_eq!(names(&document, div), ["script"]);
    // The written text joins the text after the script, not the end of the
    // document: `1`, the script, then `2` and `3` as one node.
    assert_eq!(texts(&document, div), ["1", "23"]);
}

#[test]
fn written_markup_is_parsed() {
    let mut runner = |_document: &mut Document, _source: &str| Some("<b>x</b>".to_owned());

    let document = parse_document_with_scripts(
        "<div><script>write()</script></div>",
        ParseOptions::default(),
        &mut runner,
    );

    let div = children(&document, body(&document))[0];
    assert_eq!(names(&document, div), ["script", "b"]);
    let bold = children(&document, div)[1];
    assert_eq!(document.text_content(bold).as_deref(), Some("x"));
}

#[test]
fn a_script_written_by_a_script_also_runs() {
    let mut calls: Vec<String> = Vec::new();
    let mut runner = |_document: &mut Document, source: &str| {
        calls.push(source.to_owned());
        match source {
            "outer()" => Some("<script>inner()</script>".to_owned()),
            "inner()" => Some("i".to_owned()),
            _ => None,
        }
    };

    let document = parse_document_with_scripts(
        "<div><script>outer()</script></div>",
        ParseOptions::default(),
        &mut runner,
    );

    assert_eq!(calls, ["outer()", "inner()"]);
    let div = children(&document, body(&document))[0];
    assert_eq!(names(&document, div), ["script", "script"]);
    // The text of the inner written script follows that script element.
    assert_eq!(texts(&document, div), ["i"]);
}

#[test]
fn the_hook_changes_the_document_it_receives() {
    let mut runner = |document: &mut Document, _source: &str| {
        if let Some(div) = find(document, document.root(), "div") {
            document
                .set_attribute(div, "id", "B")
                .expect("attribute sets");
        }
        None
    };

    let document = parse_document_with_scripts(
        "<div id=\"A\"></div><script>change()</script>",
        ParseOptions::default(),
        &mut runner,
    );

    let div = find(&document, document.root(), "div").expect("div exists");
    assert_eq!(document.attribute(div, "id"), Some("B"));
}

#[test]
fn without_a_hook_a_script_writes_nothing() {
    let document = parse_document_with(
        "<div>1<script>write()</script>3</div>",
        ParseOptions::default(),
    );

    let div = children(&document, body(&document))[0];
    assert_eq!(names(&document, div), ["script"]);
    assert_eq!(texts(&document, div), ["1", "3"]);
}
