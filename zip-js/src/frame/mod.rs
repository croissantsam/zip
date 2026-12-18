//! `iframe`: the nested document, its window and its `load` event.
//!
//! The feature-module contract is in [`super`]. A frame with no resource to
//! read, which is a frame with no `src`, an empty one or `about:blank`, has its
//! document at once. A frame with a `src` gets one when its load runs, and
//! `contentDocument` stays `null` until then, as a browser reports it. So
//! `document` and the element bindings stay unchanged. A frame document gets a
//! realm of its own in the isolate of the page, so its window is a real window
//! of a real realm, as a browser gives one realm per window.
//!
//! A `srcdoc` is parsed directly. A `src` asks the host for its source through
//! [`super::load_frame_source`], because the engine reads no file and opens no
//! socket itself. A source the host does not have gives no document at all: the
//! `load` event still fires, because a browser reports a failed load with one,
//! but the frame stays empty. Removing a frame from the document fires
//! `pagehide` and `unload` on its window before it disconnects.
//!
//! A form submission with a frame target reaches [`CLASSES`] through
//! `__zipNavigateFrame`: the frame whose `name` matches gets the address as its
//! `src`, so it loads and fires `load` as a navigation does. The window of a
//! frame reads its own address from its `location` object.

use super::bindings::{error, node_object, set_function, string};
use crate::ScriptError;
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};
use zip_dom::NodeId;
use zip_net::{DataUrl, Url};

/// The frame surface of one realm.
///
/// The classes are installed before the global `document` exists, so nothing
/// here reads it: the element prototype comes from the class table, and the
/// `load`, `pagehide` and `unload` events follow the tree writes and the
/// source attributes.
const FRAMES: &str = concat!(
    include_str!("js/helpers.js"),
    include_str!("js/csp_parse.js"),
    include_str!("js/csp_intersect.js"),
    include_str!("js/csp_enforce.js"),
    include_str!("js/source.js"),
    include_str!("js/history.js"),
    include_str!("js/location.js"),
    include_str!("js/policy.js"),
    include_str!("js/build.js"),
    include_str!("js/schedule.js"),
    include_str!("js/tree.js"),
);

/// Installs the `iframe` methods and the source attributes of a frame.
///
/// Compiles the JavaScript of the module. Called once per realm, before the
/// global `document` exists.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let source = string(scope, FRAMES).ok_or_else(|| error("cannot allocate the frame classes"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the frame classes"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the frame classes"))?;
    let global = scope.get_current_context().global(scope);
    set_function(scope, global, "__zipReferrerFor", referrer_for_binding);
    set_function(scope, global, "__zipLoadFrameSource", load_frame_source);
    set_function(scope, global, "__zipLoadFrameResource", load_frame_resource);
    set_function(
        scope,
        global,
        "__zipLoadFrameScriptSource",
        load_frame_script_source,
    );
    set_function(scope, global, "__zipHasFrameLoader", has_frame_loader);
    set_function(scope, global, "__zipOpenFrameRealm", open_frame_realm);
    set_function(scope, global, "__zipEvalInFrame", eval_in_frame);
    set_function(
        scope,
        global,
        "__zipEvalModuleInFrame",
        eval_module_in_frame,
    );
    Ok(())
}

/// Runs `__zipHasFrameLoader`: whether the host loads a frame source itself.
///
/// A host that does gets the frame document as soon as the page reads it, so
/// the frame builds in place instead of waiting for a navigation.
fn has_frame_loader(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    return_value.set(v8::Boolean::new(scope, crate::has_frame_loader()).into());
}

/// Runs `__zipOpenFrameRealm`: the window of a frame document, or undefined.
///
/// A frame gets one realm per document root. The realm installs the same
/// bindings against that document, in the isolate of the page.
fn open_frame_realm(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(root) = arguments
        .get(0)
        .uint32_value(scope)
        .and_then(NodeId::from_raw)
    else {
        return;
    };
    if let Ok(global) = super::realm::open_frame_realm(scope, root) {
        return_value.set(global.into());
    }
}

/// Tells the frame module that a direct attribute write changed `node`.
///
/// `setAttribute` and its family write the store directly, so the frame module
/// sees the change through this hook and schedules the new source.
pub(crate) fn attribute_changed(scope: &mut PinScope<'_, '_>, node: NodeId, name: &str) {
    if !name.eq_ignore_ascii_case("src")
        && !name.eq_ignore_ascii_case("srcdoc")
        && !name.eq_ignore_ascii_case("data")
    {
        return;
    }
    let is_frame = super::with_session(|session| {
        session
            .document
            .node(node)
            .and_then(|node| node.data().as_element())
            .is_some_and(|element| {
                matches!(element.name(), "iframe" | "frame" | "object" | "embed")
            })
    })
    .unwrap_or(false);
    if !is_frame {
        return;
    }
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipFrameAttributeChanged") else {
        return;
    };
    let Some(hook) = global
        .get(scope, key.into())
        .and_then(|value| v8::Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    let Some(name_value) = string(scope, name) else {
        return;
    };
    let object = node_object(scope, node);
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    hook.call(
        &try_catch,
        global.into(),
        &[object.into(), name_value.into()],
    );
}

/// Runs the `pagehide` and `unload` events of the frames a tree write removes.
///
/// Called before the write, while the frame is still connected: a listener of
/// a disconnected frame does not run in this engine.
pub(crate) fn disconnect_before(scope: &mut PinScope<'_, '_>, nodes: &[NodeId]) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipFrameDisconnect") else {
        return;
    };
    let Some(hook) = global
        .get(scope, key.into())
        .and_then(|value| v8::Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    for node in nodes {
        let object = node_object(scope, *node);
        let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
        let try_catch = try_catch.init();
        let _ = hook.call(&try_catch, global.into(), &[object.into()]);
    }
}

/// Fires the `pagehide` and `unload` events of frames that were removed.
pub(crate) fn disconnect_after(scope: &mut PinScope<'_, '_>) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipFrameDisconnectAfter") else {
        return;
    };
    let Some(hook) = global
        .get(scope, key.into())
        .and_then(|value| v8::Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = hook.call(&try_catch, global.into(), &[]);
}

/// Runs `__zipEvalInFrame`: one script of a frame document, in its realm.
///
/// A script that throws is ignored: a browser reports the error and still
/// loads the frame.
fn eval_in_frame(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(root) = arguments
        .get(0)
        .uint32_value(scope)
        .and_then(NodeId::from_raw)
    else {
        return;
    };
    let source = arguments.get(1).to_rust_string_lossy(scope);
    super::realm::eval_in_frame_realm(scope, root, &source);
}

/// Runs `__zipEvalModuleInFrame`: one module script of a frame document.
fn eval_module_in_frame(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(root) = arguments
        .get(0)
        .uint32_value(scope)
        .and_then(NodeId::from_raw)
    else {
        return;
    };
    let source = arguments.get(1).to_rust_string_lossy(scope);
    let base = arguments.get(2).to_rust_string_lossy(scope);
    let page = arguments.get(3).to_rust_string_lossy(scope);
    let policy = arguments.get(4).to_rust_string_lossy(scope);
    super::realm::eval_module_in_frame_realm(scope, root, &source, &base, &page, &policy);
}

/// Runs `__zipReferrerFor`: the referrer a request from `page_url` to
/// `target_url` carries under `policy`, or the empty string.
fn referrer_for_binding(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let page = arguments.get(0).to_rust_string_lossy(scope);
    let policy = arguments.get(1).to_rust_string_lossy(scope);
    let target = arguments.get(2).to_rust_string_lossy(scope);
    let value = zip_net::referrer_for(&page, &policy, &target).unwrap_or_default();
    if let Some(value) = string(scope, &value) {
        return_value.set(value.into());
    }
}

/// Builds the request a frame resource asks for from the JS arguments.
fn frame_request(
    scope: &mut PinScope<'_, '_>,
    arguments: &FunctionCallbackArguments<'_>,
) -> crate::FrameRequest {
    let url = arguments.get(0).to_rust_string_lossy(scope);
    let page = arguments.get(1).to_rust_string_lossy(scope);
    let policy = arguments.get(2).to_rust_string_lossy(scope);
    let method = arguments.get(3).to_rust_string_lossy(scope);
    let content_type = arguments.get(4).to_rust_string_lossy(scope);
    let body = arguments.get(5).to_rust_string_lossy(scope);
    let required_csp = arguments.get(6).to_rust_string_lossy(scope);
    crate::FrameRequest {
        url,
        referrer: (!page.is_empty()).then_some(page),
        referrer_policy: if policy.is_empty() {
            "strict-origin-when-cross-origin".to_owned()
        } else {
            policy
        },
        method: if method.is_empty() {
            "GET".to_owned()
        } else {
            method
        },
        content_type: (!content_type.is_empty()).then_some(content_type),
        body: body.chars().map(|character| character as u8).collect(),
        required_csp: (!required_csp.is_empty()).then_some(required_csp),
    }
}

/// Runs `__zipLoadFrameSource`: the text of a frame source, or undefined.
///
/// The engine reads nothing itself, so a host that sets no loader, or that does
/// not know the URL, gives undefined and the frame stays empty.
fn load_frame_source(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let request = frame_request(scope, &arguments);
    if let Some(source) = super::load_frame_source(&request)
        && let Some(value) = string(scope, &source.text)
    {
        return_value.set(value.into());
    }
}

/// Runs `__zipLoadFrameResource`: the text, response type and final URL of a
/// frame source as an object, or undefined.
fn load_frame_resource(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let request = frame_request(scope, &arguments);
    let url = request.url.clone();
    let source = if url.starts_with("data:") {
        Url::parse(&url).ok().and_then(|parsed| {
            DataUrl::parse(&parsed).ok().flatten().map(|data| {
                let text = String::from_utf8_lossy(data.bytes()).into_owned();
                crate::FrameSource {
                    text,
                    content_type: Some(data.content_type().to_owned()),
                    referrer_policy: None,
                    refresh: None,
                    content_security_policy: Vec::new(),
                    content_security_policy_report_only: Vec::new(),
                    allow_csp_from: None,
                    reporting_endpoints: None,
                    report_to: None,
                    url: url.clone(),
                    url_list: vec![url.clone()],
                }
            })
        })
    } else {
        super::load_frame_source(&request)
    };
    let Some(source) = source else {
        return;
    };
    let object = v8::Object::new(scope);
    let Some(text) = string(scope, &source.text) else {
        return;
    };
    let Some(text_key) = string(scope, "text") else {
        return;
    };
    let _ = object.set(scope, text_key.into(), text.into());
    if let Some(content_type) = source.content_type.as_deref()
        && let (Some(key), Some(value)) =
            (string(scope, "contentType"), string(scope, content_type))
    {
        let _ = object.set(scope, key.into(), value.into());
    }
    if let Some(policy) = source.referrer_policy.as_deref()
        && let (Some(key), Some(value)) = (string(scope, "referrerPolicy"), string(scope, policy))
    {
        let _ = object.set(scope, key.into(), value.into());
    }
    if let Some(refresh) = source.refresh.as_deref()
        && let (Some(key), Some(value)) = (string(scope, "refresh"), string(scope, refresh))
    {
        let _ = object.set(scope, key.into(), value.into());
    }
    if !source.content_security_policy.is_empty()
        && let (Some(key), Some(value)) = (
            string(scope, "contentSecurityPolicy"),
            string(scope, &source.content_security_policy.join("\n")),
        )
    {
        let _ = object.set(scope, key.into(), value.into());
    }
    if !source.content_security_policy_report_only.is_empty()
        && let (Some(key), Some(value)) = (
            string(scope, "contentSecurityPolicyReportOnly"),
            string(
                scope,
                &source.content_security_policy_report_only.join("\n"),
            ),
        )
    {
        let _ = object.set(scope, key.into(), value.into());
    }
    if let Some(allow) = source.allow_csp_from.as_deref()
        && let (Some(key), Some(value)) = (string(scope, "allowCspFrom"), string(scope, allow))
    {
        let _ = object.set(scope, key.into(), value.into());
    }
    if let Some(endpoints) = source.reporting_endpoints.as_deref()
        && let (Some(key), Some(value)) = (
            string(scope, "reportingEndpoints"),
            string(scope, endpoints),
        )
    {
        let _ = object.set(scope, key.into(), value.into());
    }
    if let Some(report_to) = source.report_to.as_deref()
        && let (Some(key), Some(value)) = (string(scope, "reportTo"), string(scope, report_to))
    {
        let _ = object.set(scope, key.into(), value.into());
    }
    if let (Some(key), Some(value)) = (string(scope, "url"), string(scope, &source.url)) {
        let _ = object.set(scope, key.into(), value.into());
    }
    if let (Some(key), Some(value)) = (
        string(scope, "urlList"),
        string(scope, &source.url_list.join("\n")),
    ) {
        let _ = object.set(scope, key.into(), value.into());
    }
    return_value.set(object.into());
}

/// Runs `__zipLoadFrameScriptSource`: the text of a script of a frame.
///
/// A `data:` URL is decoded here; any other URL comes from the host loader.
fn load_frame_script_source(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let url = arguments.get(0).to_rust_string_lossy(scope);
    let text = if url.starts_with("data:") {
        Url::parse(&url)
            .ok()
            .and_then(|parsed| DataUrl::parse(&parsed).ok().flatten())
            .and_then(|data| String::from_utf8(data.bytes().to_vec()).ok())
    } else {
        let request = crate::ScriptRequest {
            url,
            referrer: {
                let page = arguments.get(1).to_rust_string_lossy(scope);
                (!page.is_empty()).then_some(page)
            },
            referrer_policy: {
                let policy = arguments.get(2).to_rust_string_lossy(scope);
                if policy.is_empty() {
                    "strict-origin-when-cross-origin".to_owned()
                } else {
                    policy
                }
            },
        };
        super::load_script_resource(&request).map(|source| source.text)
    };
    if let Some(text) = text
        && let Some(value) = string(scope, &text)
    {
        return_value.set(value.into());
    }
}
