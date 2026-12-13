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
fn tree_mutations_return_the_child() {
    let mut page = page("<div id=box></div>");
    let output = page
        .run_script(
            r#"
            var box = document.getElementById('box');
            var p = document.createElement('p');
            var appended = box.appendChild(p) === p;
            var removed = box.removeChild(p) === p;
            var again = box.appendChild(p) === p;
            box.removeChild(p).remove();
            [appended, removed, again, box.childNodes.length, p.parentNode === null].join(",")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    assert_eq!(output, "true,true,true,0,true");
}

#[test]
fn insert_before_places_a_child_at_the_reference() {
    let mut page = page("<div id=box></div>");
    let output = page
        .run_script(
            r#"
            var box = document.getElementById('box');
            var a = document.createElement('a');
            var b = document.createElement('b');
            var c = document.createElement('c');
            box.appendChild(a);
            box.appendChild(c);
            var returned = box.insertBefore(b, c) === b;
            var tags = [];
            for (var i = 0; i < box.childNodes.length; i++) tags.push(box.childNodes[i].tagName);
            var lost = box.insertBefore(a, null) === a;
            [returned, tags.join(""), lost, box.lastChild === a].join(",")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    assert_eq!(output, "true,ABC,true,true");
}

#[test]
fn clone_node_copies_a_node_shallow_and_deep() {
    let mut page = page("<div id=box><p id=inner>hi</p></div>");
    let output = page
        .run_script(
            r#"
            var box = document.getElementById('box');
            var shallow = box.cloneNode(false);
            var deep = box.cloneNode(true);
            [shallow.childNodes.length, deep.firstChild.tagName, deep.firstChild.textContent,
             shallow === box, deep.parentNode === null, deep === box,
             deep.isConnected, shallow.isConnected,
             deep.firstChild !== box.firstChild].join(",")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    assert_eq!(output, "0,P,hi,false,true,false,false,false,true");
}

#[test]
fn contains_and_is_connected_follow_the_tree() {
    let mut page = page("<div id=box><p id=inner></p></div>");
    let output = page
        .run_script(
            r#"
            var box = document.getElementById('box');
            var inner = document.getElementById('inner');
            var loose = document.createElement('span');
            [box.contains(box), box.contains(inner), inner.contains(box),
             box.isConnected, inner.isConnected, loose.isConnected,
             loose.contains(loose), box.contains(loose), box.contains(null),
             document.body.isConnected].join(",")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    assert_eq!(
        output,
        "true,true,false,true,true,false,true,false,false,true"
    );
}

#[test]
fn the_same_node_returns_the_same_object() {
    let mut page = page("<div id=box><p id=inner></p></div>");
    let output = page
        .run_script(
            r#"
            var box = document.getElementById('box');
            [document.body === document.body,
             box === document.getElementById('box'),
             box.firstChild === document.getElementById('inner'),
             document.getElementById('inner').parentNode === box,
             document.body.childNodes[0] === box].join(",")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    assert_eq!(output, "true,true,true,true,true");
}

#[test]
fn dom_errors_are_dom_exceptions() {
    let mut page = page("<!DOCTYPE html><body></body>");
    let output = page
        .run_script(
            r#"
            var text = document.createTextNode('x');
            var results = [];
            function check(callback) {
              try { callback(); results.push('no throw'); }
              catch (error) {
                results.push((error instanceof DOMException) + ',' + error.name + ',' + error.code);
              }
            }
            check(function () { text.appendChild(document.createTextNode('y')); });
            check(function () { document.body.removeChild(document.createElement('p')); });
            results.join('|')
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    assert_eq!(output, "true,HierarchyRequestError,3|true,NotFoundError,8");
}

#[test]
fn child_nodes_is_a_live_node_list() {
    let mut page = page("<div id=box><p id=a></p></div>");
    let output = page
        .run_script(
            r#"
            var box = document.getElementById('box');
            var list = box.childNodes;
            var same = list === box.childNodes;
            var isList = list instanceof NodeList;
            var first = list[0] === document.getElementById('a');
            var item = list.item(0) === document.getElementById('a');
            var missing = list.item(5) === null;
            var has = (0 in list) && !(1 in list);
            var before = list.length;
            box.appendChild(document.createElement('b'));
            [same, isList, first, item, missing, has, before, list.length,
             box.childNodes === list].join(',')
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    assert_eq!(output, "true,true,true,true,true,true,1,2,true");
}

#[test]
fn child_node_methods_insert_and_replace() {
    let mut page = page("<div id=box></div>");
    let output = page
        .run_script(
            r#"
            var box = document.getElementById('box');
            var a = document.createElement('a');
            var b = document.createElement('b');
            var c = document.createElement('c');
            box.appendChild(c);
            c.before(a, 'text', b);
            c.after(document.createElement('d'));
            var count = box.childNodes.length;
            c.replaceWith('x');
            box.innerHTML + '|' + count
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    assert_eq!(output, "<a></a>text<b></b>x<d></d>|5");
}

#[test]
fn child_nodes_have_own_indices_and_replace_child() {
    let mut page =
        page("<div id=target><div id=first></div><div id=second></div><div id=third></div></div>");
    let output = page
        .run_script(
            r#"
            var target = document.getElementById('target');
            var list = target.childNodes;
            var own = list.hasOwnProperty(0) && !list.hasOwnProperty(3);
            var ids = Array.from(list).map(function (node) { return node.id; }).join(',');
            target.replaceChild(target.childNodes[2], target.childNodes[1]);
            var after = Array.from(target.childNodes).map(function (node) { return node.id; });
            [own, ids, after.join(','), target.childNodes[3] === undefined].join('|')
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    assert_eq!(output, "true|first,second,third|first,third|true");
}

#[test]
fn before_and_after_keep_the_argument_order() {
    let mut page = page("<div id=box></div>");
    let output = page
        .run_script(
            r#"
            var box = document.getElementById('box');
            var child = document.createElement('child');
            var x = document.createElement('x');
            var y = document.createElement('y');
            var z = document.createElement('z');
            box.appendChild(y);
            box.appendChild(child);
            box.appendChild(x);
            child.before(x, y, z);
            var before = box.innerHTML;
            child.after(y, x);
            [before, box.innerHTML].join('|')
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    assert_eq!(
        output,
        "<x></x><y></y><z></z><child></child>|<z></z><child></child><y></y><x></x>"
    );
}

#[test]
fn document_behaves_like_a_node() {
    let mut page = page("<!DOCTYPE html><html><body><p>x</p></body></html>");
    let output = page
        .run_script(
            r#"
            var fragment = document.createDocumentFragment();
            var comment = document.appendChild(document.createComment('c'));
            var parts = [document.parentNode === null, document.parentElement === null,
              document.nodeName, document.nodeValue === null,
              document.documentElement.nodeName, document.doctype.nodeName,
              document.documentElement.parentNode === document,
              comment.parentNode === document,
              fragment.nodeType, fragment.nodeName, fragment.childNodes.length].join(',');
            document.removeChild(comment);
            parts + '|' + document.childNodes.length
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    assert_eq!(
        output,
        "true,true,#document,true,HTML,html,true,true,11,#document-fragment,0|2"
    );
}

#[test]
fn parent_element_and_siblings_follow_the_tree() {
    let mut page = page("<div id=box><p id=a></p><!--c--><p id=b></p></div>");
    let output = page
        .run_script(
            r#"
            var box = document.getElementById('box');
            var a = document.getElementById('a');
            var b = document.getElementById('b');
            var comment = box.childNodes[1];
            [a.parentElement === box, comment.parentElement === box,
             a.nextSibling === comment, comment.previousSibling === a,
             comment.nextSibling === b, a.previousSibling === null,
             b.nextSibling === null,
             box.parentElement === document.body].join(',')
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    assert_eq!(output, "true,true,true,true,true,true,true,true");
}

#[test]
fn node_names_and_values_follow_the_node_kind() {
    let mut page = page("<!DOCTYPE html><body></body>");
    let output = page
        .run_script(
            r#"
            var html = document.createElementNS('http://www.w3.org/1999/xhtml', 'i');
            var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            var text = document.createTextNode('a');
            text.nodeValue = 'b';
            text.nodeValue = null;
            var element = document.createElement('p');
            element.nodeValue = 'ignored';
            [html.nodeName, svg.nodeName, html.tagName, svg.tagName, text.data,
             element.nodeValue === null, document.nodeValue === null].join(',')
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    assert_eq!(output, "I,svg,I,svg,,true,true");
}

#[test]
fn node_constants_are_on_the_prototype() {
    let mut page = page("<body>");
    let output = page
        .run_script(
            "[Node.ELEMENT_NODE, document.body.ELEMENT_NODE, \
             document.createTextNode('x').TEXT_NODE, Node.prototype.DOCUMENT_NODE, \
             Node.DOCUMENT_POSITION_CONTAINS].join(',')",
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    assert_eq!(output, "1,1,3,9,8");
}

#[test]
fn is_same_node_compares_identity() {
    let mut page = page("<body></body>");
    let output = page
        .run_script(
            r#"
            var a = document.createElement('p');
            var b = document.createElement('p');
            [a.isSameNode(a), a.isSameNode(b), a.isSameNode(null)].join(',')
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    assert_eq!(output, "true,false,false");
}

#[test]
fn inner_html_serializes_children() {
    let mut page = page("<div id=box><p title=t>a &amp; b</p>text<!--c--></div>");
    let output = page
        .run_script("document.getElementById('box').innerHTML")
        .expect("script runs")
        .completion;
    assert_eq!(
        output.as_deref(),
        Some("<p title=\"t\">a &amp; b</p>text<!--c-->")
    );
}

#[test]
fn character_data_methods_edit_the_text_in_utf16_code_units() {
    let mut page = page("");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var text = document.createTextNode("test");
            var out = [];
            out.push(text.length);
            text.appendData("bar");
            out.push(text.data);
            text.insertData(4, "X");
            out.push(text.data);
            text.deleteData(0, 4);
            out.push(text.data);
            text.replaceData(0, 1, "yo");
            out.push(text.data);
            out.push(text.substringData(1, 2));

            text.data = null;
            out.push(text.data, text.length);
            text.data = undefined;
            out.push(text.data, text.length);
            text.data = 0;
            out.push(text.data);

            text.data = "🌠 test 🌠 TEST";
            out.push(text.length, text.substringData(5, 8));

            text.data = "test";
            text.appendData(null);
            out.push(text.data);

            text.data = "test";
            text.insertData(-0x100000000 + 2, "X");
            out.push(text.data);
            text.data = "test";
            text.deleteData(2, -1);
            out.push(text.data);
            text.data = "test";
            out.push(
              text.substringData(-0x100000000 + 2, 1),
              text.substringData(2, 0x100000000 + 1)
            );

            function domThrown(call) {
              try { call(); return "none"; } catch (error) { return error.name + "/" + error.code; }
            }
            function typeThrown(call) {
              try { call(); return "none"; } catch (error) {
                return error instanceof TypeError ? "TypeError" : error.name;
              }
            }
            out.push(domThrown(function () { text.substringData(5, 0); }));
            out.push(domThrown(function () { text.insertData(-1, "x"); }));
            out.push(domThrown(function () { text.deleteData(0, 0); }));
            out.push(typeThrown(function () { text.appendData(); }));
            out.push(typeThrown(function () { text.substringData(0); }));
            out.push(typeThrown(function () { text.replaceData(0, 1); }));

            var comment = document.createComment("hi");
            comment.data = "yo";
            out.push(comment.data, comment.nodeValue, comment.length);
            out.join("|")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    assert_eq!(
        output,
        "4|testbar|testXbar|Xbar|yobar|ob||0|undefined|9|0|15|st 🌠 TE|testnull|teXst|te|s|s\
         |IndexSizeError/1|IndexSizeError/1|none|TypeError|TypeError|TypeError|yo|yo|2"
    );
}

#[test]
fn character_data_cache_follows_the_document() {
    let mut page = page("<body></body>");
    let output = page
        .run_script(
            r#"
            var text = document.createTextNode('a');
            document.body.appendChild(text);
            var before = text.data;
            document.write('b');
            [before, text.data, text.length].join('|')
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    assert_eq!(output, "a|ab|2");
}

#[test]
fn query_selector_methods_find_descendants() {
    let mut page = page("<div id=house><p class=lead>a</p><p>b<span id=deep>c</span></p></div>");
    let output = page
        .run_script(
            r#"
            var house = document.getElementById('house');
            var all = house.querySelectorAll('p');
            [
              all.length, all[0].textContent, all[1] === house.lastChild,
              all instanceof NodeList, all.item(1) === house.lastChild, all.item(2),
              house.querySelectorAll('section').length,
              house.querySelector('#deep').id,
              document.querySelector('p') === all[0],
              document.querySelectorAll('p').length,
              house.querySelector('.missing'),
              Array.prototype.map.call(all, function (node) { return node.tagName; }).join('-')
            ].join(',')
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    // `Array.prototype.join` writes a null entry as an empty field.
    assert_eq!(output, "2,a,true,true,true,,0,deep,true,2,,P-P");
}

#[test]
fn matches_and_closest_walk_the_tree() {
    let mut page = page("<div id=house class=outer><p class=lead><span id=deep></span></p></div>");
    let output = page
        .run_script(
            r#"
            var deep = document.getElementById('deep');
            var lead = deep.parentNode;
            [
              lead.matches('p.lead'), lead.matches('div p'), lead.matches('.outer > p'),
              lead.matches('span'), lead.webkitMatchesSelector('p'),
              deep.closest('p') === lead, deep.closest('#house').id,
              deep.closest('span') === deep, deep.closest('.missing'),
              document.body.closest('body') !== null
            ].join(',')
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    assert_eq!(output, "true,true,true,false,true,true,house,true,,true");
}

#[test]
fn scope_matches_the_query_start() {
    let mut page = page("<div id=house><p id=lead><span></span></p><p></p></div>");
    let output = page
        .run_script(
            r#"
            var house = document.getElementById('house');
            var lead = document.getElementById('lead');
            [
              house.querySelectorAll(':scope > p').length,
              house.querySelectorAll(':scope > span').length,
              document.querySelector(':scope').tagName,
              lead.matches(':scope'),
              lead.closest(':scope') === lead,
              lead.querySelectorAll(':scope').length,
              document.body.querySelectorAll(':scope > div').length
            ].join(',')
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    assert_eq!(output, "2,0,HTML,true,true,0,1");
}

#[test]
fn selector_methods_reject_invalid_input() {
    let mut page = page("<div></div>");
    let output = page
        .run_script(
            r#"
            var out = [];
            function nameOf(call) {
              try { call(); return 'none'; } catch (error) {
                return error instanceof DOMException ? error.name + '/' + error.code : error.name;
              }
            }
            out.push(nameOf(function () { document.querySelector(''); }));
            out.push(nameOf(function () { document.querySelectorAll('p:checked'); }));
            out.push(nameOf(function () { document.body.matches('##'); }));
            out.push(nameOf(function () { document.body.closest(''); }));
            out.push(nameOf(function () { document.querySelector(); }));
            out.push(nameOf(function () { document.body.matches(); }));
            out.push(document.querySelectorAll(':hover, :active, :focus').length);
            out.push(document.body.matches(':focus'));
            out.join(',')
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    assert_eq!(
        output,
        "SyntaxError/12,SyntaxError/12,SyntaxError/12,SyntaxError/12,TypeError,TypeError,0,false"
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

#[test]
fn append_and_prepend_take_nodes_and_strings() {
    let mut page = page("<div id=host></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var host = document.getElementById("host");
            var first = document.createElement("b");
            var last = document.createElement("i");
            host.append(first, "tail");
            host.prepend("head", last);
            var fragment = document.createDocumentFragment();
            fragment.append("x", document.createElement("u"));
            var documentFragmentLength = fragment.childNodes.length;
            host.appendChild(fragment);
            [
              host.childNodes.length,
              host.firstChild.data,
              host.lastChild.nodeName,
              host.childNodes[3].data,
              host.querySelector("i").previousSibling.data,
              documentFragmentLength,
              fragment.childNodes.length
            ].join(",")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(output, "6,head,U,tail,head,2,0");
}

#[test]
fn inner_html_setter_replaces_children_in_the_element_context() {
    let mut page = page("<div id=host><span>old</span></div><table id=table></table>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var host = document.getElementById("host");
            host.innerHTML = "<p>one</p>two";
            var afterSet = host.innerHTML;
            var text = host.textContent;
            var table = document.getElementById("table");
            table.innerHTML = "<tr><td>cell</td></tr>";
            var rowName = table.firstChild.nodeName;
            var div = document.createElement("div");
            div.innerHTML = "<tr><td>cell";
            var divText = div.textContent;
            host.innerHTML = "";
            var emptied = host.childNodes.length;
            host.innerHTML = null;
            var nullText = host.textContent;
            [afterSet, text, rowName, divText, emptied, nullText].join("|")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(output, "<p>one</p>two|onetwo|TBODY|cell|0|");
}

#[test]
fn text_comment_and_document_fragment_constructors_make_nodes() {
    let mut page = page("");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var text = new Text("hello");
            var empty = new Text();
            var comment = new Comment("note");
            var fragment = new DocumentFragment();
            fragment.append(new Text("a"), "b");
            [
              text.data, text.length, text.nodeType,
              text instanceof Text, text instanceof CharacterData, text instanceof Node,
              empty.data,
              comment.data, comment.nodeType, comment instanceof Comment,
              fragment.nodeType, fragment instanceof DocumentFragment,
              fragment.childNodes.length, fragment.textContent
            ].join(",")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(output, "hello,5,3,true,true,true,,note,8,true,11,true,2,ab");
}

#[test]
fn tree_walker_walks_and_filters_the_tree() {
    let mut page = page("<div id=root><p id=a><span id=b></span></p><!--c--></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var root = document.getElementById("root");
            var walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, {
              acceptNode: function (node) {
                return node.id === "b" ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
              }
            });
            var seen = [];
            while (walker.nextNode()) {
              seen.push(walker.currentNode.id || walker.currentNode.nodeName);
            }
            var plain = document.createTreeWalker(root);
            plain.firstChild();
            var first = plain.currentNode.id;
            var parent = plain.parentNode().id;
            [
              seen.join(","), first, parent,
              NodeFilter.SHOW_ELEMENT, plain.toString(), plain.filter === null
            ].join("|")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(output, "a|a|root|1|[object TreeWalker]|true");
}

#[test]
fn tree_walker_skips_rejected_subtrees_and_needs_a_node_root() {
    let mut page = page("<div id=root><div id=b1><div id=c1></div></div><div id=b2></div></div>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval(
            r#"
            var root = document.getElementById("root");
            var walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, function (node) {
              return node.id === "b1" ? NodeFilter.FILTER_SKIP : NodeFilter.FILTER_ACCEPT;
            });
            var seen = [];
            var node;
            while ((node = walker.nextNode())) { seen.push(node.id); }
            var threw = "";
            try { document.createTreeWalker(null); } catch (error) { threw = error.name; }
            var walker2 = document.createTreeWalker(root, 0, null);
            [seen.join(","), threw, walker2.nextNode() === null].join("|")
            "#,
        )
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(output, "c1,b2|TypeError|true");
}

#[test]
fn window_and_self_are_the_global_object() {
    let mut page = page("<html><body></body></html>");
    let mut realm = page.open_script_realm().expect("realm opens");
    let output = realm
        .eval("window === globalThis && self === window && window.document === document")
        .expect("script runs")
        .completion
        .expect("a completion");
    drop(realm);
    assert_eq!(output, "true");
}
