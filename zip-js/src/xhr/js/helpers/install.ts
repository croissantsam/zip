// Installs the XMLHttpRequest classes and their document hooks in the realm.

import type { ZipXhrDocument, ZipXhrGlobals } from './types';
import { XMLHttpRequest } from './xhr';
import { XMLHttpRequestUpload } from './upload';

export function install(): void {
  if ((globalThis as unknown as ZipXhrGlobals).__zipXhrClasses === true) {
    return;
  }
  (globalThis as unknown as ZipXhrGlobals).__zipXhrClasses = true;

  // One table for the whole realm: `net` settles an identifier here first.
  if (
    (globalThis as unknown as ZipXhrGlobals).__zipXhrPending === undefined ||
    (globalThis as unknown as ZipXhrGlobals).__zipXhrPending === null
  ) {
    (globalThis as unknown as ZipXhrGlobals).__zipXhrPending = new Map();
  }
  // The requests that asked for the pieces of a streaming response.
  if (
    (globalThis as unknown as ZipXhrGlobals).__zipXhrParts === undefined ||
    (globalThis as unknown as ZipXhrGlobals).__zipXhrParts === null
  ) {
    (globalThis as unknown as ZipXhrGlobals).__zipXhrParts = new Map();
  }

  (globalThis as unknown as { XMLHttpRequestUpload?: unknown }).XMLHttpRequestUpload =
    XMLHttpRequestUpload;

  Object.defineProperty(XMLHttpRequest.prototype, Symbol.toStringTag, {
    value: 'XMLHttpRequest',
    configurable: true,
  });
  Object.defineProperty(XMLHttpRequestUpload.prototype, Symbol.toStringTag, {
    value: 'XMLHttpRequestUpload',
    configurable: true,
  });

  Object.defineProperty(XMLHttpRequest, 'UNSENT', { value: 0 });
  Object.defineProperty(XMLHttpRequest, 'OPENED', { value: 1 });
  Object.defineProperty(XMLHttpRequest, 'HEADERS_RECEIVED', { value: 2 });
  Object.defineProperty(XMLHttpRequest, 'LOADING', { value: 3 });
  Object.defineProperty(XMLHttpRequest, 'DONE', { value: 4 });
  Object.defineProperty(XMLHttpRequest.prototype, 'UNSENT', { value: 0 });
  Object.defineProperty(XMLHttpRequest.prototype, 'OPENED', { value: 1 });
  Object.defineProperty(XMLHttpRequest.prototype, 'HEADERS_RECEIVED', { value: 2 });
  Object.defineProperty(XMLHttpRequest.prototype, 'LOADING', { value: 3 });
  Object.defineProperty(XMLHttpRequest.prototype, 'DONE', { value: 4 });

  // `responseXML` parses its document with XML scripting disabled, so its
  // script elements already started. A clone or import of such a script keeps
  // the started mark, as the cloning steps of HTML say, and does not run.
  function markStartedCopy(source: unknown, copy: unknown): void {
    if (
      source === null ||
      source === undefined ||
      typeof source !== 'object' ||
      copy === null ||
      copy === undefined ||
      typeof copy !== 'object'
    ) {
      return;
    }
    if (
      (source as { nodeType?: number }).nodeType === 1 &&
      (source as { localName?: string }).localName === 'script' &&
      typeof globalThis.__zipScriptHasStarted === 'function' &&
      typeof globalThis.__zipScriptMarkStarted === 'function' &&
      globalThis.__zipScriptHasStarted(source) === true
    ) {
      globalThis.__zipScriptMarkStarted(copy);
    }
    var from = (source as { childNodes?: { length: number; [index: number]: unknown } | null })
      .childNodes;
    var to = (copy as { childNodes?: { length: number; [index: number]: unknown } | null })
      .childNodes;
    if (
      from === undefined ||
      from === null ||
      to === undefined ||
      to === null ||
      from.length !== to.length
    ) {
      return;
    }
    for (var index = 0; index < from.length; index += 1) {
      markStartedCopy(from[index], to[index]);
    }
  }
  function wrapImportNode() {
    var document_ = globalThis.document;
    if (
      document_ === null ||
      document_ === undefined ||
      typeof document_.importNode !== 'function' ||
      (document_ as unknown as ZipXhrDocument).__zipXhrImportNode === true
    ) {
      return;
    }
    var host = document_.importNode;
    var wrapped = function importNode(this: Document, node: Node, deep?: boolean) {
      var copy = arguments.length > 1 ? host.call(this, node, deep) : host.call(this, node);
      markStartedCopy(node, copy);
      return copy;
    };
    (wrapped as { __zipXhrImportNode?: boolean }).__zipXhrImportNode = true;
    document_.importNode = wrapped as Document['importNode'];
  }
  wrapImportNode();

  // The Permissions Policy features of the document; `sync-xhr` is the one
  // `XMLHttpRequest` integrates with.
  function installPermissionsPolicy() {
    var document_ = globalThis.document;
    if (
      document_ === null ||
      document_ === undefined ||
      typeof document_ !== 'object' ||
      (document_ as unknown as ZipXhrDocument).permissionsPolicy !== undefined
    ) {
      return;
    }
    Object.defineProperty(document_, 'permissionsPolicy', {
      value: {
        features: function features() {
          return ['sync-xhr'];
        },
      },
      configurable: true,
    });
  }
  installPermissionsPolicy();

  (globalThis as unknown as { XMLHttpRequest?: unknown }).XMLHttpRequest = XMLHttpRequest;
}
