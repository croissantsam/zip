import { host as zipHost } from 'zip:host';
import type { NodeRecord } from './types';
import { Element, DocumentFragment } from './constructors';
import { requireArguments, staticList, convertNodes, collectNodes, insertNodes } from './helpers';

export function installParentNode(): void {
  var parentNodeMethods = {
    querySelector: function (this: NodeRecord, selector: unknown) {
      requireArguments('querySelector', 1, arguments.length);
      var found = zipHost.__zipQuerySelector(this, String(selector));
      return found === undefined ? null : found;
    },
    querySelectorAll: function (this: NodeRecord, selector: unknown) {
      requireArguments('querySelectorAll', 1, arguments.length);
      return staticList(zipHost.__zipQueryAll(this, String(selector)) as NodeRecord[]);
    },
    append: function (this: NodeRecord) {
      insertNodes(this, convertNodes(this, arguments), null);
    },
    prepend: function (this: NodeRecord) {
      insertNodes(this, convertNodes(this, arguments), this.firstChild);
    },
    // "Replace all with node within this": every child goes, then the one node
    // lands, under one mutation record. The host removes the children at once,
    // so an observer sees one record and not one per child.
    replaceChildren: function (this: NodeRecord) {
      var nodes = convertNodes(this, arguments);
      var node: NodeRecord | null = null;
      if (nodes.length === 1) {
        node = nodes[0]!;
      } else if (nodes.length > 1) {
        node = collectNodes(this, nodes);
      }
      zipHost.__zipReplaceAll(this, node);
    },
  };
  (globalThis as unknown as { __zipParentNode: unknown }).__zipParentNode = parentNodeMethods;
  var PARENT_NODE_NAMES = [
    'querySelector',
    'querySelectorAll',
    'append',
    'prepend',
    'replaceChildren',
  ];
  for (var parentName = 0; parentName < PARENT_NODE_NAMES.length; parentName++) {
    Object.defineProperty(Element.prototype, PARENT_NODE_NAMES[parentName]!, {
      value: (parentNodeMethods as Record<string, unknown>)[PARENT_NODE_NAMES[parentName]!],
      writable: true,
      configurable: true,
    });
  }

  // A document fragment is a ParentNode too. Its object is built by the host,
  // which copies only the names of its own table, and a clone or a shadow root
  // never goes through that copy, so the whole set belongs on the prototype.
  PARENT_NODE_NAMES.forEach(function (name: string) {
    Object.defineProperty(DocumentFragment.prototype, name, {
      value: (parentNodeMethods as Record<string, unknown>)[name],
      writable: true,
      configurable: true,
    });
  });
}
