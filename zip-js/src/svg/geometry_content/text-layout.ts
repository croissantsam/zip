  function layoutChildren(element: Element, parentCtx: TextContext | null, state: PositionState, runs: TextRun[]): TextCluster[] {
    var font = fontOf(element, parentCtx ? parentCtx.font : null);
    var ctx = {
      font: font,
      writingMode: writingModeOf(element, parentCtx),
      direction: directionOf(element, parentCtx),
      orientation: orientationOf(element, parentCtx)
    };
    var fontSize = font.size;
    var lists = {
      x: numberList(element, 'x', fontSize),
      y: numberList(element, 'y', fontSize),
      dx: numberList(element, 'dx', fontSize),
      dy: numberList(element, 'dy', fontSize),
      rotate: numberList(element, 'rotate', fontSize)
    };
    if (lists.x !== null) state.x = lists.x[0]!;
    if (lists.y !== null) state.y = lists.y[0]!;
    var localChars = 0;
    var clusters: TextCluster[] = [];
    var children = element.childNodes;
    if (children !== null && children !== undefined) {
      for (var index = 0; index < children.length; index++) {
        var node = children[index]!;
        if (node.nodeType === 3) {
          var text = normalizeTextNode(element, node);
          if (text === '') continue;
          var groups = textClusters(text, font);
          var run: TextRun = {node: node, text: text, element: element, font: font, chars: [], onPath: false};
          for (var g = 0; g < groups.length; g++) {
            var cluster = groups[g]!;
            var ci = localChars + cluster.start;
            if (lists.x !== null && ci < lists.x.length) state.x = lists.x[ci]!;
            if (lists.y !== null && ci < lists.y.length) state.y = lists.y[ci]!;
            if (lists.dx !== null && ci < lists.dx.length) state.x += lists.dx[ci]!;
            if (lists.dy !== null && ci < lists.dy.length) state.y += lists.dy[ci]!;
            var rotation = lists.rotate !== null && ci < lists.rotate.length
              ? lists.rotate[ci]! : 0;
            cluster.x = state.x;
            cluster.y = state.y;
            cluster.character = text.charAt(cluster.start);
            cluster.rotation = rotation;
            cluster.orientationRotation = orientationRotationFor(text.charAt(cluster.start), ctx);
            cluster.spacing = spacingAfter(element, text.charAt(cluster.start), font);
            cluster.element = element;
            cluster.font = font;
            cluster.writingMode = ctx.writingMode;
            cluster.direction = ctx.direction;
            cluster.orientation = ctx.orientation;
            cluster.run = run;
            var directionVector = baseDirection(ctx.writingMode, ctx.direction);
            var step = cluster.advance + cluster.spacing!;
            state.x += directionVector.x * step;
            state.y += directionVector.y * step;
            for (var inside = cluster.start + 1; inside < cluster.end; inside++) {
              var innerIndex = localChars + inside;
              if (lists.dx !== null && innerIndex < lists.dx.length) state.x += lists.dx[innerIndex]!;
              if (lists.dy !== null && innerIndex < lists.dy.length) state.y += lists.dy[innerIndex]!;
            }
            clusters.push(cluster);
            run.chars.push(cluster as unknown as TextChar);
          }
          localChars += text.length;
          runs.push(run);
        } else if (node.nodeType === 1 && (node as Element).namespaceURI === SVG_NS) {
          if ((node as Element).localName === 'textPath') {
            var geometry = resolveTextPathGeometry(node as Element);
            var total = geometry === null || !API.geometryTotal ? 0 : API.geometryTotal(geometry);
            var startRaw = attributeValue(node as Element, 'startOffset');
            var startOffset = 0;
            if (startRaw !== null && startRaw !== undefined && String(startRaw).trim() !== '') {
              var offsetText = String(startRaw).trim();
              var parsedOffset = parseNumberText(offsetText, total);
              if (parsedOffset !== null) {
                if (offsetText.charAt(offsetText.length - 1) !== '%') {
                  var declaredLength = geometry !== null && geometry !== undefined
                    ? (geometry as { declaredPathLength?: number }).declaredPathLength : undefined;
                  if (declaredLength! > 0) {
                    parsedOffset = parsedOffset * total / declaredLength!;
                  } else if (declaredLength! === 0 && parsedOffset !== 0) {
                    parsedOffset = total;
                  }
                }
                startOffset = parsedOffset;
              }
            }
            var pathFont = fontOf(node as Element, font);
            var pathText = collectTextContent(node as Element);
            var charCount = pathText.length;
            var naturalAdvance = pathFont.advance;
            var shaped = textClusters(pathText, pathFont);
            var advances: number[] = [];
            for (var pc = 0; pc < charCount; pc++) advances.push(0);
            for (var sc = 0; sc < shaped.length; sc++) {
              advances[shaped[sc]!.start]! += shaped[sc]!.advance;
            }
            var naturalWidth = 0;
            for (var pw = 0; pw < advances.length; pw++) naturalWidth += advances[pw]!;
            var textLengthRaw = attributeValue(node as Element, 'textLength');
            var textLength = textLengthRaw === null || textLengthRaw === undefined
              ? null : parseNumberText(String(textLengthRaw).trim(), naturalWidth);
            var hasTextLength = textLength !== null && textLength >= 0;
            var adjust = String(attributeValue(node as Element, 'lengthAdjust') || 'spacing').trim();
            var gap = 0;
            var renderedWidth = naturalWidth;
            if (hasTextLength) {
              if (adjust === 'spacingAndGlyphs') {
                var scale = naturalWidth > 0 ? textLength! / naturalWidth : 1;
                for (var ps = 0; ps < advances.length; ps++) advances[ps]! *= scale;
                renderedWidth = textLength!;
              } else if (charCount > 1) {
                gap = (textLength! - naturalWidth) / (charCount - 1);
                renderedWidth = textLength!;
              }
            }
            var anchor = inheritedAttribute(node as Element, 'text-anchor', 'start');
            var rtl = ctx.direction === 'rtl';
            if (anchor === 'middle') startOffset -= renderedWidth / 2;
            else if (anchor === 'start') { if (rtl) startOffset -= renderedWidth; }
            else if (anchor === 'end') { if (!rtl) startOffset -= renderedWidth; }
            var pathContext: PathContext = {geometry: geometry, total: total, distance: startOffset,
                               advance: naturalAdvance!, advances: advances, gap: gap};
            layoutPathChildren(node as Element, {font: pathFont}, pathContext, runs, ctx, lists.rotate,
              {index: localChars});
            localChars += charCount;
          } else {
            var childClusters = layoutChildren(node as Element, ctx, state, runs);
            clusters = clusters.concat(childClusters);
            for (var cc = 0; cc < childClusters.length; cc++) {
              localChars += childClusters[cc]!.end - childClusters[cc]!.start;
            }
          }
        }
      }
    }
    if (element.localName !== 'textPath') {
      var lengthRaw = attributeValue(element, 'textLength');
      if (lengthRaw !== null && lengthRaw !== undefined && String(lengthRaw).trim() !== '') {
        applyTextLength(clusters, ctx, state, lengthRaw, attributeValue(element, 'lengthAdjust'));
      }
    }
    return clusters;
  }
  function finalizeCluster(cluster: TextCluster): void {
    var font = cluster.font!;
    if (cluster.writingMode === 'horizontal-tb' &&
        cluster.visualStart !== undefined && !(cluster.rotation)) {
      cluster.x = cluster.visualStart;
      cluster.endX = cluster.visualEnd;
      cluster.endY = cluster.y;
      var bidiShift = baselineOffset(cluster.element!, font);
      cluster.box = {
        x: Math.min(cluster.x!, cluster.endX!),
        y: cluster.y! + bidiShift - font.size * 0.8,
        width: cluster.advance,
        height: font.size
      };
      return;
    }
    var base = baseDirection(cluster.writingMode!, cluster.direction!);
    var radians = (cluster.rotation || 0) * Math.PI / 180;
    var cos = Math.cos(radians), sin = Math.sin(radians);
    var dirX = base.x * cos - base.y * sin;
    var dirY = base.x * sin + base.y * cos;
    cluster.endX = cluster.x! + dirX * cluster.advance;
    cluster.endY = cluster.y! + dirY * cluster.advance;
    var ascent = font.size * 0.8;
    var descent = font.size * 0.2;
    if (cluster.rotation) {
      var angle = Math.atan2(dirY, dirX) * 180 / Math.PI;
      cluster.box = glyphBox({x: cluster.x!, y: cluster.y!},
        {x: cluster.endX, y: cluster.endY!}, angle, ascent, descent);
      return;
    }
    var shift = baselineOffset(cluster.element!, font);
    if (cluster.writingMode === 'horizontal-tb') {
      cluster.box = {
        x: Math.min(cluster.x!, cluster.endX!),
        y: cluster.y! + shift - ascent,
        width: cluster.advance,
        height: ascent + descent
      };
    } else {
      cluster.box = {
        x: cluster.x!,
        y: Math.min(cluster.y!, cluster.endY!),
        width: font.size,
        height: cluster.advance
      };
    }
  }
  function finalizeRuns(runs: TextRun[]): void {
    for (var r = 0; r < runs.length; r++) {
      var run = runs[r]!;
      if (run.onPath) continue;
      var chars: TextChar[] = [];
      var text = run.text;
      for (var g = 0; g < run.chars.length; g++) {
        var cluster = run.chars[g]! as unknown as TextCluster;
        finalizeCluster(cluster);
        for (var ci = cluster.start; ci < cluster.end; ci++) {
          chars.push({char: text.charAt(ci),
            x: cluster.x!, y: cluster.y!,
            endX: cluster.endX!, endY: cluster.endY!,
            rotation: (cluster.orientationRotation || 0) + (cluster.rotation || 0),
            advance: cluster.advance,
            length: ci === cluster.start
              ? cluster.advance! + (cluster.spacing || 0) : 0,
            box: cluster.box! ,
            run: run});
        }
      }
      run.chars = chars;
    }
  }
  function textAnchorOf(element: Element): string {
    var value = computedStyleValue(element, 'text-anchor') ||
      styleValue(element, 'text-anchor') || inheritedAttribute(element, 'text-anchor', 'start');
    return String(value || 'start').trim().toLowerCase();
  }
  function finishTextLayout(root: Element, clusters: TextCluster[]): void {
    if (clusters.length === 0) return;
    var total = 0;
    var anyRtl = false;
    var horizontal = true;
    for (var i = 0; i < clusters.length; i++) {
      total += clusters[i]!.advance + (clusters[i]!.spacing || 0);
      var character = clusters[i]!.character !== undefined
        ? clusters[i]!.character! : '';
      if (isRtlCharacter(character)) anyRtl = true;
      if (clusters[i]!.writingMode !== 'horizontal-tb') horizontal = false;
    }
    if (!horizontal) return;
    var baseRtl = directionOf(root, null) === 'rtl';
    var anchor = textAnchorOf(root);
    var shift = 0;
    if (anchor === 'middle') shift = baseRtl ? total / 2 : -total / 2;
    else if (anchor === 'end') shift = baseRtl ? total : -total;
    if (baseRtl || anyRtl) {
      var firstX = clusters[0]!.x!;
      var lineLeft = baseRtl ? firstX - total : firstX;
      var synthetic = '';
      for (var c = 0; c < clusters.length; c++) {
        synthetic += clusters[c]!.character !== undefined
          ? clusters[c]!.character! : ' ';
      }
      assignVisualPositions(clusters, synthetic, baseRtl, lineLeft);
      for (var b = 0; b < clusters.length; b++) {
        clusters[b]!.visualStart = clusters[b]!.visualStart! + shift;
        clusters[b]!.visualEnd = clusters[b]!.visualEnd! + shift;
        clusters[b]!.visualLeft = clusters[b]!.visualLeft! + shift;
      }
    } else if (shift !== 0) {
      for (var s = 0; s < clusters.length; s++) clusters[s]!.x = clusters[s]!.x! + shift;
    }
  }
  function buildTextLayout(element: Element): TextLayout {
    var root = element;
    if (element.localName !== 'text') {
      var ancestor: Element | null | undefined = element.parentNode as Element | null | undefined;
      while (ancestor !== null && ancestor !== undefined && ancestor.nodeType === 1) {
        if (ancestor.localName === 'text') {
          root = ancestor;
          break;
        }
        ancestor = ancestor.parentNode as Element | null | undefined;
      }
    }
    var signature = textLayoutSignatureOf(root);
    var cached = TEXT_LAYOUT_CACHE.get(root);
    if (cached !== undefined && cached.signature === signature) return cached.layout;
    var runs: TextRun[] = [];
    var state: PositionState = {x: 0, y: 0};
    var clusters = layoutChildren(root, null, state, runs);
    finishTextLayout(root, clusters);
    finalizeRuns(runs);
    var layout = {root: root, runs: runs};
    TEXT_LAYOUT_CACHE.set(root, {signature: signature, layout: layout});
    return layout;
  }
  function runsFor(element: Element): { layout: TextLayout; runs: TextRun[] } {
    var layout = buildTextLayout(element);
    var selected: TextRun[] = [];
    for (var index = 0; index < layout.runs.length; index++) {
      var run = layout.runs[index]!;
      if (isInside(run.node, element) || isInside(run.element, element)) {
        selected.push(run);
      }
    }
    return {layout: layout, runs: selected};
  }
  function textBox(element: Element): BoxRect | null {
    var selected = runsFor(element).runs;
    var result: BoxRect | null = null;
    for (var index = 0; index < selected.length; index++) {
      var chars = selected[index]!.chars;
      for (var c = 0; c < chars.length; c++) {
        result = unionBox(result, chars[c]!.box) as BoxRect | null;
      }
    }
    return result;
  }
  function textChars(element: Element): TextChar[] {
    var selected = runsFor(element).runs;
    var chars: TextChar[] = [];
    for (var index = 0; index < selected.length; index++) {
      for (var c = 0; c < selected[index]!.chars.length; c++) {
        chars.push(selected[index]!.chars[c]!);
      }
    }
    return chars;
  }
  function htmlTextRangeRect(startNode: Node, startOffset: number, endNode: Node, endOffset: number): { x: number; y: number; width: number; height: number } | null {
    var parent = startNode.parentElement || startNode.parentNode;
    if (!parent || parent.nodeType !== 1 || (parent as Element).namespaceURI !== 'http://www.w3.org/1999/xhtml') {
      return null;
    }
    if (startNode === endNode) {
      var layout = htmlTextLayout(parent as Element);
      var text = String((startNode as CharacterData).data === undefined ? startNode.textContent : (startNode as CharacterData).data);
      var baseOffset = 0;
      if (String(parent.textContent || '') !== text) {
        var siblings = parent.childNodes;
        var offset = 0;
        for (var s = 0; s < siblings.length; s++) {
          if (siblings[s] === startNode) break;
          if (siblings[s]!.nodeType === 3) {
            offset += String((siblings[s] as CharacterData).data || siblings[s]!.textContent || '').length;
          }
        }
        baseOffset = offset;
      }
      var start = Number(startOffset) || 0;
      var end = Number(endOffset) || 0;
      if (start > end) { var swap = start; start = end; end = swap; }
      var minLeft = Infinity, maxRight = -Infinity;
      for (var index = start; index < end; index++) {
        var cell = layout.cells[baseOffset + index];
        if (cell === undefined) continue;
        if (cell.left < minLeft) minLeft = cell.left;
        if (cell.left + cell.width > maxRight) maxRight = cell.left + cell.width;
      }
      if (minLeft === Infinity) { minLeft = 0; maxRight = 0; }
      var rect = typeof (parent as Element).getBoundingClientRect === 'function'
        ? (parent as Element).getBoundingClientRect() : null;
      return {
        x: (rect ? rect.x : 0) + minLeft,
        y: rect ? rect.y : 0,
        width: maxRight - minLeft,
        height: rect && rect.height > 0 ? rect.height : layout.height
      };
    }
    var font = inheritedFont(parent as Element);
    function measure(node: Node, from: number, to: number): number {
      var text = String((node as CharacterData).data === undefined ? node.textContent : (node as CharacterData).data);
      var width = 0;
      var clusters = textClusters(text, font);
      for (var index = 0; index < clusters.length; index++) {
        var cluster = clusters[index]!;
        if (cluster.end <= from || cluster.start >= to) continue;
        var ratio = 1;
        if (cluster.start < from || cluster.end > to) {
          ratio = Math.max(0, Math.min(cluster.end, to) - Math.max(cluster.start, from)) /
            (cluster.end - cluster.start);
        }
        width += cluster.advance * ratio;
      }
      return width;
    }
    var startOffsetNumber = Number(startOffset) || 0;
    var endOffsetNumber = Number(endOffset) || 0;
    var width = 0;
    width += measure(startNode, startOffsetNumber, String((startNode as CharacterData).data || '').length);
    width += measure(endNode, 0, endOffsetNumber);
    var parentRect = typeof (parent as Element).getBoundingClientRect === 'function'
      ? (parent as Element).getBoundingClientRect() : null;
    return {
      x: parentRect ? parentRect.x : 0,
      y: parentRect ? parentRect.y : 0,
      width: width,
      height: parentRect && parentRect.height > 0 ? parentRect.height : font.size
    };
  }
  (globalThis as unknown as { __zipSvgHtmlTextLayout: unknown }).__zipSvgHtmlTextLayout = htmlTextLayout;
  (globalThis as unknown as { __zipSvgHtmlInlineWidth: unknown }).__zipSvgHtmlInlineWidth = function (element: Element) {
    return htmlTextLayout(element).width;
  };
  function rangeClientRect(startNode: Node | null | undefined, startOffset: number, endNode: Node | null | undefined, endOffset: number): BoxRect | null {
    if (!startNode || !endNode || startNode.nodeType !== 3 || endNode.nodeType !== 3) return null;
    var textElement: Node | null | undefined = startNode.parentNode;
    while (textElement && textElement.nodeType === 1 && (textElement as Element).localName !== 'text') {
      textElement = textElement.parentNode;
    }
    if (!textElement || textElement.nodeType !== 1) {
      return htmlTextRangeRect(startNode, startOffset, endNode as Node, endOffset);
    }
    var layout = buildTextLayout(textElement as Element);
    var startIndex = -1, endIndex = -1;
    for (var index = 0; index < layout.runs.length; index++) {
      if (layout.runs[index]!.node === startNode) startIndex = index;
      if (layout.runs[index]!.node === endNode) endIndex = index;
    }
    if (startIndex < 0 || endIndex < 0 || endIndex < startIndex) return null;
    var result: BoxRect | null = null;
    for (var r = startIndex; r <= endIndex; r++) {
      var run = layout.runs[r]!;
      var from = r === startIndex ? Number(startOffset) || 0 : 0;
      var to = r === endIndex ? Number(endOffset) || 0 : run.text.length;
      if (from < 0) from = 0;
      if (to > run.text.length) to = run.text.length;
      for (var c = from; c < to; c++) {
        result = unionBox(result, run.chars[c]!.box) as BoxRect | null;
      }
    }
    if (result === null) return null;
    if (typeof (textElement as Element & { getScreenCTM(): DOMMatrix | null }).getScreenCTM === 'function') {
      var matrix = (textElement as Element & { getScreenCTM(): DOMMatrix | null }).getScreenCTM();
      if (matrix !== null && matrix !== undefined) {
        var points = [
          [result.x, result.y],
          [result.x + result.width, result.y],
          [result.x, result.y + result.height],
          [result.x + result.width, result.y + result.height]
        ];
        var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (var p = 0; p < points.length; p++) {
          var x = matrix.a * points[p]![0]! + matrix.c * points[p]![1]! + matrix.e;
          var y = matrix.b * points[p]![0]! + matrix.d * points[p]![1]! + matrix.f;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
        return {x: minX, y: minY, width: maxX - minX, height: maxY - minY};
      }
    }
    return {x: result.x, y: result.y, width: result.width, height: result.height};
  }

  var INTRINSIC_CACHE: Map<string, ImageSize | null> = new Map();

