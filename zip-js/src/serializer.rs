//! `XMLSerializer`.
//!
//! The feature-module contract is in [`super`]. The class hands the node to
//! [`serialize`], which runs the XML serialization algorithm of DOM Parsing
//! over the document of the session store and returns one string. An element
//! keeps its namespace: the algorithm writes the `xmlns` declarations it needs,
//! drops the redundant ones, and generates `ns1`, `ns2` for a namespace that no
//! prefix declares.
//!
//! `require well-formed` is false, as `serializeToString` says, so the encoder
//! never throws for a name or a value that XML would reject.

use super::bindings::{error, set_function, string};
use super::with_session;
use crate::ScriptError;
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};
use zip_dom::{Document, NodeData, NodeId};

/// The `XMLSerializer` class of one realm.
const CLASSES: &str = r#"
(function () {
  'use strict';

  function XMLSerializer() {
    if (new.target === undefined) {
      throw new TypeError("XMLSerializer is not a function without 'new'");
    }
  }
  Object.defineProperty(XMLSerializer.prototype, Symbol.toStringTag, {
    value: 'XMLSerializer', configurable: true
  });
  Object.defineProperty(XMLSerializer.prototype, 'serializeToString', {
    value: function (node) {
      if (node === null || typeof node !== 'object') {
        throw new TypeError("The argument is not a node.");
      }
      // An attribute node is not a node of the tree here, so it has no store
      // id and serializes as the empty string, as the standard says.
      if (typeof node.__node !== 'number') {
        return '';
      }
      var serialized = globalThis.__zipSerializeXML(node.__node);
      return typeof serialized === 'string' ? serialized : '';
    },
    writable: true,
    configurable: true
  });

  globalThis.XMLSerializer = XMLSerializer;
})();
"#;

/// The XML namespace, whose elements take the reserved `xml` prefix.
const XML_NAMESPACE: &str = "http://www.w3.org/XML/1998/namespace";

/// The XMLNS namespace, which holds the `xmlns` declarations.
const XMLNS_NAMESPACE: &str = "http://www.w3.org/2000/xmlns/";

/// The HTML namespace, whose empty elements keep an explicit end tag.
const HTML_NAMESPACE: &str = "http://www.w3.org/1999/xhtml";

/// Installs the `XMLSerializer` class and its host function into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let source = string(scope, CLASSES).ok_or_else(|| error("cannot allocate the serializer"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the serializer"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the serializer"))?;
    let global = scope.get_current_context().global(scope);
    set_function(scope, global, "__zipSerializeXML", serialize_xml);
    Ok(())
}

/// Runs `__zipSerializeXML`: the XML serialization of one node.
///
/// A node the store does not know gives no string, and the class turns that
/// into the empty string, as an attribute node does.
fn serialize_xml(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = arguments
        .get(0)
        .uint32_value(scope)
        .and_then(NodeId::from_raw)
    else {
        return;
    };
    let serialized = with_session(|session| serialize(&session.document, node)).flatten();
    if let Some(text) = serialized.and_then(|text| string(scope, &text)) {
        return_value.set(text.into());
    }
}

/// The namespace a serialized subtree inherits from its parent.
///
/// `None` is the null namespace: no default declaration is in scope. `Some("")`
/// is a default declaration that maps the null namespace, which is what a
/// `xmlns=""` attribute writes.
type Context<'a> = Option<&'a str>;

/// The namespace prefix map: one prefix per namespace, the last one seen wins.
#[derive(Clone, Default)]
struct PrefixMap {
    entries: Vec<(String, String)>,
}

impl PrefixMap {
    /// Returns the prefix that maps `namespace`, if the map holds one.
    fn prefix(&self, namespace: &str) -> Option<String> {
        self.entries
            .iter()
            .rev()
            .find(|(key, _)| key == namespace)
            .map(|(_, prefix)| prefix.clone())
    }

    /// Returns `true` when some namespace in the map takes `prefix`.
    ///
    /// An attribute keeps the prefix it was written with only when no other
    /// namespace has claimed it: two prefixes that differ in case are two
    /// different prefixes.
    fn uses_prefix(&self, prefix: &str) -> bool {
        self.entries.iter().any(|(_, value)| value == prefix)
    }

    /// Binds `namespace` to `prefix`, replacing the prefix seen before it.
    fn set(&mut self, namespace: &str, prefix: &str) {
        if let Some(entry) = self.entries.iter_mut().find(|(key, _)| key == namespace) {
            entry.1 = prefix.to_owned();
        } else {
            self.entries.push((namespace.to_owned(), prefix.to_owned()));
        }
    }
}

/// The state one serialization carries: the generated prefix counter.
struct State {
    /// The number the next generated prefix takes.
    next: u32,
}

impl State {
    /// Generates a prefix for `namespace` and binds it in `map`.
    fn generate(&mut self, map: &mut PrefixMap, namespace: &str) -> String {
        let prefix = format!("ns{}", self.next);
        self.next += 1;
        map.set(namespace, &prefix);
        prefix
    }
}

/// Serializes `node` and its subtree.
fn serialize(document: &Document, node: NodeId) -> Option<String> {
    let mut map = PrefixMap::default();
    map.set(XML_NAMESPACE, "xml");
    let mut state = State { next: 1 };
    write(document, node, None, &map, &mut state, false)
}

/// Serializes one node and its subtree for `Element.outerHTML` in an XML
/// document, with the strict checks of the XML serialization algorithm.
pub(crate) fn serialize_xml_outer(document: &Document, node: NodeId) -> Option<String> {
    let mut map = PrefixMap::default();
    map.set(XML_NAMESPACE, "xml");
    let mut state = State { next: 1 };
    write(document, node, None, &map, &mut state, true)
}

/// Serializes the children of `node` as a well-formed XML fragment.
///
/// The `innerHTML` getter of a node in an XML document uses this algorithm. A
/// node that cannot be written as well-formed XML gives `None`, so the caller
/// throws `InvalidStateError`.
pub(crate) fn serialize_xml_fragment(document: &Document, node: NodeId) -> Option<String> {
    let mut map = PrefixMap::default();
    map.set(XML_NAMESPACE, "xml");
    let mut state = State { next: 1 };
    write_children(document, node, None, &map, &mut state, true)
}

/// Writes one node, and its children under `namespace`.
///
/// `strict` turns on the checks of the XML fragment serialization algorithm of
/// DOM Parsing: a name or character that XML rejects gives `None`, and an
/// empty element takes ` />`.
fn write(
    document: &Document,
    node: NodeId,
    namespace: Context<'_>,
    map: &PrefixMap,
    state: &mut State,
    strict: bool,
) -> Option<String> {
    let data = document.node(node)?.data();
    match data {
        NodeData::Document | NodeData::TemplateContents => {
            write_children(document, node, namespace, map, state, strict)
        }
        NodeData::Doctype(doctype) => {
            let mut markup = format!("<!DOCTYPE {}", doctype.name());
            let public_id = doctype.public_id().unwrap_or("");
            let system_id = doctype.system_id().unwrap_or("");
            if !public_id.is_empty() {
                markup.push_str(&format!(" PUBLIC \"{public_id}\""));
            } else if !system_id.is_empty() {
                markup.push_str(" SYSTEM");
            }
            if !system_id.is_empty() {
                markup.push_str(&format!(" \"{system_id}\""));
            }
            markup.push('>');
            Some(markup)
        }
        NodeData::Element(element) => {
            write_element(document, node, element, namespace, map, state, strict)
        }
        NodeData::Text(text) => {
            if strict && !is_xml_chars(text) {
                return None;
            }
            Some(escape_text(text))
        }
        NodeData::Comment(text) => {
            if strict && (text.contains("--") || text.ends_with('-') || !is_xml_chars(text)) {
                return None;
            }
            Some(format!("<!--{text}-->"))
        }
        NodeData::Cdata(text) => {
            if strict && !is_xml_chars(text) {
                return None;
            }
            Some(format!("<![CDATA[{text}]]>"))
        }
        NodeData::ProcessingInstruction(instruction) => {
            if strict && !is_xml_chars(instruction.data()) {
                return None;
            }
            Some(format!(
                "<?{} {}?>",
                instruction.target(),
                instruction.data()
            ))
        }
    }
}

/// Returns `true` when every character of `text` matches the XML `Char`
/// production.
fn is_xml_chars(text: &str) -> bool {
    text.chars().all(|character| {
        matches!(
            character,
            '\u{9}' | '\u{a}' | '\u{d}' | '\u{20}'..='\u{d7ff}' | '\u{e000}'..='\u{fffd}' | '\u{10000}'..='\u{10ffff}'
        )
    })
}

/// Writes every child of `parent` in tree order.
fn write_children(
    document: &Document,
    parent: NodeId,
    namespace: Context<'_>,
    map: &PrefixMap,
    state: &mut State,
    strict: bool,
) -> Option<String> {
    let children = document.node(parent)?.children().to_vec();
    let mut markup = String::new();
    for child in children {
        markup.push_str(&write(document, child, namespace, map, state, strict)?);
    }
    Some(markup)
}

/// Writes one element, with the `xmlns` declarations its namespace needs.
fn write_element(
    document: &Document,
    node: NodeId,
    element: &zip_dom::Element,
    namespace: Context<'_>,
    map: &PrefixMap,
    state: &mut State,
    strict: bool,
) -> Option<String> {
    if strict && element.name().contains(':') {
        return None;
    }
    let mut local_map = map.clone();
    let mut local_prefixes: Vec<String> = Vec::new();
    let local_default = record_namespace(element, &mut local_map, &mut local_prefixes);

    let own = element.namespace_uri();
    let ns = if own.is_empty() { None } else { Some(own) };
    let ns_value = ns.unwrap_or("");
    let inherited_value = namespace.unwrap_or("");
    let default_value = local_default.clone();
    let mut inherited = namespace;
    let mut ignore_definition = false;
    let mut declaration = String::new();
    let qualified;

    if inherited == ns {
        // The parent already binds this namespace: the name needs no prefix,
        // except for the XML namespace, which always takes `xml`. A default
        // declaration the element writes itself repeats the context.
        ignore_definition = default_value.is_some();
        qualified = if ns == Some(XML_NAMESPACE) {
            format!("xml:{}", element.name())
        } else {
            element.name().to_owned()
        };
    } else if let Some(prefix) = ns.and_then(|ns| local_map.prefix(ns)) {
        // A prefix in scope maps this namespace already.
        qualified = format!("{prefix}:{}", element.name());
        if let Some(default) = &default_value {
            if default != ns_value {
                inherited = default_context(default);
                ignore_definition = default_value.as_deref() == Some(inherited_value);
            }
        }
    } else if let Some(default) = &default_value {
        // The element writes a default declaration itself. It is dropped when
        // it repeats the context, kept when it declares the element's own
        // namespace, and replaced by one of our own otherwise.
        qualified = element.name().to_owned();
        if default.as_str() == inherited_value {
            ignore_definition = true;
        } else if default == ns_value {
            inherited = ns;
        } else {
            ignore_definition = true;
            inherited = ns;
            declaration = format!(" xmlns=\"{}\"", escape_attribute(ns_value));
        }
    } else if ns.is_some() {
        // The element has a namespace that no prefix in scope maps. Its own
        // prefix is used when it is free; otherwise a default declaration or a
        // generated prefix names it.
        qualified = match element.prefix() {
            Some(prefix) if !local_prefixes.iter().any(|local| local == prefix) => {
                local_map.set(ns_value, prefix);
                declaration = format!(" xmlns:{prefix}=\"{}\"", escape_attribute(ns_value));
                format!("{prefix}:{}", element.name())
            }
            Some(_) => {
                let prefix = state.generate(&mut local_map, ns_value);
                declaration = format!(" xmlns:{prefix}=\"{}\"", escape_attribute(ns_value));
                format!("{prefix}:{}", element.name())
            }
            None => {
                declaration = format!(" xmlns=\"{}\"", escape_attribute(ns_value));
                element.name().to_owned()
            }
        };
        inherited = ns;
    } else {
        if inherited.is_some() {
            // The default namespace of the parent must end here.
            declaration = String::from(" xmlns=\"\"");
        }
        qualified = element.name().to_owned();
        inherited = None;
    }

    let mut markup = String::from("<");
    markup.push_str(&qualified);
    markup.push_str(&declaration);
    markup.push_str(&write_attributes(
        element,
        &mut local_map,
        ignore_definition,
        state,
    )?);
    close(
        document,
        node,
        Open {
            qualified,
            keeps_end_tag: ns == Some(HTML_NAMESPACE) && !is_html_void(element.name()),
            inherited,
        },
        markup,
        &local_map,
        state,
        strict,
    )
}

/// What an open element carries into its closing markup.
struct Open<'a> {
    /// The qualified name of the element, as it was written.
    qualified: String,
    /// Whether an empty element keeps an explicit end tag.
    keeps_end_tag: bool,
    /// The namespace the element gives its children.
    inherited: Context<'a>,
}

/// Turns a declared default namespace into the context of the children.
fn default_context(default: &str) -> Context<'_> {
    if default.is_empty() {
        None
    } else {
        Some(default)
    }
}

/// Closes an element: an empty element of XML takes `/>`, and an empty one of
/// HTML keeps an explicit end tag, as the HTML parser reads it back.
fn close(
    document: &Document,
    node: NodeId,
    open: Open<'_>,
    mut markup: String,
    map: &PrefixMap,
    state: &mut State,
    strict: bool,
) -> Option<String> {
    let children = document.node(node)?.children();
    if children.is_empty() && !open.keeps_end_tag {
        markup.push_str(if strict { " />" } else { "/>" });
        return Some(markup);
    }
    markup.push('>');
    markup.push_str(&write_children(
        document,
        node,
        open.inherited,
        map,
        state,
        strict,
    )?);
    markup.push_str(&format!("</{}>", open.qualified));
    Some(markup)
}

/// Records the `xmlns` declarations of one element in `map`, and returns the
/// default declaration the element writes, when it writes one.
fn record_namespace(
    element: &zip_dom::Element,
    map: &mut PrefixMap,
    local_prefixes: &mut Vec<String>,
) -> Option<String> {
    let mut default = None;
    for attribute in element.attributes() {
        if attribute.namespace() != Some(XMLNS_NAMESPACE) {
            continue;
        }
        match attribute.prefix() {
            None => default = Some(attribute.value().to_owned()),
            Some(_) => {
                let definition = attribute.value();
                if definition == XML_NAMESPACE {
                    continue;
                }
                map.set(definition, attribute.name());
                local_prefixes.push(attribute.name().to_owned());
            }
        }
    }
    default
}

/// Writes the attributes of one element, with a declaration for each namespace
/// no prefix in scope maps.
fn write_attributes(
    element: &zip_dom::Element,
    map: &mut PrefixMap,
    ignore_definition: bool,
    state: &mut State,
) -> Option<String> {
    let mut result = String::new();
    for attribute in element.attributes() {
        let namespace = attribute.namespace();
        // An `xmlns` declaration of the HTML parser has no namespace, so it is
        // no declaration at all for the algorithm: it is dropped instead of
        // copied, as a browser does.
        if namespace.is_none()
            && attribute.prefix().is_none()
            && is_declaration_name(attribute.name())
        {
            continue;
        }
        let mut candidate = None;
        if let Some(namespace) = namespace {
            let is_xmlns = namespace == XMLNS_NAMESPACE;
            if is_xmlns {
                // A default declaration is already written with the element,
                // and `xml` needs no declaration at all.
                if attribute.prefix().is_none() && ignore_definition {
                    continue;
                }
                if attribute.value() == XML_NAMESPACE {
                    continue;
                }
            }
            if is_xmlns {
                // A declaration keeps the prefix it was written with, and the
                // map holds no binding for the XMLNS namespace itself.
                candidate = attribute.prefix().map(str::to_owned);
            } else {
                match map.prefix(namespace) {
                    Some(prefix) => candidate = Some(prefix),
                    None => {
                        // An attribute that a script wrote with a prefix keeps
                        // it when no other namespace took it, as the algorithm
                        // says: `xl:type` stays `xl:type`.
                        let own = attribute.prefix();
                        match own {
                            Some(prefix) if prefix != "xmlns" && !map.uses_prefix(prefix) => {
                                map.set(namespace, prefix);
                                result.push_str(&format!(
                                    " xmlns:{prefix}=\"{}\"",
                                    escape_attribute(namespace)
                                ));
                                candidate = Some(prefix.to_owned());
                            }
                            _ => {
                                let generated = state.generate(map, namespace);
                                result.push_str(&format!(
                                    " xmlns:{generated}=\"{}\"",
                                    escape_attribute(namespace)
                                ));
                                candidate = Some(generated);
                            }
                        }
                    }
                }
            }
        }
        result.push(' ');
        if let Some(prefix) = &candidate {
            result.push_str(prefix);
            result.push(':');
        }
        result.push_str(attribute.name());
        result.push_str("=\"");
        result.push_str(&escape_attribute(attribute.value()));
        result.push('"');
    }
    Some(result)
}

/// Returns `true` for an HTML element that has no end tag.
fn is_html_void(name: &str) -> bool {
    matches!(
        name,
        "area"
            | "base"
            | "br"
            | "col"
            | "embed"
            | "hr"
            | "img"
            | "input"
            | "link"
            | "meta"
            | "param"
            | "source"
            | "track"
            | "wbr"
    )
}

/// Returns `true` for the name of a namespace declaration attribute.
fn is_declaration_name(name: &str) -> bool {
    name == "xmlns" || name.starts_with("xmlns:")
}

/// Replaces the characters XML reserves inside text.
fn escape_text(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for character in text.chars() {
        match character {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            other => out.push(other),
        }
    }
    out
}

/// Replaces the characters XML reserves inside an attribute value, and the
/// three whitespace characters whose value a parser would fold otherwise.
fn escape_attribute(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for character in text.chars() {
        match character {
            '&' => out.push_str("&amp;"),
            '"' => out.push_str("&quot;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '\t' => out.push_str("&#9;"),
            '\n' => out.push_str("&#xA;"),
            '\r' => out.push_str("&#xD;"),
            other => out.push(other),
        }
    }
    out
}
