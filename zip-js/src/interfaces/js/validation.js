  // The reflected attributes of a form control. Each accessor lives on
  // `Element.prototype` and checks the tags that own the property, because a
  // parsed element keeps that prototype.
  function booleanAttribute(name, attribute, tags) {
    getter(Element.prototype, name, function () {
      if (this === null || typeof this !== 'object') return undefined;
      if (tags !== null && tags[this.localName] !== true) return undefined;
      return this.hasAttribute(attribute);
    });
    setter(Element.prototype, name, function (value) {
      if (this === null || typeof this !== 'object') return;
      if (tags !== null && tags[this.localName] !== true) return;
      if (value) this.setAttribute(attribute, '');
      else this.removeAttribute(attribute);
    });
  }

  function stringAttribute(name, attribute, tags, fallback) {
    getter(Element.prototype, name, function () {
      if (this === null || typeof this !== 'object') return undefined;
      if (tags !== null && tags[this.localName] !== true) return undefined;
      var value = this.getAttribute(attribute);
      return value === null ? fallback : String(value);
    });
    setter(Element.prototype, name, function (value) {
      if (this === null || typeof this !== 'object') return;
      if (tags !== null && tags[this.localName] !== true) return;
      this.setAttribute(attribute, String(value));
    });
  }

  function lengthAttribute(name, attribute, tags) {
    getter(Element.prototype, name, function () {
      if (this === null || typeof this !== 'object') return undefined;
      if (tags[this.localName] !== true) return undefined;
      var value = this.getAttribute(attribute);
      if (value === null) return -1;
      var match = /^[ \t\n\f\r]*(\d+)/.exec(String(value));
      return match === null ? -1 : Number(match[1]);
    });
    setter(Element.prototype, name, function (value) {
      if (this === null || typeof this !== 'object') return;
      if (tags[this.localName] !== true) return;
      this.setAttribute(attribute, String(value));
    });
  }

  var TEXT_CONTROLS = { input: true, textarea: true };
  var INPUT_ONLY = { input: true };
  booleanAttribute('required', 'required',
    { input: true, select: true, textarea: true });
  booleanAttribute('readOnly', 'readonly', TEXT_CONTROLS);
  booleanAttribute('multiple', 'multiple', { input: true, select: true });
  stringAttribute('pattern', 'pattern', INPUT_ONLY, '');
  lengthAttribute('minLength', 'minlength', TEXT_CONTROLS);
  lengthAttribute('maxLength', 'maxlength', TEXT_CONTROLS);
  stringAttribute('min', 'min', INPUT_ONLY, '');
  stringAttribute('max', 'max', INPUT_ONLY, '');
  stringAttribute('step', 'step', INPUT_ONLY, '');

  // Constraint validation. The state is kept in a WeakMap, so a clone starts
  // clean, and every flag reads the tree and attributes on each access.
  var STEP_TYPES = {
    number: true, range: true, date: true, month: true, week: true,
    time: true, 'datetime-local': true
  };
  var PATTERN_TYPES = {
    text: true, search: true, tel: true, url: true, email: true,
    password: true
  };
  var EMAIL_PATTERN = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;

  function containsNode(ancestor, node) {
    while (node !== null && node !== undefined) {
      if (node === ancestor) return true;
      node = node.parentNode;
    }
    return false;
  }

  function isDisabledControl(element) {
    if (DISABLEABLE[element.localName] !== true && !isCustomFormAssociated(element)) return false;
    if (plainHas(element, 'disabled')) return true;
    var node = element.parentNode;
    while (node !== null && node !== undefined) {
      if (node.localName === 'fieldset' && plainHas(node, 'disabled')) {
        var legend = null;
        var children = node.childNodes;
        if (children !== undefined && children !== null) {
          for (var index = 0; index < children.length; index++) {
            if (children[index].localName === 'legend') {
              legend = children[index];
              break;
            }
          }
        }
        if (legend === null || !containsNode(legend, element)) return true;
      }
      node = node.parentNode;
    }
    return false;
  }

  globalThis.__zipDisabledMouseTarget = function (element) {
    if (element === null || element === undefined || element.nodeType !== 1) return false;
    if (element.localName === 'fieldset') return false;
    if (DISABLEABLE[element.localName] !== true && !isCustomFormAssociated(element)) return false;
    return isDisabledControl(element);
  };

  function hasDatalistAncestor(element) {
    var node = element.parentNode;
    while (node !== null && node !== undefined) {
      if (node.localName === 'datalist') return true;
      node = node.parentNode;
    }
    return false;
  }

  function isValidationCandidate(element) {
    var name = element.localName;
    if (name === 'input') {
      var kind = inputType(element);
      return kind !== 'hidden' && kind !== 'button' && kind !== 'reset';
    }
    if (name === 'button') return buttonTypeOf(element) === 'submit';
    return name === 'select' || name === 'textarea';
  }

  // A control is mutable when it is not disabled and not readonly. Every
  // validity flag but customError is false for a control that is not mutable.
  function isMutableControl(element) {
    if (!isValidationCandidate(element)) return false;
    if (isDisabledControl(element)) return false;
    if (isTextControl(element) && plainHas(element, 'readonly')) return false;
    return true;
  }

  function valueMissingOf(element) {
    if (!isValidationCandidate(element)) return false;
    var name = element.localName;
    if (name === 'input' && inputType(element) === 'checkbox') {
      return plainHas(element, 'required') && checkedOf(element) !== true;
    }
    if (name === 'input' && inputType(element) === 'file') {
      if (!plainHas(element, 'required')) return false;
      var chosen = FILES.get(element);
      return chosen === undefined || chosen.length === 0;
    }
    if (name === 'select') {
      if (!plainHas(element, 'required')) return false;
      var chosenOptions = selectedOptionsFor(element);
      if (chosenOptions.length === 0) return true;
      var allOptions = optionElements(element);
      if (allOptions.length === 0) return true;
      var firstOption = allOptions[0];
      var placeholder = plainHas(element, 'multiple') !== true &&
        selectDisplaySize(element) === 1 && firstOption.parentNode === element &&
        optionValue(firstOption) === '' ? firstOption : null;
      return placeholder !== null && chosenOptions[0] === placeholder;
    }
    if (name === 'input' && inputType(element) === 'radio') {
      var radioName = plainGet(element, 'name');
      if (radioName === null || String(radioName) === '') return false;
      var group = radioGroup(element);
      var required = plainHas(element, 'required');
      for (var slot = 0; slot < group.length; slot++) {
        if (group[slot].hasAttribute('required')) required = true;
      }
      if (!required) return false;
      if (checkedOf(element)) return false;
      for (var member = 0; member < group.length; member++) {
        if (checkedOf(group[member])) return false;
      }
      return true;
    }
    if (!isMutableControl(element)) return false;
    if (!plainHas(element, 'required')) return false;
    if (name === 'textarea') return controlValue(element) === '';
    if (name !== 'input') return false;
    return controlValue(element) === '';
  }

  function typeMismatchOf(element) {
    if (!isValidationCandidate(element) || !isInput(element)) return false;
    var kind = inputType(element);
    if (kind !== 'email' && kind !== 'url') return false;
    var value = controlValue(element);
    if (value === '') return false;
    if (kind === 'email') {
      var text = value.trim();
      var parts = plainHas(element, 'multiple') ? text.split(',') : [text];
      for (var index = 0; index < parts.length; index++) {
        if (EMAIL_PATTERN.test(parts[index].trim()) === false) return true;
      }
      return false;
    }
    try {
      new URL(value.trim());
      return false;
    } catch (error) {
      return true;
    }
  }

  function compilePattern(pattern) {
    var source = String(pattern).replace(/\r?\n/g, '');
    try {
      new RegExp(source, 'v');
      return new RegExp('^(?:' + source + ')$', 'v');
    } catch (error) {
      // An invalid regular expression is ignored.
      return null;
    }
  }

  // A quantified group that holds another quantifier can make the backtracking
  // JavaScript engine run for an exponential time. Those patterns take the
  // memoized matcher below instead.
  function patternIsRisky(source) {
    var text = String(source);
    var groups = /\(([^()]*)\)([*+{]|\?)/g;
    var match = groups.exec(text);
    while (match !== null) {
      if (/[*+{]/.test(match[1]) || /\(.*\|/.test(match[1])) return true;
      match = groups.exec(text);
    }
    return false;
  }

  function parseSafePattern(source) {
    var chars = Array.from(String(source));
    var at = 0;
    var nextId = 1;
    function make(type, extra) {
      var node = { id: nextId, type: type };
      nextId += 1;
      if (extra !== undefined) {
        for (var key in extra) node[key] = extra[key];
      }
      return node;
    }
    function readQuantifier() {
      if (at >= chars.length) return null;
      var ch = chars[at];
      var min = -1;
      var max = -1;
      if (ch === '*') { min = 0; max = Infinity; at += 1; }
      else if (ch === '+') { min = 1; max = Infinity; at += 1; }
      else if (ch === '?') { min = 0; max = 1; at += 1; }
      else if (ch === '{') {
        var scan = at + 1;
        var first = '';
        while (scan < chars.length && /[0-9]/.test(chars[scan])) {
          first += chars[scan];
          scan += 1;
        }
        if (first !== '') {
          min = Number(first);
          max = min;
          if (chars[scan] === ',') {
            scan += 1;
            var second = '';
            while (scan < chars.length && /[0-9]/.test(chars[scan])) {
              second += chars[scan];
              scan += 1;
            }
            max = second === '' ? Infinity : Number(second);
          }
          if (chars[scan] === '}') {
            at = scan + 1;
          } else {
            min = -1;
          }
        }
      }
      if (min < 0) return null;
      if (at < chars.length && chars[at] === '?') at += 1;
      return { min: min, max: max };
    }
    function parseClass() {
      var start = at;
      at += 1;
      if (at < chars.length && chars[at] === '^') at += 1;
      if (at < chars.length && chars[at] === ']') at += 1;
      while (at < chars.length) {
        if (chars[at] === '\\') {
          at += 2;
        } else if (chars[at] === '[' && at + 1 < chars.length) {
          at += 1;
          parseClass();
        } else if (chars[at] === ']') {
          at += 1;
          var token = chars.slice(start, at).join('');
          try {
            return make('class', { regex: new RegExp('^(?:' + token + ')$', 'v') });
          } catch (error) {
            return null;
          }
        } else {
          at += 1;
        }
      }
      return null;
    }
    function parseAtom() {
      if (at >= chars.length) return null;
      var ch = chars[at];
      if (ch === '^') { at += 1; return make('start'); }
      if (ch === '$') { at += 1; return make('end'); }
      if (ch === '|') return null;
      var atom;
      if (ch === '(') {
        at += 1;
        if (at < chars.length && chars[at] === '?') {
          if (chars[at + 1] === ':') {
            at += 2;
          } else {
            return null;
          }
        }
        atom = parseAlternation();
        if (atom === null || chars[at] !== ')') return null;
        at += 1;
      } else if (ch === '[') {
        atom = parseClass();
        if (atom === null) return null;
      } else if (ch === '.') {
        at += 1;
        atom = make('class', { regex: /^.$/v });
      } else if (ch === '\\') {
        if (at + 1 >= chars.length) return null;
        var escaped = chars[at + 1];
        if (escaped === 'b' || escaped === 'B') return null;
        if (/[0-9]/.test(escaped)) return null;
        var escapeStart = at;
        at += 2;
        if (escaped === 'u' && chars[at] === '{') {
          while (at < chars.length && chars[at] !== '}') at += 1;
          if (at < chars.length) at += 1;
        }
        var escapeToken = chars.slice(escapeStart, at).join('');
        try {
          atom = make('class', { regex: new RegExp('^(?:' + escapeToken + ')$', 'v') });
        } catch (error) {
          return null;
        }
      } else {
        at += 1;
        atom = make('literal', { text: ch });
      }
      var quantifier = readQuantifier();
      if (quantifier !== null) {
        atom = make('repeat', {
          child: atom, min: quantifier.min, max: quantifier.max
        });
      }
      return atom;
    }
    function parseSequence() {
      var items = [];
      while (at < chars.length && chars[at] !== ')' && chars[at] !== '|') {
        var atom = parseAtom();
        if (atom === null) return null;
        items.push(atom);
      }
      if (items.length === 0) return make('empty');
      if (items.length === 1) return items[0];
      return make('seq', { items: items });
    }
    function parseAlternation() {
      var branches = [parseSequence()];
      if (branches[0] === null) return null;
      while (at < chars.length && chars[at] === '|') {
        at += 1;
        var branch = parseSequence();
        if (branch === null) return null;
        branches.push(branch);
      }
      if (branches.length === 1) return branches[0];
      return make('alt', { branches: branches });
    }
    var root = parseAlternation();
    if (root === null || at !== chars.length) return null;
    return root;
  }

  function safePatternMatch(pattern, value) {
    var root = parseSafePattern(pattern);
    if (root === null) return null;
    var chars = Array.from(String(value));
    var length = chars.length;
    var memo = new Map();
    function ends(node, position) {
      var key = node.id + ':' + position;
      if (memo.has(key)) return memo.get(key);
      var result = new Set();
      if (node.type === 'empty') {
        result.add(position);
      } else if (node.type === 'start') {
        if (position === 0) result.add(position);
      } else if (node.type === 'end') {
        if (position === length) result.add(position);
      } else if (node.type === 'literal') {
        if (position < length && chars[position] === node.text) result.add(position + 1);
      } else if (node.type === 'class') {
        if (position < length && node.regex.test(chars[position])) result.add(position + 1);
      } else if (node.type === 'alt') {
        for (var branch = 0; branch < node.branches.length; branch++) {
          var branchEnds = ends(node.branches[branch], position);
          branchEnds.forEach(function (end) { result.add(end); });
        }
      } else if (node.type === 'seq') {
        var positions = new Set([position]);
        for (var item = 0; item < node.items.length && positions.size > 0; item++) {
          var next = new Set();
          positions.forEach(function (pos) {
            ends(node.items[item], pos).forEach(function (end) { next.add(end); });
          });
          positions = next;
        }
        positions.forEach(function (end) { result.add(end); });
      } else if (node.type === 'repeat') {
        var limit = node.max === Infinity ? length - position + node.min + 2 : node.max;
        var frontier = new Set([position]);
        for (var count = 0; count <= limit && frontier.size > 0; count++) {
          if (count >= node.min) {
            frontier.forEach(function (end) { result.add(end); });
          }
          if (count === limit) break;
          var forward = new Set();
          frontier.forEach(function (pos) {
            ends(node.child, pos).forEach(function (end) { forward.add(end); });
          });
          if (forward.size === 1 && forward.has(position) && count > node.min) break;
          frontier = forward;
        }
      }
      memo.set(key, result);
      return result;
    }
    return ends(root, 0).has(length);
  }

  function patternMismatchValue(pattern, regex, value) {
    if (patternIsRisky(pattern)) {
      var safe = safePatternMatch(pattern, value);
      if (safe !== null) return safe === false;
      if (value.length > 12) return true;
    }
    return regex.test(value) === false;
  }

  function patternMismatchOf(element) {
    if (!isValidationCandidate(element) || !isInput(element)) return false;
    var kind = inputType(element);
    var pattern = plainGet(element, 'pattern');
    if (pattern === null) return false;
    var value = controlValue(element);
    if (value === '') return false;
    if (kind === 'email' && plainHas(element, 'multiple')) {
      var regexMultiple = compilePattern(pattern);
      if (regexMultiple === null) return false;
      var parts = value.split(',');
      for (var token = 0; token < parts.length; token++) {
        if (patternMismatchValue(pattern, regexMultiple, parts[token].trim())) return true;
      }
      return false;
    }
    if (PATTERN_TYPES[kind] !== true) return false;
    var regex = compilePattern(pattern);
    if (regex === null) return false;
    return patternMismatchValue(pattern, regex, value);
  }

  function unitsOf(kind, text) {
    if (kind === 'number' || kind === 'range') {
      if (isValidFloat(text) === false) return null;
      return Number(text);
    }
    if (kind === 'date') {
      var date = parseDateString(text);
      if (date === null) return null;
      return Date.UTC(date.year, date.month - 1, date.day);
    }
    if (kind === 'month') {
      var month = parseMonthString(text);
      if (month === null) return null;
      return (month.year - 1970) * 12 + (month.month - 1);
    }
    if (kind === 'week') {
      var week = parseWeekString(text);
      if (week === null) return null;
      var januaryFourth = Date.UTC(week.year, 0, 4);
      var weekday = new Date(januaryFourth).getUTCDay();
      var monday = januaryFourth - ((weekday + 6) % 7) * 86400000;
      return monday + (week.week - 1) * 7 * 86400000;
    }
    if (kind === 'time') {
      var time = parseTimeString(text);
      if (time === null) return null;
      return ((time.hour * 60 + time.minute) * 60 + time.second) * 1000 + time.millisecond;
    }
    if (kind === 'datetime-local') {
      var parts = parseDateTimeString(text);
      if (parts === null) return null;
      var t = parts.time;
      return Date.UTC(parts.date.year, parts.date.month - 1, parts.date.day) +
        ((t.hour * 60 + t.minute) * 60 + t.second) * 1000 + t.millisecond;
    }
    return null;
  }

  function stepScale(kind) {
    if (kind === 'date') return 86400000;
    if (kind === 'week') return 604800000;
    if (kind === 'time' || kind === 'datetime-local') return 1000;
    return 1;
  }

  function defaultStep(kind) {
    if (kind === 'time' || kind === 'datetime-local') return 60;
    return 1;
  }

  function stepBase(kind, minText) {
    if (minText !== null) {
      var min = unitsOf(kind, String(minText));
      if (min !== null) return min;
    }
    if (kind === 'week') return -259200000;
    return 0;
  }

  // The canonical text of a number of steps: a date, a month, a week, a time
  // or a plain number. The setters of `valueAsNumber` and `valueAsDate`, and
  // the two stepping methods, write the value of a field through it.
  function pad(value, width) {
    var text = String(Math.abs(value));
    while (text.length < width) text = '0' + text;
    return (value < 0 ? '-' : '') + text;
  }

  function dateText(ms) {
    var date = new Date(ms);
    if (Number.isNaN(date.getTime())) return '';
    var year = date.getUTCFullYear();
    if (year < 1) return '';
    return pad(year, 4) + '-' + pad(date.getUTCMonth() + 1, 2) + '-' +
      pad(date.getUTCDate(), 2);
  }

  function monthText(months) {
    var year = 1970 + Math.floor(months / 12);
    var month = months - Math.floor(months / 12) * 12 + 1;
    if (year < 1) return '';
    return pad(year, 4) + '-' + pad(month, 2);
  }

  // The ISO week-year and week number of a date, as a `week` field writes it.
  function weekText(ms) {
    var monday = ms - ((new Date(ms).getUTCDay() + 6) % 7) * 86400000;
    var thursday = monday + 3 * 86400000;
    var year = new Date(thursday).getUTCFullYear();
    if (year < 1) return '';
    var week = Math.floor((thursday - Date.UTC(year, 0, 1)) / (7 * 86400000)) + 1;
    return pad(year, 4) + '-W' + pad(week, 2);
  }

  function timeText(ms) {
    var day = 86400000;
    var rest = ((ms % day) + day) % day;
    var second = Math.floor(rest / 1000);
    var millisecond = rest - second * 1000;
    var text = pad(Math.floor(second / 3600), 2) + ':' +
      pad(Math.floor((second % 3600) / 60), 2);
    var seconds = second % 60;
    if (seconds !== 0 || millisecond !== 0) {
      text += ':' + pad(seconds, 2);
      if (millisecond !== 0) text += '.' + pad(millisecond, 3).replace(/0+$/, '');
    }
    return text;
  }

  function unitsText(kind, number) {
    if (kind === 'number' || kind === 'range') return String(number);
    if (kind === 'date') return dateText(number);
    if (kind === 'month') return monthText(number);
    if (kind === 'week') return weekText(number);
    if (kind === 'time') return timeText(number);
    if (kind === 'datetime-local') {
      var date = dateText(number);
      return date === '' ? '' : date + 'T' + timeText(number);
    }
    return '';
  }

  var DATE_KINDS = { date: true, month: true, week: true, time: true };

  // `valueAsNumber` reads the value in the unit of its type: a number for
  // `number` and `range`, milliseconds since the epoch or midnight for the
  // date types, and months since 1970 for `month`. An empty or invalid value
  // gives NaN.
  getter(Element.prototype, 'valueAsNumber', function () {
    if (this === null || typeof this !== 'object' || !isInput(this)) return undefined;
    var kind = inputType(this);
    if (STEP_TYPES[kind] !== true) return NaN;
    var units = unitsOf(kind, controlValue(this));
    return units === null ? NaN : units;
  });
  setter(Element.prototype, 'valueAsNumber', function (value) {
    if (this === null || typeof this !== 'object' || !isInput(this)) return;
    var number = Number(value);
    if (Number.isNaN(number)) {
      storeValue(this, '');
      return;
    }
    if (Number.isFinite(number) === false) {
      throw new TypeError('The value is not a finite number');
    }
    var kind = inputType(this);
    if (STEP_TYPES[kind] !== true) throw stepError();
    storeValue(this, unitsText(kind, number));
  });

  // `valueAsDate` reads the value as a Date for the four date types that hold
  // one. A `datetime-local` field has none, so its getter answers null and its
  // setter throws.
  getter(Element.prototype, 'valueAsDate', function () {
    if (this === null || typeof this !== 'object' || !isInput(this)) return undefined;
    var kind = inputType(this);
    if (DATE_KINDS[kind] !== true) return null;
    var units = unitsOf(kind, controlValue(this));
    if (units === null) return null;
    // A `month` counts months since 1970, so its Date is the first day of
    // that month, not the millisecond after the epoch.
    return kind === 'month' ? new Date(Date.UTC(1970, units)) : new Date(units);
  });
  setter(Element.prototype, 'valueAsDate', function (value) {
    if (this === null || typeof this !== 'object' || !isInput(this)) return;
    var kind = inputType(this);
    if (DATE_KINDS[kind] !== true) throw stepError();
    if (value === null || value === undefined) {
      storeValue(this, '');
      return;
    }
    if (typeof value !== 'object' || typeof value.getTime !== 'function') {
      throw new TypeError('The value is not a Date');
    }
    var ms = Number(value.getTime());
    if (Number.isNaN(ms)) {
      storeValue(this, '');
      return;
    }
    if (kind === 'month') {
      var date = new Date(ms);
      storeValue(this, monthText((date.getUTCFullYear() - 1970) * 12 + date.getUTCMonth()));
      return;
    }
    if (kind === 'time') {
      storeValue(this, timeText(ms));
      return;
    }
    if (kind === 'week') {
      storeValue(this, weekText(ms));
      return;
    }
    storeValue(this, dateText(ms));
  });

  function stepError() {
    return new DOMException(
      'The input type does not support stepping', 'InvalidStateError');
  }

  // The step of a field in the unit of its type, or null for `any`. An empty,
  // negative or unparsable step attribute falls back to the default of the
  // type, as the standard says.
  function stepSizeOf(element, kind) {
    var text = plainGet(element, 'step');
    if (text !== null) {
      var trimmed = String(text).trim();
      if (asciiLower(trimmed) === 'any') return null;
      if (isValidFloat(trimmed) && Number(trimmed) > 0) return Number(trimmed);
    }
    return defaultStep(kind);
  }

  // `stepUp` and `stepDown` share one algorithm: an empty value starts at the
  // step base, a value below the minimum stays as it is, a value that is not
  // aligned first moves to the nearest aligned value in the direction of the
  // step, and the result clamps to the maximum or the minimum.
  function stepBy(element, count) {
    var kind = inputType(element);
    if (STEP_TYPES[kind] !== true) throw stepError();
    var step = stepSizeOf(element, kind);
    if (step === null) throw stepError();
    var minText = plainGet(element, 'min');
    var maxText = plainGet(element, 'max');
    var min = minText === null ? null : unitsOf(kind, String(minText));
    var max = maxText === null ? null : unitsOf(kind, String(maxText));
    if (min !== null && max !== null && min > max) return;
    var size = step * stepScale(kind);
    var base = stepBase(kind, minText);
    // An empty value steps from zero, not from the step base: a `stepDown`
    // with no minimum gives -1, and a minimum below zero clamps it.
    var current = unitsOf(kind, controlValue(element));
    if (current === null) current = 0;
    else if (min !== null && current < min) return;
    var target;
    var offset = current - base;
    var remainder = offset % size;
    if (Math.abs(remainder) > 1e-9) {
      target = count >= 0 ? current + (size - remainder) : current - remainder;
    } else {
      target = current + count * size;
    }
    if (max !== null && target > max) {
      target = base + Math.floor((max - base) / size) * size;
    }
    if (min !== null && target < min) {
      target = base + Math.ceil((min - base) / size) * size;
    }
    if (kind === 'number' || kind === 'range') {
      target = Number(target.toPrecision(15));
    }
    storeValue(element, unitsText(kind, target));
  }

  define(Element.prototype, 'stepUp', function stepUp(count) {
    if (this === null || typeof this !== 'object' || !isInput(this)) {
      throw new TypeError('Illegal invocation');
    }
    stepBy(this, count === undefined ? 1 : Number(count));
  });

  define(Element.prototype, 'stepDown', function stepDown(count) {
    if (this === null || typeof this !== 'object' || !isInput(this)) {
      throw new TypeError('Illegal invocation');
    }
    stepBy(this, count === undefined ? -1 : -Number(count));
  });

  function rangeOverflowOf(element) {
    if (!isValidationCandidate(element) || !isInput(element)) return false;
    var kind = inputType(element);
    if (STEP_TYPES[kind] !== true) return false;
    var maxText = plainGet(element, 'max');
    if (maxText === null) return false;
    var value = unitsOf(kind, controlValue(element));
    var max = unitsOf(kind, String(maxText));
    if (value === null || max === null) return false;
    var minText = plainGet(element, 'min');
    var min = minText === null ? null : unitsOf(kind, String(minText));
    if (min !== null && max < min) return value > max && value < min;
    return value > max;
  }

  function rangeUnderflowOf(element) {
    if (!isValidationCandidate(element) || !isInput(element)) return false;
    var kind = inputType(element);
    if (STEP_TYPES[kind] !== true) return false;
    var minText = plainGet(element, 'min');
    if (minText === null) return false;
    var value = unitsOf(kind, controlValue(element));
    var min = unitsOf(kind, String(minText));
    if (value === null || min === null) return false;
    var maxText = plainGet(element, 'max');
    var max = maxText === null ? null : unitsOf(kind, String(maxText));
    if (max !== null && max < min) return value > max && value < min;
    return value < min;
  }

  function parseDecimal(text) {
    var match = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(String(text).trim());
    if (match === null) return null;
    var whole = match[2] || '';
    var fraction = match[3] || '';
    if (whole === '' && fraction === '') return null;
    var digits = (whole + fraction).replace(/^0+(?=\d)/, '');
    var exponent = (match[4] === undefined ? 0 : Number(match[4])) - fraction.length;
    var value = BigInt(digits === '' ? '0' : digits);
    if (match[1] === '-') value = -value;
    return { value: value, exponent: exponent };
  }

  // Checks that `value - base` is an integral multiple of `step * scale`,
  // using exact decimal arithmetic so a tiny step does not lose precision.
  function stepAligned(valueText, baseText, stepText, scale) {
    var value = parseDecimal(valueText);
    var base = parseDecimal(baseText);
    var step = parseDecimal(stepText);
    if (value === null || base === null || step === null) return null;
    var divisor = step.value * BigInt(scale);
    if (divisor === 0n) return null;
    var exponent = Math.min(value.exponent, base.exponent, step.exponent);
    var valueInt = value.value * (10n ** BigInt(value.exponent - exponent));
    var baseInt = base.value * (10n ** BigInt(base.exponent - exponent));
    var stepInt = divisor * (10n ** BigInt(step.exponent - exponent));
    var difference = valueInt - baseInt;
    if (stepInt < 0n) {
      difference = -difference;
      stepInt = -stepInt;
    }
    return difference % stepInt === 0n;
  }

  function stepMismatchOf(element) {
    if (!isValidationCandidate(element) || !isInput(element)) return false;
    var kind = inputType(element);
    if (STEP_TYPES[kind] !== true) return false;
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
        baseText = baseAttribute !== null && isValidFloat(String(baseAttribute).trim())
          ? String(baseAttribute).trim() : '0';
      }
    } else {
      var value = unitsOf(kind, controlValue(element));
      if (value === null) return false;
      valueText = String(value);
      baseText = String(stepBase(kind, plainGet(element, 'min')));
    }
    var step = defaultStep(kind);
    if (stepText !== null && isValidFloat(String(stepText).trim())) {
      var parsed = Number(stepText);
      if (parsed > 0) step = stepText.trim();
    }
    var aligned = stepAligned(valueText, baseText, String(step), stepScale(kind));
    if (aligned !== null) return !aligned;
    var number = Number(valueText);
    var stepSize = Number(step) * stepScale(kind);
    if (stepSize <= 0) return false;
    var remainder = (number - Number(baseText)) % stepSize;
    var tolerance = 1e-9 * Math.max(1, Math.abs(stepSize));
    return Math.abs(remainder) > tolerance &&
      Math.abs(Math.abs(remainder) - Math.abs(stepSize)) > tolerance;
  }

  function tooShortOf(element) {
    if (!isTextControl(element) || !USER_MODIFIED.has(element)) return false;
    if (isInput(element)) {
      var kind = inputType(element);
      if (kind !== 'text' && kind !== 'search' && kind !== 'url' &&
          kind !== 'tel' && kind !== 'email' && kind !== 'password') {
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

  function customErrorOf(element) {
    var message = CUSTOM_ERRORS.get(element);
    return message !== undefined && message !== '';
  }

  function isValidControl(element) {
    return !(BAD_INPUT.has(element) ||
      valueMissingOf(element) || typeMismatchOf(element) ||
      patternMismatchOf(element) || tooShortOf(element) || rangeUnderflowOf(element) ||
      rangeOverflowOf(element) || stepMismatchOf(element) || customErrorOf(element));
  }

  function ValidityState() {
    throw new TypeError('Illegal constructor');
  }
  Object.defineProperty(ValidityState.prototype, Symbol.toStringTag, {
    value: 'ValidityState', configurable: true
  });
  var VALIDITY_OWNERS = new WeakMap();
  var VALIDITY_STATES = new WeakMap();

  function validityElementOf(state) {
    var element = VALIDITY_OWNERS.get(state);
    if (element === undefined) throw new TypeError('Illegal invocation');
    return element;
  }

  function validityStateOf(element) {
    var state = VALIDITY_STATES.get(element);
    if (state === undefined) {
      state = Object.create(ValidityState.prototype);
      VALIDITY_STATES.set(element, state);
      VALIDITY_OWNERS.set(state, element);
    }
    return state;
  }

  function validityFlag(name, read) {
    Object.defineProperty(ValidityState.prototype, name, {
      get: function () { return read(validityElementOf(this)); },
      enumerable: true, configurable: true
    });
  }
  validityFlag('valueMissing', valueMissingOf);
  validityFlag('typeMismatch', typeMismatchOf);
  validityFlag('patternMismatch', patternMismatchOf);
  validityFlag('tooLong', function () { return false; });
  validityFlag('badInput', function (element) { return BAD_INPUT.has(element); });
  validityFlag('tooShort', tooShortOf);
  validityFlag('rangeUnderflow', rangeUnderflowOf);
  validityFlag('rangeOverflow', rangeOverflowOf);
  validityFlag('stepMismatch', stepMismatchOf);
  validityFlag('customError', customErrorOf);
  validityFlag('valid', isValidControl);
  globalThis.ValidityState = ValidityState;

  getter(Element.prototype, 'validity', function () {
    if (this === null || typeof this !== 'object') return undefined;
    if (LISTED_FORM[this.localName] !== true) return undefined;
    return validityStateOf(this);
  });
  getter(Element.prototype, 'willValidate', function () {
    if (this === null || typeof this !== 'object') return undefined;
    if (LISTED_FORM[this.localName] !== true) return undefined;
    if (!isValidationCandidate(this)) return false;
    if (isDisabledControl(this)) return false;
    if (isTextControl(this) && plainHas(this, 'readonly')) return false;
    return !hasDatalistAncestor(this);
  });
  getter(Element.prototype, 'validationMessage', function () {
    if (this === null || typeof this !== 'object') return undefined;
    if (LISTED_FORM[this.localName] !== true) return undefined;
    if (this.willValidate !== true) return '';
    var custom = CUSTOM_ERRORS.get(this);
    if (custom !== undefined && custom !== '') return custom;
    if (valueMissingOf(this)) return 'Please fill out this field.';
    if (typeMismatchOf(this) || patternMismatchOf(this)) {
      return 'Please match the requested format.';
    }
    if (rangeUnderflowOf(this) || rangeOverflowOf(this) || stepMismatchOf(this)) {
      return 'Please enter a valid value.';
    }
    return '';
  });
  define(Element.prototype, 'setCustomValidity', function setCustomValidity(message) {
    if (arguments.length < 1) {
      throw new TypeError(
        "Failed to execute 'setCustomValidity': 1 argument required, but only 0 present.");
    }
    if (this === null || typeof this !== 'object' ||
        LISTED_FORM[this.localName] !== true) {
      throw new TypeError('Illegal invocation');
    }
    CUSTOM_ERRORS.set(this, normalizeNewlines(String(message)));
  });

  function fireInvalid(element) {
    element.dispatchEvent(new Event('invalid', { bubbles: false, cancelable: true }));
  }

  function formValidationControls(form) {
    var controls = [];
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
      if (LISTED_FORM[element.localName] !== true) continue;
      if (formOwner(element) !== form) continue;
      if (controls.indexOf(element) < 0) controls.push(element);
    }
    return controls;
  }

  function checkElementValidity(element) {
    if (element.localName === 'form') {
      var controls = formValidationControls(element);
      var valid = true;
      for (var index = 0; index < controls.length; index++) {
        var control = controls[index];
        if (control.willValidate !== true) continue;
        if (control.validity.valid === false) {
          fireInvalid(control);
          valid = false;
        }
      }
      return valid;
    }
    if (LISTED_FORM[element.localName] !== true) return true;
    if (element.willValidate !== true) return true;
    if (element.validity.valid === true) return true;
    fireInvalid(element);
    return false;
  }

  define(Element.prototype, 'checkValidity', function checkValidity() {
    if (this === null || typeof this !== 'object') {
      throw new TypeError('Illegal invocation');
    }
    return checkElementValidity(this);
  });
  define(Element.prototype, 'reportValidity', function reportValidity() {
    if (this === null || typeof this !== 'object') {
      throw new TypeError('Illegal invocation');
    }
    return checkElementValidity(this);
  });

  // A parsed element keeps `Element.prototype`, so `click()` goes there as
  // `focus` and `blur` do.
  var CLICKING = new WeakSet();
  function click() {
    if (this === null || typeof this !== 'object') return;
    // A disabled form control does not dispatch (HTML standard). A disabled
    // fieldset itself still dispatches click events.
    if (this.disabled === true && this.localName !== 'fieldset') return;
    // A click() call during the click event of this element is ignored.
    if (CLICKING.has(this)) return;
    var event = new globalThis.MouseEvent('click', {
      bubbles: true, cancelable: true, composed: true
    });
    CLICKING.add(this);
    globalThis.__zipClickInProgress = this;
    try {
      this.dispatchEvent(event);
    } finally {
      globalThis.__zipClickInProgress = null;
      CLICKING.delete(this);
    }
  }

  define(Element.prototype, 'click', click);

  // Copies the state of form controls to their clones: value and its dirty
  // marker, selection, custom error, selected files and checkedness.
  globalThis.__zipCopyCloneState = function (source, copy) {
    if (source === null || typeof source !== 'object' ||
        copy === null || typeof copy !== 'object') return;
    if (source.nodeType === 1 && copy.nodeType === 1) {
      if (typeof source.__zipCSSOMStyleAttr === 'string') {
        copy.__zipCSSOMStyleAttr = source.__zipCSSOMStyleAttr;
      }
      if (VALUES.has(source)) VALUES.set(copy, VALUES.get(source));
      if (SELECTIONS.has(source)) SELECTIONS.set(copy, SELECTIONS.get(source));
      if (CUSTOM_ERRORS.has(source)) CUSTOM_ERRORS.set(copy, CUSTOM_ERRORS.get(source));
      if (FILES.has(source)) FILES.set(copy, FILES.get(source));
      if (CHECKED.has(source)) CHECKED.set(copy, CHECKED.get(source));
      if (INDETERMINATE_DIRTY.has(source)) {
        INDETERMINATE_DIRTY.add(copy);
        INDETERMINATE.set(copy, INDETERMINATE.get(source));
      }
    }
    var from = source.firstChild;
    var to = copy.firstChild;
    while (from !== null && from !== undefined && to !== null && to !== undefined) {
      globalThis.__zipCopyCloneState(from, to);
      from = from.nextSibling;
      to = to.nextSibling;
    }
  };

  // A subtree move can change the form owner of the radios inside it. The
  // checked ones clear the other checked radios of their new group.
  function resetParserFormOwner(node) {
    if (node === null || typeof node !== 'object') return;
    var name = rawProperty(node, 'localName');
    if (name === 'button' || name === 'fieldset' || name === 'img' || name === 'input' ||
        name === 'object' || name === 'output' || name === 'select' || name === 'textarea') {
      PARSER_FORMS.delete(node);
    }
    if (name === 'form') {
      PARSER_FORMS.forEach(function (owner, control) {
        if (owner === node) PARSER_FORMS.delete(control);
      });
    }
  }
  globalThis.__zipFormOwnerReset = function (node) {
    resetParserFormOwner(node);
    if (typeof detailsInserted === 'function') detailsInserted(node);
    if (node === null || typeof node !== 'object') return;
    var inputs = [];
    if (node.nodeType === 1 && node.localName === 'input') inputs.push(node);
    if (typeof node.querySelectorAll === 'function') {
      var found = node.querySelectorAll('input');
      for (var index = 0; index < found.length; index += 1) inputs.push(found[index]);
    }
    for (var at = inputs.length - 1; at >= 0; at -= 1) {
      var input = inputs[at];
      if (inputType(input) !== 'radio' || !checkedOf(input)) continue;
      if (formOwner(input) !== null) uncheckRadioGroup(input);
    }
  };
  globalThis.__zipFormTreeChanged = function (node) {
    if (node === null || typeof node !== 'object') return;
    if (node.nodeType === 1 && node.isConnected !== true) {
      if (node.ownerDocument !== null && node.ownerDocument !== undefined) {
        activeOf(node.ownerDocument);
      }
      if (node.localName === 'dialog' && DIALOG_MODAL.has(node)) {
        DIALOG_MODAL.delete(node);
        dialogTopLayerRemove(node);
      }
      if (POPOVER_OPEN.has(node)) hidePopoverFor(node);
      if (typeof node.querySelectorAll === 'function') {
        var openInside = node.querySelectorAll('[popover]');
        for (var oi = 0; oi < openInside.length; oi++) {
          if (POPOVER_OPEN.has(openInside[oi])) hidePopoverFor(openInside[oi]);
        }
      }
    }
    resetParserFormOwner(node);
    if (typeof globalThis.__zipPastNamesForget === 'function') {
      globalThis.__zipPastNamesForget(node);
    }
    var inputs = [];
    if (node.nodeType === 1 && node.localName === 'input') inputs.push(node);
    if (typeof node.querySelectorAll === 'function') {
      var found = node.querySelectorAll('input');
      for (var index = 0; index < found.length; index += 1) inputs.push(found[index]);
    }
    var root = node.getRootNode === undefined ? node.ownerDocument : node.getRootNode();
    var pending = [];
    for (var at = 0; at < inputs.length; at += 1) {
      var input = inputs[at];
      if (inputType(input) !== 'radio' || !checkedOf(input)) continue;
      var formId = plainGet(input, 'form');
      if (formId !== null && formId !== '' && elementById(root, formId) === null) {
        uncheckRadioGroup(input);
      } else {
        pending.push(input);
      }
    }
    for (var back = pending.length - 1; back >= 0; back -= 1) {
      if (checkedOf(pending[back])) uncheckRadioGroup(pending[back]);
    }
  };

