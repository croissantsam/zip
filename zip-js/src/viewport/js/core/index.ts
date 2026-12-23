// Entry point of the viewport bundle: the layout viewport size globals and
// `window.visualViewport`. The host gives the layout viewport size of the
// window; a window with no host size keeps the 1024 by 768 default.

import { host as zipHost } from 'zip:host';
import { windowState } from '../../../shared/window-state';
import { initialScaleOf, parseMetaViewport } from '../../../shared/meta-viewport';
import { setViewportSize, viewportOf } from '../../../shared/viewport';
import { Viewport, VisualViewport, createViewport, createVisualViewport } from './viewport';
import { defineReplaceable } from '../../../shared/replaceable';

// Reads the `content` of the first `<meta name="viewport">` in the document.
function metaViewportContent(): string | null {
  var documentObject = (
    globalThis as unknown as {
      document?: { querySelectorAll?: (selector: string) => ArrayLike<Element> };
    }
  ).document;
  if (
    documentObject === undefined ||
    documentObject === null ||
    typeof documentObject.querySelectorAll !== 'function'
  ) {
    return null;
  }
  var metas = documentObject.querySelectorAll('meta');
  for (var index = 0; index < metas.length; index += 1) {
    var meta = metas[index] as Element;
    var name = typeof meta.getAttribute === 'function' ? meta.getAttribute('name') : null;
    if (name === null || name === undefined || String(name).toLowerCase() !== 'viewport') {
      continue;
    }
    var content = typeof meta.getAttribute === 'function' ? meta.getAttribute('content') : null;
    return content === null || content === undefined ? '' : String(content);
  }
  return null;
}

// A top-level page with `<meta name="viewport">` takes the clamped initial
// scale. The realm is created before the document is parsed, so this runs on
// the first `visualViewport` read and retries while the meta is absent.
function applyMetaViewport(): void {
  if (windowState(globalThis)['metaViewportApplied'] === true) return;
  var frameElement = (globalThis as unknown as { frameElement?: unknown }).frameElement;
  if (frameElement !== undefined && frameElement !== null) return;
  var content = metaViewportContent();
  if (content === null) return;
  var record = viewportOf(globalThis);
  record.scale = initialScaleOf(parseMetaViewport(content), record.width, record.height);
  windowState(globalThis)['metaViewportApplied'] = true;
}

function install(): void {
  if ((zipHost.__zipViewportInstalled as unknown as boolean) === true) {
    return;
  }
  if (typeof EventTarget !== 'function') {
    return;
  }
  (zipHost as unknown as { __zipViewportInstalled: boolean }).__zipViewportInstalled = true;

  setViewportSize(
    globalThis,
    Number(zipHost.__zipViewportWidth()),
    Number(zipHost.__zipViewportHeight()),
  );

  (globalThis as unknown as { VisualViewport: unknown }).VisualViewport = VisualViewport;
  (globalThis as unknown as { Viewport: unknown }).Viewport = Viewport;

  // `[Replaceable]` getters: a write replaces the accessor with an own data
  // property. A non-configurable property makes the write throw TypeError.
  function defineWindowReplaceable(name: string, getter: () => unknown): void {
    defineReplaceable(globalThis, name, getter);
  }
  function defineSize(name: string): void {
    defineWindowReplaceable(name, function (): number {
      return viewportOf(globalThis).width;
    });
  }
  function defineHeight(name: string): void {
    defineWindowReplaceable(name, function (): number {
      return viewportOf(globalThis).height;
    });
  }
  defineSize('innerWidth');
  defineSize('outerWidth');
  defineHeight('innerHeight');
  defineHeight('outerHeight');
  defineWindowReplaceable('screenLeft', function (): number {
    return 0;
  });
  defineWindowReplaceable('screenTop', function (): number {
    return 0;
  });
  defineWindowReplaceable('screenX', function (): number {
    return 0;
  });
  defineWindowReplaceable('screenY', function (): number {
    return 0;
  });
  // The screen of the window: Zip draws in a headless viewport, so the screen
  // has the size of the viewport and a fixed color depth of 24 bits.
  var screenObject = {
    width: viewportOf(globalThis).width,
    height: viewportOf(globalThis).height,
    availWidth: viewportOf(globalThis).width,
    availHeight: viewportOf(globalThis).height,
    availLeft: 0,
    availTop: 0,
    colorDepth: 24,
    pixelDepth: 24,
    isExtended: false,
    orientation: {
      type: 'landscape-primary',
      angle: 0,
      addEventListener: function () {},
      removeEventListener: function () {},
      dispatchEvent: function () {
        return false;
      },
    },
  };
  defineWindowReplaceable('screen', function (): unknown {
    return screenObject;
  });

  Object.defineProperty(globalThis, 'visualViewport', {
    get: function (): unknown {
      applyMetaViewport();
      var state = windowState(globalThis);
      var existing = state['visualViewport'];
      if (existing !== undefined && existing !== null && typeof existing === 'object') {
        return existing;
      }
      var created = createVisualViewport(globalThis);
      state['visualViewport'] = created;
      return created;
    },
    set: function (value: unknown): void {
      Object.defineProperty(globalThis, 'visualViewport', {
        value: value,
        writable: true,
        enumerable: true,
        configurable: true,
      });
    },
    enumerable: true,
    configurable: true,
  });

  Object.defineProperty(globalThis, 'viewport', {
    get: function (): unknown {
      var state = windowState(globalThis);
      var existing = state['viewportObject'];
      if (existing !== undefined && existing !== null && typeof existing === 'object') {
        return existing;
      }
      var created = createViewport(globalThis);
      state['viewportObject'] = created;
      return created;
    },
    set: function (value: unknown): void {
      Object.defineProperty(globalThis, 'viewport', {
        value: value,
        writable: true,
        enumerable: true,
        configurable: true,
      });
    },
    enumerable: true,
    configurable: true,
  });
}

install();
