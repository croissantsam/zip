  // Activation: `click()` and the behavior a click event runs on the nearest
  // element that has one. The checkedness of a checkbox or radio lives here in
  // a WeakMap, keyed by the wrapper, so no tree field carries it. The events
  // module calls the two hooks from `dispatchEvent`.
  var CHECKED = new WeakMap();
  var INDETERMINATE = new WeakMap();
  var INDETERMINATE_DIRTY = new WeakSet();
  var TABLE_COLLECTIONS = new WeakMap();

  function getter(object, name, read) {
    Object.defineProperty(object, name, { get: read, configurable: true });
  }

  function setter(object, name, write) {
    Object.defineProperty(object, name, { set: write, configurable: true });
  }

  function reflect(prototype, name, fallback) {
    getter(prototype, name, function () {
      var value = this.getAttribute(name);
      return value === null ? fallback : String(value).toLowerCase();
    });
    setter(prototype, name, function (value) {
      this.setAttribute(name, String(value));
    });
  }

  var INPUT_TYPES = {
    hidden: true, text: true, search: true, tel: true, url: true, email: true,
    password: true, date: true, month: true, week: true, time: true,
    'datetime-local': true, number: true, range: true, color: true,
    checkbox: true, radio: true, file: true, submit: true, image: true,
    reset: true, button: true
  };

  function asciiLower(text) {
    return String(text).replace(/[A-Z]/g, function (character) {
      return String.fromCharCode(character.charCodeAt(0) + 32);
    });
  }

  function inputType(element) {
    var value = plainGet(element, 'type');
    if (value === null) return 'text';
    var lowered = asciiLower(value);
    return INPUT_TYPES[lowered] === true ? lowered : 'text';
  }

  function buttonTypeOf(element) {
    var value = plainGet(element, 'type');
    if (value === null) return 'submit';
    var lowered = asciiLower(value);
    if (lowered === 'reset' || lowered === 'button') return lowered;
    return 'submit';
  }

  function checkedOf(element) {
    var stored = CHECKED.get(element);
    if (stored !== undefined) return stored === true;
    return plainHas(element, 'checked');
  }

  // An element is rendered when it is in the document, also inside a shadow
  // tree whose host is in the document.
  function rendered(element) {
    if (element.isConnected === true) return true;
    var node = element;
    while (node.parentNode !== null && node.parentNode !== undefined) {
      node = node.parentNode;
    }
    var host = node.host;
    return host !== null && host !== undefined && host.isConnected === true;
  }

  function treeRoot(node) {
    var current = node;
    while (true) {
      var parent = current.parentNode;
      if (parent === null || parent === undefined) return current;
      current = parent;
    }
  }
  function nearestAncestorForm(element) {
    var node = element.parentNode;
    while (node !== null && node !== undefined) {
      if (rawProperty(node, 'localName') === 'form') return node;
      node = node.parentNode;
    }
    return null;
  }
  // The form a listed form element belongs to: the `form` attribute names a
  // form by id in the root of the element, and an ancestor `form` is the
  // default. A move changes the answer, so the getter reads the tree each time.
  function formOwner(element) {
    var id = plainGet(element, 'form');
    if (id === '') return null;
    if (id !== null) {
      if (element.isConnected === true) {
        var document = element.ownerDocument;
        var root = element.getRootNode === undefined ? document : element.getRootNode();
        if (root === null || root === undefined) return null;
        var named = elementById(root, id);
        if (named !== null && rawProperty(named, 'localName') === 'form') return named;
        return null;
      }
    } else {
      var parserForm = PARSER_FORMS.get(element);
      if (parserForm !== undefined && treeRoot(parserForm) === treeRoot(element)) {
        return parserForm;
      }
    }
    return nearestAncestorForm(element);
  }
  globalThis.__zipUserInputValue = function (element, raw) {
    if (element === null || typeof element !== 'object') return;
    var text = String(raw);
    if (inputType(element) === 'number' && isValidFloat(text) === false) {
      if (/^[+-]?\d+\.$/.test(text) && isValidFloat(text.slice(0, -1))) {
        storeValue(element, text.slice(0, -1));
      } else {
        BAD_INPUT.add(element);
        VALUES.set(element, '');
      }
    } else {
      storeValue(element, raw);
    }
    USER_EDIT.add(element);
    USER_MODIFIED.add(element);
  };
  globalThis.__zipFormOwnerFor = function (element) {
    if (element === null || typeof element !== 'object') return null;
    return formOwner(element);
  };
  globalThis.__zipParserAssociate = function (control, form) {
    if (control === null || typeof control !== 'object') return;
    if (form === null || typeof form !== 'object') return;
    PARSER_FORMS.set(control, form);
  };

  // `getElementById` also matches a namespaced `id` attribute; the `form`
  // attribute only names a form through a null-namespace id.
  function elementById(root, id) {
    if (root === null || root === undefined) return null;
    if (root.nodeType === 1 && plainGet(root, 'id') === id) return root;
    if (typeof root.querySelectorAll !== 'function') return null;
    var all = root.querySelectorAll('*');
    for (var index = 0; index < all.length; index += 1) {
      if (plainGet(all[index], 'id') === id) return all[index];
    }
    return null;
  }

  function radioGroup(element) {
    var name = plainGet(element, 'name');
    var document = element.ownerDocument;
    var group = [];
    if (name === null || name === '' || document === null || document === undefined) {
      return group;
    }
    var root = element.getRootNode === undefined ? document : element.getRootNode();
    if (root === null || root === undefined || typeof root.querySelectorAll !== 'function') {
      root = document;
    }
    var all = typeof root.querySelectorAll === 'function' ? root.querySelectorAll('input') : [];
    var owner = formOwner(element);
    for (var index = 0; index < all.length; index += 1) {
      var other = all[index];
      if (other === element) continue;
      if (inputType(other) !== 'radio') continue;
      if (plainGet(other, 'name') !== name) continue;
      if (formOwner(other) !== owner) continue;
      group.push(other);
    }
    return group;
  }

  function uncheckRadioGroup(element) {
    if (inputType(element) !== 'radio') return;
    var group = radioGroup(element);
    for (var index = 0; index < group.length; index += 1) {
      CHECKED.set(group[index], false);
    }
  }

  // A radio clears the other members of its group. The pre-activation state of
  // a click keeps the group, so a canceled click leaves the old radio checked.
  function setChecked(element, value, keepGroup) {
    var on = Boolean(value);
    CHECKED.set(element, on);
    if (!on || keepGroup === true || inputType(element) !== 'radio') return;
    var group = radioGroup(element);
    for (var index = 0; index < group.length; index += 1) {
      CHECKED.set(group[index], false);
    }
  }

  function checkable(element) {
    if (element.localName !== 'input') return false;
    var kind = inputType(element);
    return kind === 'checkbox' || kind === 'radio';
  }

  function resetButton(element) {
    if (element.localName === 'button') {
      return buttonTypeOf(element) === 'reset';
    }
    return element.localName === 'input' && inputType(element) === 'reset';
  }

  // The elements a `label` can name, and the control it labels: the `for`
  // attribute names one by id, and the first labelable descendant is the
  // default.
  var LABELABLE = {
    button: true, input: true, meter: true, output: true, progress: true,
    select: true, textarea: true
  };

  function labeledControl(label) {
    var id = plainGet(label, 'for');
    if (id !== null && id !== '') {
      var document = label.ownerDocument;
      var root = label.getRootNode === undefined ? document : label.getRootNode();
      var named = root === null || root === undefined || root.getElementById === undefined
        ? null : root.getElementById(id);
      if (named !== null && named !== undefined && LABELABLE[named.localName] === true) {
        return named;
      }
      return null;
    }
    if (typeof label.querySelectorAll !== 'function') return null;
    var found = label.querySelectorAll(
      'button, input, meter, output, progress, select, textarea');
    return found.length > 0 ? found[0] : null;
  }

  getter(Element.prototype, 'list', function () {
    if (this === null || typeof this !== 'object') return undefined;
    if (this.localName !== 'input') return undefined;
    var id = plainGet(this, 'list');
    if (id === null) return null;
    var root = this.getRootNode === undefined ? this.ownerDocument : this.getRootNode();
    if (root === null || root === undefined) return null;
    var found = elementById(root, String(id));
    return found !== null && found !== undefined && found.localName === 'datalist' ? found : null;
  });
  getter(Element.prototype, 'labels', function () {
    if (this === null || typeof this !== 'object') return undefined;
    if (LABELABLE[this.localName] !== true) return null;
    if (this.localName === 'input' && inputType(this) === 'hidden') return null;
    var element = this;
    function collect() {
      var found = [];
      var root = element.getRootNode === undefined ? element.ownerDocument : element.getRootNode();
      if (root === null || root === undefined || typeof root.querySelectorAll !== 'function') {
        return found;
      }
      var all = root.querySelectorAll('label');
      for (var index = 0; index < all.length; index++) {
        if (labeledControl(all[index]) === element) found.push(all[index]);
      }
      return found;
    }
    return typeof globalThis.__zipLiveNodeList === 'function'
      ? globalThis.__zipLiveNodeList(collect) : collect();
  });

  // Interactive content does not forward from its label: a click on a button
  // inside a label leaves the label alone.
  var INTERACTIVE = {
    a: true, audio: true, button: true, details: true, embed: true, iframe: true,
    img: true, input: true, label: true, object: true, select: true,
    textarea: true, video: true
  };

  function interactiveContent(node) {
    return node !== null && typeof node === 'object' &&
      typeof node.localName === 'string' && INTERACTIVE[node.localName] === true;
  }

  // A click on the summary of a details, or on the details itself, opens or
  // closes it, and the `toggle` event follows.
  function toggles(element) {
    return element.localName === 'details';
  }

  function toggleDetails(element) {
    if (plainHas(element, 'open')) element.removeAttribute('open');
    else element.setAttribute('open', '');
  }

  function submitButton(element) {
    if (element.localName === 'button') {
      return buttonTypeOf(element) === 'submit';
    }
    if (element.localName === 'input') {
      var kind = inputType(element);
      return kind === 'submit' || kind === 'image';
    }
    return false;
  }

  // A link follows its `href`. Only a `javascript:` URL has an effect here:
  // the engine does not navigate, so another URL changes nothing.
  // The SVG `<a>` an SVG `<use>` element instantiates, when its `href` is a
  // local `#id` reference. A click on the `<use>` element follows that link.
  function useLinkAnchor(element) {
    if (element.namespaceURI !== 'http://www.w3.org/2000/svg') return null;
    if (element.localName !== 'a' && element.localName !== 'use') return null;
    if (element.localName !== 'use') return null;
    var href = svgLinkHref(element);
    if (href === null || href.charAt(0) !== '#') return null;
    var id = href.slice(1);
    if (id === '') return null;
    var target = null;
    var root = typeof element.getRootNode === 'function' ? element.getRootNode() : null;
    if (root !== null && root !== undefined && typeof root.getElementById === 'function') {
      target = root.getElementById(id);
    }
    if ((target === null || target === undefined) && element.ownerDocument &&
        typeof element.ownerDocument.getElementById === 'function') {
      target = element.ownerDocument.getElementById(id);
    }
    if (target === null || target === undefined) return null;
    if (target.namespaceURI !== 'http://www.w3.org/2000/svg' || target.localName !== 'a') {
      return null;
    }
    return target;
  }

  function svgLinkHref(element) {
    if (element.namespaceURI !== 'http://www.w3.org/2000/svg') return null;
    var value = null;
    if (typeof element.getAttribute === 'function') {
      value = element.getAttribute('href');
      if (value === null || value === undefined) {
        value = typeof element.getAttributeNS === 'function'
          ? element.getAttributeNS('http://www.w3.org/1999/xlink', 'href') : null;
        if (value === null || value === undefined) value = element.getAttribute('xlink:href');
      }
    }
    if (value === null || value === undefined) return null;
    value = String(value);
    return value === '' ? null : value;
  }

  function followsLink(element) {
    if (element.namespaceURI === 'http://www.w3.org/2000/svg') {
      if (element.localName === 'a') return svgLinkHref(element) !== null;
      if (element.localName === 'use') {
        var anchor = useLinkAnchor(element);
        return anchor !== null && svgLinkHref(anchor) !== null;
      }
      return false;
    }
    if (element.localName !== 'a' && element.localName !== 'area') return false;
    return linkHref(element) !== null;
  }

  // The `href` of a link. The attribute is the usual source. A script can leave
  // an own `href` property on an element of another namespace, and that value
  // counts too; an empty one names no link.
  function linkHref(element) {
    if (element.namespaceURI === 'http://www.w3.org/2000/svg') {
      return svgLinkHref(element);
    }
    var value = plainGet(element, 'href');
    if (value !== null) return String(value);
    if (typeof element.href === 'string') {
      return element.href === '' ? null : element.href;
    }
    return null;
  }

  // `href` of a link is its attribute resolved against the base URL of the
  // document (HTML standard). A parsed element keeps `Element.prototype`, so the
  // accessors live there and check the tag, as `form` and `checked` do.
  var SVG_HREF = new WeakMap();
  function svgHrefObject(element) {
    var existing = SVG_HREF.get(element);
    if (existing !== undefined) return existing;
    var object = {
      get baseVal() {
        var value = plainGet(element, 'href');
        return value === null ? '' : String(value);
      },
      set baseVal(value) {
        element.setAttribute('href', String(value));
      },
      get animVal() {
        var value = plainGet(element, 'href');
        return value === null ? '' : String(value);
      }
    };
    SVG_HREF.set(element, object);
    return object;
  }
  getter(Element.prototype, 'href', function () {
    if (this.localName !== 'a' && this.localName !== 'area') return undefined;
    if (this.namespaceURI === 'http://www.w3.org/2000/svg') {
      return svgHrefObject(this);
    }
    var value = plainGet(this, 'href');
    if (value === null) return '';
    var text = String(value);
    var base = formBase(this);
    if (base.length === 0) return text;
    try {
      if (typeof URL === 'function') return new URL(text, base).href;
    } catch (error) {
      // A value that does not parse reads back as it is written.
    }
    return text;
  });
  setter(Element.prototype, 'href', function (value) {
    if (this.localName !== 'a' && this.localName !== 'area') return;
    this.setAttribute('href', String(value));
  });

  // The engine does not navigate, so a link with a fragment only changes the
  // hash of the realm, and `hashchange` follows as a task. The host gives the
  // page its `location` object; the hash is the part that changes here.
  var HASH = '';

  function documentURL() {
    var page = globalThis.document;
    if (page === null || page === undefined) return '';
    var url = page.URL;
    return url === null || url === undefined ? '' : String(url);
  }

  function locationObject() {
    var location = globalThis.location;
    return location !== null && typeof location === 'object' ? location : null;
  }

  function baseURL() {
    var document_ = globalThis.document;
    if (document_ !== null && document_ !== undefined &&
        typeof document_.baseURI === 'string' && document_.baseURI !== '') {
      var base = document_.baseURI;
      var hashAt = base.indexOf('#');
      return hashAt < 0 ? base : base.slice(0, hashAt);
    }
    var location = locationObject();
    var href = location !== null && location.href ? String(location.href) : documentURL();
    var index = href.indexOf('#');
    return index < 0 ? href : href.slice(0, index);
  }

  function currentHash() {
    var location = locationObject();
    if (location !== null && typeof location.hash === 'string') return location.hash;
    return HASH;
  }

  function setHash(value) {
    var text = value === null || value === undefined ? '' : String(value);
    if (text !== '' && text.charAt(0) !== '#') text = '#' + text;
    if (text === '#') text = '';
    if (text === currentHash()) return;
    var oldURL = baseURL() + currentHash();
    var location = locationObject();
    if (location !== null) {
      try {
        location.hash = text;
      } catch (error) {
        HASH = text;
      }
    } else {
      HASH = text;
    }
    var newURL = baseURL() + currentHash();
    if (typeof globalThis.setTimeout !== 'function') return;
    globalThis.setTimeout(function () {
      var event = new (globalThis.__zipEventClass || globalThis.Event)('hashchange', {
        bubbles: false, cancelable: false
      });
      Object.defineProperty(event, 'oldURL', {value: oldURL, configurable: true});
      Object.defineProperty(event, 'newURL', {value: newURL, configurable: true});
      globalThis.dispatchEvent(event);
    }, 0);
  }

  // Sends one POST `PING` request for each URL of an anchor's `ping` list and
  // records a resource timing entry of type `ping` when the request settles.
  function sendPings(value) {
    if (typeof globalThis.fetch !== 'function') return;
    var urls = String(value).split(/[\t\n\f\r ]+/);
    for (var index = 0; index < urls.length; index += 1) {
      var raw = urls[index];
      if (raw === '') continue;
      var resolved = null;
      try {
        resolved = typeof URL === 'function' ? new URL(raw, baseURL()).href : raw;
      } catch (error) {
        continue;
      }
      (function (target) {
        var started = typeof Date.now === 'function' ? Date.now() : 0;
        function record() {
          if (typeof globalThis.__zipReportResourceTiming !== 'function') return;
          var now = typeof Date.now === 'function' ? Date.now() : started;
          var duration = now - started;
          if (!(duration >= 0)) duration = 0;
          try {
            globalThis.__zipReportResourceTiming(target, 'ping', duration);
          } catch (error) {}
        }
        try {
          globalThis.fetch(target, {
            method: 'POST',
            body: 'PING',
            headers: { 'Content-Type': 'text/ping' },
            keepalive: true
          }).then(record, record);
        } catch (error) {
          record();
        }
      })(resolved);
    }
  }

  // The activation of a link: a `javascript:` URL runs as a script, and any
  // other URL sends a navigate event to the window that owns the link or to
  // the frame its `target` names.
  function followLink(element) {
    var linkElement = element;
    if (element.namespaceURI === 'http://www.w3.org/2000/svg' &&
        element.localName === 'use') {
      var anchor = useLinkAnchor(element);
      if (anchor === null) return;
      linkElement = anchor;
    }
    var href = linkHref(linkElement);
    if (href === null) return;
    var text = String(href).replace(/^[\u0000-\u0020]+|[\u0000-\u0020]+$/g, '');
    var earlyTarget = '';
    if (typeof linkElement.getAttribute === 'function') {
      var earlyTargetValue = linkElement.getAttribute('target');
      if (earlyTargetValue !== null) earlyTarget = String(earlyTargetValue);
    }
    if (text.slice(0, 11).toLowerCase() === 'javascript:') {
      var source = text.slice(11);
      try {
        source = decodeURIComponent(source);
      } catch (error) {}
      var cspDocument = linkElement.ownerDocument || globalThis.document;
      if (cspDocument && typeof globalThis.__zipCSPAllowInline === 'function' &&
          globalThis.__zipCSPAllowInline(
            cspDocument, 'javascript', linkElement, text,
            {element: linkElement, sample: text}) === false) {
        return;
      }
      var trusted = globalThis.__zipEvalTrusted;
      if (earlyTarget === '_blank') {
        if (typeof trusted === 'function') {
          var openerFunction = trusted('(function(opener){' + source + '\n})');
          if (typeof openerFunction === 'function') {
            openerFunction.call(globalThis, globalThis);
          }
        } else {
          var fallbackFunction = new Function('opener', source);
          fallbackFunction.call(globalThis, globalThis);
        }
      } else if (typeof trusted === 'function') {
        trusted(source);
      } else {
        (0, eval)(source);
      }
      return;
    }
    var resolved = null;
    try {
      resolved = new URL(text, baseURL());
    } catch (error) {
      return;
    }
    var target = resolved.href;
    if (target.indexOf('#') < 0 && text.length > 0 &&
        text.charAt(text.length - 1) === '#' && text.indexOf('#') >= 0) {
      target = target + '#';
    }
    var hereDocument = baseURL() + currentHash();
    var sameFragmentNavigation = text.indexOf('#') >= 0 &&
      target.split('#')[0] === hereDocument.split('#')[0];
    var download = null;
    var targetName = '';
    if (typeof linkElement.getAttribute === 'function') {
      var downloadValue = linkElement.getAttribute('download');
      if (downloadValue !== null) download = String(downloadValue);
      var targetValue = linkElement.getAttribute('target');
      if (targetValue !== null) targetName = String(targetValue);
    }
    var pingValue = null;
    if (typeof linkElement.getAttribute === 'function') {
      pingValue = linkElement.getAttribute('ping');
    }
    if (pingValue !== null && pingValue !== undefined &&
        String(pingValue).trim() !== '') {
      sendPings(String(pingValue));
    }
    var sourceElement = element;
    try {
      var root = typeof element.getRootNode === 'function' ? element.getRootNode() : null;
      if (root !== null && root !== undefined && root.host !== undefined &&
          root.host !== null) {
        sourceElement = root.host;
      }
    } catch (error) {}
    if (globalThis.__zipOpaqueOrigin === true || globalThis.origin === 'null' ||
        (globalThis.location && globalThis.location.origin === 'null')) {
      sourceElement = null;
    }
    try {
      var frameElement = globalThis.frameElement;
      if (frameElement !== null && frameElement !== undefined &&
          typeof frameElement.getAttribute === 'function') {
        var sandbox = frameElement.getAttribute('sandbox');
        var documentUrl = globalThis.document && globalThis.document.URL;
        if ((sandbox !== null &&
             String(sandbox).toLowerCase().indexOf('allow-same-origin') < 0) ||
            frameElement.getAttribute('srcdoc') !== null ||
            documentUrl === 'about:blank') {
          sourceElement = null;
        }
      }
    } catch (error) {}
    var userInitiated = globalThis.__zipUserInitiatedClick === true;
    if (targetName === '_blank') {
      if (typeof globalThis.open === 'function') {
        var relValue = '';
        if (typeof linkElement.getAttribute === 'function') {
          var relAttribute = linkElement.getAttribute('rel');
          if (relAttribute !== null) relValue = String(relAttribute);
        }
        globalThis.open(target, '_blank', undefined, relValue);
      }
      return;
    }
    var navigationWindow = globalThis;
    if (targetName === '_top' && globalThis.top) {
      navigationWindow = globalThis.top;
    } else if (targetName === '_parent' && globalThis.parent) {
      navigationWindow = globalThis.parent;
    } else if (targetName !== '' && targetName !== '_self') {
      var document_ = globalThis.document;
      if (document_ !== null && document_ !== undefined &&
          typeof document_.querySelectorAll === 'function') {
        var frames = document_.querySelectorAll('iframe,frame');
        for (var index = 0; index < frames.length; index++) {
          var frame = frames[index];
          var name = typeof frame.getAttribute === 'function'
            ? frame.getAttribute('name') : null;
          if (name !== null && String(name) === targetName &&
              frame.contentWindow !== null && frame.contentWindow !== undefined) {
            navigationWindow = frame.contentWindow;
            break;
          }
        }
      }
    }
    if (navigationWindow !== globalThis &&
        typeof navigationWindow.__zipNavigationNavigate === 'function') {
      navigationWindow.__zipNavigationNavigate(target, {
        type: 'push',
        forcePush: true,
        carryState: true,
        userInitiated: userInitiated,
        sourceElement: sourceElement,
        downloadRequest: download,
        crossDocument: !sameFragmentNavigation
      });
      return;
    }
    if (typeof globalThis.__zipNavigationNavigate === 'function') {
      globalThis.__zipNavigationNavigate(target, {
        type: 'push',
        forcePush: true,
        carryState: true,
        userInitiated: userInitiated,
        sourceElement: sourceElement,
        downloadRequest: download,
        crossDocument: !sameFragmentNavigation
      });
      return;
    }
    var hashIndex = text.indexOf('#');
    if (hashIndex >= 0) {
      setHash(text.slice(hashIndex));
    }
  }

  function isCommandButton(element) {
    if (element === null || element === undefined || typeof element.getAttribute !== 'function') {
      return false;
    }
    if (element.localName !== 'button' &&
        !(element.localName === 'input' && inputType(element) === 'button')) return false;
    var commandFor = element.getAttribute('commandfor');
    var command = element.getAttribute('command');
    return commandFor !== null && commandFor !== '' &&
      command !== null && command !== '';
  }

  function commandTarget(element) {
    if (typeof element.getAttribute !== 'function') return null;
    var id = element.getAttribute('commandfor');
    if (id === null || id === undefined || id === '') return null;
    var root = typeof element.getRootNode === 'function' ? element.getRootNode() : null;
    if (root !== null && root !== undefined && typeof root.getElementById === 'function') {
      var found = root.getElementById(String(id));
      if (found !== null && found !== undefined) return found;
    }
    var document_ = element.ownerDocument;
    if (document_ !== null && document_ !== undefined &&
        typeof document_.getElementById === 'function') {
      var fromDocument = document_.getElementById(String(id));
      if (fromDocument !== null && fromDocument !== undefined) return fromDocument;
    }
    return null;
  }

  function performCommand(button) {
    var name = button.getAttribute('command');
    if (name === null || name === undefined) return;
    name = asciiLower(String(name).trim());
    var target = commandTarget(button);
    if (target === null || target === undefined) return;
    if (target.localName === 'dialog') {
      if (name === 'show-modal') {
        if (target.isConnected === true) showDialog(target, true, button);
      } else if (name === 'close') {
        if (dialogOpen(target)) closeDialog(target, undefined, false, button);
      } else if (name === 'request-close') {
        if (dialogOpen(target)) requestDialogClose(target, undefined, false, false, button);
      } else if (name === 'toggle-open') {
        if (dialogOpen(target)) closeDialog(target, undefined, false, button);
        else if (target.isConnected === true) showDialog(target, true, button);
      }
    }
    if (name === 'show-popover' && typeof target.showPopover === 'function') {
      target.showPopover();
    } else if (name === 'hide-popover' && typeof target.hidePopover === 'function') {
      target.hidePopover();
    } else if (name === 'toggle-popover' && typeof target.togglePopover === 'function') {
      target.togglePopover();
    }
    if (name === 'toggle' && target.localName === 'details') {
      DETAILS_TOGGLE_SOURCE.set(target, button);
      toggleDetails(target);
    }
  }

  function hasActivation(element) {
    return checkable(element) || submitButton(element) || resetButton(element) ||
      toggles(element) || forwardsToControl(element) || followsLink(element) ||
      isCommandButton(element);
  }

  function forwardsToControl(element) {
    return element.localName === 'label' && labeledControl(element) !== null;
  }

  // The target itself, and its ancestors only when the event bubbles.
  function activationTarget(path, bubbles) {
    for (var index = 0; index < path.length; index += 1) {
      if (index > 0 && bubbles !== true) break;
      var node = path[index];
      if (node === null || typeof node !== 'object') continue;
      if (typeof node.localName !== 'string') continue;
      if (DISABLEABLE[node.localName] === true && isDisabledControl(node)) return null;
      if (hasActivation(node)) return node;
    }
    return null;
  }

  function fire(target, type, bubbles, cancelable) {
    target.dispatchEvent(trustedEvent(type, {
      bubbles: bubbles, cancelable: cancelable
    }));
  }

  globalThis.__zipClickSetup = function (path, bubbles, event) {
    if (typeof globalThis.MouseEvent !== 'function') return null;
    if (!(event instanceof globalThis.MouseEvent)) return null;
    var target = activationTarget(path, bubbles);
    if (target === null) return null;
    if (!checkable(target)) {
      var kind = 'none';
      if (followsLink(target)) kind = 'follow';
      else if (isCommandButton(target)) kind = 'command';
      else if (submitButton(target)) kind = 'submit';
      else if (resetButton(target)) kind = 'reset';
      else if (toggles(target)) kind = 'toggle';
      else if (forwardsToControl(target)) {
        // A click on interactive content inside the label does nothing.
        kind = interactiveContent(path[0]) && path[0] !== target ? 'none' : 'label';
      }
      return { target: target, kind: kind, before: false };
    }
    if (event.defaultPrevented) return { target: target, kind: 'none', before: false };
    var before = checkedOf(target);
    var kind = inputType(target);
    var beforeIndeterminate = kind === 'checkbox' ? indeterminateOf(target) : false;
    var previousChecked = null;
    if (kind === 'radio') {
      var group = radioGroup(target);
      for (var index = 0; index < group.length; index += 1) {
        if (checkedOf(group[index]) && previousChecked === null) previousChecked = group[index];
        CHECKED.set(group[index], false);
      }
    }
    setChecked(target, kind === 'checkbox' ? before !== true : true, true);
    if (kind === 'checkbox') {
      INDETERMINATE_DIRTY.add(target);
      INDETERMINATE.set(target, false);
    }
    return {
      target: target, kind: 'checkable', before: before,
      beforeIndeterminate: beforeIndeterminate, previousChecked: previousChecked
    };
  };

  globalThis.__zipClickFinish = function (token, event, canceled) {
    if (token === null || token === undefined) return;
    var target = token.target;
    if (token.kind === 'checkable') {
      if (canceled) {
        setChecked(target, token.before, true);
        if (inputType(target) === 'checkbox') {
          INDETERMINATE_DIRTY.add(target);
          INDETERMINATE.set(target, token.beforeIndeterminate === true);
        } else if (token.previousChecked !== null && token.previousChecked !== undefined &&
                   token.previousChecked !== target) {
          setChecked(token.previousChecked, true, true);
        }
        return;
      }
      if (inputType(target) === 'checkbox' && token.before === true) {
        setChecked(target, false);
      } else {
        setChecked(target, true);
      }
      // The input and change events follow only a rendered control (HTML standard).
      if (token.before !== true && rendered(target)) {
        fire(target, 'input', true, false);
        fire(target, 'change', true, false);
      }
      return;
    }
    if (token.kind === 'follow') {
      if (!canceled) followLink(target);
      return;
    }
    if (token.kind === 'reset') {
      if (canceled || target.disabled === true) return;
      var owner = formOwner(target);
      if (owner === null || owner.isConnected !== true) return;
      var event = trustedEvent('reset', {bubbles: true, cancelable: true});
      if (owner.dispatchEvent(event)) resetControls(owner);
      return;
    }
    if (token.kind === 'toggle') {
      if (!canceled) toggleDetails(target);
      return;
    }
    if (token.kind === 'command') {
      if (canceled || target.disabled === true) return;
      performCommand(target);
      return;
    }
    if (token.kind === 'label') {
      if (canceled) return;
      var control = labeledControl(target);
      if (control !== null && control !== undefined && typeof control.click === 'function') {
        control.click();
      }
      return;
    }
    if (token.kind !== 'submit' || canceled) return;
    if (target.disabled === true) return;
    submitFormFrom(formOwner(target), target, true);
  };

  // `hidden` reflects the `hidden` attribute: `until-found` in any ASCII case
  // is that string, another value is true, and an absent attribute is false.
  getter(Element.prototype, 'hidden', function () {
    if (this === null || typeof this !== 'object') return undefined;
    var value = plainGet(this, 'hidden');
    if (value === null) return false;
    if (asciiLower(value) === 'until-found') return 'until-found';
    return true;
  });
  setter(Element.prototype, 'hidden', function (value) {
    if (this === null || typeof this !== 'object') return;
    if (typeof value === 'string') {
      if (asciiLower(value) === 'until-found') {
        this.setAttribute('hidden', 'until-found');
        return;
      }
      if (value === '') {
        this.removeAttribute('hidden');
        return;
      }
      this.setAttribute('hidden', '');
      return;
    }
    if (value) this.setAttribute('hidden', '');
    else this.removeAttribute('hidden');
  });

  getter(HTMLElement.prototype, 'disabled', function () {
    return plainHas(this, 'disabled');
  });
  setter(HTMLElement.prototype, 'disabled', function (value) {
    if (value) this.setAttribute('disabled', '');
    else this.removeAttribute('disabled');
  });

  // A parsed element keeps `Element.prototype` and not the prototype of its
  // interface, so these properties live there and check the tag, as `form`
  // does. An element a creator made inherits them through its interface, so
  // one install serves both kinds.
  getter(Element.prototype, 'checked', function () {
    if (this.localName !== 'input') return undefined;
    return checkedOf(this);
  });
  setter(Element.prototype, 'checked', function (value) {
    if (this.localName !== 'input') return;
    setChecked(this, value);
  });
  // `Option` builds an option element, as the HTML standard says, so a test
  // can fill a select before the validation API runs.
  function Option(text, value, defaultSelected, selected) {
    var document = globalThis.document;
    if (document === null || document === undefined) {
      throw new TypeError('Option needs a document');
    }
    var option = document.createElement('option');
    if (arguments.length > 0) {
      option.textContent = text === null || text === undefined ? '' : String(text);
    }
    if (arguments.length > 1) option.setAttribute('value', String(value));
    if (arguments.length > 2 && defaultSelected) option.setAttribute('selected', '');
    if (arguments.length > 3 && selected) option.setAttribute('selected', '');
    return option;
  }
  if (globalThis.HTMLOptionElement !== undefined) {
    Option.prototype = globalThis.HTMLOptionElement.prototype;
  }
  Object.defineProperty(Option, 'length', { value: 0, configurable: true });
  globalThis.Option = Option;

  var selectPrototype = PROTOTYPES.select;
  define(selectPrototype, 'add', function add(element, before) {
    if (this === null || typeof this !== 'object' || this.localName !== 'select') {
      throw new TypeError('Illegal invocation');
    }
    if (element === null || typeof element !== 'object') {
      throw new TypeError('The element is not a node');
    }
    addOptionToSelect(this, element, before);
  });
  define(selectPrototype, 'namedItem', function namedItem(name) {
    if (this === null || typeof this !== 'object' || this.localName !== 'select') {
      return null;
    }
    return optionsCollection(this).namedItem(name);
  });
  define(selectPrototype, 'item', function item(index) {
    if (this === null || typeof this !== 'object' || this.localName !== 'select') {
      return null;
    }
    return optionsCollection(this).item(index);
  });
  var previousRemove = Element.prototype.remove;
  define(Element.prototype, 'remove', function remove(index) {
    if (this !== null && typeof this === 'object' && this.localName === 'select' &&
        arguments.length > 0) {
      optionsCollection(this).remove(index);
      return;
    }
    if (typeof previousRemove === 'function') {
      previousRemove.apply(this, arguments);
      return;
    }
    var parent = this.parentNode;
    if (parent !== null && parent !== undefined &&
        typeof parent.removeChild === 'function') {
      parent.removeChild(this);
    }
  });

  getter(Element.prototype, 'type', function () {
    if (this.localName === 'input') return inputType(this);
    if (this.localName === 'button') return buttonTypeOf(this);
    if (this.localName === 'textarea') return 'textarea';
    if (this.localName === 'output') return 'output';
    if (this.localName === 'fieldset') return 'fieldset';
    if (this.localName === 'select') {
      return plainHas(this, 'multiple') ? 'select-multiple' : 'select-one';
    }
    return undefined;
  });
  setter(Element.prototype, 'type', function (value) {
    if (this.localName !== 'input' && this.localName !== 'button') return;
    if (this.localName === 'button') {
      this.setAttribute('type', String(value));
      return;
    }
    var before = inputType(this);
    var wasSelectable = NON_SELECTABLE[before] !== true;
    this.setAttribute('type', String(value));
    var after = inputType(this);
    if (before === after) return;
    if (after === 'file') {
      VALUES.delete(this);
      FILES.delete(this);
      SELECTIONS.delete(this);
    } else {
      if (before === 'file') {
        VALUES.delete(this);
        FILES.delete(this);
      } else if (VALUES.has(this)) {
        var nextValue = sanitizeInputValue(this, VALUES.get(this));
        if ((after === 'checkbox' || after === 'radio') && nextValue === '' &&
            plainGet(this, 'value') === null) {
          nextValue = 'on';
        }
        VALUES.set(this, nextValue);
      }
      if (selectionApplies(this)) {
        if (!wasSelectable) {
          SELECTIONS.set(this, { start: 0, end: 0, direction: 'none' });
        }
      } else {
        SELECTIONS.delete(this);
      }
    }
  });
  getter(Element.prototype, 'alpha', function () {
    if (this === null || typeof this !== 'object' || this.localName !== 'input') {
      return undefined;
    }
    return plainHas(this, 'alpha');
  });
  setter(Element.prototype, 'alpha', function (value) {
    if (this === null || typeof this !== 'object' || this.localName !== 'input') return;
    if (value) this.setAttribute('alpha', '');
    else this.removeAttribute('alpha');
  });
  getter(Element.prototype, 'colorSpace', function () {
    if (this === null || typeof this !== 'object' || this.localName !== 'input') {
      return undefined;
    }
    return colorSpaceOf(this);
  });
  setter(Element.prototype, 'colorSpace', function (value) {
    if (this === null || typeof this !== 'object' || this.localName !== 'input') return;
    this.setAttribute('colorspace', String(value));
  });
  // `disabled` belongs to several form controls. A parsed element keeps
  // `Element.prototype`, so the accessor also lives there, guarded by the tag.
  var DISABLEABLE = {
    button: true, fieldset: true, input: true, optgroup: true, option: true,
    select: true, textarea: true
  };
  function isCustomFormAssociated(element) {
    return typeof globalThis.__zipCustomElementFormAssociated === 'function' &&
      globalThis.__zipCustomElementFormAssociated(element) === true;
  }
  getter(Element.prototype, 'disabled', function () {
    if (this === null || typeof this !== 'object') return undefined;
    if (DISABLEABLE[this.localName] !== true && !isCustomFormAssociated(this)) return undefined;
    return plainHas(this, 'disabled');
  });
  setter(Element.prototype, 'disabled', function (value) {
    if (this === null || typeof this !== 'object') return;
    if (DISABLEABLE[this.localName] !== true && !isCustomFormAssociated(this)) return;
    if (value) this.setAttribute('disabled', '');
    else this.removeAttribute('disabled');
  });
  // `draggable` reads its keyword, then falls back to the element default:
  // an `img` and a link with `href` are draggable, other elements are not.
  getter(Element.prototype, 'draggable', function () {
    if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
      return undefined;
    }
    var value = plainGet(this, 'draggable');
    if (value !== null) {
      var lowered = asciiLower(value);
      if (lowered === 'true') return true;
      if (lowered === 'false') return false;
    }
    if (this.localName === 'img') return true;
    if (this.localName === 'a' && plainHas(this, 'href')) return true;
    return false;
  });
  setter(Element.prototype, 'draggable', function (value) {
    if (this === null || typeof this !== 'object' || this.nodeType !== 1) return;
    this.setAttribute('draggable', value ? 'true' : 'false');
  });
  getter(Element.prototype, 'open', function () {
    if (this.localName !== 'details') return undefined;
    return plainHas(this, 'open');
  });
  setter(Element.prototype, 'open', function (value) {
    if (this.localName !== 'details') return;
    if (value) this.setAttribute('open', '');
    else this.removeAttribute('open');
  });

