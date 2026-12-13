//! `DOMImplementation` tests: the brand, the singleton and `hasFeature`.

use zip_engine::{Page, ViewportSize};

fn page(html: &str) -> Page {
    Page::from_html(html, ViewportSize::default())
}

#[test]
fn implementation_has_feature_always_returns_true() {
    let mut page = page("<div id=root></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var impl = document.implementation;
            [
              typeof impl.hasFeature,
              impl.hasFeature(),
              impl.hasFeature("Core"),
              impl.hasFeature("core", "2.0"),
              impl.hasFeature("XML", ""),
              impl.hasFeature("This is filler text.", ""),
              impl.hasFeature(null, ""),
              impl.hasFeature(undefined, " 1.0 "),
              impl.hasFeature("org.w3c.dom.svg", "1.1"),
              impl.hasFeature.apply(impl, ["Core", 100])
            ].join(",")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(
        output,
        "function,true,true,true,true,true,true,true,true,true"
    );
}

#[test]
fn implementation_is_one_branded_object_per_document() {
    let mut page = page("<div id=root></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var impl = document.implementation;
            [
              impl === document.implementation,
              Object.prototype.toString.call(impl),
              impl instanceof DOMImplementation,
              typeof Object.getPrototypeOf(impl).hasFeature,
              impl.toString()
            ].join(",")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(
        output,
        "true,[object DOMImplementation],true,function,[object DOMImplementation]"
    );
}

#[test]
fn implementation_constructor_is_illegal() {
    let mut page = page("<div id=root></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var thrown = "none";
            try {
              new DOMImplementation();
            } catch (error) {
              thrown = error.name;
            }
            thrown
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(output, "TypeError");
}
