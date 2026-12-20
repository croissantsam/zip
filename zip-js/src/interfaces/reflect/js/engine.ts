(function () {
  'use strict';

  if ((globalThis.__zipReflectInstalled as unknown) === true) {
    return;
  }
  (globalThis as unknown as { __zipReflectInstalled: boolean }).__zipReflectInstalled = true;

  type ReflectSpec = { t: string; a?: string; fb?: number };
  type ReflectRow = Record<string, ReflectSpec>;
  var TABLE = globalThis.__zipReflectTable as unknown as Record<string, ReflectRow>;
  delete (globalThis as unknown as { __zipReflectTable?: unknown }).__zipReflectTable;

  // The hidden attribute bridges of `attrs`: a reflected write never calls a
  // page method, so an overridden `getAttribute` or `setAttribute` has no
  // effect on the value, and every write still reaches the observers.
  var attrGet = globalThis.__zipAttributeGet;
  var attrGetNS = globalThis.__zipGetAttributeNS;
  var attrSet = globalThis.__zipAttributeSet;
  var reflectBaseAttrSet = attrSet;
  var attrRemove = globalThis.__zipAttributeRemove;
  function writeReflected(element, attr, text) {
    reflectBaseAttrSet(element, attr, text);
    if (typeof globalThis.__zipStyleAttributeSet === 'function') {
      try { globalThis.__zipStyleAttributeSet(element, attr, text); } catch (error) {}
    }
  }

  function getAttr(element, name) {
    // A reflected HTML attribute is the null-namespace one, for the same
    // reason a namespaced `style` or `slot` stays out of the HTML property.
    var value = typeof attrGetNS === 'function'
      ? attrGetNS(element, '', name)
      : attrGet(element, name, false);
    return value === undefined ? null : value;
  }

  var XHTML = 'http://www.w3.org/1999/xhtml';
  var MAX_INT = 2147483647;
  var MIN_INT = -2147483648;

  // The attributes every HTML element reflects.
  var COMMON = {
    title: 's',
    lang: 's',
    dir: {t: 'e', k: ['ltr', 'rtl', 'auto']},
    className: {t: 's', a: 'class'},
    autofocus: 'b',
    hidden: 'b',
    inert: 'b',
    accessKey: {t: 's', a: 'accesskey'},
    tabIndex: {t: 'i', d: -1}
  };
  // ARIA reflection: an enumerated attribute of the tentative ARIA model,
  // and the nullable strings of the rest of the ARIA state.
  var ARIA = {
    role: {t: 'S', a: 'role'},
    ariaAtomic: {t: 'e', d: null, k: ['true', 'false'], i: 'false',
      nc: {'': 'false'}, q: 1, a: 'aria-atomic'},
    ariaAutoComplete: {t: 'e', d: 'none', k: ['inline', 'list', 'both', 'none'],
      i: 'none', q: 1, a: 'aria-autocomplete'},
    ariaBrailleLabel: {t: 'S', a: 'aria-braillelabel'},
    ariaBrailleRoleDescription: {t: 'S', a: 'aria-brailleroledescription'},
    ariaBusy: {t: 'e', d: 'false', k: ['true', 'false'], i: 'false',
      nc: {'': 'false'}, q: 1, a: 'aria-busy'},
    ariaChecked: {t: 'e', d: null, k: ['true', 'false', 'mixed'], i: null,
      nc: {'': null}, q: 1, a: 'aria-checked'},
    ariaColCount: {t: 'S', a: 'aria-colcount'},
    ariaColIndex: {t: 'S', a: 'aria-colindex'},
    ariaColIndexText: {t: 'S', a: 'aria-colindextext'},
    ariaColSpan: {t: 'S', a: 'aria-colspan'},
    ariaCurrent: {t: 'e', d: 'false',
      k: ['page', 'step', 'location', 'date', 'time', 'true', 'false'],
      i: 'true', nc: {'': 'false'}, q: 1, a: 'aria-current'},
    ariaDescription: {t: 'S', a: 'aria-description'},
    ariaDisabled: {t: 'e', d: 'false', k: ['true', 'false'], i: 'false',
      nc: {'': 'false'}, q: 1, a: 'aria-disabled'},
    ariaExpanded: {t: 'e', d: null, k: ['true', 'false'], i: null,
      nc: {'': null}, q: 1, a: 'aria-expanded'},
    ariaHasPopup: {t: 'e', d: null,
      k: ['true', 'false', 'menu', 'dialog', 'listbox', 'tree', 'grid'],
      i: 'false', q: 1, a: 'aria-haspopup'},
    ariaHidden: {t: 'e', d: 'false', k: ['true', 'false'], i: 'false',
      nc: {'': 'false'}, q: 1, a: 'aria-hidden'},
    ariaInvalid: {t: 'e', d: 'false', k: ['true', 'false', 'spelling', 'grammar'],
      i: 'true', nc: {'': 'false'}, q: 1, a: 'aria-invalid'},
    ariaKeyShortcuts: {t: 'S', a: 'aria-keyshortcuts'},
    ariaLabel: {t: 'S', a: 'aria-label'},
    ariaLevel: {t: 'S', a: 'aria-level'},
    ariaLive: {t: 'e', d: 'off', k: ['polite', 'assertive', 'off'], i: 'off',
      q: 1, a: 'aria-live'},
    ariaModal: {t: 'e', d: 'false', k: ['true', 'false'], i: 'false',
      nc: {'': 'false'}, q: 1, a: 'aria-modal'},
    ariaMultiLine: {t: 'e', d: 'false', k: ['true', 'false'], i: 'false',
      nc: {'': 'false'}, q: 1, a: 'aria-multiline'},
    ariaMultiSelectable: {t: 'e', d: 'false', k: ['true', 'false'], i: 'false',
      nc: {'': 'false'}, q: 1, a: 'aria-multiselectable'},
    ariaOrientation: {t: 'e', d: null, k: ['horizontal', 'vertical'], i: null,
      nc: {'': null}, q: 1, a: 'aria-orientation'},
    ariaPlaceholder: {t: 'S', a: 'aria-placeholder'},
    ariaPosInSet: {t: 'S', a: 'aria-posinset'},
    ariaPressed: {t: 'e', d: null, k: ['true', 'false', 'mixed'], i: null,
      nc: {'': null}, q: 1, a: 'aria-pressed'},
    ariaReadOnly: {t: 'e', d: 'false', k: ['true', 'false'], i: 'false',
      nc: {'': 'false'}, q: 1, a: 'aria-readonly'},
    ariaRelevant: {t: 'S', a: 'aria-relevant'},
    ariaRequired: {t: 'e', d: 'false', k: ['true', 'false'], i: 'false',
      nc: {'': 'false'}, q: 1, a: 'aria-required'},
    ariaRoleDescription: {t: 'S', a: 'aria-roledescription'},
    ariaRowCount: {t: 'S', a: 'aria-rowcount'},
    ariaRowIndex: {t: 'S', a: 'aria-rowindex'},
    ariaRowIndexText: {t: 'S', a: 'aria-rowindextext'},
    ariaRowSpan: {t: 'S', a: 'aria-rowspan'},
    ariaSelected: {t: 'e', d: null, k: ['true', 'false'], i: null,
      nc: {'': null}, q: 1, a: 'aria-selected'},
    ariaSetSize: {t: 'S', a: 'aria-setsize'},
    ariaSort: {t: 'e', d: 'none', k: ['ascending', 'descending', 'other', 'none'],
      i: 'none', q: 1, a: 'aria-sort'},
    ariaValueMax: {t: 'S', a: 'aria-valuemax'},
    ariaValueMin: {t: 'S', a: 'aria-valuemin'},
    ariaValueNow: {t: 'S', a: 'aria-valuenow'},
    ariaValueText: {t: 'S', a: 'aria-valuetext'}
  };
  for (var ariaName in ARIA) COMMON[ariaName] = ARIA[ariaName];
  for (var tagName in TABLE) {
    var row = TABLE[tagName];
    for (var commonName in COMMON) {
      if (row[commonName] === undefined) row[commonName] = COMMON[commonName];
    }
  }
  // `form.action` and `formAction` of a button or an input report the URL of
  // the document when the attribute is absent or empty.
  TABLE.form.action = {t: 'u', fb: 1};
  TABLE.input.formAction = {t: 'u', fb: 1};
  TABLE.button.formAction = {t: 'u', fb: 1};

