# Interfaces, namespaces and DOM mutation checks — zip-js invariants

[Back to zip-js/AGENTS.md](../AGENTS.md)

- `customElements` is the registry: `define` checks the name, refuses a name the
  standard reserves and refuses a second definition of one name, and
  `get`, `getName` and `whenDefined` read it back. An element does not upgrade
  yet: the factory of the bindings gives every element the prototype of its tag
  and `HTMLElement` is not constructible, so a defined element keeps the
  surface of its tag.
- The store keeps only an HTML or XML kind, so a document notes the content
  type its creator asked for (`__zipContentType`). Without it a `parsererror`
  document, whose element is in the XHTML namespace, would call itself XHTML.
- `HTMLElement`, `HTMLUnknownElement` and the per-tag interfaces exist, and
  `document.createElement` and `createElementNS` give a created element the
  prototype of its interface. An element the parser built keeps
  `Element.prototype`, so `instanceof` reads the namespace and the local name
  through `Symbol.hasInstance`: a parsed `input` is an `HTMLInputElement`, and
  a tag with no interface is an `HTMLUnknownElement`. A valid custom element
  name (lowercase, with a hyphen, not reserved) is an `HTMLElement`; any other
  unknown name is an `HTMLUnknownElement`.
- Each node interface prototype carries its own `Symbol.toStringTag`, so
  `Object.prototype.toString` names the interface of a node. `Element.prototype`
  answers it with a getter that reads the interface of the local name, because
  a parsed element keeps that prototype.
- `setAttribute` lowercases the name on an element in the HTML namespace, and
  `nodeName` returns the HTML-uppercased qualified name. A namespaced attribute
  keeps its case, and the `*NS` methods compare the local name exactly.
- A clone keeps the namespace URI and the prefix of its element and of each of
  its attributes.
- A rejected DOM mutation throws a `DOMException` with the name and legacy code
  that the DOM standard gives. A value that is not a node throws a `TypeError`.
- `appendChild`, `insertBefore` and `replaceChild` run the DOM pre-insertion
  validity checks in their standard order before any write, so the parent kind,
  the inclusive-ancestor rule and the reference-child rule win in that order.
  A doctype may go before the root element, as a standard document has it.
- `navigator.globalPrivacyControl` and `WorkerNavigator.globalPrivacyControl`
  are read-only booleans shared by every realm of the page. The invariants are
  in [`gpc.md`](gpc.md).
- `document.location` is an alias of `window.location`: the Rust accessor reads
  and writes the realm global's `location`, and a frame document gets a direct
  getter and setter on the frame window when it is built. `document.location =
  url` therefore navigates the frame like `window.location = url`.
