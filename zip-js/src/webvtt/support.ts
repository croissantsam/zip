// The WebVTT object model: `VTTCue`, `VTTRegion`, `TextTrackCue`,
// `TextTrack`, `TextTrackCueList` and `TextTrackList`. The file and cue text
// parsers live in their own files; this file holds the attributes and the
// WebIDL conversions the `webvtt/api/` cases assert.

export const INTERNAL = Symbol('webvtt.internal');

export type CtorLike = {
  prototype: object;
};

const BRANDED = new WeakSet<object>();

export function brand(instance: object): void {
  BRANDED.add(instance);
}

export function requireBrand(receiver: unknown): void {
  if (receiver === null || typeof receiver !== 'object' || !BRANDED.has(receiver)) {
    throw new TypeError('Illegal invocation');
  }
}

export function defineAttribute(
  proto: object,
  name: string,
  getter: (this: unknown) => unknown,
  setter?: (this: unknown, value: unknown) => void,
): void {
  const descriptor: PropertyDescriptor = {
    get: function (this: unknown) {
      requireBrand(this);
      return getter.call(this);
    },
    enumerable: true,
    configurable: true,
  };
  const getFunction = descriptor.get as { name?: string } | undefined;
  if (getFunction !== undefined) {
    Object.defineProperty(getFunction, 'name', { value: 'get ' + name, configurable: true });
  }
  if (setter !== undefined) {
    descriptor.set = function (this: unknown, value: unknown) {
      requireBrand(this);
      setter.call(this, value);
    };
    Object.defineProperty(descriptor.set, 'name', { value: 'set ' + name, configurable: true });
  }
  Object.defineProperty(proto, name, descriptor);
}

export function defineElementAttribute(
  proto: object,
  name: string,
  getter: (this: unknown) => unknown,
  setter?: (this: unknown, value: unknown) => void,
): void {
  const descriptor: PropertyDescriptor = {
    get: getter,
    enumerable: true,
    configurable: true,
  };
  if (setter !== undefined) {
    descriptor.set = setter;
  }
  Object.defineProperty(proto, name, descriptor);
}

export function defineTag(proto: object, name: string): void {
  Object.defineProperty(proto, Symbol.toStringTag, {
    value: name,
    configurable: true,
  });
}

export function installGlobal(name: string, value: unknown): void {
  Object.defineProperty(globalThis, name, {
    value: value,
    writable: true,
    enumerable: false,
    configurable: true,
  });
}

export function domError(name: string, message: string): DOMException {
  return new DOMException(message, name);
}

export function toDouble(value: unknown, label: string): number {
  const number = Number(value);
  if (!isFinite(number)) {
    throw new TypeError(`The ${label} value is not a finite number`);
  }
  return number;
}

export function toFiniteEnd(value: unknown, label: string): number {
  const number = Number(value);
  if (isNaN(number) || number === -Infinity) {
    throw new TypeError(`The ${label} value is not a valid end time`);
  }
  return number;
}

export function toPercentage(value: unknown, label: string): number {
  const number = toDouble(value, label);
  if (number < 0 || number > 100) {
    throw domError('IndexSizeError', `The ${label} value must be between 0 and 100`);
  }
  return number;
}

export function enumValue(value: unknown, allowed: readonly string[], old: string): string {
  const text = String(value);
  return allowed.includes(text) ? text : old;
}
