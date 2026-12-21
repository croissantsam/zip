import { startImageLoad, startUseLoad } from './images';
import { parseReferrerPolicyText, policyPageUrl, processMeta, referrerPolicyFor } from './referrer';
import type { ConnDocument, ConnNode } from './types';

export function installReferrerBridges(): void {
  (
    globalThis as unknown as { __zipParseReferrerPolicy: (text: unknown) => string | null }
  ).__zipParseReferrerPolicy = parseReferrerPolicyText;
  (
    globalThis as unknown as {
      __zipReferrerPolicyOf: (node: ConnNode | null | undefined) => string;
    }
  ).__zipReferrerPolicyOf = referrerPolicyFor;
  (
    globalThis as unknown as {
      __zipPolicyPageUrl: (document_: ConnDocument | null | undefined) => string;
    }
  ).__zipPolicyPageUrl = policyPageUrl;
  (
    globalThis as unknown as { __zipModuleImportContext: () => [string, string] }
  ).__zipModuleImportContext = function () {
    var doc = typeof document === 'undefined' ? null : (document as unknown as ConnDocument);
    var policy = referrerPolicyFor(doc as unknown as ConnNode | null);
    if (
      typeof (globalThis.__zipScriptImportPolicy as unknown as string | undefined) === 'string' &&
      (globalThis.__zipScriptImportPolicy as unknown as string) !== ''
    ) {
      policy = globalThis.__zipScriptImportPolicy as unknown as string;
    }
    return [policyPageUrl(doc), policy];
  };

  // Parses a document that the engine built from source text (a frame, a
  // `srcdoc` frame, a parsed document): every `<meta name=referrer>` in tree
  // order updates the policy of its own document.
  (
    globalThis as unknown as {
      __zipProcessDocumentMetas: (document_: ConnDocument | null | undefined) => void;
    }
  ).__zipProcessDocumentMetas = function (document_: ConnDocument | null | undefined) {
    if (!document_ || typeof document_.querySelectorAll !== 'function') return;
    var metas = document_.querySelectorAll('meta');
    for (var index = 0; index < metas.length; index++) {
      processMeta(metas[index] as unknown as ConnNode);
    }
  };

  (
    globalThis as unknown as { __zipParserElementConnected: (node: ConnNode) => void }
  ).__zipParserElementConnected = function (node: ConnNode) {
    if (node === null || node === undefined || node.nodeType !== 1 || node.isConnected !== true) {
      return;
    }
    var name = node.localName;
    if (name === 'meta') {
      processMeta(node);
    } else if (name === 'style') {
      node.__zipParserInserted = true;
      if (typeof globalThis.__zipProcessStyle === 'function') {
        globalThis.__zipProcessStyle(node);
      }
    } else if (name === 'link') {
      node.__zipParserInserted = true;
      if (typeof globalThis.__zipProcessLink === 'function') {
        globalThis.__zipProcessLink(node);
      }
    } else if (
      name === 'img' ||
      (name === 'image' && node.namespaceURI === 'http://www.w3.org/2000/svg')
    ) {
      startImageLoad(node);
    } else if (name === 'audio' || name === 'video') {
      if (typeof globalThis.__zipStartMediaLoad === 'function') {
        globalThis.__zipStartMediaLoad(node);
      }
    } else if (name === 'use' && node.namespaceURI === 'http://www.w3.org/2000/svg') {
      startUseLoad(node);
    }
    if (name === 'script') {
      node.__zipParserInserted = true;
    }
    if (typeof globalThis.__zipCSPCheckElementHandlers === 'function') {
      globalThis.__zipCSPCheckElementHandlers(node, true);
    }
    var styleValue = typeof node.getAttribute === 'function' ? node.getAttribute('style') : null;
    if (
      styleValue !== null &&
      styleValue !== undefined &&
      typeof globalThis.__zipStyleAttributeSet === 'function'
    ) {
      globalThis.__zipStyleAttributeSet(node, 'style', String(styleValue));
    }
  };
}
