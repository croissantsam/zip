//! `Attr`, `NamedNodeMap` and the attribute methods of `Element`.

use zip_engine::{Page, ViewportSize};

fn page(html: &str) -> Page {
    Page::from_html(html, ViewportSize::default())
}

#[test]
fn elements_expose_their_attributes_as_nodes() {
    let mut page = page("<div id=host title=hello class=a></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var host = document.getElementById("host");
            var attributes = host.attributes;
            var first = attributes[0];
            var same = host.getAttributeNode("title") === host.getAttributeNode("title");
            [
              attributes.length,
              first.name,
              first.value,
              first.localName,
              String(first.prefix),
              String(first.namespaceURI),
              first.specified,
              first.ownerElement === host,
              first.nodeType,
              first.nodeName,
              same,
              host.hasAttribute("title"),
              host.hasAttribute("missing"),
              host.hasAttributes(),
              host.getAttributeNames().join(",")
            ].join("|")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(
        output,
        "3|id|host|id|null|null|true|true|2|id|true|true|false|true|id,title,class"
    );
}

#[test]
fn attribute_values_write_back_and_removal_returns_the_node() {
    let mut page = page("<div id=host></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var host = document.getElementById("host");
            host.setAttribute("a", "1");
            var attribute = host.getAttributeNode("a");
            attribute.value = "2";
            var written = host.getAttribute("a");
            attribute.nodeValue = "3";
            var viaNodeValue = host.getAttribute("a");
            var removed = host.removeAttributeNode(attribute);
            var after = [host.hasAttribute("a"), String(removed.ownerElement), removed.value];
            host.setAttribute("b", "x");
            host.removeAttribute("b");
            host.removeAttribute("b");
            [written, viaNodeValue, after.join(","), host.hasAttribute("b"),
             host.attributes.length].join("|")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(output, "2|3|false,null,3|false|1");
}

#[test]
fn toggle_attribute_follows_the_force_argument() {
    let mut page = page("<div id=host></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var host = document.getElementById("host");
            var first = host.toggleAttribute("A");
            var second = host.toggleAttribute("a");
            var forced = [host.toggleAttribute("a", true), host.getAttribute("a")];
            var cleared = [host.toggleAttribute("a", false), host.hasAttribute("a")];
            var error = "";
            try { host.toggleAttribute(""); } catch (thrown) { error = thrown.name; }
            [first, second, forced.join(","), cleared.join(","), error].join("|")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(output, "true|false|true,|false,false|InvalidCharacterError");
}

#[test]
fn named_node_map_holds_attribute_nodes() {
    let mut page = page("<div id=host a=1></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var host = document.getElementById("host");
            var map = host.attributes;
            var created = document.createAttribute("b");
            created.value = "2";
            var previous = map.setNamedItem(created);
            var named = map.getNamedItem("b");
            var byIndex = map.item(1).name;
            var names = [];
            map.forEach(function (attribute) { names.push(attribute.name); });
            var error = "";
            try { map.removeNamedItem("missing"); } catch (thrown) { error = thrown.name; }
            var removed = map.removeNamedItem("a");
            [String(previous), named === created, byIndex, names.join(","), error,
             removed.name, map.length, host.getAttribute("b")].join("|")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(output, "null|true|a|id,a,b|NotFoundError|a|2|2");
}

#[test]
fn attribute_names_lower_in_an_html_document_and_keep_their_namespace() {
    let mut page = page("<div id=host></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var host = document.getElementById("host");
            host.setAttributeNS("http://www.w3.org/1999/xlink", "xlink:href", "v");
            var namespaced = host.attributes[1];
            var toggled = host.toggleAttribute("MIXED", true);
            [
              namespaced.namespaceURI,
              namespaced.prefix,
              namespaced.localName,
              namespaced.name,
              namespaced.value,
              toggled,
              host.hasAttribute("mixed"),
              host.getAttributeNode("mixed").name,
              host.getAttributeNames().join(",")
            ].join("|")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(
        output,
        "http://www.w3.org/1999/xlink|xlink|href|xlink:href|v|true|true|mixed|id,xlink:href,mixed"
    );
}

#[test]
fn a_cloned_element_keeps_the_names_and_namespaces_of_its_attributes() {
    let mut page = page("<div id=host></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var host = document.getElementById("host");
            host.setAttribute("a", "b");
            host.setAttributeNS("http://www.w3.org/1999/xlink", "xlink:href", "v");
            var copy = host.cloneNode();
            var rows = [];
            for (var index = 0; index < copy.attributes.length; index++) {
              var attribute = copy.attributes[index];
              rows.push([
                attribute.name, String(attribute.prefix), attribute.value,
                String(attribute.ownerElement === copy)
              ].join(":"));
            }
            [
              copy.attributes === host.attributes,
              copy.attributes.length,
              rows.join(","),
              copy.getAttribute("a"),
              copy.getAttribute("xlink:href")
            ].join("|")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(
        output,
        "false|3|id:null:host:true,a:null:b:true,xlink:href:xlink:v:true|b|v"
    );
}

#[test]
fn an_attribute_knows_its_document_and_base_url() {
    let mut page = page("<div id=host title=hello></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var detached = document.createAttribute("class");
            var attached = document.getElementById("host").getAttributeNode("title");
            [
              detached.ownerDocument === document,
              detached.baseURI === document.URL,
              attached.ownerDocument === document,
              attached.baseURI === document.URL
            ].join("|")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(output, "true|true|true|true");
}
