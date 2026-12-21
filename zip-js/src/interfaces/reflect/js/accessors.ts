  function reflectRead(element: ReflectElement, name: string, spec: ReflectSpec | string): unknown {
    if (typeof spec === 'string') spec = {t: spec};
    if (name === 'nonce' && NONCE.has(element)) {
      return NONCE.get(element);
    }
    if (spec.c === 1) {
      var previous = PREVIOUS[name];
      if (previous !== null && previous !== undefined && typeof previous.get === 'function') {
        var custom = previous.get.call(element);
        if (custom !== undefined) return custom;
      }
    }
    var kind = spec.t;
    var attr = contentName(name, spec);
    // `hidden` keeps `until-found`: the boolean rule would drop it.
    if (name === 'hidden') {
      var hidden = getAttr(element, 'hidden');
      if (hidden !== null && asciiLower(String(hidden)) === 'until-found') {
        return 'until-found';
      }
    }
    var raw = getAttr(element, attr);
    if (kind === 's' || kind === 's0') {
      return raw === null ? '' : String(raw);
    }
    if (kind === 'S') {
      return raw === null ? null : String(raw);
    }
    if (kind === 'u') {
      if (raw === null || (spec.fb === 1 && String(raw) === '')) {
        return spec.fb === 1 ? documentUrl(element) : '';
      }
      return resolveValue(element, String(raw));
    }
    if (kind === 'b') {
      return raw !== null;
    }
    if (kind === 'e') {
      if (raw === null) {
        if (spec.q === 1 && nullMarked(element, name)) return null;
        var fallback = spec.d !== undefined ? spec.d : '';
        if (fallback === null) return null;
        if (typeof fallback === 'object') {
          return spec.k!.length > 0 ? spec.k![spec.k!.length - 1] : '';
        }
        if (typeof fallback === 'string' && spec.nc !== undefined && spec.nc !== null && spec.nc[fallback] !== undefined) {
          return spec.nc[fallback];
        }
        return fallback;
      }
      clearNull(element, name);
      return enumValue(spec, String(raw));
    }
    if (kind === 'i') {
      var parsed = raw === null ? null : parseInteger(raw);
      if (parsed === null || parsed > MAX_INT || parsed < MIN_INT) {
        return spec.d !== undefined ? spec.d : 0;
      }
      return parsed;
    }
    if (kind === 'I') {
      var parsed = raw === null ? null : parseNonnegative(raw);
      if (parsed === null || parsed > MAX_INT || parsed < MIN_INT) {
        return spec.d !== undefined ? spec.d : -1;
      }
      return parsed;
    }
    if (kind === 'n') {
      var parsed = raw === null ? null : parseNonnegative(raw);
      if (parsed === null || parsed > MAX_INT) {
        return spec.d !== undefined ? spec.d : 0;
      }
      return parsed;
    }
    if (kind === 'N') {
      var parsed = raw === null ? null : parseNonnegative(raw);
      if (parsed === null || parsed < 1 || parsed > MAX_INT) {
        return spec.d !== undefined ? spec.d : 1;
      }
      return parsed;
    }
    if (kind === 'F') {
      var parsed = raw === null ? null : parseNonnegative(raw);
      var fallback = spec.d !== undefined ? spec.d : 1;
      if (parsed === null || parsed < 1 || parsed > MAX_INT) return fallback;
      return parsed;
    }
    if (kind === 'c') {
      var parsed = raw === null ? null : parseNonnegative(raw);
      if (parsed === null) return spec.d !== undefined ? spec.d : spec.lo;
      if (parsed < spec.lo!) return spec.lo;
      if (parsed > spec.hi!) return spec.hi;
      return parsed;
    }
    if (kind === 'd') {
      var parsed = raw === null ? null : parseFloating(raw);
      if (parsed === null) return spec.d !== undefined ? spec.d : 0;
      return parsed;
    }
    if (kind === 'p') {
      var parsed = raw === null ? null : parseFloating(raw);
      var fallback = spec.d !== undefined ? spec.d : 0;
      if (parsed === null || parsed <= 0) return fallback;
      return parsed;
    }
    return undefined;
  }

  function reflectWrite(element: ReflectElement, name: string, spec: ReflectSpec | string, value: unknown): void {
    if (typeof spec === 'string') spec = {t: spec};
    if (name === 'nonce') {
      NONCE.set(element, String(value));
      return;
    }
    var kind = spec.t;
    var attr = contentName(name, spec);
    if (name === 'hidden' && typeof value === 'string' && asciiLower(value) === 'until-found') {
      writeReflected(element, 'hidden', 'until-found');
      return;
    }
    if (kind === 's' || kind === 's0') {
      var text;
      if (value === null) text = kind === 's0' ? '' : 'null';
      else text = String(value);
      writeReflected(element, attr, text);
      return;
    }
    if (kind === 'S') {
      if (value === null || value === undefined) {
        attrRemove(element, attr, false);
        return;
      }
      writeReflected(element, attr, String(value));
      return;
    }
    if (kind === 'u') {
      writeReflected(element, attr, String(value));
      if (element.localName === 'img' && attr === 'src' &&
          typeof globalThis.__zipImageSourceChanged === 'function') {
        (globalThis.__zipImageSourceChanged as unknown as (el: ReflectElement) => void)(element);
      }
      return;
    }
    if (kind === 'b') {
      if (value) writeReflected(element, attr, '');
      else attrRemove(element, attr, false);
      return;
    }
    if (kind === 'e') {
      if (spec.q === 1 && (value === null || value === undefined)) {
        attrRemove(element, attr, false);
        markNull(element, name);
        return;
      }
      clearNull(element, name);
      writeReflected(element, attr, String(value));
      return;
    }
    if (kind === 'i') {
      writeReflected(element, attr, String(toLong(value)));
      return;
    }
    if (kind === 'I') {
      var number = toLong(value);
      if (number < 0) throw new DOMException('The value is negative.', 'IndexSizeError');
      writeReflected(element, attr, String(number));
      return;
    }
    if (kind === 'n') {
      var number = toUnsignedLong(value);
      if (number > MAX_INT) number = (spec.d !== undefined ? spec.d : 0) as number;
      writeReflected(element, attr, String(number));
      return;
    }
    if (kind === 'N') {
      var number = toUnsignedLong(value);
      if (number === 0) throw new DOMException('The value is zero.', 'IndexSizeError');
      if (number > MAX_INT) number = (spec.d !== undefined ? spec.d : 1) as number;
      writeReflected(element, attr, String(number));
      return;
    }
    if (kind === 'F') {
      var fallback: number = spec.d !== undefined ? (spec.d as number) : 1;
      var number = toUnsignedLong(value);
      if (number < 1 || number > MAX_INT) number = fallback;
      writeReflected(element, attr, String(number));
      return;
    }
    if (kind === 'c') {
      var number = toUnsignedLong(value);
      if (number > MAX_INT) number = (spec.d !== undefined ? spec.d : spec.lo) as number;
      writeReflected(element, attr, String(number));
      return;
    }
    if (kind === 'd' || kind === 'p') {
      var number = Number(value);
      if (kind === 'p' && !(number > 0)) return;
      if (!isFinite(number)) return;
      writeReflected(element, attr, String(number));
      return;
    }
  }

  var MATHML = 'http://www.w3.org/1998/Math/MathML';
  function entryFor(element: ReflectElement, name: string): ReflectSpec | string | undefined {
    if (element === null || typeof element !== 'object') return undefined;
    if (element.nodeType !== 1) return undefined;
    if (element.namespaceURI === MATHML) {
      if (element.localName === 'a') return TABLE['a']![name];
      if (name === 'autofocus') return COMMON['autofocus'];
      return undefined;
    }
    if (element.namespaceURI !== XHTML) return undefined;
    var tag = element.localName;
    if (typeof tag !== 'string') return undefined;
    var row = TABLE[tag];
    if (row === undefined) return COMMON[name];
    return row[name];
  }

