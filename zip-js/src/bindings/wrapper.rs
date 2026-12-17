//! Node wrappers: the object of one node, the prototype table and the node cache.
//!
//! See `super` for the feature-module contract.

use super::super::dom;
use super::super::realm;
use super::super::with_session;
use super::element::*;
use super::node::*;
use super::support::*;
use std::cell::Cell;
use v8::{
    Context, Function, IndexedPropertyHandlerConfiguration, Intercepted, Local, Name,
    NamedPropertyHandlerConfiguration, Object, PinScope, PropertyCallbackArguments, ReturnValue,
    Value,
};
use zip_dom::NodeId;

thread_local! {
    /// Counts the active named property hooks of a form, so the JavaScript
    /// helper that reads the form does not enter the interceptor again.
    static FORM_RESOLVING: Cell<u32> = const { Cell::new(0) };
    /// Counts the active named property hooks of a document.
    static DOCUMENT_RESOLVING: Cell<u32> = const { Cell::new(0) };
}

/// Decrements the form resolving count when the hook returns, on every path.
struct FormResolving;

impl Drop for FormResolving {
    fn drop(&mut self) {
        FORM_RESOLVING.with(|flag| flag.set(flag.get().saturating_sub(1)));
    }
}

/// Marks the start of one form property hook.
fn enter_form_hook() -> FormResolving {
    FORM_RESOLVING.with(|flag| flag.set(flag.get() + 1));
    FormResolving
}

/// Reports whether the form has a real own data property with this name.
///
/// The built-in accessors are own accessors, so a named child still overrides
/// them, while an expando made by script stays in front of the named child.
fn own_data_property(
    scope: &PinScope<'_, '_>,
    holder: Local<'_, Object>,
    name: Local<'_, Name>,
) -> bool {
    let key = name.to_rust_string_lossy(scope);
    let marker = format!("__zip$builtin${key}");
    if let Some(marker_key) = string(scope, &marker)
        && holder
            .has_own_property(scope, marker_key.into())
            .unwrap_or(false)
    {
        return false;
    }
    let Some(descriptor) = holder.get_own_property_descriptor(scope, name) else {
        return false;
    };
    let Some(descriptor) = descriptor.to_object(scope) else {
        return false;
    };
    let Some(key) = string(scope, "value") else {
        return false;
    };
    descriptor
        .has_own_property(scope, key.into())
        .unwrap_or(false)
}

/// Answers one named property of a form through the named items of the form.
fn form_named_getter(
    scope: &mut PinScope<'_, '_>,
    name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) -> Intercepted {
    if !name.is_string() {
        return Intercepted::kNo;
    }
    if FORM_RESOLVING.with(Cell::get) > 0 {
        return Intercepted::kNo;
    }
    let _guard = enter_form_hook();
    let key = name.to_rust_string_lossy(scope);
    if key.starts_with("__zip$") {
        return Intercepted::kNo;
    }
    let holder = arguments.holder();
    if own_data_property(scope, holder, name) {
        return Intercepted::kNo;
    }
    let context = holder
        .get_creation_context(scope)
        .unwrap_or_else(|| scope.get_current_context());
    let global = context.global(scope);
    let Some(helper_key) = string(scope, "__zipFormNamedGet") else {
        return Intercepted::kNo;
    };
    let Some(helper) = global.get(scope, helper_key.into()) else {
        return Intercepted::kNo;
    };
    if !helper.is_function() {
        return Intercepted::kNo;
    }
    let Some(argument) = string(scope, &key) else {
        return Intercepted::kNo;
    };
    let function = helper.cast::<Function>();
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let Some(result) = function.call(&try_catch, global.into(), &[holder.into(), argument.into()])
    else {
        return Intercepted::kNo;
    };
    if result.is_undefined() {
        return Intercepted::kNo;
    }
    return_value.set(result);
    Intercepted::kYes
}

/// Calls one boolean helper of the form named hooks.
fn form_boolean_hook(
    scope: &mut PinScope<'_, '_>,
    helper_name: &str,
    arguments: PropertyCallbackArguments<'_>,
    key: &str,
) -> Option<bool> {
    let holder = arguments.holder();
    let context = holder
        .get_creation_context(scope)
        .unwrap_or_else(|| scope.get_current_context());
    let global = context.global(scope);
    let helper_key = string(scope, helper_name)?;
    let helper = global.get(scope, helper_key.into())?;
    if !helper.is_function() {
        return None;
    }
    let argument = string(scope, key)?;
    let function = helper.cast::<Function>();
    let result = {
        let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
        let try_catch = try_catch.init();
        function.call(&try_catch, global.into(), &[holder.into(), argument.into()])
    };
    let result = result?;
    Some(result.boolean_value(scope))
}

/// Reports whether one named property of a form exists.
fn form_named_query(
    scope: &mut PinScope<'_, '_>,
    name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, v8::Integer>,
) -> Intercepted {
    if !name.is_string() {
        return Intercepted::kNo;
    }
    if FORM_RESOLVING.with(Cell::get) > 0 {
        return Intercepted::kNo;
    }
    let _guard = enter_form_hook();
    let key = name.to_rust_string_lossy(scope);
    if key.starts_with("__zip$") {
        return Intercepted::kNo;
    }
    let holder = arguments.holder();
    if own_data_property(scope, holder, name) {
        return Intercepted::kNo;
    }
    if form_boolean_hook(scope, "__zipFormHasNamed", arguments, &key) != Some(true) {
        return Intercepted::kNo;
    }
    // ReadOnly and DontEnum: not writable, not enumerable, configurable.
    return_value.set_int32(3);
    Intercepted::kYes
}

/// Refuses to redefine one supported named property of a form.
fn form_named_definer(
    scope: &mut PinScope<'_, '_>,
    name: Local<'_, Name>,
    _descriptor: &v8::PropertyDescriptor,
    arguments: PropertyCallbackArguments<'_>,
    _return_value: ReturnValue<'_, v8::Boolean>,
) -> Intercepted {
    if !name.is_string() {
        return Intercepted::kNo;
    }
    if FORM_RESOLVING.with(Cell::get) > 0 {
        return Intercepted::kNo;
    }
    let _guard = enter_form_hook();
    let key = name.to_rust_string_lossy(scope);
    if key.starts_with("__zip$") {
        return Intercepted::kNo;
    }
    let holder = arguments.holder();
    if own_data_property(scope, holder, name) {
        return Intercepted::kNo;
    }
    if form_boolean_hook(scope, "__zipFormHasNamed", arguments, &key) != Some(true) {
        return Intercepted::kNo;
    }
    throw_type_error(scope, "cannot redefine a form named property");
    Intercepted::kYes
}

/// Refuses to delete one supported named property of a form, as the standard says.
fn form_named_deleter(
    scope: &mut PinScope<'_, '_>,
    name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, v8::Boolean>,
) -> Intercepted {
    if !name.is_string() {
        return Intercepted::kNo;
    }
    if FORM_RESOLVING.with(Cell::get) > 0 {
        return Intercepted::kNo;
    }
    let _guard = enter_form_hook();
    let key = name.to_rust_string_lossy(scope);
    if key.starts_with("__zip$") {
        return Intercepted::kNo;
    }
    let holder = arguments.holder();
    if own_data_property(scope, holder, name) {
        return Intercepted::kNo;
    }
    if form_boolean_hook(scope, "__zipFormHasNamed", arguments, &key) != Some(true) {
        return Intercepted::kNo;
    }
    return_value.set_bool(false);
    Intercepted::kYes
}

/// Marks the start of one document property hook.
struct DocumentResolving;

impl Drop for DocumentResolving {
    fn drop(&mut self) {
        DOCUMENT_RESOLVING.with(|flag| flag.set(flag.get().saturating_sub(1)));
    }
}

/// Calls one document named helper with the holder and a key.
fn document_named_helper<'s>(
    scope: &mut PinScope<'s, '_>,
    arguments: PropertyCallbackArguments<'_>,
    helper_name: &str,
    key: Option<&str>,
) -> Option<Local<'s, Value>> {
    let holder = arguments.holder();
    let context = holder
        .get_creation_context(scope)
        .unwrap_or_else(|| scope.get_current_context());
    let global = context.global(scope);
    let helper_key = string(scope, helper_name)?;
    let helper = global.get(scope, helper_key.into())?;
    if !helper.is_function() {
        return None;
    }
    let function = helper.cast::<Function>();
    let argument = match key {
        Some(key) => Some(string(scope, key)?),
        None => None,
    };
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    match argument {
        Some(argument) => {
            function.call(&try_catch, global.into(), &[holder.into(), argument.into()])
        }
        None => function.call(&try_catch, global.into(), &[holder.into()]),
    }
}

/// Answers one named property of a document through its named elements.
fn document_named_getter(
    scope: &mut PinScope<'_, '_>,
    name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) -> Intercepted {
    if !name.is_string() || DOCUMENT_RESOLVING.with(Cell::get) > 0 {
        return Intercepted::kNo;
    }
    let _guard = DocumentResolving;
    DOCUMENT_RESOLVING.with(|flag| flag.set(flag.get() + 1));
    let key = name.to_rust_string_lossy(scope);
    if key.starts_with("__zip") {
        return Intercepted::kNo;
    }
    if arguments
        .holder()
        .has_own_property(scope, name)
        .unwrap_or(false)
    {
        return Intercepted::kNo;
    }
    let Some(result) = document_named_helper(scope, arguments, "__zipDocumentNamedGet", Some(&key))
    else {
        return Intercepted::kNo;
    };
    if result.is_undefined() {
        return Intercepted::kNo;
    }
    return_value.set(result);
    Intercepted::kYes
}

/// Reports whether one named property of a document exists.
fn document_named_query(
    scope: &mut PinScope<'_, '_>,
    name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, v8::Integer>,
) -> Intercepted {
    if !name.is_string() || DOCUMENT_RESOLVING.with(Cell::get) > 0 {
        return Intercepted::kNo;
    }
    let _guard = DocumentResolving;
    DOCUMENT_RESOLVING.with(|flag| flag.set(flag.get() + 1));
    let key = name.to_rust_string_lossy(scope);
    if key.starts_with("__zip") {
        return Intercepted::kNo;
    }
    if arguments
        .holder()
        .has_own_property(scope, name)
        .unwrap_or(false)
    {
        return Intercepted::kNo;
    }
    let Some(result) = document_named_helper(scope, arguments, "__zipDocumentNamedHas", Some(&key))
    else {
        return Intercepted::kNo;
    };
    if !result.boolean_value(scope) {
        return Intercepted::kNo;
    }
    // ReadOnly and DontEnum: not writable, not enumerable, configurable.
    return_value.set_int32(3);
    Intercepted::kYes
}

/// Lists the supported named properties of a document.
fn document_named_enumerator(
    scope: &mut PinScope<'_, '_>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, v8::Array>,
) {
    if DOCUMENT_RESOLVING.with(Cell::get) == 0 {
        let _guard = DocumentResolving;
        DOCUMENT_RESOLVING.with(|flag| flag.set(flag.get() + 1));
        if let Some(result) =
            document_named_helper(scope, arguments, "__zipDocumentNamedKeys", None)
            && let Some(object) = result.to_object(scope)
        {
            return_value.set(object.cast::<v8::Array>());
            return;
        }
    }
    return_value.set(v8::Array::new(scope, 0));
}

/// Answers one indexed property of a document as a named property.
fn document_indexed_getter(
    scope: &mut PinScope<'_, '_>,
    index: u32,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) -> Intercepted {
    if DOCUMENT_RESOLVING.with(Cell::get) > 0 {
        return Intercepted::kNo;
    }
    let _guard = DocumentResolving;
    DOCUMENT_RESOLVING.with(|flag| flag.set(flag.get() + 1));
    let key = index.to_string();
    let Some(result) = document_named_helper(scope, arguments, "__zipDocumentNamedGet", Some(&key))
    else {
        return Intercepted::kNo;
    };
    if result.is_undefined() {
        return Intercepted::kNo;
    }
    return_value.set(result);
    Intercepted::kYes
}

/// Reports whether one indexed property of a document exists.
fn document_indexed_query(
    scope: &mut PinScope<'_, '_>,
    index: u32,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, v8::Integer>,
) -> Intercepted {
    if DOCUMENT_RESOLVING.with(Cell::get) > 0 {
        return Intercepted::kNo;
    }
    let _guard = DocumentResolving;
    DOCUMENT_RESOLVING.with(|flag| flag.set(flag.get() + 1));
    let key = index.to_string();
    let Some(result) = document_named_helper(scope, arguments, "__zipDocumentNamedHas", Some(&key))
    else {
        return Intercepted::kNo;
    };
    if !result.boolean_value(scope) {
        return Intercepted::kNo;
    }
    return_value.set_int32(1);
    Intercepted::kYes
}

/// Answers one indexed property of a form through its elements collection.
fn form_indexed_getter(
    scope: &mut PinScope<'_, '_>,
    index: u32,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) -> Intercepted {
    if FORM_RESOLVING.with(Cell::get) > 0 {
        return Intercepted::kNo;
    }
    let _guard = enter_form_hook();
    let key = index.to_string();
    let holder = arguments.holder();
    let context = holder
        .get_creation_context(scope)
        .unwrap_or_else(|| scope.get_current_context());
    let global = context.global(scope);
    let Some(helper_key) = string(scope, "__zipFormIndexedGet") else {
        return Intercepted::kNo;
    };
    let Some(helper) = global.get(scope, helper_key.into()) else {
        return Intercepted::kNo;
    };
    if !helper.is_function() {
        return Intercepted::kNo;
    }
    let Some(argument) = string(scope, &key) else {
        return Intercepted::kNo;
    };
    let function = helper.cast::<Function>();
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let Some(result) = function.call(&try_catch, global.into(), &[holder.into(), argument.into()])
    else {
        return Intercepted::kNo;
    };
    if result.is_undefined() {
        return Intercepted::kNo;
    }
    return_value.set(result);
    Intercepted::kYes
}

/// Reports whether one indexed property of a form exists.
fn form_indexed_query(
    scope: &mut PinScope<'_, '_>,
    index: u32,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, v8::Integer>,
) -> Intercepted {
    if FORM_RESOLVING.with(Cell::get) > 0 {
        return Intercepted::kNo;
    }
    let _guard = enter_form_hook();
    let key = index.to_string();
    if form_boolean_hook(scope, "__zipFormHasIndexed", arguments, &key) != Some(true) {
        return Intercepted::kNo;
    }
    // ReadOnly: not writable, enumerable and configurable.
    return_value.set_int32(1);
    Intercepted::kYes
}

/// Refuses to delete one supported index of a form, as the standard says.
fn form_indexed_deleter(
    scope: &mut PinScope<'_, '_>,
    index: u32,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, v8::Boolean>,
) -> Intercepted {
    if FORM_RESOLVING.with(Cell::get) > 0 {
        return Intercepted::kNo;
    }
    let _guard = enter_form_hook();
    let key = index.to_string();
    if form_boolean_hook(scope, "__zipFormHasIndexed", arguments, &key) != Some(true) {
        return Intercepted::kNo;
    }
    return_value.set_bool(false);
    Intercepted::kYes
}
/// Reads one property of a select through its option list helper.
fn select_property_get(
    scope: &mut PinScope<'_, '_>,
    arguments: PropertyCallbackArguments<'_>,
    helper_name: &str,
    key: &str,
    mut return_value: ReturnValue<'_, Value>,
) -> Intercepted {
    let holder = arguments.holder();
    let context = holder
        .get_creation_context(scope)
        .unwrap_or_else(|| scope.get_current_context());
    let global = context.global(scope);
    let Some(helper_key) = string(scope, helper_name) else {
        return Intercepted::kNo;
    };
    let Some(helper) = global.get(scope, helper_key.into()) else {
        return Intercepted::kNo;
    };
    if !helper.is_function() {
        return Intercepted::kNo;
    }
    let Some(argument) = string(scope, key) else {
        return Intercepted::kNo;
    };
    let function = helper.cast::<Function>();
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let Some(result) = function.call(&try_catch, global.into(), &[holder.into(), argument.into()])
    else {
        return Intercepted::kNo;
    };
    if result.is_undefined() {
        return Intercepted::kNo;
    }
    return_value.set(result);
    Intercepted::kYes
}

/// Reports whether a select property exists through its indexed helper.
fn select_property_has(
    scope: &mut PinScope<'_, '_>,
    arguments: PropertyCallbackArguments<'_>,
    helper_name: &str,
    key: &str,
) -> Option<bool> {
    let holder = arguments.holder();
    let context = holder
        .get_creation_context(scope)
        .unwrap_or_else(|| scope.get_current_context());
    let global = context.global(scope);
    let helper_key = string(scope, helper_name)?;
    let helper = global.get(scope, helper_key.into())?;
    if !helper.is_function() {
        return None;
    }
    let argument = string(scope, key)?;
    let function = helper.cast::<Function>();
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let result = function.call(&try_catch, global.into(), &[holder.into(), argument.into()])?;
    Some(result.is_true())
}

fn select_indexed_getter(
    scope: &mut PinScope<'_, '_>,
    index: u32,
    arguments: PropertyCallbackArguments<'_>,
    return_value: ReturnValue<'_, Value>,
) -> Intercepted {
    let key = index.to_string();
    select_property_get(
        scope,
        arguments,
        "__zipSelectIndexedGet",
        &key,
        return_value,
    )
}

fn select_indexed_query(
    scope: &mut PinScope<'_, '_>,
    index: u32,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, v8::Integer>,
) -> Intercepted {
    let key = index.to_string();
    if select_property_has(scope, arguments, "__zipSelectHasIndexed", &key) != Some(true) {
        return Intercepted::kNo;
    }
    return_value.set_int32(1);
    Intercepted::kYes
}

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
    let kind = with_session(|session| dom::kind(&session.document, node)).flatten();
    let element_name =
        with_session(|session| session.document.element_name(node).map(str::to_owned)).flatten();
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
/// Reads the wrapper of one node from the cache.
pub(crate) fn cached_node<'s>(scope: &PinScope<'s, '_>, node: NodeId) -> Option<Local<'s, Object>> {
    realm::node_wrapper(scope, node)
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
