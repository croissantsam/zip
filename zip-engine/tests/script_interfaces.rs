//! The HTML element interface objects.

use zip_engine::{Page, ViewportSize};

fn page(html: &str) -> Page {
    Page::from_html(html, ViewportSize::default())
}

#[test]
fn created_elements_get_the_interface_of_their_local_name() {
    let mut page = page("<div id=host></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var span = document.createElement("span");
            var div = document.createElement("div");
            var p = document.createElement("p");
            var unknown = document.createElement("zip-unknown");
            [
              span instanceof HTMLElement,
              span instanceof HTMLSpanElement,
              span instanceof HTMLDivElement,
              span instanceof Node,
              span instanceof Element,
              div instanceof HTMLDivElement,
              p instanceof HTMLParagraphElement,
              unknown instanceof HTMLUnknownElement,
              unknown instanceof HTMLElement,
              Object.getPrototypeOf(HTMLSpanElement.prototype) === HTMLElement.prototype,
              Object.getPrototypeOf(HTMLElement.prototype) === Element.prototype,
              span.constructor.name,
              Object.prototype.toString.call(span)
            ].join(",")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(
        output,
        "true,true,false,true,true,true,true,true,true,true,true,HTMLSpanElement,[object HTMLSpanElement]"
    );
}

#[test]
fn the_namespace_decides_the_interface() {
    let mut page = page("<div id=host></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var HTMLNS = "http://www.w3.org/1999/xhtml";
            var prefixed = document.createElementNS(HTMLNS, "html:span");
            var upper = document.createElementNS(HTMLNS, "SPAN");
            var foreign = document.createElementNS("test", "span");
            var none = document.createElementNS(null, "span");
            [
              prefixed instanceof HTMLSpanElement,
              prefixed.prefix,
              upper instanceof HTMLSpanElement,
              upper instanceof HTMLUnknownElement,
              foreign instanceof HTMLElement,
              foreign instanceof Element,
              none instanceof HTMLElement,
              none instanceof Element
            ].join(",")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(output, "true,html,false,true,false,true,false,true");
}

#[test]
fn one_wrapper_keeps_the_prototype_it_gained() {
    let mut page = page("<div id=host><span id=child></span></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var host = document.getElementById("host");
            var child = document.getElementById("child");
            host.appendChild(child);
            var made = document.createElement("span");
            host.appendChild(made);
            var first = host.firstElementChild;
            [
              first instanceof HTMLSpanElement,
              made === host.lastElementChild,
              host.lastElementChild instanceof HTMLSpanElement,
              document.createElement("span") === document.createElement("span")
            ].join(",")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(output, "false,true,true,false");
}

#[test]
fn the_interface_constructors_are_not_callable() {
    let mut page = page("<div id=host></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var names = [];
            try { new HTMLElement(); } catch (error) { names.push(error.name); }
            try { new HTMLSpanElement(); } catch (error) { names.push(error.name); }
            var span = document.createElement("span");
            span.localName
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(output, "span");
}
