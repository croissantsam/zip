//! Processing instruction attributes.

use zip_engine::{Page, ViewportSize};

fn page(html: &str) -> Page {
    Page::from_html(html, ViewportSize::default())
}

fn completion(page: &mut Page, source: &str) -> String {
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
fn processing_instruction_attributes_come_from_its_data() {
    let mut page = page("<div id=host></div>");
    let output = completion(
        &mut page,
        r#"
        var pi = document.createProcessingInstruction("t", 'a="b" x="yy"');
        [
          pi.nodeType,
          pi.target,
          pi.data,
          pi.hasAttributes(),
          pi.getAttribute("a"),
          pi.getAttribute("x"),
          String(pi.getAttribute("nada")),
          pi.hasAttribute("a"),
          pi.hasAttribute("nope"),
          pi.getAttributeNames().join(",")
        ].join("|")
        "#,
    );
    assert_eq!(output, "7|t|a=\"b\" x=\"yy\"|true|b|yy|null|true|false|a,x");
}

#[test]
fn the_creator_validates_the_target_and_the_data() {
    let mut page = page("<div id=host></div>");
    let output = completion(
        &mut page,
        r#"
        function failure(target, data) {
          try {
            document.createProcessingInstruction(target, data);
            return "none";
          } catch (error) { return error.name; }
        }
        var pi = document.createProcessingInstruction("xml:fail", "x");
        [
          failure("A", "?>"),
          failure("", "x"),
          failure("-A", "x"),
          failure(0, "x"),
          pi.target,
          pi.data,
          pi instanceof ProcessingInstruction,
          pi instanceof Node,
          document.body instanceof ProcessingInstruction
        ].join("|")
        "#,
    );
    assert_eq!(
        output,
        "InvalidCharacterError|InvalidCharacterError|InvalidCharacterError|".to_owned()
            + "InvalidCharacterError|xml:fail|x|true|true|false"
    );
}

#[test]
fn processing_instruction_attributes_reject_malformed_data() {
    let mut page = page("<div id=host></div>");
    let output = completion(
        &mut page,
        r#"
        var quoted = document.createProcessingInstruction("t", "a='b'   c = \"d\"");
        var single = [
          quoted.data,
          quoted.getAttributeNames().join(","),
          quoted.getAttribute("c")
        ].join(";");
        var cases = [
          'a=b x="yy"',
          'name="p" name="q"',
          'name="p" junk',
          'name="p"other="q"',
          'name="p',
          'a="b" other='
        ];
        var listed = cases.map(function (data) {
          var pi = document.createProcessingInstruction("t", data);
          return [pi.data, pi.hasAttributes(), pi.getAttributeNames().length].join(";");
        }).join("|");
        single + "|" + listed
        "#,
    );
    assert_eq!(
        output,
        [
            "a='b'   c = \"d\";a,c;d",
            "a=b x=\"yy\";false;0",
            "name=\"p\" name=\"q\";false;0",
            "name=\"p\" junk;false;0",
            "name=\"p\"other=\"q\";false;0",
            "name=\"p;false;0",
            "a=\"b\" other=;false;0",
        ]
        .join("|")
    );
}

#[test]
fn processing_instruction_attribute_writes_rewrite_the_data() {
    let mut page = page("<div id=host></div>");
    let output = completion(
        &mut page,
        r#"
        var pi = document.createProcessingInstruction("t", 'a="b" x="yy"');
        var observer = new MutationObserver(function () {});
        observer.observe(pi, { characterData: true, attributes: true });
        pi.setAttribute("x", "yy2");
        var first = observer.takeRecords();
        pi.setAttribute("z", '&"<>');
        pi.setAttribute("a", "3");
        pi.removeAttribute("x");
        var data = pi.data;
        pi.toggleAttribute("c");
        var toggled = [pi.getAttribute("c"), pi.hasAttribute("c")].join(";");
        pi.toggleAttribute("c");
        [
          first.length,
          first[0].type,
          data,
          pi.getAttributeNames().join(","),
          toggled,
          pi.hasAttribute("c"),
          pi.data
        ].join("|")
        "#,
    );
    assert_eq!(
        output,
        "1|characterData|a=\"3\" z=\"&amp;&quot;&lt;&gt;\"|a,z|;true|false|a=\"3\" z=\"&amp;&quot;&lt;&gt;\""
    );
}

#[test]
fn processing_instruction_attribute_names_and_values_are_validated() {
    let mut page = page("<div id=host></div>");
    let output = completion(
        &mut page,
        r#"
        var pi = document.createProcessingInstruction("t", "");
        function name(fn) {
          try { fn(); return "none"; } catch (error) { return error.name; }
        }
        [
          name(function () { pi.setAttribute("$foo", "1"); }),
          name(function () { pi.setAttribute("x ", "1"); }),
          name(function () { pi.setAttribute("x", "\u0000"); }),
          name(function () { pi.setAttribute("x", "\uD800"); }),
          name(function () { pi.toggleAttribute("1a"); }),
          pi.hasAttributes(),
          name(function () { pi.setAttribute("_x", "1"); }),
          pi.getAttribute("_x"),
          pi.data
        ].join("|")
        "#,
    );
    assert_eq!(
        output,
        "InvalidCharacterError|InvalidCharacterError|InvalidCharacterError|\
         InvalidCharacterError|InvalidCharacterError|false|none|1|_x=\"1\""
    );
}

#[test]
fn processing_instruction_data_setter_reparses_the_attributes() {
    let mut page = page("<div id=host></div>");
    let output = completion(
        &mut page,
        r#"
        var pi = document.createProcessingInstruction("t", 'a="b"');
        var before = pi.getAttribute("a");
        pi.data = "";
        var empty = [pi.hasAttributes(), pi.getAttributeNames().length].join(";");
        pi.data = 'blabla=""';
        [
          before,
          empty,
          pi.getAttribute("blabla"),
          String(pi.getAttribute("BLABLA")),
          pi.getAttributeNames().join(",")
        ].join("|")
        "#,
    );
    assert_eq!(output, "b|false;0||null|blabla");
}

#[test]
fn processing_instruction_values_resolve_character_references() {
    let mut page = page("<div id=host></div>");
    let output = completion(
        &mut page,
        r#"
        var values = ['&#65;', '&#x4a;', '&amp;', '&#38;lt;', '&#x10FFFF;'];
        var resolved = values.map(function (literal) {
          var pi = document.createProcessingInstruction("t", 'a="' + literal + '"');
          return pi.getAttribute("a");
        });
        var invalid = ['&AMP;', '&# 65;', '&#0;', '&#x110000;', '<'];
        var rejected = invalid.map(function (literal) {
          var pi = document.createProcessingInstruction("t", 'a="' + literal + '"');
          return pi.hasAttributes();
        });
        resolved.concat(rejected.map(String)).join("|")
        "#,
    );
    assert_eq!(
        output,
        "A|J|&|&lt;|\u{10FFFF}|false|false|false|false|false"
    );
}

#[test]
fn the_parser_gives_a_processing_instruction_its_attributes() {
    let mut page = page(r#"<div id=container><?t a="b" x="yy"?></div>"#);
    let output = completion(
        &mut page,
        r#"
        var pi = document.getElementById("container").firstChild;
        [
          pi.nodeType,
          pi.target,
          pi.data,
          pi.getAttribute("a"),
          pi.getAttribute("x"),
          pi.getAttributeNames().join(","),
          pi.cloneNode().getAttribute("x")
        ].join("|")
        "#,
    );
    assert_eq!(output, "7|t|a=\"b\" x=\"yy\"|b|yy|a,x|yy");
}
