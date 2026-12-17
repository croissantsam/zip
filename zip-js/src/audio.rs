//! The Web Audio API of a page realm: contexts, nodes and offline rendering.
//!
//! The feature-module contract is in [`super`]. The graph, the `AudioParam`
//! timelines and the sample processing live in JavaScript under `audio/`,
//! because a context renders from the page's own `Float32Array`s and the
//! crate forbids `unsafe`. This file only bridges one host function:
//! `__zipAudioWorkletLoad` gives an AudioWorklet module its source through
//! the worker script loader, so the realm reads no file and no socket.
//! Nothing here knows about a browser context, a page or the shell.

use crate::ScriptError;
use crate::bindings::{error, set_function, string};
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};

/// The JavaScript of the audio module, joined into one scope.
const CLASSES: &str = concat!(
    "(function () {\n'use strict';\n",
    "if (globalThis.__zipAudioClasses === true) { return; }\n",
    "globalThis.__zipAudioClasses = true;\n",
    include_str!("audio/core.js"),
    "\n",
    include_str!("audio/nodes.js"),
    "\n",
    include_str!("audio/context.js"),
    "\n",
    include_str!("audio/worklet.js"),
    "\n})();\n"
);

/// Installs the Web Audio classes into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let global = scope.get_current_context().global(scope);
    set_function(scope, global, "__zipAudioWorkletLoad", worklet_load);
    let source =
        string(scope, CLASSES).ok_or_else(|| error("cannot allocate the audio classes"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the audio classes"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the audio classes"))?;
    Ok(())
}

/// Runs `__zipAudioWorkletLoad`: the source of one worklet module, or
/// `undefined` when the host has no such resource.
fn worklet_load(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(url) = arguments
        .get(0)
        .to_string(scope)
        .map(|value| value.to_rust_string_lossy(scope))
    else {
        return;
    };
    let request = crate::ScriptRequest {
        url,
        referrer: None,
        referrer_policy: "strict-origin-when-cross-origin".to_owned(),
    };
    if let Some(source) = crate::load_worker_script_resource(&request) {
        if let Some(text) = string(scope, &source.text) {
            return_value.set(text.into());
        }
    }
}
