  function asciiLower(text: string): string {
    return String(text).replace(/[A-Z]/g, function (character: string) {
      return String.fromCharCode(character.charCodeAt(0) + 32);
    });
  }

  // The rules for parsing signed integers. Zero carries no sign (`-0` reads as
  // zero), as the standard says.
  function parseInteger(text: string): number | null {
    var input = String(text);
    var position = 0;
    var sign = 1;
    while (position < input.length && /^[ \t\n\f\r]$/.test(input.charAt(position))) {
      position++;
    }
    if (position >= input.length) return null;
    if (input.charAt(position) === '-') {
      sign = -1;
      position++;
    } else if (input.charAt(position) === '+') {
      position++;
    }
    if (position >= input.length || !/^[0-9]$/.test(input.charAt(position))) {
      return null;
    }
    var value = 0;
    while (position < input.length && /^[0-9]$/.test(input.charAt(position))) {
      value = value * 10 + (input.charCodeAt(position) - 48);
      position++;
    }
    if (value === 0) return 0;
    return sign * value;
  }

  function parseNonnegative(text: string): number | null {
    var value = parseInteger(text);
    if (value === null || value < 0) return null;
    return value;
  }

  // The rules for parsing floating point numbers: ASCII whitespace, a sign, a
  // mantissa and an optional exponent. A failure gives null.
  function parseFloating(text: string): number | null {
    var input = String(text);
    var position = 0;
    var value = 1;
    var divisor = 1;
    var exponent = 1;
    while (position < input.length && /^[ \t\n\f\r]$/.test(input.charAt(position))) {
      position++;
    }
    if (position >= input.length) return null;
    if (input.charAt(position) === '-') {
      value = -1;
      divisor = -1;
      position++;
    } else if (input.charAt(position) === '+') {
      position++;
    }
    if (position >= input.length) return null;
    if (input.charAt(position) === '.' && position + 1 < input.length &&
        /^[0-9]$/.test(input.charAt(position + 1))) {
      value = 0;
    } else if (!/^[0-9]$/.test(input.charAt(position))) {
      return null;
    } else {
      var whole = 0;
      while (position < input.length && /^[0-9]$/.test(input.charAt(position))) {
        whole = whole * 10 + (input.charCodeAt(position) - 48);
        position++;
      }
      value *= whole;
    }
    if (position < input.length && input.charAt(position) === '.') {
      position++;
      while (position < input.length && /^[0-9]$/.test(input.charAt(position))) {
        divisor *= 10;
        value += (input.charCodeAt(position) - 48) / divisor;
        position++;
      }
    }
    if (position < input.length &&
        (input.charAt(position) === 'e' || input.charAt(position) === 'E')) {
      position++;
      if (position < input.length) {
        if (input.charAt(position) === '-') {
          exponent = -1;
          position++;
        } else if (input.charAt(position) === '+') {
          position++;
        }
        if (position < input.length && /^[0-9]$/.test(input.charAt(position))) {
          var digits = 0;
          while (position < input.length && /^[0-9]$/.test(input.charAt(position))) {
            digits = digits * 10 + (input.charCodeAt(position) - 48);
            position++;
          }
          exponent *= digits;
          value *= Math.pow(10, exponent);
        }
      }
    }
    if (!isFinite(value)) return null;
    if (value === 0) return 0;
    return value;
  }

  // The WebIDL conversion to a signed 32-bit integer.
  function toLong(value: unknown): number {
    var number = Number(value);
    if (!isFinite(number) || number !== number) return 0;
    number = number < 0 ? Math.ceil(number) : Math.floor(number);
    number = number % 4294967296;
    if (number >= 2147483648) number -= 4294967296;
    if (number < -2147483648) number += 4294967296;
    return number === 0 ? 0 : number;
  }

  // The WebIDL conversion to an unsigned 32-bit integer.
  function toUnsignedLong(value: unknown): number {
    var number = Number(value);
    if (number !== number || number === 0 || !isFinite(number)) return 0;
    number = number < 0 ? Math.ceil(number) : Math.floor(number);
    number = number % 4294967296;
    if (number < 0) number += 4294967296;
    return number;
  }

  function documentBase(element: ReflectElement): string {
    var doc = element.ownerDocument;
    if (doc === null || doc === undefined) doc = globalThis.document;
    if (doc !== null && doc !== undefined) {
      try {
        if (typeof doc.baseURI === 'string' && doc.baseURI !== '') return doc.baseURI;
      } catch (error) {}
      try {
        if (typeof doc.URL === 'string' && doc.URL !== '') return doc.URL;
      } catch (error) {}
    }
    var location = globalThis.location;
    if (location !== null && typeof location === 'object' &&
        typeof location.href === 'string' && location.href !== '') {
      return location.href;
    }
    return 'about:blank';
  }

  function documentUrl(element: ReflectElement): string {
    var doc = element.ownerDocument;
    if (doc === null || doc === undefined) doc = globalThis.document;
    if (doc !== null && doc !== undefined) {
      try {
        if (typeof doc.URL === 'string' && doc.URL !== '') return doc.URL;
      } catch (error) {}
    }
    return documentBase(element);
  }

  function resolveValue(element: ReflectElement, text: string): string {
    var base = documentBase(element);
    try {
      if (typeof URL === 'function') return new URL(text, base).href;
    } catch (error) {}
    return text;
  }

  // The value of an enumerated attribute: the matching keyword in its
  // canonical case, or the invalid value default mapped through `nonCanon`.
  // The comparison is ASCII case-insensitive only, as the standard says.
  function enumValue(spec: ReflectSpec, text: string): string | null {
    var keywords = spec.k!;
    var lowered = asciiLower(text);
    var match: string | null = null;
    for (var index = 0; index < keywords.length; index++) {
      if (asciiLower(keywords[index]!) === lowered) {
        match = keywords[index]!;
        break;
      }
    }
    var result = match !== null ? match : (spec.i !== undefined ? spec.i : (spec.d !== undefined ? spec.d : ''));
    if (result !== null && typeof result === 'object') {
      return keywords.length > 0 ? keywords[keywords.length - 1]! : '';
    }
    if (typeof result !== 'string') return null;
    if (spec.nc !== undefined && spec.nc !== null && spec.nc[result] !== undefined) {
      return spec.nc[result]!;
    }
    return result;
  }
