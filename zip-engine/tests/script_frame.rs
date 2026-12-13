//! `iframe`: the nested document, its window and its `load` event.

use zip_engine::{Page, ViewportSize};

fn page(html: &str) -> Page {
    Page::from_html(html, ViewportSize::default())
}

/// Evaluates one script and returns its completion text.
fn eval(page: &mut Page, script: &str) -> String {
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(script)
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    output
}

#[test]
fn a_frame_has_a_document_with_a_body() {
    let mut page = page("<body></body>");
    let output = eval(
        &mut page,
        r#"
        var frame = document.createElement("iframe");
        document.body.appendChild(frame);
        [
          frame.localName,
          frame.contentDocument.documentElement.localName,
          frame.contentDocument.head.localName,
          frame.contentDocument.body.localName
        ].join("|")
        "#,
    );
    assert_eq!(output, "iframe|html|head|body");
}

#[test]
fn the_content_document_is_stable_between_two_reads() {
    let mut page = page("<body></body>");
    let output = eval(
        &mut page,
        r#"
        var frame = document.createElement("iframe");
        document.body.appendChild(frame);
        [
          frame.contentDocument === frame.contentDocument,
          frame.contentWindow === frame.contentWindow
        ].join("|")
        "#,
    );
    assert_eq!(output, "true|true");
}

#[test]
fn the_content_window_sees_the_content_document_and_the_page() {
    let mut page = page("<body></body>");
    let output = eval(
        &mut page,
        r#"
        var frame = document.createElement("iframe");
        document.body.appendChild(frame);
        var window_ = frame.contentWindow;
        [
          window_.document === frame.contentDocument,
          window_.parent === window,
          window_.top === window,
          window_.self === window_,
          window_.window === window_,
          window_.frameElement === frame
        ].join("|")
        "#,
    );
    assert_eq!(output, "true|true|true|true|true|true");
}

#[test]
fn srcdoc_is_parsed_into_the_content_document() {
    let mut page = page("<body></body>");
    let output = eval(
        &mut page,
        r#"
        var frame = document.createElement("iframe");
        frame.srcdoc = "<p id=inner>hello</p>";
        document.body.appendChild(frame);
        frame.contentDocument.getElementById("inner").textContent
        "#,
    );
    assert_eq!(output, "hello");
}

#[test]
fn a_new_source_gives_a_new_document() {
    let mut page = page("<body></body>");
    let output = eval(
        &mut page,
        r#"
        var frame = document.createElement("iframe");
        document.body.appendChild(frame);
        var first = frame.contentDocument;
        frame.srcdoc = "<p>second</p>";
        [
          frame.contentDocument === first,
          frame.contentDocument.querySelector("p").textContent
        ].join("|")
        "#,
    );
    assert_eq!(output, "false|second");
}

#[test]
fn a_frame_fires_load_once_it_is_in_the_document() {
    let mut page = page("<body></body>");
    let output = eval(
        &mut page,
        r#"
        var frame = document.createElement("iframe");
        var loads = 0;
        frame.onload = function () { loads += 1; };
        document.body.appendChild(frame);
        loads
        "#,
    );
    assert_eq!(output, "1");
}

#[test]
fn a_frame_out_of_the_document_does_not_fire_load() {
    let mut page = page("<body></body>");
    let output = eval(
        &mut page,
        r#"
        var frame = document.createElement("iframe");
        var loads = 0;
        frame.onload = function () { loads += 1; };
        frame.srcdoc = "<p>later</p>";
        frame.contentDocument.body.childNodes.length + "|" + loads
        "#,
    );
    assert_eq!(output, "1|0");
}

#[test]
fn a_listener_sees_the_load_event_and_the_window_sees_it_too() {
    let mut page = page("<body></body>");
    let mut realm = page.open_script_realm().expect("realm opens");
    realm
        .eval(
            r#"
            var frame = document.createElement("iframe");
            var onElement = 0;
            var onWindow = 0;
            var onLate = 0;
            frame.onload = undefined;
            frame.addEventListener("load", function () { onElement += 1; });
            frame.contentWindow.addEventListener("load", function () { onWindow += 1; });
            document.body.appendChild(frame);
            frame.contentWindow.addEventListener("load", function () { onLate += 1; });
            "#,
        )
        .expect("script runs");
    // The load of a frame without an `onload` handler arrives after the
    // current script, so a listener added right after the insertion sees it.
    let output = realm
        .eval("[onElement, onWindow, onLate].join('|')")
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(output, "1|1|1");
}

#[test]
fn a_frame_added_inside_a_fragment_fires_load() {
    let mut page = page("<body></body>");
    let output = eval(
        &mut page,
        r#"
        var fragment = document.createDocumentFragment();
        var frame = document.createElement("iframe");
        var loads = 0;
        frame.onload = function () { loads += 1; };
        fragment.appendChild(frame);
        var before = loads;
        document.body.appendChild(fragment);
        before + "|" + loads
        "#,
    );
    assert_eq!(output, "0|1");
}

#[test]
fn a_frame_reads_its_source_through_the_host_loader() {
    let mut page = page("<body></body>");
    page.set_frame_loader(Some(Box::new(|url: &str| {
        (url == "child.html").then(|| "<p id=inner>hi</p>".to_owned())
    })));
    let output = eval(
        &mut page,
        r#"
        var frame = document.createElement("iframe");
        var loads = 0;
        frame.onload = function () { loads += 1; };
        frame.src = "child.html";
        document.body.appendChild(frame);
        [
          frame.contentDocument.getElementById("inner").textContent,
          loads
        ].join("|")
        "#,
    );
    assert_eq!(output, "hi|1");
}

#[test]
fn a_source_the_host_does_not_have_gives_an_empty_document() {
    let mut page = page("<body></body>");
    page.set_frame_loader(Some(Box::new(|_url: &str| None)));
    let output = eval(
        &mut page,
        r#"
        var frame = document.createElement("iframe");
        var loads = 0;
        frame.onload = function () { loads += 1; };
        frame.src = "missing.html";
        document.body.appendChild(frame);
        [
          frame.contentDocument.body.textContent,
          frame.contentDocument.documentElement.localName,
          loads
        ].join("|")
        "#,
    );
    assert_eq!(output, "|html|1");
}

#[test]
fn the_loaded_document_is_stable_between_two_reads() {
    let mut page = page("<body></body>");
    page.set_frame_loader(Some(Box::new(|_url: &str| Some("<p>once</p>".to_owned()))));
    let output = eval(
        &mut page,
        r#"
        var frame = document.createElement("iframe");
        frame.src = "child.html";
        document.body.appendChild(frame);
        [
          frame.contentDocument === frame.contentDocument,
          frame.contentDocument.querySelector("p").textContent
        ].join("|")
        "#,
    );
    assert_eq!(output, "true|once");
}
