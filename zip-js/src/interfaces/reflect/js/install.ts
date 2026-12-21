  var NAMES: Record<string, boolean> = Object.create(null);
  for (var tagName in TABLE) {
    var entries = TABLE[tagName]!;
    for (var key in entries) {
      NAMES[key] = true;
    }
  }

  function installAccessor(prototype: object, name: string): void {
    var old = Object.getOwnPropertyDescriptor(prototype, name);
    PREVIOUS[name] = old === undefined ? null : old;
    Object.defineProperty(prototype, name, {
      configurable: true,
      enumerable: old !== undefined && old.enumerable === true,
      get: function (this: ReflectElement) {
        if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
          if (NAMES[name] === true) throw new TypeError('Illegal invocation');
          return undefined;
        }
        if (name === 'type' && old !== undefined && typeof old.get === 'function' &&
            (this.localName === 'input' || this.localName === 'button')) {
          return old.get.call(this);
        }
        var spec = entryFor(this, name);
        if (spec !== undefined) return reflectRead(this, name, spec);
        if (old !== undefined && typeof old.get === 'function') return old.get.call(this);
        return undefined;
      },
      set: function (this: ReflectElement, value: unknown) {
        if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
          if (NAMES[name] === true) throw new TypeError('Illegal invocation');
          return;
        }
        if (name === 'type' && old !== undefined && typeof old.set === 'function' &&
            (this.localName === 'input' || this.localName === 'button')) {
          old.set.call(this, value);
          return;
        }
        var spec = entryFor(this, name);
        if (spec !== undefined) {
          reflectWrite(this, name, spec, value);
          return;
        }
        if (old !== undefined && typeof old.set === 'function') {
          old.set.call(this, value);
          return;
        }
        // The attribute is not reflected for this element, so an ordinary
        // assignment creates an own data property, as it does when no
        // accessor exists (an `h7` keeps its own `align`, for example).
        if (this !== null && typeof this === 'object') {
          try {
            Object.defineProperty(this, name, {
              value: value, writable: true, enumerable: true, configurable: true
            });
          } catch (error) {}
        }
      }
    });
  }

  // `media` reflects only on `link`, `meta`, `source` and `style`. Installing
  // it on `Element.prototype` would make `'media' in document.createElement('a')`
  // true, so the accessor sits on the interfaces that own it.
  for (var name in NAMES) {
    if (name === 'media' || name === 'text' || name === 'nonce') continue;
    installAccessor(Element.prototype, name);
  }
  // `nonce` is on every element in the HTML, SVG and MathML namespaces, not
  // only on the tags whose reflection table names it.
  Object.defineProperty(Element.prototype, 'nonce', {
    configurable: true,
    enumerable: true,
    get: function (this: ReflectElement) {
      if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
        throw new TypeError('Illegal invocation');
      }
      return nonceRead(this);
    },
    set: function (this: ReflectElement, value: unknown) {
      if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
        throw new TypeError('Illegal invocation');
      }
      NONCE.set(this, String(value));
    }
  });
  if (typeof globalThis.HTMLIFrameElement === 'function') {
    installAccessor(globalThis.HTMLIFrameElement.prototype, 'csp');
    var cspDescriptor = Object.getOwnPropertyDescriptor(
      globalThis.HTMLIFrameElement.prototype, 'csp');
    if (cspDescriptor !== undefined) {
      cspDescriptor.enumerable = true;
      if (typeof cspDescriptor.get === 'function') {
        Object.defineProperty(cspDescriptor.get, 'name', {
          value: 'get csp', configurable: true
        });
      }
      if (typeof cspDescriptor.set === 'function') {
        Object.defineProperty(cspDescriptor.set, 'name', {
          value: 'set csp', configurable: true
        });
      }
      Object.defineProperty(globalThis.HTMLIFrameElement.prototype,
        'csp', cspDescriptor);
    }
  }
  if (typeof globalThis.HTMLBodyElement === 'function') {
    installAccessor(globalThis.HTMLBodyElement.prototype, 'text');
  }
  ['HTMLSourceElement', 'HTMLLinkElement', 'HTMLMetaElement',
   'HTMLStyleElement'].forEach(function (interfaceName: string) {
    var constructor = (globalThis as unknown as Record<string, unknown>)[interfaceName];
    if (typeof constructor === 'function') {
      installAccessor((constructor as { prototype: object }).prototype, 'media');
    }
  });

