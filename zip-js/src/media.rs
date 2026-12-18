//! Media resource selection for `audio` and `video` elements.
//!
//! The rules of mixed content and CSP live in their own modules. This module
//! starts the request of a connected media element and reports `loadeddata` or
//! `error` to the element and its `source` child.

use crate::ScriptError;
use crate::bindings::{error, string};
use v8::PinScope;

/// The JavaScript side of the media resource loader.
const MEDIA: &str = include_str!("media.js");

/// Installs the media resource loader into one realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let source = string(scope, MEDIA).ok_or_else(|| error("cannot allocate the media loader"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the media loader"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the media loader"))?;
    Ok(())
}
