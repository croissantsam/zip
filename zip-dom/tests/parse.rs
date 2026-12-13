//! Public HTML parser tests.

use zip_dom::parse_document;
use zip_dom::{Document, NodeId};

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

#[test]
fn builds_a_full_document() {
    let document = parse_document(
        "<!doctype html><html lang=en><head><title>T &amp; T</title><meta charset=utf-8></head>\
         <body class=main><h1>Hi</h1><p>One<p>Two<ul><li>A<li>B</ul><img src=a.png></body></html>",
    );
    let root = document.root();
    let html = child(&document, root, "html");
    assert_eq!(document.attribute(html, "lang"), Some("en"));

    let head = child(&document, html, "head");
    let body = child(&document, html, "body");
    assert_eq!(document.attribute(body, "class"), Some("main"));
    assert_eq!(names(&document, head), vec!["title", "meta"]);
    assert_eq!(
        document
            .text_content(child(&document, head, "title"))
            .as_deref(),
        Some("T & T")
    );

    assert_eq!(names(&document, body), vec!["h1", "p", "p", "ul", "img"]);
    let list = child(&document, body, "ul");
    assert_eq!(names(&document, list), vec!["li", "li"]);
    let image = child(&document, body, "img");
    assert_eq!(document.attribute(image, "src"), Some("a.png"));
    assert!(document.node(image).unwrap().children().is_empty());
    assert_eq!(document.node(image).unwrap().parent(), Some(body));
}

#[test]
fn creates_implicit_html_head_and_body() {
    let document = parse_document("Hello<p>World");
    let root = document.root();
    let html = child(&document, root, "html");
    let head = child(&document, html, "head");
    let body = child(&document, html, "body");
    assert!(document.node(head).unwrap().children().is_empty());
    assert_eq!(names(&document, body), vec!["p"]);
    assert_eq!(document.text_content(body).as_deref(), Some("HelloWorld"));

    let empty = parse_document("");
    let root = empty.root();
    let html = child(&empty, root, "html");
    assert_eq!(names(&empty, html), vec!["head", "body"]);
}

#[test]
fn puts_head_content_in_head_and_body_content_in_body() {
    let document = parse_document("<title>A &amp; B</title><script>if (a < b) {}</script><p>Body");
    let root = document.root();
    let html = child(&document, root, "html");
    let head = child(&document, html, "head");
    let body = child(&document, html, "body");
    assert_eq!(names(&document, head), vec!["title", "script"]);
    assert_eq!(
        document
            .text_content(child(&document, head, "script"))
            .as_deref(),
        Some("if (a < b) {}")
    );
    assert_eq!(names(&document, body), vec!["p"]);
}

#[test]
fn closes_optional_end_tags_and_recovers_from_stray_tags() {
    let document = parse_document("<div><p>one</div><span>two</b>");
    let body = child(&document, child(&document, document.root(), "html"), "body");
    assert_eq!(names(&document, body), vec!["div", "span"]);
    let div = child(&document, body, "div");
    assert_eq!(names(&document, div), vec!["p"]);
    assert_eq!(
        document.text_content(child(&document, div, "p")).as_deref(),
        Some("one")
    );
    let span = child(&document, body, "span");
    assert_eq!(document.text_content(span).as_deref(), Some("two"));
}

#[test]
fn handles_comments_and_doctype_before_html() {
    let document = parse_document("<!--top--><!doctype html><!--mid--><p>x");
    let root = document.root();
    let children = document.node(root).unwrap().children();
    assert_eq!(children.len(), 4);
    assert_eq!(
        document.node(children[0]).unwrap().data().as_comment(),
        Some("top")
    );
    assert_eq!(
        document
            .node(children[1])
            .unwrap()
            .data()
            .as_doctype()
            .unwrap()
            .name(),
        "html"
    );
    assert_eq!(
        document.node(children[2]).unwrap().data().as_comment(),
        Some("mid")
    );
    assert_eq!(document.element_name(children[3]), Some("html"));
}

#[test]
fn keeps_void_elements_and_ignores_self_closing_on_regular_elements() {
    let document = parse_document("<br><img src=x><div/>inside");
    let body = child(&document, child(&document, document.root(), "html"), "body");
    assert_eq!(names(&document, body), vec!["br", "img", "div"]);
    let div = child(&document, body, "div");
    assert_eq!(document.text_content(div).as_deref(), Some("inside"));
    assert!(
        document
            .node(child(&document, body, "br"))
            .unwrap()
            .children()
            .is_empty()
    );
}

#[test]
fn parses_after_encoding_detection() {
    let bytes = b"<meta charset=utf-8><title>Caf\xc3\xa9</title><p>na\xc3\xafve";
    let decoded = zip_net::decode_html(bytes).unwrap();
    let document = parse_document(&decoded.text);
    let html = child(&document, document.root(), "html");
    let head = child(&document, html, "head");
    let body = child(&document, html, "body");
    assert_eq!(
        document
            .text_content(child(&document, head, "title"))
            .as_deref(),
        Some("Café")
    );
    assert_eq!(document.text_content(body).as_deref(), Some("naïve"));
}

#[test]
fn misnested_formatting_end_tags_recover() {
    let document = parse_document("<b><i></b></i>");
    let body = body(&document);
    assert_eq!(names(&document, body), vec!["b"]);
    let bold = child(&document, body, "b");
    assert_eq!(names(&document, bold), vec!["i"]);
    assert!(
        document
            .node(child(&document, bold, "i"))
            .unwrap()
            .children()
            .is_empty()
    );
}

#[test]
fn reconstructs_formatting_after_a_block_closes_the_paragraph() {
    let document = parse_document("<p><b class=note>x</p><p>y");
    let body = body(&document);
    let paragraphs = element_children(&document, body);
    assert_eq!(names(&document, body), vec!["p", "p"]);

    let first = child(&document, paragraphs[0], "b");
    assert_eq!(document.text_content(first).as_deref(), Some("x"));
    assert_eq!(document.attribute(first, "class"), Some("note"));

    let second = child(&document, paragraphs[1], "b");
    assert_eq!(document.text_content(second).as_deref(), Some("y"));
    assert_eq!(document.attribute(second, "class"), Some("note"));
    assert_ne!(first, second, "reconstruction creates a new element");
}

#[test]
fn formatting_element_spanning_a_block_splits_the_block() {
    let document = parse_document("<b>one<div>two</b>three</div>");
    let body = body(&document);
    assert_eq!(names(&document, body), vec!["b", "div"]);

    let first = child(&document, body, "b");
    assert_eq!(document.text_content(first).as_deref(), Some("one"));
    assert!(document.node(first).unwrap().children().len() == 1);

    let div = child(&document, body, "div");
    assert_eq!(names(&document, div), vec!["b"]);
    let copied = child(&document, div, "b");
    assert_eq!(document.text_content(copied).as_deref(), Some("two"));
    assert_eq!(document.text_content(div).as_deref(), Some("twothree"));
    assert_eq!(document.text_content(body).as_deref(), Some("onetwothree"));
}

#[test]
fn formatting_element_across_two_blocks() {
    let document = parse_document("<b>1<div>2</div><div>3</b>4");
    let body = body(&document);
    // The first block stays inside the formatting element, because the second
    // block is the furthest block when the end tag arrives.
    assert_eq!(names(&document, body), vec!["b", "div"]);
    assert_eq!(document.text_content(body).as_deref(), Some("1234"));

    let blocks = element_children(&document, body);
    assert_eq!(document.text_content(blocks[0]).as_deref(), Some("12"));
    assert_eq!(names(&document, blocks[0]), vec!["div"]);
    assert_eq!(document.text_content(blocks[1]).as_deref(), Some("34"));
    let copied = child(&document, blocks[1], "b");
    assert_eq!(document.text_content(copied).as_deref(), Some("3"));
}

#[test]
fn formatting_element_across_a_paragraph() {
    let document = parse_document("<b>1<p>2</b>3");
    let body = body(&document);
    assert_eq!(names(&document, body), vec!["b", "p"]);
    let paragraph = child(&document, body, "p");
    assert_eq!(names(&document, paragraph), vec!["b"]);
    assert_eq!(document.text_content(paragraph).as_deref(), Some("23"));
    assert_eq!(document.text_content(body).as_deref(), Some("123"));
}

#[test]
fn formatting_clone_keeps_attributes() {
    let document = parse_document("<b id=keep class=note>x<div>y</b>");
    let body = body(&document);
    let div = child(&document, body, "div");
    let copied = child(&document, div, "b");
    assert_eq!(document.attribute(copied, "id"), Some("keep"));
    assert_eq!(document.attribute(copied, "class"), Some("note"));
    assert_eq!(document.text_content(copied).as_deref(), Some("y"));
}

#[test]
fn empty_block_between_formatting_and_its_end_tag() {
    let document = parse_document("<b><div></b></div>");
    let body = body(&document);
    assert_eq!(names(&document, body), vec!["b", "div"]);
    let first = child(&document, body, "b");
    assert!(document.node(first).unwrap().children().is_empty());
    let div = child(&document, body, "div");
    assert_eq!(names(&document, div), vec!["b"]);
    assert!(
        document
            .node(child(&document, div, "b"))
            .unwrap()
            .children()
            .is_empty()
    );
}

#[test]
fn nested_formatting_with_a_block_recovers() {
    let document = parse_document("<b><i>x<div>y</b>z</i>");
    let body = body(&document);
    assert_eq!(names(&document, body), vec!["b", "i", "div"]);
    assert_eq!(document.text_content(body).as_deref(), Some("xyz"));

    let div = child(&document, body, "div");
    assert_eq!(names(&document, div), vec!["i"]);
    assert_eq!(document.text_content(div).as_deref(), Some("yz"));
    let italic = child(&document, div, "i");
    assert_eq!(names(&document, italic), vec!["b"]);
    assert_eq!(
        document
            .text_content(child(&document, italic, "b"))
            .as_deref(),
        Some("y")
    );
}

#[test]
fn a_second_anchor_closes_the_first() {
    let document = parse_document("<a href=one>1<a href=two>2");
    let body = body(&document);
    let anchors = element_children(&document, body);
    assert_eq!(anchors.len(), 2);
    assert_eq!(document.attribute(anchors[0], "href"), Some("one"));
    assert_eq!(document.attribute(anchors[1], "href"), Some("two"));
    assert_eq!(document.text_content(anchors[0]).as_deref(), Some("1"));
    assert_eq!(document.node(anchors[1]).unwrap().parent(), Some(body));
}

#[test]
fn nested_nobr_closes_the_outer_one() {
    let document = parse_document("<nobr>1<nobr>2");
    let body = body(&document);
    let elements = element_children(&document, body);
    assert_eq!(names(&document, body), vec!["nobr", "nobr"]);
    assert_eq!(document.text_content(elements[0]).as_deref(), Some("1"));
    assert_eq!(document.text_content(elements[1]).as_deref(), Some("2"));
}

#[test]
fn misnested_markup_never_panics() {
    let inputs = [
        "<b>",
        "</b>",
        "<b></b></b>",
        "<b><b><b><b><b>x</b></b></b></b></b>",
        "<b><div><p></b></p>",
        "<i><b><div><span></i></b></div>",
        "<a><div><a>x",
        "<b><table></b>",
        "<b><marquee></b>",
        "<nobr><div><nobr>x",
        "<b><div><div><div><div>x</b>y",
    ];
    for input in inputs {
        let document = parse_document(input);
        assert_eq!(
            document.element_name(child(&document, document.root(), "html")),
            Some("html"),
            "input should still produce an html element: {input}"
        );
    }
}

#[test]
fn repeated_html_and_body_start_tags_keep_the_first_attribute_value() {
    let document =
        parse_document("<!DOCTYPE html><html xml:lang=bar lang=en><html xml:lang=foo dir=rtl>");
    let html = child(&document, document.root(), "html");
    assert_eq!(document.attribute(html, "xml:lang"), Some("bar"));
    assert_eq!(document.attribute(html, "lang"), Some("en"));
    assert_eq!(document.attribute(html, "dir"), Some("rtl"));
    assert_eq!(names(&document, html), vec!["head", "body"]);

    let document = parse_document("<body class=one><body class=two id=x>");
    let body = body(&document);
    assert_eq!(document.attribute(body, "class"), Some("one"));
    assert_eq!(document.attribute(body, "id"), Some("x"));
}

#[test]
fn search_start_tag_closes_an_open_paragraph() {
    let document = parse_document("<p>foo<search>bar<p>baz");
    let body = body(&document);
    assert_eq!(names(&document, body), vec!["p", "search"]);
    let search = child(&document, body, "search");
    assert_eq!(names(&document, search), vec!["p"]);
    assert_eq!(document.text_content(search).as_deref(), Some("barbaz"));
}

#[test]
fn search_start_tag_keeps_a_paragraph_in_button_scope() {
    let document = parse_document("<p><button><search>");
    let body = body(&document);
    let paragraph = child(&document, body, "p");
    let button = child(&document, paragraph, "button");
    assert_eq!(names(&document, button), vec!["search"]);
}

#[test]
fn drops_nul_characters_from_body_text() {
    let document = parse_document("<html>a\0a");
    assert_eq!(
        document.text_content(body(&document)).as_deref(),
        Some("aa")
    );
}

#[test]
fn a_frameset_replaces_the_body_when_no_content_came_before() {
    let document = parse_document("<html>\0<frameset></frameset>");
    let html = child(&document, document.root(), "html");
    assert_eq!(names(&document, html), vec!["head", "frameset"]);
}

#[test]
fn content_before_a_frameset_keeps_the_body() {
    let document = parse_document("<html>a<frameset></frameset>");
    let html = child(&document, document.root(), "html");
    assert_eq!(names(&document, html), vec!["head", "body"]);
    assert_eq!(document.text_content(body(&document)).as_deref(), Some("a"));
}

#[test]
fn plaintext_keeps_the_rest_as_text_and_replaces_a_nul() {
    let document = parse_document("<plaintext>\0x<p>");
    let plaintext = child(&document, body(&document), "plaintext");
    assert_eq!(
        document.text_content(plaintext).as_deref(),
        Some("\u{fffd}x<p>")
    );
}

#[test]
fn block_start_tags_close_an_open_paragraph() {
    for name in [
        "center",
        "details",
        "dialog",
        "dir",
        "figcaption",
        "figure",
        "listing",
        "menu",
        "summary",
    ] {
        let input = format!("<p>foo<{name}>bar<p>baz");
        let document = parse_document(&input);
        let body = body(&document);
        assert_eq!(names(&document, body), vec!["p", name], "{name}");
        assert_eq!(
            names(&document, child(&document, body, name)),
            vec!["p"],
            "{name}"
        );
    }
}

#[test]
fn ruby_text_start_tags_close_the_previous_ruby_text() {
    let document = parse_document("<ruby>a<rt>b<rt>c</ruby>");
    let ruby = child(&document, body(&document), "ruby");
    assert_eq!(names(&document, ruby), vec!["rt", "rt"]);

    let document = parse_document("<ruby>a<rtc>b<rt>c</ruby>");
    let ruby = child(&document, body(&document), "ruby");
    assert_eq!(names(&document, child(&document, ruby, "rtc")), vec!["rt"]);
}

#[test]
fn a_quirks_doctype_keeps_a_table_inside_a_paragraph() {
    let document = parse_document("<!DOCTYPE html PUBLIC \"html\"><p><table>");
    let paragraph = child(&document, body(&document), "p");
    assert_eq!(names(&document, paragraph), vec!["table"]);
}

#[test]
fn duplicate_attributes_keep_the_first_value() {
    let document = parse_document("<p id=first ID=second>x");
    let body = child(&document, child(&document, document.root(), "html"), "body");
    let paragraph = child(&document, body, "p");
    assert_eq!(document.attribute(paragraph, "id"), Some("first"));
}

#[test]
fn a_select_keeps_its_option_and_optgroup_structure() {
    let document = parse_document("<select><option>a<option>b<optgroup><option>c");
    let select = child(&document, body(&document), "select");
    assert_eq!(
        names(&document, select),
        vec!["option", "option", "optgroup"]
    );
    assert_eq!(
        names(&document, child(&document, select, "optgroup")),
        vec!["option"]
    );
}

#[test]
fn an_hr_closes_the_open_option_and_optgroup() {
    let document = parse_document("<select><optgroup><option>a<hr>");
    let select = child(&document, body(&document), "select");
    assert_eq!(names(&document, select), vec!["optgroup", "hr"]);
}

#[test]
fn a_select_start_tag_closes_the_open_select() {
    let document = parse_document("<select><button>x<select>");
    let body = body(&document);
    assert_eq!(names(&document, body), vec!["select"]);
    assert_eq!(
        names(&document, child(&document, body, "select")),
        vec!["button"]
    );
}

#[test]
fn an_input_closes_the_open_select() {
    let document = parse_document("<select><input>");
    let body = body(&document);
    assert_eq!(names(&document, body), vec!["select", "input"]);
    assert!(names(&document, child(&document, body, "select")).is_empty());
}

#[test]
fn a_special_element_keeps_the_select_open_at_an_end_tag() {
    let document = parse_document("<select><button>x</select>y");
    let select = child(&document, body(&document), "select");
    assert_eq!(names(&document, select), vec!["button"]);
    assert_eq!(
        document
            .text_content(child(&document, select, "button"))
            .as_deref(),
        Some("xy")
    );
}

#[test]
fn a_table_cell_closes_the_open_select() {
    let document = parse_document("<table><tr><td><select><td>a");
    let table = child(&document, body(&document), "table");
    let row = child(&document, child(&document, table, "tbody"), "tr");
    assert_eq!(names(&document, row), vec!["td", "td"]);
}

#[test]
fn a_table_part_start_tag_is_dropped_in_a_select() {
    let document = parse_document("<select><tr><td>");
    let body = body(&document);
    assert_eq!(names(&document, body), vec!["select"]);
    assert!(names(&document, child(&document, body, "select")).is_empty());
}

#[test]
fn other_content_stays_inside_the_select() {
    let document = parse_document("<select><div>x</div></select>");
    let select = child(&document, body(&document), "select");
    assert_eq!(names(&document, select), vec!["div"]);
    assert_eq!(document.text_content(select).as_deref(), Some("x"));
}

/// The text run that a table fosters keeps its own leading whitespace.
///
/// The tokenizer produces one text token per run of characters, so the
/// whitespace before `x` belongs to the same run and moves out of the table
/// with it. The table itself stays empty.
#[test]
fn fostered_text_keeps_its_leading_whitespace() {
    let document = parse_document("<!doctype html><table> x</table>");
    let body = body(&document);
    let children = document.node(body).unwrap().children().to_vec();
    assert_eq!(children.len(), 2);
    assert_eq!(
        document.node(children[0]).unwrap().data().as_text(),
        Some(" x")
    );
    assert_eq!(document.element_name(children[1]), Some("table"));
    assert!(document.node(children[1]).unwrap().children().is_empty());
}

/// Two fostered text runs keep their order, and they join one text node.
#[test]
fn fostered_text_runs_keep_their_order() {
    let document = parse_document("A<table><tr> B</tr> B</table>");
    let body = body(&document);
    let children = document.node(body).unwrap().children().to_vec();
    assert_eq!(
        document.node(children[0]).unwrap().data().as_text(),
        Some("A B B")
    );
}

/// Text that is only whitespace stays in the table, before its comment.
#[test]
fn whitespace_text_stays_in_the_table() {
    let document = parse_document("<!doctype html><table>  <!--foo-->");
    let table = child(&document, body(&document), "table");
    let children = document.node(table).unwrap().children().to_vec();
    assert_eq!(
        document.node(children[0]).unwrap().data().as_text(),
        Some("  ")
    );
}
