  var elementProto = Element.prototype;
  Object.defineProperty(elementProto, 'slot', {
    get: function () {
      var value = plainAttribute(this, 'slot');
      return value === null ? '' : String(value);
    },
    set: function (value) {
      if (typeof globalThis.__zipAttributeSet === 'function') {
        globalThis.__zipAttributeSet(this, 'slot', String(value));
      }
    },
    enumerable: true,
    configurable: true
  });
  Object.defineProperty(elementProto, 'assignedSlot', {
    get: function () {
      recompute();
      var slot = NODE_SLOT.get(this);
      return slot === undefined ? null : slot;
    },
    configurable: true
  });
  var textPrototypes = globalThis.__zipPrototypes as unknown as { text?: object } | undefined;
  if (textPrototypes && textPrototypes.text) {
    Object.defineProperty(textPrototypes.text, 'assignedSlot', {
      get: function () {
        recompute();
        var slot = NODE_SLOT.get(this);
        return slot === undefined ? null : slot;
      },
      configurable: true
    });
  }

  function slotAssignedNodes(slot, options) {
    recompute();
    var list = ASSIGNED.get(slot) || [];
    if (list.length === 0 && options !== null && options !== undefined && options.flatten) {
      var fallback = [];
      var children = slot.childNodes;
      for (var index = 0; index < children.length; index++) {
        var child = children[index];
        if (child.nodeType === 1 && child.localName === 'slot') {
          var nested = slotAssignedNodes(child, options);
          for (var nestedIndex = 0; nestedIndex < nested.length; nestedIndex++) {
            fallback.push(nested[nestedIndex]);
          }
        } else {
          fallback.push(child);
        }
      }
      return fallback;
    }
    return list.slice();
  }

  (Element.prototype as unknown as Record<string, unknown>).assignedNodes = function (options) {
    if (this === null || typeof this !== 'object' || this.localName !== 'slot') {
      throw new TypeError('Illegal invocation');
    }
    return slotAssignedNodes(this, options);
  };
  (Element.prototype as unknown as Record<string, unknown>).assignedElements = function (options) {
    if (this === null || typeof this !== 'object' || this.localName !== 'slot') {
      throw new TypeError('Illegal invocation');
    }
    return slotAssignedNodes(this, options).filter(function (node) {
      return node.nodeType === 1;
    });
  };
  (Element.prototype as unknown as Record<string, unknown>).assign = function () {
    if (this === null || typeof this !== 'object' || this.localName !== 'slot') {
      throw new TypeError('Illegal invocation');
    }
    var nodes = [];
    for (var index = 0; index < arguments.length; index++) {
      var node = arguments[index];
      if (node === null || typeof node !== 'object' || node.nodeType !== 1) {
        throw new TypeError('The assigned node must be an Element');
      }
      nodes.push(node);
    }
    MANUAL.set(this, nodes);
    recompute();
    scheduleSlotChange();
  };

  ShadowRoot.prototype.getElementById = function (id) {
    recordOf(this);
    var wanted = String(id);
    if (wanted === '') {
      return null;
    }
    var all = this.querySelectorAll('*');
    for (var index = 0; index < all.length; index++) {
      if (all[index].getAttribute('id') === wanted) {
        return all[index];
      }
    }
    return null;
  };

