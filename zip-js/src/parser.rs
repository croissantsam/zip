//! `DOMParser`.
//!
//! The feature-module contract is in [`super`]. `text/html` parses through the
//! HTML parser into a new document root of the session store, and the XML types
//! parse through [`zip_dom::xml`]. A text that is not well formed gives a
//! document that holds a `parsererror` element and nothing else: the caller
//! sees that the parse did not happen.

use super::bindings::{error, node_object, set_function, string};
use super::with_session_mut;
use crate::ScriptError;
use v8::{FunctionCallbackArguments, Local, Object, PinScope, ReturnValue, Value};
use zip_dom::{Document, NodeData, NodeId};

/// The `DOMParser` class of one realm.
const CLASSES: &str = r#"
(function () {
  'use strict';

  var HTML_TYPES = ['text/html'];
  var XML_TYPES = ['text/xml', 'application/xml', 'application/xhtml+xml', 'image/svg+xml'];

  function DOMParser() {
    if (new.target === undefined) {
      throw new TypeError("DOMParser is not a function without 'new'");
    }
    // The URL of the result is the one of the realm that made the parser, not
    // the one of the realm that calls the method: a parser of a frame gives the
    // URL of that frame, also when the page calls the method of the frame.
    var page = globalThis.document;
    Object.defineProperty(this, '__zipParserURL', {
      value: page && typeof page.URL === 'string' ? page.URL : '',
      configurable: true
    });
  }
  Object.defineProperty(DOMParser.prototype, Symbol.toStringTag, {
    value: 'DOMParser', configurable: true
  });
  Object.defineProperty(DOMParser.prototype, 'parseFromString', {
    value: function (text, type) {
      var kind = String(type);
      var parsed;
      if (HTML_TYPES.indexOf(kind) !== -1) {
        parsed = globalThis.__zipParseHTML(String(text));
      } else if (XML_TYPES.indexOf(kind) !== -1) {
        var xml = globalThis.__zipParseXML(String(text));
        parsed = xml === null ? globalThis.__zipParseXMLError() : xml;
      } else {
        throw new TypeError("'" + kind + "' is not a valid content type");
      }
      var document_ = globalThis.__zipDocumentObject(parsed);
      // The new document has no browsing context, so its URL is the URL the
      // parser recorded when it was made. `document.URL` of the page does not
      // follow, because the engine builds its URL from the navigation URL of
      // the realm.
      var url = this.__zipParserURL;
      if (typeof url !== 'string') {
        var page = globalThis.document;
        url = page && typeof page.URL === 'string' ? page.URL : '';
      }
      Object.defineProperty(document_, '__zipDocumentURL', {
        value: url, configurable: true
      });
      // The result reports the type the caller asked for, not the namespace of
      // its element: a `parsererror` element is in the parsererror namespace.
      Object.defineProperty(document_, '__zipContentType', {
        value: kind, configurable: true
      });
      if (HTML_TYPES.indexOf(kind) !== -1) {
        // A parsed HTML text with no doctype is in quirks mode, however simple
        // it is. The store makes standards-mode documents only, so the parser
        // notes the mode the parse gives.
        Object.defineProperty(document_, '__zipCompatMode', {
          value: document_.doctype === null ? 'BackCompat' : 'CSS1Compat',
          configurable: true
        });
        if (typeof globalThis.__zipDetailsParse === 'function') {
          globalThis.__zipDetailsParse(document_);
        }
      }
      return document_;
    },
    writable: true,
    configurable: true
  });

  globalThis.DOMParser = DOMParser;
})();
"#;

/// The namespace that holds the `parsererror` element of a failed XML parse.
///
/// The suite asserts this namespace by name, so it is not the XHTML one.
const PARSERERROR_NAMESPACE: &str = "http://www.mozilla.org/newlayout/xml/parsererror.xml";

/// Installs the `DOMParser` class and its host functions into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let source = string(scope, CLASSES).ok_or_else(|| error("cannot allocate the DOM parser"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the DOM parser"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the DOM parser"))?;
    let global = scope.get_current_context().global(scope);
    set_function(scope, global, "__zipParseHTML", parse_html);
    set_function(scope, global, "__zipParseXML", parse_xml);
    set_function(scope, global, "__zipParseXMLError", parse_xml_error);
    Ok(())
}

/// Adds the parser hooks to the `document` object.
pub(crate) fn install_document(_scope: &mut PinScope<'_, '_>, _document: Local<'_, Object>) {}

/// Parses HTML text into a new HTML document of the session store.
///
/// The parser owns its own arena, so every node of the result is copied into
/// the store. The wrapper of the new root comes back; the caller turns it into
/// a document object.
fn parse_html(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let text = arguments.get(0).to_rust_string_lossy(scope);
    let parsed = zip_dom::parse_document(&text);
    let root = with_session_mut(|session| {
        let root = session.document.create_document(true);
        copy_children(&parsed, parsed.root(), &mut session.document, root)?;
        crate::template_for::apply_to_document(&mut session.document, root);
        Some(root)
    })
    .flatten();
    if let Some(root) = root {
        super::realm::note_document_root(scope, root);
        super::connection::mark_subtree(root);
        return_value.set(node_object(scope, root).into());
    }
}

/// Parses XML text into a new XML document of the session store.
///
/// Returns the wrapper of the new root, or null when the text is not well
/// formed. A failed parse leaves an empty document root in the store, because
/// the parser writes the tree as it reads it.
fn parse_xml(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let text = arguments.get(0).to_rust_string_lossy(scope);
    let root = with_session_mut(|session| {
        let root = session.document.create_document(false);
        zip_dom::xml::parse_xml_into(&mut session.document, root, &text).map(|()| root)
    })
    .flatten();
    if let Some(root) = root {
        super::realm::note_document_root(scope, root);
        super::connection::mark_subtree(root);
        return_value.set(node_object(scope, root).into());
    } else {
        // `undefined` would slip past the `null` check of the class.
        return_value.set(v8::null(scope).into());
    }
}

/// Builds the document that reports a failed XML parse.
fn parse_xml_error(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let root = with_session_mut(|session| {
        let root = session.document.create_document(false);
        let error = session
            .document
            .create_element_ns(PARSERERROR_NAMESPACE, None, "parsererror");
        session.document.append_child(root, error).ok()?;
        Some(root)
    })
    .flatten();
    if let Some(root) = root {
        return_value.set(node_object(scope, root).into());
    }
}

/// Copies the children of `source_id` under `parent` of another document.
fn copy_children(
    source: &Document,
    source_id: NodeId,
    target: &mut Document,
    parent: NodeId,
) -> Option<()> {
    let children: Vec<NodeId> = source.node(source_id)?.children().to_vec();
    for child in children {
        let copy = copy_node(source, child, target)?;
        target.append_child(parent, copy).ok()?;
    }
    Some(())
}

/// Copies one node and its descendants from `source` into `target`.
fn copy_node(source: &Document, node: NodeId, target: &mut Document) -> Option<NodeId> {
    let data = source.node(node)?.data().clone();
    let copy = match &data {
        NodeData::Element(element) => {
            let copy =
                target.create_element_ns(element.namespace_uri(), element.prefix(), element.name());
            for attribute in element.attributes() {
                match attribute.namespace() {
                    Some(namespace) => target
                        .set_attribute_ns(
                            copy,
                            namespace,
                            attribute.prefix(),
                            attribute.name(),
                            attribute.value(),
                        )
                        .ok()?,
                    None => match attribute.prefix() {
                        Some(prefix) => target
                            .set_attribute_with_prefix(
                                copy,
                                prefix,
                                attribute.name(),
                                attribute.value(),
                            )
                            .ok()?,
                        None => target
                            .set_attribute_preserving_case(
                                copy,
                                attribute.name(),
                                attribute.value(),
                            )
                            .ok()?,
                    },
                }
            }
            copy
        }
        NodeData::Doctype(doctype) => target.create_doctype(doctype.clone()),
        NodeData::Text(text) => target.create_text(text),
        NodeData::Comment(text) => target.create_comment(text),
        NodeData::Cdata(text) => target.create_cdata(text),
        NodeData::ProcessingInstruction(instruction) => {
            target.create_processing_instruction(instruction.target(), instruction.data())
        }
        NodeData::TemplateContents => target.create_template_contents(),
        NodeData::Document => return None,
    };
    copy_children(source, node, target, copy)?;
    Some(copy)
}
