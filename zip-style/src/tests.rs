//! Tests for selector matching, the cascade and computed styles.

use crate::{ComputedStyles, PropertyId, StyleSheet};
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
fn drops_rules_with_unsupported_selectors() {
    let sheet =
        StyleSheet::parse("p:hover { color: red } span { color: blue }").expect("stylesheet");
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
