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
