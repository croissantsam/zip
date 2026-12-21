  interface NavLocationObject {
    href?: string;
    hash?: string;
    search?: string;
    origin?: string;
    protocol?: string;
    host?: string;
    hostname?: string;
    port?: string;
    pathname?: string;
    __zipLocationWrapped?: boolean;
    __zipSetCommittedURL?: (value: unknown) => void;
    assign?: (value: unknown) => void;
    replace?: (value: unknown) => void;
    reload?: () => void;
    toString?: () => string;
    [key: string]: unknown;
  }
  var LOCATION: NavLocationObject | null = null;

  function wrapLocation(object: NavLocationObject | null | undefined) {
    if (object === null || typeof object !== 'object') return object;
    if (object.__zipLocationWrapped === true) return object;
    if (typeof object.__zipSetCommittedURL === 'function') {
      try {
        Object.defineProperty(object, '__zipLocationWrapped', {
          value: true, configurable: true
        });
      } catch (error) {}
      return object;
    }
    var initialValue = typeof object.href === 'string' && object.href !== ''
      ? object.href : address();
    var initial = resolveTarget(initialValue, address());
    if (initial === null) return object;
    var hereHref = initial.href;
    var hereUrl = initial.url;
    var searchValue = hereUrl.search;
    function sync(value: unknown) {
      var resolved = resolveTarget(value, hereHref);
      if (resolved === null) return;
      hereHref = resolved.href;
      hereUrl = resolved.url;
      searchValue = hereUrl.search;
      try {
        object!.origin = hereUrl.origin;
        object!.protocol = hereUrl.protocol;
        object!.host = hereUrl.host;
        object!.hostname = hereUrl.hostname;
        object!.port = hereUrl.port;
        object!.pathname = hereUrl.pathname;
      } catch (error) {}
    }
    function go(value: unknown, kind: string) {
      var resolved = resolveTarget(value, hereHref);
      if (resolved === null) return;
      var nextHref = resolved.href;
      if (nextHref === hereHref) return;
      if (!sameDocumentURL(nextHref, hereHref)) {
        if (typeof globalThis.__zipNavigationNavigate === 'function') {
          globalThis.__zipNavigationNavigate(nextHref, { type: kind, userInitiated: false });
          return;
        }
        sync(nextHref);
        (globalThis as unknown as { __zipRealmDocumentUrl: string }).__zipRealmDocumentUrl = nextHref;
        return;
      }
      if ((globalThis as unknown as { __zipSuppressLocationNavigation?: boolean }).__zipSuppressLocationNavigation === true) {
        sync(nextHref);
        (globalThis as unknown as { __zipRealmDocumentUrl: string }).__zipRealmDocumentUrl = nextHref;
        return;
      }
      navigateFromEnvironment(nextHref, undefined, kind, false, { carryState: true });
    }
    Object.defineProperty(object, 'href', {
      get: function () { return hereHref; },
      set: function (value) { go(value, 'push'); },
      enumerable: true,
      configurable: true
    });
    Object.defineProperty(object, 'hash', {
      get: function () { return hashTextOf(hereHref); },
      set: function (value) {
        var text = String(value);
        if (text !== '' && text.charAt(0) !== '#') text = '#' + text;
        if (text === '#') text = '';
        var base = stripHash(hereHref);
        var target = text === '' ? base : base + text;
        go(target, 'push');
      },
      enumerable: true,
      configurable: true
    });
    Object.defineProperty(object, 'search', {
      get: function () { return searchValue; },
      set: function (value) {
        var text = String(value);
        if (text !== '' && text.charAt(0) !== '?') text = '?' + text;
        var url = null;
        try {
          url = new URL(hereHref);
          url.search = text;
        } catch (error) { return; }
        go(url.href, 'push');
      },
      enumerable: true,
      configurable: true
    });
    Object.defineProperty(object, '__zipSetCommittedURL', {
      value: function (value: unknown) { sync(value); },
      configurable: true
    });
    try {
      Object.defineProperty(object, '__zipLocationWrapped', {
        value: true, configurable: true
      });
    } catch (error) {}
    object.assign = function (value: unknown) { go(value, 'push'); };
    object.replace = function (value: unknown) { go(value, 'replace'); };
    object.reload = function () {
      if (instance && typeof instance.reload === 'function') {
        instance.reload();
      }
    };
    object.toString = function () { return hereHref; };
    sync(hereHref);
    return object;
  }

  function adoptLocation(value: unknown) {
    if (typeof value === 'string') {
      if (LOCATION !== null && typeof LOCATION === 'object') {
        try {
          LOCATION.href = value;
        } catch (error) {}
        return;
      }
      var resolved = resolveTarget(value, address());
      var href = resolved === null ? address() : resolved.href;
      LOCATION = wrapLocation({ href: href })!;
      return;
    }
    if (value !== null && typeof value === 'object') {
      LOCATION = wrapLocation(value as NavLocationObject)!;
    }
  }

  var existingLocation: Location | null = null;
  var locationDescriptor: PropertyDescriptor | null | undefined = null;
  try {
    existingLocation = globalThis.location;
    locationDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'location');
  } catch (error) {}
  if (locationDescriptor === undefined || locationDescriptor!.configurable !== false) {
    if (existingLocation !== undefined && existingLocation !== null) {
      LOCATION = wrapLocation(existingLocation as unknown as NavLocationObject)!;
    }
    Object.defineProperty(globalThis, 'location', {
      get: function () { return LOCATION; },
      set: adoptLocation,
      enumerable: true,
      configurable: true
    });
  }
  Object.defineProperty(globalThis, 'navigation', {
    value: instance,
    writable: false,
    configurable: true,
    enumerable: true
  });
  installScrollSurface();
})();
