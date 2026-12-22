// Parsing and tree helpers for the focusgroup attribute.
import { plainGet } from './core-types';
import type { El } from './focus-inert';
import { inputType, isContentEditable } from './focus-inert';

export interface FocusgroupTokens {
  inline: boolean;
  block: boolean;
  wrap: boolean;
  memory: boolean;
  none: boolean;
}

var BEHAVIORS: Record<string, { inline: boolean; block: boolean; wrap: boolean }> = {
  toolbar: { inline: true, block: false, wrap: false },
  menubar: { inline: true, block: false, wrap: true },
  tablist: { inline: true, block: false, wrap: true },
  menu: { inline: false, block: true, wrap: true },
  listbox: { inline: false, block: true, wrap: false },
  radiogroup: { inline: true, block: true, wrap: true },
  feed: { inline: false, block: true, wrap: false },
  grid: { inline: true, block: true, wrap: false },
};

export function parseFocusgroup(value: string): FocusgroupTokens | null {
  var parts = value
    .toLowerCase()
    .split(/[\t\n\f\r ]+/)
    .filter(function (part) {
      return part !== '';
    });
  if (parts.length === 0) return null;
  // `none` anywhere in the token list opts the subtree out, even first.
  if (parts.indexOf('none') !== -1) {
    return { inline: false, block: false, wrap: false, memory: false, none: true };
  }
  // The behavior token may come after modifiers or unknown tokens.
  var behavior: { inline: boolean; block: boolean; wrap: boolean } | undefined = undefined;
  for (var ti = 0; ti < parts.length; ti++) {
    if (BEHAVIORS[parts[ti]!] !== undefined) {
      behavior = BEHAVIORS[parts[ti]!];
      break;
    }
  }
  if (behavior === undefined) return null;
  var result: FocusgroupTokens = {
    inline: behavior.inline,
    block: behavior.block,
    wrap: behavior.wrap,
    memory: true,
    none: false,
  };
  var explicitInline = false;
  var explicitBlock = false;
  for (var i = 0; i < parts.length; i++) {
    var token = parts[i]!;
    if (token === 'inline') explicitInline = true;
    else if (token === 'block') explicitBlock = true;
    else if (token === 'wrap') result.wrap = true;
    else if (token === 'nowrap') result.wrap = false;
    else if (token === 'nomemory') result.memory = false;
    else if (token === 'memory') result.memory = true;
  }
  if (explicitInline || explicitBlock) {
    result.inline = explicitInline;
    result.block = explicitBlock;
  }
  return result;
}

export function focusgroupTokens(element: El): FocusgroupTokens | null {
  if (element === null || element === undefined || typeof element.getAttribute !== 'function') {
    return null;
  }
  var raw = plainGet(element, 'focusgroup');
  if (raw === null || raw === undefined) return null;
  return parseFocusgroup(String(raw));
}

// Elements that use arrow keys for their own behavior: text-like inputs,
// number and range inputs, radios, selects, textareas, editable content and
// media elements. The focusgroup does not move the focus away from them on a
// directional key.
var PLAIN_INPUT_TYPES = ['button', 'submit', 'reset', 'image', 'hidden', 'checkbox'];

export function hasNativeDirectionalInput(element: El): boolean {
  var name = element.localName;
  if (isContentEditable(element)) return true;
  if (name === 'textarea' || name === 'select' || name === 'video' || name === 'audio') {
    return true;
  }
  if (name === 'input') {
    return PLAIN_INPUT_TYPES.indexOf(inputType(element)) === -1;
  }
  return false;
}

export function elementChildren(root: El): El[] {
  var out: El[] = [];
  var nodes = root.childNodes;
  if (nodes === null || nodes === undefined) return out;
  for (var index = 0; index < nodes.length; index++) {
    var child = nodes[index];
    if (child !== null && child !== undefined && child.nodeType === 1) {
      out.push(child as unknown as El);
    }
  }
  return out;
}

export function composedParent(node: El): El | null {
  var parent = node.parentNode as El | null | undefined;
  if (parent === null || parent === undefined) return null;
  if (parent.nodeType === 11) {
    var host = parent['host'] as El | null | undefined;
    return host === null || host === undefined ? null : host;
  }
  return parent;
}
