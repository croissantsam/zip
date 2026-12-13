//! `Node.moveBefore`: a state-preserving move inside one tree.

use zip_engine::{Page, ViewportSize};

fn page(html: &str) -> Page {
    Page::from_html(html, ViewportSize::default())
}

/// Runs one script in a fresh realm and returns its completion value.
fn run(script: &str) -> String {
    let mut page = page("<ul id=list><li id=a><li id=b><li id=c></ul><p id=other></p>");
    page.run_script(script)
        .expect("script runs")
        .completion
        .expect("a completion")
}

/// Runs `script` and then reads `probe` in the same realm.
fn run_then_probe(script: &str, probe: &str) -> String {
    let mut page = page("<ul id=list><li id=a><li id=b><li id=c></ul><p id=other></p>");
    let mut realm = page.open_script_realm().expect("realm opens");
    realm.eval(script).expect("script runs");
    realm
        .eval(probe)
        .expect("probe runs")
        .completion
        .expect("a completion")
}

/// The identifiers of the children of `id`, in order.
const ORDER: &str = "Array.prototype.map.call(document.getElementById('list').children, \
                     function (node) { return node.id; }).join('')";

#[test]
fn move_before_puts_the_node_before_the_reference() {
    let output = run(&format!(
        r#"
        var list = document.getElementById("list");
        list.moveBefore(document.getElementById("c"), document.getElementById("b"));
        {ORDER}
        "#
    ));
    assert_eq!(output, "acb", "c moves before b");
}

#[test]
fn move_before_null_appends_the_node() {
    let output = run(&format!(
        r#"
        var list = document.getElementById("list");
        list.moveBefore(document.getElementById("a"), null);
        var last = list.lastChild.id;
        {ORDER} + "," + last
        "#
    ));
    assert_eq!(output, "bca,a", "null puts the node after the last child");
}

#[test]
fn move_before_moves_a_node_to_another_parent() {
    let output = run(r#"
        var other = document.getElementById("other");
        var a = document.getElementById("a");
        other.moveBefore(a, null);
        [a.parentNode === other, other.firstChild === a,
         document.getElementById("list").children.length].join(",")
        "#);
    assert_eq!(output, "true,true,2", "a leaves the list for the paragraph");
}

#[test]
fn move_before_of_the_reference_returns_early() {
    let output = run(&format!(
        r#"
        var list = document.getElementById("list");
        var b = document.getElementById("b");
        var result = list.moveBefore(b, b);
        [typeof result, b.parentNode === list, {ORDER}].join(",")
        "#
    ));
    assert_eq!(
        output, "undefined,true,abc",
        "moving a node before itself does nothing"
    );
}

#[test]
fn move_before_an_ancestor_throws_a_hierarchy_request_error() {
    let output = run(r#"
        var list = document.getElementById("list");
        var threw = "";
        try { list.moveBefore(document.body, null); } catch (error) { threw = error.name; }
        threw
        "#);
    assert_eq!(
        output, "HierarchyRequestError",
        "an ancestor cannot become a child"
    );
}

#[test]
fn move_before_a_foreign_reference_throws_a_not_found_error() {
    let output = run(r#"
        var list = document.getElementById("list");
        var other = document.getElementById("other");
        other.appendChild(document.createElement("span"));
        var threw = "";
        try { list.moveBefore(document.getElementById("a"), other.firstChild); }
        catch (error) { threw = error.name; }
        threw
        "#);
    assert_eq!(
        output, "NotFoundError",
        "the reference must be a child of the parent"
    );
}

#[test]
fn move_before_of_a_non_node_throws_a_type_error() {
    let output = run(r#"
        var list = document.getElementById("list");
        var names = [];
        try { list.moveBefore({}, null); } catch (error) { names.push(error.name); }
        try { list.moveBefore(document.getElementById("a")); }
        catch (error) { names.push(error.name); }
        names.join(",")
        "#);
    assert_eq!(
        output, "TypeError,TypeError",
        "a node and a reference are required"
    );
}

#[test]
fn move_before_between_trees_throws_a_hierarchy_request_error() {
    let output = run(r#"
        var list = document.getElementById("list");
        var names = [];
        try { list.moveBefore(document.createElement("li"), null); }
        catch (error) { names.push(error.name); }
        var detached = document.createElement("div");
        try { detached.moveBefore(document.getElementById("a"), null); }
        catch (error) { names.push(error.name); }
        names.join(",")
        "#);
    assert_eq!(
        output, "HierarchyRequestError,HierarchyRequestError",
        "a move never joins two different trees"
    );
}

#[test]
fn move_before_a_detached_node_inside_one_tree_works() {
    let output = run(&format!(
        r#"
        var root = document.createElement("div");
        var first = document.createElement("div");
        var second = document.createElement("div");
        var moved = document.createElement("div");
        moved.id = "moved";
        root.append(moved, first, second);
        second.moveBefore(moved, null);
        [second.firstChild === moved, first.firstChild === null,
         root.children.length, {ORDER}].join(",")
        "#
    ));
    assert_eq!(
        output, "true,true,2,abc",
        "the move stays inside the detached tree"
    );
}

#[test]
fn move_before_announces_a_child_list_mutation() {
    let output = run_then_probe(
        r#"
        var list = document.getElementById("list");
        var seen = [];
        var observer = new MutationObserver(function (records) {
          seen.push(records.length, records[0].type,
                    records[0].addedNodes.length, records[0].removedNodes.length);
        });
        observer.observe(list, { childList: true });
        list.moveBefore(document.getElementById("c"), document.getElementById("b"));
        "#,
        "seen.join(',')",
    );
    assert_eq!(
        output, "2,childList,0,1",
        "the removal comes first, then the insertion"
    );
}

#[test]
fn move_before_a_text_node_into_a_document_throws() {
    let output = run(r#"
        var threw = "";
        try { document.moveBefore(document.createTextNode("x"), null); }
        catch (error) { threw = error.name; }
        threw
        "#);
    assert_eq!(
        output, "HierarchyRequestError",
        "a document holds one element, no text"
    );
}

#[test]
fn move_before_a_second_element_into_a_document_throws() {
    let output = run(r#"
        var extra = document.createElement("html");
        var threw = "";
        try { document.moveBefore(extra, null); } catch (error) { threw = error.name; }
        threw
        "#);
    assert_eq!(
        output, "HierarchyRequestError",
        "a document holds one element child"
    );
}
