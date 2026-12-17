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
function audioNewParam(node, name, defaultValue, minValue, maxValue, rate, fixed) {
  __audioParamConstructing = true;
  try {
    return new AudioParam(node, name, defaultValue, minValue, maxValue, rate, fixed);
  } finally {
    __audioParamConstructing = false;
  }
}

function audioTypeError(message) {
  return new TypeError(message);
}

function audioRangeError(message) {
  return new RangeError(message);
}

function audioDomError(name, message) {
  var error = new DOMException(message || name, name);
  return error;
}

// A WebIDL `unsigned long`: a negative or fractional value wraps, a value
// past the end clamps.
function toULong(value) {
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

function toFiniteNumber(value, message) {
  var number = Number(value);
  if (!isFinite(number)) {
    throw audioTypeError(message || 'The provided value is not finite');
  }
  return number;
}

// The single-precision rounding the specification's arithmetic uses. Every
// stored sample and every computed parameter value goes through this, so a
// test that compares against float32 reference math sees the same numbers.
function toFloat(value, message) {
  var number = Number(value);
  if (!isFinite(number) || !isFinite(Math.fround(number))) {
    throw audioTypeError(message || 'The provided value is not finite');
  }
  return Math.fround(number);
}

function f32(value) {
  return Math.fround(value);
}

function isObject(value) {
  return value !== null && (typeof value === 'object' || typeof value === 'function');
}

// Installs an event handler IDL attribute, such as `onended`, on one
// prototype. The setter keeps the handler as a listener of `type` so the
// shared event dispatcher runs it.
function installEventHandlerAttribute(prototype, name, type) {
  var slot = '__handler_' + name;
  Object.defineProperty(prototype, name, {
    get: function () {
      return this[slot] === undefined ? null : this[slot];
    },
    set: function (value) {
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
function dictMember(options, name) {
  if (!isObject(options)) {
    return undefined;
  }
  return options[name];
}

function hasMember(options, name) {
  return isObject(options) && name in options;
}

// A view backed by a `SharedArrayBuffer` is not an acceptable curve or copy
// target, because a worker could change it while the audio thread reads it.
function isSharedBufferView(view) {
  return typeof SharedArrayBuffer === 'function' && view.buffer instanceof SharedArrayBuffer;
}

// A Web Audio curve value: a `Float32Array` or a WebIDL `sequence<float>`.
// The values are copied so a later page write does not change a scheduled
// automation, and every value must be finite.
function toCurveValues(values, message) {
  var length;
  var source;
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
    source = values;
    length = toULong(values.length);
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
function AudioBuffer(options) {
  if (!isObject(options)) {
    throw audioTypeError("Failed to construct 'AudioBuffer': the provided value is not of type 'AudioBufferOptions'");
  }
  if (!hasMember(options, 'length') || !hasMember(options, 'sampleRate')) {
    throw audioTypeError("Failed to construct 'AudioBuffer': required member 'length' is not present");
  }
  var channels = toULong(dictMember(options, 'numberOfChannels') === undefined
      ? 1
      : dictMember(options, 'numberOfChannels'));
  var length = toULong(options.length);
  var rate = Number(options.sampleRate);
  if (channels < 1 || channels > MAX_CHANNELS || length < 1 || !(rate >= MIN_SAMPLE_RATE && rate <= MAX_SAMPLE_RATE)) {
    throw audioDomError('NotSupportedError', 'The buffer is not supported');
  }
  var data = [];
  for (var index = 0; index < channels; ++index) {
    data.push(new Float32Array(length));
  }
  this._channels = data;
  this._length = length;
  this._sampleRate = rate;
}

Object.defineProperty(AudioBuffer.prototype, 'numberOfChannels', {
  get: function () { return this._channels.length; }, configurable: true
});
Object.defineProperty(AudioBuffer.prototype, 'length', {
  get: function () { return this._length; }, configurable: true
});
Object.defineProperty(AudioBuffer.prototype, 'sampleRate', {
  get: function () { return this._sampleRate; }, configurable: true
});
Object.defineProperty(AudioBuffer.prototype, 'duration', {
  get: function () { return this._length / this._sampleRate; }, configurable: true
});
Object.defineProperty(AudioBuffer.prototype, 'getChannelData', {
  value: function getChannelData(channel) {
    var index = toULong(channel);
    if (index >= this._channels.length) {
      throw audioDomError('IndexSizeError', 'The channel index is out of range');
    }
    return this._channels[index];
  },
  writable: true, configurable: true
});
Object.defineProperty(AudioBuffer.prototype, 'copyFromChannel', {
  value: function copyFromChannel(destination, channelNumber, bufferOffset) {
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
      destination[index] = source[offset + index];
    }
  },
  writable: true, configurable: true
});
Object.defineProperty(AudioBuffer.prototype, 'copyToChannel', {
  value: function copyToChannel(source, channelNumber, bufferOffset) {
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
      target[offset + index] = source[index];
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
function acquireAudioBuffer(buffer) {
  if (buffer === null || buffer === undefined) {
    return;
  }
  var copies = [];
  for (var index = 0; index < buffer._channels.length; ++index) {
    var original = buffer._channels[index];
    if (original.length === 0 && buffer._length > 0) {
      copies.push(new Float32Array(buffer._length));
    } else {
      copies.push(new Float32Array(original));
    }
  }
  buffer._channels = copies;
}

// The channel mixing rules of the specification, in place.
function computeNumberOfChannels(connections, channelCount, mode) {
  if (mode === 'explicit') {
    return channelCount;
  }
  var computed = 1;
  for (var index = 0; index < connections.length; ++index) {
    computed = Math.max(computed, connections[index]);
  }
  if (mode === 'clamped-max') {
    computed = Math.min(computed, channelCount);
  }
  return computed;
}

function discreteSum(input, output) {
  var count = Math.min(input.numberOfChannels, output.numberOfChannels);
  for (var channel = 0; channel < count; ++channel) {
    var from = input.getChannelData(channel);
    var into = output.getChannelData(channel);
    for (var index = 0; index < into.length; ++index) {
      into[index] = f32(into[index] + from[index]);
    }
  }
}

function speakersSum(input, output) {
  var inCount = input.numberOfChannels;
  var outCount = output.numberOfChannels;
  var length = output.length;
  var index;
  if (inCount === outCount) {
    for (var channel = 0; channel < outCount; ++channel) {
      var from = input.getChannelData(channel);
      var into = output.getChannelData(channel);
      for (index = 0; index < length; ++index) {
        into[index] = f32(into[index] + from[index]);
      }
    }
    return;
  }
  if (inCount < outCount) {
    // Up-mixing.
    if ((inCount === 1 && (outCount === 2 || outCount === 4))) {
      var mono = input.getChannelData(0);
      var left = output.getChannelData(0);
      var right = output.getChannelData(1);
      for (index = 0; index < length; ++index) {
        left[index] = f32(left[index] + mono[index]);
        right[index] = f32(right[index] + mono[index]);
      }
      return;
    }
    if (inCount === 1 && outCount === 6) {
      var center = input.getChannelData(0);
      var middle = output.getChannelData(2);
      for (index = 0; index < length; ++index) {
        middle[index] = f32(middle[index] + center[index]);
      }
      return;
    }
    if ((inCount === 2 && (outCount === 4 || outCount === 6))) {
      var inLeft = input.getChannelData(0);
      var inRight = input.getChannelData(1);
      var outLeft = output.getChannelData(0);
      var outRight = output.getChannelData(1);
      for (index = 0; index < length; ++index) {
        outLeft[index] = f32(outLeft[index] + inLeft[index]);
        outRight[index] = f32(outRight[index] + inRight[index]);
      }
      return;
    }
    if (inCount === 4 && outCount === 6) {
      var quad0 = input.getChannelData(0);
      var quad1 = input.getChannelData(1);
      var quad2 = input.getChannelData(2);
      var quad3 = input.getChannelData(3);
      var six0 = output.getChannelData(0);
      var six1 = output.getChannelData(1);
      var six4 = output.getChannelData(4);
      var six5 = output.getChannelData(5);
      for (index = 0; index < length; ++index) {
        six0[index] = f32(six0[index] + quad0[index]);
        six1[index] = f32(six1[index] + quad1[index]);
        six4[index] = f32(six4[index] + quad2[index]);
        six5[index] = f32(six5[index] + quad3[index]);
      }
      return;
    }
    discreteSum(input, output);
    return;
  }
  // Down-mixing.
  if (inCount === 2 && outCount === 1) {
    var pair0 = input.getChannelData(0);
    var pair1 = input.getChannelData(1);
    var monoOut = output.getChannelData(0);
    for (index = 0; index < length; ++index) {
      monoOut[index] = f32(monoOut[index] + 0.5 * (pair0[index] + pair1[index]));
    }
    return;
  }
  if (inCount === 4 && outCount === 1) {
    var four0 = input.getChannelData(0);
    var four1 = input.getChannelData(1);
    var four2 = input.getChannelData(2);
    var four3 = input.getChannelData(3);
    var fourOut = output.getChannelData(0);
    for (index = 0; index < length; ++index) {
      fourOut[index] = f32(fourOut[index] + 0.25 * (four0[index] + four1[index] + four2[index] + four3[index]));
    }
    return;
  }
  if (inCount === 6 && outCount === 1) {
    var sixIn0 = input.getChannelData(0);
    var sixIn1 = input.getChannelData(1);
    var sixIn2 = input.getChannelData(2);
    var sixIn4 = input.getChannelData(4);
    var sixIn5 = input.getChannelData(5);
    var sixOut = output.getChannelData(0);
    var scale = Math.sqrt(0.5);
    for (index = 0; index < length; ++index) {
      sixOut[index] = f32(sixOut[index] + scale * (sixIn0[index] + sixIn1[index]) + sixIn2[index] + 0.5 * (sixIn4[index] + sixIn5[index]));
    }
    return;
  }
  if (inCount === 4 && outCount === 2) {
    var quadTo2L = input.getChannelData(0);
    var quadTo2R = input.getChannelData(1);
    var quadTo2SL = input.getChannelData(2);
    var quadTo2SR = input.getChannelData(3);
    var quadOutL = output.getChannelData(0);
    var quadOutR = output.getChannelData(1);
    for (index = 0; index < length; ++index) {
      quadOutL[index] = f32(quadOutL[index] + 0.5 * (quadTo2L[index] + quadTo2SL[index]));
      quadOutR[index] = f32(quadOutR[index] + 0.5 * (quadTo2R[index] + quadTo2SR[index]));
    }
    return;
  }
  if (inCount === 6 && outCount === 2) {
    var surround0 = input.getChannelData(0);
    var surround1 = input.getChannelData(1);
    var surround2 = input.getChannelData(2);
    var surround4 = input.getChannelData(4);
    var surround5 = input.getChannelData(5);
    var surroundL = output.getChannelData(0);
    var surroundR = output.getChannelData(1);
    var surroundScale = Math.sqrt(0.5);
    for (index = 0; index < length; ++index) {
      surroundL[index] = f32(surroundL[index] + surround0[index] + surroundScale * (surround2[index] + surround4[index]));
      surroundR[index] = f32(surroundR[index] + surround1[index] + surroundScale * (surround2[index] + surround5[index]));
    }
    return;
  }
  if (inCount === 6 && outCount === 4) {
    var surroundQuad0 = input.getChannelData(0);
    var surroundQuad1 = input.getChannelData(1);
    var surroundQuad2 = input.getChannelData(2);
    var surroundQuad4 = input.getChannelData(4);
    var surroundQuad5 = input.getChannelData(5);
    var surroundOut0 = output.getChannelData(0);
    var surroundOut1 = output.getChannelData(1);
    var surroundOut2 = output.getChannelData(2);
    var surroundOut3 = output.getChannelData(3);
    var quadScale = Math.sqrt(0.5);
    for (index = 0; index < length; ++index) {
      surroundOut0[index] = f32(surroundOut0[index] + surroundQuad0[index] + quadScale * surroundQuad2[index]);
      surroundOut1[index] = f32(surroundOut1[index] + surroundQuad1[index] + quadScale * surroundQuad2[index]);
      surroundOut2[index] = f32(surroundOut2[index] + surroundQuad4[index]);
      surroundOut3[index] = f32(surroundOut3[index] + surroundQuad5[index]);
    }
    return;
  }
  discreteSum(input, output);
}

// Sums one rendered input into an output of the node's computed channel
// count, honouring the node's interpretation.
function mixInto(input, output, interpretation) {
  if (input.numberOfChannels === output.numberOfChannels) {
    if (interpretation === 'discrete') {
      discreteSum(input, output);
    } else {
      speakersSum(input, output);
    }
    return;
  }
  if (interpretation === 'discrete') {
    discreteSum(input, output);
  } else {
    speakersSum(input, output);
  }
}

// An `AudioParam`. The intrinsic value, the timeline and the nominal range
// live here; a node reads `valueAt` once per sample or once per quantum.
function AudioParam(node, name, defaultValue, minValue, maxValue, rate, fixed) {
  if (__audioParamConstructing !== true) {
    throw audioTypeError("Illegal constructor");
  }
  this._node = node;
  this._name = name;
  this._defaultValue = defaultValue;
  this._minValue = minValue;
  this._maxValue = maxValue;
  this._rate = rate;
  this._fixed = fixed === true;
  this._intrinsic = f32(defaultValue);
  this._events = [];
  this._inputs = [];
  this._samples = null;
  this._blockValue = undefined;
  if (node && node._params) {
    node._params.push(this);
  }
}

AudioParam.prototype.constructor = AudioParam;
AudioParam.prototype._clamp = function (value) {
  if (value !== value) {
    return this._defaultValue;
  }
  if (value < this._minValue) {
    return this._minValue;
  }
  if (value > this._maxValue) {
    return this._maxValue;
  }
  return value;
};

Object.defineProperty(AudioParam.prototype, 'defaultValue', {
  get: function () { return this._defaultValue; }, configurable: true
});
Object.defineProperty(AudioParam.prototype, 'minValue', {
  get: function () { return this._minValue; }, configurable: true
});
Object.defineProperty(AudioParam.prototype, 'maxValue', {
  get: function () { return this._maxValue; }, configurable: true
});
Object.defineProperty(AudioParam.prototype, 'automationRate', {
  get: function () { return this._rate; },
  set: function (value) {
    if (value !== 'a-rate' && value !== 'k-rate') {
      throw audioTypeError('The provided value is not a valid automation rate');
    }
    if (this._fixed) {
      throw audioDomError('InvalidStateError', 'The automation rate is fixed');
    }
    this._rate = value;
  },
  configurable: true
});
Object.defineProperty(AudioParam.prototype, 'value', {
  get: function () {
    var context = this._node && this._node._context;
    if (this._events.length === 0 || !context) {
      return this._clamp(this._intrinsic);
    }
    return this._clamp(this.valueAt(context._renderTime));
  },
  set: function (value) {
    var number = toFiniteNumber(value, 'The provided value is not finite');
    var context = this._node && this._node._context;
    var time = context ? context._renderTime : 0;
    if (this._curveAt(time) !== null) {
      throw audioDomError('NotSupportedError', 'The parameter is automated by a curve');
    }
    this._intrinsic = f32(number);
    // A write while events exist inserts a `setValueAtTime` at the current
    // time, as the specification's value setter does.
    if (this._events.length > 0) {
      this._insert({ type: 'set', time: time, value: number });
    }
  },
  configurable: true
});

AudioParam.prototype._curveAt = function (time) {
  for (var index = 0; index < this._events.length; ++index) {
    var event = this._events[index];
    if (event.type === 'curve' && time >= event.time && time < event.time + event.duration) {
      return event;
    }
  }
  return null;
};

AudioParam.prototype._insert = function (event) {
  var events = this._events;
  var index = 0;
  while (index < events.length && events[index].time <= event.time) {
    ++index;
  }
  events.splice(index, 0, event);
};

// The value of the timeline at `time`, considering only the events before
// `limit` (exclusive), so a ramp can ask for the value its own start.
AudioParam.prototype.valueAt = function (time) {
  return this._valueBefore(this._events.length, time);
};

AudioParam.prototype._valueOfEvent = function (events, index, time) {
  var event = events[index];
  switch (event.type) {
    case 'set':
      return this._clamp(f32(event.value));
    case 'curve':
      return this._clamp(f32(event.values[event.values.length - 1]));
    case 'linear':
    case 'exponential':
      return this._clamp(f32(event.value));
    case 'target': {
      var startValue = this._valueBefore(index, event.time);
      if (event.timeConstant <= 0) {
        return this._clamp(f32(event.value));
      }
      var elapsed = time - event.time;
      var value = event.value + (startValue - event.value) * Math.exp(-elapsed / event.timeConstant);
      return this._clamp(f32(value));
    }
    default:
      return this._clamp(f32(this._intrinsic));
  }
};

AudioParam.prototype._rampValue = function (event, startValue, startTime, time) {
  var span = event.time - startTime;
  if (span <= 0) {
    return this._clamp(f32(event.value));
  }
  var ratio = (time - startTime) / span;
  if (ratio < 0) {
    ratio = 0;
  }
  if (ratio > 1) {
    ratio = 1;
  }
  if (event.type === 'linear') {
    return this._clamp(f32(startValue + f32((event.value - startValue) * ratio)));
  }
  // An exponential ramp with a zero or opposite-signed start holds the start
  // value until the ramp end, where the timeline jumps to the end value.
  var start = f32(startValue);
  var end = f32(event.value);
  if (start === 0 || end === 0 || (start < 0) !== (end < 0)) {
    return this._clamp(start);
  }
  return this._clamp(f32(start * Math.pow(end / start, ratio)));
};

AudioParam.prototype._valueBefore = function (limit, time) {
  var events = this._events;
  var index;
  for (index = 0; index < limit; ++index) {
    var curved = events[index];
    if (curved.type === 'curve' && time >= curved.time && time < curved.time + curved.duration) {
      var overridden = false;
      for (var later = index + 1; later < limit; ++later) {
        if (events[later].time <= time) {
          overridden = true;
          break;
        }
      }
      if (overridden) {
        continue;
      }
      var count = curved.values.length;
      var position = (time - curved.time) / curved.duration * (count - 1);
      var lower = Math.floor(position);
      if (lower < 0) {
        return this._clamp(f32(curved.values[0]));
      }
      if (lower >= count - 1) {
        return this._clamp(f32(curved.values[count - 1]));
      }
      var upper = lower + 1;
      var fraction = position - lower;
      return this._clamp(f32(curved.values[lower] * (1 - fraction) + curved.values[upper] * fraction));
    }
  }
  var last = -1;
  for (index = 0; index < limit; ++index) {
    if (events[index].time <= time) {
      last = index;
    } else {
      break;
    }
  }
  if (last + 1 < limit) {
    var next = events[last + 1];
    if ((next.type === 'linear' || next.type === 'exponential') && time < next.time) {
      var startTime = 0;
      var startValue = this._clamp(f32(this._intrinsic));
      if (last >= 0) {
        var previousEvent = events[last];
        startTime = previousEvent.type === 'curve'
            ? previousEvent.time + previousEvent.duration
            : previousEvent.time;
        startValue = this._valueOfEvent(events, last, startTime);
      }
      if (time >= startTime) {
        return this._rampValue(next, startValue, startTime, time);
      }
      if (last >= 0) {
        return this._valueOfEvent(events, last, time);
      }
      return this._clamp(f32(this._intrinsic));
    }
  }
  if (last < 0) {
    return this._clamp(f32(this._intrinsic));
  }
  return this._valueOfEvent(events, last, time);
};

// A per-sample reader for a-rate parameters. The renderer calls it inside
// the quantum; k-rate nodes call `valueAt` once instead.
AudioParam.prototype.sampleValue = function (frame, sampleRate) {
  if (this._samples !== null && this._samples !== undefined) {
    return this._samples[frame];
  }
  if (this._rate === 'k-rate' && this._blockValue !== undefined) {
    return this._blockValue;
  }
  var context = this._node && this._node._context;
  if (!context) {
    return this._clamp(this._intrinsic);
  }
  return this.valueAt((context._quantumStart + frame) / sampleRate);
};

AudioParam.prototype._checkCurveOverlap = function (time, duration) {
  var end = time + duration;
  var events = this._events;
  for (var index = 0; index < events.length; ++index) {
    var event = events[index];
    if (event.type === 'curve') {
      var curveEnd = event.time + event.duration;
      if (time < curveEnd && event.time < end) {
        throw audioDomError('NotSupportedError', 'The curve overlaps another curve');
      }
      continue;
    }
    if (event.time > time && event.time < end) {
      throw audioDomError('NotSupportedError', 'The curve overlaps an automation event');
    }
  }
};

AudioParam.prototype._effectiveTime = function (time) {
  var context = this._node && this._node._context;
  if (time >= 0 && context && time < context._renderTime) {
    return context._renderTime;
  }
  return time;
};

AudioParam.prototype.setValueAtTime = function (value, startTime) {
  var number = toFiniteNumber(value, 'The provided value is not finite');
  var time = this._effectiveTime(toFiniteNumber(startTime, 'The provided time is not finite'));
  if (time < 0) {
    throw audioRangeError('The provided time is negative');
  }
  if (this._curveAt(time) !== null) {
    throw audioDomError('NotSupportedError', 'The parameter is automated by a curve');
  }
  this._insert({ type: 'set', time: time, value: number });
  return this;
};

AudioParam.prototype.linearRampToValueAtTime = function (value, endTime) {
  var number = toFiniteNumber(value, 'The provided value is not finite');
  var time = this._effectiveTime(toFiniteNumber(endTime, 'The provided time is not finite'));
  if (time < 0) {
    throw audioRangeError('The provided time is negative');
  }
  if (this._curveAt(time) !== null) {
    throw audioDomError('NotSupportedError', 'The parameter is automated by a curve');
  }
  this._insert({ type: 'linear', time: time, startTime: this._previousTime(time), value: number });
  return this;
};

AudioParam.prototype.exponentialRampToValueAtTime = function (value, endTime) {
  var number = toFiniteNumber(value, 'The provided value is not finite');
  var time = this._effectiveTime(toFiniteNumber(endTime, 'The provided time is not finite'));
  if (time < 0) {
    throw audioRangeError('The provided time is negative');
  }
  if (this._curveAt(time) !== null) {
    throw audioDomError('NotSupportedError', 'The parameter is automated by a curve');
  }
  if (f32(number) === 0) {
    throw audioRangeError('The exponential ramp value must be non-zero');
  }
  this._insert({ type: 'exponential', time: time, startTime: this._previousTime(time), value: number });
  return this;
};

AudioParam.prototype.setTargetAtTime = function (target, startTime, timeConstant) {
  var value = toFiniteNumber(target, 'The provided target is not finite');
  var time = this._effectiveTime(toFiniteNumber(startTime, 'The provided time is not finite'));
  var constant = toFiniteNumber(timeConstant, 'The provided time constant is not finite');
  if (time < 0 || constant < 0) {
    throw audioRangeError('The provided time is negative');
  }
  if (this._curveAt(time) !== null) {
    throw audioDomError('NotSupportedError', 'The parameter is automated by a curve');
  }
  this._insert({ type: 'target', time: time, value: value, timeConstant: constant });
  return this;
};

AudioParam.prototype.setValueCurveAtTime = function (values, startTime, duration) {
  var curve = toCurveValues(values, 'The curve holds a non-finite value');
  var time = this._effectiveTime(toFiniteNumber(startTime, 'The provided time is not finite'));
  var span = toFiniteNumber(duration, 'The provided duration is not finite');
  if (time < 0) {
    throw audioRangeError('The provided time is negative');
  }
  if (span <= 0) {
    throw audioRangeError('The provided duration is not positive');
  }
  if (curve.length < 2) {
    throw audioDomError('InvalidStateError', 'The curve has too few values');
  }
  this._checkCurveOverlap(time, span);
  this._insert({ type: 'curve', time: time, duration: span, values: curve });
  return this;
};

AudioParam.prototype.cancelScheduledValues = function (cancelTime) {
  var time = toFiniteNumber(cancelTime, 'The provided time is not finite');
  if (time < 0) {
    throw audioRangeError('The provided time is negative');
  }
  var kept = [];
  for (var index = 0; index < this._events.length; ++index) {
    var event = this._events[index];
    if (event.type === 'curve') {
      if (event.time + event.duration <= time) {
        kept.push(event);
      }
      continue;
    }
    if (event.time < time) {
      kept.push(event);
    }
  }
  this._events = kept;
  return this;
};

AudioParam.prototype.cancelAndHoldAtTime = function (cancelTime) {
  var time = toFiniteNumber(cancelTime, 'The provided time is not finite');
  if (time < 0) {
    throw audioRangeError('The provided time is negative');
  }
  var events = this._events;
  var boundary = events.length;
  for (var index = 0; index < events.length; ++index) {
    if (events[index].time >= time) {
      boundary = index;
      break;
    }
  }
  var next = boundary < events.length ? events[boundary] : null;
  var heldLimit = boundary;
  var kind = 'set';
  if (next !== null && (next.type === 'linear' || next.type === 'exponential')) {
    heldLimit = boundary + 1;
    if (next.time > time) {
      kind = next.type;
    }
  }
  var held = this._valueBefore(heldLimit, time);
  var kept = [];
  for (var keptIndex = 0; keptIndex < events.length; ++keptIndex) {
    if (events[keptIndex].time < time) {
      kept.push(events[keptIndex]);
    }
  }
  this._events = kept;
  this._insert({ type: kind, time: time, value: held });
  return this;
};

// The time the ramp that ends at `time` starts from: the time of the event
// before it, or 0 when there is none.
AudioParam.prototype._previousTime = function (time) {
  var previous = 0;
  for (var index = 0; index < this._events.length; ++index) {
    var event = this._events[index];
    if (event.time < time && event.time > previous) {
      previous = event.time;
    }
  }
  return previous;
};

Object.defineProperty(AudioParam.prototype, Symbol.toStringTag, {
  value: 'AudioParam', configurable: true
});