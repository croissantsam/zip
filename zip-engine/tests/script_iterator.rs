//! `NodeIterator` tests: creation, traversal, filters and removal retargeting.

use zip_engine::{Page, ViewportSize};

fn page(html: &str) -> Page {
    Page::from_html(html, ViewportSize::default())
}

#[test]
fn node_iterator_reports_its_state_and_walks_forward() {
    let mut page = page("<div id=root><p id=a>x</p><p id=b></p></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var root = document.getElementById("root");
            var it = document.createNodeIterator(root);
            var state = [
              it.root === root,
              it.referenceNode === root,
              it.pointerBeforeReferenceNode,
              it.whatToShow,
              it.filter === null,
              it.toString()
            ].join(",");
            var seen = [];
            var node;
            while ((node = it.nextNode())) {
              seen.push(node.id || node.nodeName);
            }
            it.detach();
            [state, seen.join(","), it.referenceNode.id, it.pointerBeforeReferenceNode].join("|")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(
        output,
        "true,true,true,4294967295,true,[object NodeIterator]|root,a,#text,b|b|false"
    );
}

#[test]
fn node_iterator_filters_and_walks_backward() {
    let mut page = page("<div id=root><div id=a><div id=a1></div></div><div id=b></div></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var root = document.getElementById("root");
            var family = { acceptNode: function (node) {
              return node.id === "a1" ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
            } };
            var walker = document.createNodeIterator(root, NodeFilter.SHOW_ELEMENT);
            var forward = [];
            var node;
            while ((node = walker.nextNode())) { forward.push(node.id); }

            var skipping = document.createNodeIterator(root, NodeFilter.SHOW_ELEMENT, function (node) {
              return node.id === "a" ? NodeFilter.FILTER_SKIP : NodeFilter.FILTER_ACCEPT;
            });
            var skipped = [];
            while ((node = skipping.nextNode())) { skipped.push(node.id); }

            var rejecting = document.createNodeIterator(root, NodeFilter.SHOW_ELEMENT, family);
            var rejected = [];
            while ((node = rejecting.nextNode())) { rejected.push(node.id); }

            var back = [];
            while ((node = walker.previousNode())) { back.push(node.id || node.nodeName); }

            var threw = "";
            try { document.createNodeIterator(null); } catch (error) { threw = error.name; }
            [forward.join(","), skipped.join(","), rejected.join(","), back.join(","), threw].join("|")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(
        output,
        "root,a,a1,b|root,a1,b|root,a,b|b,a1,a,root|TypeError"
    );
}

#[test]
fn node_iterator_retargets_its_reference_when_a_removal_happens_in_a_filter() {
    let mut page = page("<div id=root></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var root = document.getElementById("root");
            var a = document.createElement("a-el");
            var b = document.createElement("b-el");
            var c = document.createElement("c-el");
            root.append(a, b, c);
            var removed = false;
            var it = document.createNodeIterator(root, NodeFilter.SHOW_ELEMENT, {
              acceptNode: function (node) {
                if (node === b) { b.remove(); removed = true; }
                return NodeFilter.FILTER_ACCEPT;
              }
            });
            var first = it.nextNode() === root;
            var second = it.nextNode() === a;
            var returned = it.nextNode();
            [
              first, second, removed,
              returned === b,
              it.referenceNode === a,
              it.pointerBeforeReferenceNode,
              it.nextNode() === c
            ].join(",")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(output, "true,true,true,true,true,false,true");
}

#[test]
fn node_iterator_treats_only_filter_accept_as_an_acceptance() {
    let mut page = page("<div id=root><p id=a></p></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var root = document.getElementById("root");
            function collect(iterator) {
              var seen = [];
              var node;
              while ((node = iterator.nextNode())) { seen.push(node.nodeName); }
              return seen.join(",");
            }
            var falsy = document.createNodeIterator(root, NodeFilter.SHOW_ALL, function () { return false; });
            var first = falsy.nextNode();
            var state = [first === null, falsy.referenceNode === root, falsy.pointerBeforeReferenceNode].join(",");
            var zero = collect(document.createNodeIterator(root, NodeFilter.SHOW_ALL, function () { return 0; }));
            var reject = collect(document.createNodeIterator(root, NodeFilter.SHOW_ALL, function () { return NodeFilter.FILTER_REJECT; }));
            var skip = collect(document.createNodeIterator(root, NodeFilter.SHOW_ALL, function () { return NodeFilter.FILTER_SKIP; }));
            var accept = collect(document.createNodeIterator(root, NodeFilter.SHOW_ALL, function () { return true; }));
            [state, zero, reject, skip, accept].join("|")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(output, "true,true,true||||DIV,P");
}
