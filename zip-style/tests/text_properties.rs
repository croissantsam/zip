//! Cascade and inheritance of the text decoration, outline and wrapping
//! properties, and of the `text-decoration` and `outline` shorthands.
//!
//! The crate has no `src/tests.rs`, and a new module would need a line in
//! `lib.rs`, so these tests use the public API from an integration test.

use zip_dom::{Document, NodeId, parse_document};
use zip_style::{ComputedStyle, ComputedStyles, PropertyId, StyleSheet, query_selector};

/// Returns the first element that matches `selector`.
fn node(document: &Document, selector: &str) -> NodeId {
    query_selector(document, document.root(), selector)
        .expect("selector parses")
        .expect("element exists")
}

/// Computes the style of every element and returns the one that matches
/// `selector`.
fn style_of<'a>(
    document: &'a Document,
    styles: &'a ComputedStyles<'a>,
    selector: &str,
) -> &'a ComputedStyle<'a> {
    styles.get(node(document, selector)).expect("style exists")
}

/// Reports whether one property holds `expected`, ignoring ASCII case.
fn holds(style: &ComputedStyle<'_>, property: PropertyId, expected: &str) -> bool {
    style.get(property).eq_ignore_ascii_case(expected)
}

#[test]
fn text_decoration_shorthand_fills_its_four_longhands() {
    let document =
        parse_document("<div style=\"text-decoration: underline double red 3px\">x</div>");
    let empty: [&StyleSheet<'_>; 0] = [];
    let styles = ComputedStyles::compute(&document, &empty);
    let style = style_of(&document, &styles, "div");
    assert!(holds(style, PropertyId::TextDecorationLine, "underline"));
    assert!(holds(style, PropertyId::TextDecorationStyle, "double"));
    assert!(holds(style, PropertyId::TextDecorationColor, "red"));
    assert!(holds(style, PropertyId::TextDecorationThickness, "3px"));
}

#[test]
fn text_decoration_keeps_a_list_of_line_keywords() {
    let document =
        parse_document("<div style=\"text-decoration-line: underline overline\">x</div>");
    let empty: [&StyleSheet<'_>; 0] = [];
    let styles = ComputedStyles::compute(&document, &empty);
    let style = style_of(&document, &styles, "div");
    assert!(holds(
        style,
        PropertyId::TextDecorationLine,
        "underline overline"
    ));
}

#[test]
fn text_decoration_resets_the_parts_it_omits() {
    let document = parse_document("<div style=\"color: red; text-decoration: underline\">x</div>");
    let empty: [&StyleSheet<'_>; 0] = [];
    let styles = ComputedStyles::compute(&document, &empty);
    let style = style_of(&document, &styles, "div");
    assert!(holds(style, PropertyId::TextDecorationLine, "underline"));
    assert!(holds(style, PropertyId::TextDecorationStyle, "solid"));
    // `currentcolor` is the initial color, and compute resolves it.
    assert!(holds(style, PropertyId::TextDecorationColor, "red"));
    assert!(holds(style, PropertyId::TextDecorationThickness, "auto"));
}

#[test]
fn decoration_line_drops_an_unknown_keyword() {
    let document = parse_document("<div style=\"text-decoration-line: underline sparkle\">x</div>");
    let empty: [&StyleSheet<'_>; 0] = [];
    let styles = ComputedStyles::compute(&document, &empty);
    let style = style_of(&document, &styles, "div");
    // One unknown word drops the whole declaration, so the initial value stays.
    assert!(holds(style, PropertyId::TextDecorationLine, "none"));
}

#[test]
fn wrapping_keeps_only_the_keywords_the_text_pass_knows() {
    let document =
        parse_document("<div style=\"overflow-wrap: anywhere; word-break: mid-word\">x</div>");
    let empty: [&StyleSheet<'_>; 0] = [];
    let styles = ComputedStyles::compute(&document, &empty);
    let style = style_of(&document, &styles, "div");
    assert!(holds(style, PropertyId::OverflowWrap, "anywhere"));
    assert!(holds(style, PropertyId::WordBreak, "normal"));
}

#[test]
fn outline_shorthand_fills_its_three_longhands() {
    let document = parse_document("<div style=\"outline: 2px dashed blue\">x</div>");
    let empty: [&StyleSheet<'_>; 0] = [];
    let styles = ComputedStyles::compute(&document, &empty);
    let style = style_of(&document, &styles, "div");
    assert!(holds(style, PropertyId::OutlineWidth, "2px"));
    assert!(holds(style, PropertyId::OutlineStyle, "dashed"));
    assert!(holds(style, PropertyId::OutlineColor, "blue"));
}

#[test]
fn outline_drops_a_style_it_does_not_know() {
    let document = parse_document("<div style=\"outline-style: wavy\">x</div>");
    let empty: [&StyleSheet<'_>; 0] = [];
    let styles = ComputedStyles::compute(&document, &empty);
    let style = style_of(&document, &styles, "div");
    assert!(holds(style, PropertyId::OutlineStyle, "none"));
}

#[test]
fn text_properties_inherit() {
    let document = parse_document(
        "<div style=\"text-indent: 10px; text-decoration-line: underline; \
         text-decoration-color: red; text-decoration-thickness: 2px; \
         overflow-wrap: break-word; word-break: break-all\"><span>x</span></div>",
    );
    let empty: [&StyleSheet<'_>; 0] = [];
    let styles = ComputedStyles::compute(&document, &empty);
    let style = style_of(&document, &styles, "span");
    assert!(holds(style, PropertyId::TextIndent, "10px"));
    assert!(holds(style, PropertyId::TextDecorationLine, "underline"));
    assert!(holds(style, PropertyId::TextDecorationColor, "red"));
    assert!(holds(style, PropertyId::TextDecorationThickness, "2px"));
    assert!(holds(style, PropertyId::OverflowWrap, "break-word"));
    assert!(holds(style, PropertyId::WordBreak, "break-all"));
}

#[test]
fn outline_and_box_shadow_do_not_inherit() {
    let document = parse_document(
        "<div style=\"outline: 2px solid blue; outline-offset: 4px; \
         box-shadow: 0 0 4px black\"><span>x</span></div>",
    );
    let empty: [&StyleSheet<'_>; 0] = [];
    let styles = ComputedStyles::compute(&document, &empty);
    let style = style_of(&document, &styles, "span");
    assert!(holds(style, PropertyId::OutlineWidth, "0px"));
    assert!(holds(style, PropertyId::OutlineStyle, "none"));
    assert!(holds(style, PropertyId::OutlineOffset, "0px"));
    assert!(holds(style, PropertyId::BoxShadow, "none"));
}
