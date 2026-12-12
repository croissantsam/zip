//! V8 bindings for the small DOM surface exposed to page scripts.

use super::dom;
use super::{with_session, with_session_mut};
use crate::error::EngineError;
use v8::{
    AccessorNameGetterCallback, AccessorNameSetterCallback, FunctionCallback,
    FunctionCallbackArguments, Local, MapFnTo, Name, Object, PinScope, PropertyCallbackArguments,
    ReturnValue, Value,
};
use zip_dom::{DomError, NodeId};

/// Defines the `document` global for one script execution.
pub(crate) fn install(
    scope: &mut PinScope<'_, '_>,
    context: Local<'_, v8::Context>,
) -> Result<(), EngineError> {
    let document = document_object(scope);
    let global = context.global(scope);
    let key = string(scope, "document").ok_or_else(|| error("cannot allocate document"))?;
    global
        .set(scope, key.into(), document.into())
        .map(|_| ())
        .ok_or_else(|| error("cannot install document"))
}

/// Builds a typed error for a host binding failure.
fn error(message: &str) -> EngineError {
    EngineError::ScriptError {
        name: "Error".to_owned(),
        message: message.to_owned(),
    }
}

/// Allocates a V8 string.
fn string<'s>(scope: &PinScope<'s, '_>, value: &str) -> Option<Local<'s, v8::String>> {
    v8::String::new(scope, value)
}

/// Builds the `document` object.
fn document_object<'s>(scope: &mut PinScope<'s, '_>) -> Local<'s, Object> {
    let document = Object::new(scope);
    set_function(scope, document, "write", document_write);
    set_function(scope, document, "createElement", document_create_element);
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
    set_getter(scope, document, "body", document_get_body);
    document
}

/// Adds a method to an object.
fn set_function(
    scope: &mut PinScope<'_, '_>,
    object: Local<'_, Object>,
    name: &str,
    callback: impl MapFnTo<FunctionCallback>,
) {
    let Some(key) = string(scope, name) else {
        return;
    };
    let Some(function) = v8::Function::new(scope, callback) else {
        return;
    };
    object.set(scope, key.into(), function.into());
}

/// Adds a read-only accessor to an object.
fn set_getter(
    scope: &mut PinScope<'_, '_>,
    object: Local<'_, Object>,
    name: &str,
    getter: impl MapFnTo<AccessorNameGetterCallback>,
) {
    let Some(key) = string(scope, name) else {
        return;
    };
    object.set_accessor(scope, key.into(), getter);
}

/// Adds a read-write accessor to an object.
fn set_getter_setter(
    scope: &mut PinScope<'_, '_>,
    object: Local<'_, Object>,
    name: &str,
    getter: impl MapFnTo<AccessorNameGetterCallback>,
    setter: impl MapFnTo<AccessorNameSetterCallback>,
) {
    let Some(key) = string(scope, name) else {
        return;
    };
    object.set_accessor_with_setter(scope, key.into(), getter, setter);
}

/// Builds an element wrapper for `node`.
fn element_object<'s>(scope: &mut PinScope<'s, '_>, node: NodeId) -> Local<'s, Object> {
    let object = Object::new(scope);
    if let Some(key) = string(scope, "__node") {
        let id = v8::Number::new(scope, f64::from(node.get())).into();
        object.set(scope, key.into(), id);
    }
    set_getter_setter(
        scope,
        object,
        "textContent",
        element_get_text,
        element_set_text,
    );
    set_getter(scope, object, "tagName", element_get_tag);
    set_function(scope, object, "appendChild", element_append_child);
    set_function(scope, object, "setAttribute", element_set_attribute);
    set_function(scope, object, "getAttribute", element_get_attribute);
    object
}

/// Reads the node identifier stored on an element wrapper.
fn node_from_object(scope: &PinScope<'_, '_>, object: Local<'_, Object>) -> Option<NodeId> {
    let key = string(scope, "__node")?;
    let value = object.get(scope, key.into())?;
    let number = value.number_value(scope)?;
    NodeId::from_raw(number as u32)
}

/// Turns a DOM failure into a JavaScript `TypeError`.
fn throw_dom_error(scope: &PinScope<'_, '_>, error: DomError) {
    throw_type_error(scope, &error.to_string());
}

/// Throws a JavaScript `TypeError` with `message`.
fn throw_type_error(scope: &PinScope<'_, '_>, message: &str) {
    if let Some(message) = string(scope, message) {
        let exception = v8::Exception::type_error(scope, message);
        scope.throw_exception(exception);
    }
}

fn document_write(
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

    let result = with_session_mut(|session| {
        session.writes += 1;
        session.bytes += bytes;
        dom::write_html(&mut session.document, &text)
    });

    if let Some(Err(error)) = result {
        throw_dom_error(scope, error);
    }
}

fn document_create_element(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let name = arguments.get(0).to_rust_string_lossy(scope);
    let node = with_session_mut(|session| session.document.create_element(&name));
    if let Some(node) = node {
        return_value.set(element_object(scope, node).into());
    }
}

fn document_get_element_by_id(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let id = arguments.get(0).to_rust_string_lossy(scope);
    let node = with_session(|session| dom::find_by_id(&session.document, &id));
    match node {
        Some(Some(node)) => return_value.set(element_object(scope, node).into()),
        Some(None) => return_value.set(v8::null(scope).into()),
        None => {}
    }
}

fn document_get_title(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    _arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let title =
        with_session(|session| session.document.title().unwrap_or_default()).unwrap_or_default();
    if let Some(title) = string(scope, &title) {
        return_value.set(title.into());
    }
}

fn document_set_title(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    value: Local<'_, Value>,
    _arguments: PropertyCallbackArguments<'_>,
    _return_value: ReturnValue<'_, ()>,
) {
    let title = value.to_rust_string_lossy(scope);
    if let Some(Err(error)) =
        with_session_mut(|session| dom::set_title(&mut session.document, &title))
    {
        throw_dom_error(scope, error);
    }
}

fn document_get_body(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    _arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let node = with_session(|session| dom::find_element(&session.document, "body"));
    match node {
        Some(Some(node)) => return_value.set(element_object(scope, node).into()),
        Some(None) => return_value.set(v8::null(scope).into()),
        None => {}
    }
}

fn element_get_text(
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

fn element_set_text(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    value: Local<'_, Value>,
    arguments: PropertyCallbackArguments<'_>,
    _return_value: ReturnValue<'_, ()>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let text = value.to_rust_string_lossy(scope);
    if let Some(Err(error)) =
        with_session_mut(|session| dom::set_text_content(&mut session.document, node, &text))
    {
        throw_dom_error(scope, error);
    }
}

fn element_get_tag(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let name = with_session(|session| {
        session
            .document
            .element_name(node)
            .unwrap_or_default()
            .to_ascii_uppercase()
    })
    .unwrap_or_default();
    if let Some(name) = string(scope, &name) {
        return_value.set(name.into());
    }
}

fn element_append_child(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(parent) = node_from_object(scope, arguments.this()) else {
        throw_type_error(scope, "not a DOM element");
        return;
    };
    let child = arguments
        .get(0)
        .to_object(scope)
        .and_then(|object| node_from_object(scope, object));
    let Some(child) = child else {
        throw_type_error(scope, "not a DOM element");
        return;
    };
    if let Some(Err(error)) =
        with_session_mut(|session| session.document.append_child(parent, child))
    {
        throw_dom_error(scope, error);
    }
}

fn element_set_attribute(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.this()) else {
        return;
    };
    let name = arguments.get(0).to_rust_string_lossy(scope);
    let value = arguments.get(1).to_rust_string_lossy(scope);
    if let Some(Err(error)) =
        with_session_mut(|session| session.document.set_attribute(node, &name, &value))
    {
        throw_dom_error(scope, error);
    }
}

fn element_get_attribute(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.this()) else {
        return;
    };
    let name = arguments.get(0).to_rust_string_lossy(scope);
    let value = with_session(|session| session.document.attribute(node, &name).map(str::to_owned));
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
