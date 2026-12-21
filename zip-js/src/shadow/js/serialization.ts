  function getHTMLOptions(options: unknown): { serializableShadowRoots: boolean; shadowRoots: Set<unknown> } {
    var view = { serializableShadowRoots: false, shadowRoots: new Set<unknown>() };
    if (options === null || options === undefined || typeof options !== 'object') {
      return view;
    }
    var opts = options as { serializableShadowRoots?: unknown; shadowRoots?: unknown };
    view.serializableShadowRoots = opts.serializableShadowRoots === true;
    var roots = opts.shadowRoots as ArrayLike<unknown> | null | undefined;
    if (roots !== null && roots !== undefined && typeof roots.length === 'number') {
      for (var index = 0; index < roots.length; index++) {
        view.shadowRoots.add(roots[index]);
      }
    }
    return view;
  }
  function serializeShadowTemplate(root: ShadowElement, view: { serializableShadowRoots: boolean; shadowRoots: Set<unknown> }): string {
    var record = rootRecord(root);
    if (record === undefined) return '';
    var tag = '<template shadowrootmode="' + (record.mode === CLOSED ? CLOSED : OPEN) + '"';
    if (record.delegatesFocus === true) tag += ' shadowrootdelegatesfocus=""';
    if (record.serializable === true) tag += ' shadowrootserializable=""';
    if (record.slotAssignment === 'manual') tag += ' shadowrootslotassignment="manual"';
    if (record.clonable === true) tag += ' shadowrootclonable=""';
    return tag + '>' + serializeShadowChildren(root, view) + '</template>';
  }
  function openingTagEnd(markup: string): number {
    var quote = '';
    for (var index = 0; index < markup.length; index++) {
      var character = markup.charAt(index);
      if (quote !== '') {
        if (character === quote) quote = '';
      } else if (character === '"' || character === "'") {
        quote = character;
      } else if (character === '>') {
        return index;
      }
    }
    return -1;
  }
  function serializeTextNode(node: ShadowElement): string {
    var scratch = document.createElement('div');
    scratch.appendChild(node.cloneNode(true) as unknown as Node);
    return scratch.innerHTML;
  }
  function rootIncluded(record: ShadowRecord | undefined, view: { serializableShadowRoots: boolean; shadowRoots: Set<unknown> }): boolean {
    if (record === undefined) return false;
    return view.shadowRoots.has(record.root) ||
      (view.serializableShadowRoots === true && record.serializable === true);
  }
  function serializeShadowNode(node: ShadowElement, view: { serializableShadowRoots: boolean; shadowRoots: Set<unknown> }): string {
    if (node.nodeType === 1) {
      var record = hostRecord(node);
      var includeRoot = rootIncluded(record, view);
      if (record === undefined || includeRoot === false) {
        var rawName = typeof node.localName === 'string' ? node.localName : '';
        if (rawName === 'script' || rawName === 'style' || rawName === 'textarea' ||
            rawName === 'title' || rawName === 'xmp' || rawName === 'iframe' ||
            rawName === 'noembed' || rawName === 'noframes' || rawName === 'plaintext' ||
            rawName === 'noscript') {
          return (node as unknown as HTMLElement).outerHTML;
        }
        var hasNestedHost = false;
        var all = node.querySelectorAll('*');
        for (var at = 0; at < all.length; at++) {
          var nestedRecord = hostRecord(all[at]!);
          if (nestedRecord !== undefined &&
              (view.shadowRoots.has(nestedRecord.root) ||
               (view.serializableShadowRoots === true && nestedRecord.serializable === true))) {
            hasNestedHost = true;
            break;
          }
        }
        if (hasNestedHost === false) {
          return (node as unknown as HTMLElement).outerHTML;
        }
      }
      var outer = (node as unknown as HTMLElement).outerHTML;
      var openEnd = openingTagEnd(outer);
      if (openEnd < 0) return outer;
      var opening = outer.slice(0, openEnd + 1);
      var closeAt = outer.lastIndexOf('</');
      var closing = closeAt > openEnd ? outer.slice(closeAt) : '';
      if (closing === '') return outer;
      var shadowMarkup = includeRoot ? serializeShadowTemplate(record!.root!, view) : '';
      return opening + shadowMarkup + serializeShadowChildren(node, view) + closing;
    }
    if (node.nodeType === 3 || node.nodeType === 8) {
      return serializeTextNode(node);
    }
    if (node.nodeType === 7) {
      var pi = node as unknown as { target: string; data: string };
      return '<?' + pi.target + ' ' + pi.data + '>';
    }
    return '';
  }
  function serializeShadowChildren(parent: ShadowElement, view: { serializableShadowRoots: boolean; shadowRoots: Set<unknown> }): string {
    var markup = '';
    var children = parent.childNodes;
    for (var index = 0; index < children.length; index++) {
      markup += serializeShadowNode(children[index]!, view);
    }
    return markup;
  }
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
      writable: true, enumerable: true, configurable: true
    });
  }
  Object.defineProperty(ShadowRoot.prototype, 'getHTML', {
    value: function getHTML(this: ShadowElement, options: unknown) {
      recordOf(this);
      var view = getHTMLOptions(options);
      return serializeShadowChildren(this, view);
    },
    writable: true, enumerable: true, configurable: true
  });

