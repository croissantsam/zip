// Shared SVG geometry helpers: boxes, transforms, shapes, stroke and image sizing.
import { host as zipHost } from 'zip:host';
(function () {
  'use strict';

  interface Box {
    x: number;
    y: number;
    width: number;
    height: number;
  }
  type Matrix = [number, number, number, number, number, number];
  interface Point {
    x: number;
    y: number;
  }
  interface ShapeItem {
    x: number;
    y: number;
  }
  interface PointList {
    numberOfItems: number;
    getItem(index: number): ShapeItem;
  }
  interface StyleDeclarationLike {
    getPropertyValue(name: string): string | null | undefined;
  }
  interface ViewLike {
    getComputedStyle?: (element: unknown) => StyleDeclarationLike | null;
  }
  interface ShapeElement {
    localName?: string;
    nodeType?: number;
    namespaceURI?: string | null;
    parentNode?: ShapeElement | null;
    getAttribute(name: string): string | null;
    points?: PointList;
    ownerDocument?: { defaultView?: ViewLike | null } | null;
  }
  interface ShapeGeometry {
    box?: Box | null;
    point?: Point;
    subpaths?: unknown[];
  }
  interface TransformScale {
    sx: number;
    sy: number;
    ox: number;
    oy: number;
  }
  interface SvgShapesAPI {
    SVG_NS: string;
    XLINK_NS: string;
    NUMBER: RegExp;
    boxOf: typeof boxOf;
    parseNumberText: typeof parseNumberText;
    attrLength: typeof attrLength;
    attributeText: typeof attributeText;
    presentation: typeof presentation;
    isDisplayNone: typeof isDisplayNone;
    unionTwo: typeof unionTwo;
    intersectBox: typeof intersectBox;
    translateBox: typeof translateBox;
    scaleBox: typeof scaleBox;
    parseNumbers: typeof parseNumbers;
    parseTransform: typeof parseTransform;
    multiplyMatrix: typeof multiplyMatrix;
    installMethod: typeof installMethod;
    transformBox: typeof transformBox;
    elementTransform: typeof elementTransform;
    viewportSize: typeof viewportSize;
    ellipseRadii: typeof ellipseRadii;
    pathData: typeof pathData;
    shapeGeometry: typeof shapeGeometry;
    shapeFillBox: typeof shapeFillBox;
    imageBox: typeof imageBox;
    foreignObjectBox: typeof foreignObjectBox;
    shapeStrokeBox: typeof shapeStrokeBox;
  }

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var XLINK_NS = 'http://www.w3.org/1999/xlink';
  var NUMBER = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/;
  var UNIT_FACTORS: Record<string, number> = {
    '': 1,
    px: 1,
    cm: 96 / 2.54,
    mm: 96 / 25.4,
    in: 96,
    pt: 96 / 72,
    pc: 16,
    em: 16,
    ex: 8,
  };

  function boxOf(x: number, y: number, width: number, height: number): Box {
    return { x: x, y: y, width: width, height: height };
  }
  function parseNumberText(text: unknown, basis?: number): number | null {
    if (text === null || text === undefined) return null;
    var input = String(text).replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '');
    if (input === '') return null;
    var match = NUMBER.exec(input);
    if (match === null) return null;
    var rest = input.slice(match[0].length).replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '');
    var value = Number(match[0]);
    if (!Number.isFinite(value)) return null;
    if (rest === '%') return basis === undefined ? null : (value * basis) / 100;
    var factor = UNIT_FACTORS[rest.toLowerCase()];
    if (factor === undefined) return null;
    return value * factor;
  }
  function animatedValue(element: unknown, name: string): string | null {
    var hook = globalThis.__zipSvgAnimatedValue;
    if (typeof hook !== 'function') return null;
    try {
      var value = hook(element, name);
      if (value === null || value === undefined) return null;
      return String(value);
    } catch (error) {
      return null;
    }
  }
  function attributeText(element: ShapeElement, name: string): string | null {
    var animated = animatedValue(element, name);
    if (animated !== null) return animated;
    return element.getAttribute(name);
  }
  function attrLength(
    element: ShapeElement,
    name: string,
    fallback: number,
    basis?: number,
  ): number {
    var value = parseNumberText(attributeText(element, name), basis);
    return value === null ? fallback : value;
  }
  function presentationLength(
    element: ShapeElement,
    name: string,
    fallback: number,
    basis?: number,
  ): number {
    var value = parseNumberText(presentation(element, name), basis);
    return value === null ? fallback : value;
  }
  function presentation(element: ShapeElement, name: string): string | null {
    var animated = animatedValue(element, name);
    if (animated !== null) return animated;
    var style = element.getAttribute('style');
    if (style !== null && style !== undefined) {
      var parts = String(style).split(';');
      for (var index = 0; index < parts.length; index++) {
        var colon = parts[index]!.indexOf(':');
        if (colon < 0) continue;
        var key = parts[index]!.slice(0, colon)
          .replace(/^\s+|\s+$/g, '')
          .toLowerCase();
        if (key === name) {
          return parts[index]!.slice(colon + 1).replace(/^\s+|\s+$/g, '');
        }
      }
    }
    return element.getAttribute(name);
  }
  function isDisplayNone(element: ShapeElement): boolean {
    var display = presentation(element, 'display');
    return display !== null && String(display).trim().toLowerCase() === 'none';
  }
  function unionTwo(first: Box | null | undefined, second: Box | null | undefined): Box | null {
    if (first === null || first === undefined) return second || null;
    if (second === null || second === undefined) return first;
    var minX = Math.min(first.x, second.x);
    var minY = Math.min(first.y, second.y);
    var maxX = Math.max(first.x + first.width, second.x + second.width);
    var maxY = Math.max(first.y + first.height, second.y + second.height);
    return boxOf(minX, minY, maxX - minX, maxY - minY);
  }
  function intersectBox(first: Box | null | undefined, second: Box | null | undefined): Box | null {
    if (first === null || first === undefined) return null;
    if (second === null || second === undefined) return null;
    var minX = Math.max(first.x, second.x);
    var minY = Math.max(first.y, second.y);
    var maxX = Math.min(first.x + first.width, second.x + second.width);
    var maxY = Math.min(first.y + first.height, second.y + second.height);
    if (maxX <= minX || maxY <= minY) return null;
    return boxOf(minX, minY, maxX - minX, maxY - minY);
  }
  function translateBox(box: Box | null | undefined, dx: number, dy: number): Box | null {
    if (box === null || box === undefined) return null;
    return boxOf(box.x + dx, box.y + dy, box.width, box.height);
  }
  function scaleBox(
    box: Box | null | undefined,
    sx: number,
    sy: number,
    ox: number,
    oy: number,
  ): Box | null {
    if (box === null || box === undefined) return null;
    return boxOf(ox + box.x * sx, oy + box.y * sy, box.width * sx, box.height * sy);
  }
  function multiplyMatrix(first: Matrix, second: Matrix): Matrix {
    return [
      first[0] * second[0] + first[2] * second[1],
      first[1] * second[0] + first[3] * second[1],
      first[0] * second[2] + first[2] * second[3],
      first[1] * second[2] + first[3] * second[3],
      first[0] * second[4] + first[2] * second[5] + first[4],
      first[1] * second[4] + first[3] * second[5] + first[5],
    ];
  }
  function parseNumbers(text: unknown): number[] {
    var result: number[] = [];
    var pattern = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/;
    var input = String(text);
    var position = 0;
    while (position < input.length) {
      while (position < input.length && /[\s,]/.test(input[position]!)) position++;
      if (position >= input.length) break;
      var match = pattern.exec(input.slice(position));
      if (match === null) break;
      result.push(Number(match[0]));
      position += match[0].length;
    }
    return result;
  }
  function parseTransform(text: unknown): Matrix | null {
    if (text === null || text === undefined) return null;
    var source = String(text);
    var pattern = /([A-Za-z]+)\s*\(([^)]*)\)/g;
    var matrix: Matrix = [1, 0, 0, 1, 0, 0];
    var found = false;
    var match;
    while ((match = pattern.exec(source)) !== null) {
      var name = match[1]!.toLowerCase();
      var args = parseNumbers(match[2]!);
      var next: Matrix | null = null;
      if (name === 'matrix' && args.length >= 6) {
        next = args.slice(0, 6) as unknown as Matrix;
      } else if (name === 'translate' && args.length >= 1) {
        next = [1, 0, 0, 1, args[0]!, args.length > 1 ? args[1]! : 0];
      } else if (name === 'scale' && args.length >= 1) {
        var sy = args.length > 1 ? args[1]! : args[0]!;
        next = [args[0]!, 0, 0, sy, 0, 0];
      } else if (name === 'rotate' && args.length >= 1) {
        var angle = (args[0]! * Math.PI) / 180;
        var cos = Math.cos(angle),
          sin = Math.sin(angle);
        next = [cos, sin, -sin, cos, 0, 0];
        if (args.length >= 3) {
          next = multiplyMatrix(
            [1, 0, 0, 1, args[1]!, args[2]!],
            multiplyMatrix(next, [1, 0, 0, 1, -args[1]!, -args[2]!]),
          );
        }
      } else if (name === 'skewx' && args.length >= 1) {
        next = [1, 0, Math.tan((args[0]! * Math.PI) / 180), 1, 0, 0];
      } else if (name === 'skewy' && args.length >= 1) {
        next = [1, Math.tan((args[0]! * Math.PI) / 180), 0, 1, 0, 0];
      }
      if (next !== null) {
        matrix = multiplyMatrix(matrix, next);
        found = true;
      }
    }
    return found ? matrix : null;
  }
  function transformBox(
    box: Box | null | undefined,
    matrix: Matrix | null | undefined,
  ): Box | null | undefined {
    if (box === null || box === undefined || matrix === null || matrix === undefined) {
      return box;
    }
    var points: [number, number][] = [
      [box.x, box.y],
      [box.x + box.width, box.y],
      [box.x, box.y + box.height],
      [box.x + box.width, box.y + box.height],
    ];
    var minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    for (var index = 0; index < points.length; index++) {
      var x = matrix[0] * points[index]![0] + matrix[2] * points[index]![1] + matrix[4];
      var y = matrix[1] * points[index]![0] + matrix[3] * points[index]![1] + matrix[5];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    return boxOf(minX, minY, maxX - minX, maxY - minY);
  }
  function elementTransform(element: ShapeElement): Matrix | null {
    var animated = animatedValue(element, 'transform');
    if (animated !== null && animated.trim() !== '' && animated.trim().toLowerCase() !== 'none') {
      var parsedAnimated = parseTransform(animated);
      if (parsedAnimated !== null) return parsedAnimated;
    }
    return parseTransform(element.getAttribute('transform'));
  }
  function viewportSize(element: ShapeElement): { width: number; height: number } {
    var windowWidth = globalThis.innerWidth || 1024;
    var windowHeight = globalThis.innerHeight || 768;
    var node: ShapeElement | null | undefined = element;
    while (
      node !== null &&
      node !== undefined &&
      node.nodeType === 1 &&
      node.namespaceURI === SVG_NS
    ) {
      if (node.localName === 'svg') {
        var rawWidth = node.getAttribute('width');
        var rawHeight = node.getAttribute('height');
        var width: number | null =
          rawWidth === null || rawWidth === undefined
            ? windowWidth
            : parseNumberText(rawWidth, windowWidth);
        var height: number | null =
          rawHeight === null || rawHeight === undefined
            ? windowHeight
            : parseNumberText(rawHeight, windowHeight);
        if (width !== null && width > 0 && height !== null && height > 0) {
          return { width: width, height: height };
        }
      }
      node = node.parentNode;
    }
    return { width: windowWidth, height: windowHeight };
  }
  function ellipseRadii(element: ShapeElement): { rx: number; ry: number } | null {
    var viewport = viewportSize(element);
    function one(text: unknown, basis: number): number | null {
      if (text === null || text === undefined) return null;
      var trimmed = String(text).replace(/^\s+|\s+$/g, '');
      if (trimmed === '' || trimmed.toLowerCase() === 'auto') return null;
      var value = parseNumberText(trimmed, basis);
      return value !== null && value >= 0 ? value : null;
    }
    var rx = one(presentation(element, 'rx'), viewport.width);
    var ry = one(presentation(element, 'ry'), viewport.height);
    if (rx === null && ry === null) return null;
    if (rx === null) rx = ry;
    if (ry === null) ry = rx;
    if (!(rx! > 0) || !(ry! > 0)) return null;
    return { rx: rx!, ry: ry! };
  }
  function cssPathData(element: ShapeElement): { data: string } | null {
    var hitStyles = zipHost.__zipSvgHitStyles;
    if (hitStyles instanceof Map) {
      var snapshot: unknown = (hitStyles as Map<unknown, unknown>).get(element);
      if (snapshot === undefined) {
        snapshot =
          typeof zipHost.__zipComputedSnapshot === 'function'
            ? zipHost.__zipComputedSnapshot(element)
            : null;
        if (snapshot !== null) (hitStyles as Map<unknown, unknown>).set(element, snapshot);
      }
      if (snapshot !== null) {
        var snapValue = (snapshot as Record<string, unknown>)['d'];
        if (snapValue === undefined || snapValue === null) return null;
        var snapText = String(snapValue).replace(/^\s+|\s+$/g, '');
        if (snapText === '') return null;
        if (snapText.toLowerCase() === 'none') return { data: '' };
        var snapMatch = /^path\(\s*"([\s\S]*)"\s*\)$/i.exec(snapText);
        if (snapMatch === null) return null;
        return { data: snapMatch[1]!.replace(/\\"/g, '"').replace(/\\\\/g, '\\') };
      }
    }
    var view = element.ownerDocument && element.ownerDocument.defaultView;
    var getter: ((element: unknown) => StyleDeclarationLike | null) | undefined = (view &&
    typeof view.getComputedStyle === 'function'
      ? view.getComputedStyle
      : globalThis.getComputedStyle) as unknown as
      | ((element: unknown) => StyleDeclarationLike | null)
      | undefined;
    if (typeof getter !== 'function') return null;
    try {
      var declaration = getter(element);
      if (!declaration || typeof declaration.getPropertyValue !== 'function') return null;
      var value = declaration.getPropertyValue('d');
      if (value === null || value === undefined) return null;
      var text = String(value).replace(/^\s+|\s+$/g, '');
      if (text === '') return null;
      if (text.toLowerCase() === 'none') return { data: '' };
      var match = /^path\(\s*"([\s\S]*)"\s*\)$/i.exec(text);
      if (match === null) return null;
      return { data: match[1]!.replace(/\\"/g, '"').replace(/\\\\/g, '\\') };
    } catch (error) {
      return null;
    }
  }
  function pathData(element: ShapeElement): string | null {
    var animated = animatedValue(element, 'd');
    if (animated !== null) {
      var match = /^path\(\s*"([\s\S]*)"\s*\)$/i.exec(animated.trim());
      if (match !== null) return match[1]!.replace(/\\"/g, '"').replace(/\\\\/g, '\\');
      if (animated.trim().toLowerCase() === 'none') return '';
      return animated;
    }
    var computed = cssPathData(element);
    if (computed !== null) return computed.data;
    return element.getAttribute('d');
  }
  function rectGeometry(x: number, y: number, width: number, height: number): ShapeGeometry {
    return {
      box: boxOf(x, y, width, height),
      point: { x: x, y: y },
      subpaths: [
        {
          points: [
            { x: x, y: y },
            { x: x + width, y: y },
            { x: x + width, y: y + height },
            { x: x, y: y + height },
            { x: x, y: y },
          ],
          segments: [
            { type: 'line', x0: x, y0: y, x1: x + width, y1: y },
            { type: 'line', x0: x + width, y0: y, x1: x + width, y1: y + height },
            { type: 'line', x0: x + width, y0: y + height, x1: x, y1: y + height },
            { type: 'line', x0: x, y0: y + height, x1: x, y1: y },
          ],
          closed: true,
        },
      ],
    };
  }
  function ellipseGeometry(cx: number, cy: number, rx: number, ry: number): ShapeGeometry {
    var segment = {
      type: 'arc',
      cx: cx,
      cy: cy,
      rx: rx,
      ry: ry,
      phi: 0,
      cosPhi: 1,
      sinPhi: 0,
      theta1: 0,
      delta: 2 * Math.PI,
      x0: cx + rx,
      y0: cy,
      x1: cx + rx,
      y1: cy,
    };
    return {
      box: boxOf(cx - rx, cy - ry, 2 * rx, 2 * ry),
      point: { x: cx + rx, y: cy },
      subpaths: [
        {
          points: [
            { x: cx + rx, y: cy },
            { x: cx + rx, y: cy },
          ],
          segments: [segment],
          closed: true,
        },
      ],
    };
  }

  function pointsOf(element: ShapeElement): Point[] {
    try {
      var list = element.points!;
      var count = list.numberOfItems;
      var points: Point[] = [];
      for (var index = 0; index < count; index++) {
        var item = list.getItem(index);
        points.push({ x: item.x, y: item.y });
      }
      return points;
    } catch (error) {
      return [];
    }
  }
  function shapeGeometry(element: ShapeElement): ShapeGeometry | null {
    var name = element.localName;
    if (name === 'line') {
      return zipHost.__zipSvgLineGeometry(
        presentationLength(element, 'x1', 0),
        presentationLength(element, 'y1', 0),
        presentationLength(element, 'x2', 0),
        presentationLength(element, 'y2', 0),
      ) as ShapeGeometry | null;
    }
    if (name === 'polyline' || name === 'polygon') {
      return zipHost.__zipSvgPolyGeometry(
        pointsOf(element),
        name === 'polygon',
      ) as ShapeGeometry | null;
    }
    if (name === 'path')
      return zipHost.__zipSvgPathGeometry(pathData(element)) as ShapeGeometry | null;
    if (name === 'rect') {
      var viewport = viewportSize(element);
      var x = presentationLength(element, 'x', 0, viewport.width);
      var y = presentationLength(element, 'y', 0, viewport.height);
      var width = presentationLength(element, 'width', 0, viewport.width);
      var height = presentationLength(element, 'height', 0, viewport.height);
      if (!(width > 0) || !(height > 0)) return null;
      var radii = ellipseRadii(element);
      if (radii !== null) {
        var rx = Math.min(radii.rx, width / 2);
        var ry = Math.min(radii.ry, height / 2);
        if (rx > 0 && ry > 0) {
          var data =
            'M ' +
            (x + rx) +
            ' ' +
            y +
            ' H ' +
            (x + width - rx) +
            ' A ' +
            rx +
            ' ' +
            ry +
            ' 0 0 1 ' +
            (x + width) +
            ' ' +
            (y + ry) +
            ' V ' +
            (y + height - ry) +
            ' A ' +
            rx +
            ' ' +
            ry +
            ' 0 0 1 ' +
            (x + width - rx) +
            ' ' +
            (y + height) +
            ' H ' +
            (x + rx) +
            ' A ' +
            rx +
            ' ' +
            ry +
            ' 0 0 1 ' +
            x +
            ' ' +
            (y + height - ry) +
            ' V ' +
            (y + ry) +
            ' A ' +
            rx +
            ' ' +
            ry +
            ' 0 0 1 ' +
            (x + rx) +
            ' ' +
            y +
            ' Z';
          var rounded = zipHost.__zipSvgPathGeometry(data) as ShapeGeometry | null;
          if (rounded !== null) return rounded;
        }
      }
      return rectGeometry(x, y, width, height);
    }
    if (name === 'circle') {
      var cx = presentationLength(element, 'cx', 0);
      var cy = presentationLength(element, 'cy', 0);
      var r = presentationLength(element, 'r', 0);
      if (!(r > 0)) return null;
      return ellipseGeometry(cx, cy, r, r);
    }
    if (name === 'ellipse') {
      var radii = ellipseRadii(element);
      if (radii === null) return null;
      return ellipseGeometry(
        presentationLength(element, 'cx', 0),
        presentationLength(element, 'cy', 0),
        radii.rx,
        radii.ry,
      );
    }
    return null;
  }
  function shapeFillBox(element: ShapeElement, scale?: TransformScale | null): Box | null {
    var sx = scale ? scale.sx : 1;
    var sy = scale ? scale.sy : 1;
    var ox = scale ? scale.ox : 0;
    var oy = scale ? scale.oy : 0;
    var name = element.localName;
    if (name === 'rect') {
      var viewport = viewportSize(element);
      var x = ox + presentationLength(element, 'x', 0, viewport.width) * sx;
      var y = oy + presentationLength(element, 'y', 0, viewport.height) * sy;
      var width = presentationLength(element, 'width', 0, viewport.width) * sx;
      var height = presentationLength(element, 'height', 0, viewport.height) * sy;
      if (width <= 0 || height <= 0) return null;
      return boxOf(x, y, width, height);
    }
    if (name === 'circle') {
      var cx = ox + presentationLength(element, 'cx', 0) * sx;
      var cy = oy + presentationLength(element, 'cy', 0) * sy;
      var r = presentationLength(element, 'r', 0);
      if (r <= 0) return null;
      var rx = r * sx,
        ry = r * sy;
      return boxOf(cx - rx, cy - ry, 2 * rx, 2 * ry);
    }
    if (name === 'ellipse') {
      var ex = ox + presentationLength(element, 'cx', 0) * sx;
      var ey = oy + presentationLength(element, 'cy', 0) * sy;
      var radii = ellipseRadii(element);
      if (radii === null) return null;
      var erxScaled = radii.rx * sx,
        eryScaled = radii.ry * sy;
      return boxOf(ex - erxScaled, ey - eryScaled, 2 * erxScaled, 2 * eryScaled);
    }
    if (name === 'line') {
      var x1 = ox + presentationLength(element, 'x1', 0) * sx;
      var y1 = oy + presentationLength(element, 'y1', 0) * sy;
      var x2 = ox + presentationLength(element, 'x2', 0) * sx;
      var y2 = oy + presentationLength(element, 'y2', 0) * sy;
      return boxOf(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
    }
    if (name === 'polyline' || name === 'polygon' || name === 'path') {
      var geometry = shapeGeometry(element) as { box: Box | null } | null;
      if (geometry === null || geometry.box === null) return null;
      return scaleBox(geometry.box, sx, sy, ox, oy);
    }
    return null;
  }
  function imageBox(element: ShapeElement): Box | null {
    var x = attrLength(element, 'x', 0);
    var y = attrLength(element, 'y', 0);
    var widthText = presentation(element, 'width');
    var heightText = presentation(element, 'height');
    var widthSimple =
      widthText === null ||
      widthText === undefined ||
      String(widthText).trim().toLowerCase() === 'auto';
    var heightSimple =
      heightText === null ||
      heightText === undefined ||
      String(heightText).trim().toLowerCase() === 'auto';
    var rawWidth = widthSimple ? null : parseNumberText(widthText);
    var rawHeight = heightSimple ? null : parseNumberText(heightText);
    var widthAuto = widthSimple || rawWidth === null || rawWidth < 0;
    var heightAuto = heightSimple || rawHeight === null || rawHeight < 0;
    var width: number = widthAuto ? 0 : rawWidth!;
    var height: number = heightAuto ? 0 : rawHeight!;
    if (widthAuto || heightAuto) {
      var intrinsic = zipHost.__zipSvgImageIntrinsic(element) as {
        width: number;
        height: number;
        noRatio?: boolean;
      } | null;
      if (intrinsic === null || !(intrinsic.width > 0) || !(intrinsic.height > 0)) {
        if (widthAuto && heightAuto) return null;
        if (widthAuto) width = 0;
        if (heightAuto) height = 0;
      } else if (widthAuto && heightAuto) {
        width = intrinsic.width;
        height = intrinsic.height;
      } else if (widthAuto) {
        width = intrinsic.noRatio ? intrinsic.width : (height * intrinsic.width) / intrinsic.height;
      } else {
        height = intrinsic.noRatio
          ? intrinsic.height
          : (width * intrinsic.height) / intrinsic.width;
      }
    }
    if (width <= 0 || height <= 0) return null;
    return boxOf(x, y, width, height);
  }
  function foreignObjectBox(element: ShapeElement): Box | null {
    var x = attrLength(element, 'x', 0);
    var y = attrLength(element, 'y', 0);
    var width = attrLength(element, 'width', 0);
    var height = attrLength(element, 'height', 0);
    if (width <= 0 || height <= 0) return null;
    return boxOf(x, y, width, height);
  }
  function shapeStrokeBox(element: ShapeElement, fillBox: Box | null | undefined): Box | null {
    if (fillBox === null || fillBox === undefined) return null;
    var stroke = presentation(element, 'stroke');
    if (stroke === null || stroke === undefined) return null;
    var strokeText = String(stroke).trim().toLowerCase();
    if (strokeText === '' || strokeText === 'none' || strokeText === 'transparent') return null;
    var strokeWidth = parseNumberText(presentation(element, 'stroke-width'));
    if (strokeWidth === null || !(strokeWidth > 0)) strokeWidth = 1;
    var half = strokeWidth / 2;
    var name = element.localName;
    if (name === 'line' || name === 'polyline' || name === 'polygon' || name === 'path') {
      var geometry = shapeGeometry(element);
      var linecap = presentation(element, 'stroke-linecap');
      if (linecap === null || linecap === undefined) linecap = 'butt';
      return zipHost.__zipSvgStrokePathBox(
        geometry,
        half,
        String(linecap).trim().toLowerCase(),
      ) as Box | null;
    }
    if (
      name === 'rect' ||
      name === 'circle' ||
      name === 'ellipse' ||
      name === 'text' ||
      name === 'tspan'
    ) {
      return boxOf(
        fillBox.x - half,
        fillBox.y - half,
        fillBox.width + strokeWidth,
        fillBox.height + strokeWidth,
      );
    }
    return null;
  }

  var METHOD_OWNERS: Record<string, [string, number]> = {
    getBBox: ['SVGGraphicsElement', 0],
    getCTM: ['SVGGraphicsElement', 0],
    getScreenCTM: ['SVGGraphicsElement', 0],
    isPointInFill: ['SVGGeometryElement', 0],
    isPointInStroke: ['SVGGeometryElement', 0],
    getTotalLength: ['SVGGeometryElement', 0],
    getPointAtLength: ['SVGGeometryElement', 1],
    getPathData: ['SVGPathElement', 0],
    setPathData: ['SVGPathElement', 1],
    getPathSegmentAtLength: ['SVGPathElement', 1],
    getNumberOfChars: ['SVGTextContentElement', 0],
    getComputedTextLength: ['SVGTextContentElement', 0],
    getSubStringLength: ['SVGTextContentElement', 2],
    getStartPositionOfChar: ['SVGTextContentElement', 1],
    getEndPositionOfChar: ['SVGTextContentElement', 1],
    getExtentOfChar: ['SVGTextContentElement', 1],
    getRotationOfChar: ['SVGTextContentElement', 1],
    getCharNumAtPosition: ['SVGTextContentElement', 0],
    selectSubString: ['SVGTextContentElement', 2],
  };
  function installMethod(
    name: string,
    supported: (value: unknown) => boolean,
    method: (this: ShapeElement, value: unknown) => unknown,
  ): void {
    var owner = METHOD_OWNERS[name];
    var constructor =
      owner === undefined
        ? undefined
        : (globalThis as unknown as Record<string, { prototype: object } | undefined>)[owner[0]!];
    var prototype = constructor !== undefined ? constructor.prototype : Element.prototype;
    var length = owner === undefined ? method.length : owner[1];
    var wrapper = function (this: ShapeElement) {
      if (
        this === null ||
        typeof this !== 'object' ||
        this.namespaceURI !== SVG_NS ||
        !supported(this)
      ) {
        throw new TypeError('Illegal invocation');
      }
      if (arguments.length < length) {
        throw new TypeError(name + ' needs ' + length + ' arguments.');
      }
      return (method as unknown as { apply(thisArg: unknown, args: IArguments): unknown }).apply(
        this,
        arguments,
      );
    };
    Object.defineProperty(wrapper, 'name', { value: name, configurable: true });
    Object.defineProperty(wrapper, 'length', { value: length, configurable: true });
    Object.defineProperty(prototype, name, {
      configurable: true,
      enumerable: true,
      writable: true,
      value: wrapper,
    });
  }

  var API: SvgShapesAPI = ((
    zipHost as unknown as { __zipSvgGeometryAPI?: SvgShapesAPI }
  ).__zipSvgGeometryAPI =
    (zipHost as unknown as { __zipSvgGeometryAPI?: SvgShapesAPI }).__zipSvgGeometryAPI ||
    ({} as SvgShapesAPI));
  API.SVG_NS = SVG_NS;
  API.XLINK_NS = XLINK_NS;
  API.NUMBER = NUMBER;
  API.boxOf = boxOf;
  API.parseNumberText = parseNumberText;
  API.attrLength = attrLength;
  API.attributeText = attributeText;
  API.presentation = presentation;
  API.isDisplayNone = isDisplayNone;
  API.unionTwo = unionTwo;
  API.intersectBox = intersectBox;
  API.translateBox = translateBox;
  API.scaleBox = scaleBox;
  API.parseNumbers = parseNumbers;
  API.parseTransform = parseTransform;
  API.multiplyMatrix = multiplyMatrix;
  API.installMethod = installMethod;
  API.transformBox = transformBox;
  API.elementTransform = elementTransform;
  API.viewportSize = viewportSize;
  API.ellipseRadii = ellipseRadii;
  API.pathData = pathData;
  API.shapeGeometry = shapeGeometry;
  API.shapeFillBox = shapeFillBox;
  API.imageBox = imageBox;
  API.foreignObjectBox = foreignObjectBox;
  API.shapeStrokeBox = shapeStrokeBox;
})();
