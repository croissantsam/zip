//! Public `Range` and `StaticRange` tests: boundary points, text and contents.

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
fn a_new_range_starts_collapsed_at_the_document() {
    let mut page = page("<p id=p>text</p>");
    let output = run(
        &mut page,
        r#"
        var range = new Range();
        var made = document.createRange();
        var before = [
          range.startContainer === document, range.startOffset,
          range.endContainer === document, range.endOffset,
          range.collapsed, range.commonAncestorContainer === document,
          range instanceof Range, made instanceof Range
        ].join(",");
        var p = document.getElementById("p");
        range.selectNodeContents(p);
        var selected = [
          range.collapsed, range.startContainer === p, range.startOffset,
          range.endOffset, range.commonAncestorContainer === p
        ].join(",");
        var copy = range.cloneRange();
        var same = copy.startContainer === range.startContainer &&
                   copy.endOffset === range.endOffset &&
                   copy !== range;
        range.detach();
        var afterDetach = range.endOffset;
        [before, selected, same, afterDetach].join("|")
        "#,
    );
    assert_eq!(
        output,
        "true,0,true,0,true,true,true,true|false,true,0,1,true|true|1"
    );
}

#[test]
fn a_range_stringifies_the_text_between_its_boundary_points() {
    let mut page = page(
        "<div id=test>Test div</div>\n<div id=another>Another div</div>\n<div id=last>Last div</div>",
    );
    let output = run(
        &mut page,
        r#"
        var range = document.createRange();
        var testDiv = document.getElementById("test");
        range.selectNodeContents(testDiv);
        var whole = range.toString();
        var text = testDiv.childNodes[0];
        range.setStart(text, 5);
        range.setEnd(text, 7);
        var inner = range.toString();
        var collapsed = range.collapsed;
        var another = document.getElementById("another");
        range.setStart(testDiv, 0);
        range.setEnd(another, 0);
        var across = range.toString();
        [whole, inner, collapsed, across].join("|")
        "#,
    );
    assert_eq!(output, "Test div|di|false|Test div\n");
}

#[test]
fn delete_contents_cuts_both_ends_and_the_middle() {
    let mut page = page("<p id=p>abc<em>def</em>ghi</p>");
    let output = run(
        &mut page,
        r#"
        var p = document.getElementById("p");
        var text = p.firstChild;
        var range = document.createRange();
        range.setStart(text, 1);
        range.setEnd(text, 2);
        range.deleteContents();
        var one = p.textContent;
        var collapsed = range.collapsed && range.startOffset === 1;
        range.setStart(p.firstChild, 1);
        range.setEnd(p.lastChild, 1);
        range.deleteContents();
        [one, collapsed, p.innerHTML, range.toString()].join("|")
        "#,
    );
    assert_eq!(output, "acdefghi|true|ahi|");
}

#[test]
fn extract_and_clone_contents_build_a_fragment() {
    let mut page = page("<div id=host><p>abc<em>def</em>ghi</p><p>jkl</p></div>");
    let output = run(
        &mut page,
        r#"
        var host = document.getElementById("host");
        var p = host.firstChild;
        var text = p.firstChild;
        var range = document.createRange();
        range.setStart(text, 1);
        range.setEnd(host.childNodes[1], 0);
        var clone = range.cloneContents();
        var cloned = document.createElement("div");
        cloned.appendChild(clone);
        var before = host.innerHTML;
        var extracted = range.extractContents();
        var box = document.createElement("div");
        box.appendChild(extracted);
        [before, cloned.innerHTML, host.innerHTML, box.innerHTML, range.collapsed].join("|")
        "#,
    );
    assert_eq!(
        output,
        "<p>abc<em>def</em>ghi</p><p>jkl</p>|<p>bc<em>def</em>ghi</p><p></p>|<p>a</p><p>jkl</p>|<p>bc<em>def</em>ghi</p><p></p>|true"
    );
}

#[test]
fn insert_node_splits_the_start_text_node() {
    let mut page = page("<p id=p>abcd</p>");
    let output = run(
        &mut page,
        r#"
        var p = document.getElementById("p");
        var range = document.createRange();
        range.setStart(p.firstChild, 2);
        range.collapse(true);
        var em = document.createElement("em");
        em.textContent = "X";
        range.insertNode(em);
        [p.innerHTML, range.startContainer === p, range.startOffset, range.endOffset].join("|")
        "#,
    );
    assert_eq!(output, "ab<em>X</em>cd|true|2|2");
}

#[test]
fn surround_contents_wraps_the_selection() {
    let mut page = page("<p id=p>abcd</p>");
    let output = run(
        &mut page,
        r#"
        var p = document.getElementById("p");
        var text = p.firstChild;
        var range = document.createRange();
        range.setStart(text, 1);
        range.setEnd(text, 3);
        var em = document.createElement("em");
        range.surroundContents(em);
        var wrapped = p.innerHTML;
        var selected = range.startContainer === p && range.startOffset === 1 &&
                       range.endOffset === 2;
        var threw = "";
        var outer = document.createElement("b");
        outer.appendChild(document.createElement("i"));
        var second = document.createRange();
        second.setStart(p, 0);
        second.setEnd(p, p.childNodes.length);
        try { second.surroundContents(document.createElement("i")); }
        catch (error) { threw = error.name; }
        [wrapped, selected, threw].join("|")
        "#,
    );
    assert_eq!(output, "a<em>bc</em>d|true|");
}

#[test]
fn ranges_compare_points_and_boundaries() {
    let mut page = page("<p id=p>abc</p><p id=q>def</p>");
    let output = run(
        &mut page,
        r#"
        var p = document.getElementById("p");
        var q = document.getElementById("q");
        var range = document.createRange();
        range.setStart(p.firstChild, 1);
        range.setEnd(q.firstChild, 2);
        var points = [
          range.comparePoint(p.firstChild, 0),
          range.comparePoint(p.firstChild, 1),
          range.comparePoint(q.firstChild, 2),
          range.comparePoint(q.firstChild, 0),
          range.isPointInRange(p.firstChild, 2),
          range.isPointInRange(p, 0),
          range.intersectsNode(p),
          range.intersectsNode(q),
          range.commonAncestorContainer === document.body
        ].join(",");
        var other = document.createRange();
        other.selectNodeContents(q);
        var compared = [
          range.compareBoundaryPoints(Range.START_TO_START, other),
          range.compareBoundaryPoints(Range.END_TO_END, other),
          range.compareBoundaryPoints(Range.START_TO_END, other),
          range.compareBoundaryPoints(Range.END_TO_START, other),
          Range.START_TO_START, Range.END_TO_START
        ].join(",");
        var threw = "";
        try { range.compareBoundaryPoints(9, other); }
        catch (error) { threw = error.name; }
        [points, compared, threw].join("|")
        "#,
    );
    assert_eq!(
        output,
        "-1,0,0,0,true,false,true,true,true|-1,-1,1,-1,0,3|NotSupportedError"
    );
}

#[test]
fn static_range_keeps_its_boundary_points() {
    let mut page = page("<!doctype html><p id=p>abcd</p>");
    let output = run(
        &mut page,
        r#"
        var text = document.getElementById("p").firstChild;
        var range = new StaticRange({
          startContainer: text, startOffset: 1,
          endContainer: text, endOffset: 3
        });
        var kept = [
          range.startContainer === text, range.startOffset,
          range.endContainer === text, range.endOffset,
          range.collapsed, "startOffset" in Object.getPrototypeOf(range),
          range instanceof StaticRange
        ].join(",");
        var threw = [];
        try { new StaticRange(); } catch (error) { threw.push(error.name); }
        var missing = document.createElement("p");
        try {
          new StaticRange({ startContainer: text, startOffset: 9,
                            endContainer: text, endOffset: 1 });
        } catch (error) { threw.push(error.name); }
        try {
          new StaticRange({ startContainer: document.doctype, startOffset: 0,
                            endContainer: text, endOffset: 1 });
        } catch (error) { threw.push(error.name); }
        [kept, threw.join(",")].join("|")
        "#,
    );
    assert_eq!(
        output,
        "true,1,true,3,false,true,true|TypeError,IndexSizeError,InvalidNodeTypeError"
    );
}

#[test]
fn a_live_range_follows_the_tree_and_the_data() {
    let mut page = page("<div id=c><b>x</b><i>y</i></div>");
    let output = run(
        &mut page,
        r#"
        var c = document.getElementById("c");
        var range = document.createRange();
        range.setStart(c, 1);
        range.setEnd(c, 2);
        c.insertBefore(document.createElement("u"), c.firstChild);
        var afterInsert = range.startOffset + "," + range.endOffset;
        c.removeChild(c.firstChild);
        var afterRemove = range.startOffset + "," + range.endOffset;
        var inside = document.createRange();
        inside.selectNodeContents(c.lastChild);
        c.removeChild(c.lastChild);
        [afterInsert, afterRemove, inside.collapsed,
         inside.startContainer === c, inside.startOffset].join("|")
        "#,
    );
    assert_eq!(output, "2,3|1,2|true|true|1");
}

#[test]
fn a_data_change_moves_the_boundaries_of_a_live_range() {
    let mut page = page("<p id=p></p>");
    let output = run(
        &mut page,
        r#"
        var text = document.createTextNode("abcdef");
        document.getElementById("p").appendChild(text);
        var range = document.createRange();
        range.setStart(text, 4);
        range.setEnd(text, 6);
        text.deleteData(0, 2);
        var deleted = range.startOffset + "," + range.endOffset;
        text.insertData(1, "XY");
        var inserted = range.startOffset + "," + range.endOffset;
        text.appendData("!");
        var appended = range.startOffset + "," + range.endOffset;
        [deleted, inserted, appended, range.toString()].join("|")
        "#,
    );
    assert_eq!(output, "2,4|4,6|4,6|ef");
}

#[test]
fn split_text_moves_the_boundary_to_the_new_node() {
    let mut page = page("<p id=p></p>");
    let output = run(
        &mut page,
        r#"
        var text = document.createTextNode("abcdef");
        document.getElementById("p").appendChild(text);
        var range = document.createRange();
        range.setStart(text, 1);
        range.setEnd(text, 4);
        var atCut = document.createRange();
        atCut.setStart(text, 2);
        atCut.setEnd(text, 2);
        var tail = text.splitText(2);
        [text.data, tail.data, range.startContainer === text, range.startOffset,
         range.endContainer === tail, range.endOffset,
         atCut.startContainer === text, atCut.startOffset].join("|")
        "#,
    );
    assert_eq!(output, "ab|cdef|true|1|true|2|true|2");
}

#[test]
fn normalize_merges_the_text_nodes_and_moves_the_range() {
    let mut page = page("<p id=p></p>");
    let output = run(
        &mut page,
        r#"
        var p = document.getElementById("p");
        var first = document.createTextNode("ab");
        var empty = document.createTextNode("");
        var last = document.createTextNode("cd");
        p.appendChild(first);
        p.appendChild(empty);
        p.appendChild(last);
        var range = document.createRange();
        range.setStart(first, 1);
        range.setEnd(last, 1);
        p.normalize();
        [p.childNodes.length, p.firstChild.data, range.startContainer === p.firstChild,
         range.startOffset, range.endContainer === p.firstChild, range.endOffset].join("|")
        "#,
    );
    assert_eq!(output, "1|abcd|true|1|true|3");
}

#[test]
fn compare_boundary_points_converts_how_like_an_unsigned_short() {
    let mut page = page("<p id=p>abcd</p>");
    let output = run(
        &mut page,
        r#"
        var text = document.getElementById("p").firstChild;
        var range = document.createRange();
        range.setStart(text, 0);
        range.setEnd(text, 4);
        var other = document.createRange();
        other.setStart(text, 2);
        other.setEnd(text, 4);
        var cases = [
          [0, -1], ["0", -1], [null, -1], [false, -1], ["", -1], [NaN, -1],
          [undefined, -1], [65536, -1], ["6.5536e4", -1], [-65536, -1],
          [Infinity, -1], [-Infinity, -1], [0.5, -1], [-0.5, -1],
          ["quasit", -1],
          [true, 1], [1, 1], [1.5, 1], [65537, 1],
          [2, 0], ["2", 0], [2.5, 0], [65538, 0],
          [3, -1], ["3", -1], [3.5, -1], [65539, -1],
          [4, "NotSupportedError"], [-1, "NotSupportedError"],
          [5, "NotSupportedError"], [65535, "NotSupportedError"],
          [72.5, "NotSupportedError"], [-72.5, "NotSupportedError"],
          [4.5, "NotSupportedError"]
        ];
        var results = cases.map(function (pair) {
          try {
            return range.compareBoundaryPoints(pair[0], other);
          } catch (error) {
            return error.name;
          }
        });
        var expected = cases.map(function (pair) { return pair[1]; });
        [results.join(","), results.join(",") === expected.join(",")].join("|")
        "#,
    );
    let (results, equal) = output.split_once('|').expect("two parts");
    assert_eq!(equal, "true", "results were {results}");
}

#[test]
fn compare_boundary_points_reads_the_argument_range_first() {
    let mut page = page("<p id=p>abcd</p>");
    let output = run(
        &mut page,
        r#"
        var text = document.getElementById("p").firstChild;
        var range = document.createRange();
        range.setStart(text, 1);
        range.setEnd(text, 3);
        var other = document.createRange();
        other.setStart(text, 2);
        other.setEnd(text, 4);
        text.insertData(0, "xy");
        var compared = [
          range.compareBoundaryPoints(Range.START_TO_START, other),
          range.compareBoundaryPoints(Range.END_TO_END, other)
        ].join(",");
        [compared, range.startOffset, range.endOffset,
         other.startOffset, other.endOffset].join("|")
        "#,
    );
    assert_eq!(output, "-1,-1|3|5|4|6");
}

#[test]
fn compare_boundary_points_rejects_two_documents() {
    let mut page = page("<p id=p>abcd</p>");
    let output = run(
        &mut page,
        r#"
        var range = document.createRange();
        range.selectNodeContents(document.getElementById("p"));
        var foreign = document.implementation.createHTMLDocument("x");
        var other = foreign.createRange();
        other.selectNodeContents(foreign.body);
        var threw = "";
        try { range.compareBoundaryPoints(Range.START_TO_START, other); }
        catch (error) { threw = error.name + "," + error.code; }
        [threw, range.compareBoundaryPoints(0, range)].join("|")
        "#,
    );
    assert_eq!(output, "WrongDocumentError,4|0");
}

#[test]
fn a_text_write_clamps_the_offsets_of_a_live_range() {
    let mut page = page("<p id=p>text</p>");
    let output = run(
        &mut page,
        r#"
        var p = document.getElementById("p");
        var text = p.firstChild;
        function bounds(range) { return range.startOffset + ":" + range.endOffset; }

        // A write through `textContent` shortens the data under a range.
        var shorter = document.createRange();
        shorter.setStart(text, 0);
        shorter.setEnd(text, 4);
        text.textContent = "x";
        var afterShorter = bounds(shorter);

        // A write through `data` empties the data.
        var other = document.createTextNode("text");
        p.appendChild(other);
        var inside = document.createRange();
        inside.setStart(other, 1);
        inside.setEnd(other, 3);
        other.data = "";
        var afterEmpty = bounds(inside);

        // A write through `nodeValue` grows the data: a valid offset stays.
        var third = document.createTextNode("ab");
        p.appendChild(third);
        var grown = document.createRange();
        grown.setStart(third, 1);
        grown.setEnd(third, 2);
        third.nodeValue = "abcd";
        var afterGrown = bounds(grown);

        // A range that surrounds the element keeps its own boundaries.
        var around = document.createRange();
        around.setStart(p, 0);
        around.setEnd(p, 2);
        text.textContent = "";
        var afterAround = bounds(around);

        [afterShorter, afterEmpty, afterGrown, afterAround].join("|")
        "#,
    );
    assert_eq!(output, "0:0|0:0|0:0|0:2");
}
