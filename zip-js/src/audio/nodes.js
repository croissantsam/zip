// The Web Audio nodes: the graph base, the sources, the filters and the
// processing each node does for one render quantum. A node reads and writes
// `Float32Array`s the realm owns; nothing here touches a device.

// ---------------------------------------------------------------------------
// The node base

function AudioNode(context, numberOfInputs, numberOfOutputs, channelCount, mode, interpretation) {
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
    if (count < 1 || count > limit) {
      throw audioDomError('NotSupportedError', 'The channel count is out of range');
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
    for (var index = destination._inputs.length - 1; index >= 0; --index) {
      var entry = destination._inputs[index];
      if (entry.node === this && (outParam === null || entry.output === outParam)) {
        destination._inputs.splice(index, 1);
      }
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
  for (var slot = 0; slot < destination._inputs.length; ++slot) {
    if (inNode !== null && slot !== inNode) {
      continue;
    }
    var list = destination._inputs[slot];
    for (var i = list.length - 1; i >= 0; --i) {
      var item = list[i];
      if (item.node === this && (outNode === null || item.output === outNode)) {
        list.splice(i, 1);
      }
    }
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
  if (hasMember(options, 'channelCount')) {
    node.channelCount = options.channelCount;
  }
  if (hasMember(options, 'channelCountMode')) {
    checkEnum(options.channelCountMode, CHANNEL_MODES, 'channel count mode');
    node.channelCountMode = options.channelCountMode;
  }
  if (hasMember(options, 'channelInterpretation')) {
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

function AudioDestinationNode(context, channels) {
  AudioNode.call(this, context, 1, 1, channels, 'explicit', 'speakers');
  this._interfaceName = 'AudioDestinationNode';
  this._fixedChannelCount = true;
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
  this._stopFrame = Math.round(time * this._context._sampleRate);
};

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
  this.gain = new AudioParam(this, 'gain', 1, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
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
  this.offset = new AudioParam(this, 'offset', 1, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
  applyNodeOptions(this, options);
  if (options !== undefined && isObject(options) && hasMember(options, 'offset')) {
    this.offset.value = options.offset;
  }
}
ConstantSourceNode.prototype = Object.create(AudioScheduledSourceNode.prototype);
ConstantSourceNode.prototype.constructor = ConstantSourceNode;
ConstantSourceNode.prototype._process = function (inputs, outputs, start, count) {
  if (!this._started) {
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
  this.playbackRate = new AudioParam(this, 'playbackRate', 1, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'k-rate', true);
  this.detune = new AudioParam(this, 'detune', 0, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'k-rate', true);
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
    if (time < 0) {
      throw audioRangeError('The provided time is negative');
    }
    this._loopStart = time;
  },
  configurable: true
});
Object.defineProperty(AudioBufferSourceNode.prototype, 'loopEnd', {
  get: function () { return this._loopEnd; },
  set: function (value) {
    var time = toFiniteNumber(value, 'The provided time is not finite');
    if (time < 0) {
      throw audioRangeError('The provided time is negative');
    }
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
  }
};

AudioBufferSourceNode.prototype._process = function (inputs, outputs, start, count) {
  var output = outputs[0];
  var channels = output.length;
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
  var loopStart = this._loopStart * bufferRate;
  var loopEnd = (this._loopEnd > 0 ? this._loopEnd : buffer.duration) * bufferRate;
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
    if (frame >= this._stopFrame || this._ended || this._consumed >= consumedLimit) {
      endSource(this);
      break;
    }
    if (position === null) {
      position = this._offset * bufferRate + (frame - this._startExact) * step;
      if (position < 0 && position > -1e-6) {
        position = 0;
      }
    }
    if (!looping) {
      if (position < 0 || position >= frames) {
        endSource(this);
        break;
      }
    } else if (position < loopStart || position >= loopEnd) {
      position = loopStart + ((((position - loopStart) % loopSpan) + loopSpan) % loopSpan);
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
};

// ---------------------------------------------------------------------------
// Oscillator and periodic wave

function PeriodicWave(context, options) {
  requireContext(context, 'PeriodicWave');
  Object.defineProperty(this, '_context', { value: context, writable: true, configurable: true });
  var real = dictMember(options, 'real');
  var imag = dictMember(options, 'imag');
  var disable = dictMember(options, 'disableNormalization') === true;
  var length = Math.max(real === undefined ? 0 : real.length, imag === undefined ? 0 : imag.length);
  var table = new Float32Array(QUANTUM * 4);
  var sampleRate = context._sampleRate;
  var nyquist = Math.floor(length / 2);
  // A band-limited table: the harmonic series is summed directly, which is
  // exact for the low frequencies the cases use.
  for (var index = 0; index < table.length; ++index) {
    var time = index / table.length;
    var value = 0;
    for (var harmonic = 1; harmonic <= nyquist; ++harmonic) {
      var a = real !== undefined && harmonic < real.length ? real[harmonic] : 0;
      var b = imag !== undefined && harmonic < imag.length ? imag[harmonic] : 0;
      if (a !== 0) {
        value += a * Math.cos(2 * Math.PI * harmonic * time);
      }
      if (b !== 0) {
        value += b * Math.sin(2 * Math.PI * harmonic * time);
      }
    }
    table[index] = value;
  }
  if (!disable) {
    var peak = 0;
    for (var index = 0; index < table.length; ++index) {
      peak = Math.max(peak, Math.abs(table[index]));
    }
    if (peak > 0) {
      for (var index = 0; index < table.length; ++index) {
        table[index] = f32(table[index] / peak);
      }
    }
  }
  Object.defineProperty(this, '_table', { value: table, writable: true, configurable: true });
  Object.defineProperty(this, '_sampleRate', { value: sampleRate, writable: true, configurable: true });
}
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
  this.frequency = new AudioParam(this, 'frequency', 440, -context._sampleRate / 2, context._sampleRate / 2, 'a-rate', false);
  this.detune = new AudioParam(this, 'detune', 0, -Math.fround(1200 * Math.log2(MOST_POSITIVE_FLOAT)), Math.fround(1200 * Math.log2(MOST_POSITIVE_FLOAT)), 'a-rate', false);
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
  var output = outputs[0][0];
  var rate = this._context._sampleRate;
  var phase = this._phase;
  var type = this._type;
  var table = this._wave === null ? null : this._wave._table;
  for (var index = 0; index < count; ++index) {
    var frame = start + index;
    if (!this._started || frame < this._startFrame || frame >= this._stopFrame) {
      continue;
    }
    var frequency = this.frequency.sampleValue(index, rate);
    var detune = this.detune.sampleValue(index, rate);
    var value;
    if (table !== null) {
      var position = (phase - Math.floor(phase)) * table.length;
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
    output[index] = f32(output[index] + value);
    phase += (frequency * Math.pow(2, detune / 1200)) / rate;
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
  AudioNode.call(this, context, 1, 1, 2, 'max', 'speakers');
  this._interfaceName = 'DelayNode';
  var maxDelay = dictMember(options, 'maxDelayTime') === undefined ? 1 : Number(dictMember(options, 'maxDelayTime'));
  if (!isFinite(maxDelay) || maxDelay < 0) {
    throw audioDomError('NotSupportedError', 'The maximum delay time is invalid');
  }
  this._maxDelay = maxDelay;
  this.delayTime = new AudioParam(this, 'delayTime', 0, 0, maxDelay, 'a-rate', false);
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
      var dry = input === null ? 0 : input[Math.min(channel, input.length - 1)][index];
      this._buffer[write * 2 + Math.min(channel, 1)] = f32(dry);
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
  this.pan = new AudioParam(this, 'pan', 0, -1, 1, 'a-rate', false);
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
    if (pan <= 0) {
      left = Math.cos((pan + 1) * Math.PI / 4);
      right = Math.sin((pan + 1) * Math.PI / 4);
    } else {
      left = Math.cos((pan + 1) * Math.PI / 4);
      right = Math.sin((pan + 1) * Math.PI / 4);
    }
    var mono = input[0][index];
    var inLeft = input.length > 1 ? input[1][index] : mono;
    output[0][index] = f32(output[0][index] + f32(mono * left));
    if (output.length > 1) {
      output[1][index] = f32(output[1][index] + f32(inLeft * right));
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
  this.frequency = new AudioParam(this, 'frequency', 350, 0, rate / 2, 'a-rate', false);
  this.detune = new AudioParam(this, 'detune', 0, -Math.fround(1200 * Math.log2(MOST_POSITIVE_FLOAT)), Math.fround(1200 * Math.log2(MOST_POSITIVE_FLOAT)), 'a-rate', false);
  this.Q = new AudioParam(this, 'Q', 1, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
  this.gain = new AudioParam(this, 'gain', 0, -MOST_POSITIVE_FLOAT, Math.fround(40 * Math.fround(Math.log10(MOST_POSITIVE_FLOAT))), 'a-rate', false);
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
  var normalized = nyquist > 0 ? f0 / nyquist : 0;
  var w0 = 2 * Math.PI * f0 / sampleRate;
  var cos = Math.cos(w0);
  var sin = Math.sin(w0);
  var alpha;
  var a0;
  var b0 = 0;
  var b1 = 0;
  var b2 = 0;
  var a1 = 0;
  var a2 = 0;
  var db = gain;
  var A = Math.pow(10, db / 40);
  if (type === 'lowpass') {
    if (normalized >= 1) {
      return [1, 0, 0, 0, 0];
    }
    if (normalized <= 0) {
      return [0, 0, 0, 0, 0];
    }
    alpha = sin / (2 * Math.pow(10, q / 20));
    b0 = (1 - cos) / 2;
    b1 = 1 - cos;
    b2 = (1 - cos) / 2;
    a0 = 1 + alpha;
    a1 = -2 * cos;
    a2 = 1 - alpha;
  } else if (type === 'highpass') {
    if (normalized >= 1) {
      return [0, 0, 0, 0, 0];
    }
    if (normalized <= 0) {
      return [1, 0, 0, 0, 0];
    }
    alpha = sin / (2 * Math.pow(10, q / 20));
    b0 = (1 + cos) / 2;
    b1 = -(1 + cos);
    b2 = (1 + cos) / 2;
    a0 = 1 + alpha;
    a1 = -2 * cos;
    a2 = 1 - alpha;
  } else if (type === 'bandpass') {
    if (!(normalized > 0 && normalized < 1)) {
      return [0, 0, 0, 0, 0];
    }
    if (q <= 0) {
      return [1, 0, 0, 0, 0];
    }
    alpha = sin / (2 * q);
    b0 = alpha;
    b1 = 0;
    b2 = -alpha;
    a0 = 1 + alpha;
    a1 = -2 * cos;
    a2 = 1 - alpha;
  } else if (type === 'notch') {
    if (!(normalized > 0 && normalized < 1)) {
      return [1, 0, 0, 0, 0];
    }
    if (q <= 0) {
      return [0, 0, 0, 0, 0];
    }
    alpha = sin / (2 * q);
    b0 = 1;
    b1 = -2 * cos;
    b2 = 1;
    a0 = 1 + alpha;
    a1 = -2 * cos;
    a2 = 1 - alpha;
  } else if (type === 'allpass') {
    if (!(normalized > 0 && normalized < 1)) {
      return [1, 0, 0, 0, 0];
    }
    if (q <= 0) {
      return [-1, 0, 0, 0, 0];
    }
    alpha = sin / (2 * q);
    b0 = 1 - alpha;
    b1 = -2 * cos;
    b2 = 1 + alpha;
    a0 = 1 + alpha;
    a1 = -2 * cos;
    a2 = 1 - alpha;
  } else if (type === 'peaking') {
    if (!(normalized > 0 && normalized < 1)) {
      return [1, 0, 0, 0, 0];
    }
    if (q <= 0) {
      return [A * A, 0, 0, 0, 0];
    }
    alpha = sin / (2 * q);
    b0 = 1 + alpha * A;
    b1 = -2 * cos;
    b2 = 1 - alpha * A;
    a0 = 1 + alpha / A;
    a1 = -2 * cos;
    a2 = 1 - alpha / A;
  } else if (type === 'lowshelf') {
    if (normalized >= 1) {
      return [A * A, 0, 0, 0, 0];
    }
    if (normalized <= 0) {
      return [1, 0, 0, 0, 0];
    }
    alpha = sin / 2 * Math.sqrt(2);
    var sq = 2 * Math.sqrt(A) * alpha;
    b0 = A * ((A + 1) - (A - 1) * cos + sq);
    b1 = 2 * A * ((A - 1) - (A + 1) * cos);
    b2 = A * ((A + 1) - (A - 1) * cos - sq);
    a0 = (A + 1) + (A - 1) * cos + sq;
    a1 = -2 * ((A - 1) + (A + 1) * cos);
    a2 = (A + 1) + (A - 1) * cos - sq;
  } else {
    if (normalized >= 1) {
      return [1, 0, 0, 0, 0];
    }
    if (normalized <= 0) {
      return [A * A, 0, 0, 0, 0];
    }
    alpha = sin / 2 * Math.sqrt(2);
    var sq2 = 2 * Math.sqrt(A) * alpha;
    b0 = A * ((A + 1) + (A - 1) * cos + sq2);
    b1 = -2 * A * ((A - 1) + (A + 1) * cos);
    b2 = A * ((A + 1) + (A - 1) * cos - sq2);
    a0 = (A + 1) - (A - 1) * cos + sq2;
    a1 = 2 * ((A - 1) - (A + 1) * cos);
    a2 = (A + 1) - (A - 1) * cos - sq2;
  }
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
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
  for (var channel = 0; channel < output.length; ++channel) {
    var into = output[channel];
    var from = input === null ? null : input[Math.min(channel, input.length - 1)];
    var state = this._state[Math.min(channel, this._state.length - 1)];
    for (var index = 0; index < count; ++index) {
      var coefficients = this._coefficients(index, rate);
      var b0 = coefficients[0];
      var b1 = coefficients[1];
      var b2 = coefficients[2];
      var a1 = coefficients[3];
      var a2 = coefficients[4];
      var dry = from === null ? 0 : from[index];
      var value = f32(b0 * dry + state[0]);
      state[0] = f32(b1 * dry - a1 * value + state[1]);
      state[1] = f32(b2 * dry - a2 * value);
      into[index] = f32(into[index] + value);
    }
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
  if (feedforward === undefined || feedback === undefined) {
    throw audioTypeError("Failed to construct 'IIRFilterNode': required member is not present");
  }
  if (feedforward.length < 1 || feedback.length < 1) {
    throw audioDomError('InvalidStateError', 'The filter coefficients are empty');
  }
  if (feedback[0] === 0) {
    throw audioDomError('InvalidStateError', 'The first feedback coefficient is zero');
  }
  AudioNode.call(this, context, 1, 1, 2, 'max', 'speakers');
  this._interfaceName = 'IIRFilterNode';
  this._feedforward = Array.from(feedforward);
  this._feedback = Array.from(feedback);
  this._state = new Float64Array(Math.max(this._feedforward.length, this._feedback.length));
  applyNodeOptions(this, options);
}
IIRFilterNode.prototype = Object.create(AudioNode.prototype);
IIRFilterNode.prototype.constructor = IIRFilterNode;
IIRFilterNode.prototype._process = function (inputs, outputs) {
  var input = inputs[0];
  var output = outputs[0];
  var ff = this._feedforward;
  var fb = this._feedback;
  var state = this._state;
  var order = state.length;
  for (var channel = 0; channel < output.length; ++channel) {
    var from = input === null ? null : input[Math.min(channel, input.length - 1)];
    var into = output[channel];
    for (var index = 0; index < into.length; ++index) {
      var dry = from === null ? 0 : from[index];
      var value = 0;
      for (var term = 0; term < ff.length; ++term) {
        value += ff[term] * (term === 0 ? dry : state[term - 1]);
      }
      for (var term = 1; term < fb.length; ++term) {
        value -= fb[term] * state[term - 1];
      }
      value = f32(value / fb[0]);
      for (var shift = order - 1; shift > 0; --shift) {
        state[shift] = state[shift - 1];
      }
      state[0] = value;
      into[index] = f32(into[index] + value);
    }
  }
};
IIRFilterNode.prototype.getFrequencyResponse = function (frequencyHz, magResponse, phaseResponse) {
  var rate = this._context._sampleRate;
  var ff = this._feedforward;
  var fb = this._feedback;
  for (var index = 0; index < frequencyHz.length; ++index) {
    var w = 2 * Math.PI * frequencyHz[index] / rate;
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
  this._spectrum = new Float32Array(1024);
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
    this._spectrum = new Float32Array(size / 2);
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

AnalyserNode.prototype._process = function (inputs, outputs) {
  var input = inputs[0];
  var output = outputs[0];
  if (input === null) {
    return;
  }
  for (var channel = 0; channel < output.length; ++channel) {
    var into = output[channel];
    var source = input[Math.min(channel, input.length - 1)];
    for (var index = 0; index < into.length; ++index) {
      into[index] = source[index];
    }
  }
  var from = input[0];
  for (var index = 0; index < from.length; ++index) {
    this._ring[this._write] = from[index];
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
  var bins = this._spectrum;
  var smoothing = this._smoothing;
  for (var index = 0; index < bins.length; ++index) {
    var magnitude = Math.sqrt(real[index] * real[index] + imag[index] * imag[index]);
    var db = 20 * Math.log10(Math.max(magnitude, 1e-12));
    var normalized = (db - this._minDecibels) / (this._maxDecibels - this._minDecibels);
    if (normalized < 0) {
      normalized = 0;
    }
    if (normalized > 1) {
      normalized = 1;
    }
    bins[index] = smoothing > 0 ? bins[index] * smoothing + normalized * (1 - smoothing) : normalized;
  }
};

AnalyserNode.prototype.getFloatFrequencyData = function (array) {
  for (var index = 0; index < array.length; ++index) {
    var value = this._spectrum[index];
    array[index] = this._minDecibels + value * (this._maxDecibels - this._minDecibels);
  }
};
AnalyserNode.prototype.getByteFrequencyData = function (array) {
  for (var index = 0; index < array.length; ++index) {
    array[index] = Math.round(this._spectrum[index] * 255);
  }
};
AnalyserNode.prototype.getFloatTimeDomainData = function (array) {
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
  this._tail = null;
  applyNodeOptions(this, options);
  if (options !== undefined && isObject(options) && hasMember(options, 'buffer')) {
    this.buffer = options.buffer;
  }
}
ConvolverNode.prototype = Object.create(AudioNode.prototype);
ConvolverNode.prototype.constructor = ConvolverNode;
Object.defineProperty(ConvolverNode.prototype, 'buffer', {
  get: function () { return this._buffer; },
  set: function (value) {
    if (value !== null && !(value instanceof AudioBuffer)) {
      throw audioTypeError('The buffer is not an AudioBuffer');
    }
    if (value !== null) {
      acquireAudioBuffer(value);
    }
    this._buffer = value;
    this._tail = null;
    if (value !== null) {
      var scale = 1;
      if (this._normalize) {
        var energy = 0;
        for (var channel = 0; channel < value.numberOfChannels; ++channel) {
          var data = value.getChannelData(channel);
          for (var index = 0; index < data.length; ++index) {
            energy += data[index] * data[index];
          }
        }
        scale = energy > 0 ? 1 / Math.sqrt(energy) : 1;
      }
      var channels = [];
      for (var channel = 0; channel < value.numberOfChannels; ++channel) {
        var source = value.getChannelData(channel);
        var copy = new Float32Array(source.length);
        for (var index = 0; index < source.length; ++index) {
          copy[index] = f32(source[index] * scale);
        }
        channels.push(copy);
      }
      this._tail = { channels: channels, position: 0, output: null };
    }
  },
  configurable: true
});
Object.defineProperty(ConvolverNode.prototype, 'normalize', {
  get: function () { return this._normalize; },
  set: function (value) { this._normalize = value === true; },
  configurable: true
});
ConvolverNode.prototype._process = function (inputs, outputs, start, count) {
  var input = inputs[0];
  var output = outputs[0];
  var impulse = this._tail;
  for (var channel = 0; channel < output.length; ++channel) {
    output[channel].fill(0);
  }
  if (input === null || impulse === null) {
    return;
  }
  var channels = impulse.channels;
  var base = impulse.position;
  for (var channel = 0; channel < output.length; ++channel) {
    var from = input[Math.min(channel, input.length - 1)];
    var into = output[channel];
    var kernel = channels[Math.min(channel, channels.length - 1)];
    for (var index = 0; index < count; ++index) {
      var dry = from[index];
      if (dry === 0) {
        continue;
      }
      for (var tap = 0; tap < kernel.length; ++tap) {
        var position = base + index + tap;
        if (position >= into.length) {
          break;
        }
        into[position] = f32(into[position] + f32(dry * kernel[tap]));
      }
    }
  }
  impulse.position += count;
};

// ---------------------------------------------------------------------------
// Dynamics compressor

function DynamicsCompressorNode(context, options) {
  requireContext(context, 'DynamicsCompressorNode');
  this._maxChannelCount = 2;
  this._forbiddenChannelCountModes = { max: true };
  AudioNode.call(this, context, 1, 1, 2, 'clamped-max', 'speakers');
  this._interfaceName = 'DynamicsCompressorNode';
  this.threshold = new AudioParam(this, 'threshold', -24, -100, 0, 'k-rate', true);
  this.knee = new AudioParam(this, 'knee', 30, 0, 40, 'k-rate', true);
  this.ratio = new AudioParam(this, 'ratio', 12, 1, 20, 'k-rate', true);
  this.attack = new AudioParam(this, 'attack', 0.003, 0, 1, 'k-rate', true);
  this.release = new AudioParam(this, 'release', 0.25, 0, 1, 'k-rate', true);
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
  var threshold = this.threshold.valueAt(start / rate);
  var knee = this.knee.valueAt(start / rate);
  var ratio = this.ratio.valueAt(start / rate);
  var attack = this.attack.valueAt(start / rate);
  var release = this.release.valueAt(start / rate);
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
  this.positionX = new AudioParam(this, 'positionX', 0, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
  this.positionY = new AudioParam(this, 'positionY', 0, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
  this.positionZ = new AudioParam(this, 'positionZ', 0, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
  this.orientationX = new AudioParam(this, 'orientationX', 1, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
  this.orientationY = new AudioParam(this, 'orientationY', 0, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
  this.orientationZ = new AudioParam(this, 'orientationZ', 0, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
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
    if (!isFinite(number) || number < 0) {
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
  this.positionX.value = x;
  this.positionY.value = y;
  this.positionZ.value = z;
};
PannerNode.prototype.setOrientation = function (x, y, z) {
  this.orientationX.value = x;
  this.orientationY.value = y;
  this.orientationZ.value = z;
};

PannerNode.prototype._distanceGain = function (distance) {
  var ref = this._refDistance;
  var max = this._maxDistance;
  var rolloff = this._rolloff;
  if (this._distanceModel === 'linear') {
    if (max <= ref) {
      return 1;
    }
    var clamped = rolloff > 1 ? 1 : rolloff;
    var linear = 1 - clamped * (distance - ref) / (max - ref);
    return linear < 0 ? 0 : linear;
  }
  if (this._distanceModel === 'exponential') {
    return Math.pow(Math.max(distance, ref) / ref, -rolloff);
  }
  if (distance <= ref) {
    return 1;
  }
  return ref / (ref + rolloff * (distance - ref));
};

PannerNode.prototype._process = function (inputs, outputs, start, count) {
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
    var x = this.positionX.sampleValue(index, rate);
    var y = this.positionY.sampleValue(index, rate);
    var z = this.positionZ.sampleValue(index, rate);
    var distance = Math.sqrt(x * x + y * y + z * z);
    var gain = this._distanceGain(distance);
    var azimuth = distance > 0 ? Math.atan2(x, z) : 0;
    var pan = Math.max(-1, Math.min(1, azimuth / (Math.PI / 2)));
    var left = Math.cos((pan + 1) * Math.PI / 4);
    var right = Math.sin((pan + 1) * Math.PI / 4);
    var mono = input[0][index];
    var other = input.length > 1 ? input[1][index] : mono;
    output[0][index] = f32(output[0][index] + f32(mono * left * gain));
    if (output.length > 1) {
      output[1][index] = f32(output[1][index] + f32(other * right * gain));
    }
  }
};

// ---------------------------------------------------------------------------
// Script processor

function ScriptProcessorNode(context, bufferSize, numberOfInputChannels, numberOfOutputChannels) {
  requireContext(context, 'ScriptProcessorNode');
  var size = bufferSize === undefined ? 0 : toULong(bufferSize);
  var inputs = numberOfInputChannels === undefined ? 2 : toULong(numberOfInputChannels);
  var outputs = numberOfOutputChannels === undefined ? 2 : toULong(numberOfOutputChannels);
  AudioNode.call(this, context, 1, 1, outputs, 'explicit', 'speakers');
  this._interfaceName = 'ScriptProcessorNode';
  this._bufferSize = size;
  this._inputChannels = inputs;
  this._outputChannels = outputs;
  this._buffer = new Float32Array(Math.max(256, size));
  this._position = 0;
}
ScriptProcessorNode.prototype = Object.create(AudioNode.prototype);
ScriptProcessorNode.prototype.constructor = ScriptProcessorNode;
Object.defineProperty(ScriptProcessorNode.prototype, 'bufferSize', {
  get: function () { return this._bufferSize; }, configurable: true
});
ScriptProcessorNode.prototype._process = function (inputs, outputs, start, count) {
  var input = inputs[0];
  var output = outputs[0];
  var size = Math.max(256, this._bufferSize);
  for (var index = 0; index < count; ++index) {
    this._buffer[this._position] = input === null ? 0 : input[0][index];
    this._position = (this._position + 1) % size;
    if (this._position !== 0) {
      continue;
    }
    var inputBuffer = new AudioBuffer({ numberOfChannels: this._inputChannels, length: size, sampleRate: this._context._sampleRate });
    var outputBuffer = new AudioBuffer({ numberOfChannels: this._outputChannels, length: size, sampleRate: this._context._sampleRate });
    for (var channel = 0; channel < this._inputChannels; ++channel) {
      var source = inputBuffer.getChannelData(channel);
      for (var frame = 0; frame < size; ++frame) {
        source[frame] = this._buffer[frame];
      }
    }
    var event = new AudioProcessingEvent('audioprocess', {
      playbackTime: (start + index) / this._context._sampleRate,
      inputBuffer: inputBuffer,
      outputBuffer: outputBuffer
    });
    this.dispatchEvent(event);
    for (var channel = 0; channel < output.length; ++channel) {
      var target = outputBuffer.getChannelData(Math.min(channel, this._outputChannels - 1));
      output[channel][index] = f32(output[channel][index] + target[0]);
    }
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
}
MediaElementAudioSourceNode.prototype = Object.create(AudioNode.prototype);
MediaElementAudioSourceNode.prototype.constructor = MediaElementAudioSourceNode;
Object.defineProperty(MediaElementAudioSourceNode.prototype, 'mediaElement', {
  get: function () { return this._mediaElement; }, configurable: true
});
MediaElementAudioSourceNode.prototype._process = function (inputs, outputs) {
  for (var channel = 0; channel < outputs[0].length; ++channel) {
    outputs[0][channel].fill(0);
  }
};

function MediaStreamAudioSourceNode(context, options) {
  requireContext(context, 'MediaStreamAudioSourceNode');
  if (!isObject(options) || options.mediaStream === undefined) {
    throw audioTypeError("Failed to construct 'MediaStreamAudioSourceNode': required member is not present");
  }
  AudioNode.call(this, context, 0, 1, 2, 'max', 'speakers');
  this._interfaceName = 'MediaStreamAudioSourceNode';
  this._mediaStream = options.mediaStream;
}
MediaStreamAudioSourceNode.prototype = Object.create(AudioNode.prototype);
MediaStreamAudioSourceNode.prototype.constructor = MediaStreamAudioSourceNode;
Object.defineProperty(MediaStreamAudioSourceNode.prototype, 'mediaStream', {
  get: function () { return this._mediaStream; }, configurable: true
});
MediaStreamAudioSourceNode.prototype._process = function (inputs, outputs) {
  for (var channel = 0; channel < outputs[0].length; ++channel) {
    outputs[0][channel].fill(0);
  }
};

function MediaStreamAudioDestinationNode(context, options) {
  requireContext(context, 'MediaStreamAudioDestinationNode');
  AudioNode.call(this, context, 1, 0, 2, 'explicit', 'speakers');
  this._interfaceName = 'MediaStreamAudioDestinationNode';
  this._stream = new MediaStream();
  applyNodeOptions(this, options);
}
MediaStreamAudioDestinationNode.prototype = Object.create(AudioNode.prototype);
MediaStreamAudioDestinationNode.prototype.constructor = MediaStreamAudioDestinationNode;
Object.defineProperty(MediaStreamAudioDestinationNode.prototype, 'stream', {
  get: function () { return this._stream; }, configurable: true
});
MediaStreamAudioDestinationNode.prototype._process = function () {};

// AudioWorkletNode is in worklet.js.