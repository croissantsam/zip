//! The HTML streaming methods: `streamHTML`, `streamAppendHTML`,
//! `streamPrependHTML`, `streamBeforeHTML`, `streamAfterHTML`,
//! `streamReplaceWithHTML` and their `Unsafe` twins.
//!
//! One live fragment stream parses each chunk as it arrives and inserts the
//! nodes into the target document as the parser creates them. Text is held
//! until the end of a write, a script, or a structural insertion, so adjacent
//! pieces merge into one text node with one character-data record.

use super::ScriptError;
use super::bindings::string;
use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use v8::{Object, PinScope, ReturnValue, Value};

mod sanitizer;
mod sink;
mod stream;

use sanitizer::*;
use sink::*;
use stream::*;

/// The streaming classes and hooks of one realm.
const CLASSES: &str = include_str!("classes.js");

#[derive(Clone)]
enum NestedOp {
    Write(String),
    Close,
    Abort,
}

thread_local! {
    static STREAMS: RefCell<HashMap<u32, StreamState>> = RefCell::new(HashMap::new());
    static NEXT_HANDLE: RefCell<u32> = const { RefCell::new(1) };
    static NESTED_OPS: RefCell<HashMap<u32, Vec<NestedOp>>> = RefCell::new(HashMap::new());
    static RESUMING: RefCell<HashSet<u32>> = RefCell::new(HashSet::new());
    static ABORT_FLAGS: RefCell<HashSet<u32>> = RefCell::new(HashSet::new());
    static ASYNC_RUN_HANDLE: RefCell<Option<u32>> = const { RefCell::new(None) };
}

/// Installs the streaming methods, the `Sanitizer` class and the native hooks.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let error = || ScriptError {
        name: "Error".to_owned(),
        message: "cannot install the streaming methods".to_owned(),
    };
    let global = scope.get_current_context().global(scope);
    if let Some(key) = string(scope, "__zipStreamCreate") {
        let function = v8::Function::new(scope, stream_create).ok_or_else(error)?;
        global.set(scope, key.into(), function.into());
    }
    if let Some(key) = string(scope, "__zipStreamWrite") {
        let function = v8::Function::new(scope, stream_write).ok_or_else(error)?;
        global.set(scope, key.into(), function.into());
    }
    if let Some(key) = string(scope, "__zipStreamClose") {
        let function = v8::Function::new(scope, stream_close).ok_or_else(error)?;
        global.set(scope, key.into(), function.into());
    }
    if let Some(key) = string(scope, "__zipStreamAbort") {
        let function = v8::Function::new(scope, stream_abort).ok_or_else(error)?;
        global.set(scope, key.into(), function.into());
    }
    if let Some(key) = string(scope, "__zipStreamInlineReadyNative") {
        let function = v8::Function::new(scope, stream_inline_ready).ok_or_else(error)?;
        global.set(scope, key.into(), function.into());
    }
    if let Some(key) = string(scope, "__zipStreamScriptReady") {
        let function = v8::Function::new(scope, stream_script_ready).ok_or_else(error)?;
        global.set(scope, key.into(), function.into());
    }
    if let Some(key) = string(scope, "__zipStreamDeferredReady") {
        let function = v8::Function::new(scope, stream_deferred_ready).ok_or_else(error)?;
        global.set(scope, key.into(), function.into());
    }
    let source = string(scope, CLASSES).ok_or_else(error)?;
    let script = v8::Script::compile(scope, source, None).ok_or_else(error)?;
    script.run(scope).ok_or_else(error)?;
    Ok(())
}

/// A DOM error carried across the native boundary.
#[derive(Clone)]
struct StreamError {
    kind: &'static str,
    name: String,
    message: String,
}

impl StreamError {
    fn dom(name: &str, message: &str) -> Self {
        Self {
            kind: "DOMException",
            name: name.to_owned(),
            message: message.to_owned(),
        }
    }

    fn type_error(message: &str) -> Self {
        Self {
            kind: "TypeError",
            name: String::new(),
            message: message.to_owned(),
        }
    }
}

fn return_error<'s>(
    scope: &mut PinScope<'s, '_>,
    mut return_value: ReturnValue<'s, Value>,
    error: StreamError,
) {
    let object = Object::new(scope);
    if let Some(key) = string(scope, "__zipStreamError") {
        object.set(scope, key.into(), v8::Boolean::new(scope, true).into());
    }
    if let Some(key) = string(scope, "__zipErrorKind") {
        if let Some(text) = string(scope, error.kind) {
            object.set(scope, key.into(), text.into());
        }
    }
    if let Some(key) = string(scope, "__zipErrorName") {
        if let Some(text) = string(scope, &error.name) {
            object.set(scope, key.into(), text.into());
        }
    }
    if let Some(key) = string(scope, "__zipErrorMessage") {
        if let Some(text) = string(scope, &error.message) {
            object.set(scope, key.into(), text.into());
        }
    }
    return_value.set(object.into());
}

fn return_undefined<'s>(scope: &mut PinScope<'s, '_>, mut return_value: ReturnValue<'s, Value>) {
    return_value.set(v8::undefined(scope).into());
}
