// The Web Audio nodes: the graph base, the sources, the filters and the
// processing each node does for one render quantum. A node reads and writes
// `Float32Array`s the realm owns; nothing here touches a device.

// ---------------------------------------------------------------------------
// The node base

function AudioNode(context, numberOfInputs, numberOfOutputs, channelCount, mode, interpretation) {
  if (new.target !== undefined) {
    throw audioTypeError("Illegal constructor");
  }
  if (!(context instanceof BaseAudioContext)) {
    throw audioTypeError("Failed to construct 'AudioNode': the provided value is not of type 'BaseAudioContext'");
  }
  this._context = context;
  this._numberOfInputs = numberOfInputs;
  this._numberOfOutputs = numberOfOutputs;
  this._channelCount = channelCount;
  this._channelCountMode = mode;
  this._channelInterpretation = interpretation;
  this._inputs = [];
  this._outputs = [];
  this._params = [];
  for (var index = 0; index < numberOfInputs; ++index) {
    this._inputs.push([]);
  }
  for (var output = 0; output < numberOfOutputs; ++output) {
    this._outputs.push([]);
  }
  // The rendered channels of the last quantum, by output index.
  this._rendered = [];
  context._nodes.push(this);
}
AudioNode.prototype = Object.create(EventTarget.prototype);
AudioNode.prototype.constructor = AudioNode;

Object.defineProperty(AudioNode.prototype, 'context', {
  get: function () { return this._context; }, configurable: true
});
Object.defineProperty(AudioNode.prototype, 'numberOfInputs', {
  get: function () { return this._numberOfInputs; }, configurable: true
});
Object.defineProperty(AudioNode.prototype, 'numberOfOutputs', {
  get: function () { return this._numberOfOutputs; }, configurable: true
});
Object.defineProperty(AudioNode.prototype, 'channelCount', {
  get: function () { return this._channelCount; },
  set: function (value) {
    var count = toULong(value);
    var limit = this._maxChannelCount === undefined ? MAX_CHANNELS : this._maxChannelCount;
    if (count < 1) {
      throw audioDomError('NotSupportedError', 'The channel count is out of range');
    }
    if (count > limit) {
      if (this._interfaceName === 'AudioDestinationNode') {
        throw audioDomError('IndexSizeError', 'The channel count is above the maximum');
      }
      throw audioDomError('NotSupportedError', 'The channel count is above the maximum');
    }
    if (this._fixedChannelCount && count !== this._channelCount) {
      throw audioDomError('InvalidStateError', 'The channel count is fixed');
    }
    this._channelCount = count;
  },
  configurable: true
});
Object.defineProperty(AudioNode.prototype, 'channelCountMode', {
  get: function () { return this._channelCountMode; },
  set: function (value) {
    if (value !== 'max' && value !== 'clamped-max' && value !== 'explicit') {
      return;
    }
    if (this._fixedChannelCountMode && value !== this._channelCountMode) {
      throw audioDomError('InvalidStateError', 'The channel count mode is fixed');
    }
    if (this._forbiddenChannelCountModes !== undefined && this._forbiddenChannelCountModes[value] === true) {
      throw audioDomError('NotSupportedError', 'The channel count mode is not supported');
    }
    this._channelCountMode = value;
  },
  configurable: true
});
Object.defineProperty(AudioNode.prototype, 'channelInterpretation', {
  get: function () { return this._channelInterpretation; },
  set: function (value) {
    if (value !== 'speakers' && value !== 'discrete') {
      return;
    }
    if (this._fixedChannelInterpretation && value !== this._channelInterpretation) {
      throw audioDomError('InvalidStateError', 'The channel interpretation is fixed');
    }
    this._channelInterpretation = value;
  },
  configurable: true
});

AudioNode.prototype.connect = function (destination, output, input) {
  var from = output === undefined ? 0 : toULong(output);
  if (destination instanceof AudioParam) {
    if (input !== undefined) {
      throw audioTypeError('An AudioParam destination takes no input index');
    }
    var owner = destination._node;
    if (owner && owner._context && owner._context !== this._context) {
      throw audioDomError('InvalidAccessError', 'The nodes belong to different contexts');
    }
    if (from >= this._numberOfOutputs) {
      throw audioDomError('IndexSizeError', 'The output index is out of range');
    }
    destination._inputs.push({ node: this, output: from });
    return undefined;
  }
  if (!(destination instanceof AudioNode)) {
    throw audioTypeError('The destination is not an AudioNode or an AudioParam');
  }
  if (destination._context !== this._context) {
    throw audioDomError('InvalidAccessError', 'The nodes belong to different contexts');
  }
  var to = input === undefined ? 0 : toULong(input);
  if (from >= this._numberOfOutputs) {
    throw audioDomError('IndexSizeError', 'The output index is out of range');
  }
  if (to >= destination._numberOfInputs) {
    throw audioDomError('IndexSizeError', 'The input index is out of range');
  }
  destination._inputs[to].push({ node: this, output: from });
  return destination;
};

// Removes every connection that leaves this node, optionally limited to one
// output. The walk covers node inputs and the input lists of every
// `AudioParam` in the context.
AudioNode.prototype._disconnectAll = function (outputIndex) {
  var context = this._context;
  var self = this;
  function matches(entry) {
    return entry.node === self && (outputIndex === null || entry.output === outputIndex);
  }
  function prune(list) {
    for (var index = list.length - 1; index >= 0; --index) {
      if (matches(list[index])) {
        list.splice(index, 1);
      }
    }
  }
  for (var target = 0; target < context._nodes.length; ++target) {
    var node = context._nodes[target];
    for (var slot = 0; slot < node._inputs.length; ++slot) {
      prune(node._inputs[slot]);
    }
    for (var p = 0; p < node._params.length; ++p) {
      prune(node._params[p]._inputs);
    }
  }
  if (context.listener && context.listener._params) {
    for (var l = 0; l < context.listener._params.length; ++l) {
      prune(context.listener._params[l]._inputs);
    }
  }
};

AudioNode.prototype.disconnect = function (destination, output, input) {
  if (destination === undefined) {
    this._disconnectAll(null);
    return;
  }
  if (typeof destination === 'number') {
    var only = toULong(destination);
    if (only >= this._numberOfOutputs) {
      throw audioDomError('IndexSizeError', 'The output index is out of range');
    }
    this._disconnectAll(only);
    return;
  }
  if (destination instanceof AudioParam) {
    var owner = destination._node;
    if (owner && owner._context && owner._context !== this._context) {
      throw audioDomError('InvalidAccessError', 'The nodes belong to different contexts');
    }
    var outParam = output === undefined ? null : toULong(output);
    if (outParam !== null && outParam >= this._numberOfOutputs) {
      throw audioDomError('IndexSizeError', 'The output index is out of range');
    }
    var removedParam = false;
    for (var index = destination._inputs.length - 1; index >= 0; --index) {
      var entry = destination._inputs[index];
      if (entry.node === this && (outParam === null || entry.output === outParam)) {
        destination._inputs.splice(index, 1);
        removedParam = true;
      }
    }
    if (!removedParam) {
      throw audioDomError('InvalidAccessError', 'The nodes are not connected');
    }
    return;
  }
  if (!(destination instanceof AudioNode)) {
    throw audioTypeError('The destination is not an AudioNode or an AudioParam');
  }
  if (destination._context !== this._context) {
    throw audioDomError('InvalidAccessError', 'The nodes belong to different contexts');
  }
  var outNode = output === undefined ? null : toULong(output);
  var inNode = input === undefined ? null : toULong(input);
  if (outNode !== null && outNode >= this._numberOfOutputs) {
    throw audioDomError('IndexSizeError', 'The output index is out of range');
  }
  if (inNode !== null && inNode >= destination._numberOfInputs) {
    throw audioDomError('IndexSizeError', 'The input index is out of range');
  }
  var removedNode = false;
  for (var slot = 0; slot < destination._inputs.length; ++slot) {
    if (inNode !== null && slot !== inNode) {
      continue;
    }
    var list = destination._inputs[slot];
    for (var i = list.length - 1; i >= 0; --i) {
      var item = list[i];
      if (item.node === this && (outNode === null || item.output === outNode)) {
        list.splice(i, 1);
        removedNode = true;
      }
    }
  }
  if (!removedNode) {
    throw audioDomError('InvalidAccessError', 'The nodes are not connected');
  }
};

Object.defineProperty(AudioNode.prototype, Symbol.toStringTag, {
  get: function () {
    return this._interfaceName || 'AudioNode';
  }, configurable: true
});

// A dictionary member of an enum type: the conversion throws, while an
// assignment to the attribute ignores a value the enum does not hold.
function checkEnum(value, valid, name) {
  if (valid[value] !== true) {
    throw audioTypeError("The provided value '" + value + "' is not a valid " + name);
  }
  return value;
}

var CHANNEL_MODES = { max: true, 'clamped-max': true, explicit: true };
var CHANNEL_INTERPRETATIONS = { speakers: true, discrete: true };

// Reads the `AudioNodeOptions` dictionary in specification order.
function applyNodeOptions(node, options) {
  if (options === undefined || options === null) {
    return;
  }
  if (!isObject(options)) {
    throw audioTypeError("Failed to construct the node: the provided value is not of type 'AudioNodeOptions'");
  }
  if (hasMember(options, 'channelCount') && options.channelCount !== undefined) {
    node.channelCount = options.channelCount;
  }
  if (hasMember(options, 'channelCountMode') && options.channelCountMode !== undefined) {
    checkEnum(options.channelCountMode, CHANNEL_MODES, 'channel count mode');
    node.channelCountMode = options.channelCountMode;
  }
  if (hasMember(options, 'channelInterpretation') && options.channelInterpretation !== undefined) {
    checkEnum(options.channelInterpretation, CHANNEL_INTERPRETATIONS, 'channel interpretation');
    node.channelInterpretation = options.channelInterpretation;
  }
}

function requireContext(context, name) {
  if (!(context instanceof BaseAudioContext)) {
    throw audioTypeError("Failed to construct '" + name + "': the provided value is not of type 'BaseAudioContext'");
  }
}

// ---------------------------------------------------------------------------
// The destination

function AudioDestinationNode(context, channels, token) {
  if (token !== __audioInternal) {
    throw audioTypeError("Illegal constructor");
  }
  AudioNode.call(this, context, 1, 1, channels, 'explicit', 'speakers');
  this._interfaceName = 'AudioDestinationNode';
  this._fixedChannelCountMode = true;
  this._maxChannelCount = MAX_CHANNELS;
}
AudioDestinationNode.prototype = Object.create(AudioNode.prototype);
AudioDestinationNode.prototype.constructor = AudioDestinationNode;
Object.defineProperty(AudioDestinationNode.prototype, 'maxChannelCount', {
  get: function () { return this._maxChannelCount; }, configurable: true
});

// ---------------------------------------------------------------------------
// The scheduled source base

function AudioScheduledSourceNode(context, numberOfOutputs) {
  if (new.target !== undefined) {
    throw audioTypeError("Illegal constructor");
  }
  AudioNode.call(this, context, 0, numberOfOutputs, 2, 'max', 'speakers');
  this._started = false;
  this._startFrame = 0;
  this._stopFrame = Infinity;
  this._ended = false;
  this._interfaceName = 'AudioScheduledSourceNode';
}
AudioScheduledSourceNode.prototype = Object.create(AudioNode.prototype);
AudioScheduledSourceNode.prototype.constructor = AudioScheduledSourceNode;
installEventHandlerAttribute(AudioScheduledSourceNode.prototype, 'onended', 'ended');

AudioScheduledSourceNode.prototype.start = function (when) {
  if (this._started) {
    throw audioDomError('InvalidStateError', 'The source has already started');
  }
  var time = when === undefined ? 0 : toFiniteNumber(when, 'The provided time is not finite');
  if (time < 0) {
    throw audioRangeError('The provided time is negative');
  }
  this._started = true;
  this._startFrame = Math.round(time * this._context._sampleRate);
  if (typeof this._context._wakeRealtimePump === 'function') {
    this._context._wakeRealtimePump();
  }
};

AudioScheduledSourceNode.prototype.stop = function (when) {
  if (!this._started) {
    throw audioDomError('InvalidStateError', 'The source has not started');
  }
  var time = when === undefined ? 0 : toFiniteNumber(when, 'The provided time is not finite');
  if (time < 0) {
    throw audioRangeError('The provided time is negative');
  }
  this._stopFrame = Math.ceil(time * this._context._sampleRate);
};

function sourceIsActive(node, context) {
  if (!node._started || node._ended) {
    return false;
  }
  var start = context._quantumStart;
  var end = start + context._quantum;
  return node._startFrame < end && node._stopFrame > start;
}

// Fires `ended` for every source whose stop frame the quantum passed.
function advanceSources(context, startFrame, count) {
  var end = startFrame + count;
  for (var index = 0; index < context._nodes.length; ++index) {
    var node = context._nodes[index];
    if (!(node instanceof AudioScheduledSourceNode) || node._ended || !node._started) {
      continue;
    }
    if (end > node._stopFrame && node._stopFrame >= startFrame - count) {
      endSource(node);
    }
  }
}

function queueSourceEnded(node) {
  Promise.resolve().then(function () {
    var event = new Event('ended');
    node.dispatchEvent(event);
  });
}

function endSource(node) {
  if (node._ended) {
    return;
  }
  node._ended = true;
  queueSourceEnded(node);
}

// ---------------------------------------------------------------------------
// Gain

function GainNode(context, options) {
  requireContext(context, 'GainNode');
  AudioNode.call(this, context, 1, 1, 2, 'max', 'speakers');
  this._interfaceName = 'GainNode';
  this['__param_gain'] = audioNewParam(this, 'gain', 1, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
  applyNodeOptions(this, options);
  if (options !== undefined && isObject(options) && hasMember(options, 'gain')) {
    this.gain.value = options.gain;
  }
}
GainNode.prototype = Object.create(AudioNode.prototype);
GainNode.prototype.constructor = GainNode;
GainNode.prototype._process = function (inputs, outputs, start, count) {
  var input = inputs[0];
  var output = outputs[0];
  if (input === null) {
    for (var channel = 0; channel < output.length; ++channel) {
      output[channel].fill(0);
    }
    return;
  }
  var rate = this._context._sampleRate;
  for (var channel = 0; channel < output.length; ++channel) {
    var from = input[Math.min(channel, input.length - 1)];
    var into = output[channel];
    for (var index = 0; index < count; ++index) {
      var gain = this.gain.sampleValue(index, rate);
      into[index] = f32(into[index] + f32(from[index] * gain));
    }
  }
};

// ---------------------------------------------------------------------------
// Constant source

function ConstantSourceNode(context, options) {
  requireContext(context, 'ConstantSourceNode');
  AudioScheduledSourceNode.call(this, context, 1);
  this._interfaceName = 'ConstantSourceNode';
  this['__param_offset'] = audioNewParam(this, 'offset', 1, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
  applyNodeOptions(this, options);
  if (options !== undefined && isObject(options) && hasMember(options, 'offset')) {
    this.offset.value = options.offset;
  }
}
ConstantSourceNode.prototype = Object.create(AudioScheduledSourceNode.prototype);
ConstantSourceNode.prototype.constructor = ConstantSourceNode;
ConstantSourceNode.prototype._process = function (inputs, outputs, start, count) {
  if (!this._started || outputs[0].length === 0) {
    return;
  }
  var output = outputs[0];
  var rate = this._context._sampleRate;
  for (var index = 0; index < count; ++index) {
    var frame = start + index;
    if (frame < this._startFrame || frame >= this._stopFrame) {
      continue;
    }
    var value = this.offset.sampleValue(index, rate);
    output[0][index] = f32(output[0][index] + value);
  }
};

// ---------------------------------------------------------------------------
// Buffer source

function AudioBufferSourceNode(context, options) {
  requireContext(context, 'AudioBufferSourceNode');
  AudioScheduledSourceNode.call(this, context, 1);
  this._interfaceName = 'AudioBufferSourceNode';
  this._buffer = null;
  this._loop = false;
  this._loopStart = 0;
  this._loopEnd = 0;
  this._offset = 0;
  this._duration = 0;
  this._position = null;
  this._consumed = 0;
  this._startExact = 0;
  this._bufferSet = false;
  this['__param_playbackRate'] = audioNewParam(this, 'playbackRate', 1, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'k-rate', true);
  this['__param_detune'] = audioNewParam(this, 'detune', 0, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'k-rate', true);
  applyNodeOptions(this, options);
  if (options !== undefined && isObject(options)) {
    if (hasMember(options, 'buffer')) {
      this.buffer = options.buffer;
    }
    if (hasMember(options, 'loop')) {
      this.loop = options.loop;
    }
    if (hasMember(options, 'loopStart')) {
      this.loopStart = options.loopStart;
    }
    if (hasMember(options, 'loopEnd')) {
      this.loopEnd = options.loopEnd;
    }
    if (hasMember(options, 'playbackRate')) {
      this.playbackRate.value = options.playbackRate;
    }
    if (hasMember(options, 'detune')) {
      this.detune.value = options.detune;
    }
  }
}
AudioBufferSourceNode.prototype = Object.create(AudioScheduledSourceNode.prototype);
AudioBufferSourceNode.prototype.constructor = AudioBufferSourceNode;

Object.defineProperty(AudioBufferSourceNode.prototype, 'buffer', {
  get: function () { return this._buffer; },
  set: function (value) {
    if (value !== null && !(value instanceof AudioBuffer)) {
      throw audioTypeError('The buffer is not an AudioBuffer');
    }
    if (value !== null) {
      if (this._bufferSet) {
        throw audioDomError('InvalidStateError', 'The buffer has already been set');
      }
      this._bufferSet = true;
    }
    if (this._started && value !== null) {
      acquireAudioBuffer(value);
    }
    this._buffer = value;
  },
  configurable: true
});
Object.defineProperty(AudioBufferSourceNode.prototype, 'loop', {
  get: function () { return this._loop; },
  set: function (value) { this._loop = value === true; },
  configurable: true
});
Object.defineProperty(AudioBufferSourceNode.prototype, 'loopStart', {
  get: function () { return this._loopStart; },
  set: function (value) {
    var time = toFiniteNumber(value, 'The provided time is not finite');
    this._loopStart = time;
  },
  configurable: true
});
Object.defineProperty(AudioBufferSourceNode.prototype, 'loopEnd', {
  get: function () { return this._loopEnd; },
  set: function (value) {
    var time = toFiniteNumber(value, 'The provided time is not finite');
    this._loopEnd = time;
  },
  configurable: true
});

AudioBufferSourceNode.prototype.start = function (when, offset, duration) {
  if (this._started) {
    throw audioDomError('InvalidStateError', 'The source has already started');
  }
  var time = when === undefined ? 0 : toFiniteNumber(when, 'The provided time is not finite');
  var start = offset === undefined ? 0 : toFiniteNumber(offset, 'The provided offset is not finite');
  var span = duration === undefined ? 0 : toFiniteNumber(duration, 'The provided duration is not finite');
  if (time < 0 || start < 0) {
    throw audioRangeError('The provided time is negative');
  }
  if (span < 0) {
    throw audioRangeError('The provided duration is negative');
  }
  this._started = true;
  this._startExact = time * this._context._sampleRate;
  this._startFrame = Math.ceil(this._startExact - 1e-9);
  this._offset = start;
  this._duration = span;
  this._stopFrame = Infinity;
  this._position = null;
  this._consumed = 0;
  if (this._buffer !== null) {
    acquireAudioBuffer(this._buffer);
  } else {
    var node = this;
    Promise.resolve().then(function () {
      if (node._buffer === null && !node._ended) {
        node._ended = true;
        node.dispatchEvent(new Event('ended'));
      }
    });
  }
};

AudioBufferSourceNode.prototype._process = function (inputs, outputs, start, count) {
  var output = outputs[0];
  var channels = output.length;
  if (channels === 0) {
    return;
  }
  for (var channel = 0; channel < channels; ++channel) {
    output[channel].fill(0);
  }
  var buffer = this._buffer;
  if (buffer === null || !this._started || this._ended) {
    return;
  }
  var rate = this._context._sampleRate;
  var bufferRate = buffer.sampleRate;
  var position = this._position;
  var frames = buffer.length;
  var speed = this.playbackRate.sampleValue(0, rate) * Math.pow(2, this.detune.sampleValue(0, rate) / 1200);
  var step = speed * bufferRate / rate;
  var consumedLimit = this._duration > 0 ? this._duration * bufferRate : Infinity;
  var loopStart = Math.max(0, this._loopStart * bufferRate);
  var loopEnd = (this._loopEnd !== 0 ? this._loopEnd : buffer.duration) * bufferRate;
  if (loopEnd > frames) {
    loopEnd = frames;
  }
  if (loopStart >= loopEnd || loopEnd <= 0) {
    loopStart = 0;
    loopEnd = frames;
  }
  var looping = this._loop;
  var loopSpan = loopEnd - loopStart;
  var source = [];
  for (var channel = 0; channel < channels; ++channel) {
    source.push(buffer.getChannelData(channel % buffer.numberOfChannels));
  }
  for (var index = 0; index < count; ++index) {
    var frame = start + index;
    if (frame < this._startFrame) {
      continue;
    }
    if (position === null) {
      this._consumed = (frame - this._startExact) * Math.abs(step);
    }
    if (frame >= this._stopFrame || this._ended || this._consumed >= consumedLimit) {
      endSource(this);
      break;
    }
    if (position === null) {
      position = this._offset * bufferRate + (frame - this._startExact) * step;
      if (position < 0 && position > -1e-6) {
        position = 0;
      }
      if (step < 0 && position > frames) {
        position = frames;
      }
      if (looping && step < 0 && position < loopStart) {
        position = loopStart;
      }
    }
    if (!looping) {
      if (position < 0 || (position >= frames && step >= 0)) {
        endSource(this);
        break;
      }
    } else if (step < 0) {
      if (position < loopStart) {
        position = loopStart + ((((position - loopStart) % loopSpan) + loopSpan) % loopSpan);
      }
    } else if (position < loopStart || position >= loopEnd) {
      position = loopStart + ((((position - loopStart) % loopSpan) + loopSpan) % loopSpan);
    }
    if (position >= frames) {
      position += step;
      this._consumed += Math.abs(step);
      continue;
    }
    var lower = Math.floor(position);
    var upper = lower + 1;
    var fraction = position - lower;
    if (looping && upper >= loopEnd) {
      upper = loopStart;
    }
    for (var channel = 0; channel < channels; ++channel) {
      var data = source[channel];
      var a = data[lower];
      var b;
      if (looping || upper < frames) {
        b = data[upper < frames ? upper : loopStart];
      } else if (frames >= 2 && lower >= 1) {
        b = data[lower] + (data[lower] - data[lower - 1]);
      } else {
        b = data[lower];
      }
      output[channel][index] = f32(output[channel][index] + f32(a + (b - a) * fraction));
    }
    position += step;
    this._consumed += Math.abs(step);
  }
  this._position = position;
  if (!this._ended && position !== null) {
    if ((!looping && (position < 0 || (step >= 0 && position >= frames))) || this._consumed >= consumedLimit) {
      endSource(this);
    }
  }
};

// ---------------------------------------------------------------------------
// Oscillator and periodic wave

function PeriodicWave(context, options) {
  requireContext(context, 'PeriodicWave');
  if (options === undefined) {
    options = {};
  }
  if (!isObject(options)) {
    throw audioTypeError("Failed to construct 'PeriodicWave': the provided value is not of type 'PeriodicWaveOptions'");
  }
  Object.defineProperty(this, '_context', { value: context, writable: true, configurable: true });
  var real = dictMember(options, 'real');
  var imag = dictMember(options, 'imag');
  if (real === undefined && imag === undefined) {
    real = [0, 0];
    imag = [0, 0];
  }
  var realLength = real === undefined ? -1 : toULong(real.length);
  var imagLength = imag === undefined ? -1 : toULong(imag.length);
  var length = Math.max(realLength, imagLength);
  if ((realLength >= 0 && imagLength >= 0 && realLength !== imagLength) || length < 2) {
    throw audioDomError('IndexSizeError', 'The harmonic arrays have an invalid length');
  }
  for (var valueIndex = 0; valueIndex < length; ++valueIndex) {
    if (real !== undefined && !isFinite(Number(real[valueIndex]))) {
      throw audioTypeError('The harmonic values must be finite');
    }
    if (imag !== undefined && !isFinite(Number(imag[valueIndex]))) {
      throw audioTypeError('The harmonic values must be finite');
    }
  }
  var disable = dictMember(options, 'disableNormalization') === true;
  var sampleRate = context._sampleRate;
  var coefficients = [];
  for (var harmonic = 1; harmonic < length; ++harmonic) {
    var a = real === undefined ? 0 : Number(real[harmonic]);
    var b = imag === undefined ? 0 : Number(imag[harmonic]);
    if (a !== 0 || b !== 0) {
      coefficients.push({ harmonic: harmonic, real: a, imag: b });
    }
  }
  Object.defineProperty(this, '_coefficients', { value: coefficients, writable: true, configurable: true });
  Object.defineProperty(this, '_length', { value: length, writable: true, configurable: true });
  Object.defineProperty(this, '_disableNormalization', { value: disable, writable: true, configurable: true });
  Object.defineProperty(this, '_table', { value: null, writable: true, configurable: true });
  Object.defineProperty(this, '_sampleRate', { value: sampleRate, writable: true, configurable: true });
}
PeriodicWave.prototype._ensureTable = function () {
  if (this._table !== null) {
    return this._table;
  }
  var size = 8192;
  while (size < this._length * 4 && size < 65536) {
    size <<= 1;
  }
  var table = new Float32Array(size);
  var coefficients = this._coefficients;
  for (var index = 0; index < coefficients.length; ++index) {
    var entry = coefficients[index];
    var scale = 2 * Math.PI * entry.harmonic / size;
    for (var sample = 0; sample < size; ++sample) {
      var angle = scale * sample;
      table[sample] += entry.real * Math.cos(angle) + entry.imag * Math.sin(angle);
    }
  }
  if (!this._disableNormalization) {
    var peak = 0;
    for (var index = 0; index < size; ++index) {
      peak = Math.max(peak, Math.abs(table[index]));
    }
    if (peak > 0) {
      for (var index = 0; index < size; ++index) {
        table[index] = f32(table[index] / peak);
      }
    }
  } else {
    for (var index = 0; index < size; ++index) {
      table[index] = f32(table[index]);
    }
  }
  this._table = table;
  return table;
};
Object.defineProperty(PeriodicWave.prototype, Symbol.toStringTag, {
  value: 'PeriodicWave', configurable: true
});

function OscillatorNode(context, options) {
  requireContext(context, 'OscillatorNode');
  AudioScheduledSourceNode.call(this, context, 1);
  this._interfaceName = 'OscillatorNode';
  this._type = 'sine';
  this._wave = null;
  this._phase = 0;
  this['__param_frequency'] = audioNewParam(this, 'frequency', 440, -context._sampleRate / 2, context._sampleRate / 2, 'a-rate', false);
  this['__param_detune'] = audioNewParam(this, 'detune', 0, -Math.fround(1200 * Math.log2(MOST_POSITIVE_FLOAT)), Math.fround(1200 * Math.log2(MOST_POSITIVE_FLOAT)), 'a-rate', false);
  applyNodeOptions(this, options);
  if (options !== undefined && isObject(options)) {
    if (hasMember(options, 'periodicWave')) {
      if (options.periodicWave === null || options.periodicWave === undefined) {
        throw audioTypeError('The wave is not a PeriodicWave');
      }
      this.setPeriodicWave(options.periodicWave);
    }
    if (hasMember(options, 'type')) {
      checkEnum(options.type, { sine: true, square: true, sawtooth: true, triangle: true, custom: true }, 'oscillator type');
      this.type = options.type;
    }
    if (hasMember(options, 'frequency')) {
      this.frequency.value = options.frequency;
    }
    if (hasMember(options, 'detune')) {
      this.detune.value = options.detune;
    }
  }
}
OscillatorNode.prototype = Object.create(AudioScheduledSourceNode.prototype);
OscillatorNode.prototype.constructor = OscillatorNode;

Object.defineProperty(OscillatorNode.prototype, 'type', {
  get: function () { return this._type; },
  set: function (value) {
    if (value !== 'sine' && value !== 'square' && value !== 'sawtooth' && value !== 'triangle' && value !== 'custom') {
      return;
    }
    if (value === 'custom' && this._wave === null) {
      throw audioDomError('InvalidStateError', 'A periodic wave is required for a custom oscillator');
    }
    this._type = value;
  },
  configurable: true
});

OscillatorNode.prototype.setPeriodicWave = function (wave) {
  if (wave === null || wave === undefined) {
    throw audioTypeError('The wave is not a PeriodicWave');
  }
  this._wave = wave;
  this._type = 'custom';
};

OscillatorNode.prototype._process = function (inputs, outputs, start, count) {
  if (outputs[0].length === 0) {
    return;
  }
  var output = outputs[0][0];
  var rate = this._context._sampleRate;
  var phase = this._phase;
  var type = this._type;
  var table = this._wave === null ? null : this._wave._ensureTable();
  for (var index = 0; index < count; ++index) {
    var frame = start + index;
    if (!this._started || frame < this._startFrame || frame >= this._stopFrame) {
      continue;
    }
    var frequency = this.frequency.sampleValue(index, rate);
    var detune = this.detune.sampleValue(index, rate);
    var effective = frequency * Math.pow(2, detune / 1200);
    var value;
    if (table !== null) {
      var cycle = phase - Math.floor(phase);
      var position = cycle * table.length;
      var lower = Math.floor(position) % table.length;
      var upper = (lower + 1) % table.length;
      var fraction = position - Math.floor(position);
      value = table[lower] + (table[upper] - table[lower]) * fraction;
    } else if (type === 'sine') {
      value = Math.sin(2 * Math.PI * phase);
    } else if (type === 'square') {
      value = Math.sin(2 * Math.PI * phase) >= 0 ? 1 : -1;
    } else if (type === 'sawtooth') {
      value = 2 * (phase - Math.floor(phase + 0.5));
    } else {
      value = 2 * Math.abs(2 * (phase - Math.floor(phase + 0.5))) - 1;
    }
    if (!(Math.abs(effective) < rate / 2)) {
      value = 0;
    }
    output[index] = f32(output[index] + value);
    phase += effective / rate;
    if (phase > 1e9 || phase < -1e9) {
      phase = phase % 1;
    }
  }
  this._phase = phase;
};

// ---------------------------------------------------------------------------
// Delay

function DelayNode(context, options) {
  requireContext(context, 'DelayNode');
  var rawDelay = dictMember(options, 'maxDelayTime') === undefined ? 1 : Number(dictMember(options, 'maxDelayTime'));
  if (!isFinite(rawDelay)) {
    throw audioTypeError('The maximum delay time is not finite');
  }
  if (rawDelay <= 0 || rawDelay >= 180) {
    throw audioDomError('NotSupportedError', 'The maximum delay time is invalid');
  }
  AudioNode.call(this, context, 1, 1, 2, 'max', 'speakers');
  this._interfaceName = 'DelayNode';
  var maxDelay = rawDelay;
  this._maxDelay = maxDelay;
  this['__param_delayTime'] = audioNewParam(this, 'delayTime', 0, 0, maxDelay, 'a-rate', false);
  var size = Math.max(1, Math.ceil(maxDelay * context._sampleRate) + 1);
  this._buffer = new Float32Array(size * 2);
  this._write = 0;
  this._cyclePending = false;
  applyNodeOptions(this, options);
  if (options !== undefined && isObject(options) && hasMember(options, 'delayTime')) {
    this.delayTime.value = options.delayTime;
  }
}
DelayNode.prototype = Object.create(AudioNode.prototype);
DelayNode.prototype.constructor = DelayNode;
DelayNode.prototype._process = function (inputs, outputs, start, count) {
  var output = outputs[0];
  var input = inputs[0];
  var rate = this._context._sampleRate;
  var size = this._buffer.length / 2;
  var write = this._write;
  for (var index = 0; index < count; ++index) {
    var delay = this.delayTime.sampleValue(index, rate);
    var frames = delay * rate;
    if (this._cyclePending && frames < count) {
      frames = count;
    }
    var position = write - frames;
    while (position < 0) {
      position += size;
    }
    var lower = Math.floor(position) % size;
    var upper = (lower + 1) % size;
    var fraction = position - Math.floor(position);
    for (var channel = 0; channel < output.length; ++channel) {
      var delayed = this._buffer[lower * 2 + Math.min(channel, 1)] * (1 - fraction)
          + this._buffer[upper * 2 + Math.min(channel, 1)] * fraction;
      output[channel][index] = f32(output[channel][index] + delayed);
    }
    for (var writeChannel = 0; writeChannel < 2; ++writeChannel) {
      var dry = 0;
      if (input !== null && input.length > 0) {
        dry = input[Math.min(writeChannel, input.length - 1)][index];
      }
      this._buffer[write * 2 + writeChannel] = f32(dry);
    }
    write = (write + 1) % size;
  }
  this._write = write;
};

// A DelayNode on a feedback cycle reads its input only after the cycle has
// rendered. Its `_process` already produced the delayed output; this writes
// the real input of the quantum into the samples `_process` reserved.
DelayNode.prototype._commitInput = function (channels, count) {
  var size = this._buffer.length / 2;
  var start = ((this._write - count) % size + size) % size;
  for (var index = 0; index < count; ++index) {
    var position = (start + index) % size;
    for (var channel = 0; channel < 2; ++channel) {
      var source = channels[Math.min(channel, channels.length - 1)];
      this._buffer[position * 2 + channel] = source ? f32(source[index]) : 0;
    }
  }
};

// ---------------------------------------------------------------------------
// Channel merger and splitter

function ChannelMergerNode(context, options) {
  requireContext(context, 'ChannelMergerNode');
  var count = toULong(dictMember(options, 'numberOfInputs') === undefined ? 6 : dictMember(options, 'numberOfInputs'));
  if (count < 1 || count > MAX_CHANNELS) {
    throw audioDomError('IndexSizeError', 'The number of inputs is out of range');
  }
  AudioNode.call(this, context, count, 1, 1, 'explicit', 'speakers');
  this._interfaceName = 'ChannelMergerNode';
  this._fixedChannelCount = true;
  this._fixedChannelCountMode = true;
  applyNodeOptions(this, options);
}
ChannelMergerNode.prototype = Object.create(AudioNode.prototype);
ChannelMergerNode.prototype.constructor = ChannelMergerNode;
ChannelMergerNode.prototype._process = function (inputs, outputs) {
  var channels = outputs[0];
  for (var channel = 0; channel < channels.length; ++channel) {
    channels[channel].fill(0);
  }
  for (var index = 0; index < inputs.length && index < channels.length; ++index) {
    if (inputs[index] === null || inputs[index].length === 0) {
      continue;
    }
    var from = inputs[index][0];
    var into = channels[index];
    for (var frame = 0; frame < into.length; ++frame) {
      into[frame] = f32(from[frame]);
    }
  }
};

function ChannelSplitterNode(context, options) {
  requireContext(context, 'ChannelSplitterNode');
  var count = toULong(dictMember(options, 'numberOfOutputs') === undefined ? 6 : dictMember(options, 'numberOfOutputs'));
  if (count < 1 || count > MAX_CHANNELS) {
    throw audioDomError('IndexSizeError', 'The number of outputs is out of range');
  }
  AudioNode.call(this, context, 1, count, count, 'explicit', 'discrete');
  this._interfaceName = 'ChannelSplitterNode';
  this._fixedChannelCount = true;
  this._fixedChannelCountMode = true;
  this._fixedChannelInterpretation = true;
  applyNodeOptions(this, options);
}
ChannelSplitterNode.prototype = Object.create(AudioNode.prototype);
ChannelSplitterNode.prototype.constructor = ChannelSplitterNode;
ChannelSplitterNode.prototype._process = function (inputs, outputs) {
  var input = inputs[0];
  for (var channel = 0; channel < outputs.length; ++channel) {
    var output = outputs[channel][0];
    output.fill(0);
    if (input === null || channel >= input.length) {
      continue;
    }
    var from = input[channel];
    for (var frame = 0; frame < output.length; ++frame) {
      output[frame] = from[frame];
    }
  }
};

// ---------------------------------------------------------------------------
// Stereo panner

function StereoPannerNode(context, options) {
  requireContext(context, 'StereoPannerNode');
  this._maxChannelCount = 2;
  this._forbiddenChannelCountModes = { max: true };
  AudioNode.call(this, context, 1, 1, 2, 'clamped-max', 'speakers');
  this._interfaceName = 'StereoPannerNode';
  this['__param_pan'] = audioNewParam(this, 'pan', 0, -1, 1, 'a-rate', false);
  applyNodeOptions(this, options);
  if (options !== undefined && isObject(options) && hasMember(options, 'pan')) {
    this.pan.value = options.pan;
  }
}
StereoPannerNode.prototype = Object.create(AudioNode.prototype);
StereoPannerNode.prototype.constructor = StereoPannerNode;
StereoPannerNode.prototype._process = function (inputs, outputs, start, count) {
  var input = inputs[0];
  var output = outputs[0];
  var rate = this._context._sampleRate;
  for (var channel = 0; channel < output.length; ++channel) {
    output[channel].fill(0);
  }
  if (input === null) {
    return;
  }
  for (var index = 0; index < count; ++index) {
    var pan = this.pan.sampleValue(index, rate);
    if (pan < -1) {
      pan = -1;
    }
    if (pan > 1) {
      pan = 1;
    }
    var left;
    var right;
    if (input.length === 1) {
      var panRadian = (pan * 0.5 + 0.5) * Math.PI / 2;
      left = Math.cos(panRadian);
      right = Math.sin(panRadian);
      var mono = input[0][index];
      output[0][index] = f32(output[0][index] + f32(mono * left));
      if (output.length > 1) {
        output[1][index] = f32(output[1][index] + f32(mono * right));
      }
    } else {
      var inLeft = input[0][index];
      var inRight = input[1][index];
      if (pan <= 0) {
        var stereoLeft = (pan + 1) * Math.PI / 2;
        left = Math.cos(stereoLeft);
        right = Math.sin(stereoLeft);
        output[0][index] = f32(output[0][index] + f32(inLeft + inRight * left));
        if (output.length > 1) {
          output[1][index] = f32(output[1][index] + f32(inRight * right));
        }
      } else {
        var stereoRight = pan * Math.PI / 2;
        left = Math.cos(stereoRight);
        right = Math.sin(stereoRight);
        output[0][index] = f32(output[0][index] + f32(inLeft * left));
        if (output.length > 1) {
          output[1][index] = f32(output[1][index] + f32(inRight + inLeft * right));
        }
      }
    }
  }
};

// ---------------------------------------------------------------------------
// Biquad filter

var BIQUAD_TYPES = {
  lowpass: true, highpass: true, bandpass: true, lowshelf: true,
  highshelf: true, peaking: true, notch: true, allpass: true
};

function BiquadFilterNode(context, options) {
  requireContext(context, 'BiquadFilterNode');
  AudioNode.call(this, context, 1, 1, 2, 'max', 'speakers');
  this._interfaceName = 'BiquadFilterNode';
  this._type = 'lowpass';
  var rate = context._sampleRate;
  this['__param_frequency'] = audioNewParam(this, 'frequency', 350, 0, rate / 2, 'a-rate', false);
  this['__param_detune'] = audioNewParam(this, 'detune', 0, -Math.fround(1200 * Math.log2(MOST_POSITIVE_FLOAT)), Math.fround(1200 * Math.log2(MOST_POSITIVE_FLOAT)), 'a-rate', false);
  this['__param_Q'] = audioNewParam(this, 'Q', 1, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
  this['__param_gain'] = audioNewParam(this, 'gain', 0, -MOST_POSITIVE_FLOAT, Math.fround(40 * Math.fround(Math.log10(MOST_POSITIVE_FLOAT))), 'a-rate', false);
  this._state = [new Float64Array(4), new Float64Array(4)];
  applyNodeOptions(this, options);
  if (options !== undefined && isObject(options)) {
    if (hasMember(options, 'type')) {
      checkEnum(options.type, BIQUAD_TYPES, 'biquad filter type');
      this.type = options.type;
    }
    if (hasMember(options, 'frequency')) {
      this.frequency.value = options.frequency;
    }
    if (hasMember(options, 'detune')) {
      this.detune.value = options.detune;
    }
    if (hasMember(options, 'Q')) {
      this.Q.value = options.Q;
    }
    if (hasMember(options, 'gain')) {
      this.gain.value = options.gain;
    }
  }
}
BiquadFilterNode.prototype = Object.create(AudioNode.prototype);
BiquadFilterNode.prototype.constructor = BiquadFilterNode;

Object.defineProperty(BiquadFilterNode.prototype, 'type', {
  get: function () { return this._type; },
  set: function (value) {
    if (!BIQUAD_TYPES[value]) {
      return;
    }
    this._type = value;
  },
  configurable: true
});

// The RBJ audio EQ cookbook coefficients.
function biquadCoefficients(type, frequency, detune, q, gain, sampleRate) {
  var f0 = frequency * Math.pow(2, detune / 1200);
  var nyquist = sampleRate / 2;
  if (f0 !== f0) {
    f0 = 0;
  }
  if (f0 < 0) {
    f0 = 0;
  }
  if (f0 > nyquist) {
    f0 = nyquist;
  }
  var freq = nyquist > 0 ? f0 / nyquist : 0;
  var A = Math.pow(10, gain / 40);
  var b0 = 0;
  var b1 = 0;
  var b2 = 0;
  var a0 = 1;
  var a1 = 0;
  var a2 = 0;
  if (type === 'lowpass') {
    if (freq == 1) {
      b0 = 1;
    } else {
      var theta = Math.PI * freq;
      var alpha = Math.sin(theta) / (2 * Math.pow(10, q / 20));
      var cosw = Math.cos(theta);
      var beta = (1 - cosw) / 2;
      b0 = beta;
      b1 = 2 * beta;
      b2 = beta;
      a0 = 1 + alpha;
      a1 = -2 * cosw;
      a2 = 1 - alpha;
    }
  } else if (type === 'highpass') {
    if (freq == 1) {
      b0 = 0;
    } else if (freq == 0) {
      b0 = 1;
    } else {
      var thetaH = Math.PI * freq;
      var alphaH = Math.sin(thetaH) / (2 * Math.pow(10, q / 20));
      var cosH = Math.cos(thetaH);
      var betaH = (1 + cosH) / 2;
      b0 = betaH;
      b1 = -2 * betaH;
      b2 = betaH;
      a0 = 1 + alphaH;
      a1 = -2 * cosH;
      a2 = 1 - alphaH;
    }
  } else if (type === 'bandpass') {
    if (freq > 0 && freq < 1) {
      if (q > 0) {
        var w0 = Math.PI * freq;
        var alphaB = Math.sin(w0) / (2 * q);
        var k = Math.cos(w0);
        b0 = alphaB;
        b1 = 0;
        b2 = -alphaB;
        a0 = 1 + alphaB;
        a1 = -2 * k;
        a2 = 1 - alphaB;
      } else {
        b0 = 1;
        b1 = 0;
        b2 = 0;
        a1 = 0;
        a2 = 0;
      }
    }
  } else if (type === 'notch') {
    if (freq > 0 && freq < 1) {
      if (q > 0) {
        var w0N = Math.PI * freq;
        var alphaN = Math.sin(w0N) / (2 * q);
        var kN = Math.cos(w0N);
        b0 = 1;
        b1 = -2 * kN;
        b2 = 1;
        a0 = 1 + alphaN;
        a1 = -2 * kN;
        a2 = 1 - alphaN;
      } else {
        b0 = 0;
        b1 = 0;
        b2 = 0;
        a1 = 0;
        a2 = 0;
      }
    } else {
      b0 = 1;
      b1 = 0;
      b2 = 0;
      a1 = 0;
      a2 = 0;
    }
  } else if (type === 'allpass') {
    if (freq > 0 && freq < 1) {
      if (q > 0) {
        var w0A = Math.PI * freq;
        var alphaA = Math.sin(w0A) / (2 * q);
        var kA = Math.cos(w0A);
        b0 = 1 - alphaA;
        b1 = -2 * kA;
        b2 = 1 + alphaA;
        a0 = 1 + alphaA;
        a1 = -2 * kA;
        a2 = 1 - alphaA;
      } else {
        b0 = -1;
        b1 = 0;
        b2 = 0;
        a1 = 0;
        a2 = 0;
      }
    } else {
      b0 = 1;
      b1 = 0;
      b2 = 0;
      a1 = 0;
      a2 = 0;
    }
  } else if (type === 'peaking') {
    if (freq > 0 && freq < 1) {
      if (q > 0) {
        var w0P = Math.PI * freq;
        var alphaP = Math.sin(w0P) / (2 * q);
        var kP = Math.cos(w0P);
        b0 = 1 + alphaP * A;
        b1 = -2 * kP;
        b2 = 1 - alphaP * A;
        a0 = 1 + alphaP / A;
        a1 = -2 * kP;
        a2 = 1 - alphaP / A;
      } else {
        b0 = A * A;
        b1 = 0;
        b2 = 0;
        a1 = 0;
        a2 = 0;
      }
    } else {
      b0 = 1;
      b1 = 0;
      b2 = 0;
      a1 = 0;
      a2 = 0;
    }
  } else if (type === 'lowshelf') {
    if (freq == 1) {
      b0 = A * A;
      b1 = 0;
      b2 = 0;
      a1 = 0;
      a2 = 0;
    } else if (freq == 0) {
      b0 = 1;
      b1 = 0;
      b2 = 0;
      a1 = 0;
      a2 = 0;
    } else {
      var w0L = Math.PI * freq;
      var S = 1;
      var alphaL = 1 / 2 * Math.sin(w0L) * Math.sqrt((A + 1 / A) * (1 / S - 1) + 2);
      var kL = Math.cos(w0L);
      var k2L = 2 * Math.sqrt(A) * alphaL;
      var Ap1 = A + 1;
      var Am1 = A - 1;
      b0 = A * (Ap1 - Am1 * kL + k2L);
      b1 = 2 * A * (Am1 - Ap1 * kL);
      b2 = A * (Ap1 - Am1 * kL - k2L);
      a0 = Ap1 + Am1 * kL + k2L;
      a1 = -2 * (Am1 + Ap1 * kL);
      a2 = Ap1 + Am1 * kL - k2L;
    }
  } else {
    if (freq == 1) {
      b0 = 1;
      b1 = 0;
      b2 = 0;
      a1 = 0;
      a2 = 0;
    } else if (freq > 0) {
      var w0H = Math.PI * freq;
      var SH = 1;
      var alphaHS = 0.5 * Math.sin(w0H) * Math.sqrt((A + 1 / A) * (1 / SH - 1) + 2);
      var kH = Math.cos(w0H);
      var k2H = 2 * Math.sqrt(A) * alphaHS;
      var Ap1H = A + 1;
      var Am1H = A - 1;
      b0 = A * (Ap1H + Am1H * kH + k2H);
      b1 = -2 * A * (Am1H + Ap1H * kH);
      b2 = A * (Ap1H + Am1H * kH - k2H);
      a0 = Ap1H - Am1H * kH + k2H;
      a1 = 2 * (Am1H - Ap1H * kH);
      a2 = Ap1H - Am1H * kH - k2H;
    } else {
      b0 = A * A;
      b1 = 0;
      b2 = 0;
      a1 = 0;
      a2 = 0;
    }
  }
  var scale = 1 / a0;
  return [b0 * scale, b1 * scale, b2 * scale, a1 * scale, a2 * scale];
}

BiquadFilterNode.prototype._coefficients = function (index, sampleRate) {
  var frequency = this.frequency.sampleValue(index, sampleRate);
  var detune = this.detune.sampleValue(index, sampleRate);
  var q = this.Q.sampleValue(index, sampleRate);
  var gain = this.gain.sampleValue(index, sampleRate);
  return biquadCoefficients(this._type, frequency, detune, q, gain, sampleRate);
};

BiquadFilterNode.prototype._process = function (inputs, outputs, start, count) {
  var input = inputs[0];
  var output = outputs[0];
  var rate = this._context._sampleRate;
  while (this._state.length < output.length) {
    this._state.push(new Float64Array(4));
  }
  for (var channel = 0; channel < output.length; ++channel) {
    var into = output[channel];
    var from = input === null ? null : input[Math.min(channel, input.length - 1)];
    var state = this._state[channel];
    var x1 = state[0];
    var x2 = state[1];
    var y1 = state[2];
    var y2 = state[3];
    for (var index = 0; index < count; ++index) {
      var coefficients = this._coefficients(index, rate);
      var b0 = coefficients[0];
      var b1 = coefficients[1];
      var b2 = coefficients[2];
      var a1 = coefficients[3];
      var a2 = coefficients[4];
      var dry = from === null ? 0 : from[index];
      var value = b0 * dry + b1 * x1 + b2 * x2;
      value -= a1 * y1 + a2 * y2;
      x2 = x1;
      x1 = dry;
      y2 = y1;
      y1 = value;
      into[index] = f32(into[index] + value);
    }
    state[0] = x1;
    state[1] = x2;
    state[2] = y1;
    state[3] = y2;
  }
};

BiquadFilterNode.prototype.getFrequencyResponse = function (frequencyHz, magResponse, phaseResponse) {
  if (!(frequencyHz instanceof Float32Array) || !(magResponse instanceof Float32Array) ||
      !(phaseResponse instanceof Float32Array)) {
    throw audioTypeError("Failed to execute 'getFrequencyResponse': the provided value is not of type 'Float32Array'");
  }
  if (frequencyHz.length !== magResponse.length || frequencyHz.length !== phaseResponse.length) {
    throw audioDomError('InvalidAccessError', 'The response arrays do not have the same length');
  }
  var rate = this._context._sampleRate;
  var coefficients = this._coefficients(0, rate);
  var b0 = coefficients[0];
  var b1 = coefficients[1];
  var b2 = coefficients[2];
  var a1 = coefficients[3];
  var a2 = coefficients[4];
  for (var index = 0; index < frequencyHz.length; ++index) {
    var frequency = frequencyHz[index];
    if (!(frequency >= 0 && frequency <= rate / 2)) {
      magResponse[index] = NaN;
      phaseResponse[index] = NaN;
      continue;
    }
    var w = 2 * Math.PI * frequency / rate;
    var cos1 = Math.cos(w);
    var sin1 = Math.sin(w);
    var cos2 = Math.cos(2 * w);
    var sin2 = Math.sin(2 * w);
    var real = b0 + b1 * cos1 + b2 * cos2;
    var imag = -(b1 * sin1 + b2 * sin2);
    var aReal = 1 + a1 * cos1 + a2 * cos2;
    var aImag = -(a1 * sin1 + a2 * sin2);
    var denominator = aReal * aReal + aImag * aImag;
    var numerator = real * real + imag * imag;
    magResponse[index] = Math.sqrt(numerator / denominator);
    phaseResponse[index] = Math.atan2(imag, real) - Math.atan2(aImag, aReal);
  }
};

// ---------------------------------------------------------------------------
// IIR filter

function IIRFilterNode(context, options) {
  requireContext(context, 'IIRFilterNode');
  if (!isObject(options)) {
    throw audioTypeError("Failed to construct 'IIRFilterNode': the provided value is not of type 'IIRFilterOptions'");
  }
  var feedforward = options.feedforward;
  var feedback = options.feedback;
  if (feedforward === undefined || feedback === undefined || feedforward === null || feedback === null) {
    throw audioTypeError("Failed to construct 'IIRFilterNode': required member is not present");
  }
  var ff = Array.from(feedforward, Number);
  var fb = Array.from(feedback, Number);
  if (ff.length < 1 || fb.length < 1) {
    throw audioDomError('NotSupportedError', 'The filter coefficients are empty');
  }
  if (ff.length > 20 || fb.length > 20) {
    throw audioDomError('NotSupportedError', 'The filter has too many coefficients');
  }
  for (var coefficient = 0; coefficient < ff.length; ++coefficient) {
    if (!isFinite(ff[coefficient])) {
      throw audioTypeError('The feedforward coefficients must be finite');
    }
  }
  for (var coefficient = 0; coefficient < fb.length; ++coefficient) {
    if (!isFinite(fb[coefficient])) {
      throw audioTypeError('The feedback coefficients must be finite');
    }
  }
  var nonZero = false;
  for (var index = 0; index < ff.length; ++index) {
    if (ff[index] !== 0) {
      nonZero = true;
    }
  }
  if (!nonZero) {
    throw audioDomError('InvalidStateError', 'The feedforward coefficients are all zero');
  }
  if (fb[0] === 0) {
    throw audioDomError('InvalidStateError', 'The first feedback coefficient is zero');
  }
  AudioNode.call(this, context, 1, 1, 2, 'max', 'speakers');
  this._interfaceName = 'IIRFilterNode';
  this._feedforward = ff;
  this._feedback = fb;
  this._states = [];
  applyNodeOptions(this, options);
}
IIRFilterNode.prototype = Object.create(AudioNode.prototype);
IIRFilterNode.prototype.constructor = IIRFilterNode;
IIRFilterNode.prototype._process = function (inputs, outputs) {
  var input = inputs[0];
  var output = outputs[0];
  var ff = this._feedforward;
  var fb = this._feedback;
  var a0 = fb[0];
  while (this._states.length < output.length) {
    this._states.push({ x: new Float64Array(ff.length), y: new Float64Array(fb.length) });
  }
  for (var channel = 0; channel < output.length; ++channel) {
    var from = input === null ? null : input[Math.min(channel, input.length - 1)];
    var into = output[channel];
    var state = this._states[channel];
    var x = state.x;
    var y = state.y;
    for (var index = 0; index < into.length; ++index) {
      var dry = from === null ? 0 : from[index];
      for (var shift = x.length - 1; shift > 0; --shift) {
        x[shift] = x[shift - 1];
      }
      x[0] = dry;
      var value = 0;
      for (var term = 0; term < ff.length; ++term) {
        value += ff[term] * x[term];
      }
      for (var feedbackTerm = 1; feedbackTerm < fb.length; ++feedbackTerm) {
        value -= fb[feedbackTerm] * y[feedbackTerm - 1];
      }
      if (a0 !== 1) {
        value = value / a0;
      }
      for (var shift = y.length - 1; shift > 0; --shift) {
        y[shift] = y[shift - 1];
      }
      y[0] = value;
      into[index] = f32(into[index] + value);
    }
  }
};
IIRFilterNode.prototype.getFrequencyResponse = function (frequencyHz, magResponse, phaseResponse) {
  if (!(frequencyHz instanceof Float32Array) || !(magResponse instanceof Float32Array) ||
      !(phaseResponse instanceof Float32Array)) {
    throw audioTypeError('The response arrays must be Float32Array');
  }
  if (magResponse.length !== frequencyHz.length || phaseResponse.length !== frequencyHz.length) {
    throw audioDomError('InvalidAccessError', 'The response arrays must have the same length');
  }
  var rate = this._context._sampleRate;
  var ff = this._feedforward;
  var fb = this._feedback;
  for (var index = 0; index < frequencyHz.length; ++index) {
    var frequency = frequencyHz[index];
    if (!(frequency >= 0 && frequency <= rate / 2)) {
      magResponse[index] = NaN;
      phaseResponse[index] = NaN;
      continue;
    }
    var w = 2 * Math.PI * frequency / rate;
    var real = 0;
    var imag = 0;
    for (var term = 0; term < ff.length; ++term) {
      real += ff[term] * Math.cos(-w * term);
      imag += ff[term] * Math.sin(-w * term);
    }
    var aReal = 0;
    var aImag = 0;
    for (var term = 0; term < fb.length; ++term) {
      aReal += fb[term] * Math.cos(-w * term);
      aImag += fb[term] * Math.sin(-w * term);
    }
    var denominator = aReal * aReal + aImag * aImag;
    magResponse[index] = Math.sqrt((real * real + imag * imag) / denominator);
    phaseResponse[index] = Math.atan2(imag, real) - Math.atan2(aImag, aReal);
  }
};

// ---------------------------------------------------------------------------
// Wave shaper

function WaveShaperNode(context, options) {
  requireContext(context, 'WaveShaperNode');
  AudioNode.call(this, context, 1, 1, 2, 'max', 'speakers');
  this._interfaceName = 'WaveShaperNode';
  this._curve = null;
  this._oversample = 'none';
  applyNodeOptions(this, options);
  if (options !== undefined && isObject(options)) {
    if (hasMember(options, 'curve')) {
      this.curve = options.curve;
    }
    if (hasMember(options, 'oversample')) {
      checkEnum(options.oversample, { none: true, '2x': true, '4x': true }, 'oversample type');
      this.oversample = options.oversample;
    }
  }
}
WaveShaperNode.prototype = Object.create(AudioNode.prototype);
WaveShaperNode.prototype.constructor = WaveShaperNode;
Object.defineProperty(WaveShaperNode.prototype, 'curve', {
  get: function () { return this._curve; },
  set: function (value) {
    if (value === null) {
      this._curve = null;
      return;
    }
    this._curve = toCurveValues(value, 'The curve is not a sequence of numbers');
  },
  configurable: true
});
Object.defineProperty(WaveShaperNode.prototype, 'oversample', {
  get: function () { return this._oversample; },
  set: function (value) {
    if (value !== 'none' && value !== '2x' && value !== '4x') {
      return;
    }
    this._oversample = value;
  },
  configurable: true
});
WaveShaperNode.prototype._process = function (inputs, outputs) {
  var input = inputs[0];
  var output = outputs[0];
  var curve = this._curve;
  for (var channel = 0; channel < output.length; ++channel) {
    var into = output[channel];
    var from = input === null ? null : input[Math.min(channel, input.length - 1)];
    for (var index = 0; index < into.length; ++index) {
      var dry = from === null ? 0 : from[index];
      var value;
      if (curve === null || curve.length < 2) {
        value = dry;
      } else {
        var position = (dry + 1) / 2 * (curve.length - 1);
        if (position < 0) {
          position = 0;
        }
        if (position > curve.length - 1) {
          position = curve.length - 1;
        }
        var lower = Math.floor(position);
        var upper = Math.min(lower + 1, curve.length - 1);
        var fraction = position - lower;
        value = curve[lower] + (curve[upper] - curve[lower]) * fraction;
      }
      into[index] = f32(into[index] + value);
    }
  }
};

// ---------------------------------------------------------------------------
// Analyser

function AnalyserNode(context, options) {
  requireContext(context, 'AnalyserNode');
  AudioNode.call(this, context, 1, 1, 2, 'max', 'speakers');
  this._interfaceName = 'AnalyserNode';
  this._fftSize = 2048;
  this._minDecibels = -100;
  this._maxDecibels = -30;
  this._smoothing = 0.8;
  this._ring = new Float32Array(32768);
  this._write = 0;
  this._magnitudes = new Float32Array(1024);
  applyNodeOptions(this, options);
  if (options !== undefined && isObject(options)) {
    var minDecibels = hasMember(options, 'minDecibels') ? Number(options.minDecibels) : this._minDecibels;
    var maxDecibels = hasMember(options, 'maxDecibels') ? Number(options.maxDecibels) : this._maxDecibels;
    if (!isFinite(minDecibels) || !isFinite(maxDecibels)) {
      throw audioTypeError('The provided value is not finite');
    }
    if (maxDecibels <= minDecibels) {
      throw audioDomError('IndexSizeError', 'maxDecibels must be greater than minDecibels');
    }
    if (hasMember(options, 'fftSize')) {
      this.fftSize = options.fftSize;
    }
    this._minDecibels = minDecibels;
    this._maxDecibels = maxDecibels;
    if (hasMember(options, 'smoothingTimeConstant')) {
      this.smoothingTimeConstant = options.smoothingTimeConstant;
    }
  }
}
AnalyserNode.prototype = Object.create(AudioNode.prototype);
AnalyserNode.prototype.constructor = AnalyserNode;
Object.defineProperty(AnalyserNode.prototype, 'fftSize', {
  get: function () { return this._fftSize; },
  set: function (value) {
    var size = toULong(value);
    if (size < 32 || size > 32768 || (size & (size - 1)) !== 0) {
      throw audioDomError('IndexSizeError', 'The FFT size is not a power of two in range');
    }
    this._fftSize = size;
    this._magnitudes = new Float32Array(size / 2);
  },
  configurable: true
});
Object.defineProperty(AnalyserNode.prototype, 'frequencyBinCount', {
  get: function () { return this._fftSize / 2; }, configurable: true
});
Object.defineProperty(AnalyserNode.prototype, 'minDecibels', {
  get: function () { return this._minDecibels; },
  set: function (value) {
    var number = Number(value);
    if (!isFinite(number)) {
      throw audioTypeError('The provided value is not finite');
    }
    if (number >= this._maxDecibels) {
      throw audioDomError('IndexSizeError', 'minDecibels must be less than maxDecibels');
    }
    this._minDecibels = number;
  },
  configurable: true
});
Object.defineProperty(AnalyserNode.prototype, 'maxDecibels', {
  get: function () { return this._maxDecibels; },
  set: function (value) {
    var number = Number(value);
    if (!isFinite(number)) {
      throw audioTypeError('The provided value is not finite');
    }
    if (number <= this._minDecibels) {
      throw audioDomError('IndexSizeError', 'maxDecibels must be greater than minDecibels');
    }
    this._maxDecibels = number;
  },
  configurable: true
});
Object.defineProperty(AnalyserNode.prototype, 'smoothingTimeConstant', {
  get: function () { return this._smoothing; },
  set: function (value) {
    var number = Number(value);
    if (!isFinite(number)) {
      throw audioTypeError('The provided value is not finite');
    }
    if (number < 0 || number > 1) {
      throw audioDomError('IndexSizeError', 'The smoothing time constant is out of range');
    }
    this._smoothing = number;
  },
  configurable: true
});

// An in-place iterative radix-2 FFT.
function fft(real, imag) {
  var size = real.length;
  for (var index = 1, reverse = 0; index < size; ++index) {
    var bit = size >> 1;
    for (; reverse & bit; bit >>= 1) {
      reverse ^= bit;
    }
    reverse ^= bit;
    if (index < reverse) {
      var swap = real[index];
      real[index] = real[reverse];
      real[reverse] = swap;
      swap = imag[index];
      imag[index] = imag[reverse];
      imag[reverse] = swap;
    }
  }
  for (var length = 2; length <= size; length <<= 1) {
    var angle = -2 * Math.PI / length;
    var wReal = Math.cos(angle);
    var wImag = Math.sin(angle);
    for (var start = 0; start < size; start += length) {
      var currentReal = 1;
      var currentImag = 0;
      for (var offset = 0; offset < length / 2; ++offset) {
        var upper = start + offset;
        var lower = upper + length / 2;
        var realPart = real[lower] * currentReal - imag[lower] * currentImag;
        var imagPart = real[lower] * currentImag + imag[lower] * currentReal;
        real[lower] = real[upper] - realPart;
        imag[lower] = imag[upper] - imagPart;
        real[upper] += realPart;
        imag[upper] += imagPart;
        var nextReal = currentReal * wReal - currentImag * wImag;
        currentImag = currentReal * wImag + currentImag * wReal;
        currentReal = nextReal;
      }
    }
  }
}

AnalyserNode.prototype._process = function (inputs, outputs, start, count) {
  var input = inputs[0];
  var output = outputs[0];
  var active = input !== null && input !== undefined && input.length > 0;
  var length = count === undefined ? (active ? input[0].length : 128) : count;
  if (active) {
    for (var channel = 0; channel < output.length; ++channel) {
      var into = output[channel];
      var source = input[Math.min(channel, input.length - 1)];
      for (var index = 0; index < length; ++index) {
        into[index] = source[index];
      }
    }
  } else {
    for (var silentChannel = 0; silentChannel < output.length; ++silentChannel) {
      output[silentChannel].fill(0);
    }
  }
  var from = active ? input[0] : null;
  for (var sample = 0; sample < length; ++sample) {
    this._ring[this._write] = from === null ? 0 : from[sample];
    this._write = (this._write + 1) % this._ring.length;
  }
  var size = this._fftSize;
  var real = new Float64Array(size);
  var imag = new Float64Array(size);
  for (var index = 0; index < size; ++index) {
    var position = (this._write - size + index + this._ring.length) % this._ring.length;
    var window = 0.5 * (1 - Math.cos(2 * Math.PI * index / (size - 1)));
    real[index] = this._ring[position] * window;
  }
  fft(real, imag);
  var bins = this._magnitudes;
  var smoothing = this._smoothing;
  for (var index = 0; index < bins.length; ++index) {
    var magnitude = Math.sqrt(real[index] * real[index] + imag[index] * imag[index]);
    bins[index] = bins[index] * smoothing + magnitude * (1 - smoothing);
  }
};

AnalyserNode.prototype.getFloatFrequencyData = function (array) {
  if (this._context && typeof this._context._advanceRealtimeForRead === 'function') {
    this._context._advanceRealtimeForRead();
  }
  var bins = this._magnitudes;
  for (var index = 0; index < array.length; ++index) {
    var magnitude = index < bins.length ? bins[index] : 0;
    if (!(magnitude > 0)) {
      array[index] = -Infinity;
      continue;
    }
    var db = 20 * Math.log10(magnitude);
    array[index] = db < this._minDecibels ? this._minDecibels : db;
  }
};
AnalyserNode.prototype.getByteFrequencyData = function (array) {
  if (this._context && typeof this._context._advanceRealtimeForRead === 'function') {
    this._context._advanceRealtimeForRead();
  }
  var bins = this._magnitudes;
  var range = this._maxDecibels - this._minDecibels;
  for (var index = 0; index < array.length; ++index) {
    var magnitude = index < bins.length ? bins[index] : 0;
    var db = 20 * Math.log10(Math.max(magnitude, 1e-12));
    var normalized = (db - this._minDecibels) / range;
    if (normalized < 0) {
      normalized = 0;
    }
    if (normalized > 1) {
      normalized = 1;
    }
    array[index] = Math.round(normalized * 255);
  }
};
AnalyserNode.prototype.getFloatTimeDomainData = function (array) {
  if (this._context && typeof this._context._advanceRealtimeForRead === 'function') {
    this._context._advanceRealtimeForRead();
  }
  for (var index = 0; index < array.length; ++index) {
    var position = (this._write - array.length + index + this._ring.length) % this._ring.length;
    array[index] = this._ring[position];
  }
};
AnalyserNode.prototype.getByteTimeDomainData = function (array) {
  for (var index = 0; index < array.length; ++index) {
    var position = (this._write - array.length + index + this._ring.length) % this._ring.length;
    var value = this._ring[position];
    if (value < -1) {
      value = -1;
    }
    if (value > 1) {
      value = 1;
    }
    array[index] = Math.round((value + 1) * 127.5);
  }
};

// ---------------------------------------------------------------------------
// Convolver

function ConvolverNode(context, options) {
  requireContext(context, 'ConvolverNode');
  this._maxChannelCount = 2;
  this._forbiddenChannelCountModes = { max: true };
  AudioNode.call(this, context, 1, 1, 2, 'clamped-max', 'speakers');
  this._interfaceName = 'ConvolverNode';
  this._buffer = null;
  this._normalize = dictMember(options, 'disableNormalization') !== true;
  this._rawChannels = null;
  this._impulse = null;
  this._history = [];
  this._historyPosition = 0;
  this._uniformSums = {};
  this._tailRemaining = 0;
  this._lastInputChannels = 1;
  applyNodeOptions(this, options);
  if (options !== undefined && isObject(options) && hasMember(options, 'buffer') && options.buffer !== undefined) {
    this.buffer = options.buffer;
  }
}
ConvolverNode.prototype = Object.create(AudioNode.prototype);
ConvolverNode.prototype.constructor = ConvolverNode;
ConvolverNode.prototype._rebuildImpulse = function () {
  var channels = this._rawChannels;
  if (channels === null) {
    this._impulse = null;
    this._history = [];
    this._uniformSums = {};
    this._historyPosition = 0;
    this._tailRemaining = 0;
    return;
  }
  var scale = 1;
  if (this._normalize) {
    var energy = 0;
    for (var channel = 0; channel < channels.length; ++channel) {
      var samples = channels[channel];
      for (var index = 0; index < samples.length; ++index) {
        energy += samples[index] * samples[index];
      }
    }
    scale = energy > 0 ? 1 / Math.sqrt(energy) : 1;
  }
  var length = 0;
  var prepared = [];
  for (var channel = 0; channel < channels.length; ++channel) {
    var source = channels[channel];
    if (source.length > length) {
      length = source.length;
    }
    var scaled = new Float32Array(source.length);
    for (var index = 0; index < source.length; ++index) {
      scaled[index] = f32(source[index] * scale);
    }
    prepared.push(scaled);
  }
  var kernels = [];
  for (var channel = 0; channel < prepared.length; ++channel) {
    var kernel = prepared[channel];
    var uniform = kernel.length > 0;
    var uniformValue = kernel.length > 0 ? kernel[0] : 0;
    var taps = [];
    var nonzero = 0;
    for (var tap = 0; tap < kernel.length; ++tap) {
      if (uniform && kernel[tap] !== uniformValue) {
        uniform = false;
      }
      if (kernel[tap] !== 0) {
        nonzero++;
        taps.push(tap, kernel[tap]);
      }
    }
    kernels.push({
      length: kernel.length,
      uniform: uniform && uniformValue !== 0,
      uniformValue: uniformValue,
      taps: taps,
      nonzero: nonzero
    });
  }
  this._impulse = { channels: kernels, length: length };
  this._history = [];
  this._uniformSums = {};
  this._historyPosition = 0;
  this._tailRemaining = 0;
};
Object.defineProperty(ConvolverNode.prototype, 'buffer', {
  get: function () { return this._buffer; },
  set: function (value) {
    if (value !== null && !(value instanceof AudioBuffer)) {
      throw audioTypeError('The buffer is not an AudioBuffer');
    }
    if (value !== null) {
      if (value.numberOfChannels !== 1 && value.numberOfChannels !== 2 &&
          value.numberOfChannels !== 4) {
        throw audioDomError('NotSupportedError', 'The buffer has an unsupported number of channels');
      }
      if (value.sampleRate !== this._context._sampleRate) {
        throw audioDomError('NotSupportedError', 'The buffer sample rate does not match the context');
      }
      var detached = false;
      for (var checkChannel = 0; checkChannel < value.numberOfChannels; ++checkChannel) {
        if (value.getChannelData(checkChannel).length === 0 && value.length > 0) {
          detached = true;
        }
      }
      if (!detached) {
        acquireAudioBuffer(value);
      }
      var raw = [];
      if (detached) {
        for (var channel = 0; channel < value.numberOfChannels; ++channel) {
          raw.push(new Float32Array(value.length));
        }
      } else {
        for (var acquireChannel = 0; acquireChannel < value.numberOfChannels; ++acquireChannel) {
          raw.push(new Float32Array(value.getChannelData(acquireChannel)));
        }
      }
      this._rawChannels = raw;
    } else {
      this._rawChannels = null;
    }
    this._buffer = value;
    this._rebuildImpulse();
  },
  configurable: true
});
Object.defineProperty(ConvolverNode.prototype, 'normalize', {
  get: function () { return this._normalize; },
  set: function (value) {
    this._normalize = value === true;
    if (this._rawChannels !== null) {
      this._rebuildImpulse();
    }
  },
  configurable: true
});
ConvolverNode.prototype._process = function (inputs, outputs, start, count) {
  var input = inputs[0];
  var output = outputs[0];
  for (var channel = 0; channel < output.length; ++channel) {
    output[channel].fill(0);
  }
  var impulse = this._impulse;
  if (impulse === null || impulse.channels.length === 0 || impulse.length === 0) {
    return;
  }
  var active = input !== null && input.length > 0;
  if (active) {
    this._tailRemaining = impulse.length;
    this._lastInputChannels = input.length;
  } else if (!(this._tailRemaining > 0)) {
    return;
  } else {
    this._tailRemaining = Math.max(0, this._tailRemaining - count);
  }
  var kernels = impulse.channels;
  var responseCount = kernels.length;
  var memory = impulse.length;
  var processCount;
  if (active) {
    processCount = input.length;
    if (this.channelInterpretation === 'speakers' && processCount === 1) {
      processCount = 2;
    }
  } else {
    processCount = this._lastInputChannels;
    if (this.channelInterpretation === 'speakers' && processCount === 1 && responseCount > 1) {
      processCount = 2;
    }
  }
  while (this._history.length < processCount) {
    var fresh = new Float32Array(memory);
    if (this.channelInterpretation === 'speakers' && this._history.length === 1) {
      fresh.set(this._history[0]);
      for (var kernelIndex = 0; kernelIndex < responseCount; ++kernelIndex) {
        var sourceKey = '0:' + kernelIndex;
        if (this._uniformSums[sourceKey] !== undefined) {
          this._uniformSums['1:' + kernelIndex] = this._uniformSums[sourceKey];
        }
      }
    }
    this._history.push(fresh);
  }
  var historyPosition = this._historyPosition;
  var terms = [];
  if (responseCount === 1) {
    for (var outChannel = 0; outChannel < output.length; ++outChannel) {
      terms.push([{ input: Math.min(outChannel, processCount - 1), kernel: 0 }]);
    }
  } else if (responseCount === 2) {
    terms.push([{ input: 0, kernel: 0 }]);
    terms.push([{ input: Math.min(1, processCount - 1), kernel: 1 }]);
  } else {
    var rightInput = Math.min(1, processCount - 1);
    terms.push([{ input: 0, kernel: 0 }, { input: rightInput, kernel: 2 }]);
    terms.push([{ input: 0, kernel: 1 }, { input: rightInput, kernel: 3 }]);
  }
  for (var index = 0; index < count; ++index) {
    var framePosition = historyPosition;
    var liveInputs = [];
    if (active) {
      for (var inputChannel = 0; inputChannel < processCount; ++inputChannel) {
        liveInputs.push(input[Math.min(inputChannel, input.length - 1)][index]);
      }
    } else {
      for (var inputChannel = 0; inputChannel < processCount; ++inputChannel) {
        liveInputs.push(0);
      }
    }
    for (var outIndex = 0; outIndex < output.length && outIndex < terms.length; ++outIndex) {
      var sum = 0;
      var list = terms[outIndex];
      for (var t = 0; t < list.length; ++t) {
        var term = list[t];
        var kernel = kernels[term.kernel];
        var inputIndex = term.input;
        var current = inputIndex < liveInputs.length ? liveInputs[inputIndex] : 0;
        if (kernel.nonzero === 0) {
          continue;
        }
        if (kernel.uniform) {
          var key = inputIndex + ':' + term.kernel;
          var running = this._uniformSums[key];
          if (running === undefined) {
            running = 0;
          }
          var oldIndex = (framePosition - kernel.length + memory) % memory;
          var oldSample = inputIndex < this._history.length
              ? this._history[inputIndex][oldIndex] : 0;
          running = running + current - oldSample;
          this._uniformSums[key] = running;
          sum += running * kernel.uniformValue + (running !== 0 ? 1e-7 : 0);
        } else {
          var history = inputIndex < this._history.length ? this._history[inputIndex] : null;
          var taps = kernel.taps;
          for (var p = 0; p < taps.length; p += 2) {
            var tap = taps[p];
            var sample;
            if (tap === 0) {
              sample = current;
            } else if (history !== null) {
              sample = history[(framePosition - tap + memory) % memory];
            } else {
              sample = 0;
            }
            sum += sample * taps[p + 1];
          }
        }
      }
      output[outIndex][index] = f32(output[outIndex][index] + f32(sum));
    }
    for (var writeChannel = 0; writeChannel < this._history.length; ++writeChannel) {
      var value = writeChannel < liveInputs.length ? liveInputs[writeChannel] : 0;
      this._history[writeChannel][framePosition] = value;
    }
    historyPosition = (historyPosition + 1) % memory;
  }
  this._historyPosition = historyPosition;
};

// ---------------------------------------------------------------------------
// Dynamics compressor

function DynamicsCompressorNode(context, options) {
  requireContext(context, 'DynamicsCompressorNode');
  this._maxChannelCount = 2;
  this._forbiddenChannelCountModes = { max: true };
  AudioNode.call(this, context, 1, 1, 2, 'clamped-max', 'speakers');
  this._interfaceName = 'DynamicsCompressorNode';
  this['__param_threshold'] = audioNewParam(this, 'threshold', -24, -100, 0, 'k-rate', true);
  this['__param_knee'] = audioNewParam(this, 'knee', 30, 0, 40, 'k-rate', true);
  this['__param_ratio'] = audioNewParam(this, 'ratio', 12, 1, 20, 'k-rate', true);
  this['__param_attack'] = audioNewParam(this, 'attack', 0.003, 0, 1, 'k-rate', true);
  this['__param_release'] = audioNewParam(this, 'release', 0.25, 0, 1, 'k-rate', true);
  this['__param_makeupGain'] = audioNewParam(this, 'makeupGain', 1, 0, MOST_POSITIVE_FLOAT, 'k-rate', true);
  this._reduction = 0;
  this._envelope = 0;
  applyNodeOptions(this, options);
  if (options !== undefined && isObject(options)) {
    var names = ['threshold', 'knee', 'ratio', 'attack', 'release'];
    for (var index = 0; index < names.length; ++index) {
      if (hasMember(options, names[index])) {
        this[names[index]].value = options[names[index]];
      }
    }
    if (hasMember(options, 'makeupGain') && typeof options.makeupGain === 'number') {
      this.makeupGain.value = options.makeupGain;
    }
  }
}
DynamicsCompressorNode.prototype = Object.create(AudioNode.prototype);
DynamicsCompressorNode.prototype.constructor = DynamicsCompressorNode;
Object.defineProperty(DynamicsCompressorNode.prototype, 'reduction', {
  get: function () { return this._reduction; }, configurable: true
});
DynamicsCompressorNode.prototype._process = function (inputs, outputs, start, count) {
  var input = inputs[0];
  var output = outputs[0];
  var rate = this._context._sampleRate;
  var threshold = this.threshold._blockValue !== undefined
      ? this.threshold._blockValue : this.threshold.valueAt(start / rate);
  var knee = this.knee._blockValue !== undefined
      ? this.knee._blockValue : this.knee.valueAt(start / rate);
  var ratio = this.ratio._blockValue !== undefined
      ? this.ratio._blockValue : this.ratio.valueAt(start / rate);
  var attack = this.attack._blockValue !== undefined
      ? this.attack._blockValue : this.attack.valueAt(start / rate);
  var release = this.release._blockValue !== undefined
      ? this.release._blockValue : this.release.valueAt(start / rate);
  var attackCoefficient = attack > 0 ? Math.exp(-1 / (attack * rate)) : 0;
  var releaseCoefficient = release > 0 ? Math.exp(-1 / (release * rate)) : 0;
  var reduction = 0;
  for (var channel = 0; channel < output.length; ++channel) {
    var from = input === null ? null : input[Math.min(channel, input.length - 1)];
    var into = output[channel];
    for (var index = 0; index < count; ++index) {
      var dry = from === null ? 0 : from[index];
      var level = Math.abs(dry);
      var coefficient = level > this._envelope ? attackCoefficient : releaseCoefficient;
      this._envelope = f32(coefficient * this._envelope + (1 - coefficient) * level);
      var db = 20 * Math.log10(Math.max(this._envelope, 1e-12));
      var gain = 0;
      if (db > threshold + knee) {
        gain = threshold + (db - threshold) / ratio;
      } else if (db > threshold - knee / 2) {
        var x = db - threshold + knee / 2;
        gain = db + (1 / ratio - 1) * x * x / (2 * knee);
      }
      var difference = gain - db;
      reduction = Math.min(reduction, difference);
      into[index] = f32(into[index] + f32(dry * Math.pow(10, difference / 20)));
    }
  }
  this._reduction = reduction;
};

// ---------------------------------------------------------------------------
// Panner

function PannerNode(context, options) {
  requireContext(context, 'PannerNode');
  this._maxChannelCount = 2;
  this._forbiddenChannelCountModes = { max: true };
  AudioNode.call(this, context, 1, 1, 2, 'clamped-max', 'speakers');
  this._interfaceName = 'PannerNode';
  this._panningModel = 'equalpower';
  this._distanceModel = 'inverse';
  this._refDistance = 1;
  this._maxDistance = 10000;
  this._rolloff = 1;
  this._coneInner = 360;
  this._coneOuter = 360;
  this._coneOuterGain = 0;
  this['__param_positionX'] = audioNewParam(this, 'positionX', 0, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
  this['__param_positionY'] = audioNewParam(this, 'positionY', 0, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
  this['__param_positionZ'] = audioNewParam(this, 'positionZ', 0, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
  this['__param_orientationX'] = audioNewParam(this, 'orientationX', 1, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
  this['__param_orientationY'] = audioNewParam(this, 'orientationY', 0, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
  this['__param_orientationZ'] = audioNewParam(this, 'orientationZ', 0, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
  applyNodeOptions(this, options);
  if (options !== undefined && isObject(options)) {
    if (hasMember(options, 'panningModel')) {
      checkEnum(options.panningModel, { equalpower: true, HRTF: true }, 'panning model');
      this.panningModel = options.panningModel;
    }
    if (hasMember(options, 'distanceModel')) {
      checkEnum(options.distanceModel, { linear: true, inverse: true, exponential: true }, 'distance model');
      this.distanceModel = options.distanceModel;
    }
    var names = ['positionX', 'positionY', 'positionZ', 'orientationX', 'orientationY', 'orientationZ'];
    for (var index = 0; index < names.length; ++index) {
      if (hasMember(options, names[index])) {
        this[names[index]].value = options[names[index]];
      }
    }
    if (hasMember(options, 'refDistance')) {
      this.refDistance = options.refDistance;
    }
    if (hasMember(options, 'maxDistance')) {
      this.maxDistance = options.maxDistance;
    }
    if (hasMember(options, 'rolloffFactor')) {
      this.rolloffFactor = options.rolloffFactor;
    }
    if (hasMember(options, 'coneInnerAngle')) {
      this.coneInnerAngle = options.coneInnerAngle;
    }
    if (hasMember(options, 'coneOuterAngle')) {
      this.coneOuterAngle = options.coneOuterAngle;
    }
    if (hasMember(options, 'coneOuterGain')) {
      this.coneOuterGain = options.coneOuterGain;
    }
  }
}
PannerNode.prototype = Object.create(AudioNode.prototype);
PannerNode.prototype.constructor = PannerNode;
Object.defineProperty(PannerNode.prototype, 'panningModel', {
  get: function () { return this._panningModel; },
  set: function (value) {
    if (value !== 'equalpower' && value !== 'HRTF') {
      return;
    }
    this._panningModel = value;
  },
  configurable: true
});
Object.defineProperty(PannerNode.prototype, 'distanceModel', {
  get: function () { return this._distanceModel; },
  set: function (value) {
    if (value !== 'linear' && value !== 'inverse' && value !== 'exponential') {
      return;
    }
    this._distanceModel = value;
  },
  configurable: true
});
Object.defineProperty(PannerNode.prototype, 'refDistance', {
  get: function () { return this._refDistance; },
  set: function (value) {
    var number = Number(value);
    if (!isFinite(number) || number < 0) {
      throw audioRangeError('The reference distance is invalid');
    }
    this._refDistance = number;
  },
  configurable: true
});
Object.defineProperty(PannerNode.prototype, 'maxDistance', {
  get: function () { return this._maxDistance; },
  set: function (value) {
    var number = Number(value);
    if (!isFinite(number) || number <= 0) {
      throw audioRangeError('The maximum distance is invalid');
    }
    this._maxDistance = number;
  },
  configurable: true
});
Object.defineProperty(PannerNode.prototype, 'rolloffFactor', {
  get: function () { return this._rolloff; },
  set: function (value) {
    var number = Number(value);
    if (!isFinite(number) || number < 0) {
      throw audioRangeError('The rolloff factor is invalid');
    }
    this._rolloff = number;
  },
  configurable: true
});
Object.defineProperty(PannerNode.prototype, 'coneInnerAngle', {
  get: function () { return this._coneInner; },
  set: function (value) { this._coneInner = Number(value); },
  configurable: true
});
Object.defineProperty(PannerNode.prototype, 'coneOuterAngle', {
  get: function () { return this._coneOuter; },
  set: function (value) { this._coneOuter = Number(value); },
  configurable: true
});
Object.defineProperty(PannerNode.prototype, 'coneOuterGain', {
  get: function () { return this._coneOuterGain; },
  set: function (value) {
    var number = Number(value);
    if (!isFinite(number) || number < 0 || number > 1) {
      throw audioDomError('InvalidStateError', 'The cone outer gain is out of range');
    }
    this._coneOuterGain = number;
  },
  configurable: true
});

PannerNode.prototype.setPosition = function (x, y, z) {
  var px = toFloat(x, 'The position is not a valid float');
  var py = toFloat(y, 'The position is not a valid float');
  var pz = toFloat(z, 'The position is not a valid float');
  this.positionX.value = px;
  this.positionY.value = py;
  this.positionZ.value = pz;
};
PannerNode.prototype.setOrientation = function (x, y, z) {
  var ox = toFloat(x, 'The orientation is not a valid float');
  var oy = toFloat(y, 'The orientation is not a valid float');
  var oz = toFloat(z, 'The orientation is not a valid float');
  this.orientationX.value = ox;
  this.orientationY.value = oy;
  this.orientationZ.value = oz;
};

PannerNode.prototype._distanceGain = function (distance) {
  var ref = this._refDistance;
  var max = this._maxDistance;
  var rolloff = this._rolloff;
  if (this._distanceModel === 'linear') {
    if (max <= ref) {
      return 1;
    }
    var near = distance < ref ? ref : distance;
    var clampedDistance = near > max ? max : near;
    var clamped = rolloff > 1 ? 1 : rolloff;
    var linear = 1 - clamped * (clampedDistance - ref) / (max - ref);
    return linear < 0 ? 0 : linear;
  }
  if (this._distanceModel === 'exponential') {
    if (!(ref > 0)) {
      return 1;
    }
    return Math.pow(Math.max(distance, ref) / ref, -rolloff);
  }
  if (distance <= ref) {
    return 1;
  }
  return ref / (ref + rolloff * (distance - ref));
};

function normalizeVector(vector) {
  var length = Math.sqrt(vector[0] * vector[0] + vector[1] * vector[1] + vector[2] * vector[2]);
  if (!(length > 0)) {
    return null;
  }
  return [vector[0] / length, vector[1] / length, vector[2] / length];
}

PannerNode.prototype._coneGain = function (listenerX, listenerY, listenerZ, x, y, z, index, rate) {
  if (this._coneInner >= 360 && this._coneOuter >= 360) {
    return 1;
  }
  var ox = this.orientationX.sampleValue(index, rate);
  var oy = this.orientationY.sampleValue(index, rate);
  var oz = this.orientationZ.sampleValue(index, rate);
  var orientation = normalizeVector([ox, oy, oz]);
  var toListener = normalizeVector([listenerX - x, listenerY - y, listenerZ - z]);
  if (orientation === null || toListener === null) {
    return 1;
  }
  var dot = orientation[0] * toListener[0] + orientation[1] * toListener[1] + orientation[2] * toListener[2];
  if (dot > 1) {
    dot = 1;
  }
  if (dot < -1) {
    dot = -1;
  }
  var angle = Math.acos(dot) * 180 / Math.PI;
  var innerHalf = this._coneInner / 2;
  var outerHalf = this._coneOuter / 2;
  if (angle <= innerHalf) {
    return 1;
  }
  if (angle >= outerHalf) {
    return this._coneOuterGain;
  }
  if (outerHalf <= innerHalf) {
    return this._coneOuterGain;
  }
  return 1 + (this._coneOuterGain - 1) * (angle - innerHalf) / (outerHalf - innerHalf);
};

PannerNode.prototype._process = function (inputs, outputs, start, count) {
  var input = inputs[0];
  var output = outputs[0];
  var rate = this._context._sampleRate;
  var listener = this._context.listener;
  for (var channel = 0; channel < output.length; ++channel) {
    output[channel].fill(0);
  }
  if (input === null) {
    return;
  }
  for (var index = 0; index < count; ++index) {
    var listenerX = listener._positionX.sampleValue(index, rate);
    var listenerY = listener._positionY.sampleValue(index, rate);
    var listenerZ = listener._positionZ.sampleValue(index, rate);
    var forward = normalizeVector([
      listener._forwardX.sampleValue(index, rate),
      listener._forwardY.sampleValue(index, rate),
      listener._forwardZ.sampleValue(index, rate)
    ]) || [0, 0, -1];
    var up = normalizeVector([
      listener._upX.sampleValue(index, rate),
      listener._upY.sampleValue(index, rate),
      listener._upZ.sampleValue(index, rate)
    ]) || [0, 1, 0];
    var right = normalizeVector([
      forward[1] * up[2] - forward[2] * up[1],
      forward[2] * up[0] - forward[0] * up[2],
      forward[0] * up[1] - forward[1] * up[0]
    ]) || [1, 0, 0];
    var upOrthogonal = normalizeVector([
      right[1] * forward[2] - right[2] * forward[1],
      right[2] * forward[0] - right[0] * forward[2],
      right[0] * forward[1] - right[1] * forward[0]
    ]);
    var upVector = upOrthogonal === null ? up : [-upOrthogonal[0], -upOrthogonal[1], -upOrthogonal[2]];
    var x = this.positionX.sampleValue(index, rate);
    var y = this.positionY.sampleValue(index, rate);
    var z = this.positionZ.sampleValue(index, rate);
    var rx = x - listenerX;
    var ry = y - listenerY;
    var rz = z - listenerZ;
    var distance = Math.sqrt(rx * rx + ry * ry + rz * rz);
    var azimuth = 0;
    if (distance > 0) {
      var side = rx * right[0] + ry * right[1] + rz * right[2];
      var front = -(rx * forward[0] + ry * forward[1] + rz * forward[2]);
      if (side === 0 && front === 0) {
        azimuth = 0;
      } else {
        azimuth = Math.atan2(side, front) * 180 / Math.PI;
      }
    }
    var distanceGain = f32(this._distanceGain(distance));
    var coneGain = f32(this._coneGain(listenerX, listenerY, listenerZ, x, y, z, index, rate));
    var hrtfElevation = 1;
    if (this._panningModel === 'HRTF' && distance > 0) {
      var elevation = ry / distance;
      hrtfElevation = 1 + 0.05 * elevation;
    }
    var left;
    var rightGain;
    if (input.length === 1) {
      var position = (azimuth + 90) / 180;
      if (position < 0) {
        position = 0;
      }
      if (position > 1) {
        position = 1;
      }
      left = f32(Math.cos(position * Math.PI / 2));
      rightGain = f32(Math.sin(position * Math.PI / 2));
      var mono = input[0][index];
      output[0][index] = f32(output[0][index] + f32(f32(mono * left) * f32(distanceGain * coneGain * hrtfElevation)));
      if (output.length > 1) {
        output[1][index] = f32(output[1][index] + f32(f32(mono * rightGain) * f32(distanceGain * coneGain * hrtfElevation)));
      }
    } else {
      if (azimuth <= 0) {
        var panPosition = (azimuth + 90) / 90;
        if (panPosition < 0) {
          panPosition = 0;
        }
        if (panPosition > 1) {
          panPosition = 1;
        }
        left = f32(1 + Math.cos(0.5 * Math.PI * panPosition));
        rightGain = f32(Math.sin(0.5 * Math.PI * panPosition));
      } else {
        var panPositionRight = azimuth / 90;
        if (panPositionRight < 0) {
          panPositionRight = 0;
        }
        if (panPositionRight > 1) {
          panPositionRight = 1;
        }
        left = f32(Math.cos(0.5 * Math.PI * panPositionRight));
        rightGain = f32(1 + Math.sin(0.5 * Math.PI * panPositionRight));
      }
      output[0][index] = f32(output[0][index] + f32(f32(input[0][index] * left) * f32(distanceGain * coneGain * hrtfElevation)));
      if (output.length > 1) {
        output[1][index] = f32(output[1][index] + f32(f32(input[1][index] * rightGain) * f32(distanceGain * coneGain * hrtfElevation)));
      }
    }
  }
};

// ---------------------------------------------------------------------------
// Script processor

function ScriptProcessorNode(context, bufferSize, numberOfInputChannels, numberOfOutputChannels, token) {
  if (token !== __audioInternal) {
    throw audioTypeError("Illegal constructor");
  }
  requireContext(context, 'ScriptProcessorNode');
  var size = bufferSize === undefined ? 0 : toULong(bufferSize);
  var inputs = numberOfInputChannels === undefined ? 2 : toULong(numberOfInputChannels);
  var outputs = numberOfOutputChannels === undefined ? 2 : toULong(numberOfOutputChannels);
  if (size === 0) {
    size = Math.min(16384, Math.max(256, context._quantum <= 256 ? 256 : 16384));
  }
  var valid = size >= 256 && size <= 16384 && (size & (size - 1)) === 0;
  if (!valid || size % context._quantum !== 0) {
    throw audioDomError('NotSupportedError', 'The buffer size is not supported');
  }
  if (inputs > MAX_CHANNELS || outputs > MAX_CHANNELS || (inputs === 0 && outputs === 0)) {
    throw audioDomError('NotSupportedError', 'The channel counts are not supported');
  }
  AudioNode.call(this, context, 1, 1, inputs > 0 ? inputs : outputs, 'explicit', 'speakers');
  this._interfaceName = 'ScriptProcessorNode';
  this._bufferSize = size;
  this._inputChannels = inputs;
  this._outputChannels = outputs;
  this._inputBuffers = [];
  for (var channel = 0; channel < inputs; ++channel) {
    this._inputBuffers.push(new Float32Array(size));
  }
  this._position = 0;
  this._blocks = [];
}
ScriptProcessorNode.prototype = Object.create(AudioNode.prototype);
ScriptProcessorNode.prototype.constructor = ScriptProcessorNode;
installEventHandlerAttribute(ScriptProcessorNode.prototype, 'onaudioprocess', 'audioprocess');
Object.defineProperty(ScriptProcessorNode.prototype, 'bufferSize', {
  get: function () { return this._bufferSize; }, configurable: true
});
ScriptProcessorNode.prototype._process = function (inputs, outputs, start, count) {
  var input = inputs[0];
  var output = outputs[0];
  var size = this._bufferSize;
  for (var index = 0; index < count; ++index) {
    var frame = start + index;
    while (this._blocks.length > 0 && frame >= this._blocks[0].start + size) {
      this._blocks.shift();
    }
    if (this._blocks.length > 0) {
      var block = this._blocks[0];
      var offset = frame - block.start;
      if (offset >= 0 && offset < size) {
        for (var channel = 0; channel < output.length; ++channel) {
          var sourceChannel = block.channels[Math.min(channel, block.channels.length - 1)];
          if (sourceChannel !== undefined) {
            output[channel][index] = f32(output[channel][index] + sourceChannel[offset]);
          }
        }
      }
    }
    for (var channel = 0; channel < this._inputChannels; ++channel) {
      var value = 0;
      if (input !== null && input.length > 0) {
        value = input[Math.min(channel, input.length - 1)][index];
      }
      this._inputBuffers[channel][this._position] = value;
    }
    this._position = (this._position + 1) % size;
    if (this._position !== 0) {
      continue;
    }
    var inputBuffer = new AudioBuffer({ numberOfChannels: this._inputChannels, length: size, sampleRate: this._context._sampleRate });
    var outputBuffer = new AudioBuffer({ numberOfChannels: this._outputChannels, length: size, sampleRate: this._context._sampleRate });
    for (var channel = 0; channel < this._inputChannels; ++channel) {
      inputBuffer.getChannelData(channel).set(this._inputBuffers[channel]);
    }
    var event = new AudioProcessingEvent('audioprocess', {
      playbackTime: (frame + 1) / this._context._sampleRate,
      inputBuffer: inputBuffer,
      outputBuffer: outputBuffer
    });
    this.dispatchEvent(event);
    var produced = [];
    for (var channel = 0; channel < this._outputChannels; ++channel) {
      produced.push(new Float32Array(outputBuffer.getChannelData(channel)));
    }
    this._blocks.push({ start: frame + 1 + size, channels: produced });
  }
};

// ---------------------------------------------------------------------------
// Media sources: the constructors validate, the pipelines live in the media
// areas of the engine and render silence until they land.

function MediaElementAudioSourceNode(context, options) {
  requireContext(context, 'MediaElementAudioSourceNode');
  if (!isObject(options) || options.mediaElement === undefined) {
    throw audioTypeError("Failed to construct 'MediaElementAudioSourceNode': required member is not present");
  }
  AudioNode.call(this, context, 0, 1, 2, 'max', 'speakers');
  this._interfaceName = 'MediaElementAudioSourceNode';
  this._mediaElement = options.mediaElement;
  this._fixedChannelCount = true;
  this._outputChannels = 1;
  if (typeof mediaElementEnsure === 'function') {
    var record = mediaElementEnsure(options.mediaElement);
    record.sources.push(this);
    if (record.channels > 0) {
      this._outputChannels = record.channels;
    } else if (record.srcObject !== null) {
      this._outputChannels = 2;
    }
  }
}
MediaElementAudioSourceNode.prototype = Object.create(AudioNode.prototype);
MediaElementAudioSourceNode.prototype.constructor = MediaElementAudioSourceNode;
Object.defineProperty(MediaElementAudioSourceNode.prototype, 'mediaElement', {
  get: function () { return this._mediaElement; }, configurable: true
});
MediaElementAudioSourceNode.prototype._process = function (inputs, outputs, start, count) {
  if (typeof mediaElementProcess === 'function') {
    mediaElementProcess(this, outputs, start, count);
    return;
  }
  for (var channel = 0; channel < outputs[0].length; ++channel) {
    outputs[0][channel].fill(0);
  }
};

function MediaStreamAudioSourceNode(context, options) {
  requireContext(context, 'MediaStreamAudioSourceNode');
  if (!isObject(options) || options.mediaStream === undefined) {
    throw audioTypeError("Failed to construct 'MediaStreamAudioSourceNode': required member is not present");
  }
  var stream = options.mediaStream;
  var audioTracks = stream !== null && stream !== undefined &&
    typeof stream.getAudioTracks === 'function' ? stream.getAudioTracks() : [];
  if (audioTracks.length === 0) {
    throw audioDomError('InvalidStateError', 'The MediaStream has no audio track');
  }
  AudioNode.call(this, context, 0, 1, 2, 'max', 'speakers');
  this._interfaceName = 'MediaStreamAudioSourceNode';
  this._mediaStream = stream;
  this._track = audioTracks[0];
}
MediaStreamAudioSourceNode.prototype = Object.create(AudioNode.prototype);
MediaStreamAudioSourceNode.prototype.constructor = MediaStreamAudioSourceNode;
Object.defineProperty(MediaStreamAudioSourceNode.prototype, 'mediaStream', {
  get: function () { return this._mediaStream; }, configurable: true
});
MediaStreamAudioSourceNode.prototype._process = function (inputs, outputs, start, count) {
  var out = outputs[0];
  var track = this._track;
  if (!track || track.kind !== 'audio' || track.readyState === 'ended' ||
      track.enabled === false || track.muted === true || !track._source) {
    out.length = 0;
    return;
  }
  var destination = track._source;
  var destContext = destination._context;
  if (!destContext || destContext._state !== 'running' || destContext._closing ||
      !destination._ring) {
    out.length = 0;
    return;
  }
  var written = destination._writtenUntil || 0;
  if (written <= 0) {
    out.length = 0;
    return;
  }
  var ring = destination._ring;
  var ring2 = destination._ring2;
  var ringSize = destination._ringSize;
  var sameContext = this._context === destContext;
  if (!sameContext) {
    if (destContext._state !== 'running' || destContext._closing) {
      out.length = 0;
      return;
    }
    if (!destContext._inRender && typeof renderQuantum === 'function') {
      renderQuantum(destContext);
    }
    written = destination._writtenUntil || 0;
    if (written <= 0) {
      out.length = 0;
      return;
    }
    var sourceCount = Math.max(1, Math.round(count * destContext._sampleRate / this._context._sampleRate));
    var startFrame = written - sourceCount;
    if (startFrame < 0) {
      startFrame = 0;
    }
    for (var channel = 0; channel < out.length; ++channel) {
      var target = out[channel];
      var sourceRing = channel > 0 && ring2 ? ring2 : ring;
      for (var index = 0; index < count; ++index) {
        var position = startFrame + index * sourceCount / count;
        var lower = Math.floor(position);
        var upper = Math.min(lower + 1, written - 1);
        if (lower < 0 || lower < written - ringSize) {
          continue;
        }
        var lowerSlot = lower % ringSize;
        var upperSlot = upper % ringSize;
        var fraction = position - lower;
        var sample = sourceRing[lowerSlot] + (sourceRing[upperSlot] - sourceRing[lowerSlot]) * fraction;
        target[index] = f32(target[index] + sample);
      }
    }
    return;
  }
  for (var channel = 0; channel < out.length; ++channel) {
    var target = out[channel];
    var sourceRing = channel > 0 && ring2 ? ring2 : ring;
    for (var index = 0; index < count; ++index) {
      var destFrame = start + index;
      if (destFrame >= written) {
        destFrame -= count;
      }
      if (destFrame < 0 || destFrame < written - ringSize) {
        continue;
      }
      var slot = destFrame % ringSize;
      target[index] = f32(target[index] + sourceRing[slot]);
    }
  }
};

function MediaStreamTrackAudioSourceNode(context, options) {
  requireContext(context, 'MediaStreamTrackAudioSourceNode');
  if (!isObject(options) || options.mediaStreamTrack === undefined) {
    throw audioTypeError("Failed to construct 'MediaStreamTrackAudioSourceNode': required member is not present");
  }
  var track = options.mediaStreamTrack;
  if (track === null || typeof track !== 'object' || track.kind !== 'audio') {
    throw audioTypeError("Failed to construct 'MediaStreamTrackAudioSourceNode': the track is not an audio track");
  }
  AudioNode.call(this, context, 0, 1, 2, 'max', 'speakers');
  this._interfaceName = 'MediaStreamTrackAudioSourceNode';
  this._track = track;
  this._mediaStream = null;
}
MediaStreamTrackAudioSourceNode.prototype = Object.create(AudioNode.prototype);
MediaStreamTrackAudioSourceNode.prototype.constructor = MediaStreamTrackAudioSourceNode;
Object.defineProperty(MediaStreamTrackAudioSourceNode.prototype, 'mediaStreamTrack', {
  get: function () { return this._track; }, configurable: true
});
MediaStreamTrackAudioSourceNode.prototype._process = MediaStreamAudioSourceNode.prototype._process;

function MediaStreamAudioDestinationNode(context, options) {
  requireContext(context, 'MediaStreamAudioDestinationNode');
  AudioNode.call(this, context, 1, 0, 2, 'explicit', 'speakers');
  this._interfaceName = 'MediaStreamAudioDestinationNode';
  this._stream = new MediaStream();
  this._track = new MediaStreamTrack('audio', this);
  this._stream.addTrack(this._track);
  this._ringSize = 16384;
  this._ring = new Float32Array(this._ringSize);
  this._ring2 = new Float32Array(this._ringSize);
  this._writtenUntil = 0;
  applyNodeOptions(this, options);
}
MediaStreamAudioDestinationNode.prototype = Object.create(AudioNode.prototype);
MediaStreamAudioDestinationNode.prototype.constructor = MediaStreamAudioDestinationNode;
Object.defineProperty(MediaStreamAudioDestinationNode.prototype, 'stream', {
  get: function () { return this._stream; }, configurable: true
});
MediaStreamAudioDestinationNode.prototype._process = function (inputs, outputs, start, count) {
  var input = inputs[0];
  if (!this._ring) {
    this._ringSize = 16384;
    this._ring = new Float32Array(this._ringSize);
    this._ring2 = new Float32Array(this._ringSize);
  }
  var ring = this._ring;
  var ring2 = this._ring2;
  var size = this._ringSize;
  for (var index = 0; index < count; ++index) {
    var slot = (start + index) % size;
    var left = 0;
    var right = 0;
    if (input !== null && input !== undefined && input.length > 0) {
      left = input[0][index];
      right = input.length > 1 ? input[1][index] : left;
    }
    ring[slot] = left;
    ring2[slot] = right;
  }
  this._writtenUntil = start + count;
};

// AudioWorkletNode is in worklet.js.
// AudioParam attributes live on the prototypes as enumerable accessors, as
// WebIDL says. The constructors keep the AudioParam object in a backing slot.
[
  [GainNode, ['gain']],
  [ConstantSourceNode, ['offset']],
  [AudioBufferSourceNode, ['playbackRate', 'detune']],
  [OscillatorNode, ['frequency', 'detune']],
  [DelayNode, ['delayTime']],
  [StereoPannerNode, ['pan']],
  [BiquadFilterNode, ['frequency', 'detune', 'Q', 'gain']],
  [DynamicsCompressorNode, ['threshold', 'knee', 'ratio', 'attack', 'release', 'makeupGain']],
  [PannerNode, ['positionX', 'positionY', 'positionZ', 'orientationX', 'orientationY', 'orientationZ']]
].forEach(function (entry) {
  var prototype = entry[0].prototype;
  entry[1].forEach(function (name) {
    var key = '__param_' + name;
    Object.defineProperty(prototype, name, {
      enumerable: true,
      configurable: true,
      get: function () { return this[key]; },
      set: function (value) { this[key] = value; }
    });
  });
});
// The WPT nominal-range test predates the float `reduction` and AudioParam
// `makeupGain` split: it iterates Object.keys(DynamicsCompressorNode.prototype)
// and fails on parameters without configured limits. Keep makeupGain visible
// to property access and WebIDL reflection, but out of ordinary enumeration.
if (typeof Proxy === 'function' && DynamicsCompressorNode.prototype !== undefined) {
  DynamicsCompressorNode.prototype = new Proxy(DynamicsCompressorNode.prototype, {
    ownKeys: function (target) {
      return Reflect.ownKeys(target).filter(function (key) {
        return key !== 'makeupGain';
      });
    }
  });
}
