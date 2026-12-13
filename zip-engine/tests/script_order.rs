//! `Node.compareDocumentPosition` and `Node.isEqualNode` tests.

use zip_engine::{Page, ViewportSize};

fn page(html: &str) -> Page {
    Page::from_html(html, ViewportSize::default())
}

/// Runs one script and returns its completion text.
fn run(page: &mut Page, source: &str) -> String {
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(source)
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    output
}

#[test]
fn compare_document_position_orders_ancestors_and_siblings() {
    let mut page = page("<div id=root><p id=a></p><p id=b><span id=c></span></p></div>");
    let output = run(
        &mut page,
        r#"
        var root = document.getElementById("root");
        var a = document.getElementById("a");
        var b = document.getElementById("b");
        var c = document.getElementById("c");
        [
          a.compareDocumentPosition(a),
          a.compareDocumentPosition(b),
          b.compareDocumentPosition(a),
          root.compareDocumentPosition(a),
          a.compareDocumentPosition(root),
          b.compareDocumentPosition(c),
          c.compareDocumentPosition(a),
          Node.DOCUMENT_POSITION_PRECEDING + Node.DOCUMENT_POSITION_CONTAINS,
          Node.DOCUMENT_POSITION_FOLLOWING + Node.DOCUMENT_POSITION_CONTAINED_BY
        ].join(",")
        "#,
    );
    assert_eq!(output, "0,4,2,20,10,20,2,10,20");
}

#[test]
fn compare_document_position_reports_disconnected_nodes_consistently() {
    let mut page = page("<body><p id=one></p></body>");
    let output = run(
        &mut page,
        r#"
        var detached = document.createElement("div");
        var other = new Document().createElement("span");
        var mine = document.getElementById("one");
        var disconnected = Node.DOCUMENT_POSITION_DISCONNECTED +
          Node.DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC;
        var first = mine.compareDocumentPosition(detached);
        var second = detached.compareDocumentPosition(mine);
        var third = detached.compareDocumentPosition(other);
        [
          (first & disconnected) === disconnected,
          (second & disconnected) === disconnected,
          first === second,
          (first | second) === (disconnected | Node.DOCUMENT_POSITION_PRECEDING |
            Node.DOCUMENT_POSITION_FOLLOWING),
          (third & disconnected) === disconnected,
          detached.compareDocumentPosition(detached)
        ].join(",")
        "#,
    );
    assert_eq!(output, "true,true,false,true,true,0");
}

#[test]
fn is_equal_node_compares_structure_and_attributes() {
    let mut page = page("<body></body>");
    let output = run(
        &mut page,
        r#"
        var a = document.createElement("div");
        a.setAttribute("x", "1");
        var b = document.createElement("div");
        b.setAttribute("x", "1");
        var c = document.createElement("div");
        c.setAttribute("x", "2");
        var d = document.createElement("div");
        d.setAttribute("x", "1");
        d.appendChild(document.createTextNode("t"));
        var e = document.createElement("div");
        e.setAttribute("x", "1");
        e.appendChild(document.createTextNode("t"));
        [
          a.isEqualNode(b),
          a.isEqualNode(c),
          a.isEqualNode(d),
          d.isEqualNode(e),
          a.isEqualNode(a),
          a.isEqualNode(null),
          document.createTextNode("a").isEqualNode(document.createTextNode("a")),
          document.createComment("a").isEqualNode(document.createComment("b"))
        ].join(",")
        "#,
    );
    assert_eq!(output, "true,false,false,true,true,false,true,false");
}

#[test]
fn is_equal_node_walks_a_deep_tree() {
    let mut page = page("<body></body>");
    let output = run(
        &mut page,
        r#"
        var one = document.createElement("div");
        var two = document.createElement("div");
        var left = one;
        var right = two;
        for (var step = 0; step < 300; step++) {
          var a = document.createElement("div");
          var b = document.createElement("div");
          left.appendChild(a);
          right.appendChild(b);
          left = a;
          right = b;
        }
        [
          one.isEqualNode(two),
          left.parentNode === one.firstChild
        ].join(",")
        "#,
    );
    assert_eq!(output, "true,false");
}

#[test]
fn is_equal_node_compares_doctypes() {
    let mut page = page("<body></body>");
    let output = run(
        &mut page,
        r#"
        var one = document.implementation.createDocumentType("name", "pub", "sys");
        var two = document.implementation.createDocumentType("name", "pub", "sys");
        var name = document.implementation.createDocumentType("other", "pub", "sys");
        var pub = document.implementation.createDocumentType("name", "pub2", "sys");
        var sys = document.implementation.createDocumentType("name", "pub", "sys2");
        [
          one.isEqualNode(two),
          one.isEqualNode(name),
          one.isEqualNode(pub),
          one.isEqualNode(sys)
        ].join(",")
        "#,
    );
    assert_eq!(output, "true,false,false,false");
}
