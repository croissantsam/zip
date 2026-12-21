import type { ConnView } from './types';

export function report(error: unknown, view: ConnView | null | undefined): void {
  if (typeof globalThis.reportError === 'function') {
    try {
      globalThis.reportError(error);
      return;
    } catch (ignored) {}
  }
  if (view !== null && view !== undefined && typeof view.reportError === 'function') {
    try {
      view.reportError(error);
    } catch (ignored) {}
  }
}
