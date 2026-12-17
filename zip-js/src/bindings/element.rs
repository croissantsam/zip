//! The element accessors: text, tag, name parts, id, class, `innerHTML` and attributes.
//!
//! See `super` for the feature-module contract.

use super::super::dom;
use super::super::{with_session, with_session_mut};
use super::support::*;
use super::wrapper::*;
use v8::{
    FunctionCallbackArguments, Local, Name, Object, PinScope, PropertyCallbackArguments,
    ReturnValue, Value,
};
use zip_dom::NodeId;

/// Reports whether `node` is a `template` element.
pub(crate) fn is_template_node(node: NodeId) -> bool {
    with_session(|session| {
        session
            .document
            .node(node)
            .and_then(|node| node.data().as_element())
            .is_some_and(|element| element.name() == "template")
    })
    .unwrap_or(false)
}

/// Reads the content of a `template` element.
///
/// The parser stores the content of a template as a fragment child of the
/// element, so the getter hands that fragment out and creates it on demand for
/// a template that no parser built.
pub(crate) fn element_get_content(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(element) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let contents = with_session_mut(|session| {
        let existing = session.document.node(element).and_then(|node| {
            node.children().iter().copied().find(|child| {
                dom::kind(&session.document, *child) == Some(dom::NodeKind::TemplateContents)
            })
        });
        if let Some(found) = existing {
            return Some(found);
        }
        let fragment = session.document.create_template_contents();
        session.document.append_child(element, fragment).ok()?;
        Some(fragment)
    })
    .flatten();
    if let Some(fragment) = contents {
        let object = node_object(scope, fragment);
        if let Some(key) = string(scope, "__zipIsTemplateContents") {
            object.set(scope, key.into(), v8::Boolean::new(scope, true).into());
        }
        // The content fragment of a template belongs to the template-contents
        // owner document of the document that holds the template. An explicit
        // adoption already put an owner on the wrapper, and that one stays.
        let owner_missing = string(scope, "__zipOwner").is_some_and(|key| {
            object
                .get(scope, key.into())
                .is_none_or(|value| value.is_undefined())
        });
        if owner_missing
            && let Some(document) = super::super::realm::node_document_of(element)
            && let Some(inert) = super::super::realm::template_contents_owner(document)
        {
            let owner = super::document::document_object_for(scope, inert);
            if let Some(key) = string(scope, "__zipOwner") {
                object.set(scope, key.into(), owner.into());
            }
        }
        return_value.set(object.into());
    }
}
/// Reads `textContent` of an element.
pub(crate) fn element_get_text(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let text =
        with_session(|session| dom::text_content(&session.document, node)).unwrap_or_default();
    if let Some(text) = string(scope, &text) {
        return_value.set(text.into());
    }
}
/// Writes `textContent` of an element.
pub(crate) fn element_set_text(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    value: Local<'_, Value>,
    arguments: PropertyCallbackArguments<'_>,
    _return_value: ReturnValue<'_, ()>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    // `textContent` is a nullable string, so `null` and `undefined` both empty
    // the node; only another value becomes text.
    let text = if value.is_null() || value.is_undefined() {
        String::new()
    } else {
        value.to_rust_string_lossy(scope)
    };
    let empty_text = text.is_empty();
    let observing = super::super::mutation::observing(scope);
    let before = if observing {
        session_children(node)
    } else {
        Vec::new()
    };
    match with_session_mut(|session| dom::set_text_content(&mut session.document, node, &text)) {
        Some(Ok(())) => {
            if observing {
                let after = session_children(node);
                // A node with no children keeps none when the text is empty, so
                // the write changes nothing and announces no record.
                if !(empty_text && before.is_empty()) {
                    super::super::mutation::announce_child_list(
                        scope, node, &after, &before, None, None,
                    );
                }
            }
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}
/// Returns the `tagName` of an element: its qualified name, uppercased only
/// when the element is in the HTML namespace and its tree belongs to an HTML
/// document.
///
/// A document made by `createDocument` is an XML document even when its root
/// element is in the XHTML namespace, so an element there keeps the case of
/// the name it was created with. A node whose tree is not rooted in a document,
/// such as an element of a fragment, keeps the HTML rule: `createElement`
/// makes an HTML element out of it.
pub(crate) fn tag_name(document: &zip_dom::Document, node: NodeId) -> String {
    tag_name_in(document, node, None)
}

/// Returns the `tagName` of an element, with the case rule of the document
/// that owns a detached node.
///
/// The store knows no document for a detached node, so the caller passes the
/// kind of the document its wrapper recorded; without it the HTML rule holds.
fn tag_name_in(document: &zip_dom::Document, node: NodeId, owner_is_html: Option<bool>) -> String {
    let Some(element) = document
        .node(node)
        .and_then(|node| node.data().as_element())
    else {
        return String::new();
    };
    let name = element.qualified_name();
    if element.namespace_uri() != zip_dom::Namespace::Html.uri() {
        return name.to_owned();
    }
    let html_document = document
        .document_of(node)
        .map(|root| document.is_html_document(root))
        .or(owner_is_html)
        .unwrap_or(true);
    if html_document {
        name.to_ascii_uppercase()
    } else {
        name.to_owned()
    }
}

/// Reports whether the document that made a detached node is an HTML one.
///
/// A creator notes its document on the wrapper as `__zipOwner`, so an element
/// made by an XHTML document keeps its case before it joins the tree.
fn owner_is_html_document(scope: &mut PinScope<'_, '_>, holder: Local<'_, Object>) -> Option<bool> {
    let key = v8::String::new(scope, "__zipOwner")?;
    let owner = holder.get(scope, key.into())?;
    if !owner.is_object() {
        return None;
    }
    let owner = owner.to_object(scope)?;
    let node = node_from_object(scope, owner)?;
    with_session(|session| session.document.is_html_document(node))
}
/// Reads `tagName`.
pub(crate) fn element_get_tag(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let owner = owner_is_html_document(scope, arguments.holder());
    let name =
        with_session(|session| tag_name_in(&session.document, node, owner)).unwrap_or_default();
    if let Some(name) = string(scope, &name) {
        return_value.set(name.into());
    }
}
/// Reads `namespaceURI`.
pub(crate) fn element_get_namespace_uri(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let uri = with_session(|session| {
        session
            .document
            .element_namespace_uri(node)
            .filter(|uri| !uri.is_empty())
            .map(str::to_owned)
    })
    .flatten();
    match uri.and_then(|uri| string(scope, &uri)) {
        Some(uri) => return_value.set(uri.into()),
        None => return_value.set(v8::null(scope).into()),
    }
}
/// Reads `prefix`.
pub(crate) fn element_get_prefix(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let prefix = with_session(|session| {
        let element = session.document.node(node)?.data().as_element()?;
        element.prefix().map(str::to_owned)
    })
    .flatten();
    match prefix.and_then(|prefix| string(scope, &prefix)) {
        Some(prefix) => return_value.set(prefix.into()),
        None => return_value.set(v8::null(scope).into()),
    }
}
/// Reads `localName`.
pub(crate) fn element_get_local_name(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let name = with_session(|session| {
        let element = session.document.node(node)?.data().as_element()?;
        Some(element.name().to_owned())
    })
    .flatten();
    if let Some(name) = name.and_then(|name| string(scope, &name)) {
        return_value.set(name.into());
    }
}
/// Reads `id`.
pub(crate) fn element_get_id(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let value = with_session(|session| {
        session
            .document
            .attribute(node, "id")
            .unwrap_or_default()
            .to_owned()
    })
    .unwrap_or_default();
    if let Some(value) = string(scope, &value) {
        return_value.set(value.into());
    }
}
/// Writes `id`.
pub(crate) fn element_set_id(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    value: Local<'_, Value>,
    arguments: PropertyCallbackArguments<'_>,
    _return_value: ReturnValue<'_, ()>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let value = super::dom_string(scope, value);
    write_attribute(scope, node, "id", &value, "id");
}
/// Reads `className`.
pub(crate) fn element_get_class(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let is_svg = with_session(|session| {
        session.document.element_namespace_uri(node) == Some("http://www.w3.org/2000/svg")
    })
    .unwrap_or(false);
    if is_svg && let Some(key) = string(scope, "__zipSvgClassGet") {
        let global = scope.get_current_context().global(scope);
        if let Some(function) = global.get(scope, key.into())
            && function.is_function()
        {
            let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
            let try_catch = try_catch.init();
            if let Some(result) = function.cast::<v8::Function>().call(
                &try_catch,
                global.into(),
                &[arguments.holder().into()],
            ) {
                return_value.set(result);
            }
            return;
        }
    }
    let value = with_session(|session| {
        session
            .document
            .attribute(node, "class")
            .unwrap_or_default()
            .to_owned()
    })
    .unwrap_or_default();
    if let Some(value) = string(scope, &value) {
        return_value.set(value.into());
    }
}
/// Writes `className`.
pub(crate) fn element_set_class(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    value: Local<'_, Value>,
    arguments: PropertyCallbackArguments<'_>,
    _return_value: ReturnValue<'_, ()>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let is_svg = with_session(|session| {
        session.document.element_namespace_uri(node) == Some("http://www.w3.org/2000/svg")
    })
    .unwrap_or(false);
    if is_svg && let Some(key) = string(scope, "__zipSvgClassSet") {
        let global = scope.get_current_context().global(scope);
        if let Some(function) = global.get(scope, key.into())
            && function.is_function()
        {
            let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
            let try_catch = try_catch.init();
            let holder = arguments.holder();
            function.cast::<v8::Function>().call(
                &try_catch,
                global.into(),
                &[holder.into(), value],
            );
            return;
        }
    }
    let value = value.to_rust_string_lossy(scope);
    write_attribute(scope, node, "class", &value, "class");
}
/// Returns whether the owner document of an element wrapper is an XML one.
fn owner_is_xml_document(scope: &mut PinScope<'_, '_>, holder: Local<'_, Object>) -> bool {
    if let Some(key) = string(scope, "__zipOwner")
        && let Some(owner) = holder.get(scope, key.into())
        && owner.is_object()
        && let Some(owner) = owner.to_object(scope)
    {
        return super::document::document_is_xml(scope, owner);
    }
    let Some(node) = node_from_object(scope, holder) else {
        return false;
    };
    let Some(root) = with_session(|session| session.document.root_of(node)).flatten() else {
        return false;
    };
    let owner = node_object(scope, root);
    super::document::document_is_xml(scope, owner)
}

/// Writes the serialized children of one node.
fn write_inner_html(
    scope: &mut PinScope<'_, '_>,
    node: NodeId,
    xml: bool,
    return_value: &mut ReturnValue<'_, Value>,
) {
    if xml {
        match with_session(|session| dom::inner_html_xml(&session.document, node)) {
            Some(Some(markup)) => {
                if let Some(markup) = string(scope, &markup) {
                    return_value.set(markup.into());
                }
            }
            Some(None) => throw_dom_exception(
                scope,
                "InvalidStateError",
                "the node cannot be serialized as XML",
            ),
            None => {}
        }
        return;
    }
    let markup =
        with_session(|session| dom::inner_html(&session.document, node)).unwrap_or_default();
    if let Some(markup) = string(scope, &markup) {
        return_value.set(markup.into());
    }
}

/// Reads `Element.prototype.innerHTML`.
pub(crate) fn element_get_inner_html(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let holder = arguments.holder();
    let Some(node) = node_from_object(scope, holder) else {
        return;
    };
    let xml = owner_is_xml_document(scope, holder);
    write_inner_html(scope, node, xml, &mut return_value);
}

/// Writes `Element.prototype.innerHTML`.
pub(crate) fn element_set_inner_html(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    value: Local<'_, Value>,
    arguments: PropertyCallbackArguments<'_>,
    _return_value: ReturnValue<'_, ()>,
) {
    let holder = arguments.holder();
    let Some(node) = node_from_object(scope, holder) else {
        return;
    };
    let html = if value.is_null() {
        String::new()
    } else {
        value.to_rust_string_lossy(scope)
    };
    let xml = owner_is_xml_document(scope, holder);
    apply_inner_html(scope, node, &html, xml);
}

/// Returns the serialized children of a node for the page global.
///
/// The second argument says whether the owner document is an XML one: the
/// getter then follows the XML fragment serialization algorithm.
pub(crate) fn inner_html(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        return;
    };
    let xml = arguments.get(1).is_true();
    write_inner_html(scope, node, xml, &mut return_value);
}
/// Runs `setAttribute`.
pub(crate) fn element_set_attribute(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.this()) else {
        return;
    };
    let name = arguments.get(0).to_rust_string_lossy(scope);
    let value = super::dom_string(scope, arguments.get(1));
    if !super::super::attrs::is_valid_attribute_name(&name) {
        throw_dom_exception(
            scope,
            "InvalidCharacterError",
            "the attribute name is not valid",
        );
        return;
    }
    let name = with_session(|session| dom::attribute_name(&session.document, node, &name))
        .unwrap_or_else(|| name.to_ascii_lowercase());
    // `setAttribute` changes the value of the first attribute whose qualified
    // name is `name`, in whatever namespace it sits, and creates a plain
    // attribute only when none carries that name.
    let existing = with_session(|session| {
        let element = session.document.node(node)?.data().as_element()?;
        element.attributes().iter().find_map(|attribute| {
            let matches = match attribute.prefix() {
                Some(prefix) => {
                    name.len() == prefix.len() + 1 + attribute.name().len()
                        && name[..prefix.len()].eq_ignore_ascii_case(prefix)
                        && name.as_bytes().get(prefix.len()) == Some(&b':')
                        && name[prefix.len() + 1..].eq_ignore_ascii_case(attribute.name())
                }
                None => name.eq_ignore_ascii_case(attribute.name()),
            };
            matches.then(|| {
                (
                    attribute.namespace().map(str::to_owned),
                    attribute.prefix().map(str::to_owned),
                    attribute.name().to_owned(),
                )
            })
        })
    })
    .flatten();
    match existing {
        Some((namespace, prefix, local)) => write_attribute_ns(
            scope,
            node,
            namespace.as_deref().unwrap_or(""),
            prefix.as_deref(),
            &local,
            &value,
            &name.to_ascii_lowercase(),
        ),
        None => write_attribute(scope, node, &name, &value, &name.to_ascii_lowercase()),
    }
}
/// Writes one namespaced attribute and announces the change to the observers.
fn write_attribute_ns(
    scope: &mut PinScope<'_, '_>,
    node: NodeId,
    namespace: &str,
    prefix: Option<&str>,
    local: &str,
    value: &str,
    record_name: &str,
) {
    let observing = super::super::mutation::observing(scope);
    let old = if observing {
        with_session(|session| {
            session
                .document
                .attribute(node, record_name)
                .map(str::to_owned)
        })
        .flatten()
    } else {
        None
    };
    match with_session_mut(|session| {
        session
            .document
            .set_attribute_ns(node, namespace, prefix, local, value)
    }) {
        Some(Ok(())) => {
            super::super::attrs::note_attribute_realm(scope, node, namespace, local);
            if !namespace.is_empty() && local.eq_ignore_ascii_case("href") {
                super::super::connection::script_attribute_changed(scope, node, local);
                super::super::connection::image_attribute_changed(scope, node, local);
            }
            if namespace.is_empty() {
                super::super::connection::script_attribute_changed(scope, node, local);
                super::super::connection::image_attribute_changed(scope, node, local);
                super::super::connection::meta_attribute_changed(scope, node, local);
                super::super::frame::attribute_changed(scope, node, local);
                super::super::svg::attribute_changed(scope, node, local);
                super::super::interfaces::form_control_attribute_changed(scope, node, local);
                notify_style_attribute(scope, node, local, value);
            }
            // Replacing a handler attribute such as `onwheel` keeps its
            // listener, which must read the new text on the next dispatch.
            if namespace.is_empty() {
                note_content_handler(scope, node, record_name, value);
            }
            if observing {
                super::super::mutation::announce_attribute(
                    scope,
                    node,
                    record_name,
                    old.as_deref(),
                );
            }
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}
/// Writes one attribute and announces the change to the observers.
pub(crate) fn write_attribute(
    scope: &mut PinScope<'_, '_>,
    node: NodeId,
    name: &str,
    value: &str,
    record_name: &str,
) {
    let observing = super::super::mutation::observing(scope);
    let old = if observing {
        with_session(|session| session.document.attribute(node, name).map(str::to_owned)).flatten()
    } else {
        None
    };
    match with_session_mut(|session| {
        session
            .document
            .set_attribute_preserving_case(node, name, value)
    }) {
        Some(Ok(())) => {
            super::super::attrs::note_attribute_realm(scope, node, "", name);
            super::super::connection::script_attribute_changed(scope, node, name);
            super::super::connection::image_attribute_changed(scope, node, name);
            super::super::connection::meta_attribute_changed(scope, node, name);
            super::super::frame::attribute_changed(scope, node, name);
            super::super::svg::attribute_changed(scope, node, name);
            super::super::interfaces::form_control_attribute_changed(scope, node, name);
            notify_style_attribute(scope, node, name, value);
            note_content_handler(scope, node, name, value);
            if observing {
                super::super::mutation::announce_attribute(
                    scope,
                    node,
                    record_name,
                    old.as_deref(),
                );
            }
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}

/// Tells the style module that an element attribute changed, so a CSS URL
/// in a style or presentation attribute starts its request.
fn notify_style_attribute(scope: &mut PinScope<'_, '_>, node: NodeId, name: &str, value: &str) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipStyleAttributeSet") else {
        return;
    };
    let Some(hook) = global
        .get(scope, key.into())
        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    let Some(name) = string(scope, name) else {
        return;
    };
    let Some(value) = string(scope, value) else {
        return;
    };
    let object = node_object(scope, node);
    let _ = hook.call(
        scope,
        global.into(),
        &[object.into(), name.into(), value.into()],
    );
}

/// Tells the event module that a content attribute changed.
///
/// An attribute method is an own property of each node object, not a member of a
/// prototype, so this hook lives at the one place every write passes: a handler
/// such as `onclick` is a listener as soon as its attribute is written, and an
/// event dispatched before the property is read still calls it. A realm without
/// the event module, such as a parser test, has no hook and nothing happens.
fn note_content_handler(scope: &mut PinScope<'_, '_>, node: NodeId, name: &str, value: &str) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipNoteContentHandler") else {
        return;
    };
    let Some(hook) = global
        .get(scope, key.into())
        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    let Some(name) = string(scope, name) else {
        return;
    };
    let Some(value) = string(scope, value) else {
        return;
    };
    let object = node_object(scope, node);
    let _ = hook.call(scope, object.into(), &[name.into(), value.into()]);
}
/// Replaces the children of an element with a parsed fragment.
///
/// `xml` selects the XML parser: a markup error then throws `SyntaxError` and
/// leaves the tree unchanged.
fn apply_inner_html(scope: &mut PinScope<'_, '_>, node: NodeId, html: &str, xml: bool) {
    let run_scripts = if xml {
        false
    } else {
        let object = node_object(scope, node);
        let raw_options: Local<'_, Value> = v8::undefined(scope).into();
        let options = super::super::positional::resolve_parser_options(
            scope,
            object,
            "innerHTML",
            raw_options,
        )
        .unwrap_or(raw_options);
        super::super::positional::option_flag(scope, options, "runScripts")
    };
    let observing = super::super::mutation::observing(scope);
    let before = if observing {
        session_children(node)
    } else {
        Vec::new()
    };
    let result = if xml {
        match with_session_mut(|session| dom::set_xml_inner_html(&mut session.document, node, html))
        {
            Some(Ok(true)) => Ok(()),
            Some(Ok(false)) => {
                throw_dom_exception(scope, "SyntaxError", "the markup is not well-formed XML");
                return;
            }
            Some(Err(error)) => Err(error),
            None => return,
        }
    } else {
        match with_session_mut(|session| dom::set_inner_html(&mut session.document, node, html)) {
            Some(Ok(())) => Ok(()),
            Some(Err(error)) => Err(error),
            None => return,
        }
    };
    match result {
        Ok(()) => {
            super::super::shadow::notify(scope, node);
            let added = session_children(node);
            if !run_scripts {
                for child in &added {
                    super::super::connection::mark_subtree(*child);
                }
            }
            super::super::custom_elements::upgrade_nodes(scope, &added);
            super::super::connection::post_connection(scope, node, &added);
            super::super::interfaces::form_inserted(scope, node);
            if observing {
                let after = session_children(node);
                // A node with no children keeps none when the text is empty, so
                // the write changes nothing and announces no record.
                if !before.is_empty() || !after.is_empty() {
                    super::super::mutation::announce_child_list(
                        scope, node, &after, &before, None, None,
                    );
                }
            }
        }
        Err(error) => throw_dom_error(scope, error),
    }
}

/// Replaces the children of an element for the page global.
///
/// The third argument says whether the owner document is an XML one: the
/// markup then parses as XML and a syntax error throws `SyntaxError`.
pub(crate) fn set_inner_html(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let html = arguments.get(1).to_rust_string_lossy(scope);
    let xml = arguments.get(2).is_true();
    apply_inner_html(scope, node, &html, xml);
}
/// Reads `Element.outerHTML`.
pub(crate) fn outer_html(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        return;
    };
    if arguments.get(1).is_true() {
        match with_session(|session| dom::outer_html_xml(&session.document, node)) {
            Some(Some(markup)) => {
                if let Some(markup) = string(scope, &markup) {
                    return_value.set(markup.into());
                }
            }
            Some(None) => throw_dom_exception(
                scope,
                "InvalidStateError",
                "the node cannot be serialized as XML",
            ),
            None => {}
        }
        return;
    }
    let markup =
        with_session(|session| dom::outer_html(&session.document, node)).unwrap_or_default();
    if let Some(markup) = string(scope, &markup) {
        return_value.set(markup.into());
    }
}

/// Runs the `Element.outerHTML` setter.
pub(crate) fn set_outer_html(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let html = arguments.get(1).to_rust_string_lossy(scope);
    let run_scripts = {
        let object = node_object(scope, node);
        let raw_options: Local<'_, Value> = v8::undefined(scope).into();
        let options = super::super::positional::resolve_parser_options(
            scope,
            object,
            "outerHTML",
            raw_options,
        )
        .unwrap_or(raw_options);
        super::super::positional::option_flag(scope, options, "runScripts")
    };
    let parent_kind = with_session(|session| {
        let document = &session.document;
        let parent = document.node(node).and_then(|node| node.parent())?;
        dom::kind(document, parent)
    })
    .flatten();
    if parent_kind == Some(dom::NodeKind::Document) {
        throw_dom_exception(
            scope,
            "NoModificationAllowedError",
            "the element is the root of a document",
        );
        return;
    }
    if parent_kind.is_none() {
        return;
    }
    let parent = with_session(|session| session.document.node(node).and_then(|node| node.parent()))
        .flatten();
    let observing = super::super::mutation::observing(scope);
    let (previous, next) = if observing {
        session_siblings(node)
    } else {
        (None, None)
    };
    let added =
        match with_session_mut(|session| dom::set_outer_html(&mut session.document, node, &html)) {
            Some(Ok(added)) => added,
            Some(Err(error)) => {
                throw_dom_error(scope, error);
                return;
            }
            None => return,
        };
    if let Some(parent) = parent {
        super::super::shadow::notify(scope, parent);
        if !run_scripts {
            for child in &added {
                super::super::connection::mark_subtree(*child);
            }
        }
        super::super::connection::post_connection(scope, parent, &added);
    }
    if observing && let Some(parent) = parent {
        super::super::mutation::announce_child_list(scope, parent, &added, &[node], previous, next);
    }
}

/// Runs `getAttribute`.
pub(crate) fn element_get_attribute(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.this()) else {
        return;
    };
    let name = arguments.get(0).to_rust_string_lossy(scope);
    // An HTML element lowercases the name, as `setAttribute` does.
    let name = with_session(|session| dom::attribute_name(&session.document, node, &name))
        .unwrap_or_else(|| name.to_ascii_lowercase());
    let value = with_session(|session| {
        let element = session.document.node(node)?.as_element()?;
        element
            .attributes()
            .iter()
            .find(|attribute| {
                let qualified = match attribute.prefix() {
                    Some(prefix) => format!("{prefix}:{}", attribute.name()),
                    None => attribute.name().to_owned(),
                };
                qualified == name
            })
            .map(|attribute| attribute.value().to_owned())
    });
    match value {
        Some(Some(value)) => {
            if let Some(value) = string(scope, &value) {
                return_value.set(value.into());
            }
        }
        Some(None) => return_value.set(v8::null(scope).into()),
        None => {}
    }
}
