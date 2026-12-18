//! `MutationObserver` and `MutationRecord`.
//!
//! The feature-module contract is in [`super`]: `install` adds the classes and
//! the globals of one realm, and `install_document` adds the `document`
//! methods. This module owns the mutation queue; the DOM writes that feed it
//! announce them through [`announce_child_list`], [`announce_attribute`] and
//! [`announce_character_data`], which the bindings call after a successful
//! write.
//!
//! The queue lives in JavaScript. The bindings pass only wrappers and strings,
//! so no DOM type reaches the script. [`observing`] is the cheap guard: when no
//! observer has a registration, a write pays one property read.

use super::bindings::string;
use crate::ScriptError;
use v8::{Local, Object, PinScope};

/// The `MutationObserver` classes and the record queue of one realm.
const CLASSES: &str = concat!(
    include_str!("js/observer.js"),
    include_str!("js/records.js"),
    include_str!("js/globals.js"),
);

mod announce;
pub(crate) use announce::*;

pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let error = || ScriptError {
        name: "Error".to_owned(),
        message: "cannot install the mutation classes".to_owned(),
    };
    let source = v8::String::new(scope, CLASSES).ok_or_else(error)?;
    let script = v8::Script::compile(scope, source, None).ok_or_else(error)?;
    script.run(scope).ok_or_else(error)?;
    Ok(())
}

/// Adds the observer methods to the `document` object.
pub(crate) fn install_document(_scope: &mut PinScope<'_, '_>, _document: Local<'_, Object>) {}

/// Reports whether any observer of this realm has a registration.
///
/// A write path calls this once before it captures an old value, so a page
/// without observers pays only this read.
pub(crate) fn observing(scope: &PinScope<'_, '_>) -> bool {
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipHasObservers") else {
        return false;
    };
    global
        .get(scope, key.into())
        .map(|value| value.boolean_value(scope))
        .unwrap_or(false)
}
