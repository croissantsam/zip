//! Public DOM mutation and traversal tests.

use zip_dom::{Attribute, Doctype, Document, DomError, NodeId};

fn children(document: &Document, node: zip_dom::NodeId) -> Vec<zip_dom::NodeId> {
    match document.node(node) {
        Some(node) => node.children().to_vec(),
        None => Vec::new(),
    }
}

#[test]
fn builds_tree_with_parent_and_child_links() {
    let mut document = Document::new();
    let html = document.create_element("HTML");
    let body = document.create_element("body");
    document.append_child(document.root(), html).unwrap();
    document.append_child(html, body).unwrap();

    assert_eq!(document.node_count(), 3);
    assert_eq!(document.element_name(html), Some("html"));
    assert_eq!(document.node(body).unwrap().parent(), Some(html));
    assert_eq!(children(&document, html), vec![body]);
    assert!(document.node(document.root()).unwrap().is_document());
}

#[test]
fn rejects_invalid_mutations() {
    let mut document = Document::new();
    let first = document.create_element("div");
    let second = document.create_element("span");
    let text = document.create_text("hello");
    document.append_child(first, second).unwrap();

    assert!(matches!(
        document.append_child(document.root(), document.root()),
        Err(DomError::CannotAttachRoot)
    ));
    assert!(matches!(
        document.append_child(first, second),
        Err(DomError::AlreadyAttached(_))
    ));
    assert!(matches!(
        document.append_child(second, first),
        Err(DomError::Cycle)
    ));
    assert!(matches!(
        document.append_child(text, first),
        Err(DomError::NotContainer(_))
    ));
    assert!(matches!(
        document
            .append_child(first, text)
            .and_then(|()| document.append_child(text, first)),
        Err(DomError::NotContainer(_))
    ));
    assert!(matches!(
        document.append_child(first, first),
        Err(DomError::Cycle)
    ));
}

#[test]
fn merges_adjacent_text_and_ignores_comments_in_text_content() {
    let mut document = Document::new();
    let paragraph = document.create_element("p");
    document.append_child(document.root(), paragraph).unwrap();

    let first = document.append_text(paragraph, "Hello").unwrap();
    let second = document.append_text(paragraph, " world").unwrap();
    assert_eq!(first, second);
    let comment = document.create_comment("hidden");
    document.append_child(paragraph, comment).unwrap();

    assert_eq!(
        document.text_content(paragraph).as_deref(),
        Some("Hello world")
    );
    assert_eq!(document.node(paragraph).unwrap().children().len(), 2);
}

#[test]
fn attributes_update_in_place_and_ignore_ascii_case() {
    let mut document = Document::new();
    let image = document.create_element("img");
    document.set_attribute(image, "SRC", "a.png").unwrap();
    document.set_attribute(image, "alt", "A cat").unwrap();
    document.set_attribute(image, "src", "b.png").unwrap();

    let element = document.node(image).unwrap().as_element().unwrap();
    assert_eq!(element.attributes().len(), 2);
    assert_eq!(element.attribute("src"), Some("b.png"));
    assert_eq!(document.attribute(image, "ALT"), Some("A cat"));
    assert!(matches!(
        document.set_attribute(image, "", "bad"),
        Err(DomError::InvalidAttributeName)
    ));
    let text = document.create_text("x");
    assert!(matches!(
        document.set_attribute(text, "x", "y"),
        Err(DomError::NotElement(_))
    ));
}

#[test]
fn text_content_walks_the_whole_tree() {
    let mut document = Document::new();
    let html = document.create_element("html");
    let body = document.create_element("body");
    let heading = document.create_element("h1");
    document.append_child(document.root(), html).unwrap();
    document.append_child(html, body).unwrap();
    document.append_child(body, heading).unwrap();
    document.append_text(heading, "Title").unwrap();
    document.append_text(body, " body").unwrap();

    assert_eq!(
        document.text_content(document.root()).as_deref(),
        Some("Title body")
    );
}

#[test]
fn finds_the_first_title_element() {
    let mut document = Document::new();
    let html = document.create_element("html");
    let head = document.create_element("head");
    let title = document.create_element("title");
    document.append_child(document.root(), html).unwrap();
    document.append_child(html, head).unwrap();
    document.append_child(head, title).unwrap();
    document.append_text(title, "  Zip \n  title ").unwrap();
    assert_eq!(document.title().as_deref(), Some("Zip title"));
}

#[test]
fn creates_doctype_nodes() {
    let mut document = Document::new();
    let doctype = document.create_doctype(Doctype::new("html"));
    document.append_child(document.root(), doctype).unwrap();
    let data = document.node(doctype).unwrap().data();
    assert_eq!(data.as_doctype().unwrap().name(), "html");
    assert_eq!(document.text_content(doctype).as_deref(), Some(""));
}

#[test]
fn inserts_children_before_a_reference() {
    let mut document = Document::new();
    let list = document.create_element("ul");
    document.append_child(document.root(), list).unwrap();
    let first = document.create_element("li");
    let last = document.create_element("li");
    document.append_child(list, first).unwrap();
    document.append_child(list, last).unwrap();

    let head = document.create_element("li");
    let middle = document.create_element("li");
    let tail = document.create_element("li");
    document.insert_before(list, head, Some(first)).unwrap();
    document.insert_before(list, middle, Some(last)).unwrap();
    document.insert_before(list, tail, None).unwrap();

    assert_eq!(
        children(&document, list),
        vec![head, first, middle, last, tail]
    );
    assert_eq!(document.node(middle).unwrap().parent(), Some(list));
}

#[test]
fn insert_before_rejects_bad_references() {
    let mut document = Document::new();
    let parent = document.create_element("div");
    let other = document.create_element("div");
    let child = document.create_element("span");
    let loose = document.create_element("span");
    document.append_child(document.root(), parent).unwrap();
    document.append_child(document.root(), other).unwrap();

    assert!(matches!(
        document.insert_before(parent, child, Some(loose)),
        Err(DomError::NotAChild { .. })
    ));
    let missing = zip_dom::NodeId::from_raw(999).unwrap();
    assert!(matches!(
        document.insert_before(parent, child, Some(missing)),
        Err(DomError::UnknownNode(_))
    ));
    assert!(matches!(
        document.insert_before(document.root(), document.root(), None),
        Err(DomError::CannotAttachRoot)
    ));
    assert!(children(&document, parent).is_empty());
    assert_eq!(document.node(child).unwrap().parent(), None);
}

#[test]
fn removes_and_reattaches_a_child() {
    let mut document = Document::new();
    let parent = document.create_element("div");
    let child = document.create_element("p");
    document.append_child(document.root(), parent).unwrap();
    document.append_child(parent, child).unwrap();

    document.remove_child(parent, child).unwrap();
    assert_eq!(document.node(child).unwrap().parent(), None);
    assert!(children(&document, parent).is_empty());
    assert_eq!(document.node_count(), 3);
    assert!(matches!(
        document.remove_child(parent, child),
        Err(DomError::NotAChild { .. })
    ));

    document.append_child(parent, child).unwrap();
    assert_eq!(document.node(child).unwrap().parent(), Some(parent));
    assert_eq!(children(&document, parent), vec![child]);
}

#[test]
fn replaces_a_child_in_place() {
    let mut document = Document::new();
    let parent = document.create_element("div");
    let first = document.create_text("a");
    let second = document.create_text("b");
    document.append_child(document.root(), parent).unwrap();
    document.append_child(parent, first).unwrap();
    document.append_child(parent, second).unwrap();
    let replacement = document.create_element("em");

    document.replace_child(parent, replacement, first).unwrap();
    assert_eq!(children(&document, parent), vec![replacement, second]);
    assert_eq!(document.node(replacement).unwrap().parent(), Some(parent));
    assert_eq!(document.node(first).unwrap().parent(), None);

    document.replace_child(parent, second, second).unwrap();
    assert_eq!(children(&document, parent), vec![replacement, second]);

    let attached = document.create_element("b");
    document.append_child(parent, attached).unwrap();
    assert!(matches!(
        document.replace_child(parent, attached, replacement),
        Err(DomError::AlreadyAttached(_))
    ));

    let other = document.create_element("i");
    assert!(matches!(
        document.replace_child(parent, first, other),
        Err(DomError::NotAChild { .. })
    ));
    assert!(matches!(
        document.replace_child(parent, document.root(), replacement),
        Err(DomError::CannotAttachRoot)
    ));
    assert_eq!(
        children(&document, parent),
        vec![replacement, second, attached]
    );
}

#[test]
fn document_fragments_hold_detached_children() {
    let mut document = Document::new();
    let fragment = document.create_fragment();
    assert_ne!(fragment, document.root());
    assert!(
        document
            .node(fragment)
            .unwrap()
            .data()
            .is_document_fragment()
    );
    assert_eq!(document.node(fragment).unwrap().parent(), None);

    let text = document.append_text(fragment, "fragment").unwrap();
    let element = document.create_element("span");
    document.append_child(fragment, element).unwrap();

    assert_eq!(
        document.node(fragment).unwrap().children().to_vec(),
        vec![text, element]
    );
    assert_eq!(document.text_content(fragment).as_deref(), Some("fragment"));
    assert_eq!(document.node(text).unwrap().parent(), Some(fragment));

    document.remove_child(fragment, element).unwrap();
    assert_eq!(document.node(element).unwrap().parent(), None);
    document.append_child(fragment, element).unwrap();
    assert_eq!(document.node(element).unwrap().parent(), Some(fragment));
}

#[test]
fn clone_node_copies_shallow_and_deep() {
    let mut document = Document::new();
    let outer = document.create_element("div");
    document.set_attribute(outer, "id", "outer").unwrap();
    document.append_child(document.root(), outer).unwrap();
    let inner = document.create_element("p");
    document.set_attribute(inner, "class", "text").unwrap();
    document.append_child(outer, inner).unwrap();
    document.append_text(inner, "hi").unwrap();

    let shallow = document.clone_node(outer, false).unwrap();
    assert_ne!(shallow, outer);
    assert_eq!(document.node(shallow).unwrap().parent(), None);
    assert!(document.node(shallow).unwrap().children().is_empty());
    assert_eq!(document.attribute(shallow, "id"), Some("outer"));

    let deep = document.clone_node(outer, true).unwrap();
    assert_ne!(deep, outer);
    assert_eq!(document.node(deep).unwrap().children().len(), 1);
    let copied_inner = document.node(deep).unwrap().children()[0];
    assert_ne!(copied_inner, inner);
    assert_eq!(document.element_name(copied_inner), Some("p"));
    assert_eq!(document.attribute(copied_inner, "class"), Some("text"));
    assert_eq!(document.text_content(copied_inner).as_deref(), Some("hi"));
    let source_text = document.node(inner).unwrap().children()[0];
    let copied_text = document.node(copied_inner).unwrap().children()[0];
    assert_ne!(source_text, copied_text);
}

#[test]
fn clone_node_copies_each_node_kind() {
    let mut document = Document::new();
    let doctype = document.create_doctype(Doctype::with_ids(
        "html",
        Some("public".into()),
        Some("system".into()),
    ));
    let comment = document.create_comment("note");
    let text = document.create_text("body");
    let fragment = document.create_fragment();

    let doctype_copy = document.clone_node(doctype, false).unwrap();
    let copied = document.node(doctype_copy).unwrap().data();
    assert_eq!(copied.as_doctype().unwrap().public_id(), Some("public"));
    let comment_copy = document.clone_node(comment, false).unwrap();
    assert_eq!(
        document.node(comment_copy).unwrap().data().as_comment(),
        Some("note")
    );
    let text_copy = document.clone_node(text, false).unwrap();
    assert_eq!(
        document.node(text_copy).unwrap().data().as_text(),
        Some("body")
    );
    let fragment_copy = document.clone_node(fragment, false).unwrap();
    assert!(
        document
            .node(fragment_copy)
            .unwrap()
            .data()
            .is_document_fragment()
    );

    assert!(matches!(
        document.clone_node(document.root(), true),
        Err(DomError::CannotCloneDocument)
    ));
}

#[test]
fn set_data_replaces_character_data() {
    let mut document = Document::new();
    let text = document.create_text("before");
    let comment = document.create_comment("before");
    document.set_character_data(text, "after").unwrap();
    document.set_character_data(comment, "after").unwrap();
    assert_eq!(document.node(text).unwrap().data().as_text(), Some("after"));
    assert_eq!(
        document.node(comment).unwrap().data().as_comment(),
        Some("after")
    );

    let element = document.create_element("div");
    assert!(matches!(
        document.set_character_data(element, "x"),
        Err(DomError::NotCharacterData(_))
    ));
    let missing = NodeId::from_raw(999).unwrap();
    assert!(matches!(
        document.set_character_data(missing, "x"),
        Err(DomError::UnknownNode(_))
    ));
}

#[test]
fn attribute_nodes_attach_replace_and_remove() {
    let mut document = Document::new();
    let element = document.create_element("a");
    document
        .set_attribute_node(element, Attribute::new("href", "one"))
        .unwrap();
    let attribute = document.attribute_node(element, "HREF").unwrap();
    assert_eq!(attribute.name(), "href");
    assert_eq!(attribute.value(), "one");

    // A new attribute node with the same local name replaces the old one in place.
    document
        .set_attribute_node(element, Attribute::new("href", "two"))
        .unwrap();
    assert_eq!(
        document
            .node(element)
            .unwrap()
            .as_element()
            .unwrap()
            .attributes()
            .len(),
        1
    );
    assert_eq!(document.attribute(element, "href"), Some("two"));

    document.remove_attribute(element, "HREF").unwrap();
    assert_eq!(document.attribute(element, "href"), None);
    // Removing an attribute that is not there is not an error.
    document.remove_attribute(element, "href").unwrap();

    let text = document.create_text("x");
    assert!(matches!(
        document.set_attribute_node(text, Attribute::new("id", "x")),
        Err(DomError::NotElement(_))
    ));
    assert!(matches!(
        document.remove_attribute(text, "id"),
        Err(DomError::NotElement(_))
    ));
}
