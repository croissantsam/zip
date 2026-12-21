  // The canonical text of a number of steps: a date, a month, a week, a time
  // or a plain number. The setters of `valueAsNumber` and `valueAsDate`, and
  // the two stepping methods, write the value of a field through it.
  function pad(value: number, width: number) {
    var text = String(Math.abs(value));
    while (text.length < width) text = '0' + text;
    return (value < 0 ? '-' : '') + text;
  }

  function dateText(ms: number) {
    var date = new Date(ms);
    if (Number.isNaN(date.getTime())) return '';
    var year = date.getUTCFullYear();
    if (year < 1) return '';
    return pad(year, 4) + '-' + pad(date.getUTCMonth() + 1, 2) + '-' +
      pad(date.getUTCDate(), 2);
  }

  function monthText(months: number) {
    var year = 1970 + Math.floor(months / 12);
    var month = months - Math.floor(months / 12) * 12 + 1;
    if (year < 1) return '';
    return pad(year, 4) + '-' + pad(month, 2);
  }

  // The ISO week-year and week number of a date, as a `week` field writes it.
  function weekText(ms: number) {
    var monday = ms - ((new Date(ms).getUTCDay() + 6) % 7) * 86400000;
    var thursday = monday + 3 * 86400000;
    var year = new Date(thursday).getUTCFullYear();
    if (year < 1) return '';
    var week = Math.floor((thursday - Date.UTC(year, 0, 1)) / (7 * 86400000)) + 1;
    return pad(year, 4) + '-W' + pad(week, 2);
  }

  function timeText(ms: number) {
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

  function unitsText(kind: string, number: unknown) {
    if (kind === 'number' || kind === 'range') return String(number);
    if (kind === 'date') return dateText((number as unknown as number));
    if (kind === 'month') return monthText((number as unknown as number));
    if (kind === 'week') return weekText((number as unknown as number));
    if (kind === 'time') return timeText((number as unknown as number));
    if (kind === 'datetime-local') {
      var date = dateText((number as unknown as number));
      return date === '' ? '' : date + 'T' + timeText((number as unknown as number));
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
    if ((STEP_TYPES as Record<string, boolean>)[kind] !== true) return NaN;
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
    if ((STEP_TYPES as Record<string, boolean>)[kind] !== true) throw stepError();
    storeValue(this, unitsText(kind, number));
  });

  // `valueAsDate` reads the value as a Date for the four date types that hold
  // one. A `datetime-local` field has none, so its getter answers null and its
  // setter throws.
  getter(Element.prototype, 'valueAsDate', function () {
    if (this === null || typeof this !== 'object' || !isInput(this)) return undefined;
    var kind = inputType(this);
    if ((DATE_KINDS as Record<string, boolean>)[kind] !== true) return null;
    var units = unitsOf(kind, controlValue(this));
    if (units === null) return null;
    // A `month` counts months since 1970, so its Date is the first day of
    // that month, not the millisecond after the epoch.
    return kind === 'month' ? new Date(Date.UTC(1970, units)) : new Date(units);
  });
  setter(Element.prototype, 'valueAsDate', function (value) {
    if (this === null || typeof this !== 'object' || !isInput(this)) return;
    var kind = inputType(this);
    if ((DATE_KINDS as Record<string, boolean>)[kind] !== true) throw stepError();
    if (value === null || value === undefined) {
      storeValue(this, '');
      return;
    }
    if (typeof value !== 'object' || typeof (value as { getTime?: unknown }).getTime !== 'function') {
      throw new TypeError('The value is not a Date');
    }
    var ms = Number((value as { getTime: () => number }).getTime());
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
  function stepSizeOf(element: El, kind: string) {
    var text = plainGet(element, 'step');
    if (text !== null) {
      var trimmed = String(text).trim();
      if (asciiLower(trimmed) === 'any') return null;
      if (isValidFloat(trimmed) && Number(trimmed) > 0) return Number(trimmed);
    }
    return defaultStep(kind);
  }

