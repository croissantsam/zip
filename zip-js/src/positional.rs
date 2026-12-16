//! The HTML partial-update methods: `appendHTML`, `prependHTML`, `beforeHTML`,
//! `afterHTML`, `replaceWithHTML`, their `Unsafe` twins and `setHTML`.
//!
//! The feature-module contract is in [`super`]: `install` adds the classes and
//! the globals of one realm. This module owns the methods and the hook, and the
//! parse and insert algorithms live in [`crate::dom`].
//!
//! The methods exist in two families. The safe family drops every script from
//! the markup it parses, and the `Unsafe` family keeps it. Both take a second
//! argument, the parser options, whose `sanitizer.removeElements` names further
//! elements to drop.

use super::bindings::{
    node_from_object, node_object, string, throw_dom_error, throw_dom_exception, throw_type_error,
};
use super::dom::{self, Insertion};
use super::{ScriptError, with_session_mut};
use v8::{Array, FunctionCallbackArguments, Local, Object, PinScope, ReturnValue, Value};
use zip_dom::NodeId;

/// The methods of one realm.
///
/// A wrapper takes one declared argument, because the cases read the length of
/// the method, and reads the options from `arguments`.
const CLASSES: &str = r#"
(function () {
  'use strict';

  if (globalThis.__zipPartialUpdateClasses === true) {
    return;
  }
  globalThis.__zipPartialUpdateClasses = true;

  function make(name) {
    return function (html) {
      var options = arguments.length > 1 ? arguments[1] : undefined;
      if (name.slice(-6) === 'Unsafe' &&
          typeof globalThis.__zipResolvePartialInput === 'function') {
        var resolved = globalThis.__zipResolvePartialInput(this, name, html, options);
        html = resolved.html;
        options = resolved.options;
      }
      if (name.indexOf('before') === 0 || name.indexOf('after') === 0 ||
          name.indexOf('replaceWith') === 0) {
        rejectPlainFragment(this);
      }
      return globalThis.__zipPartialUpdate(this, name, html, options);
    };
  }

  // A sibling position on a node whose parent is a plain document fragment is a
  // hierarchy error. The content of a template and a shadow root are fragments
  // with a host, and they accept the insert.
  function rejectPlainFragment(receiver) {
    var parent = receiver.parentNode;
    if (parent === null || parent === undefined || parent.nodeType !== 11) {
      return;
    }
    if (parent.__zipIsTemplateContents === true) {
      return;
    }
    if (globalThis.ShadowRoot !== undefined && parent instanceof globalThis.ShadowRoot) {
      return;
    }
    throw new DOMException(
      'The parent is a document fragment', 'HierarchyRequestError');
  }

  function install(target, names) {
    for (var index = 0; index < names.length; index++) {
      var name = names[index];
      var method = make(name);
      Object.defineProperty(method, 'name', {value: name, configurable: true});
      Object.defineProperty(target, name, {
        value: method, writable: true, enumerable: true, configurable: true
      });
    }
  }

  install(Element.prototype, [
    'appendHTML', 'appendHTMLUnsafe',
    'prependHTML', 'prependHTMLUnsafe',
    'beforeHTML', 'beforeHTMLUnsafe',
    'afterHTML', 'afterHTMLUnsafe',
    'replaceWithHTML', 'replaceWithHTMLUnsafe',
    'setHTML', 'setHTMLUnsafe'
  ]);
  if (globalThis.ShadowRoot !== undefined) {
    install(ShadowRoot.prototype, [
      'appendHTML', 'appendHTMLUnsafe', 'prependHTML', 'prependHTMLUnsafe',
      'setHTML', 'setHTMLUnsafe'
    ]);
  }
  install(CharacterData.prototype, [
    'beforeHTML', 'beforeHTMLUnsafe',
    'afterHTML', 'afterHTMLUnsafe',
    'replaceWithHTML', 'replaceWithHTMLUnsafe'
  ]);

  // `insertAdjacentHTML` parses its markup with the element itself as context
  // in every position, so the host owns both the parse and the insert. It is
  // not one of the partial-update methods: a sibling position on a node with no
  // parent, or on a node whose parent is a document, throws instead of doing
  // nothing.
  var insertAdjacentHTML = function (position, text) {
    if (arguments.length < 2) {
      throw new TypeError(
        "Failed to execute 'insertAdjacentHTML': 2 arguments required, but only " +
        arguments.length + ' present.'
      );
    }
    var options = typeof globalThis.__zipResolveParserOptions === 'function'
      ? globalThis.__zipResolveParserOptions(this, 'insertAdjacentHTML', undefined)
      : undefined;
    globalThis.__zipInsertAdjacentHTML(this, String(position), String(text), options);
  };
  Object.defineProperty(insertAdjacentHTML, 'length', {value: 2, configurable: true});
  Object.defineProperty(Element.prototype, 'insertAdjacentHTML', {
    value: insertAdjacentHTML, writable: true, enumerable: true, configurable: true
  });
})();
"#;

/// Installs the partial-update methods and their hook. Called once per realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let error = || ScriptError {
        name: "Error".to_owned(),
        message: "cannot install the partial-update methods".to_owned(),
    };
    let global = scope.get_current_context().global(scope);
    if let Some(name) = string(scope, "__zipPartialUpdate") {
        let function = v8::Function::new(scope, partial_update).ok_or_else(error)?;
        global.set(scope, name.into(), function.into());
    }
    if let Some(name) = string(scope, "__zipInsertAdjacentHTML") {
        let function = v8::Function::new(scope, insert_adjacent_html).ok_or_else(error)?;
        global.set(scope, name.into(), function.into());
    }
    let source = string(scope, CLASSES).ok_or_else(error)?;
    let script = v8::Script::compile(scope, source, None).ok_or_else(error)?;
    script.run(scope).ok_or_else(error)?;
    Ok(())
}

/// Runs one partial-update method.
///
/// `this` is the receiver, the first argument is the markup and the second one
/// is the options object. A sibling position on a node with no parent returns
/// `undefined` without an exception, as the standard says.
fn partial_update(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    // The wrapper passes the receiver as its first argument, so `this` is the
    // global object here.
    let value = arguments.get(0);
    if value.is_null_or_undefined() {
        throw_type_error(scope, "not a DOM node");
        return;
    }
    let Some(object) = value.to_object(scope) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let Some(receiver) = node_from_object(scope, object) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let name = arguments.get(1).to_rust_string_lossy(scope);
    let html = arguments.get(2).to_rust_string_lossy(scope);
    let safe = !name.ends_with("Unsafe");
    let options = arguments.get(3);
    let removed = removed_elements(scope, options);
    let filter = fragment_sanitizer(scope, options, safe, &removed);
    // Only the unsafe family runs the scripts of the markup, and only when the
    // caller or the Trusted Types policy asks for it with `{runScripts: true}`.
    let run_scripts = !safe && option_flag(scope, options, "runScripts");
    return_value.set(v8::undefined(scope).into());
    if name.starts_with("setHTML") {
        let outcome = with_session_mut(|session| {
            dom::set_html(&mut session.document, receiver, &html, &filter)
        });
        match outcome {
            Some(Ok(inserted)) => {
                if run_scripts {
                    super::connection::prepare_scripts(scope, &inserted);
                } else {
                    mark_scripts_started(&inserted);
                }
                attach_declarative_shadow_roots(scope, &inserted);
                notify_inserted(scope, &inserted);
            }
            Some(Err(error)) => throw_dom_error(scope, error),
            None => {}
        }
        return;
    }
    let Some(insertion) = Insertion::from_method_name(&name) else {
        throw_type_error(scope, "unknown partial-update method");
        return;
    };
    let outcome = with_session_mut(|session| {
        dom::partial_update(&mut session.document, receiver, insertion, &html, &filter)
    });
    match outcome {
        Some(Ok(Some(update))) => {
            attach_declarative_shadow_roots(scope, &update.inserted);
            notify_inserted(scope, &update.inserted);
            if run_scripts && update.runs_scripts {
                super::connection::prepare_scripts(scope, &update.inserted);
            } else {
                mark_scripts_started(&update.inserted);
            }
        }
        Some(Ok(None)) | None => {}
        Some(Err(error)) => throw_dom_error(scope, error),
    }
}

/// Runs the custom element stages for the nodes one call inserted.
fn notify_inserted(scope: &mut PinScope<'_, '_>, inserted: &[NodeId]) {
    call_nodes_hook(scope, "__zipCustomElementUpgrade", inserted);
    call_nodes_hook(scope, "__zipCustomElementConnected", inserted);
}

/// Calls a global hook with an array of nodes.
fn call_nodes_hook(scope: &mut PinScope<'_, '_>, name: &str, nodes: &[NodeId]) {
    if nodes.is_empty() {
        return;
    }
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, name) else {
        return;
    };
    let Some(function) = global.get(scope, key.into()) else {
        return;
    };
    if !function.is_function() {
        return;
    }
    let array = Array::new(scope, nodes.len() as i32);
    for (index, node) in nodes.iter().enumerate() {
        let object = node_object(scope, *node);
        array.set_index(scope, index as u32, object.into());
    }
    let function = function.cast::<v8::Function>();
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    function.call(&try_catch, global.into(), &[array.into()]);
}

/// Attaches the declarative shadow roots of the nodes one call inserted.
///
/// A `<template shadowrootmode>` becomes the shadow root of its parent element,
/// and the template leaves the tree. The shadow classes hold their records in
/// JavaScript, so the host builds the array of new nodes and lets
/// `__zipAttachDeclarativeShadowRoots` walk it.
pub(crate) fn attach_declarative_shadow_roots(scope: &mut PinScope<'_, '_>, inserted: &[NodeId]) {
    if inserted.is_empty() {
        return;
    }
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipAttachDeclarativeShadowRoots") else {
        return;
    };
    let Some(function) = global.get(scope, key.into()) else {
        return;
    };
    if !function.is_function() {
        return;
    }
    let array = Array::new(scope, inserted.len() as i32);
    for (index, node) in inserted.iter().enumerate() {
        let object = node_object(scope, *node);
        array.set_index(scope, index as u32, object.into());
    }
    let function = function.cast::<v8::Function>();
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    function.call(&try_catch, global.into(), &[array.into()]);
}

/// Marks the scripts of the nodes one call inserted as already started.
fn mark_scripts_started(inserted: &[NodeId]) {
    let _ = with_session_mut(|session| {
        dom::mark_scripts_started(&session.document, inserted);
    });
}

/// Resolves the parser options through the Trusted Types default policy.
///
/// Without Trusted Types enforcement, or without a default policy callback,
/// the options stay as the caller passed them.
pub(crate) fn resolve_parser_options<'s>(
    scope: &mut PinScope<'s, '_>,
    receiver: Local<'_, Object>,
    name: &str,
    options: Local<'_, Value>,
) -> Option<Local<'s, Value>> {
    let global = scope.get_current_context().global(scope);
    let key = string(scope, "__zipResolveParserOptions")?;
    let hook = global.get(scope, key.into())?;
    if !hook.is_function() {
        return None;
    }
    let name_value = string(scope, name)?;
    let function = hook.cast::<v8::Function>();
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    function.call(
        &try_catch,
        global.into(),
        &[receiver.into(), name_value.into(), options],
    )
}

/// Reads one boolean member of the options object.
pub(crate) fn option_flag(
    scope: &mut PinScope<'_, '_>,
    options: Local<'_, Value>,
    name: &str,
) -> bool {
    let Ok(options) = Local::<Object>::try_from(options) else {
        return false;
    };
    let Some(key) = string(scope, name) else {
        return false;
    };
    let Some(value) = options.get(scope, key.into()) else {
        return false;
    };
    value.boolean_value(scope)
}

/// Runs `Element.prototype.insertAdjacentHTML`.
///
/// The wrapper checks the argument count and converts the two strings, and the
/// position check is the standard's first step. A sibling position with no
/// parent, or with a document as parent, throws `NoModificationAllowedError`.
fn insert_adjacent_html(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let value = arguments.get(0);
    if value.is_null_or_undefined() {
        throw_type_error(scope, "not a DOM node");
        return;
    }
    let Some(object) = value.to_object(scope) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let Some(receiver) = node_from_object(scope, object) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let position = arguments
        .get(1)
        .to_rust_string_lossy(scope)
        .to_ascii_lowercase();
    let html = arguments.get(2).to_rust_string_lossy(scope);
    let options = arguments.get(3);
    let run_scripts = option_flag(scope, options, "runScripts");
    let insertion = match position.as_str() {
        "beforebegin" => Insertion::Before,
        "afterbegin" => Insertion::Prepend,
        "beforeend" => Insertion::Append,
        "afterend" => Insertion::After,
        _ => {
            throw_dom_exception(
                scope,
                "SyntaxError",
                "the position is not one of 'beforeBegin', 'afterBegin', 'beforeEnd' or 'afterEnd'",
            );
            return;
        }
    };
    let outcome = with_session_mut(|session| {
        dom::insert_adjacent_html(&mut session.document, receiver, insertion, &html)
    });
    match outcome {
        Some(Ok(dom::AdjacentHtml::Done(inserted))) => {
            if run_scripts {
                super::connection::prepare_scripts(scope, &inserted);
            } else {
                mark_scripts_started(&inserted);
            }
        }
        Some(Ok(dom::AdjacentHtml::NoPlace)) => throw_dom_exception(
            scope,
            "NoModificationAllowedError",
            "the element has no parent to insert next to",
        ),
        Some(Ok(dom::AdjacentHtml::NotWellFormed)) => {
            throw_dom_exception(scope, "SyntaxError", "the markup is not well-formed XML")
        }
        None => {}
        Some(Err(error)) => throw_dom_error(scope, error),
    }
}

/// Builds the fragment filter of one partial-update call.
fn fragment_sanitizer(
    scope: &mut PinScope<'_, '_>,
    options: Local<'_, Value>,
    safe: bool,
    removed: &[String],
) -> dom::FragmentSanitizer {
    let mut filter = dom::FragmentSanitizer {
        safe,
        allowed: None,
        removed: removed.to_vec(),
        replaced: Vec::new(),
        allowed_attributes: None,
        removed_attributes: Vec::new(),
        allowed_processing_instructions: None,
        removed_processing_instructions: Vec::new(),
        allow_comments: true,
        allow_declarative_shadow: !safe,
    };
    let Ok(options) = Local::<Object>::try_from(options) else {
        return filter;
    };
    let Some(key) = string(scope, "sanitizer") else {
        return filter;
    };
    let Some(sanitizer) = options.get(scope, key.into()) else {
        return filter;
    };
    let Ok(sanitizer) = Local::<Object>::try_from(sanitizer) else {
        return filter;
    };
    if let Some(names) = sanitizer_name_list(scope, sanitizer, "elements") {
        filter.allowed = Some(names);
    }
    if let Some(names) = sanitizer_name_list(scope, sanitizer, "replaceWithChildrenElements") {
        filter.replaced = names;
    }
    if let Some(names) = sanitizer_name_list(scope, sanitizer, "attributes") {
        filter.allowed_attributes = Some(names);
    }
    if let Some(names) = sanitizer_name_list(scope, sanitizer, "removeAttributes") {
        filter.removed_attributes = names;
    }
    if let Some(names) = sanitizer_name_list(scope, sanitizer, "processingInstructions") {
        filter.allowed_processing_instructions = Some(names);
    }
    if let Some(names) = sanitizer_name_list(scope, sanitizer, "removeProcessingInstructions") {
        filter.removed_processing_instructions = names;
    }
    if let Some(key) = string(scope, "comments")
        && let Some(value) = sanitizer.get(scope, key.into())
        && !value.is_null_or_undefined()
    {
        filter.allow_comments = value.boolean_value(scope);
    }
    filter
}

/// Reads one list of element names from a sanitizer object.
fn sanitizer_name_list(
    scope: &mut PinScope<'_, '_>,
    sanitizer: Local<'_, Object>,
    property: &str,
) -> Option<Vec<String>> {
    let key = string(scope, property)?;
    let value = sanitizer.get(scope, key.into())?;
    if value.is_null_or_undefined() {
        return None;
    }
    let Ok(list) = Local::<Array>::try_from(value) else {
        return None;
    };
    let mut names = Vec::new();
    for index in 0..list.length() {
        let Some(item) = list.get_index(scope, index) else {
            continue;
        };
        let name = if item.is_string() {
            item.to_rust_string_lossy(scope)
        } else if let Ok(entry) = Local::<Object>::try_from(item)
            && let Some(key) = string(scope, "name")
            && let Some(value) = entry.get(scope, key.into())
        {
            value.to_rust_string_lossy(scope)
        } else {
            String::new()
        };
        if !name.is_empty() {
            names.push(name.to_ascii_lowercase());
        }
    }
    Some(names)
}

/// Reads `options.sanitizer.removeElements` as a list of element names.
fn removed_elements(scope: &mut PinScope<'_, '_>, options: Local<'_, Value>) -> Vec<String> {
    let mut removed = Vec::new();
    let Ok(options) = Local::<Object>::try_from(options) else {
        return removed;
    };
    let Some(key) = string(scope, "sanitizer") else {
        return removed;
    };
    let Some(sanitizer) = options.get(scope, key.into()) else {
        return removed;
    };
    let Ok(sanitizer) = Local::<Object>::try_from(sanitizer) else {
        return removed;
    };
    let Some(key) = string(scope, "removeElements") else {
        return removed;
    };
    let Some(list) = sanitizer.get(scope, key.into()) else {
        return removed;
    };
    let Ok(list) = Local::<Array>::try_from(list) else {
        return removed;
    };
    for index in 0..list.length() {
        if let Some(item) = list.get_index(scope, index) {
            let name = item.to_rust_string_lossy(scope);
            if !name.is_empty() {
                removed.push(name.to_ascii_lowercase());
            }
        }
    }
    removed
}
