//! Tests for selector matching, the cascade and computed styles.

use crate::{
    ComputedStyles, PropertyId, StyleSheet, closest, matches, query_selector, query_selector_all,
};
use zip_dom::{Document, NodeId};

/// Builds `html > body > (p#x.lead, p)` with a `span` inside the first `p`.
fn sample_document() -> (Document, Sample) {
    let mut document = Document::new();
    let html = document.create_element("html");
    let body = document.create_element("body");
    let first = document.create_element("p");
    let span = document.create_element("span");
    let second = document.create_element("p");

    document
        .append_child(document.root(), html)
        .expect("html attaches to the root");
    document
        .append_child(html, body)
        .expect("body attaches to html");
    document
        .append_child(body, first)
        .expect("first paragraph attaches to body");
    document
        .append_child(first, span)
        .expect("span attaches to the first paragraph");
    document
        .append_child(body, second)
        .expect("second paragraph attaches to body");
    document
        .set_attribute(first, "id", "x")
        .expect("id sets on a paragraph");
    document
        .set_attribute(first, "class", "lead")
        .expect("class sets on a paragraph");

    (
        document,
        Sample {
            html,
            body,
            first,
            span,
            second,
        },
    )
}

/// The node identifiers of [`sample_document`].
struct Sample {
    html: NodeId,
    body: NodeId,
    first: NodeId,
    span: NodeId,
    second: NodeId,
}

#[test]
fn id_beats_type_selector() {
    let (document, sample) = sample_document();
    let sheet = StyleSheet::parse("p { color: red } #x { color: blue }").expect("stylesheet");
    let styles = ComputedStyles::compute(&document, &[&sheet]);
    assert_eq!(
        styles
            .get(sample.first)
            .map(|style| style.get(PropertyId::Color)),
        Some("blue")
    );
    assert_eq!(
        styles
            .get(sample.second)
            .map(|style| style.get(PropertyId::Color)),
        Some("red")
    );
}

#[test]
fn computes_a_style_for_every_element() {
    let (document, sample) = sample_document();
    let sheet =
        StyleSheet::parse("body { color: green } p { display: block }").expect("stylesheet");
    let styles = ComputedStyles::compute(&document, &[&sheet]);

    assert_eq!(styles.element_count(), 5);
    for node in [sample.html, sample.body, sample.first, sample.span] {
        assert!(
            styles.get(node).is_some(),
            "every element has a computed style"
        );
    }
    // `color` inherits, `display` does not.
    assert_eq!(
        styles
            .get(sample.span)
            .map(|style| style.get(PropertyId::Color)),
        Some("green")
    );
    assert_eq!(
        styles
            .get(sample.span)
            .map(|style| style.get(PropertyId::Display)),
        Some(PropertyId::Display.initial())
    );
}

#[test]
fn later_rule_and_important_decide() {
    let (document, sample) = sample_document();
    let sheet =
        StyleSheet::parse("#x { color: blue } p { color: red } p.lead { color: green !important }")
            .expect("stylesheet");
    let styles = ComputedStyles::compute(&document, &[&sheet]);
    assert_eq!(
        styles
            .get(sample.first)
            .map(|style| style.get(PropertyId::Color)),
        Some("green")
    );

    let tie = StyleSheet::parse("p { color: red } p { color: blue }").expect("stylesheet");
    let styles = ComputedStyles::compute(&document, &[&tie]);
    assert_eq!(
        styles
            .get(sample.second)
            .map(|style| style.get(PropertyId::Color)),
        Some("blue")
    );
}

#[test]
fn query_selector_all_returns_matches_in_document_order() {
    let (document, sample) = sample_document();
    let matches = query_selector_all(&document, document.root(), "p, span").expect("selector");
    assert_eq!(matches, vec![sample.first, sample.span, sample.second]);
}

#[test]
fn query_uses_document_order_not_arena_order() {
    let mut document = Document::new();
    let body = document.create_element("body");
    let arena_first = document.create_element("p");
    let tree_first = document.create_element("span");
    document
        .append_child(document.root(), body)
        .expect("body attaches to the root");
    document
        .append_child(body, arena_first)
        .expect("paragraph attaches to body");
    document
        .insert_before(body, tree_first, Some(arena_first))
        .expect("span inserts before the paragraph");

    assert_eq!(
        query_selector_all(&document, body, "*").expect("selector"),
        vec![tree_first, arena_first]
    );
}

#[test]
fn query_selector_returns_the_first_match() {
    let (document, sample) = sample_document();
    assert_eq!(
        query_selector(&document, document.root(), "p").expect("selector"),
        Some(sample.first)
    );
    assert_eq!(
        query_selector(&document, document.root(), ".missing").expect("selector"),
        None
    );
}

#[test]
fn query_selects_only_from_the_start_subtree() {
    let (document, sample) = sample_document();
    assert_eq!(
        query_selector_all(&document, sample.first, "*").expect("selector"),
        vec![sample.span]
    );
    assert_eq!(
        query_selector_all(&document, sample.body, "p").expect("selector"),
        vec![sample.first, sample.second]
    );
}

#[test]
fn query_does_not_match_the_start_node() {
    let (document, sample) = sample_document();
    assert_eq!(
        query_selector_all(&document, sample.first, "p").expect("selector"),
        Vec::<NodeId>::new()
    );
    assert_eq!(
        query_selector(&document, sample.first, "p").expect("selector"),
        None
    );
}

#[test]
fn query_matches_ancestors_outside_the_subtree() {
    let (document, sample) = sample_document();
    assert_eq!(
        query_selector(&document, sample.first, ".lead span").expect("selector"),
        Some(sample.span)
    );
    assert_eq!(
        query_selector(&document, sample.body, "html body p").expect("selector"),
        Some(sample.first)
    );
}

#[test]
fn query_reports_invalid_selectors() {
    let (document, _) = sample_document();
    assert!(query_selector(&document, document.root(), "p:checked").is_err());
    assert!(query_selector_all(&document, document.root(), "").is_err());
}

#[test]
fn a_query_only_returns_elements() {
    let mut document = Document::new();
    let body = document.create_element("body");
    document
        .append_child(document.root(), body)
        .expect("body attaches to the root");
    document.append_text(body, "text").expect("text attaches");
    let paragraph = document.create_element("p");
    document
        .append_child(body, paragraph)
        .expect("paragraph attaches to body");

    assert_eq!(
        query_selector_all(&document, body, ":not(svg)").expect("selector"),
        vec![paragraph],
        "a text node is never returned"
    );
    assert_eq!(
        query_selector(&document, body, ":not(svg)").expect("selector"),
        Some(paragraph)
    );
}

#[test]
fn scope_is_the_query_start() {
    let (document, sample) = sample_document();

    assert_eq!(
        query_selector_all(&document, sample.body, ":scope > p").expect("selector"),
        vec![sample.first, sample.second]
    );
    assert_eq!(
        query_selector(&document, sample.first, ":scope").expect("selector"),
        None,
        "a query never returns its own start node"
    );
    assert_eq!(
        query_selector(&document, document.root(), ":scope").expect("selector"),
        Some(sample.html),
        "a query from the document scopes to the root element"
    );
    assert!(matches(&document, sample.span, ":scope").expect("selector"));
    assert_eq!(
        closest(&document, sample.span, ":scope").expect("selector"),
        Some(sample.span)
    );
}

#[test]
fn nth_child_counts_element_siblings_only() {
    let mut document = Document::new();
    let body = document.create_element("body");
    document
        .append_child(document.root(), body)
        .expect("body attaches to the root");
    let first = document.create_element("p");
    document.append_child(body, first).expect("first paragraph");
    document.append_text(body, "text").expect("text attaches");
    let second = document.create_element("p");
    document
        .append_child(body, second)
        .expect("second paragraph");
    let comment = document.create_comment("note");
    document
        .append_child(body, comment)
        .expect("comment attaches");
    let third = document.create_element("p");
    document.append_child(body, third).expect("third paragraph");

    assert!(matches(&document, first, ":first-child").expect("selector"));
    assert!(!matches(&document, second, ":first-child").expect("selector"));
    assert!(matches(&document, second, ":nth-child(2)").expect("selector"));
    assert!(matches(&document, third, ":last-child").expect("selector"));
    assert!(matches(&document, third, ":nth-of-type(3)").expect("selector"));
    assert!(!matches(&document, second, ":nth-of-type(3)").expect("selector"));
}

#[test]
fn empty_ignores_comments_but_not_whitespace() {
    let mut document = Document::new();
    let host = document.create_element("div");
    document
        .append_child(document.root(), host)
        .expect("host attaches to the root");
    let comment = document.create_comment("note");
    document
        .append_child(host, comment)
        .expect("comment attaches");
    assert!(matches(&document, host, ":empty").expect("selector"));

    document.append_text(host, " ").expect("space attaches");
    assert!(!matches(&document, host, ":empty").expect("selector"));
}

#[test]
fn the_root_element_is_a_first_child() {
    let mut document = Document::new();
    let html = document.create_element("html");
    document
        .append_child(document.root(), html)
        .expect("html attaches to the root");

    assert!(matches(&document, html, ":first-child").expect("selector"));
    assert!(matches(&document, html, ":last-child").expect("selector"));
    assert!(matches(&document, html, ":nth-child(1)").expect("selector"));
}

#[test]
fn matches_tests_one_node() {
    let (document, sample) = sample_document();
    assert!(matches(&document, sample.first, "p.lead").expect("selector"));
    assert!(!matches(&document, sample.second, "p.lead").expect("selector"));
    assert!(matches(&document, sample.span, ".lead span").expect("selector"));
    assert!(!matches(&document, sample.span, "body > span").expect("selector"));
    assert!(matches(&document, sample.span, "p, span").expect("selector"));
}

#[test]
fn matches_reports_invalid_selectors() {
    let (document, sample) = sample_document();
    assert!(matches(&document, sample.first, "p:checked").is_err());
    assert!(matches(&document, sample.first, "").is_err());
}

#[test]
fn closest_walks_up_from_the_node() {
    let (document, sample) = sample_document();
    assert_eq!(
        closest(&document, sample.span, "span").expect("selector"),
        Some(sample.span)
    );
    assert_eq!(
        closest(&document, sample.span, "p").expect("selector"),
        Some(sample.first)
    );
    assert_eq!(
        closest(&document, sample.span, ".lead").expect("selector"),
        Some(sample.first)
    );
    assert_eq!(
        closest(&document, sample.span, "body").expect("selector"),
        Some(sample.body)
    );
    assert_eq!(
        closest(&document, sample.span, ".missing").expect("selector"),
        None
    );
    assert_eq!(
        closest(&document, sample.first, "p:checked").expect_err("invalid"),
        zip_css::SelectorError::UnsupportedPseudo
    );
}

#[test]
fn drops_rules_with_unsupported_selectors() {
    let sheet =
        StyleSheet::parse("p:checked { color: red } span { color: blue }").expect("stylesheet");
    assert_eq!(sheet.rules().len(), 1);
    assert_eq!(sheet.skipped_rules(), 1);

    let (document, sample) = sample_document();
    let styles = ComputedStyles::compute(&document, &[&sheet]);
    assert_eq!(
        styles
            .get(sample.span)
            .map(|style| style.get(PropertyId::Color)),
        Some("blue")
    );
    assert_eq!(
        styles
            .get(sample.first)
            .map(|style| style.get(PropertyId::Color)),
        Some(PropertyId::Color.initial())
    );
}
