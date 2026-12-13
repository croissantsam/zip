//! `Element.style` and its `CSSStyleDeclaration`.

use zip_engine::{Page, ViewportSize};

fn run(html: &str, source: &str) -> String {
    let mut page = Page::from_html(html, ViewportSize::default());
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
fn style_is_cached_and_writes_the_attribute() {
    let output = run(
        "<html><body></body></html>",
        r#"
        var el = document.createElement('div');
        document.body.appendChild(el);
        var style = el.style;
        el.style.color = 'red';
        [String(style === el.style), style.color, el.getAttribute('style')].join('|')
        "#,
    );
    assert_eq!(output, "true|red|color: red;");
}

#[test]
fn style_reads_the_existing_attribute() {
    let output = run(
        r#"<html><body><div id="t" style="color: red; display: none"></div></body></html>"#,
        r#"
        var el = document.getElementById('t');
        [el.style.color, el.style.display, el.style.length, el.style.item(0)].join('|')
        "#,
    );
    assert_eq!(output, "red|none|2|color");
}

#[test]
fn properties_set_and_remove_by_their_dashed_name() {
    let output = run(
        "<html><body></body></html>",
        r#"
        var el = document.createElement('p');
        el.style.setProperty('margin-top', '1px');
        var top = el.style.marginTop;
        var removed = el.style.removeProperty('margin-top');
        [top, removed, el.style.marginTop, el.style.cssText, el.getAttribute('style')].join('|')
        "#,
    );
    assert_eq!(output, "1px|1px|||");
}

#[test]
fn css_text_parses_and_keeps_a_priority() {
    let output = run(
        "<html><body></body></html>",
        r#"
        var el = document.createElement('div');
        el.style.cssText = 'COLOR: red; display:none !important';
        [el.style.cssText, el.style.color, el.style.getPropertyPriority('display'),
         el.style.length].join('|')
        "#,
    );
    assert_eq!(
        output,
        "color: red; display: none !important;|red|important|2"
    );
}

#[test]
fn an_empty_declaration_has_the_class_brand() {
    let output = run(
        "<html><body></body></html>",
        r#"
        var el = document.createElement('span');
        [el.style.length, el.style.cssText,
         Object.prototype.toString.call(el.style),
         String(el.style instanceof CSSStyleDeclaration)].join('|')
        "#,
    );
    assert_eq!(output, "0||[object CSSStyleDeclaration]|true");
}

#[test]
fn indexed_access_reads_the_property_names() {
    let output = run(
        r#"<html><body><div id="t" style="color: red; display: none"></div></body></html>"#,
        r#"
        var el = document.getElementById('t');
        [String(el.style[1]), String(el.style[9]), String(el.style.nope)].join('|')
        "#,
    );
    assert_eq!(output, "display|undefined|undefined");
}
