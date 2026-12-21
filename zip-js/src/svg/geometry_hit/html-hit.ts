  function borderRadiusAllows(element: Element, box: Box, clientX: number, clientY: number): boolean {
    var raw = styleOf(element, 'border-radius', '');
    if (!raw || raw === '0' || raw === '0px' || raw === '0%') return true;
    var first = raw.split('/')[0]!.trim().split(/\s+/)[0]!;
    if (!first || first === '0' || first === '0px' || first === '0%') return true;
    var value = parseFloat(first);
    if (!Number.isFinite(value) || value <= 0) return true;
    var isPercent = /%$/.test(first);
    var rx = isPercent ? box.width * value / 100 : value;
    var ry = isPercent ? box.height * value / 100 : value;
    if (!(rx > 0) || !(ry > 0)) return true;
    if (rx >= box.width / 2 && ry >= box.height / 2) {
      var cx = box.x + box.width / 2, cy = box.y + box.height / 2;
      var nx = (clientX - cx) / (box.width / 2);
      var ny = (clientY - cy) / (box.height / 2);
      return nx * nx + ny * ny <= 1.0000001;
    }
    var left = box.x, right = box.x + box.width;
    var top = box.y, bottom = box.y + box.height;
    var corners = [
      {x: left + rx, y: top + ry, ox: left, oy: top},
      {x: right - rx, y: top + ry, ox: right, oy: top},
      {x: left + rx, y: bottom - ry, ox: left, oy: bottom},
      {x: right - rx, y: bottom - ry, ox: right, oy: bottom}
    ];
    for (var i = 0; i < corners.length; i++) {
      var corner = corners[i]!;
      var inCornerX = corner.ox < corner.x
        ? clientX < corner.x : clientX > corner.x;
      var inCornerY = corner.oy < corner.y
        ? clientY < corner.y : clientY > corner.y;
      if (inCornerX && inCornerY) {
        var dx = (clientX - corner.x) / rx;
        var dy = (clientY - corner.y) / ry;
        return dx * dx + dy * dy <= 1.0000001;
      }
    }
    return true;
  }
  function svgHitTest(root: Element, clientX: number, clientY: number, boxes: Map<Element, Box>): Element | null {
    var box = boxes.get(root);
    if (box === undefined) return null;
    if (clientX < box.x || clientX > box.x + box.width ||
        clientY < box.y || clientY > box.y + box.height) return null;
    if (!isDisplayed(root)) return null;
    if (!borderRadiusAllows(root, box, clientX, clientY)) return null;
    if (pointerEventsOf(root) === 'none') return null;
    var state: { hit: Element | null } = {hit: null};
    function walk(node: Element): void {
      if (node === null || node === undefined || node.nodeType !== 1) return;
      if (node.namespaceURI !== SVG_NS) return;
      var name = node.localName;
      if (SKIP_HIT[name] === true) return;
      if (!isDisplayed(node)) return;
      if (name === 'g' || name === 'a' || name === 'svg') {
        if (pointerEventsOf(node) === 'bounding-box' &&
            hitBoundingBox(node, clientX, clientY, boxes)) {
          state.hit = node;
        }
        var children = node.children;
        if (children !== null && children !== undefined) {
          for (var i = 0; i < children.length; i++) walk(children[i]!);
        }
        return;
      }
      if (name === 'text') {
        var textHit = hitTextElement(node, clientX, clientY, boxes);
        if (textHit !== null) state.hit = textHit;
        return;
      }
      if (name === 'tspan') return;
      if (name === 'use') {
        if (pointerEventsOf(node) !== 'none' &&
            hitBoundingBox(node, clientX, clientY, boxes)) state.hit = node;
        return;
      }
      if (name === 'path' || name === 'rect' || name === 'circle' ||
          name === 'ellipse' || name === 'line' || name === 'polygon' ||
          name === 'polyline' || name === 'image') {
        if (hitShape(node, clientX, clientY, boxes)) state.hit = node;
      }
    }
    var rootChildren = root.children;
    if (rootChildren !== null && rootChildren !== undefined) {
      for (var i = 0; i < rootChildren.length; i++) walk(rootChildren[i]!);
    }
    return state.hit === null ? root : state.hit;
  }
  function composedParent(node: Element | null | undefined): Element | null | undefined {
    if (node === null || node === undefined) return null;
    if (node.assignedSlot !== null && node.assignedSlot !== undefined) return node.assignedSlot;
    var parent = node.parentNode;
    if (parent !== null && parent !== undefined && parent.nodeType === 11 &&
        (parent as ShadowRoot).host !== null && (parent as ShadowRoot).host !== undefined) return (parent as ShadowRoot).host;
    return parent as Element | null;
  }
  function isInertElement(element: Element): boolean {
    var node: Element | null | undefined = element;
    var depth = 0;
    while (node !== null && node !== undefined && node.nodeType === 1 && depth < 256) {
      if (typeof node.hasAttribute === 'function' && node.hasAttribute('inert')) return true;
      node = composedParent(node);
      depth++;
    }
    return false;
  }
  function flatChildren(element: Element): Element[] {
    var root: Element | ShadowRoot = element.shadowRoot !== null && element.shadowRoot !== undefined &&
      element.shadowRoot.childNodes ? element.shadowRoot : element;
    var nodes = root.childNodes;
    var out: Element[] = [];
    if (!nodes) return out;
    for (var index = 0; index < nodes.length; index++) {
      var node = nodes[index]!;
      if (node.nodeType !== 1) continue;
      if ((node as Element).localName === 'slot' && typeof (node as unknown as HTMLSlotElement).assignedNodes === 'function') {
        var assigned: Node[] = [];
        try { assigned = (node as unknown as HTMLSlotElement).assignedNodes({flatten: true}); } catch (error) { assigned = []; }
        for (var ai = 0; ai < assigned.length; ai++) {
          if (assigned[ai]!.nodeType === 1) out.push(assigned[ai]! as Element);
        }
      } else {
        out.push(node as Element);
      }
    }
    return out;
  }
  function flatDescendants(root: Element | null | undefined, out: Element[], depth: number): Element[] {
    if (root === null || root === undefined || depth > 64) return out;
    var children = flatChildren(root);
    for (var index = 0; index < children.length; index++) {
      out.push(children[index]!);
      flatDescendants(children[index]!, out, depth + 1);
    }
    return out;
  }
