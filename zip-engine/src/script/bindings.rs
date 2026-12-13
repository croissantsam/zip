//! V8 bindings for the small DOM surface exposed to page scripts.

use super::dom;
use super::{with_session, with_session_mut};
use crate::error::EngineError;
use v8::{
    AccessorNameGetterCallback, AccessorNameSetterCallback, FunctionCallback,
    FunctionCallbackArguments, Local, MapFnTo, Name, Object, PinScope, PropertyCallbackArguments,
    ReturnValue, Value,
};
use zip_dom::{DomError, NodeId};

/// The JavaScript classes behind the node wrappers.
const CLASSES: &str = r#"
(function () {
  'use strict';

  function Node() { throw new TypeError('Illegal constructor'); }
  function CharacterData() { throw new TypeError('Illegal constructor'); }
  function Element() { throw new TypeError('Illegal constructor'); }
  function Comment(data) {
    if (!(this instanceof Comment)) { throw new TypeError('Illegal constructor'); }
    return globalThis.__zipConstructNode('comment', data);
  }
  function Text(data) {
    if (!(this instanceof Text)) { throw new TypeError('Illegal constructor'); }
    return globalThis.__zipConstructNode('text', data);
  }
  function DocumentFragment() {
    if (!(this instanceof DocumentFragment)) { throw new TypeError('Illegal constructor'); }
    return globalThis.__zipConstructNode('fragment', undefined);
  }
  function NodeList() { throw new TypeError('Illegal constructor'); }

  function DOMException(message, name) {
    this.message = message === undefined ? '' : String(message);
    this.name = name === undefined ? 'Error' : String(name);
  }
  DOMException.prototype = Object.create(Error.prototype);
  Object.defineProperty(DOMException.prototype, 'constructor', {
    value: DOMException, writable: true, configurable: true
  });

  var CODES = {
    IndexSizeError: 1, HierarchyRequestError: 3, WrongDocumentError: 4,
    InvalidCharacterError: 5, NoModificationAllowedError: 7, NotFoundError: 8,
    NotSupportedError: 9, InvalidStateError: 11, SyntaxError: 12,
    InvalidModificationError: 13, NamespaceError: 14, InvalidAccessError: 15,
    TypeMismatchError: 17, SecurityError: 18, NetworkError: 19, AbortError: 20,
    QuotaExceededError: 22, TimeoutError: 23, InvalidNodeTypeError: 24,
    DataCloneError: 25
  };
  Object.defineProperty(DOMException.prototype, 'code', {
    get: function () { return CODES[this.name] || 0; },
    configurable: true
  });

  CharacterData.prototype = Object.create(Node.prototype);
  Object.defineProperty(CharacterData.prototype, 'constructor', {
    value: CharacterData, writable: true, configurable: true
  });
  DocumentFragment.prototype = Object.create(Node.prototype);
  Object.defineProperty(DocumentFragment.prototype, 'constructor', {
    value: DocumentFragment, writable: true, configurable: true
  });
  Element.prototype = Object.create(Node.prototype);
  Object.defineProperty(Element.prototype, 'constructor', {
    value: Element, writable: true, configurable: true
  });
  Comment.prototype = Object.create(CharacterData.prototype);
  Object.defineProperty(Comment.prototype, 'constructor', {
    value: Comment, writable: true, configurable: true
  });
  Text.prototype = Object.create(CharacterData.prototype);
  Object.defineProperty(Text.prototype, 'constructor', {
    value: Text, writable: true, configurable: true
  });

  function rememberCharacterData(node, text, stored) {
    Object.defineProperty(node, '__zipData', {
      value: text, writable: true, enumerable: false, configurable: true
    });
    Object.defineProperty(node, '__zipStored', {
      value: stored, writable: true, enumerable: false, configurable: true
    });
  }
  function characterData(node) {
    var stored = globalThis.__zipNodeRead(node, 'nodeValue');
    if (stored === undefined || stored === null) {
      stored = '';
    }
    if (Object.prototype.hasOwnProperty.call(node, '__zipData') && node.__zipStored === stored) {
      return node.__zipData;
    }
    rememberCharacterData(node, stored, stored);
    return stored;
  }
  function setCharacterData(node, text) {
    globalThis.__zipSetData(node, text);
    var stored = globalThis.__zipNodeRead(node, 'nodeValue');
    rememberCharacterData(node, text, stored === undefined || stored === null ? '' : stored);
  }
  function toUnsignedLong(value) {
    var number = Number(value);
    if (!isFinite(number)) {
      return 0;
    }
    number = Math.trunc(number) % 4294967296;
    return number < 0 ? number + 4294967296 : number;
  }
  function indexSizeError() {
    return new DOMException(
      'The offset is larger than the data length.', 'IndexSizeError'
    );
  }
  function editData(node, offset, count, data) {
    var text = characterData(node);
    if (offset > text.length) {
      throw indexSizeError();
    }
    var end = Math.min(offset + count, text.length);
    setCharacterData(node, text.substring(0, offset) + data + text.substring(end));
  }
  function requireArguments(name, required, given) {
    if (given < required) {
      throw new TypeError(
        "Failed to execute '" + name + "': " + required +
        ' arguments required, but only ' + given + ' present.'
      );
    }
  }

  function staticList(nodes) {
    var list = Object.create(NodeList.prototype);
    for (var index = 0; index < nodes.length; index++) {
      Object.defineProperty(list, index, {
        value: nodes[index], writable: false, enumerable: true, configurable: true
      });
    }
    Object.defineProperty(list, 'length', {
      value: nodes.length, writable: false, enumerable: false, configurable: true
    });
    Object.defineProperty(list, 'item', {
      value: function (index) {
        return index >= 0 && index < nodes.length ? nodes[index] : null;
      },
      writable: true, configurable: true
    });
    var ARRAY_METHODS = [
      'forEach', 'keys', 'values', 'entries', Symbol.iterator
    ];
    for (var method = 0; method < ARRAY_METHODS.length; method++) {
      Object.defineProperty(list, ARRAY_METHODS[method], {
        value: Array.prototype[ARRAY_METHODS[method]], configurable: true
      });
    }
    return list;
  }

  var parentNodeMethods = {
    querySelector: function (selector) {
      requireArguments('querySelector', 1, arguments.length);
      var found = globalThis.__zipQuerySelector(this, String(selector));
      return found === undefined ? null : found;
    },
    querySelectorAll: function (selector) {
      requireArguments('querySelectorAll', 1, arguments.length);
      return staticList(globalThis.__zipQueryAll(this, String(selector)));
    },
    append: function () {
      insertNodes(this, convertNodes(this, arguments), null);
    },
    prepend: function () {
      insertNodes(this, convertNodes(this, arguments), this.firstChild);
    }
  };
  globalThis.__zipParentNode = parentNodeMethods;
  var PARENT_NODE_NAMES = ['querySelector', 'querySelectorAll', 'append', 'prepend'];
  for (var parentName = 0; parentName < PARENT_NODE_NAMES.length; parentName++) {
    Object.defineProperty(Element.prototype, PARENT_NODE_NAMES[parentName], {
      value: parentNodeMethods[PARENT_NODE_NAMES[parentName]],
      writable: true, configurable: true
    });
  }

  var elementMethods = {
    matches: function (selector) {
      requireArguments('matches', 1, arguments.length);
      return globalThis.__zipMatches(this, String(selector)) === true;
    },
    closest: function (selector) {
      requireArguments('closest', 1, arguments.length);
      var found = globalThis.__zipClosest(this, String(selector));
      return found === undefined ? null : found;
    }
  };
  Object.defineProperty(Element.prototype, 'matches', {
    value: elementMethods.matches, writable: true, configurable: true
  });
  Object.defineProperty(Element.prototype, 'webkitMatchesSelector', {
    value: elementMethods.matches, writable: true, configurable: true
  });
  Object.defineProperty(Element.prototype, 'closest', {
    value: elementMethods.closest, writable: true, configurable: true
  });

  var DATA_GETTERS = ['data', 'nodeValue', 'textContent'];
  for (var index = 0; index < DATA_GETTERS.length; index++) {
    Object.defineProperty(CharacterData.prototype, DATA_GETTERS[index], {
      get: function () { return characterData(this); },
      set: function (value) {
        setCharacterData(this, value === null ? '' : String(value));
      },
      configurable: true
    });
  }
  Object.defineProperty(CharacterData.prototype, 'length', {
    get: function () { return characterData(this).length; },
    configurable: true
  });

  Object.defineProperty(CharacterData.prototype, 'substringData', {
    value: function (offset, count) {
      requireArguments('substringData', 2, arguments.length);
      var text = characterData(this);
      var start = toUnsignedLong(offset);
      if (start > text.length) {
        throw indexSizeError();
      }
      var end = Math.min(start + toUnsignedLong(count), text.length);
      return text.substring(start, end);
    },
    writable: true, configurable: true
  });
  Object.defineProperty(CharacterData.prototype, 'appendData', {
    value: function (data) {
      requireArguments('appendData', 1, arguments.length);
      setCharacterData(this, characterData(this) + String(data));
    },
    writable: true, configurable: true
  });
  Object.defineProperty(CharacterData.prototype, 'insertData', {
    value: function (offset, data) {
      requireArguments('insertData', 2, arguments.length);
      editData(this, toUnsignedLong(offset), 0, String(data));
    },
    writable: true, configurable: true
  });
  Object.defineProperty(CharacterData.prototype, 'deleteData', {
    value: function (offset, count) {
      requireArguments('deleteData', 2, arguments.length);
      editData(this, toUnsignedLong(offset), toUnsignedLong(count), '');
    },
    writable: true, configurable: true
  });
  Object.defineProperty(CharacterData.prototype, 'replaceData', {
    value: function (offset, count, data) {
      requireArguments('replaceData', 3, arguments.length);
      editData(this, toUnsignedLong(offset), toUnsignedLong(count), String(data));
    },
    writable: true, configurable: true
  });

  Object.defineProperty(Node.prototype, 'hasChildNodes', {
    value: function () { return this.childNodes.length > 0; },
    writable: true,
    configurable: true
  });
  Object.defineProperty(Node.prototype, 'ownerDocument', {
    get: function () { return globalThis.document; },
    configurable: true
  });
  Object.defineProperty(Node.prototype, 'nodeValue', {
    get: function () { return globalThis.__zipNodeRead(this, 'nodeValue'); },
    configurable: true
  });
  Object.defineProperty(Node.prototype, 'parentElement', {
    get: function () { return globalThis.__zipNodeRead(this, 'parentElement'); },
    configurable: true
  });
  Object.defineProperty(Node.prototype, 'previousSibling', {
    get: function () { return globalThis.__zipNodeRead(this, 'previousSibling'); },
    configurable: true
  });
  Object.defineProperty(Node.prototype, 'nextSibling', {
    get: function () { return globalThis.__zipNodeRead(this, 'nextSibling'); },
    configurable: true
  });
  Object.defineProperty(Node.prototype, 'textContent', {
    get: function () { return globalThis.__zipNodeRead(this, 'textContent'); },
    configurable: true
  });
  Object.defineProperty(Node.prototype, 'isConnected', {
    get: function () { return globalThis.__zipNodeRead(this, 'isConnected'); },
    configurable: true
  });

  var childLists = new WeakMap();
  var listMethods = Object.create(null);
  listMethods.keys = Array.prototype.keys;
  listMethods.entries = Array.prototype.entries;
  listMethods.forEach = Array.prototype.forEach;
  if (Array.prototype.values) {
    listMethods.values = Array.prototype.values;
  }
  function childList(node) {
    var existing = childLists.get(node);
    if (existing) {
      return existing;
    }
    var target = Object.create(NodeList.prototype);
    target.item = function (index) { return globalThis.__zipChildAt(node, index); };
    var list = new Proxy(target, {
      get: function (object, key) {
        if (key === 'length') {
          return globalThis.__zipChildCount(node);
        }
        if (key === 'item') {
          return object.item;
        }
        if (typeof key === 'string' && /^\d+$/.test(key)) {
          var child = globalThis.__zipChildAt(node, Number(key));
          return child === null ? undefined : child;
        }
        if (key === Symbol.iterator) {
          return Array.prototype[Symbol.iterator];
        }
        if (listMethods[key] !== undefined) {
          return listMethods[key];
        }
        return object[key];
      },
      has: function (object, key) {
        if (key === 'length') {
          return true;
        }
        if (typeof key === 'string' && /^\d+$/.test(key)) {
          return Number(key) < globalThis.__zipChildCount(node);
        }
        return key in object;
      },
      getOwnPropertyDescriptor: function (object, key) {
        if (key === 'length') {
          return { value: globalThis.__zipChildCount(node), writable: false,
                   enumerable: false, configurable: true };
        }
        if (typeof key === 'string' && /^\d+$/.test(key)) {
          var index = Number(key);
          if (index >= globalThis.__zipChildCount(node)) {
            return undefined;
          }
          return { value: globalThis.__zipChildAt(node, index), writable: false,
                   enumerable: true, configurable: true };
        }
        return Object.getOwnPropertyDescriptor(object, key);
      }
    });
    childLists.set(node, list);
    return list;
  }
  Object.defineProperty(Node.prototype, 'childNodes', {
    get: function () { return childList(this); },
    configurable: true
  });

  function convertNodes(node, args) {
    var nodes = [];
    var document = node.ownerDocument;
    for (var index = 0; index < args.length; index++) {
      var value = args[index];
      if (value instanceof Node) {
        nodes.push(value);
      } else {
        nodes.push(document.createTextNode(String(value)));
      }
    }
    return nodes;
  }

  function nextNotIn(node, nodes) {
    var next = node.nextSibling;
    while (next && nodes.indexOf(next) !== -1) {
      next = next.nextSibling;
    }
    return next;
  }

  function insertNodes(parent, nodes, reference) {
    var fragment = parent.ownerDocument.createDocumentFragment();
    for (var index = 0; index < nodes.length; index++) {
      fragment.appendChild(nodes[index]);
    }
    while (fragment.firstChild) {
      parent.insertBefore(fragment.firstChild, reference);
    }
  }

  Object.defineProperty(Node.prototype, 'before', {
    value: function () {
      var parent = this.parentNode;
      if (!parent) {
        return;
      }
      var nodes = convertNodes(this, arguments);
      var reference = nodes.indexOf(this) === -1 ? this : nextNotIn(this, nodes);
      insertNodes(parent, nodes, reference);
    },
    writable: true,
    configurable: true
  });

  Object.defineProperty(Node.prototype, 'after', {
    value: function () {
      var parent = this.parentNode;
      if (!parent) {
        return;
      }
      var nodes = convertNodes(this, arguments);
      insertNodes(parent, nodes, nextNotIn(this, nodes));
    },
    writable: true,
    configurable: true
  });

  Object.defineProperty(Node.prototype, 'replaceWith', {
    value: function () {
      var parent = this.parentNode;
      if (!parent) {
        return;
      }
      var nodes = convertNodes(this, arguments);
      var reference = nextNotIn(this, nodes);
      if (nodes.indexOf(this) === -1) {
        parent.removeChild(this);
      }
      insertNodes(parent, nodes, reference);
    },
    writable: true,
    configurable: true
  });

  Object.defineProperty(Element.prototype, 'innerHTML', {
    get: function () { return globalThis.__zipInnerHTML(this); },
    set: function (value) {
      globalThis.__zipSetInnerHTML(this, value === null ? '' : String(value));
    },
    configurable: true
  });

  var NODE_TYPES = [
    ['ELEMENT_NODE', 1], ['ATTRIBUTE_NODE', 2], ['TEXT_NODE', 3],
    ['CDATA_SECTION_NODE', 4], ['ENTITY_REFERENCE_NODE', 5], ['ENTITY_NODE', 6],
    ['PROCESSING_INSTRUCTION_NODE', 7], ['COMMENT_NODE', 8], ['DOCUMENT_NODE', 9],
    ['DOCUMENT_TYPE_NODE', 10], ['DOCUMENT_FRAGMENT_NODE', 11], ['NOTATION_NODE', 12]
  ];
  var POSITIONS = [
    ['DOCUMENT_POSITION_DISCONNECTED', 1], ['DOCUMENT_POSITION_PRECEDING', 2],
    ['DOCUMENT_POSITION_FOLLOWING', 4], ['DOCUMENT_POSITION_CONTAINS', 8],
    ['DOCUMENT_POSITION_CONTAINED_BY', 16],
    ['DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC', 32]
  ];
  function defineConstants(target, values) {
    for (var index = 0; index < values.length; index++) {
      Object.defineProperty(target, values[index][0], {
        value: values[index][1], writable: false, enumerable: true, configurable: false
      });
    }
  }
  defineConstants(Node, NODE_TYPES);
  defineConstants(Node.prototype, NODE_TYPES);
  defineConstants(Node, POSITIONS);
  defineConstants(Node.prototype, POSITIONS);

  globalThis.Node = Node;
  globalThis.CharacterData = CharacterData;
  globalThis.Element = Element;
  globalThis.Comment = Comment;
  globalThis.Text = Text;
  globalThis.DocumentFragment = DocumentFragment;
  globalThis.NodeList = NodeList;
  globalThis.DOMException = DOMException;
  globalThis.__zipNodeCache = Object.create(null);
  globalThis.__zipPrototypes = {
    node: Node.prototype,
    element: Element.prototype,
    text: Text.prototype,
    comment: Comment.prototype,
    fragment: DocumentFragment.prototype,
    domException: DOMException.prototype
  };
})();
"#;

/// Defines the `document` global for one script execution.
pub(crate) fn install(
    scope: &mut PinScope<'_, '_>,
    context: Local<'_, v8::Context>,
) -> Result<(), EngineError> {
    install_classes(scope)?;
    super::traversal::install(scope)?;
    super::range::install(scope)?;
    super::mutation::install(scope)?;
    super::collections::install(scope)?;
    super::iterator::install(scope)?;
    super::tokens::install(scope)?;
    super::attrs::install(scope)?;
    super::namespaces::install(scope)?;
    super::implementation::install(scope)?;
    super::processing::install(scope)?;
    super::interfaces::install(scope)?;
    super::dataset::install(scope)?;
    install_node_methods(scope)?;
    let document = document_object(scope);
    let global = context.global(scope);
    let key = string(scope, "document").ok_or_else(|| error("cannot allocate document"))?;
    global
        .set(scope, key.into(), document.into())
        .map(|_| ())
        .ok_or_else(|| error("cannot install document"))
}

/// Installs the JavaScript classes behind the node wrappers.
fn install_classes(scope: &mut PinScope<'_, '_>) -> Result<(), EngineError> {
    let source = string(scope, CLASSES).ok_or_else(|| error("cannot allocate the DOM classes"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the DOM classes"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the DOM classes"))?;
    Ok(())
}

/// Adds the tree methods that every node wrapper shares to `Node.prototype`.
fn install_node_methods(scope: &mut PinScope<'_, '_>) -> Result<(), EngineError> {
    let node =
        prototype_object(scope, "node").ok_or_else(|| error("cannot find the Node prototype"))?;
    set_function(scope, node, "appendChild", node_append_child);
    set_function(scope, node, "removeChild", node_remove_child);
    set_function(scope, node, "insertBefore", node_insert_before);
    set_function(scope, node, "remove", node_remove);
    set_function(scope, node, "cloneNode", node_clone);
    set_function(scope, node, "contains", node_contains);
    set_function(scope, node, "isSameNode", node_is_same);
    set_function(scope, node, "replaceChild", node_replace_child);
    let global = scope.get_current_context().global(scope);
    set_function(scope, global, "__zipNodeRead", node_read);
    set_function(scope, global, "__zipSetData", node_set_data);
    set_function(scope, global, "__zipQuerySelector", node_query_selector);
    set_function(scope, global, "__zipQueryAll", node_query_all);
    set_function(scope, global, "__zipMatches", node_matches);
    set_function(scope, global, "__zipClosest", node_closest);
    set_function(scope, global, "__zipChildAt", child_at);
    set_function(scope, global, "__zipChildCount", child_count);
    set_function(scope, global, "__zipInnerHTML", inner_html);
    set_function(scope, global, "__zipSetInnerHTML", set_inner_html);
    set_function(scope, global, "__zipConstructNode", construct_node);
    Ok(())
}

/// Reads one character node's data from the session.
fn session_data(node: NodeId) -> Option<String> {
    with_session(|session| dom::character_data(&session.document, node).map(str::to_owned))
        .flatten()
}

/// Reads the children of a node from the session.
fn session_children(node: NodeId) -> Vec<NodeId> {
    with_session(|session| {
        session
            .document
            .node(node)
            .map(|node| node.children().to_vec())
    })
    .flatten()
    .unwrap_or_default()
}

/// Reads a node's previous and next sibling from the session.
fn session_siblings(node: NodeId) -> (Option<NodeId>, Option<NodeId>) {
    with_session(|session| {
        (
            dom::sibling(&session.document, node, false),
            dom::sibling(&session.document, node, true),
        )
    })
    .unwrap_or((None, None))
}

/// Reads the nodes that one insert of `child` adds to a parent.
fn inserted_nodes(child: NodeId) -> Vec<NodeId> {
    let fragment = with_session(|session| dom::kind(&session.document, child)).flatten()
        == Some(dom::NodeKind::TemplateContents);
    if fragment {
        session_children(child)
    } else {
        vec![child]
    }
}

/// Builds a typed error for a host binding failure.
pub(crate) fn error(message: &str) -> EngineError {
    EngineError::ScriptError {
        name: "Error".to_owned(),
        message: message.to_owned(),
    }
}

/// Allocates a V8 string.
pub(crate) fn string<'s>(scope: &PinScope<'s, '_>, value: &str) -> Option<Local<'s, v8::String>> {
    v8::String::new(scope, value)
}

/// Builds the `document` object.
///
/// The document is the wrapper of the root node, so it has the node
/// properties and methods and stays the same object across reads.
fn document_object<'s>(scope: &mut PinScope<'s, '_>) -> Local<'s, Object> {
    let Some(root) = with_session(|session| session.document.root()) else {
        return Object::new(scope);
    };
    let document = node_object(scope, root);
    set_function(scope, document, "write", document_write);
    set_function(scope, document, "createElement", document_create_element);
    set_function(
        scope,
        document,
        "createElementNS",
        document_create_element_ns,
    );
    set_function(scope, document, "createComment", document_create_comment);
    set_function(scope, document, "createTextNode", document_create_text);
    set_function(
        scope,
        document,
        "createProcessingInstruction",
        document_create_processing_instruction,
    );
    set_function(
        scope,
        document,
        "createDocumentFragment",
        document_create_fragment,
    );
    set_function(
        scope,
        document,
        "getElementById",
        document_get_element_by_id,
    );
    set_getter_setter(
        scope,
        document,
        "title",
        document_get_title,
        document_set_title,
    );
    set_getter(scope, document, "body", document_get_body);
    set_getter(scope, document, "doctype", document_get_doctype);
    set_getter(
        scope,
        document,
        "documentElement",
        document_get_document_element,
    );
    install_parent_node(scope, document);
    super::traversal::install_factory(scope, document, "createTreeWalker", "__zipCreateTreeWalker");
    super::range::install_document(scope, document);
    super::mutation::install_document(scope, document);
    super::collections::install_document(scope, document);
    super::iterator::install_document(scope, document);
    super::tokens::install_document(scope, document);
    super::attrs::install_document(scope, document);
    super::namespaces::install_document(scope, document);
    super::implementation::install_document(scope, document);
    super::processing::install_document(scope, document);
    super::interfaces::install_document(scope, document);
    super::dataset::install_document(scope, document);
    document
}

/// Adds the `ParentNode` queries to a document or fragment wrapper.
///
/// The functions live once in the class table and are copied here, so the
/// document and every fragment share the Element prototype's implementation.
pub(crate) fn install_parent_node(scope: &mut PinScope<'_, '_>, object: Local<'_, Object>) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipParentNode") else {
        return;
    };
    let Some(methods) = global
        .get(scope, key.into())
        .and_then(|it| it.to_object(scope))
    else {
        return;
    };
    for name in ["querySelector", "querySelectorAll", "append", "prepend"] {
        let Some(name_key) = string(scope, name) else {
            continue;
        };
        let Some(value) = methods.get(scope, name_key.into()) else {
            continue;
        };
        object.set(scope, name_key.into(), value);
    }
}

/// Adds a method to an object.
pub(crate) fn set_function(
    scope: &mut PinScope<'_, '_>,
    object: Local<'_, Object>,
    name: &str,
    callback: impl MapFnTo<FunctionCallback>,
) {
    let Some(key) = string(scope, name) else {
        return;
    };
    let Some(function) = v8::Function::new(scope, callback) else {
        return;
    };
    object.set(scope, key.into(), function.into());
}

/// Adds a read-only accessor to an object.
pub(crate) fn set_getter(
    scope: &mut PinScope<'_, '_>,
    object: Local<'_, Object>,
    name: &str,
    getter: impl MapFnTo<AccessorNameGetterCallback>,
) {
    let Some(key) = string(scope, name) else {
        return;
    };
    object.set_accessor(scope, key.into(), getter);
}

/// Adds a read-write accessor to an object.
pub(crate) fn set_getter_setter(
    scope: &mut PinScope<'_, '_>,
    object: Local<'_, Object>,
    name: &str,
    getter: impl MapFnTo<AccessorNameGetterCallback>,
    setter: impl MapFnTo<AccessorNameSetterCallback>,
) {
    let Some(key) = string(scope, name) else {
        return;
    };
    object.set_accessor_with_setter(scope, key.into(), getter, setter);
}

/// Builds a node wrapper for `node`.
///
/// A node keeps one wrapper for as long as the realm lives, so two reads of the
/// same node compare equal in a script.
pub(crate) fn node_object<'s>(scope: &mut PinScope<'s, '_>, node: NodeId) -> Local<'s, Object> {
    if let Some(object) = cached_node(scope, node) {
        return object;
    }
    let object = Object::new(scope);
    remember_node(scope, node, object);
    if let Some(key) = string(scope, "__node") {
        let id = v8::Number::new(scope, f64::from(node.get())).into();
        object.set(scope, key.into(), id);
    }
    let kind = with_session(|session| dom::kind(&session.document, node)).flatten();
    if let Some(kind) = kind {
        if let Some(prototype) = prototype(scope, kind) {
            object.set_prototype(scope, prototype);
        }
    }
    set_getter(scope, object, "nodeType", node_get_type);
    set_getter(scope, object, "nodeName", node_get_name);
    set_getter(scope, object, "parentNode", node_get_parent);
    set_getter(scope, object, "firstChild", node_get_first_child);
    set_getter(scope, object, "lastChild", node_get_last_child);
    match kind {
        Some(dom::NodeKind::Element) => {
            set_getter_setter(
                scope,
                object,
                "textContent",
                element_get_text,
                element_set_text,
            );
            set_getter(scope, object, "tagName", element_get_tag);
            set_getter(scope, object, "namespaceURI", element_get_namespace_uri);
            set_getter(scope, object, "prefix", element_get_prefix);
            set_getter(scope, object, "localName", element_get_local_name);
            set_getter_setter(scope, object, "id", element_get_id, element_set_id);
            set_getter_setter(
                scope,
                object,
                "className",
                element_get_class,
                element_set_class,
            );
            set_function(scope, object, "setAttribute", element_set_attribute);
            set_function(scope, object, "getAttribute", element_get_attribute);
        }
        Some(dom::NodeKind::Text | dom::NodeKind::Comment) => {}
        Some(dom::NodeKind::ProcessingInstruction) => {
            set_getter_setter(
                scope,
                object,
                "data",
                character_get_data,
                character_set_data,
            );
            set_getter_setter(
                scope,
                object,
                "nodeValue",
                character_get_data,
                character_set_data,
            );
        }
        _ => {}
    }
    object
}

/// Reads the prototype for `kind` from the class table.
fn prototype<'s>(scope: &PinScope<'s, '_>, kind: dom::NodeKind) -> Option<Local<'s, v8::Value>> {
    let prototypes = prototypes_object(scope)?;
    let key = string(scope, kind.prototype_name())?;
    prototypes.get(scope, key.into())
}

/// Reads one prototype object from the class table.
pub(crate) fn prototype_object<'s>(
    scope: &PinScope<'s, '_>,
    name: &str,
) -> Option<Local<'s, Object>> {
    let prototypes = prototypes_object(scope)?;
    let key = string(scope, name)?;
    prototypes.get(scope, key.into())?.to_object(scope)
}

/// Reads the class table from the current global.
fn prototypes_object<'s>(scope: &PinScope<'s, '_>) -> Option<Local<'s, Object>> {
    let global = scope.get_current_context().global(scope);
    let key = string(scope, "__zipPrototypes")?;
    global.get(scope, key.into())?.to_object(scope)
}

/// Reads the per-realm wrapper cache.
fn node_cache<'s>(scope: &PinScope<'s, '_>) -> Option<Local<'s, Object>> {
    let global = scope.get_current_context().global(scope);
    let key = string(scope, "__zipNodeCache")?;
    global.get(scope, key.into())?.to_object(scope)
}

/// Returns the existing wrapper for `node`, when the realm has one.
fn cached_node<'s>(scope: &PinScope<'s, '_>, node: NodeId) -> Option<Local<'s, Object>> {
    let cache = node_cache(scope)?;
    let key: Local<'_, v8::Value> = v8::Number::new(scope, f64::from(node.get())).into();
    let value = cache.get(scope, key)?;
    if value.is_null_or_undefined() {
        return None;
    }
    value.to_object(scope)
}

/// Stores the wrapper for `node` in the realm's cache.
fn remember_node(scope: &PinScope<'_, '_>, node: NodeId, object: Local<'_, Object>) {
    let Some(cache) = node_cache(scope) else {
        return;
    };
    let key: Local<'_, v8::Value> = v8::Number::new(scope, f64::from(node.get())).into();
    cache.set(scope, key, object.into());
}

/// Reads a node argument. A null or undefined value gives `None`.
pub(crate) fn node_argument(scope: &PinScope<'_, '_>, value: Local<'_, Value>) -> Option<NodeId> {
    if value.is_null_or_undefined() {
        return None;
    }
    let object = value.to_object(scope)?;
    node_from_object(scope, object)
}

/// Reads the node identifier stored on a wrapper.
pub(crate) fn node_from_object(
    scope: &PinScope<'_, '_>,
    object: Local<'_, Object>,
) -> Option<NodeId> {
    let key = string(scope, "__node")?;
    let value = object.get(scope, key.into())?;
    let number = value.number_value(scope)?;
    NodeId::from_raw(number as u32)
}

/// Turns a DOM failure into the matching JavaScript `DOMException`.
pub(crate) fn throw_dom_error(scope: &PinScope<'_, '_>, error: DomError) {
    let name = dom_error_name(&error);
    if name == "TypeError" {
        throw_type_error(scope, &error.to_string());
        return;
    }
    throw_dom_exception(scope, name, &error.to_string());
}

/// Returns the DOMException name that a DOM failure raises.
fn dom_error_name(error: &DomError) -> &'static str {
    match error {
        DomError::UnknownNode(_) | DomError::NotAChild { .. } => "NotFoundError",
        DomError::NotContainer(_)
        | DomError::AlreadyAttached(_)
        | DomError::CannotAttachRoot
        | DomError::Cycle => "HierarchyRequestError",
        DomError::NotElement(_) => "TypeError",
        DomError::InvalidAttributeName => "InvalidCharacterError",
        DomError::NotCharacterData(_) => "NoModificationAllowedError",
        _ => "NotSupportedError",
    }
}

/// Throws a `DOMException` with `name` and `message`.
pub(crate) fn throw_dom_exception(scope: &PinScope<'_, '_>, name: &str, message: &str) {
    let Some(prototype) = prototype_object(scope, "domException") else {
        throw_type_error(scope, message);
        return;
    };
    let exception = Object::new(scope);
    exception.set_prototype(scope, prototype.into());
    if let Some(key) = string(scope, "message") {
        if let Some(value) = string(scope, message) {
            exception.set(scope, key.into(), value.into());
        }
    }
    if let Some(key) = string(scope, "name") {
        if let Some(value) = string(scope, name) {
            exception.set(scope, key.into(), value.into());
        }
    }
    scope.throw_exception(exception.into());
}

/// Throws a JavaScript `TypeError` with `message`.
pub(crate) fn throw_type_error(scope: &PinScope<'_, '_>, message: &str) {
    if let Some(message) = string(scope, message) {
        let exception = v8::Exception::type_error(scope, message);
        scope.throw_exception(exception);
    }
}

fn document_write(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let mut text = String::new();
    for index in 0..arguments.length() {
        let value = arguments.get(index);
        text.push_str(&value.to_rust_string_lossy(scope));
    }
    let bytes = text.len();

    let result = with_session_mut(|session| {
        session.writes += 1;
        session.bytes += bytes;
        dom::write_html(&mut session.document, &text)
    });

    if let Some(Err(error)) = result {
        throw_dom_error(scope, error);
    }
}

fn document_create_element(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let name = arguments.get(0).to_rust_string_lossy(scope);
    if !super::namespaces::is_valid_name(&name) {
        throw_dom_exception(
            scope,
            "InvalidCharacterError",
            "the tag name is not a valid name",
        );
        return;
    }
    let node = with_session_mut(|session| session.document.create_element(&name));
    if let Some(node) = node {
        return_value.set(node_object(scope, node).into());
    }
}

fn document_create_element_ns(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let namespace_value = arguments.get(0);
    let namespace = if namespace_value.is_null_or_undefined() {
        String::new()
    } else {
        namespace_value.to_rust_string_lossy(scope)
    };
    let qualified = arguments.get(1).to_rust_string_lossy(scope);
    let (prefix, local_name) = match super::namespaces::parse_qualified_name(&namespace, &qualified)
    {
        Ok(parts) => parts,
        Err(name) => {
            throw_dom_exception(scope, name, "the name or the namespace is not valid");
            return;
        }
    };
    let node = with_session_mut(|session| {
        session
            .document
            .create_element_ns(&namespace, prefix.as_deref(), &local_name)
    });
    if let Some(node) = node {
        return_value.set(node_object(scope, node).into());
    }
}

fn document_create_comment(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let text = arguments.get(0).to_rust_string_lossy(scope);
    let node = with_session_mut(|session| session.document.create_comment(&text));
    if let Some(node) = node {
        return_value.set(node_object(scope, node).into());
    }
}

fn document_create_text(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let text = arguments.get(0).to_rust_string_lossy(scope);
    let node = with_session_mut(|session| session.document.create_text(&text));
    if let Some(node) = node {
        return_value.set(node_object(scope, node).into());
    }
}

fn document_create_processing_instruction(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let target = arguments.get(0).to_rust_string_lossy(scope);
    let data = arguments.get(1).to_rust_string_lossy(scope);
    let node = with_session_mut(|session| {
        dom::create_processing_instruction(&mut session.document, &target, &data)
    });
    if let Some(node) = node {
        return_value.set(node_object(scope, node).into());
    }
}

fn document_create_fragment(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let node = with_session_mut(|session| dom::create_fragment(&mut session.document));
    if let Some(node) = node {
        let object = node_object(scope, node);
        install_parent_node(scope, object);
        return_value.set(object.into());
    }
}

fn document_get_element_by_id(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let id = arguments.get(0).to_rust_string_lossy(scope);
    let node = with_session(|session| dom::find_by_id(&session.document, &id));
    match node {
        Some(Some(node)) => return_value.set(node_object(scope, node).into()),
        Some(None) => return_value.set(v8::null(scope).into()),
        None => {}
    }
}

fn document_get_title(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    _arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let title =
        with_session(|session| session.document.title().unwrap_or_default()).unwrap_or_default();
    if let Some(title) = string(scope, &title) {
        return_value.set(title.into());
    }
}

fn document_set_title(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    value: Local<'_, Value>,
    _arguments: PropertyCallbackArguments<'_>,
    _return_value: ReturnValue<'_, ()>,
) {
    let title = value.to_rust_string_lossy(scope);
    if let Some(Err(error)) =
        with_session_mut(|session| dom::set_title(&mut session.document, &title))
    {
        throw_dom_error(scope, error);
    }
}

fn document_get_body(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    _arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let node = with_session(|session| dom::find_element(&session.document, "body"));
    match node {
        Some(Some(node)) => return_value.set(node_object(scope, node).into()),
        Some(None) => return_value.set(v8::null(scope).into()),
        None => {}
    }
}

fn document_get_doctype(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    _arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let node = with_session(|session| dom::doctype(&session.document));
    match node {
        Some(Some(node)) => return_value.set(node_object(scope, node).into()),
        Some(None) | None => return_value.set(v8::null(scope).into()),
    }
}

fn document_get_document_element(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    _arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let node = with_session(|session| dom::document_element(&session.document));
    match node {
        Some(Some(node)) => return_value.set(node_object(scope, node).into()),
        Some(None) | None => return_value.set(v8::null(scope).into()),
    }
}

fn node_get_type(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let number = with_session(|session| dom::kind(&session.document, node))
        .flatten()
        .map_or(0, dom::NodeKind::number);
    return_value.set(v8::Integer::new(scope, number).into());
}

fn node_get_name(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let name = with_session(|session| {
        if session
            .document
            .node(node)
            .and_then(|node| node.data().as_element())
            .is_some()
        {
            dom::tag_name(&session.document, node)
        } else {
            dom::node_name(&session.document, node)
        }
    })
    .unwrap_or_default();
    if let Some(name) = string(scope, &name) {
        return_value.set(name.into());
    }
}

fn node_get_parent(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let parent = with_session(|session| session.document.node(node).and_then(|node| node.parent()))
        .flatten();
    match parent {
        Some(parent) => return_value.set(node_object(scope, parent).into()),
        None => return_value.set(v8::null(scope).into()),
    }
}

fn node_get_first_child(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let child = with_session(|session| {
        session
            .document
            .node(node)
            .and_then(|node| node.children().first().copied())
    })
    .flatten();
    match child {
        Some(child) => return_value.set(node_object(scope, child).into()),
        None => return_value.set(v8::null(scope).into()),
    }
}

fn node_get_last_child(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let child = with_session(|session| {
        session
            .document
            .node(node)
            .and_then(|node| node.children().last().copied())
    })
    .flatten();
    match child {
        Some(child) => return_value.set(node_object(scope, child).into()),
        None => return_value.set(v8::null(scope).into()),
    }
}

fn character_get_data(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let data =
        with_session(|session| dom::character_data(&session.document, node).map(str::to_owned))
            .flatten()
            .unwrap_or_default();
    if let Some(data) = string(scope, &data) {
        return_value.set(data.into());
    }
}

fn character_set_data(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    value: Local<'_, Value>,
    arguments: PropertyCallbackArguments<'_>,
    _return_value: ReturnValue<'_, ()>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let text = if value.is_null() {
        String::new()
    } else {
        value.to_rust_string_lossy(scope)
    };
    let observing = super::mutation::observing(scope);
    let old = if observing { session_data(node) } else { None };
    match with_session_mut(|session| dom::set_character_data(&mut session.document, node, &text)) {
        Some(Ok(())) => {
            if observing {
                super::mutation::announce_character_data(scope, node, old.as_deref());
            }
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}

fn node_set_data(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let text = arguments.get(1).to_rust_string_lossy(scope);
    let observing = super::mutation::observing(scope);
    let old = if observing { session_data(node) } else { None };
    match with_session_mut(|session| dom::set_character_data(&mut session.document, node, &text)) {
        Some(Ok(())) => {
            if observing {
                super::mutation::announce_character_data(scope, node, old.as_deref());
            }
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}

fn node_query_selector(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let selector = arguments.get(1).to_rust_string_lossy(scope);
    let found =
        with_session(|session| zip_style::query_selector(&session.document, node, &selector));
    match found {
        Some(Ok(Some(found))) => return_value.set(node_object(scope, found).into()),
        Some(Ok(None)) => return_value.set(v8::null(scope).into()),
        Some(Err(error)) => throw_syntax_error(scope, &error),
        None => {}
    }
}

fn node_query_all(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let selector = arguments.get(1).to_rust_string_lossy(scope);
    let found =
        with_session(|session| zip_style::query_selector_all(&session.document, node, &selector));
    match found {
        Some(Ok(nodes)) => {
            let array = v8::Array::new(scope, nodes.len() as i32);
            for (index, child) in nodes.iter().enumerate() {
                let object = node_object(scope, *child);
                array.set_index(scope, index as u32, object.into());
            }
            return_value.set(array.into());
        }
        Some(Err(error)) => throw_syntax_error(scope, &error),
        None => {}
    }
}

fn node_matches(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let selector = arguments.get(1).to_rust_string_lossy(scope);
    match with_session(|session| zip_style::matches(&session.document, node, &selector)) {
        Some(Ok(found)) => return_value.set(v8::Boolean::new(scope, found).into()),
        Some(Err(error)) => throw_syntax_error(scope, &error),
        None => {}
    }
}

fn node_closest(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let selector = arguments.get(1).to_rust_string_lossy(scope);
    let found = with_session(|session| zip_style::closest(&session.document, node, &selector));
    match found {
        Some(Ok(Some(found))) => return_value.set(node_object(scope, found).into()),
        Some(Ok(None)) => return_value.set(v8::null(scope).into()),
        Some(Err(error)) => throw_syntax_error(scope, &error),
        None => {}
    }
}

/// Throws the `SyntaxError` that a bad selector raises in the DOM.
fn throw_syntax_error(scope: &PinScope<'_, '_>, error: &zip_style::SelectorError) {
    throw_dom_exception(scope, "SyntaxError", &error.to_string());
}

fn element_get_text(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let text =
        with_session(|session| dom::text_content(&session.document, node)).unwrap_or_default();
    if let Some(text) = string(scope, &text) {
        return_value.set(text.into());
    }
}

fn element_set_text(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    value: Local<'_, Value>,
    arguments: PropertyCallbackArguments<'_>,
    _return_value: ReturnValue<'_, ()>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let text = if value.is_null() {
        String::new()
    } else {
        value.to_rust_string_lossy(scope)
    };
    let observing = super::mutation::observing(scope);
    let before = if observing {
        session_children(node)
    } else {
        Vec::new()
    };
    match with_session_mut(|session| dom::set_text_content(&mut session.document, node, &text)) {
        Some(Ok(())) => {
            if observing {
                let after = session_children(node);
                super::mutation::announce_child_list(scope, node, &after, &before, None, None);
            }
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}

fn element_get_tag(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let name = with_session(|session| dom::tag_name(&session.document, node)).unwrap_or_default();
    if let Some(name) = string(scope, &name) {
        return_value.set(name.into());
    }
}

fn element_get_namespace_uri(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let uri = with_session(|session| {
        session
            .document
            .element_namespace_uri(node)
            .filter(|uri| !uri.is_empty())
            .map(str::to_owned)
    })
    .flatten();
    match uri.and_then(|uri| string(scope, &uri)) {
        Some(uri) => return_value.set(uri.into()),
        None => return_value.set(v8::null(scope).into()),
    }
}

fn element_get_prefix(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let prefix = with_session(|session| {
        let element = session.document.node(node)?.data().as_element()?;
        element.prefix().map(str::to_owned)
    })
    .flatten();
    match prefix.and_then(|prefix| string(scope, &prefix)) {
        Some(prefix) => return_value.set(prefix.into()),
        None => return_value.set(v8::null(scope).into()),
    }
}

fn element_get_local_name(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let name = with_session(|session| {
        let element = session.document.node(node)?.data().as_element()?;
        Some(element.name().to_owned())
    })
    .flatten();
    if let Some(name) = name.and_then(|name| string(scope, &name)) {
        return_value.set(name.into());
    }
}

fn element_get_id(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let value = with_session(|session| {
        session
            .document
            .attribute(node, "id")
            .unwrap_or_default()
            .to_owned()
    })
    .unwrap_or_default();
    if let Some(value) = string(scope, &value) {
        return_value.set(value.into());
    }
}

fn element_set_id(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    value: Local<'_, Value>,
    arguments: PropertyCallbackArguments<'_>,
    _return_value: ReturnValue<'_, ()>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let value = value.to_rust_string_lossy(scope);
    write_attribute(scope, node, "id", &value, "id");
}

fn element_get_class(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let value = with_session(|session| {
        session
            .document
            .attribute(node, "class")
            .unwrap_or_default()
            .to_owned()
    })
    .unwrap_or_default();
    if let Some(value) = string(scope, &value) {
        return_value.set(value.into());
    }
}

fn element_set_class(
    scope: &mut PinScope<'_, '_>,
    _name: Local<'_, Name>,
    value: Local<'_, Value>,
    arguments: PropertyCallbackArguments<'_>,
    _return_value: ReturnValue<'_, ()>,
) {
    let Some(node) = node_from_object(scope, arguments.holder()) else {
        return;
    };
    let value = value.to_rust_string_lossy(scope);
    write_attribute(scope, node, "class", &value, "class");
}

fn node_append_child(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(parent) = node_from_object(scope, arguments.this()) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let Some(child) = node_argument(scope, arguments.get(0)) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let observing = super::mutation::observing(scope);
    let added = if observing {
        inserted_nodes(child)
    } else {
        Vec::new()
    };
    let previous = if observing {
        session_siblings(child).0
    } else {
        None
    };
    match with_session_mut(|session| dom::insert_before(&mut session.document, parent, child, None))
    {
        Some(Ok(())) => {
            if observing {
                super::mutation::announce_child_list(scope, parent, &added, &[], previous, None);
            }
            return_value.set(node_object(scope, child).into());
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}

fn node_remove_child(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(parent) = node_from_object(scope, arguments.this()) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let Some(child) = node_argument(scope, arguments.get(0)) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let observing = super::mutation::observing(scope);
    let (previous, next) = if observing {
        session_siblings(child)
    } else {
        (None, None)
    };
    match with_session_mut(|session| session.document.remove_child(parent, child)) {
        Some(Ok(())) => {
            if observing {
                super::mutation::announce_child_list(scope, parent, &[], &[child], previous, next);
            }
            return_value.set(node_object(scope, child).into());
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}

fn node_insert_before(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(parent) = node_from_object(scope, arguments.this()) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let Some(child) = node_argument(scope, arguments.get(0)) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let reference_value = arguments.get(1);
    let reference = if reference_value.is_null_or_undefined() {
        None
    } else {
        match node_argument(scope, reference_value) {
            Some(node) => Some(node),
            None => {
                throw_type_error(scope, "not a DOM node");
                return;
            }
        }
    };
    let observing = super::mutation::observing(scope);
    let added = if observing {
        inserted_nodes(child)
    } else {
        Vec::new()
    };
    let previous = if observing {
        session_siblings(child).0
    } else {
        None
    };
    match with_session_mut(|session| {
        dom::insert_before(&mut session.document, parent, child, reference)
    }) {
        Some(Ok(())) => {
            if observing {
                super::mutation::announce_child_list(
                    scope,
                    parent,
                    &added,
                    &[],
                    previous,
                    reference,
                );
            }
            return_value.set(node_object(scope, child).into());
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}

fn node_remove(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.this()) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let observing = super::mutation::observing(scope);
    let removed = if observing {
        with_session(|session| session.document.node(node).and_then(|node| node.parent())).flatten()
    } else {
        None
    };
    let (previous, next) = if observing {
        session_siblings(node)
    } else {
        (None, None)
    };
    match with_session_mut(|session| dom::remove(&mut session.document, node)) {
        Some(Ok(())) => {
            if let Some(parent) = removed {
                super::mutation::announce_child_list(scope, parent, &[], &[node], previous, next);
            }
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}

fn node_clone(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.this()) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let deep = arguments.get(0).boolean_value(scope);
    match with_session_mut(|session| dom::clone_node(&mut session.document, node, deep)) {
        Some(Ok(clone)) => return_value.set(node_object(scope, clone).into()),
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}

fn node_contains(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.this()) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let found = match node_argument(scope, arguments.get(0)) {
        Some(other) => {
            with_session(|session| dom::contains(&session.document, node, other)).unwrap_or(false)
        }
        None => false,
    };
    return_value.set(v8::Boolean::new(scope, found).into());
}

fn node_is_same(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.this()) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let same = node_argument(scope, arguments.get(0)) == Some(node);
    return_value.set(v8::Boolean::new(scope, same).into());
}

fn node_replace_child(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(parent) = node_from_object(scope, arguments.this()) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let Some(new_child) = node_argument(scope, arguments.get(0)) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let Some(old_child) = node_argument(scope, arguments.get(1)) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let observing = super::mutation::observing(scope);
    let added = if observing {
        inserted_nodes(new_child)
    } else {
        Vec::new()
    };
    let (previous, next) = if observing {
        session_siblings(old_child)
    } else {
        (None, None)
    };
    match with_session_mut(|session| {
        dom::replace_child(&mut session.document, parent, new_child, old_child)
    }) {
        Some(Ok(())) => {
            if observing {
                super::mutation::announce_child_list(
                    scope,
                    parent,
                    &added,
                    &[old_child],
                    previous,
                    next,
                );
            }
            return_value.set(node_object(scope, old_child).into());
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}

/// Reads one node property for a JavaScript getter on `Node.prototype`.
fn node_read(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        return;
    };
    match arguments.get(1).to_rust_string_lossy(scope).as_str() {
        "nodeValue" => {
            let value = with_session(|session| {
                dom::character_data(&session.document, node).map(str::to_owned)
            })
            .flatten();
            match value {
                Some(value) => {
                    if let Some(value) = string(scope, &value) {
                        return_value.set(value.into());
                    }
                }
                None => return_value.set(v8::null(scope).into()),
            }
        }
        "parentElement" => {
            let parent =
                with_session(|session| dom::parent_element(&session.document, node)).flatten();
            match parent {
                Some(parent) => return_value.set(node_object(scope, parent).into()),
                None => return_value.set(v8::null(scope).into()),
            }
        }
        "previousSibling" | "nextSibling" => {
            let next = arguments.get(1).to_rust_string_lossy(scope) == "nextSibling";
            let sibling =
                with_session(|session| dom::sibling(&session.document, node, next)).flatten();
            match sibling {
                Some(sibling) => return_value.set(node_object(scope, sibling).into()),
                None => return_value.set(v8::null(scope).into()),
            }
        }
        "textContent" => {
            let kind = with_session(|session| dom::kind(&session.document, node)).flatten();
            if kind == Some(dom::NodeKind::Document) {
                return_value.set(v8::null(scope).into());
                return;
            }
            let text = with_session(|session| dom::text_content(&session.document, node))
                .unwrap_or_default();
            if let Some(text) = string(scope, &text) {
                return_value.set(text.into());
            }
        }
        "isConnected" => {
            let connected =
                with_session(|session| dom::is_connected(&session.document, node)).unwrap_or(false);
            return_value.set(v8::Boolean::new(scope, connected).into());
        }
        _ => {}
    }
}

/// Returns the child at `index`, or null when the index is out of range.
fn child_at(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        return_value.set(v8::null(scope).into());
        return;
    };
    let index = arguments.get(1).number_value(scope).unwrap_or(-1.0);
    let child = if index < 0.0 {
        None
    } else {
        let index = index as usize;
        with_session(|session| {
            session
                .document
                .node(node)
                .and_then(|node| node.children().get(index).copied())
        })
        .flatten()
    };
    match child {
        Some(child) => return_value.set(node_object(scope, child).into()),
        None => return_value.set(v8::null(scope).into()),
    }
}

/// Returns the number of children of a node.
fn child_count(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let count = node_argument(scope, arguments.get(0))
        .and_then(|node| {
            with_session(|session| {
                session
                    .document
                    .node(node)
                    .map(|node| node.children().len())
            })
            .flatten()
        })
        .unwrap_or(0);
    return_value.set(v8::Integer::new(scope, i32::try_from(count).unwrap_or(i32::MAX)).into());
}

/// Returns the serialized children of a node.
fn inner_html(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        return;
    };
    let markup =
        with_session(|session| dom::inner_html(&session.document, node)).unwrap_or_default();
    if let Some(markup) = string(scope, &markup) {
        return_value.set(markup.into());
    }
}

fn element_set_attribute(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.this()) else {
        return;
    };
    let name = arguments.get(0).to_rust_string_lossy(scope);
    let value = arguments.get(1).to_rust_string_lossy(scope);
    write_attribute(scope, node, &name, &value, &name.to_ascii_lowercase());
}

/// Writes one attribute and announces the change to the observers.
fn write_attribute(
    scope: &mut PinScope<'_, '_>,
    node: NodeId,
    name: &str,
    value: &str,
    record_name: &str,
) {
    let observing = super::mutation::observing(scope);
    let old = if observing {
        with_session(|session| session.document.attribute(node, name).map(str::to_owned)).flatten()
    } else {
        None
    };
    match with_session_mut(|session| session.document.set_attribute(node, name, value)) {
        Some(Ok(())) => {
            if observing {
                super::mutation::announce_attribute(scope, node, record_name, old.as_deref());
            }
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}

/// Creates a `Text`, `Comment` or `DocumentFragment` node for a constructor.
fn construct_node(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let kind = arguments.get(0).to_rust_string_lossy(scope);
    let data_value = arguments.get(1);
    let data = if data_value.is_undefined() {
        String::new()
    } else {
        data_value.to_rust_string_lossy(scope)
    };
    let node = with_session_mut(|session| match kind.as_str() {
        "text" => Some(session.document.create_text(&data)),
        "comment" => Some(session.document.create_comment(&data)),
        "fragment" => Some(dom::create_fragment(&mut session.document)),
        _ => None,
    });
    let Some(Some(node)) = node else {
        throw_type_error(scope, "unknown node constructor");
        return;
    };
    let object = node_object(scope, node);
    if kind == "fragment" {
        install_parent_node(scope, object);
    }
    return_value.set(object.into());
}

/// Replaces the children of an element with a parsed HTML fragment.
fn set_inner_html(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let html = arguments.get(1).to_rust_string_lossy(scope);
    let observing = super::mutation::observing(scope);
    let before = if observing {
        session_children(node)
    } else {
        Vec::new()
    };
    match with_session_mut(|session| dom::set_inner_html(&mut session.document, node, &html)) {
        Some(Ok(())) => {
            if observing {
                let after = session_children(node);
                super::mutation::announce_child_list(scope, node, &after, &before, None, None);
            }
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}

fn element_get_attribute(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.this()) else {
        return;
    };
    let name = arguments.get(0).to_rust_string_lossy(scope);
    let value = with_session(|session| session.document.attribute(node, &name).map(str::to_owned));
    match value {
        Some(Some(value)) => {
            if let Some(value) = string(scope, &value) {
                return_value.set(value.into());
            }
        }
        Some(None) => return_value.set(v8::null(scope).into()),
        None => {}
    }
}
