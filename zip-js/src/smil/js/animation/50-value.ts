  function smilValue(element: SmilElement, name: unknown): string | null {
    if (!isElement(element) || !isAnimationElement || element.namespaceURI !== SVG_NS) {
      // Still search for animations of HTML? SMIL targets SVG elements.
      if (!isElement(element) || element.namespaceURI !== SVG_NS) return null;
    }
    var attr = normalizeName(name);
    var root = svgRootFor(element);
    if (root === null) return null;
    var time = currentTime(root);
    var animations = allAnimations(root);
    var active: { animation: SmilElement; order: number; start: number }[] = [];
    for (var i = 0; i < animations.length; i++) {
      var animation = animations[i]!;
      var target = targetOf(animation);
      if (target !== element) continue;
      var animatedAttr = animationAttribute(animation);
      if (animatedAttr !== attr) {
        if (animation.localName === 'animateMotion' && attr === 'transform') {
          // handled below
        } else {
          continue;
        }
      }
      var intervalInfo = intervalAt(animation, root, time, 0, false);
      active.push({animation: animation, order: active.length,
        start: intervalInfo === null ? Infinity : intervalInfo.start});
    }
    if (active.length === 0) return null;
    active.sort(function (left, right) {
      if (left.start !== right.start) return left.start - right.start;
      return left.order - right.order;
    });
    var base = baseValue(element, attr);
    var result = null;
    var current = base;
    for (var a = 0; a < active.length; a++) {
      var item = active[a]!.animation;
      var additive = (item.getAttribute('additive') || 'replace').toLowerCase();
      var animationBase = current === '' ? base : current;
      if (additive === 'sum' && attr !== 'transform' &&
          item.localName !== 'animateMotion') animationBase = '0';
      var value: string | null = valueAt(item, element, attr, animationBase, time, root);
      if (value === null) continue;
      if (attr === 'transform' && item.localName === 'animateMotion') {
        if (additive === 'sum' && current !== '' && current !== 'none') {
          current = current + ' ' + value;
        } else if (base !== '' && base !== 'none') {
          current = base + ' ' + value;
        } else {
          current = value;
        }
      } else if (attr === 'transform' && additive === 'sum') {
        if (current !== '' && current !== 'none') {
          current = current + ' ' + value;
        } else {
          current = value;
        }
      } else if (attr === 'transform' && item.localName === 'animateTransform' &&
          item.getAttribute('by') !== null && item.getAttribute('from') === null &&
          item.getAttribute('to') === null && item.getAttribute('values') === null &&
          current !== '' && current !== 'none') {
        current = current + ' ' + value;
      } else if (additive === 'sum' && current !== '') {
        var combined = addAnimationValues(current, value, attr, element);
        if (combined === null) continue;
        current = combined;
      } else {
        current = value;
      }
      result = current;
    }
    return result;
  }

