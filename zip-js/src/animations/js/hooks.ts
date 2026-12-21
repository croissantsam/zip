  // ----- The SVG hook -----------------------------------------------------

  function animatedValue(element: BasicElement | null | undefined, name: unknown): string | null {
    if (!element || typeof element !== 'object' || element.nodeType !== 1) return null;
    var prop = hookName(name);
    var value = webAnimationValue(element, prop);
    if (value !== null && value !== undefined) return value;
    if ((globalThis.__zipSkipCssAnimationLookup as unknown as boolean) === true) return null;
    value = cssAnimationValue(element, prop);
    if (value !== null && value !== undefined) return value;
    value = transitionValue(element, prop);
    if (value !== null && value !== undefined) return value;
    var last = LAST.get(element);
    if (last === undefined) {
      last = Object.create(null) as Record<string, string>;
      LAST.set(element, last);
    }
    last![prop] = attributeOrInline(element, prop);
    return null;
  }

  (globalThis as unknown as { __zipSvgAnimatedValue: unknown }).__zipSvgAnimatedValue = animatedValue;
  (globalThis as unknown as { __zipElementHasAnimations: unknown }).__zipElementHasAnimations = function (element: object) {
    if (WA.get(element) !== undefined) return true;
    if (TRANSITIONS.get(element) !== undefined) return true;
    return false;
  };
  (globalThis as unknown as { __zipAnimationHelpers: unknown }).__zipAnimationHelpers = {
    parseColorValue: parseColorValue,
    formatColorValue: formatColorValue,
    parseNumericValue: parseNumericValue,
    parseNumericList: parseNumericList,
    interpolateValues: interpolateValues,
    addValues: addValues,
    parseTime: parseTime,
    parseEasing: parseEasing,
    formatNumber: formatNumber,
    splitList: splitList,
    toPxToken: toPxToken,
    inlineMap: inlineMap,
    attributeOrInline: attributeOrInline
  };

  defineAnimationAccessors();
  installAnimate();
  installTransitionHook();
})();
