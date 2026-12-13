//! JavaScript for the parse-time scripts of the parser cases.
//!
//! WPT runs the html5lib cases in a browser, where a `script` element of the
//! input runs while the parser builds the tree. The runner has no browser, so
//! this module gives `html5lib-parser` the hook it needs, backed by V8 and by the
//! small DOM surface that `html/syntax/parsing/resources/scripted_*.dat` uses.
//!
//! `document.write` during parsing writes into the token stream, not into the
//! built tree. The hook therefore collects that text and returns it, and never
//! parses it itself.

use std::cell::RefCell;
use std::sync::Once;

use html5lib_parser::ScriptRunner;
use v8::{
    FunctionCallback, FunctionCallbackArguments, Local, MapFnTo, Object, PinScope, ReturnValue,
    Value,
};
use zip_dom::{Document, NodeId};

thread_local! {
    static SESSION: RefCell<Option<Session>> = const { RefCell::new(None) };
}

static V8_INIT: Once = Once::new();

/// One script execution: the document under construction and its written text.
struct Session {
    document: Document,
    writes: String,
}

/// The script runner that the parser cases use.
#[derive(Debug, Default)]
pub struct PageScripts;

impl ScriptRunner<Document> for PageScripts {
    fn run_script(&mut self, document: &mut Document, source: &str) -> Option<String> {
        let owned = std::mem::replace(document, Document::new());
        SESSION.with(|cell| {
            *cell.borrow_mut() = Some(Session {
                document: owned,
                writes: String::new(),
            });
        });

        let outcome = run(source);

        // The document always comes back, even when the script threw.
        let session = SESSION.with(|cell| cell.borrow_mut().take())?;
        *document = session.document;
        match outcome {
            Ok(()) if !session.writes.is_empty() => Some(session.writes),
            _ => None,
        }
    }
}

/// Runs `source` in a fresh V8 context with the case DOM installed.
fn run(source: &str) -> Result<(), String> {
    initialize_v8();

    let isolate = &mut v8::Isolate::new(Default::default());
    let handle_scope = std::pin::pin!(v8::HandleScope::new(isolate));
    let scope = &mut handle_scope.init();
    let context = v8::Context::new(scope, Default::default());
    let scope = &mut v8::ContextScope::new(scope, context);
    install(scope, context);

    evaluate(scope, PRELUDE)?;
    evaluate(scope, source)
}

/// Starts V8 once for the process.
fn initialize_v8() {
    V8_INIT.call_once(|| {
        let platform = v8::new_default_platform(0, false).make_shared();
        v8::V8::initialize_platform(platform);
        v8::V8::initialize();
    });
}

/// Evaluates `source` and reports a thrown value as an error message.
fn evaluate(scope: &mut PinScope<'_, '_>, source: &str) -> Result<(), String> {
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let outcome = (|| -> Option<()> {
        let source = v8::String::new(&try_catch, source)?;
        let script = v8::Script::compile(&try_catch, source, None)?;
        script.run(&try_catch)?;
        Some(())
    })();
    if outcome.is_none() || try_catch.has_caught() {
        let message = try_catch
            .exception()
            .map(|exception| exception.to_rust_string_lossy(&try_catch))
            .unwrap_or_else(|| "script failed".to_owned());
        return Err(message);
    }
    Ok(())
}

/// Installs the native helpers that the prelude builds the DOM on.
fn install(scope: &mut PinScope<'_, '_>, context: Local<'_, v8::Context>) {
    let global = context.global(scope);
    set_function(scope, global, "__write", write);
    set_function(scope, global, "__byId", by_id);
    set_function(scope, global, "__byTag", by_tag);
    set_function(scope, global, "__querySelector", query_selector);
    set_function(scope, global, "__documentElement", document_element);
    set_function(scope, global, "__appendToDocument", append_to_document);
    set_function(scope, global, "__setAttribute", set_attribute);
    set_function(scope, global, "__getAttribute", get_attribute);
    set_function(scope, global, "__remove", remove);
    set_function(scope, global, "__appendChild", append_child);
}

/// Adds a function to an object.
fn set_function(
    scope: &mut PinScope<'_, '_>,
    object: Local<Object>,
    name: &str,
    callback: impl MapFnTo<FunctionCallback>,
) {
    let Some(key) = v8::String::new(scope, name) else {
        return;
    };
    let Some(function) = v8::Function::new(scope, callback) else {
        return;
    };
    object.set(scope, key.into(), function.into());
}

/// Reads from the current session.
fn with_session<T>(read: impl FnOnce(&Session) -> T) -> Option<T> {
    SESSION.with(|cell| cell.borrow().as_ref().map(read))
}

/// Mutates the current session.
fn with_session_mut<T>(update: impl FnOnce(&mut Session) -> T) -> Option<T> {
    SESSION.with(|cell| cell.borrow_mut().as_mut().map(update))
}

/// Reads a string argument.
fn argument_string(
    scope: &mut PinScope<'_, '_>,
    arguments: &FunctionCallbackArguments<'_>,
    index: i32,
) -> Option<String> {
    let value = arguments.get(index).to_string(scope)?;
    Some(value.to_rust_string_lossy(scope))
}

/// Reads the node number of an argument.
fn argument_node(
    scope: &mut PinScope<'_, '_>,
    arguments: &FunctionCallbackArguments<'_>,
    index: i32,
) -> Option<NodeId> {
    let number = arguments.get(index).number_value(scope)?;
    NodeId::from_raw(u32::try_from(number as i64).ok()?)
}

/// Sets a return value to a node number, or to `0` for no node.
fn return_node(
    scope: &mut PinScope<'_, '_>,
    return_value: &mut ReturnValue<'_, Value>,
    node: Option<NodeId>,
) {
    let number = node.map_or(0.0, |node| f64::from(node.get()));
    return_value.set(v8::Number::new(scope, number).into());
}

/// Sets a return value to a list of node numbers.
fn return_nodes(
    scope: &mut PinScope<'_, '_>,
    return_value: &mut ReturnValue<'_, Value>,
    nodes: &[NodeId],
) {
    let array = v8::Array::new(scope, nodes.len() as i32);
    for (index, node) in nodes.iter().enumerate() {
        let value = v8::Number::new(scope, f64::from(node.get()));
        array.set_index(scope, index as u32, value.into());
    }
    return_value.set(array.into());
}

/// Sets a return value to a string, or to `null` for no string.
fn return_string(
    scope: &mut PinScope<'_, '_>,
    return_value: &mut ReturnValue<'_, Value>,
    text: Option<&str>,
) {
    if let Some(value) = text.and_then(|text| v8::String::new(scope, text)) {
        return_value.set(value.into());
    } else {
        return_value.set(v8::null(scope).into());
    }
}

fn write(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments,
    _return_value: ReturnValue<'_, Value>,
) {
    let mut text = String::new();
    for index in 0..arguments.length() {
        if let Some(value) = arguments.get(index).to_string(scope) {
            text.push_str(&value.to_rust_string_lossy(scope));
        }
    }
    with_session_mut(|session| session.writes.push_str(&text));
}

fn by_id(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(id) = argument_string(scope, &arguments, 0) else {
        return;
    };
    let node = with_session(|session| {
        find(&session.document, |document, node| {
            document.element_name(node).is_some()
                && document.attribute(node, "id") == Some(id.as_str())
        })
    })
    .flatten();
    return_node(scope, &mut return_value, node);
}

fn by_tag(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(name) = argument_string(scope, &arguments, 0) else {
        return;
    };
    let nodes = with_session(|session| {
        collect(&session.document, |document, node| {
            document
                .element_name(node)
                .is_some_and(|found| found.eq_ignore_ascii_case(&name))
        })
    })
    .unwrap_or_default();
    return_nodes(scope, &mut return_value, &nodes);
}

fn query_selector(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(source) = argument_string(scope, &arguments, 0) else {
        return;
    };
    let node = Selector::parse(&source).and_then(|selector| {
        with_session(|session| {
            find(&session.document, |document, node| {
                selector.matches(document, node)
            })
        })
        .flatten()
    });
    return_node(scope, &mut return_value, node);
}

fn document_element(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments,
    mut return_value: ReturnValue<'_, Value>,
) {
    let node = with_session(|session| {
        find(&session.document, |document, node| {
            document.element_name(node).is_some()
        })
    })
    .flatten();
    return_node(scope, &mut return_value, node);
}

fn append_to_document(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(child) = argument_node(scope, &arguments, 0) else {
        throw(scope, "appendChild needs an element");
        return;
    };
    let moved = with_session_mut(|session| {
        let parent = session.document.root();
        move_into(&mut session.document, parent, child)
    });
    if moved == Some(false) {
        throw(scope, "appendChild failed");
    }
}

fn set_attribute(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments,
    _return_value: ReturnValue<'_, Value>,
) {
    let (Some(node), Some(name), Some(value)) = (
        argument_node(scope, &arguments, 0),
        argument_string(scope, &arguments, 1),
        argument_string(scope, &arguments, 2),
    ) else {
        return;
    };
    let set =
        with_session_mut(|session| session.document.set_attribute(node, &name, &value).is_ok());
    if set == Some(false) {
        throw(scope, "setAttribute failed");
    }
}

fn get_attribute(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments,
    mut return_value: ReturnValue<'_, Value>,
) {
    let (Some(node), Some(name)) = (
        argument_node(scope, &arguments, 0),
        argument_string(scope, &arguments, 1),
    ) else {
        return;
    };
    let value = with_session(|session| session.document.attribute(node, &name).map(str::to_owned))
        .flatten();
    return_string(scope, &mut return_value, value.as_deref());
}

fn remove(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = argument_node(scope, &arguments, 0) else {
        return;
    };
    with_session_mut(|session| detach(&mut session.document, node));
}

fn append_child(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments,
    _return_value: ReturnValue<'_, Value>,
) {
    let (Some(parent), Some(child)) = (
        argument_node(scope, &arguments, 0),
        argument_node(scope, &arguments, 1),
    ) else {
        throw(scope, "appendChild needs two elements");
        return;
    };
    let moved = with_session_mut(|session| move_into(&mut session.document, parent, child));
    if moved == Some(false) {
        throw(scope, "appendChild failed");
    }
}

/// Throws a JavaScript `TypeError` with `message`.
fn throw(scope: &mut PinScope<'_, '_>, message: &str) {
    if let Some(message) = v8::String::new(scope, message) {
        let exception = v8::Exception::type_error(scope, message);
        scope.throw_exception(exception);
    }
}

/// Unlinks `node` from its parent, when it has one.
fn detach(document: &mut Document, node: NodeId) {
    if let Some(parent) = document.node(node).and_then(|node| node.parent()) {
        let _ = document.remove_child(parent, node);
    }
}

/// Moves `child` into `parent`, as the DOM `appendChild` does.
fn move_into(document: &mut Document, parent: NodeId, child: NodeId) -> bool {
    if parent == child || child == document.root() {
        return false;
    }
    if document.node(parent).is_none() || document.node(child).is_none() {
        return false;
    }
    detach(document, child);
    document.append_child(parent, child).is_ok()
}

/// Returns the first element in tree order that `matches` accepts.
fn find(document: &Document, matches: impl Fn(&Document, NodeId) -> bool) -> Option<NodeId> {
    collect(document, matches).into_iter().next()
}

/// Returns every element in tree order that `matches` accepts.
fn collect(document: &Document, matches: impl Fn(&Document, NodeId) -> bool) -> Vec<NodeId> {
    let mut found = Vec::new();
    let mut stack = vec![document.root()];
    while let Some(current) = stack.pop() {
        if matches(document, current) {
            found.push(current);
        }
        if let Some(node) = document.node(current) {
            for child in node.children().iter().rev() {
                stack.push(*child);
            }
        }
    }
    found
}

/// A simple CSS selector: an optional name, id and class.
struct Selector {
    name: Option<String>,
    id: Option<String>,
    class: Option<String>,
}

impl Selector {
    /// Parses `source`, or returns `None` when it is not a simple selector.
    fn parse(source: &str) -> Option<Self> {
        let mut rest = source.trim();
        if rest.is_empty() {
            return None;
        }
        let mut name = None;
        if !rest.starts_with(['#', '.']) {
            let end = rest.find(['#', '.']).unwrap_or(rest.len());
            let (tag, tail) = rest.split_at(end);
            rest = tail;
            if tag != "*" {
                name = Some(tag.to_ascii_lowercase());
            }
        }
        let mut id = None;
        let mut class = None;
        while let Some(marker) = rest.chars().next() {
            let is_id = match marker {
                '#' => true,
                '.' => false,
                _ => return None,
            };
            let value = &rest[1..];
            let end = value.find(['#', '.']).unwrap_or(value.len());
            let (value, tail) = value.split_at(end);
            rest = tail;
            if value.is_empty() {
                return None;
            }
            if is_id {
                id = Some(value.to_owned());
            } else {
                class = Some(value.to_owned());
            }
        }
        Some(Self { name, id, class })
    }

    /// Returns `true` when `node` is an element that the selector names.
    fn matches(&self, document: &Document, node: NodeId) -> bool {
        let Some(found) = document.element_name(node) else {
            return false;
        };
        if self
            .name
            .as_ref()
            .is_some_and(|want| !found.eq_ignore_ascii_case(want))
        {
            return false;
        }
        if let Some(id) = &self.id {
            if document.attribute(node, "id") != Some(id.as_str()) {
                return false;
            }
        }
        if let Some(class) = &self.class {
            let found = document.attribute(node, "class").is_some_and(|value| {
                value
                    .split_ascii_whitespace()
                    .any(|candidate| candidate == class)
            });
            if !found {
                return false;
            }
        }
        true
    }
}

/// The JavaScript that builds `document` on top of the native helpers.
///
/// An element wrapper keeps its node number in `__node`. A number below one
/// means that no element was found, so the wrapper is `null` there.
const PRELUDE: &str = r#"
(function () {
  'use strict';
  function Element(id) { this.__node = id; }
  Element.prototype.setAttribute = function (name, value) {
    __setAttribute(this.__node, String(name), String(value));
  };
  Element.prototype.getAttribute = function (name) {
    return __getAttribute(this.__node, String(name));
  };
  Element.prototype.remove = function () { __remove(this.__node); };
  Element.prototype.appendChild = function (child) {
    __appendChild(this.__node, child.__node);
    return child;
  };
  Object.defineProperty(Element.prototype, 'id', {
    get: function () {
      var value = __getAttribute(this.__node, 'id');
      return value === null ? '' : value;
    },
    set: function (value) { __setAttribute(this.__node, 'id', String(value)); }
  });
  function wrap(node) { return node > 0 ? new Element(node) : null; }
  function wrapped(nodes) { return Array.prototype.map.call(nodes, wrap); }
  var document = {
    write: function () { __write(Array.prototype.join.call(arguments, '')); },
    getElementById: function (id) { return wrap(__byId(String(id))); },
    getElementsByTagName: function (name) { return wrapped(__byTag(String(name))); },
    querySelector: function (selector) {
      return wrap(__querySelector(String(selector)));
    },
    appendChild: function (child) {
      __appendToDocument(child.__node);
      return child;
    }
  };
  Object.defineProperty(document, 'documentElement', {
    get: function () { return wrap(__documentElement()); }
  });
  globalThis.document = document;
  globalThis.Element = Element;
})();
"#;

#[cfg(test)]
mod tests {
    use super::PageScripts;
    use html5lib_parser::ParseOptions;
    use zip_dom::parse_document_with_scripts;
    use zip_dom::{Document, NodeId};

    fn parse(input: &str) -> Document {
        let mut runner = PageScripts;
        parse_document_with_scripts(input, ParseOptions { scripting: true }, &mut runner)
    }

    fn children(document: &Document, parent: NodeId) -> Vec<NodeId> {
        document
            .node(parent)
            .map(|node| node.children().to_vec())
            .unwrap_or_default()
    }

    fn body(document: &Document) -> NodeId {
        let html = children(document, document.root())[0];
        children(document, html)[1]
    }

    fn texts(document: &Document, parent: NodeId) -> Vec<String> {
        children(document, parent)
            .into_iter()
            .filter_map(|node| document.node(node)?.data().as_text().map(str::to_owned))
            .collect()
    }

    #[test]
    fn write_text_reaches_the_token_stream() {
        let document = parse("<div>1<script>document.write('2')</script>3</div>");
        let div = children(&document, body(&document))[0];
        // The written text joins the text after the script, not the script.
        assert_eq!(texts(&document, div), ["1", "23"]);
    }

    #[test]
    fn get_element_by_id_sets_the_id_attribute() {
        let document =
            parse("<div id=\"a\"></div><script>document.getElementById('a').id = 'b'</script>");
        let div = children(&document, body(&document))[0];
        assert_eq!(document.attribute(div, "id"), Some("b"));
    }

    #[test]
    fn get_elements_by_tag_name_indexes_in_tree_order() {
        let document = parse(
            "<font size=4><font size=4><font size=4>\
             <script>document.getElementsByTagName('font')[2].setAttribute('size', '5')</script>",
        );
        let mut current = children(&document, body(&document))[0];
        let mut sizes = Vec::new();
        loop {
            sizes.push(document.attribute(current, "size").map(str::to_owned));
            let next = children(&document, current)
                .into_iter()
                .find(|&child| document.element_name(child) == Some("font"));
            match next {
                Some(child) => current = child,
                None => break,
            }
        }
        assert_eq!(
            sizes,
            [
                Some("4".to_owned()),
                Some("4".to_owned()),
                Some("5".to_owned())
            ]
        );
    }

    #[test]
    fn query_selector_finds_the_table() {
        let document = parse(
            "<table><tr><script>document.querySelector('table').setAttribute('id', 't')</script>",
        );
        let table = find_named(&document, "table").expect("the table is in the tree");
        assert_eq!(document.attribute(table, "id"), Some("t"));
    }

    #[test]
    fn document_append_child_moves_the_table_to_the_root() {
        let document = parse(
            "<table><tr><script>var t = document.querySelector('table');\
             document.documentElement.remove();document.appendChild(t)</script>",
        );
        let root_children = children(&document, document.root());
        assert_eq!(root_children.len(), 1);
        assert_eq!(document.element_name(root_children[0]), Some("table"));
    }

    fn find_named(document: &Document, name: &str) -> Option<NodeId> {
        fn walk(document: &Document, parent: NodeId, name: &str) -> Option<NodeId> {
            for child in children(document, parent) {
                if document.element_name(child) == Some(name) {
                    return Some(child);
                }
                if let Some(found) = walk(document, child, name) {
                    return Some(found);
                }
            }
            None
        }
        walk(document, document.root(), name)
    }
}
