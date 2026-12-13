//! `HTMLCollection` and the element-children surface of `ParentNode`.

use zip_engine::{Page, ViewportSize};

fn page(html: &str) -> Page {
    Page::from_html(html, ViewportSize::default())
}

#[test]
fn element_children_are_live_and_named() {
    let mut page = page("<div id=host>text<b id=b></b><i name=n></i></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var host = document.getElementById("host");
            var children = host.children;
            var before = [children.length, host.childElementCount,
                          host.firstElementChild.id, host.lastElementChild.nodeName,
                          children instanceof HTMLCollection].join(",");
            var span = document.createElement("span");
            span.id = "added";
            host.append(span);
            var after = [children.length, children[2].id, host.lastElementChild.id].join(",");
            var removed = span.remove();
            [before, after, children.length, children.item(0).id,
             children.namedItem("b").id, String(children[5]),
             children.namedItem("none") === null].join("|")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(output, "2,2,b,I,true|3,added,added|2|b|b|undefined|true");
}

#[test]
fn collections_expose_indices_names_and_refuse_writes() {
    let mut page = page("<div id=root><span id=first></span><span name=second></span></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var spans = document.getElementsByTagName("span");
            var names = Object.getOwnPropertyNames(spans).join(",");
            var descriptor = Object.getOwnPropertyDescriptor(spans, "first");
            var before = [names, descriptor.enumerable, descriptor.configurable,
                          descriptor.writable, spans[0].id, spans.first.id,
                          spans.second.nodeName].join(",");
            var loose = "";
            spans.first = "changed";
            loose = spans.first.id;
            delete spans[0];
            var strict = "";
            try { (function () { "use strict"; spans.first = "x"; })(); }
            catch (error) { strict = error.name; }
            try { (function () { "use strict"; delete spans[0]; })(); }
            catch (error) { strict += "/" + error.name; }
            var defined = "";
            try { Object.defineProperty(spans, "first", { value: 1 }); }
            catch (error) { defined = error.name; }
            [before, loose, strict, defined, spans.length].join("|")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(
        output,
        "0,1,first,second,false,true,false,first,first,SPAN|first|TypeError/TypeError|TypeError|2"
    );
}

#[test]
fn tag_and_class_queries_are_live_collections() {
    let mut page = page("<div id=root><p class='a b' id=p1></p><p class=a id=p2></p></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var root = document.getElementById("root");
            var byClass = root.getElementsByClassName("b");
            var byTag = document.getElementsByTagName("p");
            var star = document.getElementsByTagName("*");
            var before = [byClass.length, byTag.length, star.length >= 4].join(",");
            var third = document.createElement("p");
            third.setAttribute("class", "b");
            root.append(third);
            var after = [byClass.length, byTag.length, byClass.item(1) === third].join(",");
            var none = document.getElementsByClassName("missing").length;
            var scoped = document.createElement("div");
            [before, after, none, scoped.getElementsByTagName("p").length].join("|")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(output, "1,2,true|2,3,true|0|0");
}

#[test]
fn tag_queries_match_html_names_without_case_and_other_namespaces_exactly() {
    let mut page = page("<div id=root></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var XHTML = "http://www.w3.org/1999/xhtml";
            var SVG = "http://www.w3.org/2000/svg";
            var root = document.getElementById("root");
            root.appendChild(document.createElement("div"));
            root.appendChild(document.createElementNS(XHTML, "span"));
            root.appendChild(document.createElementNS(SVG, "DIV"));
            root.appendChild(document.createElementNS(SVG, "div"));
            root.appendChild(document.createElement("a\u00c7"));
            root.appendChild(document.createElementNS("", "x"));
            [
              root.getElementsByTagName("DiV").length,
              root.getElementsByTagName("div").length,
              root.getElementsByTagName("SPAN").length,
              root.getElementsByTagNameNS(SVG, "div").length,
              root.getElementsByTagNameNS(SVG, "DIV").length,
              root.getElementsByTagNameNS(null, "div").length,
              root.getElementsByTagName("A\u00c7").length,
              root.getElementsByTagNameNS("", "*").length,
              root.getElementsByTagNameNS("*", "*").length
            ].join("|")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(output, "1|2|1|1|1|0|1|1|6");
}
