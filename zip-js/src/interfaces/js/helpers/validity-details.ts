// validity-details module of the DOM interface helpers.
import { host as zipHost } from 'zip:host';
import {
  PARSER_FORMS,
  PSEUDO_TOKEN,
  defaultActive,
  parsePseudoSelector,
  plainGet,
  previousMatches,
  rawProperty,
  splitSelectorList,
  topLevelMask,
  topLevelMatch,
} from './core-types';
import { CUSTOM_ERRORS, LISTED_FORM, SUBMITTING, asciiLower } from './tables-data';
import { STEP_TYPES, isValidFloat, trustedEvent } from './form-state';
import { defaultStep, stepBase, stepScale, unitsOf } from './validation-patterns';
import { VALIDITY_OWNERS, VALIDITY_STATES, ValidityState, stepAligned } from './validity-state';
import type { Doc } from './core-types';
import { windowState } from '../../../shared/window-state';
import type { El } from './focus-inert';
import { inputType, matchesFocus, shadowRootOf } from './focus-inert';
import { BAD_INPUT, USER_MODIFIED } from './interfaces-core';
import {
  activeOf,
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
import { directionalityOf } from './select-tables';
import {
  isValidationCandidate,
  patternMismatchOf,
  rangeOverflowOf,
  rangeUnderflowOf,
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
  if ((LISTED_FORM as Record<string, boolean>)[name] !== true) return true;
  if (element['willValidate'] !== true) return true;
  return isValidControl(element);
}

export function valueMatchesValid(element: El) {
  return element.localName !== 'output' && selectorValid(element);
}

export function valueMatchesInvalid(element: El) {
  return element.localName !== 'output' && !selectorValid(element);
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
    return matchesFocus(element, active as unknown as El);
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
  if (pseudo === 'read-only') return selectorReadOnly(element);
  if (pseudo === 'read-write') return !selectorReadOnly(element);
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

// Removes the dynamic pseudo-classes of one compound and returns them.
function peelPseudo(compound: string) {
  var remaining = compound;
  var pseudos: string[] = [];
  for (;;) {
    var found = topLevelMatch(remaining, PSEUDO_TOKEN);
    if (found === null) break;
    pseudos.push(String(found[1]).toLowerCase());
    remaining = remaining.slice(0, found.index) + remaining.slice(found.index + found[0].length);
  }
  return { base: remaining.trim() === '' ? '*' : remaining.trim(), pseudos: pseudos };
}

function compoundMatchesPseudo(element: El, compound: string): boolean {
  var parts = peelPseudo(compound);
  if (parts.pseudos.length > 0) {
    for (var index = 0; index < parts.pseudos.length; index++) {
      if (!pseudoCondition(element, parts.pseudos[index], '')) return false;
    }
  }
  if (parts.base === '*') return true;
  return previousMatches.call(element, parts.base);
}

function matchComplexFrom(element: El, parsed: ReturnType<typeof parseComplex>, index: number): boolean {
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
    return previous !== null && previous !== undefined && matchComplexFrom(previous, parsed, index - 1);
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

// Matches a selector that holds a dynamic pseudo-class in any compound, and
// returns null when no compound has one, so the engine handles the selector.
export function matchesWithPseudo(element: El, selector: string): boolean | null {
  var parsed = parseComplex(selector);
  if (parsed === null) return null;
  var dynamic = false;
  for (var index = 0; index < parsed.compounds.length; index++) {
    if (peelPseudo(parsed.compounds[index]!).pseudos.length > 0) dynamic = true;
  }
  if (!dynamic) return null;
  return matchComplexFrom(element, parsed, parsed.compounds.length - 1);
}

export function selectWithPseudo(
  root: El,
  selector: string,
  queryAll: (this: El, selector: string) => NodeListOf<Element>,
) {
  // An invalid selector falls through to the engine query, which throws.
  var parse = (zipHost as unknown as { __zipParseSelector?: (value: string) => unknown })
    .__zipParseSelector;
  if (typeof parse === 'function' && typeof parse(String(selector)) !== 'string') return null;
  var text = String(selector);
  var parts = splitSelectorList(text);
  var parsedParts = [];
  var hasPseudo = false;
  var sanitized = [];
  for (var index = 0; index < parts.length; index++) {
    var branch = parts[index]!;
    var dynamic = parseComplex(branch);
    var hasDynamic = false;
    if (dynamic !== null) {
      for (var at = 0; at < dynamic.compounds.length; at++) {
        var peeled = peelPseudo(dynamic.compounds[at]!);
        if (peeled.pseudos.length > 0) {
          hasDynamic = true;
          dynamic.compounds[at] = peeled.base;
        }
      }
    }
    if (hasDynamic && dynamic !== null) {
      hasPseudo = true;
      parsedParts.push({ dynamicPseudo: true, base: dynamic.compounds.join(' ') });
      sanitized.push(dynamic.compounds.join(' '));
      continue;
    }
    var parsed = parsePseudoSelector(branch);
    if (parsed !== null) {
      hasPseudo = true;
      parsedParts.push(parsed);
      sanitized.push(parsed.base);
    } else {
      parsedParts.push(null);
      sanitized.push(branch);
    }
  }
  if (!hasPseudo) return null;
  // Validate the whole selector first, so a bad selector still throws.
  try {
    queryAll.call(root, sanitized.length > 0 ? sanitized.join(', ') : '*');
  } catch (error) {
    queryAll.call(root, text);
    throw error;
  }
  var candidates = queryAll.call(root, '*');
  var found = [];
  for (var candidateIndex = 0; candidateIndex < candidates.length; candidateIndex++) {
    var element = candidates[candidateIndex] as unknown as El;
    for (var branchIndex = 0; branchIndex < parts.length; branchIndex++) {
      var rule = parsedParts[branchIndex] as {
        base?: string;
        pseudo?: unknown;
        argument?: unknown;
        dynamicPseudo?: boolean;
      } | null;
      var matched = false;
      if (rule !== null && rule.dynamicPseudo === true) {
        var direct = matchesWithPseudo(element, parts[branchIndex]!);
        matched = direct === true;
      } else if (rule !== null) {
        matched =
          previousMatches.call(element, rule.base!) &&
          pseudoCondition(element, rule.pseudo, rule.argument);
      } else {
        matched = previousMatches.call(element, parts[branchIndex]!);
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
