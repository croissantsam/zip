use super::*;
use crate::bindings::{element::*, node::*, support::*};
use crate::dom;
use crate::realm;
use crate::with_session;
use v8::{
    Context, IndexedPropertyHandlerConfiguration, Local, NamedPropertyHandlerConfiguration, Object,
    PinScope,
};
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
pub(crate) fn build_node_object<'s>(
    scope: &mut PinScope<'s, '_>,
    node: NodeId,
) -> Local<'s, Object> {
    if let Some(object) = cached_node(scope, node) {
        return object;
    }
    let kind = with_session(|session| dom::kind(&session.document, node)).flatten();
    let element_name =
        with_session(|session| session.document.element_name(node).map(str::to_owned)).flatten();
    if kind == Some(dom::NodeKind::Element)
        && matches!(
            element_name.as_deref(),
            Some("animate" | "set" | "animateMotion" | "animateTransform" | "animateColor")
        )
    {
        crate::smil::ensure_lazy(scope);
    }
    let is_document = kind == Some(dom::NodeKind::Document);
    let is_form = kind == Some(dom::NodeKind::Element) && element_name.as_deref() == Some("form");
    let is_select =
        kind == Some(dom::NodeKind::Element) && element_name.as_deref() == Some("select");
    let object = if is_document {
        let template = v8::ObjectTemplate::new(scope);
        let named = NamedPropertyHandlerConfiguration::new()
            .getter(document_named_getter)
            .query(document_named_query)
            .enumerator(document_named_enumerator)
            .flags(v8::PropertyHandlerFlags::NON_MASKING);
        template.set_named_property_handler(named);
        let indexed = IndexedPropertyHandlerConfiguration::new()
            .getter(document_indexed_getter)
            .query(document_indexed_query);
        template.set_indexed_property_handler(indexed);
        template
            .new_instance(scope)
            .unwrap_or_else(|| Object::new(scope))
    } else if is_form {
        let template = v8::ObjectTemplate::new(scope);
        let named = NamedPropertyHandlerConfiguration::new()
            .getter(form_named_getter)
            .query(form_named_query)
            .deleter(form_named_deleter)
            .definer(form_named_definer);
        template.set_named_property_handler(named);
        let indexed = IndexedPropertyHandlerConfiguration::new()
            .getter(form_indexed_getter)
            .query(form_indexed_query)
            .deleter(form_indexed_deleter);
        template.set_indexed_property_handler(indexed);
        template
            .new_instance(scope)
            .unwrap_or_else(|| Object::new(scope))
    } else if is_select {
        let template = v8::ObjectTemplate::new(scope);
        let indexed = IndexedPropertyHandlerConfiguration::new()
            .getter(select_indexed_getter)
            .query(select_indexed_query);
        template.set_indexed_property_handler(indexed);
        template
            .new_instance(scope)
            .unwrap_or_else(|| Object::new(scope))
    } else {
        Object::new(scope)
    };
    if let Some(key) = string(scope, "__node") {
        let id = v8::Number::new(scope, f64::from(node.get())).into();
        object.set(scope, key.into(), id);
    }
    if let Some(kind) = kind {
        if let Some(prototype) = prototype(scope, kind) {
            object.set_prototype(scope, prototype);
        }
        if kind == dom::NodeKind::Doctype {
            crate::bindings::document::set_prototype_to(scope, object, "DocumentType");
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
            if let Some(function) =
                crate::js_modules::lookup(scope, "__zipElementInterfaceConstructor")
                && function.is_function()
                && let Some(constructor) = string(scope, "constructor")
                && let Some(interface) = {
                    let global = scope.get_current_context().global(scope);
                    function
                        .cast::<v8::Function>()
                        .call(scope, global.into(), &[object.into()])
                }
                && !interface.is_null_or_undefined()
            {
                object.set(scope, constructor.into(), interface);
                let namespace = with_session(|session| {
                    session
                        .document
                        .element_namespace_uri(node)
                        .map(str::to_owned)
                })
                .flatten();
                let local_name =
                    with_session(|session| session.document.element_name(node).map(str::to_owned))
                        .flatten();
                let is_svg = namespace.as_deref() == Some("http://www.w3.org/2000/svg");
                let is_mathml = namespace.as_deref() == Some("http://www.w3.org/1998/Math/MathML");
                let is_html_option = namespace.as_deref() == Some("http://www.w3.org/1999/xhtml")
                    && local_name.as_deref() == Some("option");
                let is_html_body = namespace.as_deref() == Some("http://www.w3.org/1999/xhtml")
                    && local_name.as_deref() == Some("body");
                let is_html_select = namespace.as_deref() == Some("http://www.w3.org/1999/xhtml")
                    && local_name.as_deref() == Some("select");
                let is_html_resource = namespace.as_deref() == Some("http://www.w3.org/1999/xhtml")
                    && matches!(
                        local_name.as_deref(),
                        Some("link" | "meta" | "source" | "style")
                    );
                if (is_svg
                    || is_mathml
                    || is_html_option
                    || is_html_body
                    || is_html_select
                    || is_html_resource)
                    && interface.is_object()
                    && let Some(proto_key) = string(scope, "prototype")
                    && let Some(proto_value) = interface
                        .to_object(scope)
                        .and_then(|obj| obj.get(scope, proto_key.into()))
                    && let Some(proto_object) = proto_value.to_object(scope)
                {
                    object.set_prototype(scope, proto_object.into());
                }
            }
            // The content of a template is its fragment child, and only a
            // template element has one.
            if is_template_node(node) {
                set_getter(scope, object, "content", element_get_content);
            }
            set_getter_setter(scope, object, "id", element_get_id, element_set_id);
            let is_svg_element = with_session(|session| {
                session.document.element_namespace_uri(node) == Some("http://www.w3.org/2000/svg")
            })
            .unwrap_or(false);
            if !is_svg_element {
                set_getter_setter(
                    scope,
                    object,
                    "className",
                    element_get_class,
                    element_set_class,
                );
            }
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
