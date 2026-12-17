//! Element and attribute namespaces for page scripts.
//!
//! The feature-module contract is in [`super`]. This module adds the namespace
//! accessors of `Element`, the `*NS` attribute methods and the namespace
//! lookup methods of `Node`. The classes stay in JavaScript and call the
//! bindings of this module, which own the name rules and reach the document.
//!
//! A qualified name is checked here, before anything reaches the tree: the DOM
//! standard wants `InvalidCharacterError` for a bad name and `NamespaceError`
//! for a prefix without a namespace. The tree only stores the result.

use super::attrs;
use super::bindings::{
    node_from_object, set_function, string, throw_dom_error, throw_dom_exception,
};
use super::mutation;
use super::{with_session, with_session_mut};
use crate::ScriptError;
use v8::{Array, FunctionCallbackArguments, Local, Object, PinScope, ReturnValue, Value};
use zip_dom::{Attribute, Document, NodeData, NodeId};

/// The XML namespace URI, which always uses the `xml` prefix.
const XML_NAMESPACE: &str = "http://www.w3.org/XML/1998/namespace";

/// The namespace URI of the `xmlns` attributes.
const XMLNS_NAMESPACE: &str = "http://www.w3.org/2000/xmlns/";

/// The JavaScript side: the prototype methods that call the bindings.
const CLASSES: &str = r#"
(function () {
  'use strict';

  function element(value) {
    if (value === null || typeof value !== 'object' || value.nodeType !== 1) {
      throw new TypeError("The value must be an element.");
    }
    return value;
  }
  function ns(value) {
    if (value === null || value === undefined) {
      return '';
    }
    return String(value);
  }

  var setAttributeNS = globalThis.__zipSetAttributeNS;
  var getAttributeNS = globalThis.__zipGetAttributeNS;
  var removeAttributeNS = globalThis.__zipRemoveAttributeNS;
  var hasAttributeNS = globalThis.__zipHasAttributeNS;
  var lookupNamespaceURI = globalThis.__zipLookupNamespaceURI;
  var lookupPrefix = globalThis.__zipLookupPrefix;
  var isDefaultNamespace = globalThis.__zipIsDefaultNamespace;

  function define(target, name, value) {
    Object.defineProperty(target, name, {
      value: value, writable: true, configurable: true
    });
  }

  define(Element.prototype, 'setAttributeNS', function (namespace, qualifiedName, value) {
    setAttributeNS(element(this), ns(namespace), String(qualifiedName), String(value));
  });
  define(Element.prototype, 'getAttributeNS', function (namespace, localName) {
    return getAttributeNS(element(this), ns(namespace), String(localName));
  });
  define(Element.prototype, 'removeAttributeNS', function (namespace, localName) {
    removeAttributeNS(element(this), ns(namespace), String(localName));
  });
  define(Element.prototype, 'hasAttributeNS', function (namespace, localName) {
    return hasAttributeNS(element(this), ns(namespace), String(localName));
  });
  define(Element.prototype, 'getAttributeNodeNS', function (namespace, localName) {
    var node = element(this);
    var uri = ns(namespace);
    var local = String(localName);
    if (getAttributeNS(node, uri, local) === null) {
      return null;
    }
    var build = globalThis.__zipAttributeNodeNS;
    return build === undefined ? null : build(node, uri, local);
  });

  define(Node.prototype, 'lookupNamespaceURI', function (prefix) {
    var node = this;
    // An attribute is not in the tree, so the walk starts at its element. A
    // detached attribute (`ownerElement` null) has no tree and names nothing.
    if (node !== null && typeof node === 'object' && node.nodeType === 2) {
      node = node.ownerElement;
      if (node === null || node === undefined) {
        return null;
      }
    }
    return lookupNamespaceURI(node, prefix === null || prefix === undefined ? null : String(prefix));
  });
  define(Node.prototype, 'lookupPrefix', function (namespace) {
    return lookupPrefix(this, ns(namespace));
  });
  define(Node.prototype, 'isDefaultNamespace', function (namespace) {
    return isDefaultNamespace(this, ns(namespace));
  });
})();
"#;

/// Installs the namespace bindings and the prototype methods.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let global = scope.get_current_context().global(scope);
    set_function(scope, global, "__zipSetAttributeNS", set_attribute_ns);
    set_function(scope, global, "__zipGetAttributeNS", get_attribute_ns);
    set_function(scope, global, "__zipRemoveAttributeNS", remove_attribute_ns);
    set_function(scope, global, "__zipHasAttributeNS", has_attribute_ns);
    set_function(
        scope,
        global,
        "__zipLookupNamespaceURI",
        lookup_namespace_uri,
    );
    set_function(scope, global, "__zipLookupPrefix", lookup_prefix);
    set_function(
        scope,
        global,
        "__zipQualifiedNameParts",
        qualified_name_parts,
    );
    set_function(
        scope,
        global,
        "__zipIsDefaultNamespace",
        is_default_namespace,
    );
    let error = || ScriptError {
        name: "Error".to_owned(),
        message: "cannot install the namespace bindings".to_owned(),
    };
    let source = v8::String::new(scope, CLASSES).ok_or_else(error)?;
    let script = v8::Script::compile(scope, source, None).ok_or_else(error)?;
    script.run(scope).ok_or_else(error)?;
    Ok(())
}

/// Adds the namespace methods to the `document` object.
///
/// `document.createElementNS` is a binding of `bindings`, which owns the
/// document, so this module adds nothing here.
pub(crate) fn install_document(_scope: &mut PinScope<'_, '_>, _document: Local<'_, Object>) {}

/// Splits and checks the qualified name of an element against a namespace URI.
///
/// The namespace is already the empty string when the caller passed `null` or
/// `undefined`. A bad name gives `InvalidCharacterError` and a prefix without a
/// namespace gives `NamespaceError`, as the DOM standard says. The local name
/// takes the element rule of [`is_valid_name`]: `createElementNS` accepts
/// `f}oo` and `f<oo`, and refuses `1foo` and `-foo`, as the suite checks.
pub(crate) fn parse_qualified_name(
    namespace: &str,
    qualified: &str,
) -> Result<(Option<String>, String), &'static str> {
    parse_qualified(namespace, qualified, is_valid_name)
}

/// Splits and checks the qualified name of an attribute against a namespace.
///
/// An attribute local name takes the wide rule of
/// [`attrs::is_valid_attribute_name`]: every character except a null, an ASCII
/// whitespace, `/`, `=` and `>`. The XML `Name` production was wider than the
/// standard for the attribute methods, so `setAttributeNS` refused names such
/// as `a\u{1}` that the suite accepts.
fn parse_attribute_qualified_name(
    namespace: &str,
    qualified: &str,
) -> Result<(Option<String>, String), &'static str> {
    parse_qualified(namespace, qualified, attrs::is_valid_attribute_name)
}

/// Splits a qualified name into its parts, and checks each part.
fn parse_qualified(
    namespace: &str,
    qualified: &str,
    valid_local: fn(&str) -> bool,
) -> Result<(Option<String>, String), &'static str> {
    let (prefix, local) = match qualified.split_once(':') {
        Some((prefix, local)) => {
            // A qualified name is a prefix, a colon and a local name. A
            // prefix takes the wide rule: every character except a null, an
            // ASCII whitespace, `/` and `>`. A bad prefix is a character
            // error before the namespace rule looks at it.
            if !is_valid_prefix(prefix) || local.is_empty() {
                return Err("InvalidCharacterError");
            }
            (Some(prefix), local)
        }
        None => (None, qualified),
    };
    if !valid_local(local) {
        return Err("InvalidCharacterError");
    }
    if prefix.is_some() && namespace.is_empty() {
        return Err("NamespaceError");
    }
    if prefix == Some("xml") && namespace != XML_NAMESPACE {
        return Err("NamespaceError");
    }
    let is_xmlns = qualified == "xmlns" || prefix == Some("xmlns");
    if is_xmlns && namespace != XMLNS_NAMESPACE {
        return Err("NamespaceError");
    }
    if namespace == XMLNS_NAMESPACE && !is_xmlns {
        return Err("NamespaceError");
    }
    Ok((prefix.map(str::to_owned), local.to_owned()))
}

/// Returns true when `name` is a valid element local name.
///
/// The DOM standard gives the rule as a regular expression, and it is wider
/// than the XML `Name` production: after an ASCII letter every character is
/// allowed except a null, an ASCII whitespace, `/` and `>`. A first character
/// of `:`, `_` or a non-ASCII one takes the narrower tail set. Only
/// `createElement` uses this rule; `createElementNS` checks a qualified name.
pub(crate) fn is_valid_name(name: &str) -> bool {
    let mut characters = name.chars();
    let Some(first) = characters.next() else {
        return false;
    };
    if first.is_ascii_alphabetic() {
        return characters.all(|character| {
            character != '\0'
                && !character.is_ascii_whitespace()
                && character != '/'
                && character != '>'
        });
    }
    if first != ':' && first != '_' && first.is_ascii() {
        return false;
    }
    characters.all(|character| {
        character.is_ascii_alphanumeric()
            || matches!(character, '-' | '.' | ':' | '_')
            || !character.is_ascii()
    })
}

/// Returns true when `name` is a valid namespace prefix.
///
/// A prefix is wider than an element local name: its characters only need to
/// avoid a null, an ASCII whitespace, `/` and `>`, and it must not be empty.
fn is_valid_prefix(name: &str) -> bool {
    !name.is_empty()
        && name.chars().all(|character| {
            character != '\0'
                && !character.is_ascii_whitespace()
                && character != '/'
                && character != '>'
        })
}

/// Reads a namespace argument: `null` and `undefined` mean no namespace.
fn namespace_argument(scope: &PinScope<'_, '_>, value: Local<'_, Value>) -> String {
    if value.is_null_or_undefined() {
        String::new()
    } else {
        value.to_rust_string_lossy(scope)
    }
}

/// Reads the element of the first argument.
fn element_argument(scope: &mut PinScope<'_, '_>, value: Local<'_, Value>) -> Option<NodeId> {
    let object = value.to_object(scope)?;
    node_from_object(scope, object)
}

/// Splits a qualified name for `document.createAttributeNS`, and checks it.
///
/// The result is `[localName, prefix or null, namespace or null]`, so the
/// JavaScript side stores the same parts that an attribute in the tree holds.
fn qualified_name_parts(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let namespace = namespace_argument(scope, arguments.get(0));
    let qualified = arguments.get(1).to_rust_string_lossy(scope);
    let (prefix, local) = match parse_attribute_qualified_name(&namespace, &qualified) {
        Ok(parts) => parts,
        Err(name) => {
            throw_dom_exception(scope, name, "the name or the namespace is not valid");
            return;
        }
    };
    let result = Array::new(scope, 3);
    let Some(local) = string(scope, &local) else {
        return;
    };
    result.set_index(scope, 0, local.into());
    let prefix = match prefix {
        Some(prefix) => match string(scope, &prefix) {
            Some(prefix) => prefix.into(),
            None => return,
        },
        None => v8::null(scope).into(),
    };
    result.set_index(scope, 1, prefix);
    let namespace = if namespace.is_empty() {
        v8::null(scope).into()
    } else {
        match string(scope, &namespace) {
            Some(namespace) => namespace.into(),
            None => return,
        }
    };
    result.set_index(scope, 2, namespace);
    return_value.set(result.into());
}

fn set_attribute_ns(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = element_argument(scope, arguments.get(0)) else {
        return;
    };
    let namespace = namespace_argument(scope, arguments.get(1));
    let qualified = arguments.get(2).to_rust_string_lossy(scope);
    let value = arguments.get(3).to_rust_string_lossy(scope);
    let (prefix, local) = match parse_attribute_qualified_name(&namespace, &qualified) {
        Ok(parts) => parts,
        Err(name) => {
            throw_dom_exception(scope, name, "the name or the namespace is not valid");
            return;
        }
    };
    // A write that finds the attribute already there changes its value only,
    // so the prefix it was stored with stays what it was.
    let stored = with_session(|session| {
        find_ns(&session.document, node, &namespace, &local)
            .map(|attribute| attribute.prefix().map(str::to_owned))
    })
    .flatten();
    let prefix = match &stored {
        Some(existing) => existing.as_deref(),
        None => prefix.as_deref(),
    };
    let observing = mutation::observing(scope);
    let old = if observing {
        with_session(|session| {
            find_ns(&session.document, node, &namespace, &local)
                .map(|attribute| attribute.value().to_owned())
        })
        .flatten()
    } else {
        None
    };
    let legacy_prefix = with_session(|session| {
        find_ns(&session.document, node, &namespace, &local)
            .filter(|attribute| attribute.namespace().is_none())
            .map(|attribute| attribute.prefix().map(str::to_owned))
    })
    .flatten();
    let result = with_session_mut(|session| {
        if let Some(legacy_prefix) = legacy_prefix {
            if let Some(prefix) = legacy_prefix {
                session
                    .document
                    .set_attribute_with_prefix(node, &prefix, &local, &value)
            } else {
                session
                    .document
                    .set_attribute_preserving_case(node, &local, &value)
            }
        } else {
            session
                .document
                .set_attribute_ns(node, &namespace, prefix, &local, &value)
        }
    });
    match result {
        Some(Ok(())) => {
            if local.eq_ignore_ascii_case("href") {
                super::connection::script_attribute_changed(scope, node, &local);
                super::connection::image_attribute_changed(scope, node, &local);
            }
            if observing {
                mutation::announce_attribute_ns(scope, node, &local, &namespace, old.as_deref());
            }
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}

fn get_attribute_ns(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = element_argument(scope, arguments.get(0)) else {
        return;
    };
    let namespace = namespace_argument(scope, arguments.get(1));
    let local = arguments.get(2).to_rust_string_lossy(scope);
    let value = with_session(|session| {
        find_ns(&session.document, node, &namespace, &local)
            .map(|attribute| attribute.value().to_owned())
    })
    .flatten();
    match value.and_then(|value| string(scope, &value)) {
        Some(value) => return_value.set(value.into()),
        None => return_value.set(v8::null(scope).into()),
    }
}

fn remove_attribute_ns(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = element_argument(scope, arguments.get(0)) else {
        return;
    };
    let namespace = namespace_argument(scope, arguments.get(1));
    let local = arguments.get(2).to_rust_string_lossy(scope);
    // The removal goes by namespace and local name, not by name alone: a plain
    // attribute of the same local name may come first in the list, and it must
    // stay.
    let observing = mutation::observing(scope);
    let old = if observing {
        with_session(|session| {
            find_ns(&session.document, node, &namespace, &local)
                .map(|attribute| attribute.value().to_owned())
        })
        .flatten()
    } else {
        None
    };
    let result = with_session_mut(|session| {
        session
            .document
            .remove_attribute_ns(node, &namespace, &local)
    });
    match result {
        Some(Ok(())) => {
            if observing && old.is_some() {
                mutation::announce_attribute_ns(scope, node, &local, &namespace, old.as_deref());
            }
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}

fn has_attribute_ns(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = element_argument(scope, arguments.get(0)) else {
        return;
    };
    let namespace = namespace_argument(scope, arguments.get(1));
    let local = arguments.get(2).to_rust_string_lossy(scope);
    let found =
        with_session(|session| find_ns(&session.document, node, &namespace, &local).is_some())
            .unwrap_or(false);
    return_value.set(v8::Boolean::new(scope, found).into());
}

/// Finds one attribute of an element by namespace and local name.
///
/// The namespace is the one the page sees, so `xmlns`, `xmlns:*`, `xlink:*`
/// and `xml:*` match on a foreign element even though the parser stores them
/// without a namespace.
fn find_ns<'a>(
    document: &'a Document,
    node: NodeId,
    namespace: &str,
    local: &str,
) -> Option<&'a Attribute> {
    let element = document.node(node)?.as_element()?;
    element.attributes().iter().find(|attribute| {
        attribute.name() == local
            && attrs::namespace_of_attribute(document, node, attribute)
                .as_deref()
                .unwrap_or_default()
                == namespace
    })
}

/// Reads a node argument, which may be any node.
fn node_argument(scope: &mut PinScope<'_, '_>, value: Local<'_, Value>) -> Option<NodeId> {
    let object = value.to_object(scope)?;
    node_from_object(scope, object)
}

fn lookup_namespace_uri(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        // The method reports `null`, not `undefined`, for a node it cannot use.
        return_value.set(v8::null(scope).into());
        return;
    };
    let prefix = arguments.get(1);
    let prefix = if prefix.is_null_or_undefined() {
        None
    } else {
        // An empty prefix asks for the default namespace, like `null`.
        let prefix = prefix.to_rust_string_lossy(scope);
        if prefix.is_empty() {
            None
        } else {
            Some(prefix)
        }
    };
    let found = with_session(|session| {
        locate_namespace(&session.document, node, prefix.as_deref()).map(|uri| uri.to_owned())
    })
    .flatten();
    match found.and_then(|uri| string(scope, &uri)) {
        Some(uri) => return_value.set(uri.into()),
        None => return_value.set(v8::null(scope).into()),
    }
}

fn lookup_prefix(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        return;
    };
    let namespace = namespace_argument(scope, arguments.get(1));
    let found =
        with_session(|session| locate_prefix(&session.document, node, &namespace)).flatten();
    match found.and_then(|prefix| string(scope, &prefix)) {
        Some(prefix) => return_value.set(prefix.into()),
        None => return_value.set(v8::null(scope).into()),
    }
}

fn is_default_namespace(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        return;
    };
    let namespace = namespace_argument(scope, arguments.get(1));
    let matches = with_session(|session| {
        locate_namespace(&session.document, node, None).unwrap_or_default() == namespace
    })
    .unwrap_or(false);
    return_value.set(v8::Boolean::new(scope, matches).into());
}

/// Finds the namespace URI that `prefix` names, from `node` upwards.
///
/// `None` asks for the default namespace. A node that is not an element starts
/// at its parent element, as the DOM standard says. The walk only moves through
/// elements, so it always ends.
fn locate_namespace<'a>(
    document: &'a Document,
    node: NodeId,
    prefix: Option<&str>,
) -> Option<&'a str> {
    // The two built-in prefixes answer only inside a tree, so a fragment or an
    // empty document has no namespace for them.
    let first = starting_element(document, node)?;
    match prefix {
        Some("xml") => return Some(XML_NAMESPACE),
        Some("xmlns") => return Some(XMLNS_NAMESPACE),
        _ => {}
    }
    let mut current = Some(first);
    while let Some(id) = current {
        let element = document.node(id)?.data().as_element()?;
        if element.prefix() == prefix && !element.namespace_uri().is_empty() {
            return Some(element.namespace_uri());
        }
        let name = prefix.unwrap_or("xmlns");
        // A parser stores `xmlns:foo` without a namespace, so the namespace of
        // the attribute comes from its name, not from the stored one.
        if let Some(attribute) = element.attributes().iter().find(|attribute| {
            super::attrs::namespace_of_attribute(document, id, attribute).as_deref()
                == Some(XMLNS_NAMESPACE)
                && attribute.name() == name
        }) {
            return Some(attribute.value());
        }
        current = parent_element(document, id);
    }
    None
}

/// Finds a prefix that declares `namespace`, from `node` upwards.
fn locate_prefix(document: &Document, node: NodeId, namespace: &str) -> Option<String> {
    if namespace.is_empty() {
        return None;
    }
    let mut current = starting_element(document, node);
    while let Some(id) = current {
        let element = document.node(id)?.data().as_element()?;
        if element.namespace_uri() == namespace {
            if let Some(prefix) = element.prefix() {
                return Some(prefix.to_owned());
            }
        }
        for attribute in element.attributes() {
            if super::attrs::namespace_of_attribute(document, id, attribute).as_deref()
                == Some(XMLNS_NAMESPACE)
                && attribute.value() == namespace
                && attribute.prefix() == Some("xmlns")
            {
                return Some(attribute.name().to_owned());
            }
        }
        current = parent_element(document, id);
    }
    None
}

/// Returns the element a lookup starts at: the node itself when it is an
/// element, its document element when it is a document, and its parent element
/// otherwise.
fn starting_element(document: &Document, node: NodeId) -> Option<NodeId> {
    let data = document.node(node)?.data();
    match data {
        NodeData::Element(_) => Some(node),
        NodeData::Document => document_element(document, node),
        // A doctype and a fragment stand outside any tree of elements.
        NodeData::Doctype(_) => None,
        _ if data.is_document_fragment() || data.is_template_contents() => None,
        _ => {
            let parent = document.node(node)?.parent()?;
            // A parent that is a document is not an element: the node stands
            // outside the tree of elements, and the walk finds nothing.
            match document.node(parent)?.data() {
                NodeData::Element(_) => Some(parent),
                _ => None,
            }
        }
    }
}

/// Returns the first element child of a document.
fn document_element(document: &Document, document_node: NodeId) -> Option<NodeId> {
    document
        .node(document_node)?
        .children()
        .iter()
        .copied()
        .find(|child| {
            matches!(
                document.node(*child).map(|node| node.data()),
                Some(NodeData::Element(_))
            )
        })
}

/// Returns the parent of an element, when the parent is itself an element.
fn parent_element(document: &Document, node: NodeId) -> Option<NodeId> {
    let parent = document.node(node)?.parent()?;
    match document.node(parent)?.data() {
        NodeData::Element(_) => Some(parent),
        _ => None,
    }
}
