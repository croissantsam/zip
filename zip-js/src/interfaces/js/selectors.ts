  function selectorReadOnly(element: El) {
    var name = element.localName;
    if (name === 'input' || name === 'textarea') {
      return isDisabledControl(element) || plainHas(element, 'readonly');
    }
    if (name === 'select' || name === 'button' || name === 'fieldset') {
      return isDisabledControl(element);
    }
    return true;
  }

  function selectorValid(element: El) {
    var name = element.localName;
    if (name === 'form' || name === 'fieldset') {
      var controls = name === 'form' ? formValidationControls(element)
        : (typeof element.querySelectorAll === 'function'
          ? element.querySelectorAll('button, input, object, output, select, textarea') : []);
      for (var index = 0; index < controls.length; index++) {
        var control = controls[index];
        if ((LISTED_FORM as Record<string, boolean>)[control!.localName] !== true) continue;
        if ((control as unknown as El).willValidate !== true) continue;
        if (isValidControl((control! as unknown as El)) !== true) return false;
      }
      return true;
    }
    if ((LISTED_FORM as Record<string, boolean>)[name] !== true) return true;
    if (element['willValidate'] !== true) return true;
    return isValidControl(element);
  }

  function valueMatchesValid(element: El) {
    return element.localName !== 'output' && selectorValid(element);
  }

  function valueMatchesInvalid(element: El) {
    return element.localName !== 'output' && !selectorValid(element);
  }

  function languageMatches(value: unknown, language: unknown) {
    var actual = String(value).toLowerCase();
    var wanted = String(language).trim().toLowerCase();
    if (wanted === '' || actual === wanted) return actual === wanted;
    return actual.indexOf(wanted + '-') === 0;
  }

  function elementLanguage(element: El) {
    var current = element;
    while (current !== null && current !== undefined && current.nodeType === 1) {
      var value = null;
      if (typeof current.getAttribute === 'function') {
        var isHtml = current.namespaceURI === 'http://www.w3.org/1999/xhtml';
        if (isHtml) {
          value = current.getAttribute('lang');
        }
        if (value === null || value === undefined) {
          value = current.getAttributeNS && current.getAttributeNS(
            'http://www.w3.org/XML/1998/namespace', 'lang');
        }
      }
      if (value !== null && value !== undefined) {
        return String(value);
      }
      var parent: El | null = current.parentElement as unknown as El | null;
      if (parent === null || parent === undefined) {
        var parentNode = current.parentNode;
        if (parentNode !== null && parentNode !== undefined &&
            parentNode.nodeType === 11 && parentNode['host']) {
          parent = parentNode['host'] as unknown as El;
        }
      }
      current = parent as unknown as El;
    }
    var document_ = (element.ownerDocument || globalThis.document) as unknown as Doc;
    if (document_ !== null && document_ !== undefined &&
        typeof document_.__zipContentLanguage === 'string') {
      return document_.__zipContentLanguage;
    }
    return null;
  }

  function languageCondition(element: El, argument: unknown) {
    var language = elementLanguage(element);
    if (language === null) return false;
    var parts = String(argument).split(',');
    for (var index = 0; index < parts.length; index++) {
      var part = parts[index]!.trim();
      if (part.length >= 2 &&
          ((part.charAt(0) === '"' && part.charAt(part.length - 1) === '"') ||
           (part.charAt(0) === "'" && part.charAt(part.length - 1) === "'"))) {
        part = part.slice(1, -1);
      } else {
        part = part.split(/\s+/)[0]!;
      }
      if (languageMatches(language, part)) return true;
    }
    return false;
  }

  function strongDirectionOfText(text: string) {
    var value = String(text);
    for (var index = 0; index < value.length; index++) {
      var code = value.charCodeAt(index);
      if (code === 0x200F) return 'rtl';
      if (code === 0x200E) return 'ltr';
      if ((code >= 0x0590 && code <= 0x08FF) ||
          (code >= 0xFB1D && code <= 0xFDFF) ||
          (code >= 0xFE70 && code <= 0xFEFF)) {
        return 'rtl';
      }
      var character = value.charAt(index);
      if (character.toLowerCase() !== character.toUpperCase()) return 'ltr';
    }
    return null;
  }

  function firstStrongInChildren(element: El): string | null {
    var children = element.childNodes;
    if (!children) return null;
    for (var index = 0; index < children.length; index++) {
      var child = children[index];
      if (child === null || child === undefined) continue;
      if (child.nodeType === 1) {
        var name = String((child as unknown as El).localName || '').toLowerCase();
        var namespace = (child as unknown as El).namespaceURI;
        if (name === 'template') continue;
        if (namespace === 'http://www.w3.org/1999/xhtml' &&
            (name === 'script' || name === 'style' || name === 'textarea' ||
             name === 'bdi')) {
          continue;
        }
        var childDir = plainGet((child as unknown as Element), 'dir');
        var childDirValue = null;
        if (childDir !== null && childDir !== undefined) {
          childDirValue = String(childDir).trim().toLowerCase();
          if (childDirValue === 'ltr' || childDirValue === 'rtl' ||
              childDirValue === 'auto') continue;
        }
        if (isHtmlTag((child as unknown as El), 'slot')) return slotDirectionality((child as unknown as El));
        var nested: string | null = firstStrongInChildren((child as unknown as El));
        if (nested !== null) return nested;
      } else if (child.nodeType === 3 || child.nodeType === 4) {
        var direction = strongDirectionOfText(((child as unknown as El)['data'] as unknown as string));
        if (direction !== null) return direction;
      }
    }
    return null;
  }

  var DIRECTIONLESS_INPUT_TYPES = {
    date: true, month: true, week: true, time: true, 'datetime-local': true,
    number: true, range: true, color: true, checkbox: true, radio: true,
    file: true, image: true
  };

  function slotHostOf(slot: El) {
    try {
      var root = (typeof slot.getRootNode === 'function' ? slot.getRootNode() : null) as unknown as El;
      if (root !== null && root !== undefined && root.host !== null &&
          root.host !== undefined) return root.host;
    } catch (error) {}
    return null;
  }

  function slotDirectionality(slot: El): string | null {
    var assigned: El[] | null = null;
    if (typeof slot['assignedNodes'] === 'function') {
      try {
        assigned = slot['assignedNodes']({ flatten: true });
        if (assigned === null || assigned === undefined || assigned.length === 0) {
          assigned = slot['assignedNodes']();
        }
      } catch (error) { assigned = null; }
    }
    if (assigned !== null && assigned !== undefined) {
      for (var index = 0; index < assigned.length; index++) {
        var node = assigned[index]!;
        if (node.nodeType === 1) {
          if (isHtmlTag(node, 'slot')) return slotDirectionality(node);
          return directionalityOf(node);
        }
        if (node.nodeType === 3 || node.nodeType === 4) {
          var host = slotHostOf(slot);
          return host === null ? 'ltr' : directionalityOf(host);
        }
      }
    }
    var fallbackHost = slotHostOf(slot);
    return fallbackHost === null ? 'ltr' : directionalityOf(fallbackHost);
  }

  function autoDirectionality(element: El): string | null {
    if (isInput(element)) {
      if ((DIRECTIONLESS_INPUT_TYPES as Record<string, boolean>)[inputType(element)] === true) return 'ltr';
      return strongDirectionOfText(controlValue(element)) || 'ltr';
    }
    if (isTextarea(element)) {
      return strongDirectionOfText(controlValue(element)) || 'ltr';
    }
    if (isHtmlTag(element, 'slot') && typeof element['assignedNodes'] === 'function') {
      var assigned: El[] | null = null;
      try { assigned = element['assignedNodes']!(); } catch (error) { assigned = null; }
      if (assigned === null || assigned === undefined || assigned.length === 0) {
        assigned = [];
        var fallbackChildren = element.childNodes;
        if (fallbackChildren) {
          for (var fallbackIndex = 0; fallbackIndex < fallbackChildren.length; fallbackIndex++) {
            var fallbackChild = fallbackChildren[fallbackIndex];
            if (fallbackChild!.nodeType === 1 && isHtmlTag((fallbackChild! as unknown as El), 'slot')) continue;
            assigned.push(fallbackChild as unknown as El);
          }
        }
      }
      if (assigned !== null && assigned !== undefined) {
        for (var index = 0; index < assigned.length; index++) {
          var node = assigned[index]!;
          if (node.nodeType === 3 || node.nodeType === 4) {
            var direction = strongDirectionOfText(node.data!);
            if (direction !== null) return direction;
          } else if (node.nodeType === 1) {
            if (isHtmlTag(node, 'bdi')) continue;
            if (isHtmlTag(node, 'slot') && node.parentNode === element) continue;
            var assignedDir = plainGet(node, 'dir');
            if (assignedDir !== null && assignedDir !== undefined) {
              var assignedDirValue = String(assignedDir).trim().toLowerCase();
              if (assignedDirValue === 'ltr' || assignedDirValue === 'rtl' ||
                  assignedDirValue === 'auto') continue;
            }
            if (isHtmlTag(node, 'slot')) {
              var slotDirection: string | null = slotDirectionality(node);
              if (slotDirection !== null) return slotDirection;
            }
            var nested: string | null = firstStrongInChildren(node);
            if (nested !== null) return nested;
          }
        }
        return 'ltr';
      }
    }
    return firstStrongInChildren(element) || 'ltr';
  }

  function directionalityOf(element: El): string | null {
    var current: El | null = element;
    while (current !== null && current !== undefined && current.nodeType === 1) {
      var raw = null;
      try { raw = plainGet(current, 'dir'); } catch (error) { raw = null; }
      if (raw !== null && raw !== undefined) {
        var value = String(raw).trim().toLowerCase();
        if (value === 'rtl') return 'rtl';
        if (value === 'ltr') return 'ltr';
        if (value === 'auto') return autoDirectionality(current);
      }
      if (isHtmlTag(current, 'bdi')) return autoDirectionality(current);
      if (isInput(current) && inputType(current) === 'tel') return 'ltr';
      if (isHtmlTag(current, 'slot')) {
        var slotDirection: string | null = slotDirectionality(current);
        if (slotDirection !== null) return slotDirection;
      }
      var parent: El | null = current.parentNode;
      if (parent !== null && parent !== undefined && parent.nodeType === 11 &&
          parent['host'] !== null && parent['host'] !== undefined) {
        current = parent['host'] as unknown as El;
        continue;
      }
      if (parent === null || parent === undefined || parent.nodeType !== 1) break;
      current = parent;
    }
    return 'ltr';
  }
  globalThis.__zipDirectionality = (directionalityOf as unknown as (...args: unknown[]) => unknown);

  getter(Element.prototype, 'dir', function () {
    var raw = plainGet(this, 'dir');
    if (raw === null || raw === undefined) return '';
    var value = String(raw).toLowerCase();
    return value === 'ltr' || value === 'rtl' || value === 'auto' ? value : '';
  });
  setter(Element.prototype, 'dir', function (value) {
    var text = String(value);
    if (text === '') this.removeAttribute('dir');
    else this.setAttribute('dir', text);
  });

  function headingOffsetOf(element: El) {
    var raw = plainGet(element, 'headingoffset');
    if (raw === null || raw === undefined || String(raw).trim() === '') return 0;
    var number = parseInt(String(raw).trim(), 10);
    if (!isFinite(number) || number < 1) return 0;
    return number;
  }
  function headingLevelOf(element: El) {
    if (element === null || element === undefined || element.nodeType !== 1) return null;
    if (element.namespaceURI !== 'http://www.w3.org/1999/xhtml') return null;
    var name = element.localName;
    if (name !== 'h1' && name !== 'h2' && name !== 'h3' &&
        name !== 'h4' && name !== 'h5' && name !== 'h6') return null;
    var base = Number(name.charAt(1));
    var chain = [];
    var node = element;
    var guard = 0;
    while (node !== null && node !== undefined && guard < 512) {
      guard++;
      chain.push(node);
      if (node.parentNode !== null && node.parentNode !== undefined) {
        node = node.parentNode;
      } else if (node.nodeType === 11 && node['host'] !== null && node['host'] !== undefined) {
        node = node['host'];
      } else {
        break;
      }
    }
    var offset = 0;
    for (var index = chain.length - 1; index >= 0; index--) {
      var current = chain[index];
      if (current === null || current === undefined || current.nodeType !== 1) continue;
      if (plainHas(current, 'headingreset')) offset = 0;
      offset += headingOffsetOf(current);
    }
    var level = base + offset;
    if (level > 9) level = 9;
    if (level < 1) level = 1;
    return level;
  }
  getter(Element.prototype, 'headingOffset', function () {
    if (this === null || typeof this !== 'object') return undefined;
    return headingOffsetOf(this);
  });
  setter(Element.prototype, 'headingOffset', function (value) {
    if (this === null || typeof this !== 'object') return;
    var number = Number(value);
    if (!isFinite(number) || number < 0) number = 0;
    number = Math.floor(number);
    this.setAttribute('headingoffset', String(number));
  });
  getter(Element.prototype, 'headingReset', function () {
    if (this === null || typeof this !== 'object') return undefined;
    return plainHas(this, 'headingreset');
  });
  setter(Element.prototype, 'headingReset', function (value) {
    if (this === null || typeof this !== 'object') return;
    if (value) this.setAttribute('headingreset', '');
    else this.removeAttribute('headingreset');
  });

  function pseudoCondition(element: El, pseudo: unknown, argument: unknown) {
    if (pseudo === 'heading') {
      var noHeading = headingLevelOf(element);
      if (noHeading === null) return false;
      var wantedHeading = String(argument).trim();
      if (wantedHeading === '') return true;
      return Number(wantedHeading) === noHeading;
    }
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

  var PSEUDO_TOKEN = /:(invalid|valid|read-only|read-write)(?![-\w(])/;
  var LANG_TOKEN = /:lang\(([^)]*)\)/i;
  var DIR_TOKEN = /:dir\(([^)]*)\)/i;
  var HEADING_TOKEN = /:heading(?:\(([^)]*)\))?(?![\w-])/i;

  function parsePseudoSelector(selector: string) {
    var text = String(selector).trim();
    var match = PSEUDO_TOKEN.exec(text);
    if (match !== null) {
      var base = (text.slice(0, match.index) + text.slice(match.index + match[0].length)).trim();
      if (PSEUDO_TOKEN.test(base)) return null;
      return { base: base === '' ? '*' : base, pseudo: match[1], argument: '' };
    }
    match = LANG_TOKEN.exec(text);
    if (match !== null) {
      var langBase = (text.slice(0, match.index) + text.slice(match.index + match[0].length)).trim();
      if (LANG_TOKEN.test(langBase)) return null;
      return { base: langBase === '' ? '*' : langBase, pseudo: 'lang', argument: match[1] };
    }
    match = DIR_TOKEN.exec(text);
    if (match !== null) {
      var dirBase = (text.slice(0, match.index) + text.slice(match.index + match[0].length)).trim();
      if (DIR_TOKEN.test(dirBase)) return null;
      return { base: dirBase === '' ? '*' : dirBase, pseudo: 'dir', argument: match[1] };
    }
    match = HEADING_TOKEN.exec(text);
    if (match !== null) {
      var headingBase = (text.slice(0, match.index) + text.slice(match.index + match[0].length)).trim();
      if (HEADING_TOKEN.test(headingBase)) return null;
      return {
        base: headingBase === '' ? '*' : headingBase, pseudo: 'heading',
        argument: match[1] === undefined ? '' : match[1]
      };
    }
    return null;
  }

  var previousMatches = Element.prototype.matches;
  if (typeof previousMatches === 'function') {
    define(Element.prototype, 'matches', function (selector: string) {
      var text = String(selector).trim();
      if (text === ':focus') {
        var document_ = this.ownerDocument;
        if (document_ === null || document_ === undefined) return false;
        var active = activeOf(document_);
        return active === this || retargetToDocument((active as unknown as El)) === this;
      }
      if (text === ':active') {
        return (this as unknown) === (globalThis.__zipActivePointerTarget as unknown);
      }
      if (text === ':modal') {
        return isDialog(this) && dialogOpen(this) && this.isConnected === true &&
          DIALOG_MODAL.has(this);
      }
      if (text === ':open') {
        return isDialog(this) && dialogOpen(this);
      }
      if (text === ':popover-open') {
        return this !== null && typeof this === 'object' && POPOVER_OPEN.has(this);
      }
      if (text === ':indeterminate') {
        return isInput(this) && indeterminateOf(this);
      }
      if (text === ':checked') {
        if (isInput(this)) return checkedOf(this);
        if (this.localName === 'option') return plainHas(this, 'selected');
      }
      if (text === ':valid') return valueMatchesValid(this);
      if (text === ':invalid') return valueMatchesInvalid(this);
      if (text === ':read-only') return selectorReadOnly(this);
      if (text === ':read-write') return !selectorReadOnly(this);
      var parsed = parsePseudoSelector(text);
      if (parsed !== null) {
        return previousMatches.call(this, parsed.base) &&
          pseudoCondition(this, parsed.pseudo, parsed.argument);
      }
      return previousMatches.apply(this, (arguments as unknown as [selectors: string]));
    });
  }

  function selectWithPseudo(root: El, selector: string, queryAll: (this: El, selector: string) => NodeListOf<Element>) {
    var text = String(selector);
    var parts = text.split(',');
    var parsedParts = [];
    var hasPseudo = false;
    var sanitized = [];
    for (var index = 0; index < parts.length; index++) {
      var parsed = parsePseudoSelector(parts[index]!);
      if (parsed !== null) {
        hasPseudo = true;
        parsedParts.push(parsed);
        sanitized.push(parsed.base);
      } else {
        parsedParts.push(null);
        sanitized.push(parts[index]);
      }
    }
    if (!hasPseudo) return null;
    // Validate the whole selector first, so a bad selector still throws.
    queryAll.call(root, sanitized.join(', '));
    var candidates = queryAll.call(root, '*');
    var found = [];
    for (var at = 0; at < candidates.length; at++) {
      var element = candidates[at]!;
      for (var branch = 0; branch < parts.length; branch++) {
        var rule = parsedParts[branch];
        var matched = rule !== null
          ? (previousMatches.call(element, rule!.base) &&
             pseudoCondition((element as unknown as El), rule!.pseudo, rule!.argument))
          : previousMatches.call(element, parts[branch]!);
        if (matched) {
          found.push(element);
          break;
        }
      }
    }
    return found;
  }

  if (typeof globalThis.__zipLiveNodeList === 'function') {
    var wrapSelectors = function (prototype: object) {
      if (prototype === null || prototype === undefined) return;
      var all = (prototype as Element).querySelectorAll;
      var one = (prototype as Element).querySelector;
      if (typeof all === 'function') {
        define(prototype, 'querySelectorAll', function (selector: string) {
          var found = selectWithPseudo(this, selector, all);
          if (found === null) return all.apply(this, arguments as unknown as [selector: string]);
          return globalThis.__zipLiveNodeList(function () { return found; });
        });
      }
      if (typeof one === 'function') {
        define(prototype, 'querySelector', function (selector: string) {
          var found = selectWithPseudo(this, selector, all);
          if (found === null) return one.apply(this, arguments as unknown as [selector: string]);
          return found.length === 0 ? null : found[0];
        });
      }
    };
    wrapSelectors(Element.prototype);
    if (globalThis.__zipParentNode !== null &&
        typeof globalThis.__zipParentNode === 'object') {
      wrapSelectors(globalThis.__zipParentNode);
    }
    if (typeof globalThis.Document === 'function') {
      wrapSelectors(globalThis.Document.prototype);
    }
    if (typeof globalThis.DocumentFragment === 'function') {
      wrapSelectors(globalThis.DocumentFragment.prototype);
    }
  }

  globalThis.__zipAdoptInterfaces = function (document) {
    wrap((document as unknown as Document), 'createElement', 'createElement', 1);
    wrap((document as unknown as Document), 'createElementNS', 'createElementNS', 2);
  };

  globalThis.__zipAdoptElement = (adopt as unknown as (...args: unknown[]) => unknown);
  globalThis.__zipAdoptTree = (adoptTree as unknown as (...args: unknown[]) => unknown);

