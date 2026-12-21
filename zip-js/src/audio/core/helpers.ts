(function () {
'use strict';
if ((globalThis as unknown as { __zipAudioClasses: boolean }).__zipAudioClasses === true) { return; }
(globalThis as unknown as { __zipAudioClasses: boolean }).__zipAudioClasses = true;
// The Web Audio core: `AudioBuffer`, `AudioParam` with its timeline, the
// channel mixing rules and the small numeric helpers every node shares.
// The classes are installed by `audio.rs`; nothing here reads a file.

var QUANTUM = 128;
var MAX_CHANNELS = 32;
var MIN_SAMPLE_RATE = 3000;
var MAX_SAMPLE_RATE = 768000;
var MOST_POSITIVE_FLOAT = 3.4028234663852886e38;

// Creation tokens for interfaces that have no public constructor in WebIDL.
var __audioInternal = {};
var __audioParamConstructing = false;
function audioNewParam(node: unknown, name: string, defaultValue: number, minValue: number, maxValue: number, rate: string, fixed: boolean): AudioParam {
  __audioParamConstructing = true;
  try {
    return new (AudioParam as unknown as new (node: unknown, name: string, defaultValue: number, minValue: number, maxValue: number, rate: string, fixed: boolean) => AudioParam)(node, name, defaultValue, minValue, maxValue, rate, fixed);
  } finally {
    __audioParamConstructing = false;
  }
}

function audioTypeError(message: string): TypeError {
  return new TypeError(message);
}

function audioRangeError(message: string): RangeError {
  return new RangeError(message);
}

function audioDomError(name: string, message?: string): DOMException {
  var error = new DOMException(message || name, name);
  return error;
}

// A WebIDL `unsigned long`: a negative or fractional value wraps, a value
// past the end clamps.
function toULong(value: unknown): number {
  var number = Number(value);
  if (number !== number || number === 0) {
    return 0;
  }
  if (number === Infinity || number >= 4294967295) {
    return 4294967295;
  }
  if (number === -Infinity || number <= 0) {
    return 4294967295;
  }
  number = Math.floor(number);
  if (number < 0) {
    number += 4294967296;
  }
  return number % 4294967296;
}

function toFiniteNumber(value: unknown, message?: string): number {
  var number = Number(value);
  if (!isFinite(number)) {
    throw audioTypeError(message || 'The provided value is not finite');
  }
  return number;
}

