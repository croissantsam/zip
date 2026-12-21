(function () {
  'use strict';
  // HTML attributes of the reflection list are the null-namespace ones;
  // a namespaced attribute of the same name is not the HTML attribute.
  interface UrlLike {
    href: string; origin: string; protocol: string; host: string; hostname: string;
    port: string; pathname: string; search: string; hash: string;
  }
  interface NavigationTransfer {
    mode?: unknown; targetIndex?: unknown; targetUrl?: unknown;
    hasReloadState?: unknown; reloadState?: unknown;
  }
  interface FrameHistoryEntry {
    url: string;
    source: unknown;
    window: FrameWindow;
    document: Document | null | undefined;
    root: unknown;
  }
  interface FrameHistory { entries: FrameHistoryEntry[]; index: number; }
  interface NavigateFrameOptions {
    mode?: string; targetIndex?: unknown; formSubmission?: unknown;
    referrerPolicy?: unknown; historyPolicy?: unknown; referrerUrl?: unknown;
    hasState?: boolean; state?: unknown; historySrcdoc?: unknown;
    [key: string]: unknown;
  }
  interface FrameDocument extends Document {
    __zipContentType?: string;
    __zipCharset?: string;
    __zipCurrentScriptPosition?: unknown;
    __zipReadyState?: string;
    __zipRefreshHeader?: string;
    __zipAllowDeclarativeShadowRoots?: unknown;
    __zipBaseURL?: unknown;
    __zipCompatMode?: unknown;
    __zipEntryReferrerPolicy?: unknown;
    __zipFallbackBaseURL?: unknown;
    __zipReferrer?: unknown;
    __zipReferrerPolicy?: unknown;
    __zipReportTo?: unknown;
    __zipReportingEndpoints?: unknown;
    __zipRequiredCSP?: unknown;
    __zipSecureContext?: unknown;
    __zipSourceHTML?: unknown;
  }
  interface ScriptElement extends HTMLScriptElement { __zipParserInserted?: boolean; }
  interface FrameElement extends HTMLIFrameElement {
    __zipJavascriptBlocked?: boolean;
    __zipCspBlocked?: boolean;
    __zipCspOpaqueBlocked?: boolean;
    __zipNavigationSrcdoc?: (url: string) => unknown;
    __zipNavigationAbort?: () => void;
    __zipPopupOpener?: unknown;
    __zipMixedBlocked?: boolean;
    __zipPopup?: boolean;
    __zipBuiltOnce?: boolean;
    __zipPopupPolicy?: unknown;
    __zipPopupReferrer?: unknown;
    __zipNavigationReferrerPolicy?: string;
    __zipNavigationEntryPolicy?: string;
    __zipNavigationReferrerUrl?: string;
    __zipNavigationTransfer?: unknown;
    __zipPendingUnload?: { window: FrameWindow | null | undefined; document: Document | null | undefined };
    __zipForceReload?: boolean;
    __zipReloadKey?: unknown;
    __zipReloadId?: unknown;
  }
  interface FrameWindow {
    __zipRealmDocumentUrl?: unknown;
    __zipFrameActive?: boolean;
    __zipDocumentLoaded?: boolean;
    __zipBeforeUnloadFired?: boolean;
    __zipNavigationExport?: () => NavigationTransfer;
    __zipNavigationHashChange?: (...args: unknown[]) => unknown;
    __zipNavigationNavigate?: (...args: unknown[]) => unknown;
    __zipNavigationMarkCrossDocument?: () => void;
    __zipNavigationStop?: () => void;
    __zipEvalTrusted?: (source: string) => unknown;
    __zipOpaqueOrigin?: unknown;
    __zipCSPAllowEval?: (...args: unknown[]) => unknown;
    __zipNavigationWrite?: (...args: unknown[]) => unknown;
    __zipNavigationDetach?: (value?: unknown) => void;
    __zipCSPAllowScript?: (...args: unknown[]) => unknown;
    __zipCSPInlinePosition?: (...args: unknown[]) => { lineNumber?: number } | null | undefined;
    __zipImageComplete?: (img: unknown) => unknown;
    __zipSyncAudioVisibility?: () => void;
    onload?: (this: FrameWindow, event: Event) => unknown;
    __zipNavigationOnLoad?: (...args: unknown[]) => unknown;
    location: Location;
    parent: FrameWindow | null;
    __zipNavigationAbort?: () => void;
    __zipPopupOpener?: unknown;
    __zipMixedBlocked?: boolean;
    __zipPopup?: boolean;
    __zipBuiltOnce?: boolean;
    __zipPopupPolicy?: unknown;
    __zipPopupReferrer?: unknown;
    __zipNavigationSrcdoc?: (url: string) => unknown;
    __zipCSPAddPolicy?: (...args: unknown[]) => unknown;
    __zipCSPInherit?: (...args: unknown[]) => unknown;
    __zipCspOpaqueBlocked?: boolean;
    __zipHistoryReset?: (...args: unknown[]) => unknown;
    __zipInitialAboutBlank?: unknown;
    __zipInitialJavascriptUrl?: unknown;
    __zipNavigationImport?: (...args: unknown[]) => unknown;
    __zipNavigationReset?: (...args: unknown[]) => unknown;
    __zipNavigationReuse?: (...args: unknown[]) => unknown;
    __zipPrimeFrames?: (...args: unknown[]) => unknown;
    __zipProcessDocumentStylesheets?: (...args: unknown[]) => unknown;
    __zipSecureContextFromUrl?: (...args: unknown[]) => unknown;
    __zipSecureContextOf?: (...args: unknown[]) => unknown;
    __zipNavigationExportState?: unknown;
    frameElement: FrameElement | null;
    document: FrameDocument;
    requestAnimationFrame?: (callback: (this: FrameWindow, time: number) => unknown) => unknown;
    cancelAnimationFrame?: (id: unknown) => void;
    performance?: unknown;
    navigation?: { reload?: () => void; currentEntry?: { key?: unknown; id?: unknown } };
    eval: (source: string) => unknown;
    Event: new (type: string) => Event;
    dispatchEvent(event: Event): boolean;
  }
  function plainGet(element: Element, name: string): string | null {
    if (globalThis.__zipGetAttributeNS !== undefined) {
      return globalThis.__zipGetAttributeNS(element, '', name) as string | null;
    }
    return element.getAttribute(name);
  }
  function plainHas(element: Element, name: string): boolean {
    return plainGet(element, name) !== null;
  }

  if (((globalThis as unknown as Record<string, unknown>)['__zipFrameClasses']) === true) {
    return;
  }
  (globalThis as unknown as Record<string, unknown>)['__zipFrameClasses'] = true;

  var ELEMENT = (globalThis.__zipPrototypes as unknown as { element: Record<string, unknown> }).element;
  var NODE = (globalThis.__zipPrototypes as unknown as { node: Record<string, unknown> }).node;
  var FRAGMENT = (globalThis.__zipPrototypes as unknown as { fragment: Record<string, unknown> }).fragment;
  var TREE = NODE;

  var DOCUMENTS = new WeakMap();
  var WINDOWS = new WeakMap();
  // The root of the document of a frame, so a script runs in its own realm.
  var ROOTS = new WeakMap();
  // The frame that built a document, so `document.defaultView` reaches the
  // window of the frame before anything else reads `contentWindow`.
  var FRAMES_OF = new WeakMap();
  var SOURCES = new WeakMap();
  var FIRED = new WeakMap();
  var PENDING = new WeakMap();
  var SCRIPTED_SCRIPTS = new WeakSet();
  // Frames whose DOM insertion is done but whose insertion steps have not
  // run yet. A batch insertion of several iframes marks all of them first.
  var INSERTING = new WeakSet();
  // Frames that were connected before a tree write moved them, so the write
  // reloads them as a browser does.
  var MOVED = new WeakSet();
  // Frames that a `location` write is navigating, whose load is a task.
  var NAVIGATING = new WeakSet();
  var SRCDOC_BLOCKED = new WeakSet();
  var SUBMISSIONS = new WeakMap();
  var FRAME_HISTORY = new WeakMap();
  var BLOCKED_WINDOWS = new WeakMap();

  // The page helpers a frame document may call. A frame realm is separate, so
  // the timers of the page are copied into it, and they run on its queue.
  var TIMERS: string[] = ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval',
                'queueMicrotask'];

  // The source of a frame decides its content: a `srcdoc` is parsed, and a
  // `src` asks the host for the text. A source the host does not have gives an
  // empty document.
