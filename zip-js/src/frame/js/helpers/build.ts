import { windowState } from '../../../shared/window-state';
import { popupWindowRecord } from '../../../shared/window-management';
import { installFrameViewport } from './viewport';
import { checkFrameAncestors, frameAncestorUrls } from './frame-ancestors';
import { enforcedCspHasFrameAncestors, xFrameOptionsBlocked } from './x-frame-options';
import { serviceWorkerFrameResource } from './service-worker';
import { frameStorageAccess } from './storage-access';
import { host as zipHost } from 'zip:host';
import { requiredCspEnforced } from './csp-directive';
import { combineRequiredCsp, originOfUrl, validRequiredCsp } from './csp-host';
import { runScripts } from './frames';
import { parseLocation, recordFrameHistory } from './history';
import { textOf } from './lifecycle';
import { installLocation, timerFor } from './location';
import { primeFrames } from './refresh';
import { DOCUMENTS, FRAMES_OF, ROOTS, SUBMISSIONS, TIMERS, WINDOWS, plainGet } from './state';
import type {
  FrameDocument,
  FrameElement,
  FrameResource,
  FrameWindow,
  ParsedDocument,
} from './types';
import {
  frameRequestPolicy,
  javascriptUrlAllowed,
  referrerPageUrl,
  upgradesInsecureRequests,
} from './url-policy';

// Parses the source into a document of the session store and opens the realm
// of the frame over it. A frame owns one realm per document, as a browser
// gives one realm per window, so its scripts, its globals and its node
// wrappers belong to the frame and not to the page.
export function buildFrame(frame: FrameElement, source: string): FrameDocument | boolean | null {
  var url = source.slice(0, 4) === 'src:' ? source.slice(4) : '';
  var isSrcdoc = source.slice(0, 7) === 'srcdoc:';
  var isJavascript = source.slice(0, 4) === 'src:' && /^javascript:/i.test(url);
  var path = url.split('?')[0]!.split('#')[0]!;
  var loadUrl = url;
  if (url !== '' && url !== 'about:blank' && !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(url)) {
    var embedding = globalThis.document && globalThis.document.baseURI;
    if (typeof embedding === 'string' && embedding !== '') {
      try {
        loadUrl = new globalThis.URL(url, embedding).href;
      } catch (error) {}
    }
  }
  var pageUrl = referrerPageUrl();
  var access = frameStorageAccess(frame, url, pageUrl);
  // An empty popup window inherits the origin of the page that opened it, so a
  // navigation from the popup has that page as its client.
  if (pageUrl === '' || pageUrl === 'about:blank' || pageUrl === 'about:srcdoc') {
    var inheritingOpener = frame.__zipPopupOpener as
      | { location?: { href?: unknown } }
      | null
      | undefined;
    if (inheritingOpener !== null && inheritingOpener !== undefined) {
      var openerHref = inheritingOpener.location && inheritingOpener.location.href;
      if (
        typeof openerHref === 'string' &&
        openerHref !== '' &&
        openerHref !== 'about:blank' &&
        openerHref !== 'about:srcdoc'
      ) {
        pageUrl = openerHref;
      }
    }
  }
  try {
    if (
      typeof frame.__zipNavigationReferrerUrl === 'string' &&
      frame.__zipNavigationReferrerUrl !== ''
    ) {
      if (
        frame.__zipNavigationReferrerUrl !== 'about:blank' &&
        frame.__zipNavigationReferrerUrl !== 'about:srcdoc'
      ) {
        pageUrl = frame.__zipNavigationReferrerUrl;
      }
      delete frame.__zipNavigationReferrerUrl;
    }
  } catch (error) {}
  var frameSandbox = plainGet(frame, 'sandbox');
  if (frameSandbox !== null) {
    var sandboxTokens = String(frameSandbox)
      .toLowerCase()
      .split(/[\t\n\f\r ]+/);
    if (sandboxTokens.indexOf('allow-same-origin') === -1) pageUrl = '';
  }
  var originalLoadUrl = loadUrl;
  var frameMixedBlocked = false;
  var popupNavigation = frame.__zipPopupOpener !== undefined && frame.__zipPopupOpener !== null;
  if (
    !popupNavigation &&
    typeof zipHost.__zipMixedContentURL === 'function' &&
    loadUrl !== '' &&
    loadUrl !== 'about:blank'
  ) {
    var mixedFrameUrl = zipHost.__zipMixedContentURL(
      loadUrl,
      'frame',
      frame.ownerDocument || globalThis.document,
    );
    if (mixedFrameUrl === null) {
      frameMixedBlocked = true;
    } else {
      loadUrl = mixedFrameUrl as string;
    }
  } else if (
    !popupNavigation &&
    /^http:\/\//i.test(loadUrl) &&
    upgradesInsecureRequests(globalThis.document)
  ) {
    loadUrl = 'https://' + loadUrl.slice(7);
  }
  var requestPolicy = frameRequestPolicy(frame);
  var referrer = '';
  if (
    loadUrl !== '' &&
    loadUrl !== 'about:blank' &&
    pageUrl !== '' &&
    typeof zipHost.__zipReferrerFor === 'function'
  ) {
    referrer = String(zipHost.__zipReferrerFor(pageUrl, requestPolicy, loadUrl));
  }
  var submission = SUBMISSIONS.get(frame);
  SUBMISSIONS.delete(frame);
  var parentCspDocument = (frame.ownerDocument || globalThis.document) as FrameDocument;
  var parentRequiredCsp = '';
  if (
    parentCspDocument !== null &&
    parentCspDocument !== undefined &&
    typeof parentCspDocument.__zipRequiredCSP === 'string'
  ) {
    parentRequiredCsp = parentCspDocument.__zipRequiredCSP;
  }
  var ownRequiredCsp = '';
  try {
    var ownAttr = typeof frame.getAttribute === 'function' ? frame.getAttribute('csp') : null;
    if (ownAttr !== null && ownAttr !== undefined) {
      ownRequiredCsp = validRequiredCsp(String(ownAttr));
    }
  } catch (error) {
    ownRequiredCsp = '';
  }
  var requiredCsp = combineRequiredCsp(parentRequiredCsp, ownRequiredCsp);
  var frameCspBlocked = false;
  var frameDirective =
    frame.localName === 'object' || frame.localName === 'embed' ? 'object-src' : 'frame-src';
  if (
    source.slice(0, 4) === 'src:' &&
    url !== '' &&
    url !== 'about:blank' &&
    !isJavascript &&
    typeof zipHost.__zipCSPAllowFetch === 'function' &&
    parentCspDocument !== null &&
    parentCspDocument !== undefined
  ) {
    var blockedOriginal =
      zipHost.__zipCSPAllowFetch(parentCspDocument, frameDirective, originalLoadUrl, {
        effective: frameDirective,
        element: frame,
      }) === false;
    if (originalLoadUrl !== loadUrl) {
      frameCspBlocked =
        zipHost.__zipCSPAllowFetch(parentCspDocument, frameDirective, loadUrl, {
          effective: frameDirective,
          element: frame,
          blockedURI: originalLoadUrl,
        }) === false;
    } else {
      frameCspBlocked = blockedOriginal;
    }
    if (frameCspBlocked) {
      try {
        frame.__zipCspBlocked = true;
      } catch (error) {}
    }
  }
  if (frameMixedBlocked) {
    frameCspBlocked = true;
    try {
      frame.__zipMixedBlocked = true;
    } catch (error) {}
  }
  if (
    !frameCspBlocked &&
    !isJavascript &&
    !isSrcdoc &&
    (frame.localName === 'object' || frame.localName === 'embed') &&
    (url === '' || url === 'about:blank') &&
    typeof zipHost.__zipCSPAllowFetch === 'function' &&
    parentCspDocument !== null &&
    parentCspDocument !== undefined &&
    zipHost.__zipCSPAllowFetch(parentCspDocument, 'object-src', url, {
      effective: 'object-src',
      element: frame,
    }) === false
  ) {
    frameCspBlocked = true;
    try {
      frame.__zipCspBlocked = true;
    } catch (error) {}
  }
  // A popup window is held by a hidden `iframe`, but its request is a
  // top-level navigation of a document.
  var popupFrame =
    (frame as unknown as { __zipPopup?: boolean }).__zipPopup === true ||
    ((frame as unknown as { __zipPopupOpener?: unknown }).__zipPopupOpener !== undefined &&
      (frame as unknown as { __zipPopupOpener?: unknown }).__zipPopupOpener !== null);
  var frameDestination = popupFrame ? 'document' : frame.localName;
  var swIntercepted: FrameResource | null = null;
  if (
    !frameCspBlocked &&
    source.slice(0, 4) === 'src:' &&
    url !== '' &&
    url !== 'about:blank' &&
    (submission === undefined || submission === null)
  ) {
    swIntercepted = serviceWorkerFrameResource(loadUrl);
  }
  var content =
    swIntercepted !== null
      ? swIntercepted
      : !frameCspBlocked &&
          typeof zipHost.__zipLoadFrameResource === 'function' &&
          source.slice(0, 4) === 'src:' &&
          url !== '' &&
          url !== 'about:blank'
        ? submission !== undefined && submission !== null
          ? (zipHost.__zipLoadFrameResource(
              loadUrl,
              pageUrl,
              requestPolicy,
              'POST',
              submission.contentType,
              submission.body,
              requiredCsp,
              frameDestination,
              windowState(globalThis)['userActivationActive'] === true,
              access[0],
              access[1],
              access[2],
            ) as FrameResource)
          : (zipHost.__zipLoadFrameResource(
              loadUrl,
              pageUrl,
              requestPolicy,
              undefined,
              undefined,
              undefined,
              requiredCsp,
              frameDestination,
              windowState(globalThis)['userActivationActive'] === true,
              access[0],
              access[1],
              access[2],
            ) as FrameResource)
        : null;
  var text;
  var finalUrl = '';
  var responseType = null;
  var responseCharset: string | null = null;
  var responsePolicy = null;
  var responseRefresh = null;
  var responseCsp = null;
  var responseCspReportOnly = null;
  var responseXfo: string[] = [];
  var responseAllowCspFrom = null;
  var responseReportingEndpoints = null;
  var responseReportTo = null;
  var responsePermissionsPolicy = null;
  var frameAncestorsBlocked = false;
  if (
    source.slice(0, 4) === 'src:' &&
    /^blob:/i.test(url) &&
    typeof zipHost.__zipObjectUrl === 'function' &&
    typeof Blob !== 'undefined' &&
    typeof (Blob as unknown as { __bytes?: unknown }).__bytes === 'function'
  ) {
    var blob = zipHost.__zipObjectUrl(url) as { type?: unknown } | null | undefined;
    if (blob === undefined || blob === null) {
      return false;
    }
    var bytes = (Blob as unknown as { __bytes: (value: unknown) => unknown }).__bytes(blob);
    text = new globalThis.TextDecoder('utf-8').decode(bytes as AllowSharedBufferSource);
    finalUrl = url;
    responseType = typeof blob.type === 'string' && blob.type !== '' ? blob.type : 'text/html';
  } else if (frameCspBlocked) {
    text = '';
    responseType = 'text/html';
    finalUrl = url;
  } else if (content !== null && content !== undefined) {
    if (content.text === null || content.text === undefined) {
      return false;
    }
    text = String(content.text);
    finalUrl = typeof content.url === 'string' ? content.url : '';
    if (typeof content.referrerPolicy === 'string' && content.referrerPolicy !== '') {
      responsePolicy = content.referrerPolicy;
    }
    if (typeof content.refresh === 'string' && content.refresh !== '') {
      responseRefresh = content.refresh;
    }
    if (typeof content.contentSecurityPolicy === 'string' && content.contentSecurityPolicy !== '') {
      responseCsp = content.contentSecurityPolicy;
    }
    if (
      typeof content.contentSecurityPolicyReportOnly === 'string' &&
      content.contentSecurityPolicyReportOnly !== ''
    ) {
      responseCspReportOnly = content.contentSecurityPolicyReportOnly;
    }
    if (typeof content.xFrameOptions === 'string' && content.xFrameOptions !== '') {
      responseXfo = content.xFrameOptions.split('\n');
    }
    if (typeof content.allowCspFrom === 'string' && content.allowCspFrom !== '') {
      responseAllowCspFrom = content.allowCspFrom;
    }
    if (typeof content.reportingEndpoints === 'string' && content.reportingEndpoints !== '') {
      responseReportingEndpoints = content.reportingEndpoints;
    }
    if (typeof content.reportTo === 'string' && content.reportTo !== '') {
      responseReportTo = content.reportTo;
    }
    if (
      typeof (content as Record<string, unknown>)['permissionsPolicy'] === 'string' &&
      (content as Record<string, unknown>)['permissionsPolicy'] !== ''
    ) {
      responsePermissionsPolicy = (content as Record<string, unknown>)[
        'permissionsPolicy'
      ] as string;
    }
    if (typeof content.contentType === 'string') {
      responseCharset =
        typeof zipHost.__zipMimeCharset === 'function'
          ? (zipHost.__zipMimeCharset(content.contentType) as string | null)
          : null;
      responseType = content.contentType.split(';')[0]!.trim().toLowerCase();
    }
    var redirectDirective =
      submission !== undefined && submission !== null ? 'form-action' : frameDirective;
    if (
      finalUrl !== '' &&
      finalUrl !== loadUrl &&
      parentCspDocument !== null &&
      parentCspDocument !== undefined &&
      typeof zipHost.__zipCSPAllowFetch === 'function' &&
      zipHost.__zipCSPAllowFetch(parentCspDocument, redirectDirective, finalUrl, {
        effective: redirectDirective,
        element: frame,
        blockedURI: loadUrl,
      }) === false
    ) {
      frameCspBlocked = true;
      try {
        frame.__zipCspBlocked = true;
      } catch (error) {}
    }
  } else if (source.slice(0, 4) === 'src:' && /^javascript:/i.test(url)) {
    // A `javascript:` URL replaces the frame document with the text of its
    // result, parsed as HTML in the realm of the page. The URL parser first
    // removes line breaks and encodes the characters that a URL carries.
    var code = url.slice(11);
    try {
      var hereHref = globalThis.location && globalThis.location.href;
      var parsedJavascript = new globalThis.URL(url, hereHref || undefined);
      if (parsedJavascript.protocol === 'javascript:') {
        code = parsedJavascript.href.slice('javascript:'.length);
      }
    } catch (error) {}
    try {
      code = decodeURIComponent(code);
    } catch (error) {}
    var value = '';
    var javascriptOwner = frame.ownerDocument || globalThis.document;
    if (javascriptUrlAllowed(javascriptOwner, frame, url)) {
      try {
        var trusted = windowState(globalThis)['evalTrusted'] as unknown;
        if (typeof trusted === 'function') {
          value = String((trusted as (text: string) => unknown)(code));
        } else {
          value = String((0, eval)(code));
        }
      } catch (error) {}
    } else {
      frame.__zipJavascriptBlocked = true;
    }
    text = value;
    responseType = 'text/html';
  } else {
    text = textOf(source);
    if (text === null) {
      return false;
    }
  }
  if (
    !frameCspBlocked &&
    requiredCsp !== '' &&
    ((content !== null && content !== undefined) ||
      (source.slice(0, 4) === 'src:' && /^blob:/i.test(url)))
  ) {
    var enforcementTexts = [];
    if (responseCsp !== null) {
      var rawPolicies = responseCsp.split('\n');
      for (var rawIndex = 0; rawIndex < rawPolicies.length; rawIndex++) {
        if (rawPolicies[rawIndex]!.trim() !== '') {
          enforcementTexts.push(rawPolicies[rawIndex]!);
        }
      }
    }
    var enforcementDecision = requiredCspEnforced(
      requiredCsp,
      enforcementTexts,
      originOfUrl(finalUrl || loadUrl),
      finalUrl || loadUrl,
      responseAllowCspFrom,
    );
    if (!enforcementDecision.allowed) {
      frameCspBlocked = true;
      try {
        frame.__zipCspBlocked = true;
        frame.__zipCspOpaqueBlocked = true;
      } catch (error) {}
    } else if (enforcementDecision.applyRequired) {
      responseCsp =
        responseCsp === null || responseCsp === '' ? requiredCsp : responseCsp + '\n' + requiredCsp;
    }
  }
  if (frameCspBlocked) {
    text = '';
    responseType = 'text/html';
    finalUrl = url;
    responseCsp = null;
    responseCspReportOnly = null;
    responseXfo = [];
    responseRefresh = null;
  }
  frameAncestorsBlocked = checkFrameAncestors(
    frame,
    responseCsp,
    responseCspReportOnly,
    finalUrl,
    loadUrl,
    responseReportingEndpoints,
    responseReportTo,
  );
  if (frameAncestorsBlocked) {
    return false;
  }
  // X-Frame-Options applies to a document in a frame, and an enforced CSP
  // `frame-ancestors` directive overrides it.
  if (
    !popupFrame &&
    !frameCspBlocked &&
    responseXfo.length > 0 &&
    !enforcedCspHasFrameAncestors(responseCsp) &&
    xFrameOptionsBlocked(responseXfo, finalUrl || loadUrl, frameAncestorUrls(frame))
  ) {
    return false;
  }
  var parsed: ParsedDocument | null = null;
  // A text/plain resource is a text document: its markup is text, not
  // elements. The text is escaped so the HTML parser builds one text node.
  if (responseType === 'text/plain') {
    var escaped = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    parsed = zipHost.__zipParseHTML(
      '<!doctype html><meta charset=utf-8><body>' + escaped + '</body>',
    ) as ParsedDocument | null;
  }
  // An XML, SVG or XHTML resource is parsed as XML, like a browser does; a
  // source that the XML parser rejects falls back to HTML, which gives the
  // document a `body` that a test can still walk.
  var xmlType = responseType !== null && /(^|\/)([a-z0-9.+-]*\+)?xml$/.test(responseType as string);
  var wantsXml = xmlType || /\.(xml|svg|xhtml)$/i.test(path);
  if (parsed === null && wantsXml) {
    parsed = zipHost.__zipParseXML(text) as ParsedDocument | null;
    if (
      (parsed === null || parsed === undefined) &&
      typeof zipHost.__zipParseXMLError === 'function'
    ) {
      parsed = zipHost.__zipParseXMLError() as ParsedDocument | null;
    }
  }
  if (parsed === null || parsed === undefined) {
    parsed = zipHost.__zipParseHTML(text) as ParsedDocument | null;
  }
  if (parsed === null || parsed === undefined) {
    return false;
  }
  // The realm of the frame opens first, so the one wrapper of its document is
  // built in that realm. The page and the frame then read the same object,
  // and it carries the prototypes of the frame, as a browser gives one
  // wrapper per node whichever window reads it.
  var window_ = zipHost.__zipOpenFrameRealm(parsed.__node) as FrameWindow | null | undefined;
  if (window_ !== undefined && window_ !== null) {
    // The storage event broadcast walks the child windows of a document
    // without a DOM scan on every mutation.
    try {
      var parentState = windowState(globalThis);
      var childWindows = parentState['storageChildWindows'];
      if (!Array.isArray(childWindows)) {
        childWindows = [];
        parentState['storageChildWindows'] = childWindows;
      }
      var previousWindow = (frame as unknown as { __zipStorageWindow?: unknown })
        .__zipStorageWindow;
      if (previousWindow !== undefined && previousWindow !== null) {
        var previousIndex = (childWindows as unknown[]).indexOf(previousWindow);
        if (previousIndex >= 0) (childWindows as unknown[]).splice(previousIndex, 1);
      }
      (frame as unknown as { __zipStorageWindow?: unknown }).__zipStorageWindow = window_;
      (childWindows as unknown[]).push(window_);
    } catch (error) {}
  }
  if (window_ === undefined || window_ === null) {
    return false;
  }
  var firstBuild = frame.__zipBuiltOnce !== true;
  try {
    frame.__zipBuiltOnce = true;
  } catch (error) {}
  if (firstBuild && !isSrcdoc && (url === '' || url === 'about:blank')) {
    windowState(window_)['initialAboutBlank'] = true;
  }
  if (responseType !== null && responseType !== 'application/xml') {
    window_.document.__zipContentType = responseType;
  }
  if (responseCharset !== null) {
    window_.document.__zipCharset = responseCharset;
  }
  var sandbox = plainGet(frame, 'sandbox');
  if (sandbox !== null) {
    var sandboxTokens = String(sandbox)
      .toLowerCase()
      .split(/[\t\n\f\r ]+/);
    if (sandboxTokens.indexOf('allow-same-origin') === -1) {
      windowState(window_)['opaqueOrigin'] = true;
    }
  }
  if (frame.__zipCspOpaqueBlocked === true) {
    windowState(window_)['opaqueOrigin'] = true;
    window_.__zipCspOpaqueBlocked = true;
  }
  var popupFrame =
    frame.__zipPopup === true ||
    (frame.__zipPopupOpener !== undefined && frame.__zipPopupOpener !== null);
  // A popup is a top-level browsing context, so its top-level site is its own
  // and not the site of the page that opened it.
  if (popupFrame) windowState(window_)['topLevelContext'] = true;
  if (popupFrame) {
    // The window record of a popup comes from its features, the opener's
    // window-management permission and the opener's permissions policy.
    var popupFeatureText = (frame as unknown as { __zipPopupFeatures?: unknown })
      .__zipPopupFeatures;
    windowState(window_)['windowRecord'] = popupWindowRecord(
      frame.__zipPopupOpener,
      typeof popupFeatureText === 'string' ? popupFeatureText : '',
    );
  }
  // A frame realm that the harness drives opens its popups as child frames;
  // the page realm provides the hook and a real host leaves it absent.
  var pageOpenPopup = windowState(globalThis)['openPopupWindow'];
  if (typeof pageOpenPopup === 'function') {
    windowState(window_)['openPopupWindow'] = pageOpenPopup;
  }
  Object.defineProperty(window_, 'parent', {
    value: popupFrame ? window_ : globalThis,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(window_, 'top', {
    value: popupFrame ? window_ : globalThis.top || globalThis,
    writable: true,
    configurable: true,
  });
  window_.frameElement = frame;
  // A fenced frame starts its own activation tree; an ordinary frame shares
  // the tree of the document that embeds it.
  if (frame.localName === 'fencedframe') {
    windowState(window_)['activationTree'] = {
      isActive: false,
      hasBeenActive: false,
    };
  } else {
    var parentActivation = windowState(globalThis)['activationTree'] as
      | { isActive?: boolean; hasBeenActive?: boolean }
      | undefined;
    if (parentActivation === undefined || parentActivation === null) {
      parentActivation = { isActive: false, hasBeenActive: false };
      windowState(globalThis)['activationTree'] = parentActivation;
    }
    windowState(window_)['activationTree'] = parentActivation;
  }
  installFrameViewport(frame, window_);
  for (var index = 0; index < TIMERS.length; index++) {
    var name = TIMERS[index]!;
    if (
      typeof (globalThis as unknown as Record<string, unknown>)[name] === 'function' &&
      typeof (window_ as unknown as Record<string, unknown>)[name] !== 'function'
    ) {
      (window_ as unknown as Record<string, unknown>)[name] = timerFor(name, window_);
    }
  }
  if (typeof window_.requestAnimationFrame !== 'function') {
    window_.requestAnimationFrame = function (
      callback: (this: FrameWindow, time: number) => unknown,
    ) {
      var frameWindow = window_ as FrameWindow;
      var run = function (time: number) {
        try {
          if (typeof zipHost.__zipProcessAutofocus === 'function') {
            zipHost.__zipProcessAutofocus(frameWindow.document);
          }
        } catch (error) {}
        if (typeof callback === 'function') callback.call(frameWindow, time);
      };
      if (typeof globalThis.requestAnimationFrame === 'function') {
        return globalThis.requestAnimationFrame(run);
      }
      if (typeof setTimeout === 'function') {
        return setTimeout(function () {
          run(Date.now());
        }, 0);
      }
      run(Date.now());
      return 0;
    };
    window_.cancelAnimationFrame = function (id: unknown) {
      if (typeof globalThis.cancelAnimationFrame === 'function') {
        globalThis.cancelAnimationFrame(id as number);
      }
    };
  }
  // A frame document has a URL of its own, and the cookie jar reads that
  // path, not the path of the page that holds the frame.
  if (url !== '' && !isJavascript) {
    try {
      var here = globalThis.location && globalThis.location.href;
      var target = finalUrl !== '' ? finalUrl : url;
      var hashAt = url.indexOf('#');
      var resolved =
        typeof here === 'string' && here !== ''
          ? new globalThis.URL(target, here)
          : new globalThis.URL(target);
      if (resolved.hash === '' && hashAt >= 0) {
        resolved.hash = url.slice(hashAt);
      }
      windowState(window_)['realmDocumentUrl'] = resolved.href;
      // A frame window reads the address of its own document, so a form
      // submission that navigates the frame shows its query there.
      installLocation(window_, frame, resolved, resolved.href);
    } catch (error) {}
  } else if (isSrcdoc) {
    windowState(window_)['realmDocumentUrl'] = 'about:srcdoc';
    installLocation(window_, frame, parseLocation('about:srcdoc', 'about:srcdoc'), 'about:srcdoc');
    // A srcdoc document inherits the origin of the page that holds it.
    if (windowState(window_)['opaqueOrigin'] !== true) {
      try {
        var srcdocBase = pageUrl !== '' ? pageUrl : String(globalThis.location.href);
        var srcdocOrigin = new globalThis.URL(srcdocBase).origin;
        if (srcdocOrigin !== 'null') window_.origin = srcdocOrigin;
      } catch (error) {}
    }
  } else {
    if (isJavascript) windowState(window_)['initialJavascriptUrl'] = true;
    // A frame with no source has the initial empty document, whose address
    // is `about:blank`, not the address of the page that holds it. The
    // window of the empty frame keeps the location of its page, because a
    // case that waits for a load skips `about:blank` and would never see the
    // load of its form submission.
    windowState(window_)['realmDocumentUrl'] = 'about:blank';
    var pageHref = globalThis.location && globalThis.location.href;
    if (frame.__zipPopup === true) {
      installLocation(window_, frame, parseLocation('about:blank', 'about:blank'), 'about:blank');
    } else if (typeof pageHref === 'string' && pageHref !== '') {
      installLocation(window_, frame, parseLocation(pageHref, pageHref), pageHref);
    } else {
      installLocation(window_, frame, parseLocation('about:blank', 'about:blank'), 'about:blank');
    }
  }
  var document_ = window_.document;
  var locationWindow = window_ as unknown as FrameWindow;
  try {
    Object.defineProperty(document_, 'location', {
      get: function () {
        return locationWindow.location;
      },
      set: function (value: unknown) {
        locationWindow.location = value as unknown as Location;
      },
      enumerable: false,
      configurable: true,
    });
  } catch (error) {}
  if (typeof text === 'string') {
    document_.__zipSourceHTML = text;
  }
  if (responsePermissionsPolicy !== null) {
    (document_ as unknown as Record<string, unknown>)['__zipPermissionsPolicy'] =
      responsePermissionsPolicy;
  } else if (frameCspBlocked) {
    (document_ as unknown as Record<string, unknown>)['__zipPermissionsPolicy'] = '';
  }
  if (url !== '' && url !== 'about:blank' && !isJavascript && source.slice(0, 4) === 'src:') {
    document_.__zipReferrerPolicy = responsePolicy === null ? '' : responsePolicy;
  } else {
    var parentDocument = (frame.ownerDocument || globalThis.document) as FrameDocument;
    var inheritedPolicy =
      parentDocument && typeof parentDocument.__zipReferrerPolicy === 'string'
        ? parentDocument.__zipReferrerPolicy
        : '';
    var entryPolicy = null;
    try {
      if (frame.__zipNavigationEntryPolicy !== undefined) {
        entryPolicy = String(frame.__zipNavigationEntryPolicy);
        delete frame.__zipNavigationEntryPolicy;
      }
    } catch (error) {}
    var popupPolicy =
      frame.__zipPopup === true &&
      typeof frame.__zipPopupPolicy === 'string' &&
      frame.__zipPopupPolicy !== ''
        ? frame.__zipPopupPolicy
        : null;
    document_.__zipReferrerPolicy =
      popupPolicy !== null ? popupPolicy : entryPolicy !== null ? entryPolicy : inheritedPolicy;
  }
  document_.__zipEntryReferrerPolicy = document_.__zipReferrerPolicy;
  if (typeof windowState(window_)['navigationReset'] === 'function') {
    (windowState(window_)['navigationReset'] as (...args: unknown[]) => unknown)(1);
  }
  if (typeof windowState(window_)['historyReset'] === 'function') {
    (windowState(window_)['historyReset'] as (...args: unknown[]) => unknown)(1);
  }
  var transfer = frame.__zipNavigationTransfer as
    | { mode?: string; targetIndex?: unknown }
    | null
    | undefined;
  var performanceType = 'navigate';
  if (transfer !== undefined && transfer !== null) {
    if (transfer.mode === 'reload') performanceType = 'reload';
    else if (transfer.mode === 'traverse') performanceType = 'back_forward';
  }
  if (typeof window_.performance !== 'object' || window_.performance === null) {
    Object.defineProperty(window_, 'performance', {
      value: {
        now: function () {
          return Date.now();
        },
        mark: function () {},
        measure: function () {},
        getEntries: function () {
          return [];
        },
        getEntriesByName: function () {
          return [];
        },
        getEntriesByType: function (type: unknown) {
          if (type === 'navigation') {
            return [
              {
                name: (windowState(window_)['realmDocumentUrl'] as string) || '',
                entryType: 'navigation',
                type: performanceType,
              },
            ];
          }
          return [];
        },
      },
      writable: true,
      configurable: true,
    });
  }
  if (
    transfer !== undefined &&
    transfer !== null &&
    typeof windowState(window_)['navigationImport'] === 'function'
  ) {
    var importUrl = finalUrl !== '' ? finalUrl : url;
    if (importUrl === '')
      importUrl = (windowState(window_)['realmDocumentUrl'] as string) || 'about:blank';
    (windowState(window_)['navigationImport'] as (...args: unknown[]) => unknown)(
      transfer,
      importUrl,
      transfer.mode || 'push',
      transfer.targetIndex,
    );
    try {
      delete frame.__zipNavigationTransfer;
    } catch (error) {}
  }
  // A document that a browsing context loads accepts declarative shadow roots
  // in its parser, and in `document.write` of later markup.
  document_.__zipAllowDeclarativeShadowRoots = true;
  document_.__zipRequiredCSP = requiredCsp;
  // An empty frame document and a `srcdoc` document inherit the base URL of
  // the page that holds them; their own URL is `about:blank`.
  if (url === '' || url === 'about:blank' || isSrcdoc || isJavascript) {
    var embeddingBase = globalThis.document && globalThis.document.baseURI;
    if (typeof embeddingBase === 'string') {
      document_.__zipBaseURL = embeddingBase;
      document_.__zipFallbackBaseURL = embeddingBase;
    }
  }
  // `document.referrer` is the referrer computed for the request that loaded
  // this document, with the policy of the loading document and the override
  // of the element that started the load. A frame that answers with its own
  // `Referrer-Policy` field uses it; an empty or `srcdoc` frame inherits the
  // policy of the document that holds it.
  if (url === '' || url === 'about:blank') {
    // An initial empty document and a `srcdoc` document take the address of
    // the document that embeds them as their referrer, unredacted, as the
    // standard says for a local scheme. A popup whose opener has already
    // navigated to `about:` has no URL to inherit.
    referrer = referrerPageUrl();
    if (frame.__zipPopup === true && referrer.indexOf('about:') === 0) {
      referrer = '';
    }
    if (frame.__zipPopup === true && typeof frame.__zipPopupReferrer === 'string') {
      referrer = frame.__zipPopupReferrer;
    }
  } else if (
    content !== null &&
    content !== undefined &&
    pageUrl !== '' &&
    typeof zipHost.__zipReferrerFor === 'function'
  ) {
    // Each hop of a redirect chain strips the referrer of the hop before,
    // as the network layer does, so `document.referrer` and the sent
    // `Referer` field agree.
    var hopList =
      typeof content.urlList === 'string' && content.urlList !== ''
        ? content.urlList.split('\n')
        : [finalUrl !== '' ? finalUrl : loadUrl];
    var currentReferrer = pageUrl;
    for (var hopIndex = 0; hopIndex < hopList.length; hopIndex++) {
      if (hopList[hopIndex] === '') continue;
      currentReferrer = String(
        zipHost.__zipReferrerFor(currentReferrer, requestPolicy, hopList[hopIndex]) || '',
      );
      if (currentReferrer === '') break;
    }
    referrer = currentReferrer;
  }
  document_.__zipReferrer = typeof referrer === 'string' ? referrer : '';
  if (responseReportingEndpoints !== null) {
    document_.__zipReportingEndpoints = responseReportingEndpoints;
  }
  if (responseReportTo !== null) {
    document_.__zipReportTo = responseReportTo;
  }
  var secureParentDoc = frame.ownerDocument || globalThis.document;
  var secureInherit =
    isSrcdoc ||
    url === '' ||
    url === 'about:blank' ||
    /^blob:/i.test(url) ||
    /^data:/i.test(url) ||
    isJavascript;
  if (typeof windowState(window_)['secureContextFromUrl'] === 'function') {
    if (secureInherit) {
      document_.__zipSecureContext =
        typeof windowState(window_)['secureContextOf'] === 'function'
          ? (windowState(window_)['secureContextOf'] as (...args: unknown[]) => unknown)(
              secureParentDoc,
            ) === true
          : true;
    } else {
      // A secure URL is not enough: every ancestor must be a secure context
      // too (an HTTPS iframe in an HTTP page is not a secure context).
      var ownSecure =
        (windowState(window_)['secureContextFromUrl'] as (...args: unknown[]) => unknown)(
          finalUrl !== '' ? finalUrl : url,
        ) === true;
      var ancestorsSecure = true;
      if (ownSecure && typeof windowState(window_)['secureContextOf'] === 'function') {
        ancestorsSecure =
          (windowState(window_)['secureContextOf'] as (...args: unknown[]) => unknown)(
            secureParentDoc,
          ) === true;
      }
      document_.__zipSecureContext = ownSecure && ancestorsSecure;
    }
  }
  if (typeof windowState(window_)['cspAddPolicy'] === 'function') {
    var policyParent = frame.ownerDocument || globalThis.document;
    var inherit =
      isSrcdoc ||
      url === '' ||
      url === 'about:blank' ||
      /^blob:/i.test(url) ||
      /^data:/i.test(url) ||
      isJavascript;
    if (inherit && typeof window_.__zipCSPInherit === 'function') {
      window_.__zipCSPInherit(policyParent, document_);
    }
    if (responseCsp !== null) {
      var enforceList = responseCsp.split('\n');
      for (var cspIndex = 0; cspIndex < enforceList.length; cspIndex++) {
        if (enforceList[cspIndex] !== '') {
          (windowState(window_)['cspAddPolicy'] as (...args: unknown[]) => unknown)(
            document_,
            enforceList[cspIndex],
            'enforce',
            'header',
          );
        }
      }
    }
    if (responseCspReportOnly !== null) {
      var reportList = responseCspReportOnly.split('\n');
      for (var reportIndex = 0; reportIndex < reportList.length; reportIndex++) {
        if (reportList[reportIndex] !== '') {
          (windowState(window_)['cspAddPolicy'] as (...args: unknown[]) => unknown)(
            document_,
            reportList[reportIndex],
            'report-only',
            'header',
          );
        }
      }
    }
  }
  if (typeof zipHost.__zipProcessDocumentMetas === 'function') {
    zipHost.__zipProcessDocumentMetas(document_);
  }
  document_.__zipEntryReferrerPolicy = document_.__zipReferrerPolicy;
  if (typeof windowState(window_)['processDocumentStylesheets'] === 'function') {
    (windowState(window_)['processDocumentStylesheets'] as (...args: unknown[]) => unknown)(
      document_,
    );
  }
  if (responseRefresh !== null) {
    document_.__zipRefreshHeader = responseRefresh;
  }
  if (document_.__zipCompatMode === undefined) {
    document_.__zipCompatMode = document_.doctype === null ? 'BackCompat' : 'CSS1Compat';
  }
  FRAMES_OF.set(document_, frame);
  var frameName = plainGet(frame, 'name');
  frameName = frameName === null ? '' : String(frameName);
  Object.defineProperty(window_, 'name', {
    get: function () {
      return frameName;
    },
    set: function (value) {
      frameName = String(value);
    },
    enumerable: true,
    configurable: true,
  });
  // `opener` is an own accessor on a frame window: it answers null, and the
  // first write replaces it with a data property, as a `WindowProxy` does.
  // The setter writes to the window itself, not to its `this`: a page saves
  // the accessor and calls it, as the WPT case does.
  var openerWindow = window_;
  var popupOpener = frame.__zipPopupOpener;
  var initialOpener = popupOpener === undefined ? null : popupOpener;
  Object.defineProperty(window_, 'opener', {
    get: function () {
      return initialOpener;
    },
    set: function (value) {
      Object.defineProperty(openerWindow, 'opener', {
        value: value,
        writable: true,
        enumerable: true,
        configurable: true,
      });
    },
    enumerable: true,
    configurable: true,
  });
  // Focus of a frame window focuses the frame element of the page that holds
  // it, so `document.activeElement` names that element.
  Object.defineProperty(window_, 'focus', {
    value: function focus() {
      // A fenced frame follows the fenced focus rule; this hook answers true
      // when it took the call.
      var fencedFocus = windowState(window_)['fencedWindowFocus'] as (() => unknown) | undefined;
      if (typeof fencedFocus === 'function' && fencedFocus() === true) {
        return;
      }
      var element = frame as unknown as { focus?: unknown };
      if (typeof element.focus === 'function') {
        (element.focus as () => void)();
      }
    },
    writable: true,
    configurable: true,
  });
  var guardAccessors = windowState(window_)['guardWindowAccessors'];
  if (typeof guardAccessors === 'function') {
    (guardAccessors as (names: string[]) => void)([
      'name',
      'opener',
      'parent',
      'top',
      'performance',
      'focus',
    ]);
  }
  windowState(window_)['frameActive'] = true;
  WINDOWS.set(frame, window_);
  DOCUMENTS.set(frame, document_);
  ROOTS.set(frame, parsed.__node);
  // A self-initiated same-origin navigation keeps the storage access of the
  // document it replaces. Any other navigation starts without a grant.
  try {
    if (access[2] === true && access[1] !== '') {
      var newState = windowState(window_);
      if (
        typeof newState['storageAccessContext'] === 'function' &&
        typeof newState['storageAccessGrant'] === 'function'
      ) {
        var newContext = (
          newState['storageAccessContext'] as () => {
            origin?: unknown;
            hasAccess?: unknown;
          }
        )();
        if (newContext && newContext.origin === access[1] && newContext.hasAccess !== true) {
          (newState['storageAccessGrant'] as () => void)();
        }
      }
    }
  } catch (error) {}
  if (
    typeof frame.__zipReloadKey === 'string' &&
    typeof windowState(window_)['navigationReuse'] === 'function'
  ) {
    (windowState(window_)['navigationReuse'] as (...args: unknown[]) => unknown)(
      frame.__zipReloadKey,
      frame.__zipReloadId,
    );
  }
  if (
    typeof windowState(window_)['navigationReuse'] === 'function' &&
    transfer !== undefined &&
    transfer !== null &&
    transfer.mode === 'reload'
  ) {
    var currentEntry = window_.navigation && window_.navigation.currentEntry;
    if (currentEntry) {
      (windowState(window_)['navigationReuse'] as (...args: unknown[]) => unknown)(
        currentEntry.key,
        currentEntry.id,
      );
    }
  }
  try {
    delete frame.__zipReloadKey;
    delete frame.__zipReloadId;
  } catch (error) {}
  var historyMode = 'push';
  var historyTargetIndex = -1;
  if (transfer !== undefined && transfer !== null) {
    if (typeof transfer.mode === 'string' && transfer.mode !== '') {
      historyMode = transfer.mode;
    }
    if (typeof transfer.targetIndex === 'number') {
      historyTargetIndex = transfer.targetIndex;
    }
  }
  recordFrameHistory(
    frame,
    window_,
    document_,
    parsed.__node,
    source,
    historyMode,
    historyTargetIndex,
  );
  runScripts(frame);
  // Child frames belong to the realm of this document, so their parent and
  // event source are this frame, not the page that built the outer frame.
  if (typeof window_.__zipPrimeFrames === 'function') {
    window_.__zipPrimeFrames(document_);
  } else {
    primeFrames(document_);
  }
  windowState(window_)['documentLoaded'] = true;
  return true;
}
