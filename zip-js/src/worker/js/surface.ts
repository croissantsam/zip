import { host as zipHost } from 'zip:host';
import { windowState } from '../../shared/window-state';
type ZipWorkerScopeGlobals = {
  __zipWorkerShared?: boolean;
  __zipWorkerSharedPort?: ZipWorkerPort | null;
  __zipWorkerUrl?: string;
  __zipCSPWorkerDocument?: unknown;
  __zipCSPOwnerDocument?: unknown;
  __zipReferrerPolicy?: unknown;
  __zipWorkerLoadScript?: (url: string, base: string, policy: string) => unknown;
};
interface ZipWorkerPort {
  dispatchEvent?: (event: Event) => boolean;
  onmessage?: ((event: Event) => unknown) | null;
  postMessage?: (message: unknown, transfer: unknown) => void;
  start?: () => void;
  close?: () => void;
}

(function () {
  'use strict';
  function WorkerGlobalScope() {
    throw new TypeError('Illegal constructor');
  }
  WorkerGlobalScope.prototype = Object.create(globalThis.EventTarget.prototype);
  Object.defineProperty(WorkerGlobalScope.prototype, 'constructor', {
    value: WorkerGlobalScope,
    writable: true,
    configurable: true,
  });
  WorkerGlobalScope.prototype.postMessage = function () {
    throw new TypeError('Illegal invocation');
  };
  WorkerGlobalScope.prototype.close = function () {};
  function DedicatedWorkerGlobalScope() {
    throw new TypeError('Illegal constructor');
  }
  DedicatedWorkerGlobalScope.prototype = Object.create(WorkerGlobalScope.prototype);
  Object.defineProperty(DedicatedWorkerGlobalScope.prototype, 'constructor', {
    value: DedicatedWorkerGlobalScope,
    writable: true,
    configurable: true,
  });
  function SharedWorkerGlobalScope() {
    throw new TypeError('Illegal constructor');
  }
  SharedWorkerGlobalScope.prototype = Object.create(WorkerGlobalScope.prototype);
  Object.defineProperty(SharedWorkerGlobalScope.prototype, 'constructor', {
    value: SharedWorkerGlobalScope,
    writable: true,
    configurable: true,
  });
  (globalThis as unknown as { WorkerGlobalScope: unknown }).WorkerGlobalScope = WorkerGlobalScope;
  (globalThis as unknown as { DedicatedWorkerGlobalScope: unknown }).DedicatedWorkerGlobalScope =
    DedicatedWorkerGlobalScope;
  (globalThis as unknown as { SharedWorkerGlobalScope: unknown }).SharedWorkerGlobalScope =
    SharedWorkerGlobalScope;
  if ((zipHost as unknown as ZipWorkerScopeGlobals).__zipWorkerShared === true) {
    Object.setPrototypeOf(globalThis, SharedWorkerGlobalScope.prototype);
  } else {
    Object.setPrototypeOf(globalThis, DedicatedWorkerGlobalScope.prototype);
  }

  var href = String(zipHost.__zipWorkerUrl || '');
  var workerOrigin = '';
  if (typeof globalThis.URL === 'function') {
    try {
      workerOrigin = String(new globalThis.URL(href).origin);
    } catch (error) {
      workerOrigin = '';
    }
  }
  Object.defineProperty(WorkerGlobalScope.prototype, 'origin', {
    get: function () {
      return workerOrigin;
    },
    enumerable: true,
    configurable: true,
  });
  function WorkerLocation() {
    throw new TypeError('Illegal constructor');
  }
  Object.defineProperty(WorkerLocation.prototype, Symbol.toStringTag, {
    value: 'WorkerLocation',
    configurable: true,
  });
  Object.defineProperty(WorkerLocation.prototype, Symbol.for('zip.workerUrl'), {
    value: null,
    writable: true,
    configurable: true,
  });
  var locationFields = [
    'href',
    'origin',
    'protocol',
    'host',
    'hostname',
    'port',
    'pathname',
    'search',
    'hash',
  ];
  var backingUrl;
  if (typeof globalThis.URL === 'function') {
    try {
      backingUrl = new globalThis.URL(href);
    } catch (error) {
      backingUrl = null;
    }
  }
  if (backingUrl === undefined || backingUrl === null) {
    backingUrl = {
      href: href,
      origin: workerOrigin,
      protocol: 'http:',
      host: '',
      hostname: '',
      port: '',
      pathname: '/',
      search: '',
      hash: '',
    };
  }
  var locationObject = Object.create(WorkerLocation.prototype);
  Object.defineProperty(locationObject, Symbol.for('zip.workerUrl'), {
    value: backingUrl,
    configurable: true,
  });
  for (var locationIndex = 0; locationIndex < locationFields.length; locationIndex++) {
    (function (field: string) {
      Object.defineProperty(WorkerLocation.prototype, field, {
        get: function () {
          var url = (this as Record<symbol, Record<string, string>>)[Symbol.for('zip.workerUrl')];
          return url === undefined ? '' : url[field] || '';
        },
        enumerable: true,
        configurable: true,
      });
    })(locationFields[locationIndex]!);
  }
  Object.defineProperty(WorkerLocation.prototype, 'toString', {
    value: function () {
      var url = (this as Record<symbol, Record<string, string>>)[Symbol.for('zip.workerUrl')];
      return url === undefined ? '' : url['href'] || '';
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  (globalThis as unknown as { WorkerLocation: unknown }).WorkerLocation = WorkerLocation;
  Object.defineProperty(WorkerGlobalScope.prototype, 'location', {
    get: function () {
      return locationObject;
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(globalThis, 'location', {
    value: locationObject,
    writable: true,
    enumerable: true,
    configurable: true,
  });

  function WorkerNavigator() {
    throw new TypeError('Illegal constructor');
  }
  Object.defineProperty(WorkerNavigator.prototype, Symbol.toStringTag, {
    value: 'WorkerNavigator',
    configurable: true,
  });
  var navigatorObject = (globalThis as unknown as { navigator: Record<string, unknown> }).navigator;
  if ((globalThis as unknown as { __zipSecureContext?: unknown }).__zipSecureContext === true) {
    function NavigatorUAData() {
      throw new TypeError('Illegal constructor');
    }
    Object.defineProperty(NavigatorUAData.prototype, Symbol.toStringTag, {
      value: 'NavigatorUAData',
      configurable: true,
    });
    var uaData = Object.create(NavigatorUAData.prototype);
    Object.defineProperties(uaData, {
      brands: { value: [], enumerable: true },
      mobile: { value: false, enumerable: true },
      platform: { value: '', enumerable: true },
      getHighEntropyValues: {
        value: function (hints: string[]) {
          void hints;
          return Promise.resolve({
            brands: [],
            mobile: false,
            platform: '',
            architecture: 'x86',
            bitness: '64',
            model: '',
            platformVersion: '',
            fullVersionList: [],
            uaFullVersion: '',
            wow64: false,
            formFactors: [],
          });
        },
        enumerable: true,
      },
      toJSON: {
        value: function () {
          return { brands: [], mobile: false, platform: '' };
        },
        enumerable: true,
      },
    });
    Object.defineProperty(navigatorObject, 'userAgentData', {
      value: uaData,
      enumerable: true,
      configurable: true,
    });
    (globalThis as unknown as { NavigatorUAData: unknown }).NavigatorUAData = NavigatorUAData;
  }
  Object.setPrototypeOf(navigatorObject, WorkerNavigator.prototype);
  (globalThis as unknown as { WorkerNavigator: unknown }).WorkerNavigator = WorkerNavigator;
  (zipHost as unknown as ZipWorkerScopeGlobals).__zipCSPWorkerDocument = {
    URL: href,
    baseURI: href,
    defaultView: globalThis,
    __zipCSPPolicies: [],
    dispatchEvent: function (event: Event) {
      return (globalThis as unknown as EventTarget).dispatchEvent(event);
    },
  };

  (globalThis as unknown as { importScripts: unknown }).importScripts = function importScripts() {
    for (var index = 0; index < arguments.length; index += 1) {
      var resolved = new globalThis.URL(String(arguments[index]), href).href;
      if (typeof zipHost.__zipMixedContentURL === 'function') {
        var mixedScript = zipHost.__zipMixedContentURL(
          resolved,
          'script',
          zipHost.__zipCSPWorkerDocument,
        );
        if (mixedScript === null) {
          throw new globalThis.DOMException('The script could not be loaded', 'NetworkError');
        }
        resolved = mixedScript as string;
      }
      var cspDocument = zipHost.__zipCSPWorkerDocument || zipHost.__zipCSPOwnerDocument;
      if (
        cspDocument &&
        typeof zipHost.__zipCSPAllowFetch === 'function' &&
        zipHost.__zipCSPAllowFetch(cspDocument, 'worker-src', resolved, {}) === false
      ) {
        throw new globalThis.DOMException('The script could not be loaded', 'NetworkError');
      }
      var realmPolicy = windowState(globalThis)['referrerPolicy'];
      var policy =
        typeof realmPolicy === 'string' && realmPolicy !== ''
          ? realmPolicy
          : 'strict-origin-when-cross-origin';
      var text = zipHost.__zipWorkerLoadScript(resolved, href, policy);
      if (typeof text !== 'string') {
        throw new globalThis.DOMException('The script could not be loaded', 'NetworkError');
      }
      (0, eval)(text);
    }
  };
  zipHost.__zipModuleImportContext = function () {
    var realmPolicy = windowState(globalThis)['referrerPolicy'];
    var policy =
      typeof realmPolicy === 'string' && realmPolicy !== ''
        ? realmPolicy
        : 'strict-origin-when-cross-origin';
    return [String(zipHost.__zipWorkerUrl || href), policy];
  };
  zipHost.__zipCSPAllowModule = function (url, kind) {
    var doc = zipHost.__zipCSPOwnerDocument || zipHost.__zipCSPWorkerDocument;
    if (doc && typeof zipHost.__zipCSPAllowFetch === 'function') {
      var moduleKind = kind ? String(kind).toLowerCase() : 'javascript';
      var directive = 'worker-src';
      if (moduleKind === 'css') directive = 'style-src-elem';
      else if (moduleKind === 'json' || moduleKind === 'text') directive = 'connect-src';
      return zipHost.__zipCSPAllowFetch(doc, directive, url, {});
    }
    return true;
  };
  globalThis.postMessage = function postMessage(message, transfer) {
    zipHost.__zipWorkerPostMessage(message, transfer);
  };
  globalThis.close = function close() {
    zipHost.__zipWorkerClose();
  };
  zipHost.__zipWorkerOnMessage = function (data) {
    var event = new globalThis.MessageEvent('message', { data: data });
    if (
      (zipHost as unknown as ZipWorkerScopeGlobals).__zipWorkerShared === true &&
      (zipHost as unknown as ZipWorkerScopeGlobals).__zipWorkerSharedPort !== null
    ) {
      var port = (zipHost as unknown as ZipWorkerScopeGlobals)
        .__zipWorkerSharedPort as ZipWorkerPort;
      if (typeof port.dispatchEvent === 'function') {
        try {
          port.dispatchEvent(event);
        } catch (error) {}
      }
      if (typeof port.onmessage === 'function') {
        try {
          port.onmessage(event);
        } catch (error) {}
      }
      return;
    }
    (globalThis as unknown as EventTarget).dispatchEvent(event);
    if (typeof globalThis.onmessage === 'function') {
      try {
        globalThis.onmessage.call(globalThis as unknown as Window, event);
      } catch (error) {}
    }
  };
  if ((zipHost as unknown as ZipWorkerScopeGlobals).__zipWorkerShared === true) {
    (globalThis as unknown as { onconnect: unknown }).onconnect = null;
    var sharedPort = Object.create(
      typeof globalThis.EventTarget === 'function'
        ? globalThis.EventTarget.prototype
        : Object.prototype,
    );
    sharedPort.onmessage = null;
    sharedPort.onmessageerror = null;
    sharedPort.postMessage = function postMessage(message: unknown, transfer: unknown) {
      zipHost.__zipWorkerPostMessage(message, transfer);
    };
    sharedPort.start = function start() {};
    sharedPort.close = function close() {
      zipHost.__zipWorkerClose();
    };
    (zipHost as unknown as ZipWorkerScopeGlobals).__zipWorkerSharedPort =
      sharedPort as unknown as ZipWorkerPort;
    zipHost.__zipSharedWorkerConnect = function () {
      var event = { type: 'connect', ports: [sharedPort] };
      if (typeof (globalThis as unknown as { onconnect?: unknown }).onconnect === 'function') {
        try {
          (
            globalThis as unknown as {
              onconnect: { call: (thisArg: unknown, ev: unknown) => unknown };
            }
          ).onconnect.call(globalThis as unknown as Window, event);
        } catch (error) {}
      }
    };
  }
  globalThis.setTimeout = function (callback, delay) {
    return zipHost.__zipWorkerSetTimer(callback, Number(delay) || 0, false) as number;
  };
  globalThis.setInterval = function (callback, delay) {
    return zipHost.__zipWorkerSetTimer(callback, Number(delay) || 0, true) as number;
  };
  globalThis.clearTimeout = function (id) {
    zipHost.__zipWorkerClearTimer(Number(id));
  };
  globalThis.clearInterval = globalThis.clearTimeout;
  globalThis.requestAnimationFrame = function (callback) {
    return globalThis.setTimeout(callback, 0);
  };
  globalThis.cancelAnimationFrame = function () {};

  // A worker has no document, so responseXML is not exposed there.
  if (
    typeof globalThis.XMLHttpRequest === 'function' &&
    globalThis.XMLHttpRequest.prototype !== null &&
    globalThis.XMLHttpRequest.prototype !== undefined
  ) {
    try {
      delete (globalThis.XMLHttpRequest.prototype as unknown as { responseXML?: unknown })
        .responseXML;
    } catch (error) {}
  }
})();
