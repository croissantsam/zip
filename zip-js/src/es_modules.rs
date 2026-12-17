//! A small ES module evaluator for scripts that use `import` or `import()`.
//!
//! Module graphs are loaded and evaluated synchronously through the script
//! loader of the host. A module request uses the page URL and the referrer
//! policy of the document that started the import.

use crate::ScriptError;
use std::cell::RefCell;
use v8::{
    FixedArray, Global, Local, Module, PinScope, Promise, PromiseResolver, String as V8String,
    Value,
};
use zip_net::{DataUrl, Url};

#[derive(Clone)]
struct ModuleEnv {
    base: String,
    page: String,
    policy: String,
}

thread_local! {
    static ENV: RefCell<Option<ModuleEnv>> = const { RefCell::new(None) };
    static KEEP_ALIVE: RefCell<Vec<Global<Module>>> = const { RefCell::new(Vec::new()) };
}

fn current_env() -> ModuleEnv {
    ENV.with(|cell| {
        cell.borrow().clone().unwrap_or(ModuleEnv {
            base: String::new(),
            page: String::new(),
            policy: "strict-origin-when-cross-origin".to_owned(),
        })
    })
}

/// Resolves `specifier` against `base`, returning an absolute URL.
fn resolve_specifier(base: &str, specifier: &str) -> Option<String> {
    if let Ok(url) = Url::parse(specifier) {
        return Some(url.to_string());
    }
    if base.is_empty() {
        return None;
    }
    Url::parse(base)
        .ok()?
        .join(specifier)
        .ok()
        .map(|url| url.to_string())
}

/// Loads the source text of a module URL, decoded from `data:` or from the
/// script loader of the host.
fn load_module_source(url: &str, page: &str, policy: &str) -> Option<(String, String)> {
    if let Ok(parsed) = Url::parse(url)
        && let Ok(Some(data)) = DataUrl::parse(&parsed)
    {
        return String::from_utf8(data.bytes().to_vec())
            .ok()
            .map(|text| (text, url.to_owned()));
    }
    let request = crate::ScriptRequest {
        url: url.to_owned(),
        referrer: (!page.is_empty()).then(|| page.to_owned()),
        referrer_policy: if policy.is_empty() {
            "strict-origin-when-cross-origin".to_owned()
        } else {
            policy.to_owned()
        },
    };
    let source = crate::load_script_resource(&request)?;
    let final_url = if source.url.is_empty() {
        url.to_owned()
    } else {
        source.url
    };
    Some((source.text, final_url))
}

/// Asks the current realm whether CSP allows a module URL.
fn module_allowed(
    scope: &mut PinScope<'_, '_>,
    context: Local<'_, v8::Context>,
    url: &str,
) -> bool {
    let global = context.global(scope);
    let Some(key) = V8String::new(scope, "__zipCSPAllowModule") else {
        return true;
    };
    let Some(value) = global.get(scope, key.into()) else {
        return true;
    };
    let Ok(function) = Local::<v8::Function>::try_from(value) else {
        return true;
    };
    let Some(argument) = V8String::new(scope, url) else {
        return true;
    };
    function
        .call(scope, global.into(), &[argument.into()])
        .is_none_or(|value| value.is_true())
}

/// Compiles one module and keeps it alive while the graph is instantiated.
fn compile_module<'s>(
    scope: &mut PinScope<'s, '_>,
    source: &str,
    resource_name: &str,
) -> Option<Local<'s, Module>> {
    let text = V8String::new(scope, source)?;
    let name = V8String::new(scope, resource_name)?;
    let origin = v8::ScriptOrigin::new(
        scope,
        name.into(),
        0,
        0,
        false,
        0,
        None,
        false,
        false,
        true,
        None,
    );
    let mut source = v8::script_compiler::Source::new(text, Some(&origin));
    let module = v8::script_compiler::compile_module(scope, &mut source)?;
    let global = Global::new(scope, module);
    KEEP_ALIVE.with(|cell| cell.borrow_mut().push(global));
    Some(module)
}

/// Resolves a static `import` while V8 instantiates a module graph.
#[allow(clippy::unnecessary_wraps)]
fn resolve_module_callback<'s>(
    context: Local<'s, v8::Context>,
    specifier: Local<'s, V8String>,
    _import_attributes: Local<'s, FixedArray>,
    _referrer: Local<'s, Module>,
) -> Option<Local<'s, Module>> {
    v8::callback_scope!(unsafe scope, context);
    let specifier = specifier.to_rust_string_lossy(scope);
    let env = current_env();
    let url = resolve_specifier(&env.base, &specifier)?;
    let (source, final_url) = load_module_source(&url, &env.page, &env.policy)?;
    if !module_allowed(scope, context, &final_url) {
        return None;
    }
    compile_module(scope, &source, &url)
}

/// Compiles, instantiates and evaluates `source` as a module in the current
/// realm. `base` resolves its static imports.
pub(crate) fn evaluate_module(
    scope: &mut PinScope<'_, '_>,
    source: &str,
    base: &str,
    page: &str,
    policy: &str,
) -> Result<(), ScriptError> {
    let previous = ENV.with(|cell| {
        cell.borrow_mut().replace(ModuleEnv {
            base: base.to_owned(),
            page: page.to_owned(),
            policy: if policy.is_empty() {
                "strict-origin-when-cross-origin".to_owned()
            } else {
                policy.to_owned()
            },
        })
    });
    KEEP_ALIVE.with(|cell| cell.borrow_mut().clear());
    let failure = (|| {
        let module = compile_module(scope, source, base)?;
        if module
            .instantiate_module(scope, resolve_module_callback)
            .is_none_or(|ok| !ok)
        {
            return None;
        }
        module.evaluate(scope)?;
        Some(())
    })();
    KEEP_ALIVE.with(|cell| cell.borrow_mut().clear());
    ENV.with(|cell| *cell.borrow_mut() = previous);
    failure.ok_or_else(|| ScriptError {
        name: "Error".to_owned(),
        message: "module evaluation failed".to_owned(),
    })
}

/// Reads `[pageUrl, policy]` from the global of the current realm.
fn import_context(
    scope: &mut PinScope<'_, '_>,
    context: Local<'_, v8::Context>,
) -> (String, String) {
    let global = context.global(scope);
    let mut page = String::new();
    let mut policy = "strict-origin-when-cross-origin".to_owned();
    if let Some(key) = V8String::new(scope, "__zipModuleImportContext")
        && let Some(value) = global.get(scope, key.into())
        && let Ok(function) = v8::Local::<v8::Function>::try_from(value)
        && let Some(value) = function.call(scope, global.into(), &[])
        && let Ok(array) = v8::Local::<v8::Array>::try_from(value)
    {
        for (index, slot) in ["0", "1"].into_iter().enumerate() {
            if let Some(key) = V8String::new(scope, slot)
                && let Some(item) = array.get(scope, key.into())
                && !item.is_undefined()
                && !item.is_null()
            {
                let text = item.to_rust_string_lossy(scope);
                if index == 0 {
                    page = text;
                } else if !text.is_empty() {
                    policy = text;
                }
            }
        }
    }
    (page, policy)
}

/// Host callback for `import(specifier)`.
fn dynamic_import<'s>(
    scope: &mut PinScope<'s, '_>,
    _host_defined_options: Local<'s, v8::Data>,
    resource_name: Local<'s, Value>,
    specifier: Local<'s, V8String>,
    _import_attributes: Local<'s, FixedArray>,
) -> Option<Local<'s, Promise>> {
    let resolver = PromiseResolver::new(scope)?;
    let promise = resolver.get_promise(scope);
    let context = scope.get_current_context();
    let (page, policy) = import_context(scope, context);
    let specifier = specifier.to_rust_string_lossy(scope);
    let base = if !page.is_empty() {
        page.clone()
    } else if resource_name.is_string() {
        resource_name.to_rust_string_lossy(scope)
    } else {
        String::new()
    };
    let Some(url) = resolve_specifier(&base, &specifier) else {
        let message = V8String::new(scope, "cannot resolve module")?;
        resolver.reject(scope, message.into());
        return Some(promise);
    };
    let Some((source, final_url)) = load_module_source(&url, &page, &policy) else {
        let message = V8String::new(scope, "cannot load module")?;
        resolver.reject(scope, message.into());
        return Some(promise);
    };
    if !module_allowed(scope, context, &final_url) {
        let message = V8String::new(scope, "cannot load module")?;
        resolver.reject(scope, message.into());
        return Some(promise);
    }
    let previous = ENV.with(|cell| {
        cell.borrow_mut().replace(ModuleEnv {
            base: url.clone(),
            page: page.clone(),
            policy: policy.clone(),
        })
    });
    KEEP_ALIVE.with(|cell| cell.borrow_mut().clear());
    let evaluated = (|| {
        let module = compile_module(scope, &source, &url)?;
        if module
            .instantiate_module(scope, resolve_module_callback)
            .is_none_or(|ok| !ok)
        {
            return None;
        }
        module.evaluate(scope)?;
        Some(module.get_module_namespace())
    })();
    KEEP_ALIVE.with(|cell| cell.borrow_mut().clear());
    ENV.with(|cell| *cell.borrow_mut() = previous);
    match evaluated {
        Some(namespace) => {
            resolver.resolve(scope, namespace);
        }
        None => {
            let message = V8String::new(scope, "module evaluation failed")?;
            resolver.reject(scope, message.into());
        }
    }
    Some(promise)
}

/// Installs the dynamic import callback on an isolate.
pub(crate) fn install(isolate: &mut v8::OwnedIsolate) {
    isolate.set_host_import_module_dynamically_callback(dynamic_import);
}
