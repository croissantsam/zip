  function lineNodes(doc: Document, text: string, emptyTextNode: boolean) {
    var nodes: Node[] = [];
    if (text === '') {
      if (emptyTextNode) nodes.push(doc.createTextNode(''));
      return nodes;
    }
    var lines = String(text).split(/\r\n|\r|\n/);
    for (var index = 0; index < lines.length; index++) {
      if (index > 0) nodes.push(doc.createElement('br'));
      if (lines[index] !== '') nodes.push(doc.createTextNode(lines[index]!));
    }
    return nodes;
  }

  function stringValue(value: unknown) {
    return value === null ? '' : String(value);
  }

  Object.defineProperty(Element.prototype, 'innerText', {
    get: function () {
      return renderedText(this);
    },
    set: function (value) {
      if (!isHtml(this)) return;
      var doc = this.ownerDocument;
      var text = stringValue(value);
      while (this.firstChild !== null) this.removeChild(this.firstChild);
      if (text === '') return;
      var nodes = lineNodes(doc, text, false);
      for (var index = 0; index < nodes.length; index++) {
        this.appendChild(nodes[index]);
      }
    },
    enumerable: true,
    configurable: true
  });

  Object.defineProperty(Element.prototype, 'outerText', {
    get: function () {
      return renderedText(this);
    },
    set: function (value) {
      if (!isHtml(this)) return;
      var parent = this.parentNode;
      if (parent === null || parent === undefined || parent.nodeType === 9) {
        throw new DOMException(
          'The element has no parent that can replace it.',
          'NoModificationAllowedError');
      }
      var doc = this.ownerDocument;
      var text = stringValue(value);
      var nodes = lineNodes(doc, text, true);
      var prev = this.previousSibling;
      var next = this.nextSibling;
      var start = null;
      var end = null;
      if (prev !== null && prev !== undefined && prev.nodeType === 3 &&
          nodes.length > 0 && nodes[0]!.nodeType === 3) {
        (prev as Text).data = String((prev as Text).data) + String((nodes[0] as Text).data);
        start = prev;
        nodes.shift();
      }
      for (var index = 0; index < nodes.length; index++) {
        var inserted = nodes[index];
        parent.insertBefore(inserted, this);
        if (start === null) start = inserted;
        end = inserted;
      }
      if (end === null) end = start;
      if (next !== null && next !== undefined && next.nodeType === 3 &&
          end !== null && end.nodeType === 3) {
        end.data = String(end.data) + String(next.data);
        parent.removeChild(next);
      }
      parent.removeChild(this);
    },
    enumerable: true,
    configurable: true
  });
})();
