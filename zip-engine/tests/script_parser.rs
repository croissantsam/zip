//! `DOMParser`: an HTML document from a string, and the XML types it cannot
//! parse.

use zip_engine::{Page, ViewportSize};

fn page(html: &str) -> Page {
    Page::from_html(html, ViewportSize::default())
}

fn eval(html: &str, script: &str) -> String {
    let mut page = page(html);
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(script)
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    output
}

#[test]
fn dom_parser_needs_the_new_keyword() {
    let output = eval(
        "<div id=root></div>",
        r#"
        var threw = "";
        try { DOMParser(); } catch (error) { threw = error.name; }
        [threw, new DOMParser() instanceof DOMParser,
         Object.prototype.toString.call(new DOMParser())].join(",")
        "#,
    );
    assert_eq!(output, "TypeError,true,[object DOMParser]");
}

#[test]
fn parse_from_string_builds_an_html_document() {
    let output = eval(
        "<div id=root></div>",
        r#"
        var doc = new DOMParser().parseFromString("<!doctype html><p id=p>hi</p>", "text/html");
        [
          doc instanceof Document,
          doc.contentType,
          doc.documentElement.localName,
          doc.getElementById("p").textContent,
          doc.doctype === null ? "none" : doc.doctype.nodeName,
          doc !== document
        ].join(",")
        "#,
    );
    assert_eq!(output, "true,text/html,html,hi,html,true");
}

#[test]
fn a_parsed_document_keeps_its_attributes_comments_and_text() {
    let output = eval(
        "<div id=root></div>",
        r#"
        var doc = new DOMParser().parseFromString(
          "<div class=a data-x='1'><!--note-->text<span>s</span></div>", "text/html");
        var div = doc.body.firstChild;
        [
          div.getAttribute("class"),
          div.getAttribute("data-x"),
          div.firstChild.nodeType,
          div.firstChild.data,
          div.lastChild.localName
        ].join(",")
        "#,
    );
    assert_eq!(output, "a,1,8,note,span");
}

#[test]
fn the_parsed_document_does_not_touch_the_page() {
    let output = eval(
        "<p id=page>page</p>",
        r#"
        var doc = new DOMParser().parseFromString("<p id=page>other</p>", "text/html");
        doc.getElementById("page").textContent = "changed";
        [document.getElementById("page").textContent, doc.getElementById("page").textContent,
         document.body.childNodes.length].join(",")
        "#,
    );
    assert_eq!(output, "page,changed,1");
}

#[test]
fn an_xml_type_reports_that_no_parser_exists() {
    let output = eval(
        "<div id=root></div>",
        r#"
        var doc = new DOMParser().parseFromString("<root><a/></root>", "application/xml");
        [
          doc.contentType,
          doc.documentElement === null ? "none" : doc.documentElement.localName,
          doc.getElementsByTagName("parsererror").length
        ].join(",")
        "#,
    );
    assert_eq!(output, "application/xml,parsererror,1");
}
