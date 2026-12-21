  function collectChildren(builder: BuilderState, element: InnerNode) {
    var children = element.childNodes;
    for (var index = 0; index < children.length; index++) {
      collectNode(builder, children[index]!);
    }
  }

  function collectNode(builder: BuilderState, node: InnerNode) {
    if (node.nodeType === 3) {
      var parent = node.parentNode;
      if (parent === null || parent === undefined || parent.nodeType !== 1) return;
      if (visibilityOf(parent) !== 'visible') return;
      addText(builder, node.data === undefined || node.data === null ? '' : String(node.data),
        whiteSpaceOf(parent), textTransformOf(parent), parent);
      return;
    }
    if (node.nodeType === 1) {
      collectElement(builder, node);
    }
  }

  function isCaption(tag: string, display: string) {
    return tag === 'caption' || display === 'table-caption';
  }

  function isRow(tag: string, display: string) {
    return tag === 'tr' || display === 'table-row';
  }

  function isRowGroup(tag: string, display: string) {
    return tag === 'thead' || tag === 'tbody' || tag === 'tfoot' ||
      display === 'table-row-group';
  }

  function isCell(tag: string, display: string) {
    return tag === 'td' || tag === 'th' || display === 'table-cell';
  }

  function cellText(cell: InnerNode) {
    var builder = new (Builder as unknown as new () => BuilderState)();
    collectChildren(builder, cell);
    return trimEnds(builder.text);
  }

  function rowText(row: InnerNode) {
    var cells: string[] = [];
    var children = row.childNodes;
    for (var index = 0; index < children.length; index++) {
      var child = children[index]!;
      if (child.nodeType !== 1 || child.namespaceURI !== HTML) continue;
      var tag = String(child.localName || '').toLowerCase();
      var display = displayOf(child);
      if (display === 'none') continue;
      if (isCell(tag, display)) cells.push(cellText(child));
    }
    return cells.join('\t');
  }

  function collectTableRows(element: InnerNode, rows: string[]) {
    var children = element.childNodes;
    var anonymousCells: string[] = [];
    function flushAnonymousCells() {
      if (anonymousCells.length > 0) {
        rows.push(anonymousCells.join('\t'));
        anonymousCells = [];
      }
    }
    for (var index = 0; index < children.length; index++) {
      var child = children[index]!;
      if (child.nodeType !== 1 || child.namespaceURI !== HTML) continue;
      var tag = String(child.localName || '').toLowerCase();
      var display = displayOf(child);
      if (display === 'none') continue;
      if (isCaption(tag, display)) {
        flushAnonymousCells();
        rows.push(cellText(child));
        continue;
      }
      if (isRow(tag, display)) {
        flushAnonymousCells();
        rows.push(rowText(child));
        continue;
      }
      if (isRowGroup(tag, display) || isTableDisplay(display)) {
        flushAnonymousCells();
        collectTableRows(child, rows);
        continue;
      }
      if (isCell(tag, display)) {
        anonymousCells.push(cellText(child));
      }
    }
    flushAnonymousCells();
  }

  function tableContent(table: InnerNode) {
    var rows: string[] = [];
    collectTableRows(table, rows);
    return rows.join('\n');
  }

  function collectSelectChildren(builder: BuilderState, parent: InnerNode) {
    var children = parent.childNodes;
    for (var index = 0; index < children.length; index++) {
      var child = children[index]!;
      if (child.nodeType !== 1 || child.namespaceURI !== HTML) continue;
      var tag = String(child.localName || '').toLowerCase();
      if (tag === 'option') {
        builder.softBreak(1);
        collectElement(builder, child);
        builder.softBreak(1);
      } else if (tag === 'optgroup') {
        builder.softBreak(1);
        collectSelectChildren(builder, child);
        builder.softBreak(1);
      } else {
        collectSelectChildren(builder, child);
      }
    }
  }

  function collectSelect(builder: BuilderState, element: InnerNode) {
    collectSelectChildren(builder, element);
  }

  function collectDetails(builder: BuilderState, element: InnerNode) {
    var open = element.hasAttribute && element.hasAttribute('open');
    var summary: InnerNode | null = null;
    if (!open) {
      var children = element.childNodes;
      for (var index = 0; index < children.length; index++) {
        var child = children[index]!;
        if (child.nodeType === 1 && child.namespaceURI === HTML &&
            String(child.localName || '').toLowerCase() === 'summary') {
          summary = child;
          break;
        }
      }
    }
    builder.softBreak(1);
    if (open) {
      collectChildren(builder, element);
    } else if (summary !== null && displayOf(summary) !== 'none') {
      collectChildren(builder, summary);
    }
    builder.softBreak(1);
  }

  function collectElement(builder: BuilderState, element: InnerNode) {
    if (element.namespaceURI !== HTML) {
      var svgTag = String(element.localName || '');
      if (SVG_NO_DISPLAY[svgTag] === true) return;
      collectChildren(builder, element);
      return;
    }
    var tag = String(element.localName || '').toLowerCase();
    var display = displayOf(element);
    if (display === 'none') return;

    if (tag === 'br') {
      if (visibilityOf(element) === 'visible') builder.hardBreak();
      return;
    }
    if (IGNORED_CONTENT[tag] === true) {
      if (visibilityOf(element) !== 'visible') return;
      if (isBlockDisplay(display)) {
        builder.softBreak(1);
        builder.softBreak(1);
      } else {
        builder.atomic('');
      }
      return;
    }
    if (tag === 'select') {
      collectSelect(builder, element);
      return;
    }
    if (tag === 'details') {
      collectDetails(builder, element);
      return;
    }
    if (tag === 'hr') {
      builder.softBreak(1);
      collectChildren(builder, element);
      builder.softBreak(1);
      return;
    }
    if (tag === 'svg') {
      collectChildren(builder, element);
      return;
    }

    var visible = visibilityOf(element) === 'visible';

    if (display === 'contents') {
      collectChildren(builder, element);
      return;
    }

    if (isTableDisplay(display)) {
      var content = tableContent(element);
      if (display === 'inline-table') {
        builder.atomic(trimEnds(content));
      } else {
        if (visible) builder.softBreak(1);
        if (content !== '') builder.raw(content);
        if (visible) builder.softBreak(1);
      }
      return;
    }

    if (isFlexDisplay(display)) {
      if (visible) builder.softBreak(1);
      var items = element.childNodes;
      for (var at = 0; at < items.length; at++) {
        var item = items[at]!;
        if (item.nodeType !== 1) continue;
        if (visible) builder.softBreak(1);
        collectElement(builder, item);
        if (visible) builder.softBreak(1);
      }
      if (visible) builder.softBreak(1);
      return;
    }

    if (tag === 'p' && display !== 'none') {
      if (visible) builder.softBreak(2);
      collectChildren(builder, element);
      if (visible) builder.softBreak(2);
      return;
    }

    if (isAtomicDisplay(display)) {
      var inner = new (Builder as unknown as new () => BuilderState)();
      collectChildren(inner, element);
      builder.atomic(trimEnds(inner.text));
      return;
    }

    var float = inlineDeclaration(element, 'float');
    var position = inlineDeclaration(element, 'position');
    var block = isBlockDisplay(display) ||
      (display === 'inline' && ((float !== '' && float !== 'none') ||
        position === 'absolute' || position === 'fixed'));

    if (block) {
      if (visible) builder.softBreak(1);
      collectChildren(builder, element);
      if (visible) builder.softBreak(1);
      return;
    }

    collectChildren(builder, element);
  }

  function rawText(element: InnerNode) {
    var text = element.textContent;
    return text === null || text === undefined ? '' : String(text);
  }

  function renderedText(element: InnerNode) {
    if (!isHtml(element)) return undefined;
    var display = displayOf(element);
    if (display === 'none') return rawText(element);
    var tag = String(element.localName || '').toLowerCase();
    if (tag === 'source') return rawText(element);
    if (tag === 'br') return '';
    if (isRow(tag, display)) return rowText(element);
    var builder = new (Builder as unknown as new () => BuilderState)();
    builder.firstLetterTransform = pseudoTextTransform(element, 'first-letter');
    builder.firstLineTransform = pseudoTextTransform(element, 'first-line');
    var width = inlineDeclaration(element, 'width');
    builder.firstLineWidthZero = width === '0' || width === '0px';
    collectElement(builder, element);
    return builder.text;
  }

