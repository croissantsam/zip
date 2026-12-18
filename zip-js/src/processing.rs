//! Processing instruction attributes.
//!
//! The feature-module contract is in [`super`]. A processing instruction keeps
//! no attribute store: the pseudo-attributes are a view of its `data`, parsed
//! with the XML `PseudoAtts` production of the xml-stylesheet rule. A write
//! rewrites the data, so a clone copies the attributes through the data and the
//! mutation observer sees one `characterData` record. The write goes through the
//! `data` accessor of `CharacterData.prototype` and not through the own accessor
//! of the wrapper, so a live range inside the data collapses to offset 0.
//!
//! The methods live on the `ProcessingInstruction` prototype. An element has
//! its own attribute methods, so it keeps the `Element` behaviour, and other
//! nodes do not expose the processing instruction syntax.

use crate::ScriptError;
use v8::{Local, Object, PinScope};

/// The processing instruction attribute methods of one realm.
const CLASSES: &str = include_str!("processing/classes.js");

/// Installs the processing instruction attribute methods into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let error = || ScriptError {
        name: "Error".to_owned(),
        message: "cannot install the processing instruction methods".to_owned(),
    };
    let source = v8::String::new(scope, CLASSES).ok_or_else(error)?;
    let script = v8::Script::compile(scope, source, None).ok_or_else(error)?;
    script.run(scope).ok_or_else(error)?;
    Ok(())
}

/// Adds the processing instruction hooks to the `document` object.
///
/// The attributes are a view of the data, so the creator needs one hook only:
/// the target and the data are validated before the node is made.
pub(crate) fn install_document(scope: &mut PinScope<'_, '_>, document: Local<'_, Object>) {
    let Some(name) = super::bindings::string(scope, "createProcessingInstruction") else {
        return;
    };
    let Some(create) = document.get(scope, name.into()) else {
        return;
    };
    let Some(document_key) = super::bindings::string(scope, "__zipProcessingDocument") else {
        return;
    };
    let Some(create_key) = super::bindings::string(scope, "__zipProcessingCreate") else {
        return;
    };
    let global = scope.get_current_context().global(scope);
    global.set(scope, document_key.into(), document.into());
    global.set(scope, create_key.into(), create);
    if let Some(source) = v8::String::new(scope, WRAPPER) {
        if let Some(script) = v8::Script::compile(scope, source, None) {
            script.run(scope);
        }
    }
    global.delete(scope, document_key.into());
    global.delete(scope, create_key.into());
}

/// Wraps the creator so it validates the target and the data.
const WRAPPER: &str = include_str!("processing/wrapper.js");
