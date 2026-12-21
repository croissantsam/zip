  var elementProto = Element.prototype;
  Object.defineProperty(elementProto, 'slot', {
    get: function (this: SlotElement) {
      var value = plainAttribute(this, 'slot');
      return value === null ? '' : String(value);
    },
    set: function (this: SlotElement, value: unknown) {
      if (typeof globalThis.__zipAttributeSet === 'function') {
        globalThis.__zipAttributeSet(this, 'slot', String(value));
      }
    },
    enumerable: true,
    configurable: true
  });
  Object.defineProperty(elementProto, 'assignedSlot', {
    get: function (this: SlotElement) {
      recompute();
      var slot = NODE_SLOT.get(this);
      return slot === undefined ? null : slot;
    },
    configurable: true
  });
  var textPrototypes = globalThis.__zipPrototypes as unknown as { text?: object } | undefined;
  if (textPrototypes && textPrototypes.text) {
    Object.defineProperty(textPrototypes.text, 'assignedSlot', {
      get: function (this: SlotElement) {
        recompute();
        var slot = NODE_SLOT.get(this);
        return slot === undefined ? null : slot;
      },
      configurable: true
    });
  }

  function slotAssignedNodes(slot: SlotElement, options: { flatten?: boolean } | null | undefined): ShadowElement[] {
    recompute();
    var list = ASSIGNED.get(slot) || [];
    if (list.length === 0 && options !== null && options !== undefined && options.flatten) {
      var fallback: ShadowElement[] = [];
      var children = slot.childNodes;
      for (var index = 0; index < children.length; index++) {
        var child = children[index]!;
        if (child.nodeType === 1 && child.localName === 'slot') {
          var nested: ShadowElement[] = slotAssignedNodes(child as SlotElement, options);
          for (var nestedIndex = 0; nestedIndex < nested.length; nestedIndex++) {
            fallback.push(nested[nestedIndex]!);
          }
        } else {
          fallback.push(child);
        }
      }
      return fallback;
    }
    return list.slice();
  }

  (Element.prototype as unknown as { assignedNodes?: unknown }).assignedNodes = function (this: SlotElement, options: { flatten?: boolean } | null | undefined): ShadowElement[] {
    if (this === null || typeof this !== 'object' || this.localName !== 'slot') {
      throw new TypeError('Illegal invocation');
    }
    return slotAssignedNodes(this, options);
  };
  (Element.prototype as unknown as { assignedElements?: unknown }).assignedElements = function (this: SlotElement, options: { flatten?: boolean } | null | undefined): ShadowElement[] {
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
    var nodes: ShadowElement[] = [];
    for (var index = 0; index < arguments.length; index++) {
      var node = arguments[index] as ShadowElement | null | undefined;
      if (node === null || node === undefined || typeof node !== 'object' || node.nodeType !== 1) {
        throw new TypeError('The assigned node must be an Element');
      }
      nodes.push(node);
    }
    MANUAL.set(this, nodes);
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

