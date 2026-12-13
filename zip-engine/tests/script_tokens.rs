//! `DOMTokenList` and `Element.classList`.

use zip_engine::{Page, ViewportSize};

fn page(html: &str) -> Page {
    Page::from_html(html, ViewportSize::default())
}

#[test]
fn class_list_reflects_the_class_attribute_live() {
    let mut page = page("<div id=host class='   a  a b '></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var host = document.getElementById("host");
            var list = host.classList;
            var before = [list.length, list.item(0), list[1], list[2], String(list),
                          list.value, list.contains("a"), list.contains("b"),
                          list.contains("c"), list === host.classList];
            host.setAttribute("class", "\t\n\f\r  c\td\t");
            var after = [list.length, list[0], list[1], list[2], list.item(-1),
                         list.item(0xffffffff), String(list), list.value];
            var fresh = document.createElement("span").classList;
            JSON.stringify([before.map(String), after.map(String),
                            [fresh.length, String(fresh),
                             Object.prototype.toString.call(list)].map(String)])
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(
        output,
        r#"[["2","a","b","undefined","   a  a b ","   a  a b ","true","true","false","true"],["2","c","d","undefined","null","null","\t\n\f\r  c\td\t","\t\n\f\r  c\td\t"],["0","","[object DOMTokenList]"]]"#
    );
}

#[test]
fn class_list_mutators_update_the_attribute_and_validate() {
    let mut page = page("<div id=host></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var host = document.getElementById("host");
            function reset(value) { host.setAttribute("class", value); }
            function step(value) { return value === undefined ? "void" : String(value); }
            var out = [];
            reset("   a  a b ");
            out.push(step(host.classList.add("a")), host.getAttribute("class"));
            var bare = document.createElement("span");
            bare.classList.remove("x");
            out.push(String(bare.getAttribute("class")));
            bare.classList.add("x");
            out.push(bare.getAttribute("class"));
            out.push(step(host.classList.add("c", "d")), host.getAttribute("class"));
            out.push(step(host.classList.remove("a", "zz")), host.getAttribute("class"));
            out.push(step(host.classList.toggle("b")), host.getAttribute("class"));
            out.push(step(host.classList.toggle("b")), host.getAttribute("class"));
            out.push(step(host.classList.toggle("e", false)), host.getAttribute("class"));
            out.push(step(host.classList.toggle("e", true)), host.getAttribute("class"));
            out.push(step(host.classList.replace("e", "f")), host.getAttribute("class"));
            out.push(step(host.classList.replace("zz", "y")), host.getAttribute("class"));
            out.push(step(host.classList.replace("f", "d")), host.getAttribute("class"));
            out.push(step(host.classList.replace("d", "d")), host.getAttribute("class"));
            function name(run) {
              try { run(); return "none"; } catch (error) { return error.name; }
            }
            out.push(name(function () { host.classList.add(""); }));
            out.push(name(function () { host.classList.add("a b"); }));
            out.push(step(host.classList.contains("\t")));
            out.push(step(host.classList.contains("")));
            out.push(name(function () { host.classList.supports("a"); }));
            out.push(step(host.classList.remove()));
            out.push(host.getAttribute("class"));
            host.classList.value = " g  h ";
            out.push(host.getAttribute("class"), String(host.classList.length));
            JSON.stringify(out)
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(
        output,
        r#"["void","a b","null","x","void","a b c d","void","b c d","false","c d","true","c d b","false","c d b","true","c d b e","true","c d b f","false","c d b f","true","c d b","true","c d b","SyntaxError","InvalidCharacterError","false","false","TypeError","void","c d b"," g  h ","2"]"#
    );
}

#[test]
fn class_list_iterates_and_stringifies() {
    let mut page = page("<div id=host class=' a b  b c '></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var list = document.getElementById("host").classList;
            var spread = [...list];
            var keys = [...list.keys()];
            var values = [...list.values()];
            var entries = [...list.entries()].map(function (pair) {
              return pair[0] + ":" + pair[1];
            });
            var seen = [];
            list.forEach(function (token, index) { seen.push(index + "-" + token); });
            JSON.stringify([spread, keys, values, entries, seen,
                            String(list.keys() instanceof Array),
                            String(Symbol.iterator in list),
                            String(list), list.toString(), String(list.length)])
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(
        output,
        r#"[["a","b","c"],[0,1,2],["a","b","c"],["0:a","1:b","2:c"],["0-a","1-b","2-c"],"false","true"," a b  b c "," a b  b c ","3"]"#
    );
}
