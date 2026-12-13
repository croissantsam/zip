//! `Element.attachShadow`, `Element.shadowRoot` and the shadow root.

use zip_engine::{Page, ViewportSize};

fn page(html: &str) -> Page {
    Page::from_html(html, ViewportSize::default())
}

/// Runs one script and returns its completion text.
fn run(page: &mut Page, source: &str) -> String {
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
fn attach_shadow_needs_a_mode() {
    let mut page = page("<div id=host></div>");
    let output = run(
        &mut page,
        r#"
        var host = document.getElementById("host");
        var threw = "";
        try { host.attachShadow(); } catch (error) { threw = error.name; }
        var bad = "";
        try { host.attachShadow({ mode: "sideways" }); } catch (error) { bad = error.name; }
        [typeof host.attachShadow, threw, bad, host.shadowRoot === null].join("|")
        "#,
    );
    assert_eq!(output, "function|TypeError|TypeError|true");
}

#[test]
fn an_open_shadow_root_belongs_to_its_host() {
    let mut page = page("<div id=host><span id=light></span></div>");
    let output = run(
        &mut page,
        r#"
        var host = document.getElementById("host");
        var root = host.attachShadow({ mode: "open" });
        root.appendChild(document.createElement("b"));
        [
          host.shadowRoot === root,
          root.host === host,
          root.mode,
          root.nodeType,
          Object.prototype.toString.call(root),
          root.firstChild.tagName,
          host.childNodes.length,
          root.childNodes.length
        ].join("|")
        "#,
    );
    assert_eq!(output, "true|true|open|11|[object ShadowRoot]|B|1|1");
}

#[test]
fn a_closed_shadow_root_stays_hidden() {
    let mut page = page("<div id=host></div>");
    let output = run(
        &mut page,
        r#"
        var host = document.getElementById("host");
        var root = host.attachShadow({ mode: "closed" });
        [root.mode, root.host === host, host.shadowRoot === null].join("|")
        "#,
    );
    assert_eq!(output, "closed|true|true");
}

#[test]
fn a_shadow_root_takes_markup() {
    let mut page = page("<div id=host></div>");
    let output = run(
        &mut page,
        r#"
        var host = document.getElementById("host");
        var root = host.attachShadow({ mode: "open" });
        root.innerHTML = "<p id=inner>hi</p>";
        [
          root.childNodes.length,
          root.firstChild.tagName,
          root.firstChild.textContent,
          root.innerHTML
        ].join("|")
        "#,
    );
    assert_eq!(output, "1|P|hi|<p id=\"inner\">hi</p>");
}

#[test]
fn a_host_takes_one_shadow_root() {
    let mut page = page("<div id=host></div>");
    let output = run(
        &mut page,
        r#"
        var host = document.getElementById("host");
        host.attachShadow({ mode: "open" });
        var threw = "";
        try { host.attachShadow({ mode: "open" }); } catch (error) { threw = error.name; }
        [threw, document.body.attachShadow.call(document.body, { mode: "open" }) ? "ok" : "no"].join("|")
        "#,
    );
    assert_eq!(output, "NotSupportedError|ok");
}

#[test]
fn a_shadow_tree_stays_out_of_the_light_tree() {
    let mut page = page("<div id=host><span id=light></span></div>");
    let output = run(
        &mut page,
        r#"
        var host = document.getElementById("host");
        var root = host.attachShadow({ mode: "open" });
        root.innerHTML = "<b></b>";
        var range = document.createRange();
        range.selectNodeContents(host);
        [
          host.textContent,
          host.childNodes.length,
          range.cloneContents().childNodes.length,
          document.getElementById("light") !== null,
          document.getElementsByTagName("b").length
        ].join("|")
        "#,
    );
    assert_eq!(output, "|1|1|true|0");
}
