// Canonical serialization of a CSS math expression.
//
// The simplifier follows the CSS Values 4 `calc()` serialization rules:
// nested `calc()` calls are removed, numeric terms of one unit fold together,
// absolute units convert to their canonical unit, a sum puts numbers first,
// then percentages, then dimensions sorted by unit ASCII case-insensitively,
// and a product puts its numeric factors before the other factors. A number
// factor distributes over a parenthesized sum of numeric values. Groups stay
// for the other cases, as in the computed style of a flex or flex-basis value.

import { fmtNum, isLengthUnit, lengthFactor } from './normalize-length';

type MathToken =
  | { type: 'number'; number: number; unit: string }
  | { type: 'word'; word: string }
  | { type: 'op'; op: string };

type MathNode =
  | { kind: 'num'; value: number; unit: string }
  | { kind: 'word'; word: string }
  | { kind: 'call'; name: string; args: MathNode[] }
  | { kind: 'neg'; operand: MathNode }
  | { kind: 'group'; node: MathNode }
  | { kind: 'op'; op: string; left: MathNode; right: MathNode };

type SumTerm = { sign: number; node: CNode };

type CNode =
  | { kind: 'num'; value: number; unit: string }
  | { kind: 'word'; word: string }
  | { kind: 'call'; name: string; args: CNode[] }
  | { kind: 'sum'; terms: SumTerm[] }
  | { kind: 'product'; factors: CNode[] }
  | { kind: 'quotient'; left: CNode; right: CNode }
  | { kind: 'group'; node: CNode }
  | { kind: 'neg'; node: CNode };

var ABSOLUTE_LENGTHS: Record<string, number> = {
  px: 1,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
  q: 96 / 101.6,
  in: 96,
  pt: 96 / 72,
  pc: 16,
};

var ANGLE_FACTORS: Record<string, number> = {
  deg: 1,
  rad: 180 / Math.PI,
  grad: 0.9,
  turn: 360,
};

var TIME_FACTORS: Record<string, number> = { s: 1, ms: 0.001 };

var RESOLUTION_FACTORS: Record<string, number> = {
  dppx: 1,
  x: 1,
  dpi: 1 / 96,
  dpcm: 2.54 / 96,
};

function tokenize(source: string): MathToken[] | null {
  var tokens: MathToken[] = [];
  var index = 0;
  while (index < source.length) {
    var ch = source.charAt(index);
    if (/\s/.test(ch)) {
      index++;
      continue;
    }
    if ('()+-*/, '.indexOf(ch) !== -1 && ch !== ' ') {
      tokens.push({ type: 'op', op: ch });
      index++;
      continue;
    }
    var numberMatch = /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/i.exec(source.slice(index));
    if (numberMatch !== null) {
      index += numberMatch[0].length;
      var unitMatch = /^[a-z%]*/i.exec(source.slice(index));
      var unit = unitMatch === null ? '' : unitMatch[0].toLowerCase();
      index += unit.length;
      tokens.push({ type: 'number', number: Number(numberMatch[0]), unit: unit });
      continue;
    }
    var wordMatch = /^[a-z][a-z0-9-]*/i.exec(source.slice(index));
    if (wordMatch !== null) {
      tokens.push({ type: 'word', word: wordMatch[0].toLowerCase() });
      index += wordMatch[0].length;
      continue;
    }
    return null;
  }
  return tokens;
}

function parseNode(tokens: MathToken[]): MathNode | null {
  var position = 0;
  function peek(): MathToken | undefined {
    return tokens[position];
  }
  function isOp(token: MathToken | undefined, op: string): boolean {
    return token !== undefined && token.type === 'op' && token.op === op;
  }
  function sum(): MathNode | null {
    var left = product();
    if (left === null) return null;
    while (isOp(peek(), '+') || isOp(peek(), '-')) {
      var op = (peek() as { type: 'op'; op: string }).op;
      position++;
      var right = product();
      if (right === null) return null;
      left = { kind: 'op', op: op, left: left, right: right };
    }
    return left;
  }
  function product(): MathNode | null {
    var left = unary();
    if (left === null) return null;
    while (isOp(peek(), '*') || isOp(peek(), '/')) {
      var op = (peek() as { type: 'op'; op: string }).op;
      position++;
      var right = unary();
      if (right === null) return null;
      left = { kind: 'op', op: op, left: left, right: right };
    }
    return left;
  }
  function unary(): MathNode | null {
    var token = peek();
    if (isOp(token, '-') || isOp(token, '+')) {
      position++;
      var operand = unary();
      if (operand === null) return null;
      return token !== undefined && (token as { op: string }).op === '-'
        ? { kind: 'neg', operand: operand }
        : operand;
    }
    return primary();
  }
  function primary(): MathNode | null {
    var token = peek();
    if (token === undefined) return null;
    if (token.type === 'number') {
      position++;
      return { kind: 'num', value: token.number, unit: token.unit };
    }
    if (token.type === 'word') {
      position++;
      if (!isOp(peek(), '(')) {
        if (
          token.word === 'infinity' ||
          token.word === 'nan' ||
          token.word === 'pi' ||
          token.word === 'e' ||
          token.word === 'none' ||
          token.word === 'no-clamp'
        ) {
          return { kind: 'word', word: token.word };
        }
        return null;
      }
      position++;
      var callName = token.word;
      if (callName === 'progress') {
        var noClampToken = peek();
        if (
          noClampToken !== undefined &&
          noClampToken.type === 'word' &&
          noClampToken.word === 'no-clamp'
        ) {
          position++;
          callName = 'progress-no-clamp';
        }
      }
      var args: MathNode[] = [];
      if (!isOp(peek(), ')')) {
        for (;;) {
          var arg = sum();
          if (arg === null) return null;
          args.push(arg);
          if (isOp(peek(), ',')) {
            position++;
            continue;
          }
          break;
        }
      }
      if (!isOp(peek(), ')')) return null;
      position++;
      return { kind: 'call', name: callName, args: args };
    }
    if (isOp(token, '(')) {
      position++;
      var inner = sum();
      if (inner === null || !isOp(peek(), ')')) return null;
      position++;
      return { kind: 'group', node: inner };
    }
    return null;
  }
  var node = sum();
  if (node === null || position !== tokens.length) return null;
  return node;
}

type UnitResolver = (value: number, unit: string) => { value: number; unit: string } | null;

function canonicalUnit(
  value: number,
  rawUnit: string,
  resolve?: UnitResolver,
): { value: number; unit: string } {
  var unit = rawUnit.toLowerCase();
  if (unit === '' || unit === '%') return { value: value, unit: unit };
  if (ABSOLUTE_LENGTHS[unit] !== undefined) {
    return { value: value * ABSOLUTE_LENGTHS[unit]!, unit: 'px' };
  }
  if (ANGLE_FACTORS[unit] !== undefined) {
    return { value: value * ANGLE_FACTORS[unit]!, unit: 'deg' };
  }
  if (TIME_FACTORS[unit] !== undefined) {
    return { value: value * TIME_FACTORS[unit]!, unit: 's' };
  }
  if (RESOLUTION_FACTORS[unit] !== undefined) {
    return { value: value * RESOLUTION_FACTORS[unit]!, unit: 'dppx' };
  }
  if (resolve !== undefined) {
    var resolved = resolve(value, unit);
    if (resolved !== null) return resolved;
  }
  return { value: value, unit: unit };
}

function unitRank(unit: string): number {
  if (unit === '') return 0;
  if (unit === '%') return 1;
  return 2;
}

function compareUnits(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function negateNode(node: CNode): CNode {
  if (node.kind === 'num') return { kind: 'num', value: -node.value, unit: node.unit };
  if (node.kind === 'sum') {
    return {
      kind: 'sum',
      terms: node.terms.map(function (term) {
        return { sign: -term.sign, node: term.node };
      }),
    };
  }
  if (node.kind === 'neg') return node.node;
  if (node.kind === 'product') {
    return normalizeProduct([{ kind: 'num', value: -1, unit: '' }, node]);
  }
  return { kind: 'neg', node: node };
}

function applySign(node: CNode, sign: number): CNode {
  return sign < 0 ? negateNode(node) : node;
}

function foldSum(rawTerms: SumTerm[]): CNode {
  var numeric: Array<{ unit: string; total: number; order: number }> = [];
  var byUnit: Record<string, number> = Object.create(null);
  var others: SumTerm[] = [];
  for (var termIndex = 0; termIndex < rawTerms.length; termIndex++) {
    var term = rawTerms[termIndex]!;
    if (term.node.kind === 'num') {
      var unit = term.node.unit;
      var signed = term.sign * term.node.value;
      if (byUnit[unit] === undefined) {
        byUnit[unit] = numeric.length;
        numeric.push({ unit: unit, total: signed, order: numeric.length });
      } else {
        numeric[byUnit[unit]!]!.total += signed;
      }
    } else {
      others.push(term);
    }
  }
  var entries: Array<{
    sign: number;
    node: CNode;
    rank: number;
    unit: string;
    order: number;
  }> = [];
  for (var numericIndex = 0; numericIndex < numeric.length; numericIndex++) {
    var entry = numeric[numericIndex]!;
    var total = entry.total;
    var sign = 1;
    if (total < 0) {
      sign = -1;
      total = -total;
    } else if (Object.is(total, -0)) {
      total = 0;
    }
    if (total === 0) sign = 1;
    entries.push({
      sign: sign,
      node: { kind: 'num', value: total, unit: entry.unit },
      rank: unitRank(entry.unit),
      unit: entry.unit,
      order: entry.order,
    });
  }
  entries.sort(function (left, right) {
    if (left.rank !== right.rank) return left.rank - right.rank;
    if (left.rank === 2) {
      var byUnitOrder = compareUnits(left.unit, right.unit);
      if (byUnitOrder !== 0) return byUnitOrder;
    }
    return left.order - right.order;
  });
  for (var otherIndex = 0; otherIndex < others.length; otherIndex++) {
    entries.push({
      sign: others[otherIndex]!.sign,
      node: others[otherIndex]!.node,
      rank: 3,
      unit: '',
      order: numeric.length + otherIndex,
    });
  }
  if (entries.length === 1) {
    return applySign(entries[0]!.node, entries[0]!.sign);
  }
  return {
    kind: 'sum',
    terms: entries.map(function (item) {
      return { sign: item.sign, node: item.node };
    }),
  };
}

function flattenSum(node: CNode, sign: number, terms: SumTerm[]): void {
  if (node.kind === 'sum') {
    for (var index = 0; index < node.terms.length; index++) {
      var term = node.terms[index]!;
      terms.push({ sign: sign * term.sign, node: term.node });
    }
    return;
  }
  terms.push({ sign: sign, node: node });
}

function distributeGroup(inner: CNode, factor: number): CNode | null {
  if (inner.kind === 'num') {
    return { kind: 'num', value: inner.value * factor, unit: inner.unit };
  }
  if (inner.kind === 'sum') {
    var allNumeric = inner.terms.every(function (term) {
      return term.node.kind === 'num';
    });
    if (!allNumeric) return null;
    var scaled: SumTerm[] = [];
    for (var index = 0; index < inner.terms.length; index++) {
      var term = inner.terms[index]!;
      var numeric = term.node as { kind: 'num'; value: number; unit: string };
      var value = numeric.value * factor;
      var sign = term.sign;
      if (value < 0) {
        sign = -sign;
        value = -value;
      }
      scaled.push({ sign: sign, node: { kind: 'num', value: value, unit: numeric.unit } });
    }
    return foldSum(scaled);
  }
  return null;
}

function normalizeProduct(inputs: CNode[]): CNode {
  var flat: CNode[] = [];
  for (var index = 0; index < inputs.length; index++) {
    var input = inputs[index]!;
    if (input.kind === 'product') {
      for (var innerIndex = 0; innerIndex < input.factors.length; innerIndex++) {
        flat.push(input.factors[innerIndex]!);
      }
    } else if (input.kind === 'group' && input.node.kind === 'product') {
      for (var groupIndex = 0; groupIndex < input.node.factors.length; groupIndex++) {
        flat.push(input.node.factors[groupIndex]!);
      }
    } else {
      flat.push(input);
    }
  }
  var numeric = 1;
  var hasNumeric = false;
  var others: CNode[] = [];
  for (var factorIndex = 0; factorIndex < flat.length; factorIndex++) {
    var factor = flat[factorIndex]!;
    if (factor.kind === 'num' && factor.unit === '') {
      numeric *= factor.value;
      hasNumeric = true;
    } else {
      others.push(factor);
    }
  }
  if (hasNumeric) {
    if (others.length === 0) return { kind: 'num', value: numeric, unit: '' };
    if (others.length === 1 && others[0]!.kind === 'num') {
      return {
        kind: 'num',
        value: others[0]!.value * numeric,
        unit: others[0]!.unit,
      };
    }
    if (others.length === 1 && others[0]!.kind === 'group') {
      var distributed = distributeGroup(others[0]!.node, numeric);
      if (distributed !== null) return distributed;
    }
  }
  var ordered: CNode[] = [];
  if (hasNumeric) ordered.push({ kind: 'num', value: numeric, unit: '' });
  for (var literalIndex = 0; literalIndex < others.length; literalIndex++) {
    if (others[literalIndex]!.kind === 'num') ordered.push(others[literalIndex]!);
  }
  for (var restIndex = 0; restIndex < others.length; restIndex++) {
    if (others[restIndex]!.kind !== 'num') ordered.push(others[restIndex]!);
  }
  if (ordered.length === 1) return ordered[0]!;
  return { kind: 'product', factors: ordered };
}

function isNoneNode(node: CNode): boolean {
  return node.kind === 'word' && node.word === 'none';
}

function hasNoneNode(node: CNode): boolean {
  if (isNoneNode(node)) return true;
  if (node.kind === 'neg') return hasNoneNode(node.node);
  if (node.kind === 'group') return hasNoneNode(node.node);
  if (node.kind === 'sum') {
    return node.terms.some(function (term) {
      return hasNoneNode(term.node);
    });
  }
  if (node.kind === 'product') {
    return node.factors.some(function (factor) {
      return hasNoneNode(factor);
    });
  }
  if (node.kind === 'quotient') return hasNoneNode(node.left) || hasNoneNode(node.right);
  if (node.kind === 'call') {
    return node.args.some(function (arg) {
      return hasNoneNode(arg);
    });
  }
  return false;
}

function sameKindList(args: CNode[]): string | null {
  var common: string | null = null;
  for (var index = 0; index < args.length; index++) {
    var kind = nodeKind(args[index]!);
    if (kind === null) return null;
    common = common === null ? kind : combineSumKind(common, kind);
    if (common === null) return null;
  }
  return common;
}

function foldNumeric(name: string, args: CNode[]): CNode | null {
  if (name === 'clamp') {
    if (args.length !== 3) return null;
    if (args[0]!.kind !== 'num' || args[1]!.kind !== 'num' || args[2]!.kind !== 'num') return null;
    var clampMin = args[0] as { kind: 'num'; value: number; unit: string };
    var clampMiddle = args[1] as { kind: 'num'; value: number; unit: string };
    var clampMax = args[2] as { kind: 'num'; value: number; unit: string };
    if (clampMin.unit !== clampMiddle.unit || clampMin.unit !== clampMax.unit) return null;
    if (!foldableUnit(clampMin.unit)) return null;
    return {
      kind: 'num',
      value: Math.max(clampMin.value, Math.min(clampMiddle.value, clampMax.value)),
      unit: clampMin.unit,
    };
  }
  if (args.length === 0) return null;
  if (args[0]!.kind !== 'num') return null;
  var first = args[0] as { kind: 'num'; value: number; unit: string };
  if (!foldableUnit(first.unit)) return null;
  var folded = first.value;
  for (var index = 0; index < args.length; index++) {
    var arg = args[index]!;
    if (arg.kind !== 'num' || arg.unit !== first.unit) return null;
    var numeric = arg as { kind: 'num'; value: number; unit: string };
    folded = name === 'min' ? Math.min(folded, numeric.value) : Math.max(folded, numeric.value);
  }
  return { kind: 'num', value: folded, unit: first.unit };
}

function foldableUnit(unit: string): boolean {
  return unit === '' || unit === 'px' || unit === 'deg' || unit === 's' || unit === 'dppx';
}

function normalize(node: MathNode, resolve?: UnitResolver): CNode | null {
  if (node.kind === 'num') {
    var canonical = canonicalUnit(node.value, node.unit, resolve);
    return { kind: 'num', value: canonical.value, unit: canonical.unit };
  }
  if (node.kind === 'word') {
    if (node.word === 'nan') return { kind: 'num', value: NaN, unit: '' };
    if (node.word === 'infinity') return { kind: 'num', value: Infinity, unit: '' };
    if (node.word === 'pi' || node.word === 'e' || node.word === 'none') {
      return { kind: 'word', word: node.word };
    }
    return null;
  }
  if (node.kind === 'group') {
    var innerGroup = normalize(node.node, resolve);
    if (innerGroup === null) return null;
    if (innerGroup.kind === 'num' || innerGroup.kind === 'word') return innerGroup;
    return { kind: 'group', node: innerGroup };
  }
  if (node.kind === 'neg') {
    var operand = normalize(node.operand, resolve);
    if (operand === null) return null;
    return negateNode(operand);
  }
  if (node.kind === 'call') {
    if (node.name === 'calc') {
      if (node.args.length !== 1) return null;
      return normalize(node.args[0]!, resolve);
    }
    if (node.name === 'progress' || node.name === 'progress-no-clamp') {
      if (node.args.length !== 3) return null;
      var progressArgs: CNode[] = [];
      for (var pi = 0; pi < node.args.length; pi++) {
        var progressArg = normalize(node.args[pi]!, resolve);
        if (progressArg === null || hasNoneNode(progressArg)) return null;
        progressArgs.push(progressArg);
      }
      if (sameKindList(progressArgs) === null) return null;
      var progressFold = foldProgress(node.name === 'progress-no-clamp', progressArgs);
      if (progressFold !== null) return progressFold;
      return { kind: 'call', name: node.name, args: progressArgs };
    }
    if (node.name === 'min' || node.name === 'max' || node.name === 'clamp') {
      if (node.args.length === 0) return null;
      if (node.name === 'clamp' && node.args.length !== 3) return null;
      var args: CNode[] = [];
      for (var ai = 0; ai < node.args.length; ai++) {
        var argNode = normalize(node.args[ai]!, resolve);
        if (argNode === null) return null;
        args.push(argNode);
      }
      if (node.name === 'clamp') {
        if (isNoneNode(args[1]!)) return null;
        var minNone = isNoneNode(args[0]!);
        var maxNone = isNoneNode(args[2]!);
        if (minNone || maxNone) {
          var middleArg = args[1]!;
          var otherArg = minNone ? args[2]! : args[0]!;
          if (minNone && maxNone) return middleArg;
          var rebuilt = minNone ? 'min' : 'max';
          var pair = minNone ? [middleArg, otherArg] : [otherArg, middleArg];
          if (sameKindList(pair) === null) return null;
          var pairFold = foldNumeric(rebuilt, pair);
          if (pairFold !== null) return pairFold;
          return { kind: 'call', name: rebuilt, args: pair };
        }
      }
      if (hasNoneNode({ kind: 'call', name: node.name, args: args })) return null;
      if (sameKindList(args) === null) return null;
      if (node.name !== 'clamp' && args.length === 1) return args[0]!;
      var folded = foldNumeric(node.name, args);
      if (folded !== null) return folded;
      return { kind: 'call', name: node.name, args: args };
    }
    var normalizedArgs: CNode[] = [];
    for (var argIndex = 0; argIndex < node.args.length; argIndex++) {
      var normalizedArg = normalize(node.args[argIndex]!, resolve);
      if (normalizedArg === null) return null;
      normalizedArgs.push(normalizedArg);
    }
    if (node.name === 'abs' && normalizedArgs.length === 1) {
      var absArg = normalizedArgs[0]!;
      if (absArg.kind === 'num') {
        return { kind: 'num', value: Math.abs(absArg.value), unit: absArg.unit };
      }
      if (nodeKind(absArg) === null) return null;
      return { kind: 'call', name: 'abs', args: normalizedArgs };
    }
    var callNode: CNode = { kind: 'call', name: node.name, args: normalizedArgs };
    if (hasNoneNode(callNode)) return null;
    if (nodeKind(callNode) === null) return null;
    return callNode;
  }
  if (node.op === '+') {
    var leftSum = normalize(node.left, resolve);
    var rightSum = normalize(node.right, resolve);
    if (leftSum === null || rightSum === null) return null;
    var sumTerms: SumTerm[] = [];
    flattenSum(leftSum, 1, sumTerms);
    flattenSum(rightSum, 1, sumTerms);
    return foldSum(sumTerms);
  }
  if (node.op === '-') {
    var leftDiff = normalize(node.left, resolve);
    var rightDiff = normalize(node.right, resolve);
    if (leftDiff === null || rightDiff === null) return null;
    var diffTerms: SumTerm[] = [];
    flattenSum(leftDiff, 1, diffTerms);
    flattenSum(rightDiff, -1, diffTerms);
    return foldSum(diffTerms);
  }
  if (node.op === '*') {
    var leftProd = normalize(node.left, resolve);
    var rightProd = normalize(node.right, resolve);
    if (leftProd === null || rightProd === null) return null;
    return normalizeProduct([leftProd, rightProd]);
  }
  var leftDiv = normalize(node.left, resolve);
  var rightDiv = normalize(node.right, resolve);
  if (leftDiv === null || rightDiv === null) return null;
  if (rightDiv.kind === 'num') {
    if (leftDiv.kind === 'num' && leftDiv.unit === rightDiv.unit) {
      return { kind: 'num', value: leftDiv.value / rightDiv.value, unit: '' };
    }
    if (rightDiv.unit !== '') return { kind: 'quotient', left: leftDiv, right: rightDiv };
    if (rightDiv.value === 0) {
      return {
        kind: 'num',
        value: leftDiv.kind === 'num' ? leftDiv.value / 0 : NaN,
        unit: leftDiv.kind === 'num' ? leftDiv.unit : '',
      };
    }
    return normalizeProduct([leftDiv, { kind: 'num', value: 1 / rightDiv.value, unit: '' }]);
  }
  return { kind: 'quotient', left: leftDiv, right: rightDiv };
}

function foldProgress(noClamp: boolean, args: CNode[]): CNode | null {
  if (args[0]!.kind !== 'num' || args[1]!.kind !== 'num' || args[2]!.kind !== 'num') return null;
  var valueArg = args[0] as { kind: 'num'; value: number; unit: string };
  var startArg = args[1] as { kind: 'num'; value: number; unit: string };
  var endArg = args[2] as { kind: 'num'; value: number; unit: string };
  if (valueArg.unit !== startArg.unit || valueArg.unit !== endArg.unit) return null;
  var span = endArg.value - startArg.value;
  var offset = valueArg.value - startArg.value;
  var result: number;
  if (span === 0) {
    if (!noClamp) return { kind: 'num', value: 0, unit: '' };
    if (offset > 0) result = Infinity;
    else if (offset < 0) result = -Infinity;
    else result = 0;
  } else {
    result = offset / span;
    if (!noClamp) result = Math.min(1, Math.max(0, result));
  }
  return { kind: 'num', value: result, unit: '' };
}

function numText(value: number): string {
  if (isNaN(value)) return 'NaN';
  if (value === Infinity) return 'infinity';
  if (value === -Infinity) return '-infinity';
  return fmtNum(value);
}

function wordText(word: string): string {
  if (word === 'nan') return 'NaN';
  return word;
}

function serialize(node: CNode): string {
  if (node.kind === 'num') {
    if (!isFinite(node.value) && node.unit !== '') {
      return numText(node.value) + ' * 1' + node.unit;
    }
    return numText(node.value) + node.unit;
  }
  if (node.kind === 'word') return wordText(node.word);
  if (node.kind === 'group') return '(' + serialize(node.node) + ')';
  if (node.kind === 'call') {
    var serializedArgs = node.args
      .map(function (arg) {
        return serialize(arg);
      })
      .join(', ');
    if (node.name === 'progress-no-clamp') {
      return 'progress(no-clamp ' + serializedArgs + ')';
    }
    return node.name + '(' + serializedArgs + ')';
  }
  if (node.kind === 'neg') {
    var negated = serialize(node.node);
    if (node.node.kind === 'sum' || node.node.kind === 'quotient') return '-(' + negated + ')';
    return '-' + negated;
  }
  if (node.kind === 'quotient') {
    var left = serialize(node.left);
    var right = serialize(node.right);
    if (node.left.kind === 'sum' || node.left.kind === 'quotient') left = '(' + left + ')';
    if (node.right.kind === 'sum' || node.right.kind === 'quotient') right = '(' + right + ')';
    return left + ' / ' + right;
  }
  if (node.kind === 'product') {
    return node.factors
      .map(function (factor) {
        var body = serialize(factor);
        if (factor.kind === 'sum' || factor.kind === 'quotient') return '(' + body + ')';
        return body;
      })
      .join(' * ');
  }
  var result = '';
  for (var index = 0; index < node.terms.length; index++) {
    var term = node.terms[index]!;
    var body = serialize(term.node);
    if (
      term.node.kind === 'sum' ||
      term.node.kind === 'quotient' ||
      term.node.kind === 'product'
    ) {
      body = '(' + body + ')';
    }
    if (index === 0) {
      result = (term.sign < 0 ? '-' : '') + body;
    } else {
      result += (term.sign < 0 ? ' - ' : ' + ') + body;
    }
  }
  return result;
}

function combineSumKind(left: string | null, right: string | null): string | null {
  if (left === null || right === null) return null;
  if (left === right) return left;
  if (
    (left === 'length' && right === 'percentage') ||
    (left === 'percentage' && right === 'length') ||
    (left === 'mixed' && (right === 'length' || right === 'percentage')) ||
    (right === 'mixed' && (left === 'length' || left === 'percentage'))
  ) {
    return 'mixed';
  }
  return null;
}

function combineProductKind(left: string | null, right: string | null): string | null {
  if (left === null || right === null) return null;
  if (left === 'number') return right;
  if (right === 'number') return left;
  return null;
}

function nodeKind(node: CNode): string | null {
  if (node.kind === 'num') {
    if (node.unit === '') return 'number';
    if (node.unit === '%') return 'percentage';
    if (node.unit === 'deg') return 'angle';
    if (node.unit === 's') return 'time';
    if (node.unit === 'dppx') return 'resolution';
    if (isLengthUnit(node.unit)) return 'length';
    return null;
  }
  if (node.kind === 'word') return node.word === 'pi' || node.word === 'e' ? 'number' : null;
  if (node.kind === 'group') return nodeKind(node.node);
  if (node.kind === 'neg') return nodeKind(node.node);
  if (node.kind === 'sum') {
    var sumKind: string | null = null;
    for (var index = 0; index < node.terms.length; index++) {
      var termKind = nodeKind(node.terms[index]!.node);
      sumKind = sumKind === null ? termKind : combineSumKind(sumKind, termKind);
      if (sumKind === null) return null;
    }
    return sumKind;
  }
  if (node.kind === 'product') {
    var productKind: string | null = 'number';
    for (var factorIndex = 0; factorIndex < node.factors.length; factorIndex++) {
      productKind = combineProductKind(productKind, nodeKind(node.factors[factorIndex]!));
      if (productKind === null) return null;
    }
    return productKind;
  }
  if (node.kind === 'quotient') {
    var leftKind = nodeKind(node.left);
    var rightKind = nodeKind(node.right);
    if (leftKind === null || rightKind === null) return null;
    if (rightKind === 'number') return leftKind;
    if (leftKind === rightKind) return 'number';
    return null;
  }
  if (node.kind === 'call') {
    var argCount = node.args.length;
    if (node.name === 'progress' || node.name === 'progress-no-clamp') {
      return argCount === 3 ? 'number' : null;
    }
    if (node.name === 'sibling-index') return argCount === 0 ? 'number' : null;
    if (node.name === 'sign') return argCount === 1 && nodeKind(node.args[0]!) !== null ? 'number' : null;
    if (node.name === 'sin' || node.name === 'cos' || node.name === 'tan') {
      if (argCount !== 1) return null;
      var trigKind = nodeKind(node.args[0]!);
      return trigKind === 'number' || trigKind === 'angle' ? 'number' : null;
    }
    if (node.name === 'asin' || node.name === 'acos' || node.name === 'atan') {
      return argCount === 1 && nodeKind(node.args[0]!) === 'number' ? 'angle' : null;
    }
    if (node.name === 'atan2') {
      if (argCount !== 2) return null;
      return sameKindList(node.args) === null ? null : 'angle';
    }
    if (node.name === 'pow') {
      if (argCount !== 2) return null;
      return nodeKind(node.args[0]!) === 'number' && nodeKind(node.args[1]!) === 'number'
        ? 'number'
        : null;
    }
    if (node.name === 'sqrt' || node.name === 'exp') {
      return argCount === 1 && nodeKind(node.args[0]!) === 'number' ? 'number' : null;
    }
    if (node.name === 'log') {
      if (argCount !== 1 && argCount !== 2) return null;
      if (nodeKind(node.args[0]!) !== 'number') return null;
      if (argCount === 2 && nodeKind(node.args[1]!) !== 'number') return null;
      return 'number';
    }
    if (node.name === 'min' || node.name === 'max' || node.name === 'clamp') {
      if (node.name === 'clamp' && argCount !== 3) return null;
      if (node.name !== 'clamp' && argCount < 1) return null;
      return sameKindList(node.args);
    }
    if (node.name === 'abs') {
      return argCount === 1 ? nodeKind(node.args[0]!) : null;
    }
    if (node.name === 'hypot') {
      if (argCount < 1) return null;
      return sameKindList(node.args);
    }
    if (node.name === 'round') {
      if (argCount !== 1 && argCount !== 2) return null;
      return sameKindList(node.args);
    }
    if (node.name === 'mod' || node.name === 'rem') {
      if (argCount !== 2) return null;
      return sameKindList(node.args);
    }
    return null;
  }
  return null;
}

/** Returns the CSS type of one math function value, or null when invalid. */
export function mathValueKind(token: string): string | null {
  var trimmed = token.trim();
  if (trimmed === '') return null;
  var tokens = tokenize(trimmed);
  if (tokens === null || tokens.length === 0) return null;
  var node = parseNode(tokens);
  if (node === null) return null;
  var normalized = normalize(node);
  if (normalized === null) return null;
  return nodeKind(normalized);
}

function outerMathSerialization(normalized: CNode, computed: boolean): string {
  var body = serialize(normalized);
  if (normalized.kind === 'num' || normalized.kind === 'word' || normalized.kind === 'call' || normalized.kind === 'neg') {
    if (computed || normalized.kind !== 'num') return body;
    return 'calc(' + body + ')';
  }
  return 'calc(' + body + ')';
}

/** Returns the canonical serialization of one `calc()` value, or null. */
export function canonicalMathFunction(token: string): string | null {
  var trimmed = token.trim();
  var lower = trimmed.toLowerCase();
  if (lower.slice(0, 5) !== 'calc(' || trimmed.charAt(trimmed.length - 1) !== ')') return null;
  var tokens = tokenize(trimmed.slice(5, -1));
  if (tokens === null || tokens.length === 0) return null;
  var node = parseNode(tokens);
  if (node === null) return null;
  var normalized = normalize(node);
  if (normalized === null) return null;
  if (normalized.kind === 'call') return serialize(normalized);
  return 'calc(' + serialize(normalized) + ')';
}

/** Returns the canonical serialization of one math function value, or null. */
export function canonicalMathValue(token: string): string | null {
  var trimmed = token.trim();
  var lower = trimmed.toLowerCase();
  if (lower.slice(0, 5) === 'calc(') return canonicalMathFunction(trimmed);
  var tokens = tokenize(trimmed);
  if (tokens === null || tokens.length === 0) return null;
  var node = parseNode(tokens);
  if (node === null) return null;
  var normalized = normalize(node);
  if (normalized === null) return null;
  return outerMathSerialization(normalized, false);
}

/** Returns the computed serialization of one math value, resolving relative
 * lengths with the supplied font context and keeping percentages. */
export function computedMathValue(
  token: string,
  ctx: { fontSize?: number; rootFontSize?: number; lineHeight?: number; rootLineHeight?: number },
): string | null {
  var trimmed = token.trim();
  if (trimmed === '') return null;
  var inner = trimmed;
  if (trimmed.toLowerCase().slice(0, 5) === 'calc(' && trimmed.charAt(trimmed.length - 1) === ')') {
    inner = trimmed.slice(5, -1);
  }
  var tokens = tokenize(inner);
  if (tokens === null || tokens.length === 0) return null;
  var node = parseNode(tokens);
  if (node === null) return null;
  var resolver: UnitResolver = function (value: number, unit: string) {
    if (unit === '' || unit === '%' || unit === 'fr') return null;
    var factor = lengthFactor(unit, ctx);
    if (factor === null) return null;
    return { value: value * factor, unit: 'px' };
  };
  var normalized = normalize(node, resolver);
  if (normalized === null) return null;
  return outerMathSerialization(normalized, true);
}
