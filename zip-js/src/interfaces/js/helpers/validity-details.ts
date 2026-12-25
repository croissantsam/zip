// validity-details module of the DOM interface helpers.
import { host as zipHost } from 'zip:host';
import {
  PARSER_FORMS,
  defaultActive,
  parsePseudoSelector,
  plainGet,
  plainHas,
  previousMatches,
  rawProperty,
  splitSelectorList,
  topLevelMask,
} from './core-types';
import { CUSTOM_ERRORS, LISTED_FORM, SUBMITTING, asciiLower } from './tables-data';
import { STEP_TYPES, isValidFloat, trustedEvent } from './form-state';
import { defaultStep, stepBase, stepScale, unitsOf } from './validation-patterns';
import { VALIDITY_OWNERS, VALIDITY_STATES, ValidityState, stepAligned } from './validity-state';
import type { Doc } from './core-types';
import { windowState } from '../../../shared/window-state';
import type { El } from './focus-inert';
import { inputType, isDisabledControl, matchesFocus, shadowRootOf } from './focus-inert';
import { BAD_INPUT, USER_MODIFIED } from './interfaces-core';
import {
  activeOf,
  checkedOf,
  focusVisibleOf,
  formOwner,
  headingLevelOf,
  languageCondition,
  selectorReadOnly,
} from './focus-helpers';
import { labeledControl, submitButton } from './links-activation';
import { formValidates } from './forms-submit';
import { POPOVER_OPEN } from './popovers-dialog';
import { controlValue, isInput, isTextControl } from './form-controls';
import { indeterminateOf } from './select-output';
import { directionalityOf, optionSelected } from './select-tables';
import {
  isMutableControl,
  isValidationCandidate,
  patternMismatchOf,
  rangeOverflowOf,
  rangeUnderflowOf,
  tooLongOf,
  typeMismatchOf,
  valueMissingOf,
} from './validation-validity';

export function selectorValid(element: El) {
  var name = element.localName;
  if (name === 'form' || name === 'fieldset') {
    var controls =
      name === 'form'
        ? formValidationControls(element)
        : typeof element.querySelectorAll === 'function'
          ? element.querySelectorAll('button, input, object, output, select, textarea')
          : [];
    for (var index = 0; index < controls.length; index++) {
      var control = controls[index];
      if ((LISTED_FORM as Record<string, boolean>)[control!.localName] !== true) continue;
      if ((control as unknown as El).willValidate !== true) continue;
      if (isValidControl(control! as unknown as El) !== true) return false;
    }
    return true;
  }
  return isValidControl(element);
}

function validityApplies(element: El) {
  var name = element.localName;
  if (name === 'form' || name === 'fieldset') return true;
  if (name !== 'input' && name !== 'select' && name !== 'textarea') return false;
  return element['willValidate'] === true;
}

export function valueMatchesValid(element: El) {
  if (!validityApplies(element)) return false;
  return selectorValid(element);
}

export function valueMatchesInvalid(element: El) {
  if (!validityApplies(element)) return false;
  return !selectorValid(element);
}

var REQUIRED_INPUT_TYPES: Record<string, boolean> = {
  text: true,
  search: true,
  url: true,
  tel: true,
  email: true,
  password: true,
  date: true,
  month: true,
  week: true,
  time: true,
  'datetime-local': true,
  number: true,
  checkbox: true,
  radio: true,
  file: true,
};

function takesRequired(element: El) {
  var name = element.localName;
  if (name === 'select' || name === 'textarea') return true;
  if (name !== 'input') return false;
  return REQUIRED_INPUT_TYPES[inputType(element)] === true;
}

function rangeHasLimits(element: El) {
  if (!isInput(element) || !isValidationCandidate(element)) return false;
  if (!isMutableControl(element)) return false;
  var kind = inputType(element);
  if ((STEP_TYPES as Record<string, boolean>)[kind] !== true) return false;
  if (kind === 'range') return true;
  return plainHas(element, 'min') || plainHas(element, 'max');
}

var PLACEHOLDER_INPUT_TYPES: Record<string, boolean> = {
  text: true,
  search: true,
  url: true,
  tel: true,
  email: true,
  password: true,
  number: true,
};

function placeholderShown(element: El) {
  var name = element.localName;
  if (isDisabledControl(element)) return false;
  if (name === 'input') {
    if (PLACEHOLDER_INPUT_TYPES[inputType(element)] !== true) return false;
    return plainHas(element, 'placeholder') && controlValue(element) === '';
  }
  if (name === 'textarea') {
    return plainHas(element, 'placeholder') && controlValue(element) === '';
  }
  return false;
}

function isDefaultButton(element: El) {
  var form = formOwner(element);
  if (form === null || form === undefined || form.localName !== 'form') return false;
  var document_ = element.ownerDocument;
  if (
    document_ === null ||
    document_ === undefined ||
    typeof document_.querySelectorAll !== 'function'
  ) {
    return false;
  }
  var all = document_.querySelectorAll('button, input');
  for (var index = 0; index < all.length; index++) {
    var candidate = all[index] as unknown as El;
    if (submitButton(candidate) && formOwner(candidate) === form) return candidate === element;
  }
  return false;
}

function isDefaultControl(element: El) {
  var name = element.localName;
  if (name === 'option') return optionSelected(element);
  if (name === 'button') return submitButton(element) && isDefaultButton(element);
  if (name !== 'input') return false;
  var kind = inputType(element);
  if (kind === 'checkbox' || kind === 'radio') return plainHas(element, 'checked');
  if (kind === 'submit' || kind === 'image') return isDefaultButton(element);
  return false;
}

export function pseudoCondition(element: El, pseudo: unknown, argument: unknown) {
  if (pseudo === 'heading') {
    var noHeading = headingLevelOf(element);
    if (noHeading === null) return false;
    var wantedHeading = String(argument).trim();
    if (wantedHeading === '') return true;
    return Number(wantedHeading) === noHeading;
  }
  if (pseudo === 'active') return elementIsActive(element);
  if (pseudo === 'focus') {
    var document_ = element.ownerDocument;
    if (document_ === null || document_ === undefined) return false;
    var active = activeOf(document_ as unknown as Doc);
    if (!matchesFocus(element, active as unknown as El)) return false;
    if (element.localName === 'iframe' || element.localName === 'frame') {
      var child = (
        element as unknown as {
          contentDocument?: {
            activeElement?: El | null;
            body?: El | null;
            documentElement?: El | null;
          };
        }
      ).contentDocument;
      if (child !== null && child !== undefined) {
        var childActive = child.activeElement;
        if (
          childActive !== null &&
          childActive !== undefined &&
          childActive !== child.body &&
          childActive !== child.documentElement
        ) {
          return false;
        }
      }
    }
    return true;
  }
  if (pseudo === 'focus-within') {
    var owner = element.ownerDocument;
    if (owner === null || owner === undefined) return false;
    var focused = activeOf(owner as unknown as Doc) as unknown as El;
    if (focused === null || focused === undefined) return false;
    // With no focused element the document reports its default active
    // element, which does not make `:focus-within` match anything.
    if (focused === defaultActive(owner as unknown as Doc)) return false;
    return flatContains(element, focused);
  }
  if (pseudo === 'hover') {
    var hovered = hoverTargetOf(element.ownerDocument);
    return hovered !== null && hovered !== undefined && flatContains(element, hovered);
  }
  if (pseudo === 'focus-visible') return focusVisibleOf(element);
  if (pseudo === 'popover-open') return POPOVER_OPEN.has(element);
  if (pseudo === 'valid') return valueMatchesValid(element);
  if (pseudo === 'invalid') return valueMatchesInvalid(element);
  if (pseudo === 'user-valid' || pseudo === 'user-invalid') return false;
  if (pseudo === 'read-only') return selectorReadOnly(element);
  if (pseudo === 'read-write') return !selectorReadOnly(element);
  if (pseudo === 'indeterminate') {
    if (isInput(element)) return indeterminateOf(element);
    return element.localName === 'progress' && !plainHas(element, 'value');
  }
  if (pseudo === 'checked') {
    if (isInput(element)) {
      var checkedKind = inputType(element);
      return (checkedKind === 'checkbox' || checkedKind === 'radio') && checkedOf(element);
    }
    return element.localName === 'option' && optionSelected(element);
  }
  if (pseudo === 'default') return isDefaultControl(element);
  if (pseudo === 'required') return takesRequired(element) && plainHas(element, 'required');
  if (pseudo === 'optional') {
    var optionalName = element.localName;
    if (optionalName !== 'input' && optionalName !== 'select' && optionalName !== 'textarea') {
      return false;
    }
    return !(takesRequired(element) && plainHas(element, 'required'));
  }
  if (pseudo === 'in-range') {
    return rangeHasLimits(element) && !rangeUnderflowOf(element) && !rangeOverflowOf(element);
  }
  if (pseudo === 'out-of-range') {
    return rangeHasLimits(element) && (rangeUnderflowOf(element) || rangeOverflowOf(element));
  }
  if (pseudo === 'placeholder-shown') return placeholderShown(element);
  if (pseudo === 'lang') return languageCondition(element, argument);
  if (pseudo === 'dir') {
    var wanted = String(argument).trim().toLowerCase();
    return wanted === directionalityOf(element);
  }
  return false;
}

function hoverTargetOf(document_: Doc | null | undefined) {
  if (document_ === null || document_ === undefined) return null;
  var view = (document_ as unknown as { defaultView?: object | null }).defaultView;
  var root: object = view !== null && view !== undefined ? view : globalThis;
  try {
    var top = (root as unknown as { top?: object }).top;
    if (top !== null && top !== undefined && typeof top === 'object') root = top;
  } catch (error) {}
  var hovered = windowState(root)['hoverTarget'];
  return hovered === null || hovered === undefined ? null : (hovered as El);
}

// Whether `element` is an inclusive ancestor of `node` in the flat tree.
//
// A light child of a shadow host reaches the slot that assigns it, and a
// light child that no slot assigns leaves the flat tree. A shadow root
// reaches its host.
function flatContains(element: El, node: El): boolean {
  var current: El | null = node;
  var guard = 0;
  while (current !== null && current !== undefined && guard < 1024) {
    guard++;
    if (current === element) return true;
    var slot = current.assignedSlot as unknown as El | null | undefined;
    if (slot !== null && slot !== undefined) {
      current = slot;
      continue;
    }
    var parent = current.parentNode as unknown as El | null | undefined;
    if (parent === null || parent === undefined) return false;
    if (parent.nodeType === 11) {
      var host = parent['host'] as unknown as El | null | undefined;
      if (host === null || host === undefined) return false;
      current = host;
      continue;
    }
    if (parent.nodeType === 1 && shadowRootOf(parent) !== null) {
      return false;
    }
    current = parent;
  }
  return false;
}

// An element matches :active while a pointer presses it or its label, or
// while the spacebar holds down the focused element.
function elementIsActive(element: El) {
  var state = windowState(globalThis);
  var pointer = state['activePointerTarget'];
  if (pointer !== null && pointer !== undefined) {
    var current = pointer as El | null;
    while (current !== null && current !== undefined) {
      if (current === element) return true;
      if (current.nodeType !== 1) break;
      if (current.localName === 'label' && labeledControl(current) === element) return true;
      current = current.parentNode as unknown as El | null;
    }
  }
  var key = state['activeKeyTarget'];
  if (key === null || key === undefined || key !== element) return false;
  var document_ = element.ownerDocument;
  if (document_ === null || document_ === undefined) return false;
  return activeOf(document_ as unknown as Doc) === element;
}

// Splits a selector into compounds and the combinators between them.
//
// The split ignores parentheses and brackets, so `:not(.a .b)` is one
// compound. Returns null when the selector has no compound.
function parseComplex(selector: string) {
  var text = selector.trim();
  if (text === '') return null;
  var mask = topLevelMask(text);
  var compounds: string[] = [];
  var combinators: string[] = [];
  var current = '';
  var pending = '';
  function flush() {
    if (current === '') return;
    if (compounds.length > 0) combinators.push(pending === '' ? ' ' : pending);
    compounds.push(current);
    current = '';
    pending = '';
  }
  for (var index = 0; index < text.length; index++) {
    var code = text.charAt(index);
    var top = mask[index] === true;
    if (top && (code === '>' || code === '+' || code === '~')) {
      flush();
      pending = code;
      continue;
    }
    if (top && /\s/.test(code)) {
      flush();
      if (compounds.length > 0 && pending === '') pending = ' ';
      continue;
    }
    current += code;
  }
  flush();
  if (compounds.length === 0) return null;
  return { compounds: compounds, combinators: combinators };
}

var DYNAMIC_PSEUDO_NAMES: Record<string, boolean> = {
  hover: true,
  invalid: true,
  valid: true,
  'user-invalid': true,
  'user-valid': true,
  'read-only': true,
  'read-write': true,
  active: true,
  'focus-visible': true,
  'focus-within': true,
  focus: true,
  'popover-open': true,
  'placeholder-shown': true,
  'out-of-range': true,
  'in-range': true,
  indeterminate: true,
  checked: true,
  required: true,
  optional: true,
  default: true,
};

function isIdentCode(code: string) {
  return /[A-Za-z0-9_-]/.test(code);
}

function closingParen(text: string, open: number) {
  var depth = 0;
  var quote = '';
  for (var index = open; index < text.length; index++) {
    var code = text.charAt(index);
    if (quote !== '') {
      if (code === '\\') index += 1;
      else if (code === quote) quote = '';
      continue;
    }
    if (code === '"' || code === "'") {
      quote = code;
      continue;
    }
    if (code === '(') depth += 1;
    else if (code === ')') {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}

// Finds the dynamic pseudo-classes of a selector at the top level, including
// `:not()`, `:is()`, `:where()` and `:has()` when their arguments hold one.
function scanCompound(compound: string) {
  var pseudos: string[] = [];
  var functions: Array<{ name: string; args: string }> = [];
  var base = '';
  var quote = '';
  var brackets = 0;
  for (var index = 0; index < compound.length; index++) {
    var code = compound.charAt(index);
    if (quote !== '') {
      base += code;
      if (code === '\\' && index + 1 < compound.length) {
        base += compound.charAt(index + 1);
        index += 1;
      } else if (code === quote) quote = '';
      continue;
    }
    if (code === '"' || code === "'") {
      quote = code;
      base += code;
      continue;
    }
    if (code === '[') {
      brackets += 1;
      base += code;
      continue;
    }
    if (code === ']') {
      brackets = Math.max(0, brackets - 1);
      base += code;
      continue;
    }
    if (code !== ':' || brackets > 0 || compound.charAt(index + 1) === ':') {
      base += code;
      continue;
    }
    var end = index + 1;
    while (end < compound.length && isIdentCode(compound.charAt(end))) end += 1;
    var name = compound.slice(index + 1, end).toLowerCase();
    if (compound.charAt(end) === '(') {
      var close = closingParen(compound, end);
      if (close < 0) {
        base += compound.slice(index);
        break;
      }
      var args = compound.slice(end + 1, close);
      if (
        (name === 'not' || name === 'is' || name === 'where' || name === 'has') &&
        containsDynamic(args)
      ) {
        functions.push({ name: name, args: args });
      } else {
        base += compound.slice(index, close + 1);
      }
      index = close;
      continue;
    }
    if (DYNAMIC_PSEUDO_NAMES[name] === true) {
      pseudos.push(name);
    } else {
      base += compound.slice(index, end);
    }
    index = end - 1;
  }
  var trimmed = base.trim();
  return {
    base: trimmed === '' ? '*' : trimmed,
    pseudos: pseudos,
    functions: functions,
    dynamic: pseudos.length > 0 || functions.length > 0,
  };
}

function containsDynamic(text: string) {
  var quote = '';
  var brackets = 0;
  for (var index = 0; index < text.length; index++) {
    var code = text.charAt(index);
    if (quote !== '') {
      if (code === '\\') index += 1;
      else if (code === quote) quote = '';
      continue;
    }
    if (code === '"' || code === "'") {
      quote = code;
      continue;
    }
    if (code === '[') {
      brackets += 1;
      continue;
    }
    if (code === ']') {
      brackets = Math.max(0, brackets - 1);
      continue;
    }
    if (code !== ':' || brackets > 0 || text.charAt(index + 1) === ':') continue;
    var end = index + 1;
    while (end < text.length && isIdentCode(text.charAt(end))) end += 1;
    var name = text.slice(index + 1, end).toLowerCase();
    if (text.charAt(end) === '(') {
      var close = closingParen(text, end);
      if (close < 0) return false;
      var args = text.slice(end + 1, close);
      if (name === 'not' || name === 'is' || name === 'where' || name === 'has') {
        if (containsDynamic(args)) return true;
      }
      index = close;
      continue;
    }
    if (DYNAMIC_PSEUDO_NAMES[name] === true) return true;
    index = end - 1;
  }
  return false;
}

function descendantsOf(element: El) {
  var found: El[] = [];
  var stack: El[] = [];
  var children = element.children;
  for (var index = 0; children !== undefined && index < children.length; index++) {
    stack.push(children[index] as unknown as El);
  }
  while (stack.length > 0) {
    var current = stack.pop()!;
    found.push(current);
    var nested = current.children;
    for (var child = 0; nested !== undefined && child < nested.length; child++) {
      stack.push(nested[child] as unknown as El);
    }
  }
  return found;
}

function matchesHas(element: El, args: string) {
  var branches = splitSelectorList(args);
  for (var branch = 0; branch < branches.length; branch++) {
    var text = branches[branch]!.trim();
    if (text === '') continue;
    var combinator = ' ';
    if (text.charAt(0) === '>' || text.charAt(0) === '+' || text.charAt(0) === '~') {
      combinator = text.charAt(0);
      text = text.slice(1).trim();
    }
    var candidates: El[] = [];
    if (combinator === '>') {
      var children = element.children;
      for (var index = 0; children !== undefined && index < children.length; index++) {
        candidates.push(children[index] as unknown as El);
      }
    } else if (combinator === '+') {
      var next = element.nextElementSibling as unknown as El | null;
      if (next !== null && next !== undefined) candidates.push(next);
    } else if (combinator === '~') {
      var sibling = element.nextElementSibling as unknown as El | null;
      while (sibling !== null && sibling !== undefined) {
        candidates.push(sibling);
        sibling = sibling.nextElementSibling as unknown as El | null;
      }
    } else {
      candidates = descendantsOf(element);
    }
    for (var at = 0; at < candidates.length; at++) {
      if (matchesSelectorBranch(candidates[at]!, text)) return true;
    }
  }
  return false;
}

function compoundMatchesPseudo(element: El, compound: string): boolean {
  var parts = scanCompound(compound);
  for (var index = 0; index < parts.pseudos.length; index++) {
    if (!pseudoCondition(element, parts.pseudos[index], '')) return false;
  }
  for (var fn = 0; fn < parts.functions.length; fn++) {
    var entry = parts.functions[fn]!;
    if (entry.name === 'has') {
      if (!matchesHas(element, entry.args)) return false;
      continue;
    }
    var list = splitSelectorList(entry.args);
    var any = false;
    for (var part = 0; part < list.length; part++) {
      var inner = list[part]!.trim();
      if (inner !== '' && matchesSelectorBranch(element, inner)) {
        any = true;
        break;
      }
    }
    if (entry.name === 'not') {
      if (any) return false;
    } else if (!any) {
      return false;
    }
  }
  if (parts.base === '*') return true;
  try {
    return previousMatches.call(element, parts.base);
  } catch (error) {
    return false;
  }
}

function matchComplexFrom(
  element: El,
  parsed: ReturnType<typeof parseComplex>,
  index: number,
): boolean {
  if (parsed === null) return false;
  if (!compoundMatchesPseudo(element, parsed.compounds[index]!)) return false;
  if (index === 0) return true;
  var combinator = parsed.combinators[index - 1];
  if (combinator === '>') {
    var parent = element.parentElement as unknown as El | null;
    return parent !== null && parent !== undefined && matchComplexFrom(parent, parsed, index - 1);
  }
  if (combinator === '+') {
    var previous = element.previousElementSibling as unknown as El | null;
    return (
      previous !== null && previous !== undefined && matchComplexFrom(previous, parsed, index - 1)
    );
  }
  if (combinator === '~') {
    var sibling = element.previousElementSibling as unknown as El | null;
    while (sibling !== null && sibling !== undefined) {
      if (matchComplexFrom(sibling, parsed, index - 1)) return true;
      sibling = sibling.previousElementSibling as unknown as El | null;
    }
    return false;
  }
  var ancestor = element.parentElement as unknown as El | null;
  while (ancestor !== null && ancestor !== undefined) {
    if (matchComplexFrom(ancestor, parsed, index - 1)) return true;
    ancestor = ancestor.parentElement as unknown as El | null;
  }
  return false;
}

function matchesSelectorBranch(element: El, selector: string): boolean {
  var trimmed = selector.trim();
  if (trimmed === '') return false;
  if (!containsDynamic(trimmed)) {
    try {
      return previousMatches.call(element, trimmed);
    } catch (error) {
      return false;
    }
  }
  var parsed = parseComplex(trimmed);
  if (parsed === null) return false;
  return matchComplexFrom(element, parsed, parsed.compounds.length - 1);
}

// Matches a selector that holds a dynamic pseudo-class in any compound, and
// returns null when no compound has one, so the engine handles the selector.
export function matchesWithPseudo(element: El, selector: string): boolean | null {
  var text = String(selector);
  if (!containsDynamic(text)) return null;
  var branches = splitSelectorList(text);
  for (var index = 0; index < branches.length; index++) {
    if (matchesSelectorBranch(element, branches[index]!)) return true;
  }
  return false;
}

export function selectWithPseudo(
  root: El,
  selector: string,
  queryAll: (this: El, selector: string) => NodeListOf<Element>,
) {
  var text = String(selector);
  var parts = splitSelectorList(text);
  var hasPseudo = false;
  for (var index = 0; index < parts.length; index++) {
    var branch = parts[index]!.trim();
    if (containsDynamic(branch) || parsePseudoSelector(branch) !== null) {
      hasPseudo = true;
      break;
    }
  }
  if (!hasPseudo) return null;
  // Validate the whole selector first, so a bad selector still throws.
  var parse = (zipHost as unknown as { __zipParseSelector?: (value: string) => unknown })
    .__zipParseSelector;
  if (typeof parse === 'function') {
    if (typeof parse(text) !== 'string') queryAll.call(root, text);
  } else {
    queryAll.call(root, text);
  }
  var candidates = queryAll.call(root, '*');
  var found = [];
  for (var candidateIndex = 0; candidateIndex < candidates.length; candidateIndex++) {
    var element = candidates[candidateIndex] as unknown as El;
    for (var branchIndex = 0; branchIndex < parts.length; branchIndex++) {
      var rawBranch = parts[branchIndex]!;
      var branchText = rawBranch.trim();
      var matched = false;
      if (containsDynamic(branchText)) {
        matched = matchesSelectorBranch(element, branchText);
      } else {
        var parsed = parsePseudoSelector(branchText);
        if (parsed !== null) {
          matched =
            previousMatches.call(element, parsed.base) &&
            pseudoCondition(element, parsed.pseudo, parsed.argument);
        } else {
          matched = previousMatches.call(element, rawBranch);
        }
      }
      if (matched) {
        found.push(element);
        break;
      }
    }
  }
  return found;
}

export function submitFormFrom(form: El, submitter: El | null, trusted: boolean) {
  if (form === null || form === undefined || form.isConnected !== true) return;
  if (SUBMITTING.has(form)) return;
  SUBMITTING.add(form);
  try {
    if (formValidates(form, submitter) && checkElementValidity(form) !== true) {
      return;
    }
    var event = trusted
      ? trustedEvent('submit', { bubbles: true, cancelable: true, composed: true })
      : new Event('submit', { bubbles: true, cancelable: true, composed: true });
    Object.defineProperty(event, 'submitter', {
      value:
        submitter !== null && submitter !== undefined && typeof submitter === 'object'
          ? submitter
          : null,
      enumerable: true,
      configurable: true,
    });
    if (form.dispatchEvent(event as unknown as Event)) {
      zipHost.__zipFormSubmit(
        form,
        submitter === null || submitter === undefined ? null : submitter,
      );
    }
  } finally {
    SUBMITTING.delete(form);
  }
}

export var requestSubmit = function (this: El, submitter: El | null) {
  if (this.localName !== 'form') {
    throw new TypeError('Illegal invocation');
  }
  if (submitter !== null && submitter !== undefined) {
    if (submitButton(submitter) !== true) {
      throw new TypeError(
        "Failed to execute 'requestSubmit': the submitter is not a submit button",
      );
    }
    if (formOwner(submitter) !== this) {
      throw new DOMException('The submitter is not owned by the form', 'NotFoundError');
    }
  }
  submitFormFrom(this, submitter === null || submitter === undefined ? null : submitter, false);
};

export function stepMismatchOf(element: El) {
  if (!isValidationCandidate(element) || !isInput(element)) return false;
  var kind = inputType(element);
  if ((STEP_TYPES as Record<string, boolean>)[kind] !== true) return false;
  var stepText = plainGet(element, 'step');
  if (stepText !== null && asciiLower(String(stepText).trim()) === 'any') return false;
  var valueText;
  var baseText;
  if (kind === 'number' || kind === 'range') {
    valueText = controlValue(element);
    if (valueText === '' || isValidFloat(valueText) === false) return false;
    var minText = plainGet(element, 'min');
    if (minText !== null && isValidFloat(String(minText).trim())) {
      baseText = String(minText).trim();
    } else {
      var baseAttribute = plainGet(element, 'value');
      baseText =
        baseAttribute !== null && isValidFloat(String(baseAttribute).trim())
          ? String(baseAttribute).trim()
          : '0';
    }
  } else {
    var value = unitsOf(kind, controlValue(element));
    if (value === null) return false;
    valueText = String(value);
    baseText = String(stepBase(kind, plainGet(element, 'min')));
  }
  var step: string | number = defaultStep(kind);
  if (stepText !== null && isValidFloat(String(stepText).trim())) {
    var parsed = Number(stepText);
    if (parsed > 0) step = (stepText as string).trim();
  }
  var aligned = stepAligned(valueText, baseText, String(step), stepScale(kind));
  if (aligned !== null) return !aligned;
  var number = Number(valueText);
  var stepSize = Number(step) * stepScale(kind);
  if (stepSize <= 0) return false;
  var remainder = (number - Number(baseText)) % stepSize;
  var tolerance = 1e-9 * Math.max(1, Math.abs(stepSize));
  return (
    Math.abs(remainder) > tolerance &&
    Math.abs(Math.abs(remainder) - Math.abs(stepSize)) > tolerance
  );
}

export function tooShortOf(element: El) {
  if (!isTextControl(element) || !USER_MODIFIED.has(element)) return false;
  if (isInput(element)) {
    var kind = inputType(element);
    if (
      kind !== 'text' &&
      kind !== 'search' &&
      kind !== 'url' &&
      kind !== 'tel' &&
      kind !== 'email' &&
      kind !== 'password'
    ) {
      return false;
    }
  }
  var raw = plainGet(element, 'minlength');
  if (raw === null) return false;
  var match = /^[ \t\n\f\r]*(\d+)/.exec(String(raw));
  if (match === null) return false;
  var value = controlValue(element);
  if (value === '') return false;
  return Array.from(value).length < Number(match[1]);
}

export function customErrorOf(element: El) {
  var message = CUSTOM_ERRORS.get(element);
  return message !== undefined && message !== '';
}

export function isValidControl(element: El) {
  return !(
    BAD_INPUT.has(element) ||
    valueMissingOf(element) ||
    typeMismatchOf(element) ||
    patternMismatchOf(element) ||
    tooLongOf(element) ||
    tooShortOf(element) ||
    rangeUnderflowOf(element) ||
    rangeOverflowOf(element) ||
    stepMismatchOf(element) ||
    customErrorOf(element)
  );
}

export function validityStateOf(element: El) {
  var state = VALIDITY_STATES.get(element);
  if (state === undefined) {
    state = Object.create(ValidityState.prototype);
    VALIDITY_STATES.set(element, state);
    VALIDITY_OWNERS.set(state, element);
  }
  return state;
}

export function fireInvalid(element: El) {
  element.dispatchEvent(new Event('invalid', { bubbles: false, cancelable: true }));
}

export function formValidationControls(form: El) {
  var controls: El[] = [];
  var document = form.ownerDocument;
  var root = document === null || document === undefined ? form : document;
  var found = [];
  if (typeof form.querySelectorAll === 'function') {
    var inside = form.querySelectorAll('button, fieldset, input, object, output, select, textarea');
    for (var index = 0; index < inside.length; index++) found.push(inside[index]);
  }
  if (typeof root.querySelectorAll === 'function' && root !== form) {
    var all = root.querySelectorAll('button, input, object, output, select, textarea');
    for (var extra = 0; extra < all.length; extra++) {
      if (found.indexOf(all[extra]) < 0) found.push(all[extra]);
    }
  }
  for (var item = 0; item < found.length; item++) {
    var element = found[item];
    if ((LISTED_FORM as Record<string, boolean>)[element!.localName!] !== true) continue;
    if (formOwner(element! as unknown as El) !== form) continue;
    if (controls.indexOf(element as unknown as El) < 0) controls.push(element as unknown as El);
  }
  return controls;
}

export function checkElementValidity(element: El) {
  if (element.localName === 'form') {
    var controls = formValidationControls(element);
    var valid = true;
    for (var index = 0; index < controls.length; index++) {
      var control = controls[index];
      if (control!.willValidate !== true) continue;
      if (control!.validity!.valid === false) {
        fireInvalid(control!);
        valid = false;
      }
    }
    return valid;
  }
  if ((LISTED_FORM as Record<string, boolean>)[element.localName] !== true) return true;
  if (element['willValidate'] !== true) return true;
  if (element['validity']!.valid === true) return true;
  fireInvalid(element);
  return false;
}

// A subtree move can change the form owner of the radios inside it. The
// checked ones clear the other checked radios of their new group.
export function resetParserFormOwner(node: El) {
  if (node === null || typeof node !== 'object') return;
  var name = rawProperty(node, 'localName');
  if (
    name === 'button' ||
    name === 'fieldset' ||
    name === 'img' ||
    name === 'input' ||
    name === 'object' ||
    name === 'output' ||
    name === 'select' ||
    name === 'textarea'
  ) {
    PARSER_FORMS.delete(node);
  }
  if (name === 'form') {
    PARSER_FORMS.forEach(function (owner, control) {
      if (owner === node) PARSER_FORMS.delete(control);
    });
  }
}

// A move keeps a parser association only when the control and its form stay
// on the same side of the moved subtree. An entry that crosses the boundary
// of the move is dropped.
export function resetMovedParserFormOwners(node: El) {
  if (node === null || typeof node !== 'object' || typeof node.contains !== 'function') return;
  var moved = node;
  PARSER_FORMS.forEach(function (owner, control) {
    var controlInside = moved.contains(control as unknown as Node);
    var ownerInside = moved.contains(owner as unknown as Node);
    if (controlInside !== ownerInside) PARSER_FORMS.delete(control);
  });
}

export var DIALOG_CHANGING = new WeakSet();

export var DIALOG_REQUESTING = new WeakSet();

export var DIALOG_TOGGLE_PENDING = new WeakMap();

export var DIALOG_DOCUMENTS = new WeakSet();

export var DIALOG_PREVIOUS_FOCUS = new WeakMap();

export var DIALOG_SHOWN = new WeakSet();

export var DIALOG_CLOSING_MODELESS = new WeakSet();

export var DETAILS_TOGGLE_PENDING = new WeakMap<
  El,
  { oldState: string; newState: string; source: unknown }
>();

export var DETAILS_OPEN_STATE = new WeakMap<El, string>();

export var DETAILS_TOGGLE_SOURCE = new WeakMap<El, unknown>();

export function detailsName(details: El) {
  var raw = plainGet(details as unknown as Element, 'name');
  if (raw === null || raw === undefined) return null;
  var text = String(raw);
  return text === '' ? null : text;
}

export function detailsScope(details: El) {
  try {
    if (typeof details.getRootNode === 'function') return details.getRootNode();
  } catch (error) {}
  return details.ownerDocument || null;
}

export function detailsInScope(details: El) {
  var scope = detailsScope(details) as unknown as El;
  var list: El[] = [];
  if (scope === null || scope === undefined) return list;
  if (scope.nodeType === 1 && scope.localName === 'details') list.push(scope as unknown as El);
  if (typeof scope.querySelectorAll === 'function') {
    var found = scope.querySelectorAll('details');
    for (var index = 0; index < found.length; index++) {
      if (list.indexOf(found[index] as unknown as El) === -1)
        list.push(found[index] as unknown as El);
    }
  }
  return list;
}
