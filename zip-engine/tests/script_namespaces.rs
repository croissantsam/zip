//! Public namespace tests: `createElementNS`, the namespace accessors and the
//! namespace lookup methods.

use zip_engine::{Page, ViewportSize};

fn page(html: &str) -> Page {
    Page::from_html(html, ViewportSize::default())
}

fn run(page: &mut Page, source: &str) -> String {
    page.run_script(source)
        .expect("script runs")
        .completion
        .expect("a completion")
}

#[test]
fn a_namespaced_element_keeps_its_namespace_prefix_and_local_name() {
    let mut page = page("<div id=host></div>");
    let output = run(
        &mut page,
        r#"
        var made = document.createElementNS("urn:x", "p:a");
        var plain = document.createElement("Div");
        var values = [
          made.namespaceURI, made.prefix, made.localName, made.tagName,
          made.nodeName, plain.namespaceURI, plain.prefix, plain.localName,
          plain.tagName
        ];
        JSON.stringify(values)
        "#,
    );
    assert_eq!(
        output,
        r#"["urn:x","p","a","p:a","p:a","http://www.w3.org/1999/xhtml",null,"div","DIV"]"#
    );
}

#[test]
fn the_html_namespace_uppercases_the_qualified_name_and_an_empty_one_is_null() {
    let mut page = page("<div id=host></div>");
    let output = run(
        &mut page,
        r#"
        var html = "http://www.w3.org/1999/xhtml";
        var prefixed = document.createElementNS(html, "html:span");
        var svg = document.createElementNS("http://www.w3.org/2000/svg", "foreignObject");
        var empty = document.createElementNS("", "foo");
        var missing = document.createElementNS(null, "bar");
        JSON.stringify([
          prefixed.localName, prefixed.prefix, prefixed.tagName,
          svg.namespaceURI, svg.localName, svg.tagName,
          empty.namespaceURI, missing.namespaceURI
        ])
        "#,
    );
    assert_eq!(
        output,
        r#"["span","html","HTML:SPAN","http://www.w3.org/2000/svg","foreignObject","foreignObject",null,null]"#
    );
}

#[test]
fn create_element_ns_checks_the_name_and_the_namespace() {
    let mut page = page("<div id=host></div>");
    let output = run(
        &mut page,
        r#"
        function name(make) {
          try { return make(); } catch (error) { return error.name; }
        }
        [
          name(function () { document.createElementNS("", "f:oo"); }),
          name(function () { document.createElementNS("urn:x", ""); }),
          name(function () { document.createElementNS("urn:x", "1foo"); }),
          name(function () { document.createElementNS("urn:x", ":foo"); }),
          name(function () { document.createElementNS(null, "xml:foo"); }),
          name(function () { document.createElementNS("urn:x", "xml:foo"); }),
          name(function () { return document.createElementNS("urn:x", "f:o:o").localName; }),
          name(function () { document.createElement("fo o"); }),
          name(function () { return document.createElement("f:o").localName; })
        ].join(",")
        "#,
    );
    assert_eq!(
        output,
        "NamespaceError,InvalidCharacterError,InvalidCharacterError,\
InvalidCharacterError,NamespaceError,NamespaceError,o:o,InvalidCharacterError,f:o"
    );
}

#[test]
fn attributes_carry_their_namespace_and_local_name() {
    let mut page = page("<div id=host></div>");
    let output = run(
        &mut page,
        r#"
        var element = document.createElement("div");
        element.setAttribute("plain", "one");
        element.setAttributeNS("urn:x", "x:href", "two");
        var before = [
          element.getAttributeNS("urn:x", "href"),
          element.getAttributeNS("", "plain"),
          element.getAttributeNS("urn:x", "plain"),
          element.hasAttributeNS("urn:x", "href"),
          element.getAttribute("x:href")
        ];
        element.removeAttributeNS("urn:x", "href");
        var after = [
          element.hasAttributeNS("urn:x", "href"),
          element.getAttributeNS("urn:x", "href")
        ];
        JSON.stringify(before.concat(after))
        "#,
    );
    assert_eq!(output, r#"["two","one",null,true,"two",false,null]"#);
}

#[test]
fn namespace_lookup_walks_the_tree_and_reads_xmlns_attributes() {
    let mut page = page("<div id=host></div>");
    let output = run(
        &mut page,
        r#"
        var XMLNS = "http://www.w3.org/2000/xmlns/";
        var XML = "http://www.w3.org/XML/1998/namespace";
        var fragment = document.createDocumentFragment();
        var element = document.createElementNS("urn:x", "p:a");
        element.setAttributeNS(XMLNS, "xmlns", "urn:default");
        element.setAttributeNS(XMLNS, "xmlns:bar", "urn:bar");
        var text = document.createTextNode("text");
        element.appendChild(text);
        [
          fragment.lookupNamespaceURI(null),
          fragment.isDefaultNamespace(null),
          element.lookupNamespaceURI("p"),
          element.lookupNamespaceURI("bar"),
          element.lookupNamespaceURI("xml"),
          element.lookupNamespaceURI(null),
          element.isDefaultNamespace("urn:default"),
          element.isDefaultNamespace("urn:x"),
          text.lookupNamespaceURI("bar"),
          text.lookupNamespaceURI("xmlns"),
          document.lookupNamespaceURI(null),
          element.firstChild.parentNode.lookupNamespaceURI("bar")
        ].join(",")
        "#,
    );
    assert_eq!(
        output,
        ",true,urn:x,urn:bar,http://www.w3.org/XML/1998/namespace,urn:default,true,false,urn:bar,http://www.w3.org/2000/xmlns/,http://www.w3.org/1999/xhtml,urn:bar"
    );
}

#[test]
fn namespace_lookup_prefix_finds_the_declaration() {
    let mut page = page("<div id=host></div>");
    let output = run(
        &mut page,
        r#"
        var XMLNS = "http://www.w3.org/2000/xmlns/";
        var element = document.createElement("div");
        element.setAttributeNS(XMLNS, "xmlns:bar", "urn:bar");
        [
          element.lookupPrefix("urn:bar"),
          element.lookupPrefix("urn:missing"),
          element.lookupPrefix(null)
        ].join(",")
        "#,
    );
    assert_eq!(output, "bar,,");
}
