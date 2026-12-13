//! The second document store: `new Document()`, `createHTMLDocument` and
//! `createDocument`, and the node ownership they imply.

use zip_engine::{Page, ViewportSize};

fn page(html: &str) -> Page {
    Page::from_html(html, ViewportSize::default())
}

#[test]
fn new_document_is_an_empty_xml_document() {
    let mut page = page("<div id=root></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var doc = new Document();
            [
              doc instanceof Node,
              doc instanceof Document,
              Object.getPrototypeOf(doc) === Document.prototype,
              doc.firstChild === null,
              doc.childNodes.length,
              doc.contentType,
              doc.createElement("DIV").localName,
              doc.createCDATASection("x").textContent
            ].join(",")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(output, "true,true,true,true,0,application/xml,DIV,x");
}

#[test]
fn the_page_document_refuses_a_cdata_section() {
    let mut page = page("<div id=root></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            try {
              document.createCDATASection("foo");
              "no throw";
            } catch (error) {
              error.name;
            }
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(output, "NotSupportedError");
}

#[test]
fn create_html_document_has_a_doctype_a_head_and_a_body() {
    let mut page = page("<div id=root></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var doc = document.implementation.createHTMLDocument("");
            [
              doc instanceof Document,
              doc.childNodes.length,
              doc.doctype.nodeName,
              doc.documentElement.localName,
              doc.head.localName,
              doc.body.localName,
              doc.head.firstChild === null,
              doc.contentType,
              doc === document
            ].join(",")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(output, "true,2,html,html,head,body,true,text/html,false");
}

#[test]
fn create_html_document_gives_the_title_to_the_head() {
    let mut page = page("<div id=root></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var doc = document.implementation.createHTMLDocument("Hello");
            [
              doc.title,
              doc.head.firstChild.localName,
              doc.head.firstChild.textContent
            ].join(",")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(output, "Hello,title,Hello");
}

#[test]
fn create_document_makes_an_xml_document() {
    let mut page = page("<div id=root></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var empty = document.implementation.createDocument("", "");
            var named = document.implementation.createDocument("http://example.com/ns", "x:root");
            [
              empty.contentType,
              empty.documentElement === null,
              named.contentType,
              named.documentElement.localName,
              named.documentElement.prefix,
              named.documentElement.namespaceURI,
              named.documentElement.parentNode === named
            ].join(",")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(
        output,
        "application/xml,true,application/xml,root,x,http://example.com/ns,true"
    );
}

#[test]
fn a_node_from_another_document_joins_the_page() {
    let mut page = page("<body><p id=one></p></body>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var other = document.implementation.createHTMLDocument("");
            var para = other.createElement("p");
            document.body.appendChild(para);
            [
              document.body.lastChild === para,
              para.ownerDocument === document,
              document.body.ownerDocument === document,
              document.ownerDocument === null,
              other.body.ownerDocument === other
            ].join(",")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(output, "true,true,true,true,true");
}

#[test]
fn a_second_document_keeps_its_own_body_and_title() {
    let mut page = page("<title>Page</title><body><p id=one></p></body>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var other = document.implementation.createHTMLDocument("Other");
            [
              other.body === document.body,
              other.title,
              document.title,
              other.getElementById("one") === null,
              document.getElementById("one").id
            ].join(",")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(output, "false,Other,Page,true,one");
}

#[test]
fn adopt_node_takes_a_node_out_of_its_tree() {
    let mut page = page("<body><p id=one></p></body>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var other = document.implementation.createHTMLDocument("");
            var para = document.getElementById("one");
            var adopted = other.adoptNode(para);
            var detached = [
              adopted === para,
              para.parentNode === null,
              document.getElementById("one") === null
            ].join(",");
            other.body.appendChild(para);
            detached + "," + (para.ownerDocument === other);
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(output, "true,true,true,true");
}

#[test]
fn create_document_type_makes_a_detached_doctype() {
    let mut page = page("<div id=root></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var doctype = document.implementation.createDocumentType("html", "", "");
            var detached = doctype.parentNode === null;
            var xml = document.implementation.createDocument(null, null, doctype);
            [
              doctype.nodeType,
              doctype.nodeName,
              detached,
              xml.doctype === doctype,
              xml.childNodes.length,
              xml.documentElement === null,
              xml.contentType
            ].join(",")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(output, "10,html,true,true,1,true,application/xml");
}
