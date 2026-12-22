// Per-window viewport state shared by the bindings, the window and the harness.
//
// One record lives on the window state under `viewport`: the layout viewport
// size in CSS pixels, the visual viewport scale and offset, and the segments
// of a display-feature split (`null` when the window has none).

import { windowState } from './window-state';

// Sends `resize` to a window and then to its visual viewport, in that order.
// The window can belong to another realm: its own `Event` constructor builds
// the event of its realm.
export function dispatchViewportResize(windowObject: unknown): void {
  if (windowObject === null || windowObject === undefined) return;
  var target = windowObject as Record<string, unknown>;
  var ctor = target['Event'] as (new (type: string) => unknown) | undefined;
  var fallback = (globalThis as unknown as { Event?: new (type: string) => unknown }).Event;
  var EventCtor = typeof ctor === 'function' ? ctor : fallback;
  if (typeof EventCtor !== 'function') return;
  if (typeof target['dispatchEvent'] === 'function') {
    (target as unknown as { dispatchEvent: (event: unknown) => boolean }).dispatchEvent(
      new EventCtor('resize'),
    );
  }
  var visual = target['visualViewport'] as
    | { dispatchEvent?: (event: unknown) => boolean }
    | undefined;
  if (visual !== undefined && visual !== null && typeof visual.dispatchEvent === 'function') {
    visual.dispatchEvent(new EventCtor('resize'));
  }
}

export type ViewportSegment = { x: number; y: number; width: number; height: number };
export type ViewportRecord = {
  width: number;
  height: number;
  scale: number;
  offsetLeft: number;
  offsetTop: number;
  segments: ViewportSegment[] | null;
};

export function viewportOf(windowObject: unknown): ViewportRecord {
  var state = windowState(windowObject);
  var existing = state['viewport'];
  if (existing !== null && existing !== undefined && typeof existing === 'object') {
    return existing as ViewportRecord;
  }
  var record: ViewportRecord = {
    width: 1024,
    height: 768,
    scale: 1,
    offsetLeft: 0,
    offsetTop: 0,
    segments: null,
  };
  state['viewport'] = record;
  return record;
}

export function setViewportSize(windowObject: unknown, width: number, height: number): void {
  var record = viewportOf(windowObject);
  if (typeof width === 'number' && isFinite(width) && width > 0) record.width = width;
  if (typeof height === 'number' && isFinite(height) && height > 0) record.height = height;
}
