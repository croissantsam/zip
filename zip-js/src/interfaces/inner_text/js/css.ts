(function () {
  'use strict';

  var HTML = 'http://www.w3.org/1999/xhtml';

  if ((globalThis as unknown as { __zipInnerTextInstalled?: boolean }).__zipInnerTextInstalled === true) {
    return;
  }
  (globalThis as unknown as { __zipInnerTextInstalled?: boolean }).__zipInnerTextInstalled = true;

  // The one CSS interface question the suite asks: whether `display` takes a
  // value of this engine. The values the collection steps handle are listed.
  if (globalThis.CSS === undefined || globalThis.CSS === null) {
    var DISPLAY_VALUES: Record<string, boolean> = {
      none: true, block: true, 'inline': true, 'inline-block': true,
      flex: true, 'inline-flex': true, grid: true, 'inline-grid': true,
      contents: true, table: true, 'inline-table': true,
      'table-row': true, 'table-row-group': true, 'table-cell': true,
      'table-caption': true, 'flow-root': true, 'list-item': true
    };
    globalThis.CSS = ({
      supports: function (property: unknown, value: unknown) {
        var name = String(property).toLowerCase();
        if (name === 'display') {
          return DISPLAY_VALUES[String(value).trim().toLowerCase()] === true;
        }
        if (typeof globalThis.__zipCssSupports === 'function') {
          return globalThis.__zipCssSupports(name, value) as boolean;
        }
        return false;
      }
    }) as unknown as typeof CSS;
  }

  if (globalThis.CSS !== undefined && globalThis.CSS !== null &&
      typeof globalThis.CSS.escape !== 'function') {
    globalThis.CSS.escape = function escape(value: unknown) {
      var string = String(value);
      var length = string.length;
      var result = '';
      for (var index = 0; index < length; index++) {
        var code = string.charCodeAt(index);
        if (code === 0) {
          result += '\uFFFD';
          continue;
        }
        if ((code >= 0x0001 && code <= 0x001F) || code === 0x007F ||
            (index === 0 && code >= 0x0030 && code <= 0x0039) ||
            (index === 1 && code >= 0x0030 && code <= 0x0039 &&
             string.charCodeAt(0) === 0x002D)) {
          result += '\\' + code.toString(16) + ' ';
          continue;
        }
        if (index === 0 && length === 1 && code === 0x002D) {
          result += '\\' + string.charAt(index);
          continue;
        }
        if (code >= 0x0080 || code === 0x002D || code === 0x005F ||
            (code >= 0x0030 && code <= 0x0039) ||
            (code >= 0x0041 && code <= 0x005A) ||
            (code >= 0x0061 && code <= 0x007A)) {
          result += string.charAt(index);
          continue;
        }
        result += '\\' + string.charAt(index);
      }
      return result;
    };
  }

