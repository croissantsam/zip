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
              doc.head.firstChild.localName,
              doc.head.firstChild.textContent,
              doc.contentType,
              doc === document,
              doc.compatMode,
              doc.characterSet,
              doc.charset,
              doc.inputEncoding,
              doc.URL,
              doc.documentURI,
              doc.location === null
            ].join(",")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(
        output,
        "true,2,html,html,head,body,title,,text/html,false,CSS1Compat,UTF-8,UTF-8,UTF-8,about:blank,about:blank,true"
    );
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

#[test]
fn create_document_ignores_a_null_root_name() {
    let mut page = page("<div id=root></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var nulls = document.implementation.createDocument(null, null, null);
            var empty = document.implementation.createDocument("", "", null);
            var spaced = document.implementation.createDocument("http://example.com/", null);
            [
              nulls.documentElement === null,
              nulls.childNodes.length,
              nulls.contentType,
              Object.getPrototypeOf(nulls) === XMLDocument.prototype,
              empty.documentElement === null,
              spaced.documentElement === null,
              nulls.nodeName
            ].join(",")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(output, "true,0,application/xml,true,true,true,#document");
}

#[test]
fn create_document_takes_the_doctype_it_is_given() {
    let mut page = page("<div id=root></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var doctype = document.implementation.createDocumentType("html", "p", "s");
            var doc = document.implementation.createDocument(null, null, doctype);
            var first = [
              doc.doctype === doctype,
              doctype.parentNode === doc,
              doc.childNodes.length,
              doc.doctype.name,
              doc.doctype.publicId,
              doc.doctype.systemId
            ].join(",");
            var again = document.implementation.createDocument(null, null, doctype);
            [
              first,
              again.doctype === doctype,
              doctype.parentNode === again,
              doc.childNodes.length,
              again.childNodes.length
            ].join(",")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(output, "true,true,1,html,p,s,true,true,0,1");
}

#[test]
fn create_document_type_accepts_an_empty_name() {
    let mut page = page("<div id=root></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var names = ["", "1foo", ":foo", "foo:", "f:oo"];
            var accepted = [];
            for (var index = 0; index < names.length; index++) {
              accepted.push(document.implementation.createDocumentType(names[index], "pb", "sy").name);
            }
            var thrown = [];
            var bad = ["foo>", "edi:a ", "foo bar"];
            for (var index = 0; index < bad.length; index++) {
              try {
                document.implementation.createDocumentType(bad[index], "", "");
                thrown.push("none");
              } catch (error) {
                thrown.push(error.name);
              }
            }
            [accepted.join("|"), thrown.join(",")].join(",")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(
        output,
        "|1foo|:foo|foo:|f:oo,InvalidCharacterError,InvalidCharacterError,InvalidCharacterError"
    );
}

#[test]
fn a_detached_doctype_reports_the_document_that_made_it() {
    let mut page = page("<div id=root></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var other = document.implementation.createHTMLDocument("");
            var doctype = other.implementation.createDocumentType("html", "", "");
            var fromOther = other.createElement("p");
            var fromPage = document.createElement("p");
            [
              doctype.ownerDocument === other,
              doctype.nodeType,
              fromOther.ownerDocument === other,
              fromPage.ownerDocument === document,
              fromOther.firstChild === null
            ].join(",")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(output, "true,10,true,true,true");
}

#[test]
fn the_doctype_interface_names_its_parts() {
    let mut page = page("<!DOCTYPE html PUBLIC \"STAFF\" \"staffNS.dtd\"><div id=root></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var doctype = document.doctype;
            var made = document.implementation.createDocumentType("x", "a", "b");
            var threw = "";
            try { new DocumentType(); } catch (error) { threw = error.name; }
            [
              doctype instanceof DocumentType,
              doctype instanceof Node,
              doctype.name,
              doctype.publicId,
              doctype.systemId,
              Object.prototype.toString.call(doctype),
              made.name,
              made.publicId,
              made.systemId,
              threw
            ].join(",")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(
        output,
        "true,true,html,STAFF,staffNS.dtd,[object DocumentType],x,a,b,TypeError"
    );
}

#[test]
fn import_node_copies_without_moving_the_source() {
    let mut page = page("<body><p id=one>text</p></body>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var source = document.getElementById("one");
            source.setAttribute("data-x", "1");
            var shallow = document.importNode(source);
            var deep = document.importNode(source, true);
            var threw = "";
            try { document.importNode(document); } catch (error) { threw = error.name; }
            var noNode = "";
            try { document.importNode(null); } catch (error) { noNode = error.name; }
            [
              shallow !== source,
              shallow.nodeName,
              shallow.getAttribute("data-x"),
              shallow.firstChild === null,
              deep.firstChild.data,
              deep.ownerDocument === document,
              source.parentNode === document.body,
              source.firstChild.data,
              threw,
              noNode
            ].join(",")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(
        output,
        "true,P,1,true,text,true,true,text,NotSupportedError,TypeError"
    );
}

#[test]
fn import_node_copies_a_doctype_and_a_processing_instruction() {
    let mut page = page("<div id=root></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var doctype = document.implementation.createDocumentType("html", "p", "s");
            var copiedType = document.importNode(doctype, true);
            var instruction = document.implementation.createDocument("", "").createProcessingInstruction("target", 'a="b"');
            var copiedInstruction = document.importNode(instruction, true);
            [
              copiedType !== doctype,
              copiedType.name,
              copiedType.publicId,
              copiedType.systemId,
              copiedType.parentNode === null,
              copiedInstruction.target,
              copiedInstruction.data
            ].join(",")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(output, "true,html,p,s,true,target,a=\"b\"");
}

#[test]
fn create_document_with_a_root_name_builds_the_root() {
    let mut page = page("<div id=root></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var foo = document.implementation.createDocument(null, "foo", null);
            var svg = document.implementation.createDocument(null, "svg", null);
            var html = document.implementation.createDocument(
              "http://www.w3.org/1999/xhtml", "html", null);
            [
              foo.documentElement.localName,
              String(foo.documentElement.namespaceURI),
              foo.documentElement.ownerDocument === foo,
              svg.documentElement.localName,
              html.documentElement.namespaceURI,
              Object.getPrototypeOf(foo) === XMLDocument.prototype
            ].join(",")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(
        output,
        "foo,null,true,svg,http://www.w3.org/1999/xhtml,true"
    );
}

#[test]
fn create_document_reports_its_view_and_content_type() {
    let mut page = page("<div id=root></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var xml = document.implementation.createDocument(null, null, null);
            var xhtml = document.implementation.createDocument(
              "http://www.w3.org/1999/xhtml", "html", null);
            [
              xml.defaultView === null,
              xhtml.contentType,
              xhtml.documentElement.namespaceURI,
              document.defaultView === window
            ].join(",")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(
        output,
        "true,application/xhtml+xml,http://www.w3.org/1999/xhtml,true"
    );
}

#[test]
fn a_document_clone_copies_its_children() {
    let mut page = page("<div id=root></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var doc = document.implementation.createHTMLDocument("t");
            var shallow = doc.cloneNode(false);
            var clone = doc.cloneNode(true);
            [
              shallow.childNodes.length,
              shallow.constructor === Document,
              clone !== doc,
              clone.childNodes.length,
              clone.firstChild.nodeType,
              clone.firstChild.name,
              clone.documentElement.localName,
              clone.documentElement.ownerDocument === clone,
              clone.constructor === Document,
              doc.title
            ].join(",")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(output, "0,true,true,2,10,html,html,true,true,t");
}

#[test]
fn an_xml_document_clone_keeps_its_interface_and_doctype() {
    let mut page = page("<div id=root></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var empty = document.implementation.createDocument("namespace", "", null);
            var clone = empty.cloneNode(true);
            var doctype = document.implementation.createDocumentType("name", "p", "s");
            var withDoctype = document.implementation.createDocument("namespace", "", doctype);
            var doctypeClone = withDoctype.cloneNode(true);
            [
              clone.constructor === XMLDocument,
              clone.childNodes.length,
              doctypeClone.childNodes.length,
              doctypeClone.firstChild.nodeType,
              doctypeClone.firstChild.name,
              doctypeClone.firstChild.publicId,
              doctypeClone.firstChild.systemId,
              doctypeClone.doctype === doctypeClone.firstChild
            ].join(",")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(output, "true,0,1,10,name,p,s,true");
}
