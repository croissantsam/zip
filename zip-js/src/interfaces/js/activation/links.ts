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

  function setHash(value: unknown) {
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
      var event = new ((globalThis.__zipEventClass || globalThis.Event) as unknown as new (type: string, init: { bubbles: boolean; cancelable: boolean }) => Event)('hashchange', {
        bubbles: false, cancelable: false
      });
      Object.defineProperty(event, 'oldURL', {value: oldURL, configurable: true});
      Object.defineProperty(event, 'newURL', {value: newURL, configurable: true});
      globalThis.dispatchEvent(event);
    }, 0);
  }

  // Sends one POST `PING` request for each URL of an anchor's `ping` list and
  // records a resource timing entry of type `ping` when the request settles.
  function sendPings(value: unknown) {
    if (typeof globalThis.fetch !== 'function') return;
    var urls = String(value).split(/[\t\n\f\r ]+/);
    for (var index = 0; index < urls.length; index += 1) {
      var raw = urls[index];
      if (raw === '') continue;
      var resolved = null;
      try {
        resolved = typeof URL === 'function' ? new URL(raw!, baseURL()).href : raw;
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
          globalThis.fetch(target!, {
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
  function followLink(element: El) {
    var linkElement = element;
    if (element.namespaceURI === 'http://www.w3.org/2000/svg' &&
        element.localName === 'use') {
      var anchor = useLinkAnchor(element);
      if (anchor === null) return;
      linkElement = anchor as unknown as El;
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
    var sourceElement: El | null = element;
    try {
      var root = (typeof element.getRootNode === 'function' ? element.getRootNode() : null) as unknown as El;
      if (root !== null && root !== undefined && root.host !== undefined &&
          root.host !== null) {
        sourceElement = root.host;
      }
    } catch (error) {}
    if ((globalThis.__zipOpaqueOrigin as unknown) === true || globalThis.origin === 'null' ||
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
    var userInitiated = (globalThis.__zipUserInitiatedClick as unknown) === true;
    if (targetName === '_blank') {
      if (typeof globalThis.open === 'function') {
        var relValue = '';
        if (typeof linkElement.getAttribute === 'function') {
          var relAttribute = linkElement.getAttribute('rel');
          if (relAttribute !== null) relValue = String(relAttribute);
        }
        (globalThis.open as unknown as (url?: string, targetName?: string, features?: string, rel?: string) => unknown)(target, '_blank', undefined, relValue);
      }
      return;
    }
    var navigationWindow: typeof globalThis | Window = globalThis;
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
          var name = typeof frame!.getAttribute === 'function'
            ? frame!.getAttribute('name') : null;
          if (name !== null && String(name) === targetName &&
              (frame as Element & { contentWindow?: unknown }).contentWindow !== null &&
              (frame as Element & { contentWindow?: unknown }).contentWindow !== undefined) {
            navigationWindow = (frame as Element & { contentWindow?: unknown }).contentWindow as Window;
            break;
          }
        }
      }
    }
    if (navigationWindow !== globalThis &&
        typeof (navigationWindow as unknown as { __zipNavigationNavigate?: (...args: unknown[]) => unknown }).__zipNavigationNavigate === 'function') {
      (navigationWindow as unknown as { __zipNavigationNavigate: (...args: unknown[]) => unknown }).__zipNavigationNavigate(target, {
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

  function isCommandButton(element: El) {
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

  function commandTarget(element: El) {
    if (typeof element.getAttribute !== 'function') return null;
    var id = element.getAttribute('commandfor');
    if (id === null || id === undefined || id === '') return null;
    var root = (typeof element.getRootNode === 'function' ? element.getRootNode() : null) as unknown as El;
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

  function performCommand(button: El) {
    var name = button.getAttribute('command');
    if (name === null || name === undefined) return;
    name = asciiLower(String(name).trim());
    var target = commandTarget(button) as unknown as El | null;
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
    if (name === 'show-popover' && typeof target['showPopover'] === 'function') {
      target['showPopover']();
    } else if (name === 'hide-popover' && typeof target['hidePopover'] === 'function') {
      target['hidePopover']();
    } else if (name === 'toggle-popover' && typeof target['togglePopover'] === 'function') {
      target['togglePopover']();
    }
    if (name === 'toggle' && target.localName === 'details') {
      DETAILS_TOGGLE_SOURCE.set(target, button);
      toggleDetails(target);
    }
  }

