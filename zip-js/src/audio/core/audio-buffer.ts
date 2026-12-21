// The single-precision rounding the specification's arithmetic uses. Every
// stored sample and every computed parameter value goes through this, so a
// test that compares against float32 reference math sees the same numbers.
function toFloat(value: unknown, message?: string): number {
  var number = Number(value);
  if (!isFinite(number) || !isFinite(Math.fround(number))) {
    throw audioTypeError(message || 'The provided value is not finite');
  }
  return Math.fround(number);
}

function f32(value: number): number {
  return Math.fround(value);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && (typeof value === 'object' || typeof value === 'function');
}

// Installs an event handler IDL attribute, such as `onended`, on one
// prototype. The setter keeps the handler as a listener of `type` so the
// shared event dispatcher runs it.
interface AudioHandlerHolder {
  [key: string]: unknown;
  removeEventListener(type: string, listener: unknown): void;
  addEventListener(type: string, listener: unknown): void;
}
function installEventHandlerAttribute(prototype: object, name: string, type: string) {
  var slot = '__handler_' + name;
  Object.defineProperty(prototype, name, {
    get: function (this: AudioHandlerHolder) {
      return this[slot] === undefined ? null : this[slot];
    },
    set: function (this: AudioHandlerHolder, value: unknown) {
      var handler = typeof value === 'function' ? value : null;
      var previous = this[slot];
      if (previous) {
        this.removeEventListener(type, previous);
      }
      this[slot] = handler;
      if (handler) {
        this.addEventListener(type, handler);
      }
    },
    configurable: true
  });
}

// Reads one dictionary member, `undefined` when the dictionary is absent.
function dictMember(options: unknown, name: string): unknown {
  if (!isObject(options)) {
    return undefined;
  }
  return options[name];
}

function hasMember(options: unknown, name: string): boolean {
  return isObject(options) && name in options;
}

// A view backed by a `SharedArrayBuffer` is not an acceptable curve or copy
// target, because a worker could change it while the audio thread reads it.
function isSharedBufferView(view: unknown): boolean {
  return typeof SharedArrayBuffer === 'function' && (view as { buffer?: unknown }).buffer instanceof SharedArrayBuffer;
}

// A Web Audio curve value: a `Float32Array` or a WebIDL `sequence<float>`.
// The values are copied so a later page write does not change a scheduled
// automation, and every value must be finite.
function toCurveValues(values: unknown, message?: string) {
  var length: number;
  var source: ArrayLike<number>;
  if (values instanceof Float32Array) {
    if (isSharedBufferView(values)) {
      throw audioTypeError('The curve shares its buffer');
    }
    source = values;
    length = values.length;
  } else if (Array.isArray(values) || (typeof ArrayBuffer === 'function' && ArrayBuffer.isView(values))) {
    if (isSharedBufferView(values)) {
      throw audioTypeError('The curve shares its buffer');
    }
    source = values as unknown as ArrayLike<number>;
    length = toULong((values as unknown as ArrayLike<number>).length);
  } else {
    throw audioTypeError(message || 'The curve is not a sequence of numbers');
  }
  var copy = new Float32Array(length);
  for (var index = 0; index < length; ++index) {
    var number = Number(source[index]);
    if (!isFinite(number)) {
      throw audioTypeError(message || 'The curve holds a non-finite value');
    }
    copy[index] = f32(number);
  }
  return copy;
}

// An `AudioBuffer`: the channels are `Float32Array`s the page holds, so a
// write through `getChannelData` is visible to the renderer at once.
interface AudioBufferInstance {
  readonly numberOfChannels: number;
  readonly length: number;
  readonly sampleRate: number;
  readonly duration: number;
  _channels: Float32Array[];
  _length: number;
  _sampleRate: number;
  getChannelData(channel: unknown): Float32Array;
  copyFromChannel(destination: unknown, channelNumber: unknown, bufferOffset?: unknown): void;
  copyToChannel(source: unknown, channelNumber: unknown, bufferOffset?: unknown): void;
}
function AudioBuffer(this: AudioBufferInstance, options: unknown) {
  if (!isObject(options)) {
    throw audioTypeError("Failed to construct 'AudioBuffer': the provided value is not of type 'AudioBufferOptions'");
  }
  if (!hasMember(options, 'length') || !hasMember(options, 'sampleRate')) {
    throw audioTypeError("Failed to construct 'AudioBuffer': required member 'length' is not present");
  }
  var channels = toULong(dictMember(options, 'numberOfChannels') === undefined
      ? 1
      : dictMember(options, 'numberOfChannels'));
  var length = toULong((options as { length?: unknown }).length);
  var rate = Number((options as { sampleRate?: unknown }).sampleRate);
  if (channels < 1 || channels > MAX_CHANNELS || length < 1 || !(rate >= MIN_SAMPLE_RATE && rate <= MAX_SAMPLE_RATE)) {
    throw audioDomError('NotSupportedError', 'The buffer is not supported');
  }
  var data: Float32Array[] = [];
  for (var index = 0; index < channels; ++index) {
    data.push(new Float32Array(length));
  }
  this._channels = data;
  this._length = length;
  this._sampleRate = rate;
}

Object.defineProperty(AudioBuffer.prototype, 'numberOfChannels', {
  get: function (this: AudioBufferInstance) { return this._channels.length; }, configurable: true
});
Object.defineProperty(AudioBuffer.prototype, 'length', {
  get: function (this: AudioBufferInstance) { return this._length; }, configurable: true
});
Object.defineProperty(AudioBuffer.prototype, 'sampleRate', {
  get: function (this: AudioBufferInstance) { return this._sampleRate; }, configurable: true
});
Object.defineProperty(AudioBuffer.prototype, 'duration', {
  get: function (this: AudioBufferInstance) { return this._length / this._sampleRate; }, configurable: true
});
Object.defineProperty(AudioBuffer.prototype, 'getChannelData', {
  value: function getChannelData(this: AudioBufferInstance, channel: unknown) {
    var index = toULong(channel);
    if (index >= this._channels.length) {
      throw audioDomError('IndexSizeError', 'The channel index is out of range');
    }
    return this._channels[index]!;
  },
  writable: true, configurable: true
});
Object.defineProperty(AudioBuffer.prototype, 'copyFromChannel', {
  value: function copyFromChannel(this: AudioBufferInstance, destination: unknown, channelNumber: unknown, bufferOffset: unknown) {
    var source = this._channels[toULong(channelNumber)];
    if (source === undefined) {
      throw audioDomError('IndexSizeError', 'The channel index is out of range');
    }
    if (!(destination instanceof Float32Array) || isSharedBufferView(destination)) {
      throw audioTypeError('The destination is not a Float32Array');
    }
    var offset = bufferOffset === undefined ? 0 : toULong(bufferOffset);
    var count = Math.min(destination.length, source.length - offset);
    if (count < 0) {
      count = 0;
    }
    for (var index = 0; index < count; ++index) {
      destination[index] = source[offset + index]!;
    }
  },
  writable: true, configurable: true
});
Object.defineProperty(AudioBuffer.prototype, 'copyToChannel', {
  value: function copyToChannel(this: AudioBufferInstance, source: unknown, channelNumber: unknown, bufferOffset: unknown) {
    var target = this._channels[toULong(channelNumber)];
    if (target === undefined) {
      throw audioDomError('IndexSizeError', 'The channel index is out of range');
    }
    if (!(source instanceof Float32Array) || isSharedBufferView(source)) {
      throw audioTypeError('The source is not a Float32Array');
    }
    var offset = bufferOffset === undefined ? 0 : toULong(bufferOffset);
    var count = Math.min(source.length, target.length - offset);
    if (count < 0) {
      count = 0;
    }
    for (var index = 0; index < count; ++index) {
      target[offset + index] = source[index]!;
    }
  },
  writable: true, configurable: true
});
Object.defineProperty(AudioBuffer.prototype, Symbol.toStringTag, {
  value: 'AudioBuffer', configurable: true
});

// Acquires the content of a buffer for a source or a convolver: the channel
// data is copied so a later write through an old channel view does not change
// the audio the node renders.
function acquireAudioBuffer(buffer: AudioBufferInstance | null | undefined): void {
  if (buffer === null || buffer === undefined) {
    return;
  }
  var copies: Float32Array[] = [];
  for (var index = 0; index < buffer._channels.length; ++index) {
    var original = buffer._channels[index]!;
    if (original.length === 0 && buffer._length > 0) {
      copies.push(new Float32Array(buffer._length));
    } else {
      copies.push(new Float32Array(original));
    }
  }
  buffer._channels = copies;
}

