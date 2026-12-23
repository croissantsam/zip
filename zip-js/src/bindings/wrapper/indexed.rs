use super::*;
use crate::bindings::support::*;
use std::cell::Cell;
use v8::{Function, Intercepted, PinScope, PropertyCallbackArguments, ReturnValue, Value};
/// Answers one indexed property of a form through its elements collection.
pub(crate) fn form_indexed_getter(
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
    let Some(helper) = crate::js_modules::lookup(scope, "__zipFormIndexedGet") else {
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
pub(crate) fn form_indexed_query(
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
pub(crate) fn form_indexed_deleter(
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
pub(crate) fn select_property_get(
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
    let Some(helper) = crate::js_modules::lookup(scope, helper_name) else {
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
pub(crate) fn select_property_has(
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
    let helper = crate::js_modules::lookup(scope, helper_name)?;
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

pub(crate) fn select_indexed_getter(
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

pub(crate) fn select_indexed_query(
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

/// Returns the descriptor of one indexed property of a select.
pub(crate) fn select_indexed_descriptor(
    scope: &mut PinScope<'_, '_>,
    index: u32,
    arguments: PropertyCallbackArguments<'_>,
    return_value: ReturnValue<'_, Value>,
) -> Intercepted {
    let key = index.to_string();
    select_property_get(
        scope,
        arguments,
        "__zipSelectIndexedDescriptor",
        &key,
        return_value,
    )
}

/// Sets one indexed property of a select.
pub(crate) fn select_indexed_setter(
    scope: &mut PinScope<'_, '_>,
    index: u32,
    value: v8::Local<'_, Value>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, v8::Boolean>,
) -> Intercepted {
    let key = index.to_string();
    let holder = arguments.holder();
    let context = holder
        .get_creation_context(scope)
        .unwrap_or_else(|| scope.get_current_context());
    let global = context.global(scope);
    let Some(helper) = crate::js_modules::lookup(scope, "__zipSelectSetIndexed") else {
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
    let Some(result) = function.call(
        &try_catch,
        global.into(),
        &[holder.into(), argument.into(), value],
    ) else {
        return Intercepted::kNo;
    };
    return_value.set_bool(result.is_true());
    Intercepted::kYes
}

/// Defines one indexed property of a select; an accessor is refused.
pub(crate) fn select_indexed_definer(
    scope: &mut PinScope<'_, '_>,
    index: u32,
    descriptor: &v8::PropertyDescriptor,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, v8::Boolean>,
) -> Intercepted {
    if descriptor.has_get() || descriptor.has_set() || !descriptor.has_value() {
        return_value.set_bool(false);
        return Intercepted::kYes;
    }
    let key = index.to_string();
    let holder = arguments.holder();
    let context = holder
        .get_creation_context(scope)
        .unwrap_or_else(|| scope.get_current_context());
    let global = context.global(scope);
    let Some(helper) = crate::js_modules::lookup(scope, "__zipSelectSetIndexed") else {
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
    let Some(result) = function.call(
        &try_catch,
        global.into(),
        &[holder.into(), argument.into(), descriptor.value()],
    ) else {
        return Intercepted::kNo;
    };
    return_value.set_bool(result.is_true());
    Intercepted::kYes
}
