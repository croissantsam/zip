import type { ElementLike } from './types';

export function accessor(
  target: object,
  name: PropertyKey,
  get: (this: ElementLike) => unknown,
  set?: (this: ElementLike, value: unknown) => void,
): void {
  var descriptor: PropertyDescriptor = { get: get, enumerable: true, configurable: true };
  if (set) {
    descriptor.set = set;
  }
  Object.defineProperty(target, name, descriptor);
}

export function method(
  target: object,
  name: PropertyKey,
  value: (this: ElementLike, ...args: unknown[]) => unknown,
): void {
  Object.defineProperty(target, name, {
    value: value,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}
