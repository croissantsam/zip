//! Public scripting API tests: document.write, DOM mutation and typed errors.

use zip_engine::{EngineError, Page, ViewportSize};

fn page(html: &str) -> Page {
    Page::from_html(html, ViewportSize::default())
}

#[test]
fn writes_markup_into_the_page_document() {
    let mut page = page("<title>Zip</title>");
    let outcome = page
        .run_script("document.write('<p>a')")
        .expect("script runs");

    assert_eq!(outcome.document_writes, 1);
    assert_eq!(outcome.bytes_written, 4);
    assert!(outcome.nodes_added >= 1);
    assert_eq!(page.title(), Some("Zip"));
    assert_eq!(
        page.run_script("document.body.textContent")
            .expect("script runs")
            .completion
            .as_deref(),
        Some("a")
    );
}

#[test]
fn document_title_setter_updates_the_page_title() {
    let mut page = page("<title>Old</title>");
    page.run_script("document.title = 'New'")
        .expect("script runs");
    assert_eq!(page.title(), Some("New"));
}

#[test]
fn microtasks_run_before_the_script_returns() {
    let mut page = page("<title>Old</title>");
    page.run_script("Promise.resolve().then(function () { document.title = 'later'; });")
        .expect("script runs");
    assert_eq!(page.title(), Some("later"));
}

#[test]
fn a_script_realm_keeps_globals_and_runs_microtasks_between_scripts() {
    let mut page = page("<title>Old</title>");
    {
        let mut realm = page.open_script_realm().expect("realm opens");
        realm.eval("var shared = 40;").expect("first script");
        realm
            .eval("Promise.resolve().then(function () { shared = 42; document.title = 'later'; });")
            .expect("promise script");
        let outcome = realm.eval("shared").expect("last script");
        assert_eq!(outcome.completion.as_deref(), Some("42"));
    }
    assert_eq!(page.title(), Some("later"));
}

#[test]
fn a_script_realm_stays_usable_after_a_throw() {
    let mut page = page("");
    let mut realm = page.open_script_realm().expect("realm opens");
    match realm.eval("throw new TypeError('bad')") {
        Err(EngineError::ScriptError { name, .. }) => assert_eq!(name, "TypeError"),
        other => panic!("expected a script error, got {other:?}"),
    }
    assert_eq!(
        realm
            .eval("1 + 1")
            .expect("script runs")
            .completion
            .as_deref(),
        Some("2")
    );
}

#[test]
fn creates_comment_and_text_nodes() {
    let mut page = page("<div id=log></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var c = document.createComment("hi");
            var t = document.createTextNode("hi");
            [
              c.nodeType, c.nodeName, c.data, c.nodeValue, c.textContent, c.length,
              c.hasChildNodes(), c.childNodes.length, c.firstChild === null, c.lastChild === null,
              c.ownerDocument === document,
              c instanceof Comment, c instanceof CharacterData, c instanceof Node,
              t.nodeType, t.nodeName, t.data, t.length,
              t instanceof Text, t instanceof CharacterData, t instanceof Node,
              document.createComment(null).data, document.createTextNode(undefined).data
            ].join(",")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(
        output,
        "8,#comment,hi,hi,hi,2,false,0,true,true,true,true,true,true,3,#text,hi,2,true,true,true,null,undefined"
    );
}

#[test]
fn only_one_realm_can_be_open_on_a_thread() {
    let mut first = page("");
    let mut second = page("");
    let realm = first.open_script_realm().expect("first realm opens");
    assert!(matches!(
        second.open_script_realm(),
        Err(EngineError::ScriptError { .. })
    ));
    drop(realm);
    assert!(second.open_script_realm().is_ok());
}

#[test]
fn a_script_realm_reports_counts_for_each_eval() {
    let mut page = page("<body>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let first = realm.eval("document.write('<p>a')").expect("script runs");
    assert_eq!(first.document_writes, 1);
    let second = realm.eval("1 + 1").expect("script runs");
    assert_eq!(second.document_writes, 0);
    assert_eq!(second.completion.as_deref(), Some("2"));
}

#[test]
fn returns_the_completion_value() {
    let mut page = page("");
    let outcome = page.run_script("1 + 2").expect("script runs");
    assert_eq!(outcome.completion.as_deref(), Some("3"));
    assert_eq!(outcome.document_writes, 0);
}

#[test]
fn appends_created_elements() {
    let mut page = page("<body>");
    page.run_script(
        "var p = document.createElement('p'); \
         p.textContent = 'hi'; \
         document.body.appendChild(p);",
    )
    .expect("script runs");
    assert_eq!(
        page.run_script("document.body.textContent")
            .expect("script runs")
            .completion
            .as_deref(),
        Some("hi")
    );
}

#[test]
fn failures_are_typed_engine_errors() {
    let mut page = page("");

    match page.run_script("throw new TypeError('bad')") {
        Err(EngineError::ScriptError { name, message }) => {
            assert_eq!(name, "TypeError");
            assert!(message.contains("bad"));
        }
        other => panic!("expected a script error, got {other:?}"),
    }

    match page.run_script("let =") {
        Err(EngineError::ScriptError { name, .. }) => assert_eq!(name, "SyntaxError"),
        other => panic!("expected a syntax error, got {other:?}"),
    }
}
