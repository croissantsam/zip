// Entry point of the viewport bundle: the layout viewport size globals and
// `window.visualViewport`. The host gives the layout viewport size of the
// window; a window with no host size keeps the 1024 by 768 default.

import { host as zipHost } from 'zip:host';
import { windowState } from '../../../shared/window-state';
import { setViewportSize, viewportOf } from '../../../shared/viewport';
import { Viewport, VisualViewport, createViewport, createVisualViewport } from './viewport';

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

  function defineSize(name: string): void {
    Object.defineProperty(globalThis, name, {
      get: function (): number {
        return viewportOf(globalThis).width;
      },
      enumerable: true,
      configurable: true,
    });
  }
  function defineHeight(name: string): void {
    Object.defineProperty(globalThis, name, {
      get: function (): number {
        return viewportOf(globalThis).height;
      },
      enumerable: true,
      configurable: true,
    });
  }
  defineSize('innerWidth');
  defineSize('outerWidth');
  defineHeight('innerHeight');
  defineHeight('outerHeight');

  Object.defineProperty(globalThis, 'visualViewport', {
    get: function (): unknown {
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
