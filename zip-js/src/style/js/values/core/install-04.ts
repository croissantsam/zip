import { makeWorklet } from './computed-style';

export function installPart4(): void {
  if ((globalThis.CSS as unknown as { paintWorklet?: unknown }).paintWorklet === undefined) {
    Object.defineProperty(globalThis.CSS, 'paintWorklet', {
      value: makeWorklet('PaintWorklet'),
      enumerable: true,
      configurable: true,
    });
  }
  if ((globalThis.CSS as unknown as { layoutWorklet?: unknown }).layoutWorklet === undefined) {
    Object.defineProperty(globalThis.CSS, 'layoutWorklet', {
      value: makeWorklet('LayoutWorklet'),
      enumerable: true,
      configurable: true,
    });
  }
  if (
    (globalThis.CSS as unknown as { animationWorklet?: unknown }).animationWorklet === undefined
  ) {
    Object.defineProperty(globalThis.CSS, 'animationWorklet', {
      value: makeWorklet('AnimationWorklet'),
      enumerable: true,
      configurable: true,
    });
  }
}
