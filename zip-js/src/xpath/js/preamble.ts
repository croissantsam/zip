// XPath 1.0 over the DOM bindings, and the `XPathResult` object.
//
// The surface is the one `document.evaluate` needs: location paths with the
// child, attribute, self, parent, ancestor, descendant, following, preceding
// and sibling axes, name and node-type tests, positional predicates, unions,
// the `=` comparison of node-sets, and the core functions. Namespaces resolve
// to no prefixed name yet: a test compares the local name.
//
// A node-set is kept in document order after every step, because a predicate
// reads `position()` and `last()`. Nodes of different trees have no order in
// XPath, so the trees take the order in which the walk met them.

(function () {
  'use strict';

  if ((globalThis as unknown as { __zipXPathInstalled: boolean }).__zipXPathInstalled === true) {
    return;
  }
  (globalThis as unknown as { __zipXPathInstalled: boolean }).__zipXPathInstalled = true;

  var TYPES = {
    ANY_TYPE: 0,
    NUMBER_TYPE: 1,
    STRING_TYPE: 2,
    BOOLEAN_TYPE: 3,
    UNORDERED_NODE_ITERATOR_TYPE: 4,
    ORDERED_NODE_ITERATOR_TYPE: 5,
    UNORDERED_NODE_SNAPSHOT_TYPE: 6,
    ORDERED_NODE_SNAPSHOT_TYPE: 7,
    ANY_UNORDERED_NODE_TYPE: 8,
    FIRST_ORDERED_NODE_TYPE: 9
  };

  function typeError(message) {
    return new TypeError(message);
  }

