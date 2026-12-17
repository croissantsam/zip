// The audio contexts, the render loop and the events. A context owns its
// nodes; an offline context renders quanta on demand and a realtime context
// keeps a virtual clock, so a test never waits on a wall clock or a device.

// ---------------------------------------------------------------------------
// The events

function OfflineAudioCompletionEvent(type, options) {
  if (arguments.length < 1) {
    throw audioTypeError("Failed to construct 'OfflineAudioCompletionEvent': 1 argument required, but only 0 present");
  }
  if (!isObject(options) || !('renderedBuffer' in options)) {
    throw audioTypeError("Failed to construct 'OfflineAudioCompletionEvent': required member 'renderedBuffer' is not present");
  }
  var event = new Event(type, {});
  Object.setPrototypeOf(event, OfflineAudioCompletionEvent.prototype);
  Object.defineProperty(event, 'renderedBuffer', {
    value: options.renderedBuffer, enumerable: true, configurable: true
  });
  return event;
}
OfflineAudioCompletionEvent.prototype = Object.create(Event.prototype);
OfflineAudioCompletionEvent.prototype.constructor = OfflineAudioCompletionEvent;
Object.defineProperty(OfflineAudioCompletionEvent.prototype, Symbol.toStringTag, {
  value: 'OfflineAudioCompletionEvent', configurable: true
});

function AudioProcessingEvent(type, options) {
  if (arguments.length < 1) {
    throw audioTypeError("Failed to construct 'AudioProcessingEvent': 1 argument required, but only 0 present");
  }
  var init = options === undefined || options === null ? {} : options;
  var event = new Event(type, {});
  Object.setPrototypeOf(event, AudioProcessingEvent.prototype);
  Object.defineProperty(event, 'playbackTime', {
    value: init.playbackTime === undefined ? 0 : Number(init.playbackTime),
    enumerable: true, configurable: true
  });
  Object.defineProperty(event, 'inputBuffer', {
    value: init.inputBuffer === undefined ? null : init.inputBuffer,
    enumerable: true, configurable: true
  });
  Object.defineProperty(event, 'outputBuffer', {
    value: init.outputBuffer === undefined ? null : init.outputBuffer,
    enumerable: true, configurable: true
  });
  return event;
}
AudioProcessingEvent.prototype = Object.create(Event.prototype);
AudioProcessingEvent.prototype.constructor = AudioProcessingEvent;
Object.defineProperty(AudioProcessingEvent.prototype, Symbol.toStringTag, {
  value: 'AudioProcessingEvent', configurable: true
});

// ---------------------------------------------------------------------------
// The listener

function AudioListener(context) {
  this._context = context;
  this._params = [];
  this._positionX = new AudioParam(this, 'positionX', 0, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
  this._positionY = new AudioParam(this, 'positionY', 0, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
  this._positionZ = new AudioParam(this, 'positionZ', 0, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
  this._forwardX = new AudioParam(this, 'forwardX', 0, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
  this._forwardY = new AudioParam(this, 'forwardY', 0, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
  this._forwardZ = new AudioParam(this, 'forwardZ', -1, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
  this._upX = new AudioParam(this, 'upX', 0, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
  this._upY = new AudioParam(this, 'upY', 1, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
  this._upZ = new AudioParam(this, 'upZ', 0, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
}
['positionX', 'positionY', 'positionZ', 'forwardX', 'forwardY', 'forwardZ', 'upX', 'upY', 'upZ'].forEach(function (name) {
  var key = '_' + name;
  Object.defineProperty(AudioListener.prototype, name, {
    get: function () { return this[key]; }, configurable: true, enumerable: true
  });
});
AudioListener.prototype.constructor = AudioListener;
AudioListener.prototype.setPosition = function (x, y, z) {
  var px = toFloat(x, 'The position is not a valid float');
  var py = toFloat(y, 'The position is not a valid float');
  var pz = toFloat(z, 'The position is not a valid float');
  this._positionX.value = px;
  this._positionY.value = py;
  this._positionZ.value = pz;
};
AudioListener.prototype.setOrientation = function (x, y, z, xUp, yUp, zUp) {
  var fx = toFloat(x, 'The orientation is not a valid float');
  var fy = toFloat(y, 'The orientation is not a valid float');
  var fz = toFloat(z, 'The orientation is not a valid float');
  var ux = toFloat(xUp, 'The orientation is not a valid float');
  var uy = toFloat(yUp, 'The orientation is not a valid float');
  var uz = toFloat(zUp, 'The orientation is not a valid float');
  this._forwardX.value = fx;
  this._forwardY.value = fy;
  this._forwardZ.value = fz;
  this._upX.value = ux;
  this._upY.value = uy;
  this._upZ.value = uz;
};
Object.defineProperty(AudioListener.prototype, Symbol.toStringTag, {
  value: 'AudioListener', configurable: true
});

// ---------------------------------------------------------------------------
// The render loop

function allocate(channels, count) {
  var result = [];
  for (var index = 0; index < channels; ++index) {
    result.push(new Float32Array(count));
  }
  return result;
}

function asBuffer(channels) {
  return {
    numberOfChannels: channels.length,
    length: channels.length === 0 ? 0 : channels[0].length,
    getChannelData: function (index) { return channels[index]; }
  };
}

function outputChannelCount(context, node, inputs, index) {
  var name = node._interfaceName;
  if (name === 'AudioDestinationNode') {
    return context._channels;
  }
  if (name === 'ChannelMergerNode') {
    for (var slot = 0; slot < inputs.length; ++slot) {
      if (inputs[slot] !== null && inputs[slot] !== undefined && inputs[slot].length > 0) {
        return node._numberOfInputs;
      }
    }
    return 0;
  }
  if (name === 'ChannelSplitterNode') {
    return 1;
  }
  if (name === 'OscillatorNode' || name === 'ConstantSourceNode') {
    return sourceIsActive(node, context) ? 1 : 0;
  }
  if (name === 'AudioBufferSourceNode') {
    var buffer = node._buffer;
    if (buffer === null || !sourceIsActive(node, context)) {
      return 0;
    }
    return buffer.numberOfChannels;
  }
  if (name === 'StereoPannerNode' || name === 'PannerNode') {
    return 2;
  }
  if (name === 'DelayNode') {
    var delayTime = node.delayTime.valueAt(context._quantumStart / context._sampleRate);
    var delayFrames = delayTime * context._sampleRate;
    if (delayFrames > context._quantumStart && delayFrames > context._quantum) {
      return 1;
    }
  }
  if (name === 'ConvolverNode') {
    var inputChannels = inputs[0] === null || inputs[0] === undefined ? 0 : inputs[0].length;
    if (inputChannels === 0) {
      if (!(node._tailRemaining > 0)) {
        return 0;
      }
      inputChannels = node._lastInputChannels || 1;
    }
    var impulseChannels = node._buffer === null ? 1 : node._buffer.numberOfChannels;
    if (impulseChannels >= 2) {
      return 2;
    }
    return inputChannels;
  }
  if (name === 'AudioWorkletNode') {
    if (node._outputChannelCounts !== undefined) {
      return node._outputChannelCounts[index] || 1;
    }
    if (node._numberOfInputs === 1 && node._numberOfOutputs === 1) {
      var inputCounts = [];
      for (var slotIndex = 0; slotIndex < inputs.length; ++slotIndex) {
        if (inputs[slotIndex] !== null) {
          inputCounts.push(inputs[slotIndex].length);
        }
      }
      return computeNumberOfChannels(inputCounts, node._channelCount, node._channelCountMode);
    }
    return 1;
  }
  var counts = [];
  for (var slot = 0; slot < inputs.length; ++slot) {
    if (inputs[slot] !== null) {
      counts.push(inputs[slot].length);
    }
  }
  return computeNumberOfChannels(counts, node._channelCount, node._channelCountMode);
}

// Renders the input signals of every `AudioParam` of one node and prepares
// the value each param returns for this quantum. A k-rate param computes one
// value for the whole quantum; an a-rate param computes one value per frame.
function prepareParams(context, node, memo, start, count) {
  var params = node._params;
  if (!params || params.length === 0) {
    return;
  }
  var time = start / context._sampleRate;
  for (var position = 0; position < params.length; ++position) {
    var param = params[position];
    var signal = null;
    if (param._inputs.length > 0) {
      var mono = allocate(1, count);
      for (var input = 0; input < param._inputs.length; ++input) {
        var connection = param._inputs[input];
        var rendered = renderNodeBus(context, connection.node, memo, start, count, connection.output);
        if (rendered !== null && rendered !== undefined) {
          mixInto(asBuffer(rendered), asBuffer(mono), 'speakers');
        }
      }
      signal = mono[0];
    }
    param._inputSignal = signal;
    if (param._rate === 'k-rate') {
      var block = param.valueAt(time);
      if (signal !== null) {
        block += signal[0];
      }
      param._blockValue = param._clamp(f32(block));
      param._samples = null;
    } else {
      param._blockValue = undefined;
      if (signal !== null || param._events.length > 0) {
        var samples = new Float32Array(count);
        for (var frame = 0; frame < count; ++frame) {
          var value = param.valueAt((start + frame) / context._sampleRate);
          if (signal !== null) {
            value += signal[frame];
          }
          samples[frame] = param._clamp(f32(value));
        }
        param._samples = samples;
      } else {
        param._samples = null;
      }
    }
  }
}

function renderNode(context, node, memo, start, count) {
  if (context._visiting.has(node)) {
    var begin = context._stack.indexOf(node);
    var hasDelay = false;
    for (var at = begin; at < context._stack.length; ++at) {
      if (context._stack[at]._interfaceName === 'DelayNode') {
        hasDelay = true;
      }
    }
    if (!hasDelay) {
      for (var muted = begin; muted < context._stack.length; ++muted) {
        context._cycleMuted.add(context._stack[muted]);
      }
      context._cycleMuted.add(node);
    }
    return null;
  }
  if (memo.has(node)) {
    return memo.get(node);
  }
  // A cycle renders silence for the branch that closes it; a delay in the
  // loop carries the previous quantum in its own buffer, so feedback works.
  memo.set(node, null);
  context._visiting.add(node);
  context._stack.push(node);
  function leave() {
    context._visiting.delete(node);
    context._stack.pop();
  }
  var inputs = [];
  for (var slot = 0; slot < node._numberOfInputs; ++slot) {
    var connections = node._inputs[slot];
    if (connections.length === 0) {
      inputs.push(null);
      continue;
    }
    var counts = [];
    var rendered = [];
    for (var index = 0; index < connections.length; ++index) {
      if (node._interfaceName === 'DelayNode' && memo.has(connections[index].node) &&
          memo.get(connections[index].node) === null) {
        node._cyclePending = true;
      }
      var channels = renderNodeBus(context, connections[index].node, memo, start, count, connections[index].output);
      rendered.push(channels);
      if (channels !== null && channels !== undefined && channels.length > 0) {
        counts.push(channels.length);
      }
    }
    if (counts.length === 0) {
      inputs.push(null);
      continue;
    }
    var computed = computeNumberOfChannels(counts, node._channelCount, node._channelCountMode);
    var mixed = allocate(computed, count);
    for (var index = 0; index < rendered.length; ++index) {
      if (rendered[index] !== null && rendered[index] !== undefined) {
        mixInto(asBuffer(rendered[index]), asBuffer(mixed), node._channelInterpretation);
      }
    }
    inputs.push(mixed);
  }
  if (node._interfaceName === 'AudioDestinationNode') {
    var target = context._destinationView(start, count);
    if (inputs[0] !== null && target !== null && target !== undefined) {
      mixInto(asBuffer(inputs[0]), asBuffer(target), node._channelInterpretation);
    }
    leave();
    memo.set(node, null);
    return null;
  }
  var outputs = [];
  for (var output = 0; output < node._numberOfOutputs; ++output) {
    outputs.push(allocate(outputChannelCount(context, node, inputs, output), count));
  }
  prepareParams(context, node, memo, start, count);
  if (!context._cycleMuted.has(node) && typeof node._process === 'function') {
    node._process(inputs, outputs, start, count);
  }
  leave();
  node._rendered = outputs;
  memo.set(node, outputs);
  return outputs;
}

function renderNodeBus(context, node, memo, start, count, output) {
  var outputs = renderNode(context, node, memo, start, count);
  if (outputs === null || outputs === undefined) {
    return null;
  }
  var bus = outputs[output === undefined ? 0 : output];
  return bus === undefined ? null : bus;
}

// Delivers the real input of the quantum to every DelayNode that closed a
// feedback cycle, once the whole cycle has rendered.
function commitDelayInputs(context, memo, start, count) {
  var nodes = context._nodes;
  for (var index = 0; index < nodes.length; ++index) {
    var node = nodes[index];
    if (node._interfaceName !== 'DelayNode' || !node._cyclePending) {
      continue;
    }
    node._cyclePending = false;
    var connections = node._inputs[0];
    var rendered = [];
    var counts = [];
    for (var item = 0; item < connections.length; ++item) {
      var channels = renderNodeBus(context, connections[item].node, memo, start, count, connections[item].output);
      rendered.push(channels);
      if (channels !== null && channels !== undefined) {
        counts.push(channels.length);
      }
    }
    if (counts.length === 0) {
      continue;
    }
    var computed = computeNumberOfChannels(counts, node._channelCount, node._channelCountMode);
    var mixed = allocate(computed, count);
    for (var item = 0; item < rendered.length; ++item) {
      if (rendered[item] !== null && rendered[item] !== undefined) {
        mixInto(asBuffer(rendered[item]), asBuffer(mixed), node._channelInterpretation);
      }
    }
    node._commitInput(mixed, count);
  }
}

function renderQuantum(context) {
  var start = context._frame;
  var count = context._quantum;
  context._quantumStart = start;
  context._renderTime = start / context._sampleRate;
  var memo = new Map();
  context._visiting = new Set();
  context._stack = [];
  context._cycleMuted = new Set();
  prepareParams(context, context.listener, memo, start, count);
  var nodes = context._nodes;
  for (var index = 0; index < nodes.length; ++index) {
    renderNode(context, nodes[index], memo, start, count);
  }
  commitDelayInputs(context, memo, start, count);
  advanceSources(context, start, count);
  context._frame = start + count;
  context._renderTime = context._frame / context._sampleRate;
}

// ---------------------------------------------------------------------------
// BaseAudioContext

function BaseAudioContext(channels) {
  var channelCount = channels === undefined ? 2 : channels;
  this._nodes = [];
  this._state = 'suspended';
  this._sampleRate = 44100;
  this._channels = channelCount;
  this._length = 0;
  this._quantum = QUANTUM;
  this._frame = 0;
  this._quantumStart = 0;
  this._renderTime = 0;
  this._rendering = false;
  this._suspends = [];
  this._suspendAt = null;
  this._suspendResolve = null;
  this._renderResolve = null;
  this._renderReject = null;
  this._buffer = null;
  this.listener = new AudioListener(this);
  this.destination = new AudioDestinationNode(this, channelCount);
  this._audioWorklet = new AudioWorklet(this);
}
BaseAudioContext.prototype = Object.create(EventTarget.prototype);
BaseAudioContext.prototype.constructor = BaseAudioContext;

Object.defineProperty(BaseAudioContext.prototype, 'sampleRate', {
  get: function () { return this._sampleRate; }, configurable: true
});
Object.defineProperty(BaseAudioContext.prototype, 'currentTime', {
  get: function () { return this._renderTime; }, configurable: true
});
Object.defineProperty(BaseAudioContext.prototype, 'state', {
  get: function () { return this._state; }, configurable: true
});
Object.defineProperty(BaseAudioContext.prototype, 'renderQuantumSize', {
  get: function () { return this._quantum; }, configurable: true
});
Object.defineProperty(BaseAudioContext.prototype, 'audioWorklet', {
  get: function () { return this._audioWorklet; }, configurable: true
});

BaseAudioContext.prototype._setState = function (state) {
  if (this._state === state) {
    return;
  }
  this._state = state;
  var context = this;
  Promise.resolve().then(function () {
    context.dispatchEvent(new Event('statechange'));
  });
};

BaseAudioContext.prototype.createBuffer = function (channels, length, sampleRate) {
  return new AudioBuffer({ numberOfChannels: channels, length: length, sampleRate: sampleRate });
};
BaseAudioContext.prototype.createGain = function () { return new GainNode(this); };
BaseAudioContext.prototype.createDelay = function (maxDelay) {
  return new DelayNode(this, { maxDelayTime: maxDelay === undefined ? 1 : maxDelay });
};
BaseAudioContext.prototype.createOscillator = function () { return new OscillatorNode(this); };
BaseAudioContext.prototype.createConstantSource = function () { return new ConstantSourceNode(this); };
BaseAudioContext.prototype.createBufferSource = function () { return new AudioBufferSourceNode(this); };
BaseAudioContext.prototype.createChannelMerger = function (count) {
  return new ChannelMergerNode(this, { numberOfInputs: count === undefined ? 6 : count });
};
BaseAudioContext.prototype.createChannelSplitter = function (count) {
  return new ChannelSplitterNode(this, { numberOfOutputs: count === undefined ? 6 : count });
};
BaseAudioContext.prototype.createStereoPanner = function () { return new StereoPannerNode(this); };
BaseAudioContext.prototype.createPanner = function () { return new PannerNode(this); };
BaseAudioContext.prototype.createBiquadFilter = function () { return new BiquadFilterNode(this); };
BaseAudioContext.prototype.createIIRFilter = function (feedforward, feedback) {
  return new IIRFilterNode(this, { feedforward: feedforward, feedback: feedback });
};
BaseAudioContext.prototype.createWaveShaper = function () { return new WaveShaperNode(this); };
BaseAudioContext.prototype.createAnalyser = function () { return new AnalyserNode(this); };
BaseAudioContext.prototype.createConvolver = function () { return new ConvolverNode(this); };
BaseAudioContext.prototype.createDynamicsCompressor = function () { return new DynamicsCompressorNode(this); };
BaseAudioContext.prototype.createPeriodicWave = function (real, imag, constraints) {
  return new PeriodicWave(this, {
    real: real,
    imag: imag,
    disableNormalization: dictMember(constraints, 'disableNormalization') === true
  });
};
BaseAudioContext.prototype.createScriptProcessor = function (bufferSize, inputs, outputs) {
  return new ScriptProcessorNode(this, bufferSize, inputs, outputs);
};

// A WAV decoder: integer and float PCM, one to thirty-two channels. The
// input is detached, as the specification requires.
BaseAudioContext.prototype.decodeAudioData = function (audioData, success, error) {
  var context = this;
  var buffer = audioData;
  if (!(buffer instanceof ArrayBuffer)) {
    return Promise.reject(audioTypeError('The audio data is not an ArrayBuffer'));
  }
  var bytes = new Uint8Array(buffer);
  var view = new DataView(buffer);
  var decoded = null;
  var failure = null;
  try {
    decoded = decodeWav(view, bytes.length, context._sampleRate);
  } catch (caught) {
    failure = caught;
  }
  // Detach the input: the page sees a zero length afterwards.
  try {
    Object.defineProperty(buffer, 'byteLength', { value: 0, configurable: true, writable: true });
  } catch (ignored) {}
  var promise = new Promise(function (resolve, reject) {
    if (failure !== null) {
      reject(failure);
      return;
    }
    resolve(decoded);
  });
  if (typeof success === 'function') {
    promise.then(function (value) { success(value); }, function () {});
  }
  if (typeof error === 'function') {
    promise.then(null, function (reason) { error(reason); });
  }
  return promise;
};

function decodeWav(view, length, sampleRate) {
  if (length < 12 || view.getUint32(0, false) !== 0x52494646 || view.getUint32(8, false) !== 0x57415645) {
    throw audioDomError('EncodingError', 'The audio data is not a WAV file');
  }
  var offset = 12;
  var format = 0;
  var channels = 0;
  var rate = 0;
  var bits = 0;
  var dataOffset = -1;
  var dataLength = 0;
  while (offset + 8 <= length) {
    var tag = view.getUint32(offset, false);
    var size = view.getUint32(offset + 4, true);
    var body = offset + 8;
    if (tag === 0x666d7420 && size >= 16 && body + 16 <= length) {
      format = view.getUint16(body, true);
      channels = view.getUint16(body + 2, true);
      rate = view.getUint32(body + 4, true);
      bits = view.getUint16(body + 14, true);
      if (format === 0xfffe && size >= 40 && body + 26 <= length) {
        format = view.getUint16(body + 24, true);
      }
    } else if (tag === 0x64617461) {
      dataOffset = body;
      dataLength = Math.min(size, length - body);
    }
    if (size > length) {
      break;
    }
    offset = body + size + (size % 2);
  }
  if (channels < 1 || channels > 32 || rate < 1 || dataOffset < 0) {
    throw audioDomError('EncodingError', 'The WAV header is invalid');
  }
  if (format !== 1 && format !== 3) {
    throw audioDomError('EncodingError', 'The WAV encoding is not supported');
  }
  if (format === 3 && bits !== 32) {
    throw audioDomError('EncodingError', 'The WAV float width is not supported');
  }
  var bytesPerSample = bits / 8;
  if (bytesPerSample < 1) {
    throw audioDomError('EncodingError', 'The WAV sample width is invalid');
  }
  var frames = Math.floor(dataLength / (bytesPerSample * channels));
  var data = [];
  for (var channel = 0; channel < channels; ++channel) {
    data.push(new Float32Array(frames));
  }
  for (var frame = 0; frame < frames; ++frame) {
    for (var channel = 0; channel < channels; ++channel) {
      var position = dataOffset + (frame * channels + channel) * bytesPerSample;
      var value;
      if (format === 3 && bits === 32) {
        value = view.getFloat32(position, true);
      } else if (bits === 8) {
        value = (view.getUint8(position) - 128) / 128;
      } else if (bits === 16) {
        value = view.getInt16(position, true) / 32768;
      } else if (bits === 24) {
        var low = view.getUint8(position);
        var middle = view.getUint8(position + 1);
        var high = view.getInt8(position + 2);
        value = ((high << 16) | (middle << 8) | low) / 8388608;
      } else if (bits === 32) {
        value = view.getInt32(position, true) / 2147483648;
      } else {
        throw audioDomError('EncodingError', 'The WAV sample width is not supported');
      }
      data[channel][frame] = f32(value);
    }
  }
  var result = new AudioBuffer({ numberOfChannels: channels, length: frames, sampleRate: rate });
  for (var channel = 0; channel < channels; ++channel) {
    result.getChannelData(channel).set(data[channel]);
  }
  if (rate === sampleRate) {
    return result;
  }
  // Linear resampling to the context rate.
  var ratio = rate / sampleRate;
  var outLength = Math.max(1, Math.round(frames / ratio));
  if (outLength > 4294967295) {
    throw audioDomError('EncodingError', 'The resampled buffer is too long');
  }
  var resampled = new AudioBuffer({ numberOfChannels: channels, length: outLength, sampleRate: sampleRate });
  for (var channel = 0; channel < channels; ++channel) {
    var source = result.getChannelData(channel);
    var target = resampled.getChannelData(channel);
    for (var index = 0; index < outLength; ++index) {
      var position = index * ratio;
      var lower = Math.floor(position);
      var upper = Math.min(lower + 1, frames - 1);
      var fraction = position - lower;
      target[index] = f32(source[lower] + (source[upper] - source[lower]) * fraction);
    }
  }
  return resampled;
}

// ---------------------------------------------------------------------------
// OfflineAudioContext

function OfflineAudioContext(options, length, sampleRate) {
  var channels;
  var frames;
  var rate;
  if (typeof options === 'object' && options !== null) {
    if (!hasMember(options, 'sampleRate')) {
      throw audioTypeError("Failed to construct 'OfflineAudioContext': required member 'sampleRate' is not present");
    }
    channels = toULong(dictMember(options, 'numberOfChannels') === undefined ? 1 : dictMember(options, 'numberOfChannels'));
    frames = dictMember(options, 'length') === undefined || dictMember(options, 'length') === null
        ? null
        : toULong(options.length);
    rate = Number(options.sampleRate);
    if (channels < 1 || channels > MAX_CHANNELS || (frames !== null && frames < 1) || !(rate >= MIN_SAMPLE_RATE && rate <= MAX_SAMPLE_RATE)) {
      throw audioDomError('NotSupportedError', 'The context options are not supported');
    }
    var hint = dictMember(options, 'renderSizeHint');
    var quantum = QUANTUM;
    if (hint !== undefined && hint !== null && hint !== 'default' && hint !== 'hardware') {
      var size = toULong(hint);
      if (size < 1 || size > Math.floor(6 * rate)) {
        throw audioDomError('NotSupportedError', 'The render size hint is invalid');
      }
      quantum = size;
    }
    this._requestedQuantum = quantum;
  } else if (length === undefined || sampleRate === undefined) {
    // The dictionary form takes one argument and the legacy form takes three,
    // so two arguments are a type error.
    throw audioTypeError("Failed to construct 'OfflineAudioContext': the provided value is not of type 'OfflineAudioContextOptions'");
  } else {
    channels = toULong(options);
    frames = toULong(length);
    rate = Number(sampleRate);
    if (channels < 1 || channels > MAX_CHANNELS || frames < 1 || !(rate >= MIN_SAMPLE_RATE && rate <= MAX_SAMPLE_RATE)) {
      throw audioDomError('NotSupportedError', 'The context arguments are not supported');
    }
  }
  BaseAudioContext.call(this, channels === null ? 1 : channels);
  this._sampleRate = rate;
  if (this._requestedQuantum !== undefined) {
    this._quantum = this._requestedQuantum;
  }
  this._channels = channels === null ? 1 : channels;
  this._length = frames === null ? 0 : frames;
  this._buffer = new AudioBuffer({ numberOfChannels: this._channels, length: Math.max(1, this._length), sampleRate: rate });
  this.destination = new AudioDestinationNode(this, this._channels);
  this._interfaceName = 'OfflineAudioContext';
}
OfflineAudioContext.prototype = Object.create(BaseAudioContext.prototype);
OfflineAudioContext.prototype.constructor = OfflineAudioContext;
Object.defineProperty(OfflineAudioContext.prototype, 'length', {
  get: function () {
    if (this._length === 0 && this._lengthWasNull) {
      return null;
    }
    return this._length === 0 ? null : this._length;
  },
  configurable: true
});

OfflineAudioContext.prototype._destinationView = function (start, count) {
  var channels = [];
  for (var channel = 0; channel < this._buffer.numberOfChannels; ++channel) {
    var data = this._buffer.getChannelData(channel);
    channels.push(data.subarray(start, start + count));
  }
  return channels;
};

OfflineAudioContext.prototype._rejectSuspends = function () {
  var list = this._suspends;
  this._suspends = [];
  for (var index = 0; index < list.length; ++index) {
    if (!list[index].done) {
      list[index].done = true;
      list[index].reject(audioDomError('InvalidStateError', 'The suspend request was canceled'));
    }
  }
};

OfflineAudioContext.prototype.startRendering = function () {
  var context = this;
  if (context._rendering) {
    return Promise.reject(audioDomError('InvalidStateError', 'The context is already rendering'));
  }
  if (context._state === 'closed') {
    return Promise.reject(audioDomError('InvalidStateError', 'The context is closed'));
  }
  context._rendering = true;
  context._frame = 0;
  context._renderTime = 0;
  context._setState('running');
  return new Promise(function (resolve, reject) {
    context._renderResolve = resolve;
    context._renderReject = reject;
    function step() {
      while (context._frame < context._length && context._state !== 'closed') {
        var due = null;
        for (var index = 0; index < context._suspends.length; ++index) {
          var entry = context._suspends[index];
          if (!entry.done && entry.frame <= context._frame) {
            due = entry;
            break;
          }
        }
        if (due !== null) {
          due.done = true;
          context._setState('suspended');
          context._step = step;
          due.resolve();
          return;
        }
        renderQuantum(context);
      }
      if (context._state === 'closed') {
        context._step = null;
        return;
      }
      context._rendering = false;
      context._step = null;
      var buffer = context._buffer;
      if (context._length === 0) {
        buffer = new AudioBuffer({ numberOfChannels: context._channels, length: 1, sampleRate: context._sampleRate });
      }
      context._setState('closed');
      context._renderResolve = null;
      context._renderReject = null;
      context._rejectSuspends();
      resolve(buffer);
      context.dispatchEvent(new OfflineAudioCompletionEvent('complete', { renderedBuffer: buffer }));
    }
    context._step = step;
    step();
  });
};

OfflineAudioContext.prototype.suspend = function (when) {
  var context = this;
  if (arguments.length < 1) {
    return Promise.reject(audioTypeError("Failed to execute 'suspend': 1 argument required, but only 0 present"));
  }
  if (context._state === 'closed') {
    return Promise.reject(audioDomError('InvalidStateError', 'The context is closed'));
  }
  var time = toFiniteNumber(when, 'The provided time is not finite');
  if (time < 0) {
    return Promise.reject(audioRangeError('The provided time is negative'));
  }
  var frame = Math.ceil(time * context._sampleRate / context._quantum) * context._quantum;
  if (context._rendering && frame < context._frame) {
    return Promise.reject(audioDomError('InvalidStateError', 'The suspend time is in the past'));
  }
  var resolveSuspend;
  var rejectSuspend;
  var promise = new Promise(function (resolve, reject) {
    resolveSuspend = resolve;
    rejectSuspend = reject;
  });
  context._suspends.push({ frame: frame, done: false, resolve: resolveSuspend, reject: rejectSuspend });
  context._suspends.sort(function (a, b) { return a.frame - b.frame; });
  return promise;
};

OfflineAudioContext.prototype.resume = function () {
  var context = this;
  if (!context._rendering || context._state === 'closed') {
    return Promise.reject(audioDomError('InvalidStateError', 'The context is not rendering'));
  }
  context._setState('running');
  if (typeof context._step === 'function' && context._state !== 'running') {
    context._step();
  } else if (typeof context._step === 'function') {
    context._step();
  }
  return Promise.resolve();
};

OfflineAudioContext.prototype.close = function () {
  var context = this;
  if (context._state === 'closed') {
    return Promise.reject(audioDomError('InvalidStateError', 'The context is closed'));
  }
  context._rendering = false;
  context._setState('closed');
  context._step = null;
  context._rejectSuspends();
  if (typeof context._renderReject === 'function') {
    var reject = context._renderReject;
    context._renderReject = null;
    context._renderResolve = null;
    reject(audioDomError('AbortError', 'The context is closed'));
  }
  return Promise.resolve();
};

Object.defineProperty(OfflineAudioContext.prototype, Symbol.toStringTag, {
  value: 'OfflineAudioContext', configurable: true
});

// ---------------------------------------------------------------------------
// AudioContext

function AudioContext(options) {
  if (options !== undefined && options !== null && !isObject(options)) {
    throw audioTypeError("Failed to construct 'AudioContext': the provided value is not of type 'AudioContextOptions'");
  }
  BaseAudioContext.call(this);
  this._interfaceName = 'AudioContext';
  var latency = dictMember(options, 'latencyHint');
  if (latency !== undefined) {
    if (typeof latency === 'string') {
      if (latency !== 'interactive' && latency !== 'balanced' && latency !== 'playback') {
        throw audioTypeError("The provided value '" + latency + "' is not a valid latency hint");
      }
    } else {
      var hint = Number(latency);
      if (!isFinite(hint) || hint < 0) {
        throw audioTypeError('The provided latency hint is not valid');
      }
    }
  }
  var rate = dictMember(options, 'sampleRate');
  if (rate !== undefined) {
    var value = Number(rate);
    if (!(value >= MIN_SAMPLE_RATE && value <= MAX_SAMPLE_RATE)) {
      throw audioDomError('NotSupportedError', 'The sample rate is not supported');
    }
    this._sampleRate = value;
  }
  var renderHint = dictMember(options, 'renderSizeHint');
  if (renderHint !== undefined && renderHint !== null &&
      renderHint !== 'default' && renderHint !== 'hardware') {
    var renderSize = toULong(renderHint);
    if (renderSize < 1 || renderSize > Math.floor(6 * this._sampleRate)) {
      throw audioDomError('NotSupportedError', 'The render size hint is invalid');
    }
    this._quantum = renderSize;
  }
  this._sinkId = dictMember(options, 'sinkId') === undefined ? '' : dictMember(options, 'sinkId');
  this._playbackStats = new AudioPlaybackStats();
  this._stateQueue = [];
  this._stateBusy = false;
  this._closing = false;
  this._pumpTimer = null;
  this._pumping = false;
  var context = this;
  setTimeout(function () {
    if (context._state === 'suspended' && !context._closing &&
        context._stateQueue.length === 0) {
      context._requestState('running').catch(function () {});
    }
  }, 0);
}
AudioContext.prototype = Object.create(BaseAudioContext.prototype);
AudioContext.prototype.constructor = AudioContext;

Object.defineProperty(AudioContext.prototype, 'baseLatency', {
  get: function () { return this._quantum / this._sampleRate; }, configurable: true
});
Object.defineProperty(AudioContext.prototype, 'outputLatency', {
  get: function () { return 0; }, configurable: true
});
Object.defineProperty(AudioContext.prototype, 'sinkId', {
  get: function () { return this._sinkId; }, configurable: true
});
Object.defineProperty(AudioContext.prototype, 'playbackStats', {
  get: function () { return this._playbackStats; }, configurable: true
});

AudioContext.prototype._destinationView = function () {
  return null;
};

// The realtime context changes state in request order. Each transition runs
// from a timer, resolves its promise and then dispatches `statechange`, so a
// script that awaits `resume()` or `suspend()` sees the state of that step.
AudioContext.prototype._requestState = function (target) {
  var context = this;
  return new Promise(function (resolve, reject) {
    context._stateQueue.push({ target: target, resolve: resolve, reject: reject });
    context._pumpStateQueue();
  });
};

AudioContext.prototype._pumpStateQueue = function () {
  var context = this;
  if (context._stateBusy) {
    return;
  }
  context._stateBusy = true;
  function next() {
    if (context._stateQueue.length === 0) {
      context._stateBusy = false;
      return;
    }
    var item = context._stateQueue.shift();
    if (context._state === 'closed' || (context._closing && item.target !== 'closed')) {
      item.reject(audioDomError('InvalidStateError', 'The context is closed'));
    } else if (context._state === item.target) {
      item.resolve();
    } else {
      context._state = item.target;
      if (item.target === 'running') {
        context._startRealtimePump();
      } else {
        context._stopRealtimePump();
      }
      item.resolve();
      setTimeout(function () {
        context.dispatchEvent(new Event('statechange'));
      }, 0);
    }
    setTimeout(next, 0);
  }
  setTimeout(next, 0);
};

// Renders one quantum per task while the context is running, so worklet
// processors, sources and events advance on the context's virtual clock.
AudioContext.prototype._startRealtimePump = function () {
  var context = this;
  if (context._pumping || context._pumpTimer !== null) {
    return;
  }
  context._pumping = true;
  function burst() {
    var rendered = 0;
    function quantum() {
      if (context._state !== 'running' || context._closing) {
        context._pumping = false;
        return;
      }
      renderQuantum(context);
      rendered += 1;
      if (rendered < 512 && context._state === 'running' && !context._closing) {
        Promise.resolve().then(quantum);
        return;
      }
      context._pumping = false;
    }
    Promise.resolve().then(quantum);
  }
  context._pumpTimer = setTimeout(function () {
    context._pumpTimer = null;
    burst();
  }, 0);
};
AudioContext.prototype._stopRealtimePump = function () {
  if (this._pumpTimer !== null) {
    clearTimeout(this._pumpTimer);
    this._pumpTimer = null;
  }
  this._pumping = false;
};
AudioContext.prototype._wakeRealtimePump = function () {
  if (this._state === 'running' && !this._closing) {
    this._startRealtimePump();
  }
};

AudioContext.prototype.resume = function () {
  if (this._state === 'closed' || this._closing) {
    return Promise.reject(audioDomError('InvalidStateError', 'The context is closed'));
  }
  return this._requestState('running');
};

AudioContext.prototype.suspend = function () {
  if (this._state === 'closed' || this._closing) {
    return Promise.reject(audioDomError('InvalidStateError', 'The context is closed'));
  }
  return this._requestState('suspended');
};

AudioContext.prototype.close = function () {
  if (this._state === 'closed' || this._closing) {
    return Promise.reject(audioDomError('InvalidStateError', 'The context is closed'));
  }
  this._closing = true;
  return this._requestState('closed');
};

AudioContext.prototype.getOutputTimestamp = function () {
  return { contextTime: this._renderTime, performanceTime: Date.now() };
};

AudioContext.prototype.setSinkId = function (sinkId) {
  var value = typeof sinkId === 'object' && sinkId !== null ? sinkId.type : sinkId;
  this._sinkId = value;
  return Promise.resolve();
};

AudioContext.prototype.createMediaElementSource = function (element) {
  return new MediaElementAudioSourceNode(this, { mediaElement: element });
};
AudioContext.prototype.createMediaStreamSource = function (stream) {
  return new MediaStreamAudioSourceNode(this, { mediaStream: stream });
};
AudioContext.prototype.createMediaStreamDestination = function () {
  return new MediaStreamAudioDestinationNode(this);
};

Object.defineProperty(AudioContext.prototype, Symbol.toStringTag, {
  value: 'AudioContext', configurable: true
});

function AudioPlaybackStats() {
  this._underrunDuration = 0;
  this._underrunEvents = 0;
}
['underrunDuration', 'underrunEvents', 'totalDuration', 'averageLatency', 'minimumLatency', 'maximumLatency'].forEach(function (name) {
  Object.defineProperty(AudioPlaybackStats.prototype, name, {
    get: function () { return this['_' + name] === undefined ? 0 : this['_' + name]; },
    configurable: true
  });
});
AudioPlaybackStats.prototype.resetLatency = function () {};
AudioPlaybackStats.prototype.toJSON = function () {
  return {
    underrunDuration: this.underrunDuration,
    underrunEvents: this.underrunEvents,
    totalDuration: this.totalDuration,
    averageLatency: this.averageLatency,
    minimumLatency: this.minimumLatency,
    maximumLatency: this.maximumLatency
  };
};
Object.defineProperty(AudioPlaybackStats.prototype, Symbol.toStringTag, {
  value: 'AudioPlaybackStats', configurable: true
});

// AudioWorklet, its global scope and ports live in worklet.js.

// A minimal `MediaStream`: the capture area owns the real object, and the
// audio destination only needs the interface to exist.
function MediaStream() {
  this._tracks = [];
  this.id = 'zip-stream';
}
MediaStream.prototype.getTracks = function () { return this._tracks.slice(); };
MediaStream.prototype.getAudioTracks = function () { return this._tracks.slice(); };
MediaStream.prototype.getVideoTracks = function () { return []; };
MediaStream.prototype.addTrack = function (track) { this._tracks.push(track); };
MediaStream.prototype.removeTrack = function (track) {
  this._tracks = this._tracks.filter(function (item) { return item !== track; });
};
Object.defineProperty(MediaStream.prototype, Symbol.toStringTag, {
  value: 'MediaStream', configurable: true
});

// ---------------------------------------------------------------------------
// The globals

globalThis.AudioBuffer = AudioBuffer;
globalThis.AudioParam = AudioParam;
globalThis.AudioNode = AudioNode;
globalThis.AudioScheduledSourceNode = AudioScheduledSourceNode;
globalThis.AudioDestinationNode = AudioDestinationNode;
globalThis.GainNode = GainNode;
globalThis.DelayNode = DelayNode;
globalThis.ConstantSourceNode = ConstantSourceNode;
globalThis.AudioBufferSourceNode = AudioBufferSourceNode;
globalThis.OscillatorNode = OscillatorNode;
globalThis.PeriodicWave = PeriodicWave;
globalThis.ChannelMergerNode = ChannelMergerNode;
globalThis.ChannelSplitterNode = ChannelSplitterNode;
globalThis.StereoPannerNode = StereoPannerNode;
globalThis.BiquadFilterNode = BiquadFilterNode;
globalThis.IIRFilterNode = IIRFilterNode;
globalThis.WaveShaperNode = WaveShaperNode;
globalThis.AnalyserNode = AnalyserNode;
globalThis.ConvolverNode = ConvolverNode;
globalThis.DynamicsCompressorNode = DynamicsCompressorNode;
globalThis.PannerNode = PannerNode;
globalThis.ScriptProcessorNode = ScriptProcessorNode;
globalThis.MediaElementAudioSourceNode = MediaElementAudioSourceNode;
globalThis.MediaStreamAudioSourceNode = MediaStreamAudioSourceNode;
globalThis.MediaStreamAudioDestinationNode = MediaStreamAudioDestinationNode;
globalThis.AudioWorkletNode = AudioWorkletNode;
globalThis.AudioListener = AudioListener;
globalThis.AudioProcessingEvent = AudioProcessingEvent;
globalThis.OfflineAudioCompletionEvent = OfflineAudioCompletionEvent;
globalThis.AudioPlaybackStats = AudioPlaybackStats;
globalThis.BaseAudioContext = BaseAudioContext;
globalThis.OfflineAudioContext = OfflineAudioContext;
globalThis.AudioContext = AudioContext;
installEventHandlerAttribute(BaseAudioContext.prototype, 'onstatechange', 'statechange');
installEventHandlerAttribute(OfflineAudioContext.prototype, 'oncomplete', 'complete');
installEventHandlerAttribute(AudioContext.prototype, 'onsinkchange', 'sinkchange');
installEventHandlerAttribute(AudioContext.prototype, 'onerror', 'error');

globalThis.AudioWorklet = AudioWorklet;
globalThis.MediaStream = MediaStream;

// The legacy `new Audio()` constructor of the HTML standard.
try {
  if (typeof globalThis.Audio !== 'function' && typeof globalThis.document === 'object' &&
      globalThis.document !== null && typeof globalThis.document.createElement === 'function') {
    globalThis.Audio = function Audio(src) {
      var element = globalThis.document.createElement('audio');
      if (src !== undefined) {
        element.src = String(src);
      }
      return element;
    };
  }
} catch (error) {
  // A realm without a document keeps its own constructor.
}