  function pointerEventsOf(element: Element): string {
    return styleOf(element, 'pointer-events', 'auto').toLowerCase();
  }
  function paintedAreas(element: Element, inFill: boolean, inStroke: boolean): boolean {
    var pointerEvents = pointerEventsOf(element);
    if (pointerEvents === 'none') return false;
    var visible = styleOf(element, 'visibility', 'visible').toLowerCase() === 'visible';
    var fillPainted = !isNonePaint(styleOf(element, 'fill', 'black'));
    var strokePainted = !isNonePaint(styleOf(element, 'stroke', 'none'));
    switch (pointerEvents) {
      case 'auto':
      case 'visiblepainted':
        return visible && ((inFill && fillPainted) || (inStroke && strokePainted));
      case 'visiblefill':
        return visible && inFill;
      case 'visiblestroke':
        return visible && inStroke;
      case 'visible':
        return visible && (inFill || inStroke);
      case 'painted':
        return (inFill && fillPainted) || (inStroke && strokePainted);
      case 'fill':
        return inFill;
      case 'stroke':
        return inStroke;
      case 'all':
        return inFill || inStroke;
      default:
        return false;
    }
  }
  function ancestorDisplayNone(element: Element, stop: Element | null | undefined): boolean {
    var node: Element | null | undefined = element;
    while (node !== null && node !== undefined && node.nodeType === 1) {
      if (!isDisplayed(node)) return true;
      if (node === stop) break;
      node = node.parentNode as Element | null;
    }
    return false;
  }
  function hitBoundingBox(element: Element, clientX: number, clientY: number, boxes: unknown): boolean {
    if (ancestorDisplayNone(element, null)) return false;
    var box = localBBox(element);
    if (box === null || box === undefined) return false;
    var local = localPointOf(element, clientX, clientY, boxes);
    if (local === null) return false;
    return pointInBox(local, box);
  }
  function hitShape(element: Element, clientX: number, clientY: number, boxes: unknown): boolean {
    if (ancestorDisplayNone(element, null)) return false;
    var pointerEvents = pointerEventsOf(element);
    if (pointerEvents === 'none') return false;
    if (pointerEvents === 'bounding-box') {
      return hitBoundingBox(element, clientX, clientY, boxes);
    }
    var local = localPointOf(element, clientX, clientY, boxes);
    if (local === null) return false;
    if (!clipAllows(element, local)) return false;
    var name = element.localName;
    if (name === 'image') {
      var imageBox = localBBox(element);
      if (!pointInBox(local, imageBox)) return false;
      var imageVisible = styleOf(element, 'visibility', 'visible').toLowerCase() === 'visible';
      if (pointerEvents === 'auto' || pointerEvents === 'visiblepainted' ||
          pointerEvents === 'visible' || pointerEvents === 'visiblefill' ||
          pointerEvents === 'visiblestroke') {
        return imageVisible;
      }
      return pointerEvents === 'painted' || pointerEvents === 'fill' ||
        pointerEvents === 'stroke' || pointerEvents === 'all';
    }
    var geometry = API.shapeGeometry(element);
    if (geometry === null) return false;
    var fillRule = styleOf(element, 'fill-rule', 'nonzero');
    var inFill = pointInFillGeometry(geometry, fillRule, local);
    var inStroke = false;
    if (!inFill || pointerEvents === 'stroke' || pointerEvents === 'visiblestroke' ||
        pointerEvents === 'all' || pointerEvents === 'visible' ||
        pointerEvents === 'visiblepainted' || pointerEvents === 'painted' ||
        pointerEvents === 'auto') {
      if (typeof API.pointInStrokeArea === 'function') {
        inStroke = API.pointInStrokeArea(element, local);
      }
    }
    return paintedAreas(element, inFill, inStroke);
  }
  function textOrderMap(root: Element): Map<Element, number> {
    var map = new Map<Element, number>();
    var index = 0;
    function walk(node: Element): void {
      if (node.nodeType === 1) {
        map.set(node, index++);
        var children = node.children;
        if (children !== null && children !== undefined) {
          for (var i = 0; i < children.length; i++) walk(children[i]!);
        }
      }
    }
    walk(root);
    return map;
  }
  function textCandidateHit(element: Element | null | undefined, local: Point, order: Map<Element, number>, best: { element: Element; position: number } | null): { element: Element; position: number } | null {
    if (element === null || element === undefined || element.nodeType !== 1) return best;
    if (ancestorDisplayNone(element, null)) return best;
    var pointerEvents = pointerEventsOf(element);
    if (pointerEvents === 'none') return best;
    if (pointerEvents === 'bounding-box') return best;
    if (!paintedAreas(element, true, true)) return best;
    var position = order.has(element) ? order.get(element)! : 0;
    if (best === null || position >= best.position) {
      return {element: element, position: position};
    }
    return best;
  }
  function hitTextElement(textElement: Element, clientX: number, clientY: number, boxes: unknown): Element | null {
    if (ancestorDisplayNone(textElement, null)) return null;
    var local = localPointOf(textElement, clientX, clientY, boxes);
    if (local === null) return null;
    var order = textOrderMap(textElement);
    var best: { element: Element; position: number } | null = null;
    function considerBBox(element: Element): void {
      if (ancestorDisplayNone(element, null)) return;
      if (pointerEventsOf(element) !== 'bounding-box') return;
      var box = localBBox(element);
      if (!pointInBox(local!, box)) return;
      var position = order.has(element) ? order.get(element)! : 0;
      if (best === null || position >= best.position) {
        best = {element: element, position: position};
      }
    }
    considerBBox(textElement);
    if (typeof textElement.querySelectorAll === 'function') {
      var descendants = textElement.querySelectorAll('tspan,a');
      for (var d = 0; d < descendants.length; d++) considerBBox(descendants[d]!);
    }
    var chars = typeof globalThis.__zipSvgTextChars === 'function'
      ? globalThis.__zipSvgTextChars(textElement) as Array<{ box: Box | null | undefined; run?: { element?: Element } }> : [];
    for (var c = 0; c < chars.length; c++) {
      var glyph = chars[c]!;
      if (!pointInBox(local, glyph.box)) continue;
      var candidate = glyph.run && glyph.run.element ? glyph.run.element : textElement;
      best = textCandidateHit(candidate, local, order, best);
    }
    return best === null ? null : best.element;
  }
