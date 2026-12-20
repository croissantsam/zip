  // `HTMLTitleElement.text` is the text of the direct text children only, so
  // a comment or an element child does not add to it.
  getter(Element.prototype, 'text', function () {
    if (!isHtmlTag(this, 'title')) return undefined;
    var text = '';
    var children = this.childNodes;
    for (var index = 0; index < children.length; index++) {
      var child = children[index];
      if (child.nodeType === 3 || child.nodeType === 4) {
        text += String(child.data);
      }
    }
    return text;
  });
  setter(Element.prototype, 'text', function (value) {
    if (!isHtmlTag(this, 'title')) return;
    while (this.firstChild !== null && this.firstChild !== undefined) {
      this.removeChild(this.firstChild);
    }
    var text = value === null || value === undefined ? '' : String(value);
    if (text !== '') {
      var document_ = this.ownerDocument;
      if (document_ !== null && document_ !== undefined &&
          typeof document_.createTextNode === 'function') {
        this.appendChild(document_.createTextNode(text));
      }
    }
  });

  // Table interfaces. A parsed table element keeps `Element.prototype`, so
  // every accessor and method also lives on `Element.prototype` and checks the
  // local name and the HTML namespace itself.
  function isHtmlTag(node, tag) {
    return node !== null && node !== undefined && node.nodeType === 1 &&
      node.namespaceURI === HTML_NAMESPACE && node.localName === tag;
  }
  function tableCollection(element, kind, compute) {
    var store = TABLE_COLLECTIONS.get(element);
    if (store === undefined) {
      store = {};
      TABLE_COLLECTIONS.set(element, store);
    }
    if (store[kind] === undefined) {
      store[kind] = globalThis.__zipLiveCollection(compute);
    }
    return store[kind];
  }
  function childElementsOf(element, filter) {
    var found = [];
    var children = element.children;
    for (var index = 0; index < children.length; index++) {
      if (filter(children[index])) found.push(children[index]);
    }
    return found;
  }
  function tableCaption(table) {
    var children = table.children;
    for (var index = 0; index < children.length; index++) {
      if (isHtmlTag(children[index], 'caption')) return children[index];
    }
    return null;
  }
  function tableHead(table) {
    var children = table.children;
    for (var index = 0; index < children.length; index++) {
      if (isHtmlTag(children[index], 'thead')) return children[index];
    }
    return null;
  }
  function tableFoot(table) {
    var children = table.children;
    for (var index = 0; index < children.length; index++) {
      if (isHtmlTag(children[index], 'tfoot')) return children[index];
    }
    return null;
  }
  function tableBodies(table) {
    return childElementsOf(table, function (child) {
      return isHtmlTag(child, 'tbody');
    });
  }
  function isTableSection(element) {
    return isHtmlTag(element, 'thead') || isHtmlTag(element, 'tbody') ||
      isHtmlTag(element, 'tfoot');
  }
  function tableRowsOf(table) {
    var head = [];
    var middle = [];
    var foot = [];
    var children = table.children;
    for (var index = 0; index < children.length; index++) {
      var child = children[index];
      if (isHtmlTag(child, 'tr')) {
        middle.push(child);
      } else if (isTableSection(child)) {
        var target = isHtmlTag(child, 'thead') ? head
          : (isHtmlTag(child, 'tfoot') ? foot : middle);
        var sectionRows = child.children;
        for (var at = 0; at < sectionRows.length; at++) {
          if (isHtmlTag(sectionRows[at], 'tr')) target.push(sectionRows[at]);
        }
      }
    }
    return head.concat(middle, foot);
  }
  function sectionRowsOf(section) {
    return childElementsOf(section, function (child) {
      return isHtmlTag(child, 'tr');
    });
  }
  function rowCellsOf(row) {
    return childElementsOf(row, function (child) {
      return isHtmlTag(child, 'td') || isHtmlTag(child, 'th');
    });
  }
  function htmlLong(value, fallback) {
    if (value === undefined) return fallback;
    var number = Number(value);
    if (!isFinite(number) || number === 0) return 0;
    return number < 0 ? Math.ceil(number) : Math.floor(number);
  }
  function indexError(index, length) {
    return new DOMException(
      'The index provided (' + index + ') is outside the range [0, ' + length + '].',
      'IndexSizeError');
  }
  function insertSectionAtTop(table, section) {
    var children = table.children;
    var reference = null;
    for (var index = 0; index < children.length; index++) {
      var child = children[index];
      if (!isHtmlTag(child, 'caption') && !isHtmlTag(child, 'colgroup')) {
        reference = child;
        break;
      }
    }
    if (reference !== null) table.insertBefore(section, reference);
    else table.appendChild(section);
  }

  getter(Element.prototype, 'caption', function () {
    if (!isHtmlTag(this, 'table')) return undefined;
    return tableCaption(this);
  });
  setter(Element.prototype, 'caption', function (value) {
    if (!isHtmlTag(this, 'table')) return;
    var table = this;
    var existing = tableCaption(table);
    if (value === null || value === undefined) {
      if (existing !== null) existing.parentNode.removeChild(existing);
      return;
    }
    if (!isHtmlTag(value, 'caption')) {
      throw new TypeError("Failed to set the 'caption' property on 'HTMLTableElement': " +
        "The provided value is not of type 'HTMLTableCaptionElement'.");
    }
    if (existing !== null) existing.parentNode.removeChild(existing);
    table.insertBefore(value, table.firstChild);
  });
  define(Element.prototype, 'createCaption', function createCaption() {
    if (!isHtmlTag(this, 'table')) throw new TypeError('Illegal invocation');
    var existing = tableCaption(this);
    if (existing !== null) return existing;
    var caption = this.ownerDocument.createElement('caption');
    this.insertBefore(caption, this.firstChild);
    return caption;
  });
  define(Element.prototype, 'deleteCaption', function deleteCaption() {
    if (!isHtmlTag(this, 'table')) throw new TypeError('Illegal invocation');
    var existing = tableCaption(this);
    if (existing !== null) existing.parentNode.removeChild(existing);
  });

  getter(Element.prototype, 'tHead', function () {
    if (!isHtmlTag(this, 'table')) return undefined;
    return tableHead(this);
  });
  setter(Element.prototype, 'tHead', function (value) {
    if (!isHtmlTag(this, 'table')) return;
    var table = this;
    var existing = tableHead(table);
    if (value === null || value === undefined) {
      if (existing !== null) existing.parentNode.removeChild(existing);
      return;
    }
    if (!isTableSection(value)) {
      throw new TypeError("Failed to set the 'tHead' property on 'HTMLTableElement': " +
        "The provided value is not of type 'HTMLTableSectionElement'.");
    }
    if (!isHtmlTag(value, 'thead')) {
      throw new DOMException(
        "Failed to set the 'tHead' property on 'HTMLTableElement': The provided value is not a thead element.",
        'HierarchyRequestError');
    }
    if (value === existing) return;
    if (existing !== null) existing.parentNode.removeChild(existing);
    insertSectionAtTop(table, value);
  });
  define(Element.prototype, 'createTHead', function createTHead() {
    if (!isHtmlTag(this, 'table')) throw new TypeError('Illegal invocation');
    var existing = tableHead(this);
    if (existing !== null) return existing;
    var head = this.ownerDocument.createElement('thead');
    insertSectionAtTop(this, head);
    return head;
  });
  define(Element.prototype, 'deleteTHead', function deleteTHead() {
    if (!isHtmlTag(this, 'table')) throw new TypeError('Illegal invocation');
    var existing = tableHead(this);
    if (existing !== null) existing.parentNode.removeChild(existing);
  });

  getter(Element.prototype, 'tFoot', function () {
    if (!isHtmlTag(this, 'table')) return undefined;
    return tableFoot(this);
  });
  setter(Element.prototype, 'tFoot', function (value) {
    if (!isHtmlTag(this, 'table')) return;
    var table = this;
    var existing = tableFoot(table);
    if (value === null || value === undefined) {
      if (existing !== null) existing.parentNode.removeChild(existing);
      return;
    }
    if (!isTableSection(value)) {
      throw new TypeError("Failed to set the 'tFoot' property on 'HTMLTableElement': " +
        "The provided value is not of type 'HTMLTableSectionElement'.");
    }
    if (!isHtmlTag(value, 'tfoot')) {
      throw new DOMException(
        "Failed to set the 'tFoot' property on 'HTMLTableElement': The provided value is not a tfoot element.",
        'HierarchyRequestError');
    }
    if (value === existing) return;
    if (existing !== null) existing.parentNode.removeChild(existing);
    table.appendChild(value);
  });
  define(Element.prototype, 'createTFoot', function createTFoot() {
    if (!isHtmlTag(this, 'table')) throw new TypeError('Illegal invocation');
    var existing = tableFoot(this);
    if (existing !== null) return existing;
    var foot = this.ownerDocument.createElement('tfoot');
    this.appendChild(foot);
    return foot;
  });
  define(Element.prototype, 'deleteTFoot', function deleteTFoot() {
    if (!isHtmlTag(this, 'table')) throw new TypeError('Illegal invocation');
    var existing = tableFoot(this);
    if (existing !== null) existing.parentNode.removeChild(existing);
  });

  define(Element.prototype, 'createTBody', function createTBody() {
    if (!isHtmlTag(this, 'table')) throw new TypeError('Illegal invocation');
    var body = this.ownerDocument.createElement('tbody');
    var children = this.children;
    var lastBody = null;
    for (var index = 0; index < children.length; index++) {
      if (isHtmlTag(children[index], 'tbody')) lastBody = children[index];
    }
    if (lastBody !== null) this.insertBefore(body, lastBody.nextSibling);
    else this.appendChild(body);
    return body;
  });

  getter(Element.prototype, 'tBodies', function () {
    if (!isHtmlTag(this, 'table')) return undefined;
    var table = this;
    return tableCollection(table, 'tBodies', function () {
      return tableBodies(table);
    });
  });
  getter(Element.prototype, 'rows', function () {
    if (this === null || typeof this !== 'object') return undefined;
    var element = this;
    if (isHtmlTag(element, 'table')) {
      return tableCollection(element, 'rows', function () {
        return tableRowsOf(element);
      });
    }
    if (isTableSection(element)) {
      return tableCollection(element, 'rows', function () {
        return sectionRowsOf(element);
      });
    }
    return undefined;
  });
  define(Element.prototype, 'insertRow', function insertRow(index) {
    if (!isHtmlTag(this, 'table') && !isTableSection(this)) {
      throw new TypeError('Illegal invocation');
    }
    var element = this;
    var isTable = isHtmlTag(element, 'table');
    var rows = isTable ? tableRowsOf(element) : sectionRowsOf(element);
    var at = htmlLong(index, -1);
    if (at < -1 || at > rows.length) throw indexError(at, rows.length);
    var row = element.ownerDocument.createElement('tr');
    if (isTable) {
      if (at === -1 || at === rows.length) {
        var section = null;
        if (rows.length > 0) {
          section = rows[rows.length - 1].parentNode;
        } else {
          var bodies = tableBodies(element);
          if (bodies.length > 0) section = bodies[bodies.length - 1];
          else {
            section = element.ownerDocument.createElement('tbody');
            element.appendChild(section);
          }
        }
        section.appendChild(row);
      } else {
        var reference = rows[at];
        reference.parentNode.insertBefore(row, reference);
      }
    } else if (at === -1 || at === rows.length) {
      element.appendChild(row);
    } else {
      element.insertBefore(row, rows[at]);
    }
    return row;
  });
  define(Element.prototype, 'deleteRow', function deleteRow(index) {
    if (!isHtmlTag(this, 'table') && !isTableSection(this)) {
      throw new TypeError('Illegal invocation');
    }
    var element = this;
    var rows = isHtmlTag(element, 'table')
      ? tableRowsOf(element) : sectionRowsOf(element);
    var at = htmlLong(index, 0);
    if (at < -1 || at >= rows.length) throw indexError(at, rows.length);
    if (at === -1) {
      if (rows.length === 0) return;
      at = rows.length - 1;
    }
    var row = rows[at];
    if (row.parentNode !== null && row.parentNode !== undefined) {
      row.parentNode.removeChild(row);
    }
  });

  getter(Element.prototype, 'cells', function () {
    if (!isHtmlTag(this, 'tr')) return undefined;
    var row = this;
    return tableCollection(row, 'cells', function () {
      return rowCellsOf(row);
    });
  });
  define(Element.prototype, 'insertCell', function insertCell(index) {
    if (!isHtmlTag(this, 'tr')) throw new TypeError('Illegal invocation');
    var row = this;
    var cells = rowCellsOf(row);
    var at = htmlLong(index, -1);
    if (at < -1 || at > cells.length) throw indexError(at, cells.length);
    var cell = row.ownerDocument.createElement('td');
    if (at === -1 || at === cells.length) row.appendChild(cell);
    else row.insertBefore(cell, cells[at]);
    return cell;
  });
  define(Element.prototype, 'deleteCell', function deleteCell(index) {
    if (!isHtmlTag(this, 'tr')) throw new TypeError('Illegal invocation');
    var row = this;
    var cells = rowCellsOf(row);
    var at = htmlLong(index, 0);
    if (at < -1 || at >= cells.length) throw indexError(at, cells.length);
    if (at === -1) {
      if (cells.length === 0) return;
      at = cells.length - 1;
    }
    var cell = cells[at];
    if (cell.parentNode !== null && cell.parentNode !== undefined) {
      cell.parentNode.removeChild(cell);
    }
  });

  getter(Element.prototype, 'rowIndex', function () {
    if (!isHtmlTag(this, 'tr')) return undefined;
    var row = this;
    var parent = row.parentNode;
    if (parent === null || parent === undefined ||
        (!isHtmlTag(parent, 'table') && !isTableSection(parent))) {
      return -1;
    }
    var table = parent;
    while (table !== null && table !== undefined && !isHtmlTag(table, 'table')) {
      table = table.parentNode;
    }
    if (table === null || table === undefined) return -1;
    var rows = tableRowsOf(table);
    for (var index = 0; index < rows.length; index++) {
      if (rows[index] === row) return index;
    }
    return -1;
  });
  getter(Element.prototype, 'sectionRowIndex', function () {
    if (!isHtmlTag(this, 'tr')) return undefined;
    var row = this;
    var parent = row.parentNode;
    if (parent === null || parent === undefined) return -1;
    var rows;
    if (isHtmlTag(parent, 'table')) {
      rows = childElementsOf(parent, function (child) {
        return isHtmlTag(child, 'tr');
      });
    } else if (isTableSection(parent)) {
      rows = sectionRowsOf(parent);
    } else {
      return -1;
    }
    for (var index = 0; index < rows.length; index++) {
      if (rows[index] === row) return index;
    }
    return -1;
  });
  getter(Element.prototype, 'cellIndex', function () {
    if (!isHtmlTag(this, 'td') && !isHtmlTag(this, 'th')) return undefined;
    var cell = this;
    var parent = cell.parentNode;
    if (!isHtmlTag(parent, 'tr')) return -1;
    var cells = rowCellsOf(parent);
    for (var index = 0; index < cells.length; index++) {
      if (cells[index] === cell) return index;
    }
    return -1;
  });
  getter(Element.prototype, 'selected', function () {
    if (this.localName !== 'option') return undefined;
    return optionSelected(this);
  });
  setter(Element.prototype, 'selected', function (value) {
    if (this.localName !== 'option') return;
    if (SELECT_DEFAULTS.has(this) === false) {
      SELECT_DEFAULTS.set(this, plainHas(this, 'selected'));
    }
    OPTION_SELECTED_DIRTY.add(this);
    OPTION_SELECTED.set(this, Boolean(value));
    if (value) {
      var parent = this.parentNode;
      while (parent !== null && parent !== undefined && parent.localName !== 'select') {
        parent = parent.parentNode;
      }
      if (parent !== null && parent !== undefined) {
        SELECT_NONE_STATE.delete(parent);
        if (plainHas(parent, 'multiple') !== true) {
          var siblings = parent.querySelectorAll('option');
          for (var index = 0; index < siblings.length; index++) {
            if (siblings[index] !== this) {
              OPTION_SELECTED_DIRTY.add(siblings[index]);
              OPTION_SELECTED.set(siblings[index], false);
            }
          }
        }
      }
    }
  });
  var optionPrototype = htmlInterface('HTMLOptionElement').prototype;
  getter(optionPrototype, 'text', function () {
    if (this === null || typeof this !== 'object' || this.localName !== 'option') {
      return undefined;
    }
    return optionTextOf(this);
  });
  setter(optionPrototype, 'text', function (value) {
    if (this === null || typeof this !== 'object' || this.localName !== 'option') return;
    while (this.firstChild !== null && this.firstChild !== undefined) {
      this.removeChild(this.firstChild);
    }
    var text = value === null || value === undefined ? '' : String(value);
    if (text !== '') {
      var document_ = this.ownerDocument;
      if (document_ !== null && document_ !== undefined &&
          typeof document_.createTextNode === 'function') {
        this.appendChild(document_.createTextNode(text));
      }
    }
  });
  getter(Element.prototype, 'label', function () {
    if (this === null || typeof this !== 'object' || this.localName !== 'option') {
      return undefined;
    }
    var label = plainGet(this, 'label');
    return label !== null ? String(label) : optionTextOf(this);
  });
  setter(Element.prototype, 'label', function (value) {
    if (this === null || typeof this !== 'object' || this.localName !== 'option') return;
    this.setAttribute('label', value === null ? '' : String(value));
  });
  getter(Element.prototype, 'index', function () {
    if (this === null || typeof this !== 'object' || this.localName !== 'option') {
      return undefined;
    }
    var parent = this.parentNode;
    while (parent !== null && parent !== undefined) {
      if (parent.localName === 'select') {
        var options = parent.querySelectorAll('option');
        for (var at = 0; at < options.length; at++) {
          if (options[at] === this) return at;
        }
        return 0;
      }
      if (parent.localName === 'datalist') return 0;
      parent = parent.parentNode;
    }
    return 0;
  });
  getter(Element.prototype, 'defaultSelected', function () {
    if (this.localName !== 'option') return undefined;
    return plainHas(this, 'selected');
  });
  setter(Element.prototype, 'defaultSelected', function (value) {
    if (this.localName !== 'option') return;
    if (value) this.setAttribute('selected', '');
    else this.removeAttribute('selected');
  });
  getter(Element.prototype, 'defaultChecked', function () {
    if (this.localName !== 'input') return undefined;
    return plainHas(this, 'checked');
  });
  setter(Element.prototype, 'defaultChecked', function (value) {
    if (this.localName !== 'input') return;
    if (value) this.setAttribute('checked', '');
    else this.removeAttribute('checked');
  });
  function indeterminateOf(element) {
    if (INDETERMINATE_DIRTY.has(element)) return INDETERMINATE.get(element) === true;
    return inputType(element) === 'checkbox' && plainHas(element, 'defaultindeterminate');
  }
  getter(Element.prototype, 'indeterminate', function () {
    if (this === null || typeof this !== 'object' || !isInput(this)) return undefined;
    return indeterminateOf(this);
  });
  setter(Element.prototype, 'indeterminate', function (value) {
    if (this === null || typeof this !== 'object' || !isInput(this)) return;
    INDETERMINATE_DIRTY.add(this);
    INDETERMINATE.set(this, Boolean(value));
  });
  getter(Element.prototype, 'defaultIndeterminate', function () {
    if (this === null || typeof this !== 'object' || !isInput(this)) return undefined;
    return plainHas(this, 'defaultindeterminate');
  });
  setter(Element.prototype, 'defaultIndeterminate', function (value) {
    if (this === null || typeof this !== 'object' || !isInput(this)) return;
    if (value) this.setAttribute('defaultindeterminate', '');
    else this.removeAttribute('defaultindeterminate');
  });
  function selectIndex(select) {
    var chosen = selectedOptionsFor(select);
    if (chosen.length === 0) return -1;
    var options = optionElements(select);
    for (var index = 0; index < options.length; index++) {
      if (options[index] === chosen[0]) return index;
    }
    return -1;
  }

  function setSelectIndex(select, value) {
    recordSelectDefaults(select);
    var options = optionElements(select);
    var wanted = Number(value);
    var chosen = wanted >= 0 && wanted < options.length && wanted === Math.floor(wanted)
      ? wanted : -1;
    for (var index = 0; index < options.length; index++) {
      OPTION_SELECTED_DIRTY.add(options[index]);
      OPTION_SELECTED.set(options[index], index === chosen);
    }
    if (chosen < 0) SELECT_NONE_STATE.set(select, { count: options.length });
    else SELECT_NONE_STATE.delete(select);
  }

  getter(Element.prototype, 'selectedIndex', function () {
    if (this === null || typeof this !== 'object' || this.localName !== 'select') {
      return undefined;
    }
    return selectIndex(this);
  });
  setter(Element.prototype, 'selectedIndex', function (value) {
    if (this === null || typeof this !== 'object' || this.localName !== 'select') return;
    setSelectIndex(this, value);
  });
