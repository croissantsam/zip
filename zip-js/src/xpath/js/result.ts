  // ---- XPathResult -------------------------------------------------------

  interface XPathResultInstance { __type: number; __value: XValue; __cursor: number; }

  function XPathResult(this: XPathResultInstance, resultType: number, value: XValue): void {
    this.__type = resultType;
    this.__value = value;
    this.__cursor = 0;
  }

  function define(proto: object, name: string, read: (this: XPathResultInstance) => unknown): void {
    Object.defineProperty(proto, name, {get: read, configurable: true});
  }

  define(XPathResult.prototype, 'resultType', function (this: XPathResultInstance) {
    return this.__type;
  });
  define(XPathResult.prototype, 'numberValue', function (this: XPathResultInstance) {
    if (this.__value.k === 'number') {
      return this.__value.v;
    }
    throw typeError('the result is not a number');
  });
  define(XPathResult.prototype, 'stringValue', function (this: XPathResultInstance) {
    if (this.__value.k === 'string') {
      return this.__value.v;
    }
    throw typeError('the result is not a string');
  });
  define(XPathResult.prototype, 'booleanValue', function (this: XPathResultInstance) {
    if (this.__value.k === 'boolean') {
      return this.__value.v;
    }
    throw typeError('the result is not a boolean');
  });
  define(XPathResult.prototype, 'singleNodeValue', function (this: XPathResultInstance) {
    if (this.__type !== TYPES.ANY_UNORDERED_NODE_TYPE && this.__type !== TYPES.FIRST_ORDERED_NODE_TYPE) {
      throw typeError('the result is not a single node');
    }
    var items = this.__value.items!;
    return items.length === 0 ? null : items[0];
  });
  define(XPathResult.prototype, 'snapshotLength', function (this: XPathResultInstance) {
    if (this.__type !== TYPES.UNORDERED_NODE_SNAPSHOT_TYPE && this.__type !== TYPES.ORDERED_NODE_SNAPSHOT_TYPE) {
      throw typeError('the result is not a snapshot');
    }
    return this.__value.items!.length;
  });
  Object.defineProperty(XPathResult.prototype, 'snapshotItem', {
    value: function (this: XPathResultInstance, index: number) {
      if (this.__type !== TYPES.UNORDERED_NODE_SNAPSHOT_TYPE && this.__type !== TYPES.ORDERED_NODE_SNAPSHOT_TYPE) {
        throw typeError('the result is not a snapshot');
      }
      return this.__value.items![index] === undefined ? null : this.__value.items![index];
    },
    writable: true,
    configurable: true
  });
  Object.defineProperty(XPathResult.prototype, 'iterateNext', {
    value: function (this: XPathResultInstance) {
      if (this.__type !== TYPES.UNORDERED_NODE_ITERATOR_TYPE && this.__type !== TYPES.ORDERED_NODE_ITERATOR_TYPE) {
        throw typeError('the result is not an iterator');
      }
      if (this.__cursor >= this.__value.items!.length) {
        return null;
      }
      var node = this.__value.items![this.__cursor];
      this.__cursor += 1;
      return node;
    },
    writable: true,
    configurable: true
  });

  Object.keys(TYPES).forEach(function (name: string) {
    Object.defineProperty(XPathResult, name, {value: (TYPES as unknown as Record<string, number>)[name], enumerable: true});
    Object.defineProperty(XPathResult.prototype, name, {value: (TYPES as unknown as Record<string, number>)[name], enumerable: true});
  });
  Object.defineProperty(XPathResult.prototype, 'constructor', {
    value: XPathResult, writable: true, configurable: true
  });
  (globalThis as unknown as { XPathResult: unknown }).XPathResult = XPathResult;

  function convert(value: XValue, type: number): XValue {
    if (type === TYPES.ANY_TYPE) {
      if (value.k === 'nodes') {
        return {k: 'nodes', type: TYPES.UNORDERED_NODE_ITERATOR_TYPE, items: value.items};
      }
      return value;
    }
    if (type === TYPES.NUMBER_TYPE) {
      return {k: 'number', v: numbersOf(value)};
    }
    if (type === TYPES.STRING_TYPE) {
      return {k: 'string', v: stringOfValue(value)};
    }
    if (type === TYPES.BOOLEAN_TYPE) {
      return {k: 'boolean', v: truthOf(value)};
    }
    var items = nodesOf(value);
    if (type === TYPES.UNORDERED_NODE_SNAPSHOT_TYPE) {
      return {k: 'nodes', items: items.slice()};
    }
    return {k: 'nodes', items: items};
  }

  function evaluateDocument(expression: unknown, contextNode: unknown, resolver: unknown, type: unknown, result: unknown): XPathResultInstance {
    if (contextNode === null || contextNode === undefined) {
      throw typeError('contextNode is required');
    }
    var requested = type === null || type === undefined ? TYPES.ANY_TYPE : Number(type);
    var document = documentOf(contextNode as XNode);
    var parsed = parse(String(expression));
    // The order of the trees is worked out again for each call, because the
    // page may have moved a node since the last one.
    orderState = null;
    var value = evaluate(parsed, {node: contextNode as XNode, position: 1, size: 1, document: document});
    var converted = convert(value, requested);
    var reported = requested === TYPES.ANY_TYPE && converted.type !== undefined ? converted.type : requested;
    var outcome: XPathResultInstance = result instanceof XPathResult ? result as XPathResultInstance : new (XPathResult as unknown as new (resultType: number, value: XValue) => XPathResultInstance)(reported, converted);
    outcome.__type = reported;
    outcome.__value = converted;
    outcome.__cursor = 0;
    return outcome;
  }

  globalThis.__zipXPathEvaluate = evaluateDocument;
  globalThis.__zipXPathResult = XPathResult as unknown as (...args: unknown[]) => unknown;
  (globalThis as unknown as { __zipXPathTypes: unknown }).__zipXPathTypes = TYPES;
})();
