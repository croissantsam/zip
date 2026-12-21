import { formatNumber, interfaceNamed, parseInteger, parseNumber } from './helpers.ts';
import { makeLength, makeNumber, parseLength } from './number-length.ts';
import { angleState, angleText, makeAngle, makePoint, makeRect } from './angle-rect-point.ts';
import { makeMatrix, makeTransform, matrixState } from './matrix-transform.ts';
import { SVGAnimatedInteger, SVGAnimatedNumber } from './animated.ts';
import type { AngleState } from './number-length.ts';

// Expose the factories for the list and element modules.
(globalThis as unknown as Record<string, unknown>)['__zipSvgInterfaceNamed'] = interfaceNamed;
(globalThis as unknown as Record<string, unknown>)['__zipSvgParseNumber'] = parseNumber;
(globalThis as unknown as Record<string, unknown>)['__zipSvgParseInteger'] = parseInteger;
(globalThis as unknown as Record<string, unknown>)['__zipSvgParseLength'] = parseLength;
(globalThis as unknown as Record<string, unknown>)['__zipSvgFormatNumber'] = formatNumber;
(globalThis as unknown as Record<string, unknown>)['__zipSvgAnimatedNumberPrototype'] =
  SVGAnimatedNumber.prototype;
(globalThis as unknown as Record<string, unknown>)['__zipSvgAnimatedIntegerPrototype'] =
  SVGAnimatedInteger.prototype;
(globalThis as unknown as Record<string, unknown>)['__zipSvgAngleRead'] = function (
  object: object,
) {
  var state = angleState(object);
  return { unitType: state.unitType, valueInSpecifiedUnits: state.valueInSpecifiedUnits };
};
(globalThis as unknown as Record<string, unknown>)['__zipSvgAngleText'] = function (raw: unknown) {
  return angleText(raw as AngleState);
};
(globalThis as unknown as Record<string, unknown>)['__zipSvgMakeLength'] = makeLength;
(globalThis as unknown as Record<string, unknown>)['__zipSvgMakeNumber'] = makeNumber;
(globalThis as unknown as Record<string, unknown>)['__zipSvgMakeAngle'] = makeAngle;
(globalThis as unknown as Record<string, unknown>)['__zipSvgMakeRect'] = makeRect;
(globalThis as unknown as Record<string, unknown>)['__zipSvgMakePoint'] = makePoint;
(globalThis as unknown as Record<string, unknown>)['__zipSvgMakeMatrix'] = makeMatrix;
(globalThis as unknown as Record<string, unknown>)['__zipSvgMakeTransform'] = function (
  matrix: object | null | undefined,
) {
  var object = makeTransform();
  if (matrix !== undefined && matrix !== null) {
    var values = matrixState(matrix);
    globalThis.__zipSvgTransformWriteRaw(object, {
      type: 1,
      angle: 0,
      a: values.a,
      b: values.b,
      c: values.c,
      d: values.d,
      e: values.e,
      f: values.f,
    });
  }
  return object;
};
