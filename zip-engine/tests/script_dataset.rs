//! `Element.dataset` and `DOMStringMap`.

use zip_engine::{Page, ViewportSize};

fn page(html: &str) -> Page {
    Page::from_html(html, ViewportSize::default())
}

#[test]
fn dataset_reads_the_data_attributes_in_attribute_order() {
    let mut page = page(
        r#"<div id=host data-id="1" data-user="johndoe" data-date-of-birth data-="012" data-id-="7" data-x-y="z"></div>"#,
    );
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var host = document.getElementById("host");
            var map = host.dataset;
            var names = Object.getOwnPropertyNames(map);
            var values = names.map(function (name) { return [name, map[name]]; });
            var tag = Object.prototype.toString.call(map);
            JSON.stringify([names, values, "user" in map, "nope" in map, tag,
                            map === host.dataset, host instanceof Element])
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(
        output,
        r#"[["id","user","dateOfBirth","","id-","xY"],[["id","1"],["user","johndoe"],["dateOfBirth",""],["","012"],["id-","7"],["xY","z"]],true,false,"[object DOMStringMap]",true,true]"#
    );
}

#[test]
fn dataset_writes_and_deletes_camel_case_keys() {
    let mut page = page("<div id=host></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var host = document.getElementById("host");
            var map = host.dataset;
            map.fooBar = "x";
            var written = host.getAttribute("data-foo-bar");
            var read = map.fooBar;
            host.setAttribute("data-new-one", "v");
            var live = map.newOne;
            var names = Object.getOwnPropertyNames(map);
            delete map.newOne;
            var removed = host.hasAttribute("data-new-one");
            var after = Object.getOwnPropertyNames(map);
            delete map.missing;
            map.empty = "";
            map.upper = "u";
            map.upper = "again";
            JSON.stringify([written, read, live, names, removed, after,
                            host.getAttribute("data-empty"),
                            host.getAttribute("data-upper"),
                            Object.getOwnPropertyNames(map)])
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(
        output,
        r#"["x","x","v",["fooBar","newOne"],false,["fooBar"],"","again",["fooBar","empty","upper"]]"#
    );
}

#[test]
fn dataset_rejects_an_invalid_key_and_converts_an_upper_case_one() {
    let mut page = page("<div id=host></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var host = document.getElementById("host");
            var map = host.dataset;
            function failure(step) {
              try { step(); } catch (error) { return error.name; }
              return "no error";
            }
            var dashed = failure(function () { map["foo-bar"] = 1; });
            var spaced = failure(function () { map["a b"] = 1; });
            var upper = failure(function () { map["foo-Bar"] = 1; });
            var stored = host.getAttribute("data-foo--bar");
            var empty = failure(function () { map[""] = "v"; });
            var emptyValue = host.getAttribute("data-");
            var digit = failure(function () { map["1abc"] = "d"; });
            JSON.stringify([dashed, spaced, upper, stored, empty, emptyValue, digit,
                            host.getAttribute("data-1abc")])
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(
        output,
        r#"["SyntaxError","InvalidCharacterError","no error","1","no error","v","no error","d"]"#
    );
}
