//! Evaluating script source in the current realm.

use super::ScriptError;
use std::sync::Once;
use v8::{Local, PinScope, Value};

static V8_INIT: Once = Once::new();

/// Runs `source` in the current realm and returns its completion value.
pub(crate) fn eval_in_scope(
    scope: &mut PinScope<'_, '_>,
    source: &str,
) -> Result<Option<String>, ScriptError> {
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();

    let outcome = (|| -> Option<Option<String>> {
        let source = v8::String::new(&try_catch, source)?;
        let script = v8::Script::compile(&try_catch, source, None)?;
        let value = script.run(&try_catch)?;
        if value.is_undefined() {
            return Some(None);
        }
        let global = try_catch.get_current_context().global(&try_catch);
        let key = v8::String::new(&try_catch, "__zipString")?;
        let ctor = global.get(&try_catch, key.into())?;
        if !ctor.is_function() {
            return Some(None);
        }
        let text = ctor
            .cast::<v8::Function>()
            .call(&try_catch, global.into(), &[value])?;
        Some(Some(text.to_rust_string_lossy(&try_catch)))
    })();

    if try_catch.has_caught() || outcome.is_none() {
        let exception = try_catch.exception();
        let (name, message) = match exception {
            Some(exception) => describe_exception(&try_catch, exception),
            None => ("Error".to_owned(), "script failed".to_owned()),
        };
        return Err(ScriptError { name, message });
    }

    Ok(outcome.flatten())
}

/// Starts V8 once for the process.
pub(crate) fn initialize_v8() {
    V8_INIT.call_once(|| {
        let platform = v8::new_default_platform(0, false).make_shared();
        v8::V8::initialize_platform(platform);
        v8::V8::initialize();
    });
}

/// Reads the constructor name and message of a thrown value.
fn describe_exception(scope: &PinScope<'_, '_>, exception: Local<'_, Value>) -> (String, String) {
    let Some(object) = exception.to_object(scope) else {
        return ("Error".to_owned(), exception.to_rust_string_lossy(scope));
    };
    let name = property_string(scope, object, "name").unwrap_or_else(|| "Error".to_owned());
    let message = property_string(scope, object, "message").unwrap_or_default();
    (name, message)
}

/// Reads a string property from an object.
fn property_string(
    scope: &PinScope<'_, '_>,
    object: Local<'_, v8::Object>,
    name: &str,
) -> Option<String> {
    let key = v8::String::new(scope, name)?;
    let value = object.get(scope, key.into())?;
    if value.is_undefined() || value.is_null() {
        return None;
    }
    Some(value.to_rust_string_lossy(scope))
}
