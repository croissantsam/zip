//! The `document` object and its creator methods.
//!
//! See `super` for the feature-module contract.
//!
//! A document is a root of the store, and the store holds one root per
//! document: `document` is the page root and `document.implementation` can
//! make another one. The object of a document is built once per root, with the
//! same own methods, so every document of the page answers the same calls. The
//! getters read the root the property was taken from, and a call reads the
//! root of its receiver.

use super::super::dom;
use super::super::{with_session, with_session_mut};
use super::support::*;
use super::wrapper;
use super::wrapper::*;
use v8::{
    FunctionCallbackArguments, Local, Name, Object, PinScope, PropertyCallbackArguments,
    ReturnValue, Value,
};
use zip_dom::NodeId;

/// The JavaScript side of the document: the `Document` interface, the
/// `ownerDocument` getter and the tree roots.
const CLASSES: &str = r#"
(function () {
  'use strict';

  if (globalThis.__zipDocumentClasses === true) {
    return;
  }
  globalThis.__zipDocumentClasses = true;

  function Document() {
    if (new.target === undefined) {
      throw new TypeError("Document is not constructible without 'new'");
    }
    return globalThis.__zipNewDocument();
  }
  Object.setPrototypeOf(Document.prototype, Node.prototype);
  Object.defineProperty(Document.prototype, Symbol.toStringTag, {
    value: 'Document', configurable: true
  });
  globalThis.Document = Document;

  // The document of a node is the root of its tree. A node that hangs under no
  // document root belongs to the page document, which covers a detached node
  // and the contents of a detached fragment.
  function documentOf(node) {
    if (node.nodeType === 9) {
      return null;
    }
    var top = node;
    while (top.parentNode !== null) {
      top = top.parentNode;
    }
    if (top !== node && top.nodeType === 9) {
      return globalThis.__zipDocumentObject(top);
    }
    return globalThis.document;
  }

  Object.defineProperty(Node.prototype, 'ownerDocument', {
    get: function () { return documentOf(this); },
    configurable: true
  });
})();
"#;

/// Builds the `document` object of the page.
pub(crate) fn document_object<'s>(scope: &mut PinScope<'s, '_>) -> Local<'s, Object> {
    let Some(root) = with_session(|session| session.document.root()) else {
        return Object::new(scope);
    };
    document_object_for(scope, root)
}

/// Builds the `document` object of `root`, with every method it needs.
///
/// The wrapper of one node is cached, so a second call for the same root
/// returns the same object.
pub(crate) fn document_object_for<'s>(
    scope: &mut PinScope<'s, '_>,
    root: NodeId,
) -> Local<'s, Object> {
    // The wrapper is cached by node, and the installers below compile their
    // JavaScript, so a second call for the same root must return the cached
    // object without installing anything again. `ownerDocument` reads this on
    // every call, and a test file reads it many times per test.
    if let Some(existing) = wrapper::cached_node(scope, root)
        && is_document_object(scope, existing)
    {
        return existing;
    }
    // The classes and the module hooks belong to the realm, not to one
    // document, and they compile their JavaScript. A second document must not
    // install them again: `dom/common.js` creates two documents per test.
    let realm_installed = realm_surface(scope);
    if !realm_installed {
        install_classes(scope);
    }
    let document = node_object(scope, root);
    set_prototype_to_document(scope, document);
    set_function(scope, document, "write", document_write);
    set_function(scope, document, "createElement", document_create_element);
    set_function(
        scope,
        document,
        "createElementNS",
        document_create_element_ns,
    );
    set_function(scope, document, "createComment", document_create_comment);
    set_function(scope, document, "createTextNode", document_create_text);
    set_function(
        scope,
        document,
        "createProcessingInstruction",
        document_create_processing_instruction,
    );
    set_function(
        scope,
        document,
        "createCDATASection",
        document_create_cdata_section,
    );
    set_function(
        scope,
        document,
        "createDocumentFragment",
        document_create_fragment,
    );
    set_function(scope, document, "adoptNode", document_adopt_node);
    set_function(
        scope,
        document,
        "getElementById",
        document_get_element_by_id,
    );
    set_getter_setter(
        scope,
        document,
        "title",
        document_get_title,
        document_set_title,
    );
    set_getter(scope, document, "contentType", document_get_content_type);
    set_getter(scope, document, "body", document_get_body);
    set_getter(scope, document, "head", document_get_head);
    set_getter(scope, document, "doctype", document_get_doctype);
    set_getter(
        scope,
        document,
        "documentElement",
        document_get_document_element,
    );
    install_parent_node(scope, document);
    if !realm_installed {
        let global = scope.get_current_context().global(scope);
        set_function(scope, global, "__zipNewDocument", document_new);
        set_function(scope, global, "__zipDocumentObject", document_of_node);
        set_function(
            scope,
            global,
            "__zipCreateHTMLDocument",
            create_html_document,
        );
        set_function(scope, global, "__zipCreateDocument", create_document);
        set_function(
            scope,
            global,
            "__zipCreateDocumentType",
            create_document_type,
        );
        // These three compile JavaScript, and what they install belongs to the
        // realm, not to one document.
        super::super::range::install_document(scope, document);
        super::super::iterator::install_document(scope, document);
        super::super::processing::install_document(scope, document);
        mark_realm_surface(scope);
    }
    // These only set functions on the object, so every document gets them.
    super::super::mutation::install_document(scope, document);
    super::super::selection::install_document(scope, document);
    super::super::collections::install_document(scope, document);
    super::super::tokens::install_document(scope, document);
    super::super::attrs::install_document(scope, document);
    super::super::namespaces::install_document(scope, document);
    super::super::implementation::install_document(scope, document);
    super::super::interfaces::install_document(scope, document);
    super::super::dataset::install_document(scope, document);
    super::super::order::install_document(scope, document);
    super::super::style::install_document(scope, document);
    super::super::parser::install_document(scope, document);
    super::super::traversal::install_factory(
        scope,
        document,
        "createTreeWalker",
        "__zipCreateTreeWalker",
    );
    super::super::traversal::install_factory(scope, document, "createRange", "__zipCreateRange");
    mark_document_object(scope, document);
    document
}

/// The name of the property that marks the realm surface as installed.
const REALM_SURFACE: &str = "__zipRealmSurface";

/// The name of the property that marks a wrapper as a built document object.
const DOCUMENT_OBJECT: &str = "__zipDocumentObjectBuilt";

/// Returns whether `object` already carries the document methods.
///
/// A root node can have a plain wrapper, for example the one the parser creates
/// before it hands the root over, so the cache alone does not say that the
/// document object is ready.
fn is_document_object(scope: &mut PinScope<'_, '_>, object: Local<'_, Object>) -> bool {
    let Some(key) = string(scope, DOCUMENT_OBJECT) else {
        return false;
    };
    object
        .get(scope, key.into())
        .is_some_and(|value| value.is_true())
}

/// Marks `object` as a built document object.
fn mark_document_object(scope: &mut PinScope<'_, '_>, object: Local<'_, Object>) {
    if let Some(key) = string(scope, DOCUMENT_OBJECT) {
        object.set(scope, key.into(), v8::Boolean::new(scope, true).into());
    }
}

/// Returns whether the realm classes and module hooks are already installed.
fn realm_surface(scope: &mut PinScope<'_, '_>) -> bool {
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, REALM_SURFACE) else {
        return false;
    };
    global
        .get(scope, key.into())
        .is_some_and(|value| value.is_true())
}

/// Marks the realm classes and module hooks as installed.
fn mark_realm_surface(scope: &mut PinScope<'_, '_>) {
    let global = scope.get_current_context().global(scope);
    if let Some(key) = string(scope, REALM_SURFACE) {
        global.set(scope, key.into(), v8::Boolean::new(scope, true).into());
    }
}

/// Runs the `Document` constructor: a new, empty XML document.
fn document_new(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(root) = with_session_mut(|session| session.document.create_document(false)) else {
        return;
    };
    return_value.set(document_object_for(scope, root).into());
}

/// Returns the document object of a document wrapper.
fn document_of_node(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(object) = arguments.get(0).to_object(scope) else {
        return;
    };
    let Some(node) = node_from_object(scope, object) else {
        return;
    };
    let is_root = with_session(|session| session.document.is_document_root(node)).unwrap_or(false);
    if !is_root {
        return;
    }
    return_value.set(document_object_for(scope, node).into());
}

/// Runs `DOMImplementation.createHTMLDocument`.
///
/// The document has a doctype, `html`, `head`, an optional `title` in the head
/// and `body`, in that order, as the DOM standard says.
fn create_html_document(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let title = arguments.get(0).to_rust_string_lossy(scope);
    let root = with_session_mut(|session| build_html_document(&mut session.document, &title));
    if let Some(Some(root)) = root {
        return_value.set(document_object_for(scope, root).into());
    }
}

/// Creates an HTML document with `title` in its head.
fn build_html_document(document: &mut zip_dom::Document, title: &str) -> Option<NodeId> {
    let root = document.create_document(true);
    let doctype = document.create_doctype(zip_dom::Doctype::new("html"));
    document.append_child(root, doctype).ok()?;
    let html = document.create_element("html");
    document.append_child(root, html).ok()?;
    let head = document.create_element("head");
    document.append_child(html, head).ok()?;
    if !title.is_empty() {
        let title_node = document.create_element("title");
        document.append_child(head, title_node).ok()?;
        document.append_text(title_node, title).ok()?;
    }
    let body = document.create_element("body");
    document.append_child(html, body).ok()?;
    Some(root)
}

/// Runs `DOMImplementation.createDocumentType`.
///
/// The doctype is a detached node; `createDocument` attaches it when a caller
/// passes it back.
fn create_document_type(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let name = arguments.get(0).to_rust_string_lossy(scope);
    if !super::super::namespaces::is_valid_name(&name) {
        throw_dom_exception(
            scope,
            "InvalidCharacterError",
            "the doctype name is not a valid name",
        );
        return;
    }
    let public_id = arguments.get(1).to_rust_string_lossy(scope);
    let system_id = arguments.get(2).to_rust_string_lossy(scope);
    let optional = |value: String| (!value.is_empty()).then(|| value.into_boxed_str());
    let doctype = zip_dom::Doctype::with_ids(
        name.into_boxed_str(),
        optional(public_id),
        optional(system_id),
    );
    let node = with_session_mut(|session| session.document.create_doctype(doctype));
    if let Some(node) = node {
        return_value.set(node_object(scope, node).into());
    }
}

/// Runs `DOMImplementation.createDocument`.
///
/// The result is an XML document. A qualified name gives it a root element;
/// the third argument, a doctype, is accepted and ignored.
fn create_document(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let namespace = arguments.get(0).to_rust_string_lossy(scope);
    let qualified = arguments.get(1).to_rust_string_lossy(scope);
    let doctype = arguments
        .get(2)
        .to_object(scope)
        .and_then(|object| node_from_object(scope, object))
        .filter(|node| {
            with_session(|session| {
                session
                    .document
                    .node(*node)
                    .is_some_and(|node| matches!(node.data(), zip_dom::NodeData::Doctype(_)))
            })
            .unwrap_or(false)
        });
    let parts = if qualified.is_empty() {
        None
    } else {
        match super::super::namespaces::parse_qualified_name(&namespace, &qualified) {
            Ok(parts) => Some(parts),
            Err(name) => {
                throw_dom_exception(scope, name, "the name is not a valid qualified name");
                return;
            }
        }
    };
    let root = with_session_mut(|session| {
        let document = &mut session.document;
        let root = document.create_document(false);
        if let Some(doctype) = doctype {
            document.append_child(root, doctype).ok()?;
        }
        if let Some((prefix, local)) = parts {
            let element = document.create_element_ns(&namespace, prefix.as_deref(), &local);
            document.append_child(root, element).ok()?;
        }
        Some(root)
    });
    if let Some(Some(root)) = root {
        return_value.set(document_object_for(scope, root).into());
    }
}

/// Compiles the JavaScript side of the document once per realm.
fn install_classes(scope: &mut PinScope<'_, '_>) {
    let source = v8::String::new(scope, CLASSES);
    let script = source.and_then(|source| v8::Script::compile(scope, source, None));
    if let Some(script) = script {
        script.run(scope);
    }
}

/// Gives a document wrapper the `Document` interface as its prototype.
fn set_prototype_to_document(scope: &mut PinScope<'_, '_>, document: Local<'_, Object>) {
    let global = scope.get_current_context().global(scope);
    let Some(name) = string(scope, "Document") else {
        return;
    };
    let Some(interface) = global
        .get(scope, name.into())
        .and_then(|value| value.to_object(scope))
    else {
        return;
    };
    let Some(prototype_name) = string(scope, "prototype") else {
        return;
    };
    let Some(prototype) = interface.get(scope, prototype_name.into()) else {
        return;
    };
    document.set_prototype(scope, prototype);
}

/// Returns the document root of a receiver, with the page root as fallback.
fn root_of_receiver(scope: &PinScope<'_, '_>, receiver: Local<'_, Object>) -> Option<NodeId> {
    let node = node_from_object(scope, receiver);
    let root = node.filter(|node| {
        with_session(|session| session.document.is_document_root(*node)).unwrap_or(false)
    });
    root.or_else(|| with_session(|session| session.page))
}

/// Adds the `ParentNode` queries to a document or fragment wrapper.
pub(crate) fn install_parent_node(scope: &mut PinScope<'_, '_>, object: Local<'_, Object>) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipParentNode") else {
        return;
    };
    let Some(methods) = global
        .get(scope, key.into())
        .and_then(|it| it.to_object(scope))
    else {
        return;
    };
    for name in ["querySelector", "querySelectorAll", "append", "prepend"] {
        let Some(name_key) = string(scope, name) else {
            continue;
        };
        let Some(value) = methods.get(scope, name_key.into()) else {
            continue;
        };
        object.set(scope, name_key.into(), value);
    }
}

/// Runs `document.write`.
///
/// Only the page document has a parser, so a write on another document does
/// nothing.
pub(crate) fn document_write(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let mut text = String::new();
    for index in 0..arguments.length() {
        let value = arguments.get(index);
        text.push_str(&value.to_rust_string_lossy(scope));
    }
    let bytes = text.len();
    let page = with_session(|session| session.page);
    if root_of_receiver(scope, arguments.this()) != page {
        return;
    }

    let result = with_session_mut(|session| {
        session.writes += 1;
        session.bytes += bytes;
        dom::write_html(&mut session.document, &text)
    });

    if let Some(Err(error)) = result {
        throw_dom_error(scope, error);
    }
}

/// Runs `document.createElement`.
pub(crate) fn document_create_element(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let name = arguments.get(0).to_rust_string_lossy(scope);
    if !super::super::namespaces::is_valid_name(&name) {
        throw_dom_exception(
            scope,
            "InvalidCharacterError",
            "the tag name is not a valid name",
        );
        return;
    }
    let root = root_of_receiver(scope, arguments.this());
    let html = root
        .and_then(|root| with_session(|session| session.document.is_html_document(root)))
        .unwrap_or(true);
    let node = with_session_mut(|session| {
        if html {
            session.document.create_element(&name)
        } else {
            session.document.create_element_ns("", None, &name)
        }
    });
    if let Some(node) = node {
        return_value.set(node_object(scope, node).into());
    }
}

/// Runs `document.createElementNS`.
pub(crate) fn document_create_element_ns(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let namespace_value = arguments.get(0);
    let namespace = if namespace_value.is_null_or_undefined() {
        String::new()
    } else {
        namespace_value.to_rust_string_lossy(scope)
    };
    let qualified = arguments.get(1).to_rust_string_lossy(scope);
    let (prefix, local_name) =
        match super::super::namespaces::parse_qualified_name(&namespace, &qualified) {
            Ok(parts) => parts,
            Err(name) => {
                throw_dom_exception(scope, name, "the name or the namespace is not valid");
                return;
            }
        };
    let node = with_session_mut(|session| {
        session
            .document
            .create_element_ns(&namespace, prefix.as_deref(), &local_name)
    });
    if let Some(node) = node {
        return_value.set(node_object(scope, node).into());
    }
}

/// Runs `document.createComment`.
pub(crate) fn document_create_comment(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let text = arguments.get(0).to_rust_string_lossy(scope);
    let node = with_session_mut(|session| session.document.create_comment(&text));
    if let Some(node) = node {
        return_value.set(node_object(scope, node).into());
    }
}

/// Runs `document.createTextNode`.
pub(crate) fn document_create_text(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let text = arguments.get(0).to_rust_string_lossy(scope);
    let node = with_session_mut(|session| session.document.create_text(&text));
    if let Some(node) = node {
        return_value.set(node_object(scope, node).into());
    }
}

/// Runs `document.createCDATASection`.
///
/// The store has no CDATA node kind, so the section is a text node. The
/// character data and the tree behaviour are the ones of a section, and
/// `nodeType` stays the one of a text node.
pub(crate) fn document_create_cdata_section(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let root = root_of_receiver(scope, arguments.this());
    let html = root
        .and_then(|root| with_session(|session| session.document.is_html_document(root)))
        .unwrap_or(true);
    if html {
        throw_dom_exception(
            scope,
            "NotSupportedError",
            "an HTML document has no CDATA section",
        );
        return;
    }
    let data = arguments.get(0).to_rust_string_lossy(scope);
    let node = with_session_mut(|session| session.document.create_text(&data));
    if let Some(node) = node {
        return_value.set(node_object(scope, node).into());
    }
}

/// Runs `document.createProcessingInstruction`.
pub(crate) fn document_create_processing_instruction(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let target = arguments.get(0).to_rust_string_lossy(scope);
    let data = arguments.get(1).to_rust_string_lossy(scope);
    let node = with_session_mut(|session| {
        dom::create_processing_instruction(&mut session.document, &target, &data)
    });
    if let Some(node) = node {
        return_value.set(node_object(scope, node).into());
    }
}

/// Runs `document.createDocumentFragment`.
pub(crate) fn document_create_fragment(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let node = with_session_mut(|session| dom::create_fragment(&mut session.document));
    if let Some(node) = node {
        let object = node_object(scope, node);
        install_parent_node(scope, object);
        return_value.set(object.into());
    }
}

/// Runs `document.adoptNode`.
///
/// Ownership follows the tree in this store, so adopting a node means taking
/// it out of its parent. A detached node reports no document until it joins
/// one, which is the known gap of this design.
pub(crate) fn document_adopt_node(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        throw_type_error(scope, "adoptNode needs a node");
        return;
    };
    if with_session(|session| session.document.is_document_root(node)).unwrap_or(false) {
        throw_dom_exception(
            scope,
            "HierarchyRequestError",
            "a document cannot be adopted",
        );
        return;
    }
    let root = root_of_receiver(scope, arguments.this());
    if root.is_some() {
        with_session_mut(|session| {
            if let Some(parent) = session.document.node(node).and_then(|node| node.parent()) {
                let _ = session.document.remove_child(parent, node);
            }
        });
    }
    return_value.set(node_object(scope, node).into());
}

/// Runs `document.getElementById`.
pub(crate) fn document_get_element_by_id(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let id = arguments.get(0).to_rust_string_lossy(scope);
    let root = root_of_receiver(scope, arguments.this());
    let node = with_session(|session| match root {
        Some(root) if root != session.page => session.document.find_by_id_of(root, &id),
        _ => dom::find_by_id(&session.document, &id),
    })
    .flatten();
    match node {
        Some(node) => return_value.set(node_object(scope, node).into()),
        None => return_value.set(v8::null(scope).into()),
    }
}

/// Reads `document.contentType`.
pub(crate) fn document_get_content_type(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let root = root_of_receiver(scope, arguments.holder());
    let content_type = with_session(|session| {
        root.and_then(|root| session.document.content_type(root))
            .unwrap_or("text/html")
    })
    .unwrap_or("text/html");
    if let Some(content_type) = string(scope, content_type) {
        return_value.set(content_type.into());
    }
}

/// Reads `document.title`.
pub(crate) fn document_get_title(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let root = root_of_receiver(scope, arguments.holder());
    let title = with_session(|session| {
        root.and_then(|root| session.document.title_of(root))
            .unwrap_or_default()
    })
    .unwrap_or_default();
    if let Some(title) = string(scope, &title) {
        return_value.set(title.into());
    }
}

/// Writes `document.title`.
pub(crate) fn document_set_title(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    value: Local<'_, Value>,
    arguments: PropertyCallbackArguments<'_>,
    _return_value: ReturnValue<'_, ()>,
) {
    let title = value.to_rust_string_lossy(scope);
    let Some(root) = root_of_receiver(scope, arguments.holder()) else {
        return;
    };
    let result = with_session_mut(|session| match root == session.page {
        true => dom::set_title(&mut session.document, &title),
        false => session.document.set_title_of(root, &title),
    });
    if let Some(Err(error)) = result {
        throw_dom_error(scope, error);
    }
}

/// Reads `document.body`.
pub(crate) fn document_get_body(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    read_child_element(scope, arguments, "body", &mut return_value);
}

/// Reads `document.head`.
pub(crate) fn document_get_head(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    read_child_element(scope, arguments, "head", &mut return_value);
}

/// Reads one named element of the document body surface.
fn read_child_element(
    scope: &mut PinScope<'_, '_>,
    arguments: PropertyCallbackArguments<'_>,
    name: &str,
    return_value: &mut ReturnValue<'_, Value>,
) {
    let root = root_of_receiver(scope, arguments.holder());
    let node =
        with_session(|session| root.and_then(|root| session.document.find_element_of(root, name)))
            .flatten();
    match node {
        Some(node) => return_value.set(node_object(scope, node).into()),
        None => return_value.set(v8::null(scope).into()),
    }
}

/// Reads `document.doctype`.
pub(crate) fn document_get_doctype(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let root = root_of_receiver(scope, arguments.holder());
    let node = with_session(|session| match root {
        Some(root) if root != session.page => session.document.doctype_of(root),
        _ => dom::doctype(&session.document),
    })
    .flatten();
    match node {
        Some(node) => return_value.set(node_object(scope, node).into()),
        None => return_value.set(v8::null(scope).into()),
    }
}

/// Reads `document.documentElement`.
pub(crate) fn document_get_document_element(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let root = root_of_receiver(scope, arguments.holder());
    let node = with_session(|session| match root {
        Some(root) if root != session.page => session.document.document_element_of(root),
        _ => dom::document_element(&session.document),
    })
    .flatten();
    match node {
        Some(node) => return_value.set(node_object(scope, node).into()),
        None => return_value.set(v8::null(scope).into()),
    }
}
