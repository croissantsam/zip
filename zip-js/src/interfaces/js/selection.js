  var SELECTION_DRAG = null;
  function selectionUserSelectNone(element) {
    var current = element;
    while (current !== null && current !== undefined && current.nodeType === 1) {
      var value = null;
      try {
        if (typeof globalThis.getComputedStyle === 'function') {
          var style = globalThis.getComputedStyle(current);
          if (style !== null && style !== undefined) {
            if (style.userSelect !== undefined && style.userSelect !== null) value = style.userSelect;
            else if (typeof style.getPropertyValue === 'function') {
              value = style.getPropertyValue('user-select');
            }
          }
        }
      } catch (error) {}
      if (value === 'none') return true;
      current = current.parentElement;
    }
    return false;
  }
  function selectionPoint(element, x, y) {
    if (element === null || element === undefined) return null;
    if (element.nodeType !== 1) element = element.parentElement;
    if (element === null || element === undefined) return null;
    if (typeof globalThis.__zipIsNodeInert === 'function' && globalThis.__zipIsNodeInert(element)) return null;
    if (selectionUserSelectNone(element)) return null;
    var textNode = null;
    var text = '';
    for (var child = element.firstChild; child !== null && child !== undefined; child = child.nextSibling) {
      if (child.nodeType === 3 && typeof child.data === 'string') {
        if (textNode === null) textNode = child;
        text += child.data;
      }
    }
    if (textNode === null || text.length === 0) return null;
    if (typeof element.getBoundingClientRect !== 'function') return null;
    var rect = element.getBoundingClientRect();
    if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) return null;
    var padLeft = 0, padRight = 0, padTop = 0, padBottom = 0;
    var borderLeft = 0, borderRight = 0, borderTop = 0, borderBottom = 0;
    try {
      if (typeof globalThis.getComputedStyle === 'function') {
        var style = globalThis.getComputedStyle(element);
        padLeft = parseFloat(style.paddingLeft) || 0;
        padRight = parseFloat(style.paddingRight) || 0;
        padTop = parseFloat(style.paddingTop) || 0;
        padBottom = parseFloat(style.paddingBottom) || 0;
        borderLeft = parseFloat(style.borderLeftWidth) || 0;
        borderRight = parseFloat(style.borderRightWidth) || 0;
        borderTop = parseFloat(style.borderTopWidth) || 0;
        borderBottom = parseFloat(style.borderBottomWidth) || 0;
      }
    } catch (error) {}
    var contentLeft = rect.left + padLeft + borderLeft;
    var contentRight = rect.right - padRight - borderRight;
    var contentTop = rect.top + padTop + borderTop;
    var contentBottom = rect.bottom - padBottom - borderBottom;
    if (contentRight <= contentLeft) return null;
    if (y < contentTop || y > contentBottom) return null;
    var fraction = (x - contentLeft) / (contentRight - contentLeft);
    var offset = Math.round(fraction * text.length);
    if (offset < 0) offset = 0;
    if (offset > text.length) offset = text.length;
    return { node: textNode, offset: offset, text: text };
  }
  globalThis.__zipSelectionPointerDown = function (x, y, target) {
    SELECTION_DRAG = null;
    var point = selectionPoint(target, x, y);
    if (point === null) return;
    SELECTION_DRAG = { node: point.node, anchor: point.offset };
    var selection = typeof globalThis.getSelection === 'function' ? globalThis.getSelection() : null;
    if (selection !== null && selection !== undefined) {
      try {
        selection.removeAllRanges();
        var range = globalThis.document.createRange();
        range.setStart(point.node, point.offset);
        range.setEnd(point.node, point.offset);
        selection.addRange(range);
      } catch (error) {}
    }
  };
  globalThis.__zipSelectionPointerMove = function (x, y, target) {
    if (SELECTION_DRAG === null) return;
    var point = selectionPoint(target, x, y);
    if (point === null) return;
    if (point.node !== SELECTION_DRAG.node) return;
    var start = Math.min(SELECTION_DRAG.anchor, point.offset);
    var end = Math.max(SELECTION_DRAG.anchor, point.offset);
    var selection = typeof globalThis.getSelection === 'function' ? globalThis.getSelection() : null;
    if (selection === null || selection === undefined) return;
    try {
      selection.removeAllRanges();
      var range = globalThis.document.createRange();
      range.setStart(point.node, start);
      range.setEnd(point.node, end);
      selection.addRange(range);
    } catch (error) {}
  };
  globalThis.__zipSelectionPointerUp = function () {
    SELECTION_DRAG = null;
  };

  function rawProperty(object, name) {
    if (object === null || object === undefined) return undefined;
    var value = object['__zip$' + name];
    return value === undefined ? object[name] : value;
  }
  var PARSER_FORMS = new Map();

  var HTML_NAMESPACE = 'http://www.w3.org/1999/xhtml';

  function illegal(name) {
    var constructor = function () {
      var target = new.target;
      if (target !== undefined && target !== constructor &&
          typeof globalThis.__zipCustomConstruct === 'function' &&
          typeof NAMES === 'object' && NAMES !== null) {
        var tag = null;
        for (var local in NAMES) {
          if (NAMES[local] === name) {
            tag = local;
            break;
          }
        }
        if (tag !== null) {
          var built = globalThis.__zipCustomConstruct(target, tag);
          if (built !== undefined) return built;
        }
      }
      throw new TypeError('Illegal constructor');
    };
    Object.defineProperty(constructor, 'name', { value: name, configurable: true });
    Object.defineProperty(constructor, 'length', { value: 0, configurable: true });
    return constructor;
  }

  function define(target, name, value) {
    Object.defineProperty(target, name, {
      value: value, writable: true, configurable: true
    });
  }

  function namedAccessor(fn, name) {
    Object.defineProperty(fn, 'name', { value: name, configurable: true });
    return fn;
  }
