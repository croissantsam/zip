//! Node wrappers: the object of one node, the prototype table and the node cache.
//!
//! See `super` for the feature-module contract.

use super::super::dom;
use super::super::realm;
use super::super::with_session;
use super::element::*;
use super::node::*;
use super::support::*;
use v8::{Context, Local, Object, PinScope, Value};
use zip_dom::NodeId;
/// Builds the wrapper object of one node, or returns the one the page has.
///
/// A node has one wrapper for the whole page, whichever realm reads it first,
/// and that wrapper carries the prototypes of the realm that owns the node: the
/// page realm for a page node, the frame realm for a node of a frame document.
/// A frame therefore reads a page node as the page sees it, and `===` holds
/// across the frame boundary, as it does in a browser.
pub(crate) fn node_object<'s>(scope: &mut PinScope<'s, '_>, node: NodeId) -> Local<'s, Object> {
    if let Some(object) = realm::node_wrapper(scope, node) {
        return object;
    }
    let object = match realm::context_of_node(scope, node) {
        Some(context) => {
            // The wrapper is made in the realm of its node, so its prototypes
            // and its class table are the ones the node belongs to. A detached
            // node has no realm and takes the one that reads it.
            let scope = &mut v8::ContextScope::new(scope, context);
            build_node_object(scope, node)
        }
        None => build_node_object(scope, node),
    };
    realm::remember_wrapper(scope, node, object);
    object
}
/// Returns the realm of an object: the context in which it was made.
///
/// A method of a frame realm can be called with a document or a node of the
/// page as `this`. The DOM standard creates a node in the realm of its node
/// document, so a creator reads the realm of its receiver from the context in
/// which that receiver was made.
pub(crate) fn realm_of_object<'s>(
    scope: &PinScope<'s, '_>,
    object: Local<'_, Object>,
) -> Option<Local<'s, Context>> {
    // A node takes the realm of its node document. A frame document names that
    // realm even when the wrapper of the document was first made in the page
    // realm, as the parser makes it before the frame opens.
    if let Some(node) = node_from_object(scope, object)
        && let Some(root) = with_session(|session| {
            let document = &session.document;
            let mut current = node;
            loop {
                match document.node(current)?.parent() {
                    Some(parent) => current = parent,
                    None => return Some(current),
                }
            }
        })
        .flatten()
        && let Some(context) = realm::context_of_root(scope, root)
    {
        return Some(context);
    }
    object.get_creation_context(scope)
}

/// Builds the wrapper object of one node in the current realm and caches it
/// there.
fn build_node_object<'s>(scope: &mut PinScope<'s, '_>, node: NodeId) -> Local<'s, Object> {
    if let Some(object) = cached_node(scope, node) {
        return object;
    }
    let object = Object::new(scope);
    remember_node(scope, node, object);
    if let Some(key) = string(scope, "__node") {
        let id = v8::Number::new(scope, f64::from(node.get())).into();
        object.set(scope, key.into(), id);
    }
    let kind = with_session(|session| dom::kind(&session.document, node)).flatten();
    if let Some(kind) = kind {
        if let Some(prototype) = prototype(scope, kind) {
            object.set_prototype(scope, prototype);
        }
        if kind == dom::NodeKind::Doctype {
            super::document::set_prototype_to(scope, object, "DocumentType");
        }
    }
    set_getter(scope, object, "nodeType", node_get_type);
    set_getter(scope, object, "nodeName", node_get_name);
    set_getter(scope, object, "parentNode", node_get_parent);
    set_getter(scope, object, "firstChild", node_get_first_child);
    set_getter(scope, object, "lastChild", node_get_last_child);
    match kind {
        Some(dom::NodeKind::Element) => {
            set_getter_setter(
                scope,
                object,
                "textContent",
                element_get_text,
                element_set_text,
            );
            set_getter(scope, object, "tagName", element_get_tag);
            set_getter(scope, object, "namespaceURI", element_get_namespace_uri);
            set_getter(scope, object, "prefix", element_get_prefix);
            set_getter(scope, object, "localName", element_get_local_name);
            // The wrapper keeps `Element.prototype`, and its own `constructor`
            // names the interface of its tag.
            if let Some(name) = string(scope, "__zipElementInterfaceConstructor")
                && let Some(global) = Some(scope.get_current_context().global(scope))
                && let Some(function) = global.get(scope, name.into())
                && function.is_function()
                && let Some(constructor) = string(scope, "constructor")
                && let Some(interface) =
                    function
                        .cast::<v8::Function>()
                        .call(scope, global.into(), &[object.into()])
                && !interface.is_null_or_undefined()
            {
                object.set(scope, constructor.into(), interface);
            }
            // The content of a template is its fragment child, and only a
            // template element has one.
            if is_template_node(node) {
                set_getter(scope, object, "content", element_get_content);
            }
            set_getter_setter(scope, object, "id", element_get_id, element_set_id);
            set_getter_setter(
                scope,
                object,
                "className",
                element_get_class,
                element_set_class,
            );
            // The setter of an XML element throws a DOMException of the caller,
            // so the accessor is an own native property of each wrapper and not
            // a JavaScript function of the realm of the document.
            set_getter_setter(
                scope,
                object,
                "innerHTML",
                element_get_inner_html,
                element_set_inner_html,
            );
            set_function(scope, object, "setAttribute", element_set_attribute);
            set_function(scope, object, "getAttribute", element_get_attribute);
        }
        Some(dom::NodeKind::Text | dom::NodeKind::Comment) => {}
        Some(dom::NodeKind::ProcessingInstruction) => {
            set_getter_setter(
                scope,
                object,
                "data",
                character_get_data,
                character_set_data,
            );
            set_getter_setter(
                scope,
                object,
                "nodeValue",
                character_get_data,
                character_set_data,
            );
        }
        _ => {}
    }
    object
}
/// Reads the prototype of one node kind from the class table.
pub(crate) fn prototype<'s>(
    scope: &PinScope<'s, '_>,
    kind: dom::NodeKind,
) -> Option<Local<'s, v8::Value>> {
    let prototypes = prototypes_object(scope)?;
    let key = string(scope, kind.prototype_name())?;
    prototypes.get(scope, key.into())
}
/// Reads one prototype object from the class table.
pub(crate) fn prototype_object<'s>(
    scope: &PinScope<'s, '_>,
    name: &str,
) -> Option<Local<'s, Object>> {
    let prototypes = prototypes_object(scope)?;
    let key = string(scope, name)?;
    prototypes.get(scope, key.into())?.to_object(scope)
}
/// Reads the table that maps a prototype name to its object.
pub(crate) fn prototypes_object<'s>(scope: &PinScope<'s, '_>) -> Option<Local<'s, Object>> {
    let global = scope.get_current_context().global(scope);
    let key = string(scope, "__zipPrototypes")?;
    global.get(scope, key.into())?.to_object(scope)
}
/// Reads the table that maps a node identifier to its wrapper.
pub(crate) fn node_cache<'s>(scope: &PinScope<'s, '_>) -> Option<Local<'s, Object>> {
    let global = scope.get_current_context().global(scope);
    let key = string(scope, "__zipNodeCache")?;
    global.get(scope, key.into())?.to_object(scope)
}
/// Reads the wrapper of one node from the cache.
pub(crate) fn cached_node<'s>(scope: &PinScope<'s, '_>, node: NodeId) -> Option<Local<'s, Object>> {
    let cache = node_cache(scope)?;
    let key: Local<'_, v8::Value> = v8::Number::new(scope, f64::from(node.get())).into();
    let value = cache.get(scope, key)?;
    if value.is_null_or_undefined() {
        return None;
    }
    value.to_object(scope)
}
/// Stores the wrapper of one node in the cache.
pub(crate) fn remember_node(scope: &PinScope<'_, '_>, node: NodeId, object: Local<'_, Object>) {
    let Some(cache) = node_cache(scope) else {
        return;
    };
    let key: Local<'_, v8::Value> = v8::Number::new(scope, f64::from(node.get())).into();
    cache.set(scope, key, object.into());
}
/// Reads a node argument. A null or undefined value gives `None`.
pub(crate) fn node_argument(scope: &PinScope<'_, '_>, value: Local<'_, Value>) -> Option<NodeId> {
    if value.is_null_or_undefined() {
        return None;
    }
    let object = value.to_object(scope)?;
    node_from_object(scope, object)
}
/// Reads the node identifier stored on a wrapper.
pub(crate) fn node_from_object(
    scope: &PinScope<'_, '_>,
    object: Local<'_, Object>,
) -> Option<NodeId> {
    let key = string(scope, "__node")?;
    let value = object.get(scope, key.into())?;
    let number = value.number_value(scope)?;
    NodeId::from_raw(number as u32)
}
