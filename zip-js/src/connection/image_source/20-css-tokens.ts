// --- CSS tokenizer subset for `sizes` and media conditions ---

function isDigit(c: string | undefined): boolean {
  return (c as string) >= '0' && (c as string) <= '9';
}

function isNameStart(c: string | undefined): boolean {
  if (c === undefined) return false;
  var code = c.charCodeAt(0);
  if (code >= 65 && code <= 90) return true;
  if (code >= 97 && code <= 122) return true;
  if (code === 95) return true;
  if (code >= 128) return true;
  return c === '\\';
}

function isNameChar(c: string | undefined): boolean {
  if (isNameStart(c)) return true;
  if (isDigit(c)) return true;
  return c === '-';
}

function startsNumber(input: string, index: number): boolean {
  var c = input[index];
  if (c === '+' || c === '-') {
    var next = input[index + 1];
    if (next === undefined) return false;
    if (isDigit(next)) return true;
    return next === '.' && isDigit(input[index + 2]);
  }
  if (c === '.') return isDigit(input[index + 1]);
  return isDigit(c);
}

function readCssString(input: string, index: number): { value: string; next: number } {
  var quote = input[index];
  var value = '';
  var at = index + 1;
  while (at < input.length) {
    var c = input[at]!;
    if (c === quote) return {value: value, next: at + 1};
    if (c === '\\' && at + 1 < input.length) {
      value += input[at + 1];
      at += 2;
      continue;
    }
    if (c === '\n') return {value: value, next: at};
    value += c;
    at++;
  }
  return {value: value, next: at};
}

function readCssIdent(input: string, index: number): { raw: string; value: string; next: number } {
  var raw = '';
  var at = index;
  var value = '';
  while (at < input.length) {
    var c = input[at]!;
    if (c === '\\' && at + 1 < input.length) {
      var next = input[at + 1]!;
      if (next === '\n') break;
      if (/[0-9a-fA-F]/.test(next)) {
        var hex = '';
        at++;
        while (at < input.length && hex.length < 6 && /[0-9a-fA-F]/.test(input[at]!)) {
          hex += input[at]!;
          at++;
        }
        if (at < input.length && isAsciiWhitespace(input[at]!)) at++;
        var codePoint = parseInt(hex, 16);
        value += String.fromCodePoint(codePoint);
        raw += '\\' + hex;
        continue;
      }
      raw += c + next;
      if (next !== '\n') value += next;
      at += 2;
      continue;
    }
    if (!isNameChar(c)) break;
    raw += c;
    value += c;
    at++;
  }
  return {raw: raw, value: value, next: at};
}

function readCssBlock(input: string, index: number): { raw: string; tokens: CssToken[]; next: number } {
  var open = input[index];
  var close = open === '(' ? ')' : open === '[' ? ']' : '}';
  var depth = 1;
  var at = index + 1;
  var start = at;
  var tokens: CssToken[] = [];
  while (at < input.length) {
    var c = input[at]!;
    if (c === '"' || c === "'") {
      at = readCssString(input, at).next;
      continue;
    }
    if (c === '/' && input[at + 1] === '*') {
      var end = input.indexOf('*/', at + 2);
      at = end < 0 ? input.length : end + 2;
      continue;
    }
    if (c === '\\' && at + 1 < input.length) {
      at += 2;
      continue;
    }
    if (c === open) depth++;
    else if (c === close) {
      depth--;
      if (depth === 0) {
        var inner = input.slice(start, at);
        return {
          raw: inner,
          tokens: cssTokens(inner),
          next: at + 1
        };
      }
    }
    at++;
  }
  var rest = input.slice(start);
  return {raw: rest, tokens: cssTokens(rest), next: input.length};
}

function cssTokens(input: string): CssToken[] {
  var tokens: CssToken[] = [];
  var index = 0;
  var length = input.length;
  while (index < length) {
    var c = input[index]!;
    if (isAsciiWhitespace(c)) {
      while (index < length && isAsciiWhitespace(input[index]!)) index++;
      tokens.push({kind: 'ws'});
      continue;
    }
    if (c === '/' && input[index + 1] === '*') {
      var end = input.indexOf('*/', index + 2);
      index = end < 0 ? length : end + 2;
      continue;
    }
    if (c === ',') {
      tokens.push({kind: 'comma'});
      index++;
      continue;
    }
    if (c === '"' || c === "'") {
      var string = readCssString(input, index);
      tokens.push({kind: 'string', value: string.value});
      index = string.next;
      continue;
    }
    if (c === '(' || c === '[' || c === '{') {
      var block = readCssBlock(input, index);
      tokens.push({kind: 'block', open: c, tokens: block.tokens, raw: block.raw});
      index = block.next;
      continue;
    }
    if (c === ')' || c === ']' || c === '}') {
      tokens.push({kind: 'close', value: c});
      index++;
      continue;
    }
    if (startsNumber(input, index)) {
      var match = /^[+-]?(?:\d+\.\d+|\d+|\.\d+)(?:[eE][+-]?\d+)?/.exec(input.slice(index));
      var lexeme = match![0];
      var number = Number(lexeme);
      index += lexeme.length;
      if (input[index] === '%') {
        tokens.push({kind: 'percentage', number: number});
        index++;
        continue;
      }
      if (isNameStart(input[index])) {
        var unit = readCssIdent(input, index);
        tokens.push({kind: 'dimension', number: number, unit: asciiLower(unit.value)});
        index = unit.next;
        continue;
      }
      tokens.push({kind: 'number', number: number});
      continue;
    }
    if (isNameStart(c)) {
      var ident = readCssIdent(input, index);
      index = ident.next;
      if (input[index] === '(') {
        var args = readCssBlock(input, index);
        tokens.push({
          kind: 'function',
          name: asciiLower(ident.value),
          tokens: args.tokens,
          raw: args.raw
        });
        index = args.next;
        continue;
      }
      tokens.push({kind: 'ident', value: ident.value});
      continue;
    }
    tokens.push({kind: 'delim', value: c});
    index++;
  }
  return tokens;
}

function trimTokens(tokens: CssToken[]): CssToken[] {
  var start = 0;
  var end = tokens.length;
  while (start < end && tokens[start]!.kind === 'ws') start++;
  while (end > start && tokens[end - 1]!.kind === 'ws') end--;
  return tokens.slice(start, end);
}

function splitCommaList(tokens: CssToken[]): CssToken[][] {
  var entries: CssToken[][] = [[]];
  for (var index = 0; index < tokens.length; index++) {
    if (tokens[index]!.kind === 'comma') {
      entries.push([]);
    } else {
      entries[entries.length - 1]!.push(tokens[index]!);
    }
  }
  return entries;
}

function viewportSize(view: { innerWidth?: number; innerHeight?: number } | null | undefined): Viewport {
  var width = view && typeof view.innerWidth === 'number' ? view.innerWidth : null;
  var height = view && typeof view.innerHeight === 'number' ? view.innerHeight : null;
  if (width === null || width <= 0) width = 1024;
  if (height === null || height <= 0) height = 768;
  return {width: width, height: height};
}

function lengthUnitFactor(unit: string, viewport: Viewport, fontSize: number, rootFontSize: number): number | null {
  switch (unit) {
    case 'px': return 1;
    case 'cm': return 96 / 2.54;
    case 'mm': return 96 / 25.4;
    case 'q': return 96 / 25.4 / 4;
    case 'in': return 96;
    case 'pc': return 16;
    case 'pt': return 96 / 72;
    case 'em': return fontSize;
    case 'rem': return rootFontSize;
    case 'ex': return fontSize / 2;
    case 'ch': return fontSize / 2;
    case 'vw': return viewport.width / 100;
    case 'vh': return viewport.height / 100;
    case 'vmin': return Math.min(viewport.width, viewport.height) / 100;
    case 'vmax': return Math.max(viewport.width, viewport.height) / 100;
    case 'vi': return viewport.width / 100;
    case 'vb': return viewport.height / 100;
    case 'svw': case 'lvw': case 'dvw': return viewport.width / 100;
    case 'svh': case 'lvh': case 'dvh': return viewport.height / 100;
    case 'svmin': case 'lvmin': case 'dvmin':
      return Math.min(viewport.width, viewport.height) / 100;
    case 'svmax': case 'lvmax': case 'dvmax':
      return Math.max(viewport.width, viewport.height) / 100;
    default: return null;
  }
}

// A CSS length value: `{px: number}` or an invalid value. The unitless zero
// is valid where CSS allows it.
function lengthValue(token: CssToken, viewport: Viewport, fontSize: number, rootFontSize: number): CssLength | null {
  if (token.kind === 'number') {
    if (token.number === 0) return {px: 0, zero: true};
    return null;
  }
  if (token.kind === 'dimension') {
    var factor = lengthUnitFactor(token.unit!, viewport, fontSize, rootFontSize);
    if (factor === null) return null;
    if (!isFinite(token.number!) || Number.isNaN(token.number!)) return null;
    return {px: token.number! * factor, zero: token.number === 0};
  }
  if (token.kind === 'function') {
    return mathValue(token, viewport, fontSize, rootFontSize) as CssLength | null;
  }
  return null;
}

function lengthFromTokens(tokens: CssToken[], viewport: Viewport): CssLength | null {
  var trimmed = trimTokens(tokens);
  if (trimmed.length !== 1) return null;
  return lengthValue(trimmed[0]!, viewport, 16, 16);
}

function mathValue(token: CssToken, viewport: Viewport, fontSize: number, rootFontSize: number): CssLength | CalcValue | null {
  if (token.kind !== 'function') return lengthValue(token, viewport, fontSize, rootFontSize);
  var name = token.name;
  if (name !== 'calc' && name !== 'min' && name !== 'max' && name !== 'clamp') {
    return null;
  }
  var view = viewport;
  var font = fontSize;
  var root = rootFontSize;
  var position: TokenPosition = {index: 0};
  var tokens: CssToken[] = token.tokens ?? [];
  function skipWs(): void {
    while (position.index < tokens.length && tokens[position.index]!.kind === 'ws') {
      position.index++;
    }
  }
  function parseSum(): CalcValue | null {
    var left = parseProduct();
    if (left === null) return null;
    while (true) {
      skipWs();
      var current = tokens[position.index];
      if (current === undefined || current.kind !== 'delim' ||
          (current.value !== '+' && current.value !== '-')) {
        break;
      }
      position.index++;
      var right = parseProduct();
      if (right === null) return null;
      if ((left.unit === 'length') !== (right.unit === 'length')) return null;
      left = {value: current.value === '+' ? left.value + right.value : left.value - right.value,
              unit: left.unit};
    }
    return left;
  }
  function parseProduct(): CalcValue | null {
    var left = parseUnary();
    if (left === null) return null;
    while (true) {
      skipWs();
      var current = tokens[position.index];
      if (current === undefined || current.kind !== 'delim' ||
          (current.value !== '*' && current.value !== '/')) {
        break;
      }
      position.index++;
      var right = parseUnary();
      if (right === null) return null;
      if (current.value === '*') {
        if (left.unit === 'number' && right.unit === 'number') {
          left = {value: left.value * right.value, unit: 'number'};
        } else if (left.unit === 'length' && right.unit === 'number') {
          left = {value: left.value * right.value, unit: 'length'};
        } else if (left.unit === 'number' && right.unit === 'length') {
          left = {value: left.value * right.value, unit: 'length'};
        } else {
          return null;
        }
      } else {
        if (right.value === 0) return null;
        if (right.unit !== 'number') return null;
        left = {value: left.value / right.value, unit: left.unit};
      }
    }
    return left;
  }
  function parseUnary(): CalcValue | null {
    skipWs();
    var current = tokens[position.index];
    if (current !== undefined && current.kind === 'delim' &&
        (current.value === '+' || current.value === '-')) {
      position.index++;
      var value = parseUnary();
      if (value === null) return null;
      if (current.value === '-') value = {value: -value.value, unit: value.unit};
      return value;
    }
    return parsePrimary();
  }
  function parsePrimary(): CalcValue | null {
    skipWs();
    var current = tokens[position.index];
    if (current === undefined) return null;
    position.index++;
    if (current.kind === 'number') {
      return {value: current.number!, unit: 'number'};
    }
    if (current.kind === 'dimension') {
      var factor = lengthUnitFactor(current.unit!, view, font, root);
      if (factor === null) return null;
      return {value: current.number! * factor, unit: 'length'};
    }
    if (current.kind === 'function') {
      var inner = mathValue(current, view, font, root);
      if (inner === null) return null;
      return {value: (inner as CssLength).px, unit: 'length'};
    }
    if (current.kind === 'block' && current.open === '(') {
      var saved = tokens;
      var savedPos = position.index;
      tokens = current.tokens ?? [];
      position.index = 0;
      var value = parseSum();
      skipWs();
      if (value === null || position.index < tokens.length) {
        tokens = saved;
        position.index = savedPos;
        return null;
      }
      tokens = saved;
      position.index = savedPos;
      return value;
    }
    if (current.kind === 'ident') {
      if (asciiLower(current.value!) === 'pi') {
        return {value: Math.PI, unit: 'number'};
      }
      if (asciiLower(current.value!) === 'e') {
        return {value: Math.E, unit: 'number'};
      }
    }
    return null;
  }
  if (name === 'calc') {
    var result = parseSum();
    skipWs();
    if (result === null || position.index < tokens.length) return null;
    if (result.unit === 'number') {
      if (result.value === 0) return {px: 0};
      return null;
    }
    return {px: result.value};
  }
  // min(), max(), clamp(): comma-separated length arguments.
  var pieces = splitCommaList(tokens);
  var values: number[] = [];
  for (var index = 0; index < pieces.length; index++) {
    var piece = trimTokens(pieces[index]!);
    if (piece.length === 0) return null;
    var pieceValue = lengthFromTokens(piece, view);
    if (pieceValue === null) return null;
    values.push(pieceValue.px);
  }
  if (name === 'clamp') {
    if (values.length !== 3) return null;
    return {px: Math.max(values[0]!, Math.min(values[1]!, values[2]!))};
  }
  if (values.length === 0) return null;
  if (name === 'min') return {px: Math.min.apply(null, values)};
  return {px: Math.max.apply(null, values)};
}

function sourceSizeValue(tokens: CssToken[], viewport: Viewport): number | null {
  var trimmed = trimTokens(tokens);
  if (trimmed.length !== 1) return null;
  var token = trimmed[0]!;
  if (token.kind === 'dimension') {
    var value = lengthValue(token, viewport, 16, 16);
    if (value === null) return null;
    if (token.number! < 0) return null;
    return value.px;
  }
  if (token.kind === 'number') {
    if (token.number === 0) return 0;
    return null;
  }
  if (token.kind === 'function') {
    if (token.name !== 'calc' && token.name !== 'min' &&
        token.name !== 'max' && token.name !== 'clamp') {
      return null;
    }
    var math = mathValue(token, viewport, 16, 16);
    if (math === null) return null;
    return (math as CssLength).px;
  }
  return null;
}

