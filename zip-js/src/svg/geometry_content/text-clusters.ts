  function textClusters(text: string, font: SvgFont): TextCluster[] {
    var clusters: TextCluster[] = [];
    var shaping = !font.ahem && font.letterSpacing === 0;
    var latoLigatures = shaping && font.ligatures !== false && font.lato && LATO !== null;
    var legacyLigatures = shaping && font.ligatures !== false && !font.lato;
    var index = 0;
    while (index < text.length) {
      var start = index;
      var character = text.charAt(index);
      if (latoLigatures) {
        var latoMatch: {length: number; width: number} | null = null;
        var candidates = ['ffi', 'ffl', 'ff', 'fi', 'fl'];
        for (var candidate = 0; candidate < candidates.length; candidate++) {
          var piece = candidates[candidate]!;
          if (text.substr(index, piece.length) === piece) {
            var ligatureWidth = LATO!.ligature(piece);
            if (ligatureWidth !== undefined) {
              latoMatch = {length: piece.length, width: ligatureWidth};
              break;
            }
          }
        }
        if (latoMatch !== null) {
          clusters.push({start: start, end: start + latoMatch.length,
            advance: latoMatch.width * font.size});
          index += latoMatch.length;
          continue;
        }
      } else if (legacyLigatures) {
        var three = text.substr(index, 3);
        var two = text.substr(index, 2);
        if (three === 'ffi' || three === 'ffl') {
          var threeSum = glyphWidth(font, three.charAt(0)) +
            glyphWidth(font, three.charAt(1)) + glyphWidth(font, three.charAt(2));
          clusters.push({start: start, end: start + 3, advance: threeSum * 0.72});
          index += 3;
          continue;
        }
        if (two === 'fi' || two === 'fl' || two === 'ff') {
          var twoSum = glyphWidth(font, two.charAt(0)) + glyphWidth(font, two.charAt(1));
          clusters.push({start: start, end: start + 2, advance: twoSum * 0.72});
          index += 2;
          continue;
        }
      }
      index++;
      while (index < text.length) {
        var nextCode = text.charCodeAt(index);
        if (isCombiningMark(nextCode) || isDependentVowel(nextCode)) {
          index++;
          continue;
        }
        break;
      }
      clusters.push({start: start, end: index, advance: glyphWidth(font, character)});
    }
    if (shaping && font.kerning !== false && font.lato && LATO !== null) {
      for (var k = 0; k + 1 < clusters.length; k++) {
        var left = text.charAt(clusters[k]!.end - 1);
        var right = text.charAt(clusters[k + 1]!.start);
        clusters[k]!.advance += LATO!.kerning(left, right) * font.size;
      }
    }
    return clusters;
  }
  function isRtlCharacter(character: string): boolean {
    var code = character.charCodeAt(0);
    return (code >= 0x0590 && code <= 0x05ff) ||
      (code >= 0x0600 && code <= 0x08ff) ||
      (code >= 0xfb1d && code <= 0xfdff) ||
      (code >= 0xfe70 && code <= 0xfeff);
  }
  function bidiVisualOrder(clusters: TextCluster[], text: string, rtl: boolean): number[] {
    var count = clusters.length;
    var order: number[] = [];
    for (var i = 0; i < count; i++) order.push(i);
    if (count <= 1) return order;
    var classes: number[] = [];
    for (var c = 0; c < count; c++) {
      var ch = clusters[c]!.character !== undefined
        ? clusters[c]!.character! : text.charAt(clusters[c]!.start);
      if (isRtlCharacter(ch)) classes.push(1);
      else if (/[A-Za-z0-9\u00c0-\u02ff]/.test(ch)) classes.push(2);
      else classes.push(0);
    }
    var base = rtl ? 1 : 2;
    var index = 0;
    while (index < count) {
      if (classes[index] !== 0) { index++; continue; }
      var start = index;
      while (index < count && classes[index] === 0) index++;
      var end = index;
      var before: number | null = null, after: number | null = null;
      for (var p = start - 1; p >= 0; p--) {
        if (classes[p] !== 0) { before = classes[p]!; break; }
      }
      for (var q = end; q < count; q++) {
        if (classes[q] !== 0) { after = classes[q]!; break; }
      }
      var resolved: number = before !== null && after !== null && before === after
        ? before : base;
      for (var r = start; r < end; r++) classes[r] = resolved;
    }
    function levelOf(value: number): number {
      if (value === 1) return 1;
      if (rtl) return 2;
      return 0;
    }
    var levels: number[] = [];
    var highest = 0;
    for (var l = 0; l < count; l++) {
      var level = levelOf(classes[l]!);
      levels.push(level);
      if (level > highest) highest = level;
    }
    for (var level = highest; level >= 1; level--) {
      var pos = 0;
      while (pos < count) {
        if (levels[order[pos]!]! >= level) {
          var begin = pos;
          while (pos < count && levels[order[pos]!]! >= level) pos++;
          for (var a = begin, b = pos - 1; a < b; a++, b--) {
            var swap = order[a]!;
            order[a] = order[b]!;
            order[b] = swap;
          }
        } else {
          pos++;
        }
      }
    }
    return order;
  }
  function assignVisualPositions(clusters: TextCluster[], text: string, rtl: boolean, lineLeft: number): void {
    var order = bidiVisualOrder(clusters, text, rtl);
    var cursor = lineLeft;
    for (var o = 0; o < order.length; o++) {
      var cluster = clusters[order[o]!]!;
      var advance = cluster.advance;
      var character = cluster.character !== undefined
        ? cluster.character : text.charAt(cluster.start);
      var charRtl = isRtlCharacter(character);
      cluster.visualStart = charRtl ? cursor + advance : cursor;
      cluster.visualEnd = charRtl ? cursor : cursor + advance;
      cluster.visualLeft = cursor;
      cursor += advance + (cluster.spacing || 0);
    }
  }
  function htmlDirection(element: Element): string {
    var attribute = element.getAttribute && element.getAttribute('dir');
    if (attribute !== null && attribute !== undefined && String(attribute).trim() !== '') {
      return String(attribute).trim().toLowerCase() === 'rtl' ? 'rtl' : 'ltr';
    }
    if (typeof (element as HTMLElement).dir === 'string' && (element as HTMLElement).dir !== '') {
      return (element as HTMLElement).dir.toLowerCase() === 'rtl' ? 'rtl' : 'ltr';
    }
    var value = computedStyleValue(element, 'direction') || styleValue(element, 'direction');
    return value !== null && String(value).trim().toLowerCase() === 'rtl' ? 'rtl' : 'ltr';
  }
  var HTML_LAYOUT_CACHE: WeakMap<Element, HtmlLayoutCache> = new WeakMap();
  var TEXT_LAYOUT_CACHE: WeakMap<Element, TextLayoutCache> = new WeakMap();
  var LAYOUT_ATTRIBUTES = ['class', 'style', 'dir', 'direction', 'x', 'y', 'dx', 'dy',
    'rotate', 'text-anchor', 'textLength', 'lengthAdjust', 'writing-mode',
    'dominant-baseline', 'text-orientation', 'startOffset', 'href', 'path',
    'letter-spacing', 'display'];
  function elementSignaturePart(element: Element): string {
    var out = '<' + (element.localName || '');
    if (typeof element.getAttribute === 'function') {
      for (var a = 0; a < LAYOUT_ATTRIBUTES.length; a++) {
        var name = LAYOUT_ATTRIBUTES[a]!;
        var value = typeof API.attributeText === 'function'
          ? API.attributeText(element, name) : element.getAttribute(name);
        if (value !== null && value !== undefined) out += ' ' + name + '=' + value;
      }
    }
    return out;
  }
  function htmlLayoutSignatureOf(element: Element): string {
    var out = '';
    var ancestor: Element | null | undefined = element.parentNode as Element | null | undefined;
    var depth = 0;
    while (ancestor !== null && ancestor !== undefined && ancestor.nodeType === 1 && depth < 2) {
      if (typeof ancestor.getAttribute === 'function') {
        out += (ancestor.getAttribute('class') || '') + '\u0001' +
          (ancestor.getAttribute('style') || '') + '\u0001' +
          (ancestor.getAttribute('dir') || '') + '\u0001' +
          (ancestor.getAttribute('direction') || '') + '\u0002';
      }
      ancestor = ancestor.parentNode as Element | null | undefined;
      depth++;
    }
    function walk(node: Node) {
      if (node.nodeType === 3) {
        out += '|' + String((node as CharacterData).data === undefined ? node.textContent : (node as CharacterData).data);
        return;
      }
      if (node.nodeType !== 1) return;
      if (typeof (node as Element).getAttribute === 'function') {
        out += '<' + ((node as Element).localName || '') + '\u0001' +
          ((node as Element).getAttribute('class') || '') + '\u0001' +
          ((node as Element).getAttribute('style') || '') + '\u0001' +
          ((node as Element).getAttribute('dir') || '') + '\u0001' +
          ((node as Element).getAttribute('direction') || '');
      }
      var children = node.childNodes;
      if (children !== null && children !== undefined) {
        for (var c = 0; c < children.length; c++) walk(children[c]!);
      }
      out += '>';
    }
    walk(element);
    return out;
  }
  function textLayoutSignatureOf(element: Element): string {
    var out = '';
    var ancestor: Element | null | undefined = element.parentNode as Element | null | undefined;
    var depth = 0;
    while (ancestor !== null && ancestor !== undefined && ancestor.nodeType === 1 && depth < 8) {
      if (typeof ancestor.getAttribute === 'function') {
        out += (ancestor.getAttribute('class') || '') + '\u0001' +
          (ancestor.getAttribute('style') || '') + '\u0001' +
          (ancestor.getAttribute('direction') || '') + '\u0001' +
          (ancestor.getAttribute('writing-mode') || '') + '\u0002';
      }
      ancestor = ancestor.parentNode as Element | null | undefined;
      depth++;
    }
    function walk(node: Node) {
      if (node.nodeType === 3) {
        out += '|' + String((node as CharacterData).data === undefined ? node.textContent : (node as CharacterData).data);
        return;
      }
      if (node.nodeType !== 1) return;
      out += elementSignaturePart(node as Element);
      if ((node as Element).localName === 'textPath') {
        var href = typeof API.attributeText === 'function'
          ? API.attributeText(node, 'href') : (node as Element).getAttribute('href');
        if (href === null || href === undefined) {
          try { href = (node as Element).getAttributeNS(XLINK_NS, 'href'); } catch (error) { href = null; }
          if (href === null || href === undefined) href = (node as Element).getAttribute('xlink:href');
        }
        if (href !== null && href !== undefined) {
          var link = String(href).trim();
          if (link.charAt(0) === '#') {
            var target = resolveElementById(node as Element, link.slice(1));
            if (target !== null && typeof target.getAttribute === 'function') {
              var targetAttrs = ['d', 'transform'];
              for (var ta = 0; ta < targetAttrs.length; ta++) {
                var targetValue = typeof API.attributeText === 'function'
                  ? API.attributeText(target, targetAttrs[ta]!)
                  : target.getAttribute(targetAttrs[ta]!);
                if (targetValue !== null && targetValue !== undefined) {
                  out += ' ' + targetAttrs[ta] + '=' + targetValue;
                }
              }
            }
          }
        }
      }
      var children = node.childNodes;
      if (children !== null && children !== undefined) {
        for (var c = 0; c < children.length; c++) walk(children[c]!);
      }
      out += '>';
    }
    walk(element);
    return out;
  }
  function htmlTextLayout(element: Element) {
    var signature = htmlLayoutSignatureOf(element);
    var cached = HTML_LAYOUT_CACHE.get(element) as HtmlLayoutCache | undefined;
    if (cached !== undefined && cached.signature === signature) return cached.layout;
    var font = inheritedFont(element);
    var text = String(element.textContent === null || element.textContent === undefined
      ? '' : element.textContent);
    var clusters = textClusters(text, font);
    for (var i = 0; i < clusters.length; i++) {
      var cluster = clusters[i]!;
      cluster.character = text.charAt(cluster.start);
      cluster.spacing = font.letterSpacing! +
        (cluster.character === ' ' ? font.wordSpacing! : 0);
    }
    var total = 0;
    for (var t = 0; t < clusters.length; t++) total += clusters[t]!.advance + clusters[t]!.spacing!;
    var baseRtl = htmlDirection(element) === 'rtl';
    var order = bidiVisualOrder(clusters, text, baseRtl);
    var cursor = 0;
    var cells: Array<{left: number; width: number} | undefined> = new Array(text.length);
    for (var o = 0; o < order.length; o++) {
      var current = clusters[order[o]!]!;
      var left = cursor;
      for (var ci = current.start; ci < current.end; ci++) {
        cells[ci] = {left: left, width: ci === current.start ? current.advance : 0};
      }
      cursor += current.advance + current.spacing!;
    }
    var layout = {width: total, height: font.size, font: font, cells: cells};
    HTML_LAYOUT_CACHE.set(element, {signature: signature, layout: layout} as HtmlLayoutCache);
    return layout;
  }
  function collectTextContent(element: Element): string {
    var out = '';
    function walk(node: Node | null | undefined) {
      if (node === null || node === undefined) return;
      if (node.nodeType === 3) {
        out += normalizeTextNode(node.parentNode as Element, node);
        return;
      }
      if (node.nodeType !== 1 && node.nodeType !== 11) return;
      if (node.nodeType === 1 && (SKIP_CHARS as Record<string, boolean>)[String((node as Element).localName)] === true) return;
      var children = node.childNodes;
      if (children !== null && children !== undefined) {
        for (var index = 0; index < children.length; index++) walk(children[index]!);
      }
    }
    walk(element);
    return out;
  }
  var SKIP_CHARS = {desc: true, title: true, metadata: true};
  function normalizeTextNode(element: Element, node: Node): string {
    var content = node.textContent;
    if (content === null || content === undefined) return '';
    var text = String(content).replace(/[\t\n\r ]+/g, ' ');
    var parent = node.parentNode;
    if (parent !== null && parent !== undefined) {
      var siblings = parent.childNodes;
      var hasBefore = false, hasAfter = false;
      for (var i = 0; i < siblings.length; i++) {
        var sibling = siblings[i]!;
        if (sibling === node) continue;
        if (sibling.nodeType === 3) {
          if (String((sibling as CharacterData).data === undefined ? sibling.textContent : (sibling as CharacterData).data) !== '') {
            if (i < indexOfNode(siblings, node)) hasBefore = true;
            else hasAfter = true;
          }
        } else if (sibling.nodeType === 1 && (SKIP_CHARS as Record<string, boolean>)[String((sibling as Element).localName)] !== true) {
          if (i < indexOfNode(siblings, node)) hasBefore = true;
          else hasAfter = true;
        }
      }
      if (!hasBefore) text = text.replace(/^ +/, '');
      if (!hasAfter) text = text.replace(/ +$/, '');
    }
    return text;
  }
  function indexOfNode(list: ArrayLike<Node>, node: Node): number {
    for (var i = 0; i < list.length; i++) if (list[i] === node) return i;
    return -1;
  }
  function layoutPathChildren(parent: Element, fontContext: FontContext, pathContext: PathContext, runs: TextRun[], ctx: TextContext, rotateList: number[] | null, counter: LayoutCounter): void {
    var font = fontOf(parent, fontContext.font);
    var children = parent.childNodes;
    if (children === null || children === undefined) return;
    for (var index = 0; index < children.length; index++) {
      var node = children[index]!;
      if (node.nodeType === 3) {
        var text = normalizeTextNode(parent, node);
        if (text === '') continue;
        var ascent = font.size * 0.8;
        var descent = font.size * 0.2;
        var chars: TextChar[] = [];
        var run: TextRun = {node: node, text: text, element: parent, chars: chars,
                   font: font, onPath: true};
        for (var c = 0; c < text.length; c++) {
          var distance = pathContext.distance;
          var glyphAdvance = pathContext.advances !== undefined &&
            counter.index < pathContext.advances.length
            ? pathContext.advances[counter.index]!
            : (pathContext.glyphAdvance !== undefined
              ? pathContext.glyphAdvance : pathContext.advance);
          var start = geometryPointAt(pathContext.geometry!, distance);
          var end = geometryPointAt(pathContext.geometry!, distance + glyphAdvance);
          if (start === null) start = {x: 0, y: 0};
          if (end === null) end = start;
          if (pathContext.total <= 0) end = start;
          var pathAngle = pathContext.total > 0
            ? geometryRotationAt(pathContext.geometry!, distance) : 0;
          var rotateValue = rotateList !== null && counter.index < rotateList.length
            ? rotateList[counter.index]! : 0;
          var rotation = pathAngle + rotateValue +
            pathRotationDelta(text.charAt(c), ctx);
          counter.index++;
          var box = glyphBox(start, end, rotation, ascent, descent);
          var pathSpacing = spacingAfter(parent, text.charAt(c), font);
          var step = glyphAdvance + pathSpacing + (pathContext.gap || 0);
          chars.push({char: text.charAt(c), x: start.x, y: start.y,
                      endX: end.x, endY: end.y, rotation: rotation,
                      advance: glyphAdvance, length: step,
                      box: box, run: run});
          pathContext.distance += step;
        }
        runs.push(run);
      } else if (node.nodeType === 1 && (node as Element).namespaceURI === SVG_NS) {
        layoutPathChildren(node as Element, {font: font}, pathContext, runs, ctx, rotateList, counter);
      }
    }
  }
  function applyTextLength(clusters: TextCluster[], ctx: TextContext, state: PositionState, rawLength: string | null | undefined, rawAdjust: string | null | undefined): void {
    if (clusters.length === 0) return;
    var natural = 0;
    for (var index = 0; index < clusters.length; index++) natural += clusters[index]!.advance;
    if (!(natural > 0)) return;
    var target = parseNumberText(String(rawLength).trim(), natural);
    if (target === null || !(target >= 0)) return;
    var glyphs = String(rawAdjust || '').trim() === 'spacingAndGlyphs';
    var directionVector = baseDirection(ctx.writingMode, ctx.direction);
    if (glyphs) {
      var scale = target / natural;
      var offset = 0;
      for (var g = 0; g < clusters.length; g++) {
        var cluster = clusters[g]!;
        var shift = offset * (scale - 1);
        cluster.x = cluster.x! + directionVector.x * shift;
        cluster.y = cluster.y! + directionVector.y * shift;
        offset += cluster.advance;
        cluster.advance *= scale;
      }
    } else if (clusters.length > 1) {
      var gap = (target - natural) / (clusters.length - 1);
      var moved = 0;
      for (var s = 0; s < clusters.length; s++) {
        if (s > 0) moved += gap;
        clusters[s]!.x = clusters[s]!.x! + directionVector.x * moved;
        clusters[s]!.y = clusters[s]!.y! + directionVector.y * moved;
      }
    }
    var delta = target - natural;
    state.x += directionVector.x * delta;
    state.y += directionVector.y * delta;
  }
