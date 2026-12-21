  // The slot names of HTML are the null-namespace attributes only.
  interface SlotElement extends ShadowElement {
    querySelectorAll(selector: string): ArrayLike<SlotElement>;
    childNodes: ArrayLike<SlotElement>;
    dispatchEvent(event: unknown): unknown;
  }
  function plainAttribute(element: SlotElement, name: string): unknown {
    if (globalThis.__zipGetAttributeNS !== undefined) {
      return globalThis.__zipGetAttributeNS(element, '', name);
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
        var manualNodes = record.slotAssignment === 'manual' ? (MANUAL.get(slot) || []) : [];
        assigned.set(slot, manualNodes.slice());
        var nameValue = plainAttribute(slot, 'name');
        var slotName = nameValue === null ? '' : String(nameValue);
        if (byName.has(slotName) === false) {
          byName.set(slotName, slot);
        }

      }
      var children: ArrayLike<ShadowElement> = record.slotAssignment === 'manual' ? [] : record.host!.childNodes;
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
        var fallbackNow: ShadowElement[] = [];
        var currentChildren = current.childNodes;
        for (var c = 0; c < currentChildren.length; c++) {
          fallbackNow.push(currentChildren[c]!);
        }
        var oldFallback = FALLBACK.get(current);
        if (oldFallback === undefined) {
          oldFallback = [];
        }
        var changed = sameList(old, next) === false ||
                      sameList(oldFallback, fallbackNow) === false;
        FALLBACK.set(current, fallbackNow);
        for (var oldIndex = 0; oldIndex < old.length; oldIndex++) {
          if (NODE_SLOT.get(old[oldIndex]!) === current) {
            NODE_SLOT.delete(old[oldIndex]!);
          }
        }
        ASSIGNED.set(current, next);
        for (var nextIndex = 0; nextIndex < next.length; nextIndex++) {
          NODE_SLOT.set(next[nextIndex]!, current);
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

  // Schedules one assignment pass and its `slotchange` events as a microtask.
  function scheduleSlotChange(): void {
    if (SCHEDULED || ROOT_LIST.size === 0) {
      return;
    }
    SCHEDULED = true;
    Promise.resolve().then(function () {
      SCHEDULED = false;
      recompute();
      var changed = Array.from(CHANGED) as SlotElement[];
      CHANGED.clear();
      for (var index = 0; index < changed.length; index++) {
        var slot = changed[index]!;
        slot.dispatchEvent(new Event('slotchange', { bubbles: true }));
      }
    });
  }

  // A tree write calls this hook: a slot assignment may change.
  (globalThis as unknown as { __zipSlotMutation: unknown }).__zipSlotMutation = function () {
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
    configurable: true
  });

  (globalThis as unknown as { __zipShadowHost: unknown }).__zipShadowHost = function (node: unknown) {
    var record = rootRecord(node);
    return record === undefined ? null : record.host;
  };

  // The shadow root of a host, open or closed, for the post-connection walk.
  (globalThis as unknown as { __zipShadowRootOf: unknown }).__zipShadowRootOf = function (node: unknown) {
    var record = hostRecord(node);
    return record === undefined ? null : record.root;
  };

