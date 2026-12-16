// The audio contexts, the render loop and the events. A context owns its
// nodes; an offline context renders quanta on demand and a realtime context
// keeps a virtual clock, so a test never waits on a wall clock or a device.

// ---------------------------------------------------------------------------
// The events

function OfflineAudioCompletionEvent(type, options) {
  this.type = type;
  this.renderedBuffer = options.renderedBuffer;
  this.bubbles = false;
  this.cancelable = false;
  this.defaultPrevented = false;
  this.target = null;
  this.currentTarget = null;
  this.eventPhase = 0;
  this.isTrusted = false;
  this.timeStamp = Date.now();
  this._propagationStopped = false;
  this._immediateStopped = false;
  this._path = [];
  this._listeners = null;
}
OfflineAudioCompletionEvent.prototype = Object.create(Event.prototype);
OfflineAudioCompletionEvent.prototype.constructor = OfflineAudioCompletionEvent;
Object.defineProperty(OfflineAudioCompletionEvent.prototype, Symbol.toStringTag, {
  value: 'OfflineAudioCompletionEvent', configurable: true
});

function AudioProcessingEvent(type, options) {
  this.type = type;
  this.playbackTime = options.playbackTime;
  this.inputBuffer = options.inputBuffer;
  this.outputBuffer = options.outputBuffer;
  this.bubbles = false;
  this.cancelable = false;
  this.defaultPrevented = false;
  this.target = null;
  this.currentTarget = null;
  this.eventPhase = 0;
  this.isTrusted = false;
  this.timeStamp = Date.now();
  this._propagationStopped = false;
  this._immediateStopped = false;
  this._path = [];
  this._listeners = null;
}
AudioProcessingEvent.prototype = Object.create(Event.prototype);
AudioProcessingEvent.prototype.constructor = AudioProcessingEvent;
Object.defineProperty(AudioProcessingEvent.prototype, Symbol.toStringTag, {
  value: 'AudioProcessingEvent', configurable: true
});

// ---------------------------------------------------------------------------
// The listener

function AudioListener() {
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
    get: function () { return this[key]; }, configurable: true
  });
});
AudioListener.prototype.setPosition = function (x, y, z) {
  this._positionX.value = x;
  this._positionY.value = y;
  this._positionZ.value = z;
};
AudioListener.prototype.setOrientation = function (x, y, z, xUp, yUp, zUp) {
  this._forwardX.value = x;
  this._forwardY.value = y;
  this._forwardZ.value = z;
  this._upX.value = xUp;
  this._upY.value = yUp;
  this._upZ.value = zUp;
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
  if (name === 'ChannelMergerNode' || name === 'ChannelSplitterNode') {
    return 1;
  }
  if (name === 'OscillatorNode' || name === 'ConstantSourceNode') {
    return 1;
  }
  if (name === 'AudioBufferSourceNode') {
    return node._buffer === null ? 1 : node._buffer.numberOfChannels;
  }
  if (name === 'StereoPannerNode' || name === 'PannerNode') {
    return 2;
  }
  var counts = [];
  for (var slot = 0; slot < inputs.length; ++slot) {
    if (inputs[slot] !== null) {
      counts.push(inputs[slot].length);
    }
  }
  return computeNumberOfChannels(counts, node._channelCount, node._channelCountMode);
}

function renderNode(context, node, memo, start, count) {
  if (memo.has(node)) {
    return memo.get(node);
  }
  // A cycle renders silence for the branch that closes it; a delay in the
  // loop carries the previous quantum in its own buffer, so feedback works.
  memo.set(node, null);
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
      var channels = renderNode(context, connections[index].node, memo, start, count);
      rendered.push(channels);
      if (channels !== null && channels !== undefined) {
        counts.push(channels.length);
      }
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
    if (inputs[0] !== null) {
      mixInto(asBuffer(inputs[0]), asBuffer(target), node._channelInterpretation);
    }
    memo.set(node, null);
    return null;
  }
  var outputs = [];
  for (var output = 0; output < node._numberOfOutputs; ++output) {
    outputs.push(allocate(outputChannelCount(context, node, inputs, output), count));
  }
  if (typeof node._process === 'function') {
    node._process(inputs, outputs, start, count);
  }
  node._rendered = outputs;
  memo.set(node, outputs.length > 0 ? outputs[0] : null);
  return memo.get(node);
}

function renderQuantum(context) {
  var start = context._frame;
  var count = context._quantum;
  context._quantumStart = start;
  context._renderTime = start / context._sampleRate;
  var memo = new Map();
  var nodes = context._nodes;
  for (var index = 0; index < nodes.length; ++index) {
    renderNode(context, nodes[index], memo, start, count);
  }
  advanceSources(context, start, count);
  context._frame = start + count;
  context._renderTime = context._frame / context._sampleRate;
}

// ---------------------------------------------------------------------------
// BaseAudioContext

function BaseAudioContext() {
  this._nodes = [];
  this._state = 'suspended';
  this._sampleRate = 44100;
  this._channels = 1;
  this._length = 0;
  this._quantum = QUANTUM;
  this._frame = 0;
  this._quantumStart = 0;
  this._renderTime = 0;
  this._rendering = false;
  this._suspendAt = null;
  this._suspendResolve = null;
  this._buffer = null;
  this.listener = new AudioListener();
  this.destination = new AudioDestinationNode(this, this._channels);
  this._audioWorklet = new AudioWorklet(this);
}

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
    var size = view.getUint32(offset + 4, false);
    var body = offset + 8;
    if (tag === 0x666d7420) {
      format = view.getUint16(body, true);
      channels = view.getUint16(body + 2, true);
      rate = view.getUint32(body + 4, true);
      bits = view.getUint16(body + 14, true);
    } else if (tag === 0x64617461) {
      dataOffset = body;
      dataLength = Math.min(size, length - body);
    }
    offset = body + size + (size % 2);
  }
  if (channels < 1 || channels > 32 || rate < 1 || dataOffset < 0) {
    throw audioDomError('EncodingError', 'The WAV header is invalid');
  }
  if (format !== 1 && format !== 3 && format !== 0xfffe) {
    throw audioDomError('EncodingError', 'The WAV encoding is not supported');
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
    if (hint !== undefined && hint !== null && hint !== 'default' && hint !== 'hardware') {
      var size = toULong(hint);
      if (size < 1) {
        throw audioDomError('NotSupportedError', 'The render size hint is invalid');
      }
      this._quantum = size;
    }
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
  BaseAudioContext.call(this);
  this._sampleRate = rate;
  this._channels = channels === null ? 1 : channels;
  this._length = frames === null ? 0 : frames;
  this._buffer = new AudioBuffer({ numberOfChannels: this._channels, length: Math.max(1, this._length), sampleRate: rate });
  this.destination = new AudioDestinationNode(this, this._channels);
  this._interfaceName = 'OfflineAudioContext';
  this.oncomplete = null;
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
  return new Promise(function (resolve) {
    function step() {
      while (context._frame < context._length) {
        if (context._suspendAt !== null && context._frame >= context._suspendAt) {
          var resolveSuspend = context._suspendResolve;
          context._suspendResolve = null;
          context._suspendAt = null;
          if (resolveSuspend !== null) {
            resolveSuspend();
          }
          return;
        }
        renderQuantum(context);
      }
      context._rendering = false;
      var buffer = context._buffer;
      if (context._length === 0) {
        buffer = new AudioBuffer({ numberOfChannels: context._channels, length: 1, sampleRate: context._sampleRate });
      }
      context._setState('closed');
      resolve(buffer);
      context.dispatchEvent(new OfflineAudioCompletionEvent('complete', { renderedBuffer: buffer }));
    }
    context._step = step;
    step();
  });
};

OfflineAudioContext.prototype.suspend = function (when) {
  var context = this;
  var time = when === undefined ? 0 : toFiniteNumber(when, 'The provided time is not finite');
  if (time < 0) {
    return Promise.reject(audioRangeError('The provided time is negative'));
  }
  var frame = Math.ceil(time * context._sampleRate / context._quantum) * context._quantum;
  if (!context._rendering) {
    context._suspendAt = frame;
    return Promise.resolve();
  }
  return new Promise(function (resolve) {
    context._suspendAt = frame;
    context._suspendResolve = resolve;
    if (context._frame >= frame && context._step !== null) {
      // The render is already past the point; continue on the next step.
      context._suspendAt = null;
      context._suspendResolve = null;
      resolve();
    }
  });
};

OfflineAudioContext.prototype.resume = function () {
  var context = this;
  if (!context._rendering) {
    return Promise.reject(audioDomError('InvalidStateError', 'The context is not rendering'));
  }
  context._setState('running');
  if (typeof context._step === 'function') {
    context._step();
  }
  return Promise.resolve();
};

OfflineAudioContext.prototype.close = function () {
  this._rendering = false;
  this._setState('closed');
  return Promise.resolve();
};

Object.defineProperty(OfflineAudioContext.prototype, Symbol.toStringTag, {
  value: 'OfflineAudioContext', configurable: true
});

// ---------------------------------------------------------------------------
// AudioContext

function AudioContext(options) {
  BaseAudioContext.call(this);
  this._interfaceName = 'AudioContext';
  var latency = dictMember(options, 'latencyHint');
  if (typeof latency === 'number' && latency < 0) {
    throw audioRangeError('The latency hint is negative');
  }
  var rate = dictMember(options, 'sampleRate');
  if (rate !== undefined) {
    var value = Number(rate);
    if (!(value >= MIN_SAMPLE_RATE && value <= MAX_SAMPLE_RATE)) {
      throw audioDomError('NotSupportedError', 'The sample rate is not supported');
    }
    this._sampleRate = value;
  }
  this._sinkId = dictMember(options, 'sinkId') === undefined ? '' : dictMember(options, 'sinkId');
  this._playbackStats = new AudioPlaybackStats();
  this.onerror = null;
  this.onsinkchange = null;
}
AudioContext.prototype = Object.create(BaseAudioContext.prototype);
AudioContext.prototype.constructor = AudioContext;

Object.defineProperty(AudioContext.prototype, 'baseLatency', {
  get: function () { return 0; }, configurable: true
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

AudioContext.prototype.resume = function () {
  if (this._state === 'closed') {
    return Promise.reject(audioDomError('InvalidStateError', 'The context is closed'));
  }
  this._setState('running');
  return Promise.resolve();
};

AudioContext.prototype.suspend = function () {
  if (this._state === 'closed') {
    return Promise.reject(audioDomError('InvalidStateError', 'The context is closed'));
  }
  this._setState('suspended');
  return Promise.resolve();
};

AudioContext.prototype.close = function () {
  this._setState('closed');
  return Promise.resolve();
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

// ---------------------------------------------------------------------------
// AudioWorklet

function makeWorkletPort() {
  // A `MessagePort` has no constructor, so the worklet port is a port-shaped
  // object on the interface prototype.
  var prototype = typeof MessagePort === 'function' ? MessagePort.prototype : Object.prototype;
  var port = Object.create(prototype);
  port.onmessage = null;
  port.onmessageerror = null;
  port.postMessage = function () {};
  port.start = function () {};
  port.close = function () {};
  return port;
}

function AudioWorklet(context) {
  this._context = context;
  this._processors = Object.create(null);
  this._modules = [];
  this.port = makeWorkletPort();
}
AudioWorklet.prototype.addModule = function (url) {
  var context = this._context;
  var source = globalThis.__zipAudioWorkletLoad(String(url));
  if (source === undefined) {
    return Promise.reject(audioDomError('InvalidStateError', 'The worklet module could not be loaded'));
  }
  var processors = this._processors;
  var factory = new Function(
    'registerProcessor', 'currentFrame', 'currentTime', 'sampleRate', 'renderQuantumSize', 'port',
    source + '\n//# sourceURL=' + url
  );
  var register = function (name, constructor) {
    if (typeof name !== 'string' || typeof constructor !== 'function') {
      throw audioTypeError('registerProcessor requires a name and a constructor');
    }
    if (name in processors) {
      throw audioDomError('InvalidStateError', 'The processor name is already registered');
    }
    processors[name] = constructor;
  };
  try {
    factory(register, 0, 0, context._sampleRate, context._quantum, this.port);
  } catch (error) {
    return Promise.reject(error);
  }
  this._modules.push(url);
  return Promise.resolve();
};
Object.defineProperty(AudioWorklet.prototype, Symbol.toStringTag, {
  value: 'AudioWorklet', configurable: true
});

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
globalThis.AudioWorklet = AudioWorklet;
globalThis.MediaStream = MediaStream;