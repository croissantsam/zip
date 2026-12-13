//! Public scripting API tests for `MutationObserver`.

use zip_engine::{Page, ViewportSize};

fn page(html: &str) -> Page {
    Page::from_html(html, ViewportSize::default())
}

/// Runs one script in a fresh realm and returns its completion value.
fn run(html: &str, script: &str) -> String {
    let mut page = page(html);
    page.run_script(script)
        .expect("script runs")
        .completion
        .expect("a completion")
}

/// Runs `script` and then reads `probe` in the same realm.
///
/// The microtask of an observer runs when the first evaluation ends, so the
/// probe is a second evaluation.
fn run_then_probe(html: &str, script: &str, probe: &str) -> String {
    let mut page = page(html);
    let mut realm = page.open_script_realm().expect("realm opens");
    realm.eval(script).expect("script runs");
    realm
        .eval(probe)
        .expect("probe runs")
        .completion
        .expect("a completion")
}

#[test]
fn attribute_changes_reach_the_callback_as_a_microtask() {
    let output = run_then_probe(
        "",
        r#"
        var target = document.createElement("div");
        var seen = [];
        var observer = new MutationObserver(function (records, self) {
          seen.push(records.length, records[0].type, records[0].attributeName,
                    records[0].oldValue === null, records[0].target === target,
                    self === observer);
        });
        observer.observe(target, { attributes: true, attributeOldValue: true });
        target.setAttribute("data-x", "1");
        seen.push("sync");
        "#,
        "seen.join(',')",
    );
    assert_eq!(
        output, "sync,1,attributes,data-x,true,true,true",
        "the callback runs after the script, with one attribute record"
    );
}

#[test]
fn child_list_changes_carry_the_added_node_and_its_siblings() {
    let output = run_then_probe(
        "",
        r#"
        var parent = document.createElement("div");
        var first = document.createElement("b");
        var second = document.createElement("i");
        parent.appendChild(first);
        var seen = [];
        var observer = new MutationObserver(function (records) {
          var record = records[0];
          seen.push(records.length, record.type, record.addedNodes.length,
                    record.addedNodes[0].nodeName, record.removedNodes.length,
                    record.previousSibling === null, record.nextSibling.nodeName);
        });
        observer.observe(parent, { childList: true });
        parent.insertBefore(second, first);
        "#,
        "seen.join(',')",
    );
    assert_eq!(output, "1,childList,1,I,0,true,B");
}

#[test]
fn take_records_empties_the_queue_before_the_callback() {
    let output = run(
        "",
        r#"
        var text = document.createTextNode("abc");
        var calls = 0;
        var observer = new MutationObserver(function (records) {
          calls += records.length;
        });
        observer.observe(text, { characterData: true, characterDataOldValue: true });
        text.data = "abd";
        var records = observer.takeRecords();
        [records.length, records[0].type, records[0].oldValue, records[0].target === text,
         calls].join(",")
            "#,
    );
    assert_eq!(output, "1,characterData,abc,true,0");
}

#[test]
fn subtree_observation_reports_mutations_on_descendants() {
    let output = run_then_probe(
        "",
        r#"
        var root = document.createElement("div");
        var child = document.createElement("span");
        root.appendChild(child);
        var seen = [];
        var observer = new MutationObserver(function (records) {
          seen.push(records.length, records[0].target === child, records[0].attributeName);
        });
        observer.observe(root, { subtree: true, attributes: true });
        child.setAttribute("id", "x");
        "#,
        r#"
        var first = seen.join(',');
        observer.disconnect();
        child.setAttribute("id", "y");
        first + '|' + seen.join(',')
        "#,
    );
    assert_eq!(output, "1,true,id|1,true,id");
}

#[test]
fn observe_rejects_options_that_observe_nothing() {
    let output = run(
        "",
        r#"
        var observer = new MutationObserver(function () {});
        var target = document.createElement("div");
        var names = [];
        try { observer.observe(target, {}); } catch (error) { names.push(error.name); }
        try { observer.observe(null, { childList: true }); } catch (error) { names.push(error.name); }
        try { observer.observe(target, { childList: true, attributeOldValue: true, attributes: false }); }
        catch (error) { names.push(error.name); }
        names.join(",")
        "#,
    );
    assert_eq!(output, "TypeError,TypeError,TypeError");
}

#[test]
fn two_observers_receive_one_record_each_with_their_own_old_value() {
    let output = run_then_probe(
        "",
        r#"
        var ancestor = document.createElement("div");
        var target = ancestor.appendChild(document.createElement("div"));
        target.setAttribute("data-value", "before");
        var overlapping = new MutationObserver(function () {});
        overlapping.observe(target, { attributes: true });
        var other = new MutationObserver(function () {});
        other.observe(ancestor, { attributes: true, subtree: true });
        overlapping.observe(ancestor, { attributes: true, attributeOldValue: true, subtree: true });
        target.setAttribute("data-value", "after");
        var first = overlapping.takeRecords();
        var second = other.takeRecords();
        [first.length, first[0].oldValue, second.length, second[0].oldValue].join(",")
        "#,
        "[first.length, first[0].oldValue, second.length, second[0].oldValue].join(',')",
    );
    assert_eq!(output, "1,before,1,");
}
