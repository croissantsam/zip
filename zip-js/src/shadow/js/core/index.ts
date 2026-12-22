import { host as zipHost } from 'zip:host';
import { windowState } from '../../../shared/window-state';
import type { ShadowElement, ShadowInit } from './state';
import {
  OPEN,
  CLOSED,
  HOSTS,
  ROOTS,
  rootRecord,
  hostRecord,
  ROOT_LIST,
  ASSIGNED,
  NODE_SLOT,
  OBSERVED,
  CHANGED,
  FALLBACK,
  MANUAL,
  MANUAL_SLOTS,
  KNOWN_SLOTS,
  ShadowRoot,
  recordOf,
} from './state';
import {
  templateLower,
  getHTMLOptions,
  serializeShadowTemplate,
  rootIncluded,
  serializeShadowChildren,
} from './template';

(function () {
  'use strict';

  if ((zipHost.__zipShadowClasses as unknown as boolean) === true) {
    return;
  }
  (zipHost as unknown as { __zipShadowClasses: boolean }).__zipShadowClasses = true;

  var SCHEDULED = false;

  function attachShadowHere(
    host: ShadowElement,
    init: ShadowInit | null | undefined,
  ): ShadowElement {
    if (!host || host.nodeType !== 1) {
      throw new TypeError('Illegal invocation');
    }
    if (host.namespaceURI !== 'http://www.w3.org/1999/xhtml') {
      throw new DOMException('This element does not support attachShadow', 'NotSupportedError');
    }
    var mode = init === null || init === undefined ? undefined : init.mode;
    if (mode !== OPEN && mode !== CLOSED) {
      throw new TypeError("The mode must be 'open' or 'closed'");
    }
    var hostName = typeof host.localName === 'string' ? host.localName : '';
    var customHost = hostName.indexOf('-') !== -1;
    var allowedHosts: Record<string, boolean> = {
      article: true,
      aside: true,
      blockquote: true,
      body: true,
      div: true,
      footer: true,
      h1: true,
      h2: true,
      h3: true,
      h4: true,
      h5: true,
      h6: true,
      header: true,
      main: true,
      nav: true,
      p: true,
      section: true,
      span: true,
    };
    // A custom element definition, autonomous or a customized built-in, can
    // disable shadow; read it before the local name rules.
    if (
      typeof zipHost.__zipCustomElementShadowDisabled === 'function' &&
      zipHost.__zipCustomElementShadowDisabled(host) === true
    ) {
      throw new DOMException('This element does not support attachShadow', 'NotSupportedError');
    }
    if (!customHost && allowedHosts[hostName] !== true) {
      throw new DOMException('This element does not support attachShadow', 'NotSupportedError');
    }
    if (customHost) {
      var features = null;
      try {
        features =
          (host as unknown as { constructor?: { disabledFeatures?: ArrayLike<unknown> | null } })
            .constructor?.disabledFeatures ?? null;
      } catch (error) {
        features = null;
      }
      if (features !== null && features !== undefined && typeof features.length === 'number') {
        for (var featureIndex = 0; featureIndex < features.length; featureIndex++) {
          if (features[featureIndex] === 'shadow') {
            throw new DOMException(
              'This element does not support attachShadow',
              'NotSupportedError',
            );
          }
        }
      }
      // An element that upgrades late keeps the definition in the registry;
      // the class getter is not on the constructor until the upgrade runs.
      if (
        typeof zipHost.__zipCustomElementShadowDisabled === 'function' &&
        zipHost.__zipCustomElementShadowDisabled(host) === true
      ) {
        throw new DOMException('This element does not support attachShadow', 'NotSupportedError');
      }
    }
    var owner = host.ownerDocument;
    if (owner === null || owner === undefined) {
      throw new DOMException('The element has no document', 'NotSupportedError');
    }
    var existing = hostRecord(host);
    if (existing !== undefined) {
      if (existing.declarative !== true || existing.mode !== mode) {
        throw new DOMException('The element already hosts a shadow tree', 'NotSupportedError');
      }
      existing.declarative = false;
      var existingRoot = existing.root!;
      var existingRecord = rootRecord(existingRoot);
      if (existingRecord !== undefined) existingRecord.declarative = false;
      while (existingRoot.firstChild !== null) {
        existingRoot.removeChild(existingRoot.firstChild);
      }
      return existingRoot;
    }
    var clonable = init !== null && init !== undefined && init.clonable === true;
    var delegatesFocus = init !== null && init !== undefined && init.delegatesFocus === true;
    var serializable = init !== null && init !== undefined && init.serializable === true;
    var requestedAssignment = init !== null && init !== undefined ? init.slotAssignment : undefined;
    if (
      requestedAssignment !== undefined &&
      requestedAssignment !== null &&
      requestedAssignment !== 'manual' &&
      requestedAssignment !== 'named'
    ) {
      throw new TypeError("The slotAssignment must be 'manual' or 'named'");
    }
    var slotAssignment = requestedAssignment === 'manual' ? 'manual' : 'named';
    var root = owner.createDocumentFragment() as unknown as ShadowElement;
    Object.setPrototypeOf(root, ShadowRoot.prototype);
    root.__zipShadowRoot = true;
    if (
      init !== undefined &&
      init !== null &&
      init!.customElementRegistry !== undefined &&
      init!.customElementRegistry !== null &&
      typeof zipHost.__zipCustomElementShadowRoot === 'function'
    ) {
      zipHost.__zipCustomElementShadowRoot(root, init!.customElementRegistry);
    }
    var rootRecordValue = {
      host: host,
      mode: mode,
      clonable: clonable,
      delegatesFocus: delegatesFocus,
      serializable: serializable,
      slotAssignment: slotAssignment,
    };
    ROOTS.set(root, rootRecordValue);
    Object.defineProperty(root, '__zipShadowRecord', {
      value: rootRecordValue,
      configurable: true,
    });
    var hostRecordValue = {
      root: root,
      mode: mode,
      clonable: clonable,
      delegatesFocus: delegatesFocus,
      serializable: serializable,
      slotAssignment: slotAssignment,
    };
    HOSTS.set(host, hostRecordValue);
    Object.defineProperty(host, '__zipHostShadowRecord', {
      value: hostRecordValue,
      configurable: true,
    });
    ROOT_LIST.add(root);
    if (typeof zipHost.__zipMarkShadowRoot === 'function') {
      zipHost.__zipMarkShadowRoot();
    }
    scheduleSlotChange();
    return root;
  }

  windowState(globalThis)['attachShadowHere'] = attachShadowHere;

  // `Element.attachShadow` and `Element.shadowRoot`.
  var proto = Element.prototype;
  if (Object.prototype.hasOwnProperty.call(proto, 'attachShadow') === false) {
    Object.defineProperty(proto, 'attachShadow', {
      value: function attachShadow(this: ShadowElement, init: ShadowInit | null | undefined) {
        if (!this || this.nodeType !== 1) {
          throw new TypeError('Illegal invocation');
        }
        var owner = this.ownerDocument;
        if (
          owner !== null &&
          owner !== undefined &&
          typeof zipHost.__zipRealmGlobalOfDocument === 'function'
        ) {
          var ownerRealm = zipHost.__zipRealmGlobalOfDocument(owner) as unknown as object | null;
          var ownerAttach = windowState(ownerRealm)['attachShadowHere'] as
            | ((element: unknown, init: unknown) => unknown)
            | undefined;
          if (
            ownerRealm !== null &&
            ownerRealm !== undefined &&
            ownerRealm !== globalThis &&
            typeof ownerAttach === 'function'
          ) {
            return ownerAttach(this, init);
          }
        }
        return attachShadowHere(this, init);
      },
      writable: true,
      enumerable: true,
      configurable: true,
    });
    Object.defineProperty(proto, 'shadowRoot', {
      get: function (this: ShadowElement) {
        if (!this || this.nodeType !== 1) {
          return null;
        }
        var record = hostRecord(this);
        return record === undefined || record.mode !== OPEN ? null : record.root;
      },
      enumerable: true,
      configurable: true,
    });
  }

  // A declarative shadow root: a `<template shadowrootmode>` in inserted markup
  // becomes the shadow root of its parent element, and the template leaves the
  // tree. A root inside the new shadow tree is attached too, because the walk
  // continues over the moved children.
  function attachDeclarativeChildren(parent: ShadowElement): void {
    var children = parent.childNodes;
    // Attaching a root removes its template, so walk a snapshot of the list.
    var list: ShadowElement[] = [];
    for (var at = 0; at < children.length; at++) list.push(children[at]!);
    for (var index = 0; index < list.length; index++) {
      attachDeclarativeIn(list[index]!);
    }
  }

  function attachDeclarativeIn(node: ShadowElement | null | undefined, skipHost?: boolean): void {
    if (node === null || typeof node !== 'object') {
      return;
    }
    var el = node as ShadowElement;
    if (skipHost !== true && el.nodeType === 1 && el.localName === 'template') {
      var mode = el.getAttribute('shadowrootmode');
      var host = el.parentNode;
      if (
        (mode === OPEN || mode === CLOSED) &&
        host !== null &&
        host !== undefined &&
        host.nodeType === 1
      ) {
        if (hostRecord(host) !== undefined) {
          return;
        }
        var init: {
          mode: unknown;
          delegatesFocus?: boolean;
          clonable?: boolean;
          serializable?: boolean;
          slotAssignment?: string;
        } = { mode: mode };
        if (el.hasAttribute('shadowrootdelegatesfocus')) init.delegatesFocus = true;
        if (el.hasAttribute('shadowrootclonable')) init.clonable = true;
        if (el.hasAttribute('shadowrootserializable')) init.serializable = true;
        var assignment = el.getAttribute('shadowrootslotassignment');
        if (assignment !== null && templateLower(assignment) === 'manual') {
          init.slotAssignment = 'manual';
        }
        var root: ShadowElement | null = null;
        try {
          root = host.attachShadow(init as unknown);
        } catch (error) {
          root = null;
        }
        if (root === null) {
          return;
        }
        if (
          el.hasAttribute('shadowrootcustomelementregistry') &&
          typeof zipHost.__zipCustomElementShadowRoot === 'function'
        ) {
          zipHost.__zipCustomElementShadowRoot(root, null);
        }
        var created = hostRecord(host);
        if (created !== undefined) {
          created.declarative = true;
          created.availableToInternals = true;
        }
        var createdRoot = rootRecord(root);
        if (createdRoot !== undefined) {
          createdRoot.declarative = true;
          createdRoot.availableToInternals = true;
        }
        if (el.content !== null && el.content !== undefined) {
          root.appendChild(el.content);
        }
        if (typeof zipHost.__zipAdoptTree === 'function') {
          zipHost.__zipAdoptTree(root);
        }
        el.__zipDeclarativeRoot = root;
        el.__zipDeclarativeHost = host;
        host.removeChild(el);
        attachDeclarativeChildren(root);
        return;
      }
    }
    attachDeclarativeChildren(el);
    if (
      el.nodeType === 1 &&
      el.localName === 'template' &&
      el.content !== null &&
      el.content !== undefined
    ) {
      attachDeclarativeChildren(el.content);
    }
  }

  (
    zipHost as unknown as { __zipAttachDeclarativeShadowRoots: unknown }
  ).__zipAttachDeclarativeShadowRoots = function (nodes: ArrayLike<ShadowElement>) {
    for (var index = 0; index < nodes.length; index++) {
      attachDeclarativeIn(nodes[index]);
    }
  };

  // The slot names of HTML are the null-namespace attributes only.
  interface SlotElement extends ShadowElement {
    querySelectorAll(selector: string): ArrayLike<SlotElement>;
    childNodes: ArrayLike<SlotElement>;
    dispatchEvent(event: unknown): unknown;
  }
  function plainAttribute(element: SlotElement, name: string): unknown {
    if (zipHost.__zipGetAttributeNS !== undefined) {
      return zipHost.__zipGetAttributeNS(element, '', name);
    }
    return element.getAttribute(name);
  }

  // Finds the first slot with `name` in tree order below `root`.
  function firstNamedSlot(root: SlotElement, name: string): SlotElement | null {
    var slots = root.querySelectorAll('slot');
    for (var index = 0; index < slots.length; index++) {
      var value = plainAttribute(slots[index]!, 'name');
      if ((value === null ? '' : String(value)) === name) {
        return slots[index]!;
      }
    }
    return null;
  }

  // Runs the assign slottables algorithm for every shadow root of the realm.
  // A slot whose assigned node list changed is noted for one `slotchange`.
  function sameList(first: readonly unknown[], second: readonly unknown[]): boolean {
    if (first.length !== second.length) {
      return false;
    }
    for (var index = 0; index < first.length; index++) {
      if (first[index] !== second[index]) {
        return false;
      }
    }
    return true;
  }

  function recompute(): void {
    var present = new Set<SlotElement>();
    ROOT_LIST.forEach(function (root: SlotElement) {
      var record = rootRecord(root);
      if (record === undefined) {
        ROOT_LIST.delete(root);
        return;
      }
      var slots = root.querySelectorAll('slot');
      var assigned = new Map<SlotElement, SlotElement[]>();
      var byName = new Map<string, SlotElement>();
      for (var index = 0; index < slots.length; index++) {
        var slot = slots[index]!;
        present.add(slot);
        KNOWN_SLOTS.add(slot);
        var manualNodes = record.slotAssignment === 'manual' ? MANUAL.get(slot) || [] : [];
        assigned.set(slot, manualNodes.slice());
        var nameValue = plainAttribute(slot, 'name');
        var slotName = nameValue === null ? '' : String(nameValue);
        if (byName.has(slotName) === false) {
          byName.set(slotName, slot);
        }
      }
      var children: ArrayLike<ShadowElement> =
        record.slotAssignment === 'manual' ? [] : record.host!.childNodes;
      for (var childIndex = 0; childIndex < children.length; childIndex++) {
        var child = children[childIndex]!;
        var wanted = null;
        if (child.nodeType === 1) {
          var value = plainAttribute(child, 'slot');
          wanted = value === null ? '' : String(value);
        } else if (child.nodeType === 3) {
          wanted = '';
        }
        if (wanted === null) {
          continue;
        }
        var target = byName.get(wanted);
        if (target !== undefined) {
          assigned.get(target)!.push(child);
        }
      }
      for (var slotIndex = 0; slotIndex < slots.length; slotIndex++) {
        var current = slots[slotIndex]!;
        var next = assigned.get(current) || [];
        var old = ASSIGNED.get(current);
        if (old === undefined) {
          old = [];
        }
        // A fallback change is not a slotchange: only the assigned nodes
        // count. A manual slot keeps its raw list for the change check, so a
        // node that belongs to another host still signals the change. A node
        // that moves into or out of the host changes the observed list.
        var visibleNext: ShadowElement[] = [];
        for (var nextIndex = 0; nextIndex < next.length; nextIndex++) {
          var assignedNode = next[nextIndex]!;
          var validSlottable =
            record.slotAssignment === 'manual' ? assignedNode.parentNode === record.host : true;
          if (validSlottable) {
            visibleNext.push(assignedNode);
          }
        }
        var previousVisible = OBSERVED.get(current);
        if (previousVisible === undefined) {
          previousVisible = [];
        }
        // A fallback child change signals the slot when it has no assigned
        // nodes. The first pass only records the fallback, so creating a slot
        // with fallback markup does not fire an event.
        var fallbackNow: ShadowElement[] = [];
        var currentChildren = current.childNodes;
        for (var childIndex = 0; childIndex < currentChildren.length; childIndex++) {
          fallbackNow.push(currentChildren[childIndex]!);
        }
        var previousFallback = FALLBACK.get(current);
        var fallbackChanged =
          previousFallback !== undefined &&
          sameList(previousFallback, fallbackNow) === false &&
          visibleNext.length === 0;
        FALLBACK.set(current, fallbackNow);
        var changed =
          sameList(old, next) === false ||
          sameList(previousVisible, visibleNext) === false ||
          fallbackChanged;
        OBSERVED.set(current, visibleNext);
        for (var oldIndex = 0; oldIndex < old.length; oldIndex++) {
          if (NODE_SLOT.get(old[oldIndex]!) === current) {
            NODE_SLOT.delete(old[oldIndex]!);
          }
        }
        ASSIGNED.set(current, next);
        for (var visibleIndex = 0; visibleIndex < visibleNext.length; visibleIndex++) {
          NODE_SLOT.set(visibleNext[visibleIndex]!, current);
        }
        if (changed) {
          CHANGED.add(current);
        }
      }
    });
    Array.from(KNOWN_SLOTS as Set<SlotElement>).forEach(function (slot: SlotElement) {
      if (present.has(slot)) {
        return;
      }
      KNOWN_SLOTS.delete(slot);
      var old = ASSIGNED.get(slot);
      if (old === undefined) {
        return;
      }
      for (var index = 0; index < old.length; index++) {
        if (NODE_SLOT.get(old[index]!) === slot) {
          NODE_SLOT.delete(old[index]!);
        }
      }
      if (old.length > 0) {
        CHANGED.add(slot);
      }
      ASSIGNED.set(slot, []);
    });
  }

  // Takes the slots that need a `slotchange` in this microtask, in tree order.
  // The mutation observer microtask calls this before it runs the observers,
  // so a change made by an observer waits for the next microtask.
  function takeSlotChanges(): SlotElement[] {
    SCHEDULED = false;
    recompute();
    var changed = Array.from(CHANGED) as SlotElement[];
    CHANGED.clear();
    return changed;
  }

  function deliverSlotChanges(changed: ArrayLike<SlotElement> | null | undefined): void {
    if (changed === null || changed === undefined) {
      return;
    }
    for (var index = 0; index < changed.length; index++) {
      var slot = changed[index]!;
      slot.dispatchEvent(new Event('slotchange', { bubbles: true }));
    }
  }

  (zipHost as unknown as { __zipTakeSlotChanges: unknown }).__zipTakeSlotChanges = takeSlotChanges;
  (zipHost as unknown as { __zipFireSlotChanges: unknown }).__zipFireSlotChanges =
    deliverSlotChanges;

  // Schedules one assignment pass and its `slotchange` events in the shared
  // mutation observer microtask, so the observers run before the events.
  function scheduleSlotChange(): void {
    if (SCHEDULED || ROOT_LIST.size === 0) {
      return;
    }
    SCHEDULED = true;
    if (typeof zipHost.__zipQueueMutationMicrotask === 'function') {
      zipHost.__zipQueueMutationMicrotask();
      return;
    }
    void Promise.resolve().then(function () {
      deliverSlotChanges(takeSlotChanges());
    });
  }

  // A tree write calls this hook: a slot assignment may change. The pass runs
  // at once so that a later write sees the assigned nodes of the earlier one,
  // and the events themselves wait for the mutation observer microtask.
  (zipHost as unknown as { __zipSlotMutation: unknown }).__zipSlotMutation = function () {
    recompute();
    scheduleSlotChange();
  };

  Object.defineProperty(Node.prototype, 'isConnected', {
    get: function (this: ShadowElement) {
      var node: ShadowElement | null | undefined = this;
      for (;;) {
        if (node === null || node === undefined) {
          return false;
        }
        var record = rootRecord(node);
        if (record !== undefined) {
          node = record.host;
          continue;
        }
        var parent: ShadowElement | null | undefined = node.parentNode;
        if (parent === null || parent === undefined) {
          return node.nodeType === 9;
        }
        node = parent;
      }
    },
    configurable: true,
  });

  (zipHost as unknown as { __zipShadowHost: unknown }).__zipShadowHost = function (node: unknown) {
    var record = rootRecord(node);
    return record === undefined ? null : record.host;
  };

  // The shadow root of a host, open or closed, for the post-connection walk.
  (zipHost as unknown as { __zipShadowRootOf: unknown }).__zipShadowRootOf = function (
    node: unknown,
  ) {
    var record = hostRecord(node);
    return record === undefined ? null : record.root;
  };

  // Cloning a host whose shadow root is clonable gives the copy a shadow root
  // with a deep copy of the tree, as `clone a node` of the standard says.
  function cloneShadows(original: unknown, copy: unknown): void {
    var record = hostRecord(original);
    var copyEl = copy as ShadowElement;
    if (record !== undefined && record.clonable === true && hostRecord(copy) === undefined) {
      var root = copyEl.attachShadow({
        mode: record.mode,
        clonable: true,
        delegatesFocus: record.delegatesFocus === true,
        serializable: record.serializable === true,
        slotAssignment: record.slotAssignment === 'manual' ? 'manual' : 'named',
      });
      var children = record.root!.childNodes;
      for (var index = 0; index < children.length; index++) {
        root.appendChild(children[index]!.cloneNode(true));
      }
    }
    if (
      original === null ||
      typeof original !== 'object' ||
      copy === null ||
      typeof copy !== 'object'
    ) {
      return;
    }
    var originalEl = original as ShadowElement;
    if (
      originalEl.nodeType === 1 &&
      originalEl.localName === 'template' &&
      originalEl.namespaceURI === 'http://www.w3.org/1999/xhtml'
    ) {
      if (originalEl.content && copyEl.content) {
        cloneShadows(originalEl.content, copyEl.content);
      }
      return;
    }
    var originalChildren = originalEl.childNodes;
    var copyChildren = copyEl.childNodes;
    if (originalChildren === undefined || copyChildren === undefined) {
      return;
    }
    var count = Math.min(originalChildren.length, copyChildren.length);
    for (var child = 0; child < count; child++) {
      cloneShadows(originalChildren[child], copyChildren[child]);
    }
  }

  (zipHost as unknown as { __zipCloneShadow: unknown }).__zipCloneShadow = function (
    original: unknown,
    copy: unknown,
  ) {
    cloneShadows(original, copy);
  };

  var elementProto = Element.prototype;
  Object.defineProperty(elementProto, 'slot', {
    get: function (this: SlotElement) {
      var value = plainAttribute(this, 'slot');
      return value === null ? '' : String(value);
    },
    set: function (this: SlotElement, value: unknown) {
      if (typeof zipHost.__zipAttributeSet === 'function') {
        zipHost.__zipAttributeSet(this, 'slot', String(value));
      }
    },
    enumerable: true,
    configurable: true,
  });
  // The root of a node: the topmost ancestor, which is a shadow root when the
  // node is in a shadow tree and a document otherwise.
  function treeRootOf(node: ShadowElement): ShadowElement {
    var current = node;
    for (;;) {
      if (rootRecord(current) !== undefined) {
        return current;
      }
      var parent = current.parentNode;
      if (parent === null || parent === undefined) {
        return current;
      }
      current = parent;
    }
  }

  // The slot a node is assigned to, hidden when the slot sits in a closed
  // shadow tree that is not the node's own root.
  function visibleAssignedSlot(node: SlotElement): SlotElement | null {
    recompute();
    var slot = NODE_SLOT.get(node);
    if (slot === undefined) {
      return null;
    }
    var slotRoot = treeRootOf(slot);
    var slotRecord = rootRecord(slotRoot);
    if (slotRecord !== undefined && slotRecord.mode === CLOSED && treeRootOf(node) !== slotRoot) {
      return null;
    }
    return slot;
  }

  Object.defineProperty(elementProto, 'assignedSlot', {
    get: function (this: SlotElement) {
      return visibleAssignedSlot(this);
    },
    configurable: true,
  });
  // The event path reads the assigned slot through this hook, which sees a
  // slot in a closed shadow tree too.
  (zipHost as unknown as { __zipAssignedSlotInternal: unknown }).__zipAssignedSlotInternal =
    function (node: SlotElement) {
      recompute();
      var slot = NODE_SLOT.get(node);
      return slot === undefined ? null : slot;
    };
  var textPrototypes = zipHost.__zipPrototypes as unknown as { text?: object } | undefined;
  if (textPrototypes && textPrototypes.text) {
    Object.defineProperty(textPrototypes.text, 'assignedSlot', {
      get: function (this: SlotElement) {
        return visibleAssignedSlot(this);
      },
      configurable: true,
    });
  }

  // The assigned nodes of a slot that a page can observe. A manual slot shows
  // only the assigned nodes that are light children of its host; a node of
  // another host stays in the raw list for slotchange only.
  function observableAssignedNodes(slot: SlotElement): ShadowElement[] {
    var root = treeRootOf(slot);
    var record = rootRecord(root);
    if (record === undefined) {
      return [];
    }
    var list = ASSIGNED.get(slot) || [];
    if (record.slotAssignment === 'manual') {
      var host = record.host;
      var visible: ShadowElement[] = [];
      for (var index = 0; index < list.length; index++) {
        if (list[index]!.parentNode === host) {
          visible.push(list[index]!);
        }
      }
      return visible;
    }
    return list.slice();
  }

  function slotAssignedNodes(
    slot: SlotElement,
    options: { flatten?: boolean } | null | undefined,
  ): ShadowElement[] {
    recompute();
    var flatten = options !== null && options !== undefined && options.flatten === true;
    // A slot outside every shadow tree has no slottables and no fallback: the
    // fallback content only exists for a slot inside a shadow root.
    if (rootRecord(treeRootOf(slot)) === undefined) {
      return [];
    }
    var list = observableAssignedNodes(slot);
    if (flatten === false) {
      return list;
    }
    // Flattening follows the slottables of the slot: its assigned nodes, or
    // its fallback children when none are assigned. A slottable that is a slot
    // in a shadow tree is replaced by its own flattened slottables; a slot in
    // a document tree stays as itself.
    var source: ArrayLike<ShadowElement> = list.length > 0 ? list : slot.childNodes;
    var result: ShadowElement[] = [];
    for (var index = 0; index < source.length; index++) {
      var child = source[index]!;
      if (
        child.nodeType === 1 &&
        child.localName === 'slot' &&
        rootRecord(treeRootOf(child)) !== undefined
      ) {
        var nested: ShadowElement[] = slotAssignedNodes(child as SlotElement, options);
        for (var nestedIndex = 0; nestedIndex < nested.length; nestedIndex++) {
          result.push(nested[nestedIndex]!);
        }
      } else {
        result.push(child);
      }
    }
    return result;
  }

  (Element.prototype as unknown as { assignedNodes?: unknown }).assignedNodes = function (
    this: SlotElement,
    options: { flatten?: boolean } | null | undefined,
  ): ShadowElement[] {
    if (this === null || typeof this !== 'object' || this.localName !== 'slot') {
      throw new TypeError('Illegal invocation');
    }
    return slotAssignedNodes(this, options);
  };
  (Element.prototype as unknown as { assignedElements?: unknown }).assignedElements = function (
    this: SlotElement,
    options: { flatten?: boolean } | null | undefined,
  ): ShadowElement[] {
    if (this === null || typeof this !== 'object' || this.localName !== 'slot') {
      throw new TypeError('Illegal invocation');
    }
    return slotAssignedNodes(this, options).filter(function (node: ShadowElement) {
      return node.nodeType === 1;
    });
  };
  (Element.prototype as unknown as { assign?: unknown }).assign = function (this: SlotElement) {
    if (this === null || typeof this !== 'object' || this.localName !== 'slot') {
      throw new TypeError('Illegal invocation');
    }
    var slot = this;
    var nodes: ShadowElement[] = [];
    for (var index = 0; index < arguments.length; index++) {
      var node = arguments[index] as ShadowElement | null | undefined;
      if (
        node === null ||
        node === undefined ||
        typeof node !== 'object' ||
        (node.nodeType !== 1 && node.nodeType !== 3)
      ) {
        throw new TypeError('The assigned node must be an Element or a Text');
      }
      if (nodes.indexOf(node) === -1) {
        nodes.push(node);
      }
    }
    // A slottable belongs to one slot at a time: take each node away from the
    // slot it was assigned to before, in any shadow root or detached slot.
    MANUAL_SLOTS.forEach(function (other: SlotElement) {
      if (other === slot) {
        return;
      }
      var list = MANUAL.get(other);
      if (list === undefined) {
        return;
      }
      var kept: ShadowElement[] = [];
      for (var item = 0; item < list.length; item++) {
        if (nodes.indexOf(list[item]!) === -1) {
          kept.push(list[item]!);
        }
      }
      if (kept.length !== list.length) {
        MANUAL.set(other, kept);
      }
    });
    MANUAL.set(slot, nodes);
    MANUAL_SLOTS.add(slot);
    recompute();
    scheduleSlotChange();
  };

  ShadowRoot.prototype.getElementById = function (this: ShadowElement, id: unknown) {
    recordOf(this);
    var wanted = String(id);
    if (wanted === '') {
      return null;
    }
    var all = this.querySelectorAll('*');
    for (var index = 0; index < all.length; index++) {
      var item = all[index]!;
      if (item.getAttribute('id') === wanted) {
        return item;
      }
    }
    return null;
  };

  // HTMLTemplateElement's declarative shadow root attributes. A parsed element
  // keeps `Element.prototype`, so the accessors also sit there and answer only
  // for a template in the HTML namespace.
  if (Object.prototype.hasOwnProperty.call(Element.prototype, 'getHTML') === false) {
    Object.defineProperty(Element.prototype, 'getHTML', {
      value: function getHTML(this: ShadowElement, options: unknown) {
        if (!this || this.nodeType !== 1) {
          throw new TypeError('Illegal invocation');
        }
        var view = getHTMLOptions(options);
        var record = hostRecord(this);
        var prefix = rootIncluded(record, view) ? serializeShadowTemplate(record!.root!, view) : '';
        return prefix + serializeShadowChildren(this, view);
      },
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }
  Object.defineProperty(ShadowRoot.prototype, 'getHTML', {
    value: function getHTML(this: ShadowElement, options: unknown) {
      recordOf(this);
      var view = getHTMLOptions(options);
      return serializeShadowChildren(this, view);
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });

  var INTERNALS = new WeakMap();

  function ElementInternals() {
    throw new TypeError('Illegal constructor');
  }
  Object.defineProperty(ElementInternals.prototype, Symbol.toStringTag, {
    value: 'ElementInternals',
    configurable: true,
  });
  Object.defineProperty(ElementInternals.prototype, 'shadowRoot', {
    get: function () {
      var host = this.__zipInternalsHost;
      if (host === undefined) return null;
      var record = hostRecord(host);
      if (record === undefined || record.availableToInternals !== true) return null;
      return record.root;
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(ElementInternals.prototype, 'form', {
    get: function () {
      var host = this.__zipInternalsHost;
      if (host === undefined) return null;
      if (typeof zipHost.__zipFormOwnerFor === 'function') {
        return zipHost.__zipFormOwnerFor(host);
      }
      return null;
    },
    enumerable: true,
    configurable: true,
  });
  ElementInternals.prototype.setFormValue = function () {};
  ElementInternals.prototype.setValidity = function () {};

  if (Object.prototype.hasOwnProperty.call(Element.prototype, 'attachInternals') === false) {
    Object.defineProperty(Element.prototype, 'attachInternals', {
      value: function attachInternals() {
        if (!this || this.nodeType !== 1) {
          throw new TypeError('Illegal invocation');
        }
        var name = typeof this.localName === 'string' ? this.localName : '';
        if (name.indexOf('-') === -1) {
          throw new DOMException(
            'This element does not support attachInternals',
            'NotSupportedError',
          );
        }
        if (INTERNALS.has(this)) {
          throw new DOMException('This element already has element internals', 'NotSupportedError');
        }
        var internals = Object.create(ElementInternals.prototype);
        Object.defineProperty(internals, '__zipInternalsHost', {
          value: this,
          configurable: true,
        });
        INTERNALS.set(this, internals);
        return internals;
      },
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }

  (globalThis as unknown as { ShadowRoot: unknown }).ShadowRoot = ShadowRoot;
  (globalThis as unknown as { ElementInternals: unknown }).ElementInternals = ElementInternals;
})();
