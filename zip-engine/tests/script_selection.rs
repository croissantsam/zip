//! `Selection` and `getSelection`: an empty selection, one range, and the
//! mutations that move it.

use zip_engine::{Page, ViewportSize};

fn page(html: &str) -> Page {
    Page::from_html(html, ViewportSize::default())
}

fn run(page: &mut Page, source: &str) -> String {
    page.run_script(source)
        .expect("script runs")
        .completion
        .expect("a completion")
}

#[test]
fn the_global_and_the_document_return_the_same_empty_selection() {
    let mut page = page("<p id=p>text</p>");
    let output = run(
        &mut page,
        r#"
        var selection = getSelection();
        var state = [
          selection instanceof Selection,
          document.getSelection() === selection,
          Object.prototype.toString.call(selection),
          selection.rangeCount, selection.type, selection.isCollapsed,
          selection.anchorNode === null, selection.focusNode === null
        ].join(",");
        var threw = "";
        try { new Selection(); } catch (error) { threw = error.name; }
        var empty = "";
        try { selection.getRangeAt(0); } catch (error) { empty = error.name; }
        [state, threw, empty].join("|")
        "#,
    );
    assert_eq!(
        output,
        "true,true,[object Selection],0,None,true,true,true|TypeError|IndexSizeError"
    );
}

#[test]
fn a_range_added_to_the_selection_is_the_range_the_selection_returns() {
    let mut page = page("<p id=p>text</p>");
    let output = run(
        &mut page,
        r#"
        var p = document.getElementById("p");
        var range = document.createRange();
        range.setStart(p.firstChild, 1);
        range.setEnd(p.firstChild, 3);
        var selection = getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        var state = [
          selection.rangeCount, selection.type, selection.isCollapsed,
          selection.anchorNode === p.firstChild, selection.anchorOffset,
          selection.focusOffset, selection.getRangeAt(0) === range,
          selection.toString()
        ].join(",");
        var second = document.createRange();
        second.selectNodeContents(p);
        selection.addRange(second);
        var kept = [selection.rangeCount, selection.getRangeAt(0) === range].join(",");
        [state, kept].join("|")
        "#,
    );
    assert_eq!(output, "1,Range,false,true,1,3,true,ex|1,true");
}

#[test]
fn an_insertion_before_the_selection_moves_its_offsets() {
    let mut page = page("<div id=d><span>a</span><span>b</span></div>");
    let output = run(
        &mut page,
        r#"
        var div = document.getElementById("d");
        var range = document.createRange();
        range.setStart(div, 1);
        range.setEnd(div, 2);
        var selection = getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        var before = [selection.anchorOffset, selection.focusOffset].join(",");
        div.insertBefore(document.createElement("i"), div.firstChild);
        var after = [
          selection.anchorOffset, selection.focusOffset,
          selection.getRangeAt(0).startOffset, selection.isCollapsed
        ].join(",");
        [before, after].join("|")
        "#,
    );
    assert_eq!(output, "1,2|2,3,2,false");
}

#[test]
fn removing_the_selected_node_collapses_the_selection_on_the_parent() {
    let mut page = page("<div id=d>text<span>s</span></div>");
    let output = run(
        &mut page,
        r#"
        var div = document.getElementById("d");
        var span = div.lastChild;
        var range = document.createRange();
        range.selectNode(span);
        var selection = getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        var before = [selection.anchorOffset, selection.focusOffset].join(",");
        div.removeChild(span);
        var after = [
          selection.isCollapsed, selection.anchorNode === div,
          selection.anchorOffset, selection.focusOffset
        ].join(",");
        [before, after].join("|")
        "#,
    );
    assert_eq!(output, "1,2|true,true,1,1");
}

#[test]
fn a_collapsed_selection_follows_a_data_change() {
    let mut page = page("<p id=p>abcdef</p>");
    let output = run(
        &mut page,
        r#"
        var text = document.getElementById("p").firstChild;
        var range = document.createRange();
        range.setStart(text, 4);
        range.setEnd(text, 4);
        var selection = getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        var before = [selection.rangeCount, selection.type, selection.isCollapsed].join(",");
        text.insertData(0, "xy");
        var after = [selection.anchorOffset, selection.focusOffset].join(",");
        selection.removeAllRanges();
        var cleared = [
          selection.rangeCount, selection.type, selection.isCollapsed,
          selection.anchorNode === null
        ].join(",");
        [before, after, cleared].join("|")
        "#,
    );
    assert_eq!(output, "1,Caret,true|6,6|0,None,true,true");
}

#[test]
fn the_selection_can_be_set_from_a_node_and_a_position() {
    let mut page = page("<p id=p>text</p>");
    let output = run(
        &mut page,
        r#"
        var text = document.getElementById("p").firstChild;
        var selection = getSelection();
        selection.removeAllRanges();
        selection.collapse(text, 2);
        var caret = [
          selection.rangeCount, selection.type, selection.anchorNode === text,
          selection.anchorOffset, selection.isCollapsed
        ].join(",");
        selection.extend(text, 4);
        var extended = [
          selection.type, selection.anchorOffset, selection.focusOffset,
          selection.toString()
        ].join(",");
        selection.selectAllChildren(document.getElementById("p"));
        var all = [selection.anchorOffset, selection.focusOffset].join(",");
        [caret, extended, all].join("|")
        "#,
    );
    assert_eq!(output, "1,Caret,true,2,true|Range,2,4,xt|0,1");
}
