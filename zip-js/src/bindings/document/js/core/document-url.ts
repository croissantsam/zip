import { host as zipHost } from 'zip:host';
import type { BaseElementLike, DocumentHostLike } from './types';

export var XHTML_NAMESPACE = 'http://www.w3.org/1999/xhtml';

export function documentHref(document: DocumentHostLike): string | null {
  if (typeof document.getElementsByTagName !== 'function') {
    return null;
  }
  var bases = document.getElementsByTagName('base');
  for (var index = 0; index < bases.length; index++) {
    var element = bases[index]!;
    if (element.namespaceURI !== XHTML_NAMESPACE) {
      continue;
    }
    var href = element.getAttribute('href');
    if (href !== null) {
      return href;
    }
  }
  return null;
}

export function resolveHref(href: string, base: string): string | null {
  if (typeof URL !== 'function') {
    return null;
  }
  try {
    return new URL(href, base).href;
  } catch (error) {
    return null;
  }
}

interface BaseURLCache {
  revision: number;
  value: string;
}

var BASE_URL_CACHE = new WeakMap<object, BaseURLCache>();

export function documentBaseURL(document: DocumentHostLike): string {
  var revisionHook = (zipHost as unknown as { __zipDocumentRevision?: () => number })
    .__zipDocumentRevision;
  var revision = typeof revisionHook === 'function' ? revisionHook() : -1;
  var cached = revision !== -1 ? BASE_URL_CACHE.get(document as object) : undefined;
  if (cached !== undefined && cached.revision === revision) return cached.value;
  var fallback = (
    typeof document.__zipFallbackBaseURL === 'string' ? document.__zipFallbackBaseURL : document.URL
  ) as string;
  var copied = document.__zipBaseURL;
  var baseFallback = typeof copied === 'string' ? copied : fallback;
  var result = baseFallback;
  if (typeof document.getElementsByTagName === 'function') {
    var bases = document.getElementsByTagName('base');
    for (var index = 0; index < bases.length; index++) {
      var element = bases[index]!;
      if (element.namespaceURI !== XHTML_NAMESPACE) continue;
      var href = element.getAttribute('href');
      if (href === null || href === undefined) continue;
      var resolved = resolveHref(href, baseFallback);
      if (resolved === null || /^(data|javascript):/i.test(resolved)) {
        result = baseFallback;
        break;
      }
      var blockedKey = String(href);
      if (element.__zipCSPBlockedBase === blockedKey) continue;
      if (
        typeof zipHost.__zipCSPAllowFetch === 'function' &&
        typeof zipHost.__zipCSPHasPolicies === 'function' &&
        (zipHost.__zipCSPHasPolicies(document) as boolean) === true &&
        zipHost.__zipCSPAllowFetch(document, 'base-uri', resolved, {
          element: element,
          blockedURI: resolved,
        }) === false
      ) {
        try {
          element.__zipCSPBlockedBase = blockedKey;
        } catch (error) {}
        continue;
      }
      result = resolved;
      break;
    }
  }
  if (revision !== -1)
    BASE_URL_CACHE.set(document as object, { revision: revision, value: result });
  return result;
}
