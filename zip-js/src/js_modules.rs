//! The engine JavaScript modules of a realm.
//!
//! `scripts/build.mjs` joins every entry of `scripts/bundles.json` into one
//! module graph and writes a small registry script. Each entry and each shared
//! module is a factory in the registry; the runtime keeps one instance of each
//! module per realm. The registry is stored on the realm's global object under
//! a V8 private key, so page scripts never see it and cannot call it.
//!
//! A Rust module installs its entry with [`run`]: the first call of a realm
//! compiles the registry and all later calls run their entry module through
//! the cached registry. Imports between modules are ordinary `import`
//! statements resolved by the build, so two entries that share a module use
//! the same instance and its state.

use crate::ScriptError;
use std::pin::pin;
use v8::{FunctionCallback, Local, MapFnTo, Object, PinScope, Private, String as V8String, Value};

/// The generated registry with every engine module of the crate.
const REGISTRY: &str = include_str!("generated/js_modules.js");

/// Private key that holds the registry object on a realm's global object.
const REGISTRY_KEY: &str = "zip.js.registry";

/// Returns the private host object of the current realm.
///
/// The first call of a realm compiles and saves the module registry. Later
/// calls reuse it. A Rust binding sets or reads its `__zip*` functions on this
/// object instead of the page global, so page scripts never see them.
pub(crate) fn host<'s>(scope: &mut PinScope<'s, '_>) -> Option<Local<'s, Object>> {
    let global = scope.get_current_context().global(scope);
    let key_name = V8String::new(scope, REGISTRY_KEY)?;
    let key = Private::for_api(scope, Some(key_name));
    if let Some(registry) = global
        .get_private(scope, key)
        .and_then(|value| Local::<Object>::try_from(value).ok())
    {
        return host_from_registry(scope, registry);
    }
    let source = V8String::new(scope, REGISTRY)?;
    let script = v8::Script::compile(scope, source, None)?;
    let value = script.run(scope)?;
    let registry = Local::<Object>::try_from(value).ok()?;
    if global.set_private(scope, key, registry.into()) != Some(true) {
        return None;
    }
    host_from_registry(scope, registry)
}

/// Reads the `host` accessor of a registry and calls it.
fn host_from_registry<'s>(
    scope: &mut PinScope<'s, '_>,
    registry: Local<'s, Object>,
) -> Option<Local<'s, Object>> {
    let key = V8String::new(scope, "host")?;
    let value = registry.get(scope, key.into())?;
    let function = Local::<v8::Function>::try_from(value).ok()?;
    let value = function.call(scope, registry.into(), &[])?;
    Local::<Object>::try_from(value).ok()
}

/// Adds a Rust function to the private host object of the current realm.
///
/// This is the replacement for `set_function(scope, global, name, callback)`
/// for `__zip*` names the host object owns.
pub(crate) fn set_function(
    scope: &mut PinScope<'_, '_>,
    name: &str,
    callback: impl MapFnTo<FunctionCallback>,
) {
    let Some(host) = host(scope) else {
        return;
    };
    crate::bindings::set_function(scope, host, name, callback);
}

/// Reads a value from the private host object, then falls back to the page
/// global.
///
/// A helper that takes a dynamic hook name uses this, so names that still live
/// on `globalThis` (the WPT harness, Rust-built page scripts, another realm)
/// keep working.
pub(crate) fn lookup<'s>(scope: &mut PinScope<'s, '_>, name: &str) -> Option<Local<'s, Value>> {
    if let Some(host) = host(scope)
        && let Some(key) = V8String::new(scope, name)
        && let Some(value) = host.get(scope, key.into())
        && !value.is_undefined()
    {
        return Some(value);
    }
    let global = scope.get_current_context().global(scope);
    let key = V8String::new(scope, name)?;
    global.get(scope, key.into())
}

/// Runs one engine entry module in the current realm.
///
/// `id` is the entry path of the bundle, relative to `zip-js/` (for example
/// `src/observable/observable.js`). The call returns a [`ScriptError`] if the
/// registry or the module throws.
pub(crate) fn run(scope: &mut PinScope<'_, '_>, id: &str) -> Result<(), ScriptError> {
    let try_catch = pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let outcome = (|| -> Option<()> {
        let global = try_catch.get_current_context().global(&try_catch);
        let key_name = V8String::new(&try_catch, REGISTRY_KEY)?;
        let key = Private::for_api(&try_catch, Some(key_name));
        let registry = match global
            .get_private(&try_catch, key)
            .and_then(|value| Local::<Object>::try_from(value).ok())
        {
            Some(registry) => registry,
            None => {
                let source = V8String::new(&try_catch, REGISTRY)?;
                let script = v8::Script::compile(&try_catch, source, None)?;
                let value = script.run(&try_catch)?;
                let registry = Local::<Object>::try_from(value).ok()?;
                if global.set_private(&try_catch, key, registry.into()) != Some(true) {
                    return None;
                }
                registry
            }
        };
        let run_key = V8String::new(&try_catch, "run")?;
        let run_value = registry.get(&try_catch, run_key.into())?;
        let run_function = Local::<v8::Function>::try_from(run_value).ok()?;
        let argument = V8String::new(&try_catch, id)?;
        run_function.call(&try_catch, registry.into(), &[argument.into()])?;
        Some(())
    })();
    if try_catch.has_caught() || outcome.is_none() {
        let exception = try_catch.exception();
        let (name, message) = match exception {
            Some(exception) => crate::eval::describe_exception(&try_catch, exception),
            None => ("Error".to_owned(), format!("cannot run engine module {id}")),
        };
        return Err(ScriptError { name, message });
    }
    Ok(())
}
