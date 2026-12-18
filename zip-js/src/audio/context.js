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
  Object.defineProperty(event, '_renderedBuffer', {
    value: options.renderedBuffer, writable: true, configurable: true
  });
  return event;
}
OfflineAudioCompletionEvent.prototype = Object.create(Event.prototype);
OfflineAudioCompletionEvent.prototype.constructor = OfflineAudioCompletionEvent;
Object.defineProperty(OfflineAudioCompletionEvent.prototype, 'renderedBuffer', {
  get: function () { return this._renderedBuffer; }, configurable: true
});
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
  Object.defineProperty(event, '_playbackTime', {
    value: init.playbackTime === undefined ? 0 : Number(init.playbackTime),
    writable: true, configurable: true
  });
  Object.defineProperty(event, '_inputBuffer', {
    value: init.inputBuffer === undefined ? null : init.inputBuffer,
    writable: true, configurable: true
  });
  Object.defineProperty(event, '_outputBuffer', {
    value: init.outputBuffer === undefined ? null : init.outputBuffer,
    writable: true, configurable: true
  });
  return event;
}
AudioProcessingEvent.prototype = Object.create(Event.prototype);
AudioProcessingEvent.prototype.constructor = AudioProcessingEvent;
['playbackTime', 'inputBuffer', 'outputBuffer'].forEach(function (name) {
  var key = '_' + name;
  Object.defineProperty(AudioProcessingEvent.prototype, name, {
    get: function () { return this[key]; }, configurable: true
  });
});
Object.defineProperty(AudioProcessingEvent.prototype, Symbol.toStringTag, {
  value: 'AudioProcessingEvent', configurable: true
});

// ---------------------------------------------------------------------------
// The listener

function AudioListener(context, token) {
  if (token !== __audioInternal) {
    throw audioTypeError("Illegal constructor");
  }
  this._context = context;
  this._params = [];
  this._positionX = audioNewParam(this, 'positionX', 0, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
  this._positionY = audioNewParam(this, 'positionY', 0, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
  this._positionZ = audioNewParam(this, 'positionZ', 0, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
  this._forwardX = audioNewParam(this, 'forwardX', 0, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
  this._forwardY = audioNewParam(this, 'forwardY', 0, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
  this._forwardZ = audioNewParam(this, 'forwardZ', -1, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
  this._upX = audioNewParam(this, 'upX', 0, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
  this._upY = audioNewParam(this, 'upY', 1, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
  this._upZ = audioNewParam(this, 'upZ', 0, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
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

// AudioSinkInfo: a value returned by `sinkId` when the output is silent.
function AudioSinkInfo() {
  throw audioTypeError("Illegal constructor");
}
Object.defineProperty(AudioSinkInfo.prototype, 'type', {
  get: function () { return this._type; }, configurable: true
});
Object.defineProperty(AudioSinkInfo.prototype, Symbol.toStringTag, {
  value: 'AudioSinkInfo', configurable: true
});
function createAudioSinkInfo(type) {
  var info = Object.create(AudioSinkInfo.prototype);
  Object.defineProperty(info, '_type', { value: type, writable: true, configurable: true });
  return info;
}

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
  if (name === 'MediaElementAudioSourceNode') {
    return node._outputChannels || 1;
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

function renderQuantum(context, maxCount) {
  var start = context._frame;
  var count = context._quantum;
  if (maxCount !== undefined && maxCount < count) {
    count = maxCount;
  }
  context._quantumStart = start;
  context._renderTime = start / context._sampleRate;
  context._inRender = true;
  var memo = new Map();
  context._visiting = new Set();
  context._stack = [];
  context._cycleMuted = new Set();
  try {
    prepareParams(context, context.listener, memo, start, count);
    var nodes = context._nodes;
    for (var index = 0; index < nodes.length; ++index) {
      renderNode(context, nodes[index], memo, start, count);
    }
    commitDelayInputs(context, memo, start, count);
    advanceSources(context, start, count);
    context._frame = start + count;
    context._renderTime = context._frame / context._sampleRate;
  } finally {
    context._inRender = false;
  }
}

function audioRealmIsFullyActive(realmGlobal) {
  try {
    var current = realmGlobal !== undefined ? realmGlobal : globalThis;
    for (var depth = 0; current !== null && current !== undefined && depth < 32; depth += 1) {
      if (current.__zipFrameActive === false) {
        return false;
      }
      var frame = current.frameElement;
      if (frame !== undefined && frame !== null &&
          typeof frame.isConnected === 'boolean' && frame.isConnected === false) {
        return false;
      }
      var parent = current.parent;
      if (parent === null || parent === undefined || parent === current) {
        break;
      }
      current = parent;
    }
  } catch (error) {}
  return true;
}

// A frame whose embedder disallows media-playback-while-not-visible and that is
// not rendered (display:none, visibility:hidden, or zero size) must interrupt
// its realtime AudioContexts.
function audioFrameDisallowsHiddenPlayback(frame) {
  try {
    var allow = null;
    if (typeof frame.getAttribute === 'function') {
      allow = frame.getAttribute('allow');
    }
    if (allow === null || allow === undefined) {
      allow = frame.allow;
    }
    if (allow === null || allow === undefined) {
      return false;
    }
    var text = String(allow);
    var match = /media-playback-while-not-visible(?:\s+([^;]+))?/i.exec(text);
    if (match === null) {
      return false;
    }
    var value = (match[1] || '').trim();
    return /'none'|"none"|\bnone\b/i.test(value);
  } catch (error) {
    return false;
  }
}

function audioFrameIsHidden(frame) {
  try {
    var style = null;
    if (typeof globalThis.getComputedStyle === 'function') {
      style = globalThis.getComputedStyle(frame);
    } else if (frame.ownerDocument && frame.ownerDocument.defaultView &&
               typeof frame.ownerDocument.defaultView.getComputedStyle === 'function') {
      style = frame.ownerDocument.defaultView.getComputedStyle(frame);
    }
    if (style === null || style === undefined) {
      return false;
    }
    var display = String(style.getPropertyValue('display') || '').trim().toLowerCase();
    if (display === 'none') {
      return true;
    }
    var visibility = String(style.getPropertyValue('visibility') || '').trim().toLowerCase();
    if (visibility === 'hidden' || visibility === 'collapse') {
      return true;
    }
    var widthText = String(style.getPropertyValue('width') || '').trim();
    if (widthText !== '') {
      var width = parseFloat(widthText);
      if (!isNaN(width) && width <= 0) {
        return true;
      }
    }
    var heightText = String(style.getPropertyValue('height') || '').trim();
    if (heightText !== '') {
      var height = parseFloat(heightText);
      if (!isNaN(height) && height <= 0) {
        return true;
      }
    }
  } catch (error) {}
  return false;
}

function audioRealmPlaybackBlocked() {
  try {
    var current = globalThis;
    var restricted = false;
    var hidden = false;
    for (var depth = 0; current !== null && current !== undefined && depth < 32; depth += 1) {
      var frame = current.frameElement;
      if (frame !== undefined && frame !== null && typeof frame === 'object') {
        if (audioFrameDisallowsHiddenPlayback(frame)) {
          restricted = true;
        }
        if (audioFrameIsHidden(frame)) {
          hidden = true;
        }
      }
      var parent = current.parent;
      if (parent === null || parent === undefined || parent === current) {
        break;
      }
      current = parent;
    }
    return restricted && hidden;
  } catch (error) {
    return false;
  }
}

var AUDIO_VISIBILITY_CONTEXTS = [];
function noteAudioVisibilityContext(context) {
  if (AUDIO_VISIBILITY_CONTEXTS.indexOf(context) < 0) {
    AUDIO_VISIBILITY_CONTEXTS.push(context);
  }
}
var AUDIO_CONTEXTS = [];
function noteAudioContext(context) {
  if (AUDIO_CONTEXTS.indexOf(context) < 0) {
    AUDIO_CONTEXTS.push(context);
  }
}
function wakeAllAudioContexts() {
  var contexts = AUDIO_CONTEXTS.slice();
  for (var index = 0; index < contexts.length; ++index) {
    var context = contexts[index];
    if (context && context._state === 'running' && !context._closing &&
        typeof context._startRealtimePump === 'function') {
      try {
        context._startRealtimePump();
      } catch (error) {}
    }
  }
}
globalThis.__zipSyncAudioVisibility = function () {
  var contexts = AUDIO_VISIBILITY_CONTEXTS.slice();
  for (var index = 0; index < contexts.length; ++index) {
    try {
      contexts[index]._syncVisibilityState();
    } catch (error) {}
  }
};

// ---------------------------------------------------------------------------
// BaseAudioContext

function BaseAudioContext(channels) {
  if (new.target !== undefined) {
    throw audioTypeError("Illegal constructor");
  }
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
  this._listener = new AudioListener(this, __audioInternal);
  this._destination = new AudioDestinationNode(this, channelCount, __audioInternal);
  this._audioWorklet = new AudioWorklet(this, __audioInternal);
  this._documentDetached = false;
  this._inRender = false;
  noteAudioContext(this);
  var self = this;
  try {
    var realmWindow = typeof window !== 'undefined' ? window : null;
    if (realmWindow !== null && realmWindow !== undefined &&
        typeof realmWindow.addEventListener === 'function') {
      var closeForUnload = function (event) {
        if (event !== undefined && event !== null && event.persisted === true) {
          return;
        }
        self._closeForDocumentUnload();
      };
      realmWindow.addEventListener('pagehide', closeForUnload);
      realmWindow.addEventListener('unload', closeForUnload);
    }
  } catch (error) {}
}
BaseAudioContext.prototype = Object.create(EventTarget.prototype);
BaseAudioContext.prototype.constructor = BaseAudioContext;
Object.defineProperty(BaseAudioContext.prototype, 'destination', {
  get: function () { return this._destination; }, configurable: true
});
Object.defineProperty(BaseAudioContext.prototype, 'listener', {
  get: function () { return this._listener; }, configurable: true
});

Object.defineProperty(BaseAudioContext.prototype, 'sampleRate', {
  get: function () { return this._sampleRate; }, configurable: true
});
Object.defineProperty(BaseAudioContext.prototype, 'currentTime', {
  get: function () { return this._renderTime; }, configurable: true
});
Object.defineProperty(BaseAudioContext.prototype, 'state', {
  get: function () {
    if (!this._documentDetached && !audioRealmIsFullyActive()) {
      this._closeForDocumentUnload();
    }
    if (typeof this._syncVisibilityState === 'function') {
      this._syncVisibilityState();
    }
    return this._state;
  }, configurable: true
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
BaseAudioContext.prototype._closeForDocumentUnload = function () {
  if (this._documentDetached) {
    return;
  }
  this._documentDetached = true;
  if (this._interfaceName === 'OfflineAudioContext') {
    this._abortRenders('InvalidStateError');
    this._rejectSuspends();
    this._rendering = false;
    this._state = 'closed';
    return;
  }
  if (this._interfaceName === 'AudioContext') {
    this._closing = true;
    this._state = 'closed';
    if (typeof this._stopRealtimePump === 'function') {
      this._stopRealtimePump();
    }
    wakeAllAudioContexts();
    var queue = this._stateQueue || [];
    this._stateQueue = [];
    for (var index = 0; index < queue.length; ++index) {
      queue[index].reject(audioDomError('InvalidStateError', 'The context is closed'));
    }
    var sinks = this._pendingSinks || [];
    this._pendingSinks = [];
    for (var sinkIndex = 0; sinkIndex < sinks.length; ++sinkIndex) {
      if (!sinks[sinkIndex].settled) {
        sinks[sinkIndex].settled = true;
        sinks[sinkIndex].reject(audioDomError('InvalidStateError', 'The context is closed'));
      }
    }
  }
};

BaseAudioContext.prototype._enterInterrupted = function () {
  if (this._state === 'interrupted' || this._state === 'closed' || this._closing ||
      this._documentDetached) {
    return;
  }
  this._state = 'interrupted';
  if (this._playbackStats && typeof this._playbackStats._onContextStopped === 'function') {
    this._playbackStats._onContextStopped();
  }
  if (typeof this._stopRealtimePump === 'function') {
    this._stopRealtimePump();
  }
  var context = this;
  Promise.resolve().then(function () {
    context.dispatchEvent(new Event('statechange'));
  });
};
BaseAudioContext.prototype._leaveInterrupted = function () {
  if (this._state !== 'interrupted' || this._closing || this._documentDetached) {
    return;
  }
  this._state = 'running';
  if (this._playbackStats && typeof this._playbackStats._onContextRunning === 'function') {
    this._playbackStats._onContextRunning();
  }
  if (typeof this._startRealtimePump === 'function') {
    this._startRealtimePump();
  }
  var context = this;
  Promise.resolve().then(function () {
    context.dispatchEvent(new Event('statechange'));
  });
};
BaseAudioContext.prototype._syncVisibilityState = function () {
  if (this._interfaceName !== 'AudioContext' || this._state === 'closed' ||
      this._closing || this._documentDetached) {
    return;
  }
  if (audioRealmPlaybackBlocked()) {
    if (this._state === 'running') {
      this._enterInterrupted();
    }
  } else if (this._state === 'interrupted') {
    this._leaveInterrupted();
  }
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
  return new ScriptProcessorNode(this, bufferSize, inputs, outputs, __audioInternal);
};

// A WAV decoder: integer and float PCM, one to thirty-two channels. The
// input is detached, as the specification requires.
// decodeAudioData must work on a closed context (per spec).
BaseAudioContext.prototype.decodeAudioData = function (audioData, success, error) {
  var context = this;
  if (context._documentDetached || !audioRealmIsFullyActive()) {
    if (!context._documentDetached) {
      context._closeForDocumentUnload();
    }
    return Promise.reject(audioDomError('InvalidStateError', 'The context is closed'));
  }
  var buffer = audioData;
  if (!(buffer instanceof ArrayBuffer)) {
    return Promise.reject(audioTypeError('The audio data is not an ArrayBuffer'));
  }
  var detachedError = null;
  if (buffer.__zipDetached === true) {
    detachedError = audioDomError('DataCloneError', 'The ArrayBuffer is detached');
  } else {
    try {
      new Uint8Array(buffer);
    } catch (detached) {
      detachedError = audioDomError('DataCloneError', 'The ArrayBuffer is detached');
    }
  }
  if (detachedError !== null) {
    var detachedPromise = Promise.reject(detachedError);
    if (typeof error === 'function') {
      detachedPromise.then(null, function (reason) { error(reason); });
    }
    return detachedPromise;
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
  if (sampleRate === undefined || rate === sampleRate) {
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
  var realmGlobal = (new.target && new.target.__zipRealmGlobal) || globalThis;
  if (!audioRealmIsFullyActive(realmGlobal)) {
    throw audioDomError('InvalidStateError', 'The document is not fully active');
  }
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
  this._length = frames;
  this._lengthWasNull = frames === null;
  this._reserved = 0;
  this._renderQueue = [];
  this._renderProcessing = false;
  this._activeRender = null;
  this._buffer = null;
  this._interfaceName = 'OfflineAudioContext';
}
OfflineAudioContext.prototype = Object.create(BaseAudioContext.prototype);
OfflineAudioContext.prototype.constructor = OfflineAudioContext;
Object.defineProperty(OfflineAudioContext.prototype, 'length', {
  get: function () {
    if (this._lengthWasNull) {
      return null;
    }
    return this._length;
  },
  configurable: true
});

OfflineAudioContext.prototype._destinationView = function (start, count) {
  var active = this._activeRender;
  if (active === null || active === undefined) {
    return null;
  }
  var offset = start - active.start;
  var channels = [];
  for (var channel = 0; channel < active.buffer.numberOfChannels; ++channel) {
    var data = active.buffer.getChannelData(channel);
    channels.push(data.subarray(offset, offset + count));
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

OfflineAudioContext.prototype.startRendering = function (chunkSize) {
  var context = this;
  if (context._documentDetached || context._state === 'closed' || !audioRealmIsFullyActive()) {
    if (!context._documentDetached) {
      context._closeForDocumentUnload();
    }
    return Promise.reject(audioDomError('InvalidStateError', 'The context is closed'));
  }
  var quantum = context._quantum;
  var requested = null;
  if (arguments.length > 0 && chunkSize !== undefined) {
    var sizeValue = Number(chunkSize);
    if (!(sizeValue > 0) || !isFinite(sizeValue)) {
      return Promise.reject(audioDomError('NotSupportedError', 'The chunk size is not valid'));
    }
    requested = Math.ceil(sizeValue / quantum) * quantum;
  }
  var remaining = context._lengthWasNull ? Infinity : context._length - context._reserved;
  if (!context._lengthWasNull && remaining <= 0) {
    return Promise.reject(audioDomError('InvalidStateError', 'All frames are committed'));
  }
  var size;
  if (context._lengthWasNull) {
    size = requested === null ? quantum : requested;
  } else {
    size = requested === null ? remaining : Math.min(requested, remaining);
  }
  if (!(size > 0)) {
    return Promise.reject(audioDomError('InvalidStateError', 'All frames are committed'));
  }
  var request = {
    start: context._reserved,
    end: context._reserved + size,
    size: size,
    resolve: null,
    reject: null,
    settled: false,
    buffer: null
  };
  context._reserved += size;
  var promise = new Promise(function (resolve, reject) {
    request.resolve = resolve;
    request.reject = reject;
  });
  context._renderQueue.push(request);
  context._rendering = true;
  if (context._state !== 'running') {
    context._setState('running');
  }
  context._processRenderQueue();
  return promise;
};

OfflineAudioContext.prototype._processRenderQueue = function () {
  var context = this;
  if (context._renderProcessing) {
    return;
  }
  if (context._state !== 'running' || context._documentDetached || context._state === 'closed') {
    return;
  }
  if (context._renderQueue.length === 0) {
    return;
  }
  context._renderProcessing = true;
  Promise.resolve().then(function () {
    context._drainRenderQueue();
  });
};

OfflineAudioContext.prototype._dueSuspend = function () {
  for (var index = 0; index < this._suspends.length; ++index) {
    var entry = this._suspends[index];
    if (!entry.done && entry.frame <= this._frame) {
      return entry;
    }
  }
  return null;
};

OfflineAudioContext.prototype._drainRenderQueue = function () {
  var context = this;
  // Process the entire render queue synchronously, but yield once at the start
  // to allow the 'running' statechange handler to run before rendering completes.
  var yielded = context._drainRenderQueueYielded === true;
  if (!yielded) {
    context._drainRenderQueueYielded = true;
    Promise.resolve().then(function () { context._drainRenderQueue(); });
    return;
  }
  // After the initial yield, process the entire queue synchronously
  try {
    while (true) {
      if (context._documentDetached || context._state === 'closed') {
        return;
      }
      if (context._state !== 'running') {
        return;
      }
      if (context._renderQueue.length === 0) {
        context._renderProcessing = false;
        return;
      }
      var request = context._renderQueue[0];
      if (request.settled) {
        context._renderQueue.shift();
        continue;
      }
      if (request.buffer === null) {
        request.buffer = new AudioBuffer({
          numberOfChannels: context._channels,
          length: request.size,
          sampleRate: context._sampleRate
        });
      }
      context._activeRender = request;
      // Process the entire request synchronously
      while (context._frame < request.end) {
        var due = context._dueSuspend();
        if (due !== null) {
          due.done = true;
          context._activeRender = null;
          context._setState('suspended');
          context._renderProcessing = false;
          due.resolve();
          return;
        }
        renderQuantum(context);
      }
      // Request completed
      context._activeRender = null;
      context._renderQueue.shift();
      request.settled = true;
      var buffer = request.buffer;
      request.resolve(buffer);
      var finished = !context._lengthWasNull && context._frame >= context._length &&
          context._reserved >= context._length;
      if (finished && context._state !== 'closed') {
        context._rendering = false;
        context._state = 'closed';
        context._rejectSuspends();
        // Fire 'closed' statechange in next microtask
        Promise.resolve().then(function () {
          context.dispatchEvent(new Event('statechange'));
        });
        try {
          context.dispatchEvent(new OfflineAudioCompletionEvent('complete', { renderedBuffer: buffer }));
        } catch (error) {}
      }
    }
  } finally {
    if (context._state !== 'suspended') {
      context._renderProcessing = false;
    }
  }
  // Reset the yielded flag for next render
  context._drainRenderQueueYielded = false;
};

OfflineAudioContext.prototype._abortRenders = function (name) {
  var queue = this._renderQueue || [];
  this._renderQueue = [];
  this._activeRender = null;
  this._renderProcessing = false;
  for (var index = 0; index < queue.length; ++index) {
    if (!queue[index].settled) {
      queue[index].settled = true;
      queue[index].reject(audioDomError(name, 'The rendering was aborted'));
    }
  }
};

OfflineAudioContext.prototype.suspend = function (when) {
  var context = this;
  if (arguments.length < 1) {
    return Promise.reject(audioTypeError("Failed to execute 'suspend': 1 argument required, but only 0 present"));
  }
  if (context._documentDetached || context._state === 'closed') {
    return Promise.reject(audioDomError('InvalidStateError', 'The context is closed'));
  }
  var time = toFiniteNumber(when, 'The provided time is not finite');
  if (time < 0) {
    return Promise.reject(audioRangeError('The provided time is negative'));
  }
  var frame = Math.ceil(time * context._sampleRate / context._quantum) * context._quantum;
  if ((context._rendering || context._frame > 0) && frame < context._frame) {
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
  if (!context._rendering || context._state === 'closed' || context._documentDetached) {
    return Promise.reject(audioDomError('InvalidStateError', 'The context is not rendering'));
  }
  context._setState('running');
  context._processRenderQueue();
  return Promise.resolve();
};

OfflineAudioContext.prototype.close = function () {
  var context = this;
  if (context._state === 'closed') {
    return Promise.reject(audioDomError('InvalidStateError', 'The context is closed'));
  }
  context._rendering = false;
  context._state = 'closed';
  context._rejectSuspends();
  context._abortRenders('AbortError');
  return Promise.resolve();
};

Object.defineProperty(OfflineAudioContext.prototype, Symbol.toStringTag, {
  value: 'OfflineAudioContext', configurable: true
});

// ---------------------------------------------------------------------------
// AudioContext

function AudioContext(options) {
  var realmGlobal = (new.target && new.target.__zipRealmGlobal) || globalThis;
  if (!audioRealmIsFullyActive(realmGlobal)) {
    throw audioDomError('InvalidStateError', 'The document is not fully active');
  }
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
  var sinkOption = dictMember(options, 'sinkId');
  var initialSink = '';
  var sinkRejected = false;
  if (sinkOption !== undefined) {
    if (typeof sinkOption === 'object' && sinkOption !== null) {
      if (sinkOption.type !== 'none') {
        throw audioTypeError("Failed to construct 'AudioContext': The provided value is not a valid AudioSinkOptions type");
      }
      initialSink = createAudioSinkInfo('none');
    } else {
      var sinkText = String(sinkOption);
      if (sinkText === '' || sinkText === 'default' || sinkText === 'device-1' || sinkText === 'device-2') {
        initialSink = sinkText;
      } else {
        sinkRejected = true;
      }
    }
  }
  this._sinkId = initialSink;
  this._pendingSinks = [];
  noteAudioVisibilityContext(this);
  this._playbackStats = new AudioPlaybackStats(this, __audioInternal);
  this._stateQueue = [];
  this._stateBusy = false;
  this._closing = false;
  this._pumpTimer = null;
  this._pumping = false;
  var context = this;
  setTimeout(function () {
    if (context._state === 'suspended' && !context._closing &&
        context._stateQueue.length === 0) {
      if (audioRealmPlaybackBlocked()) {
        context._enterInterrupted();
      } else {
        context._requestState('running').catch(function () {});
      }
    }
  }, 0);
  if (sinkRejected) {
    Promise.resolve().then(function () {
      context.dispatchEvent(new Event('error'));
    });
  }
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
        if (context._playbackStats && typeof context._playbackStats._onContextRunning === 'function') {
          context._playbackStats._onContextRunning();
        }
        context._startRealtimePump();
      } else {
        if (context._playbackStats && typeof context._playbackStats._onContextStopped === 'function') {
          context._playbackStats._onContextStopped();
        }
        context._stopRealtimePump();
      }
      item.resolve();
      wakeAllAudioContexts();
      Promise.resolve().then(function () {
        context.dispatchEvent(new Event('statechange'));
      });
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
      if (typeof mediaElementPlaybackPending === 'function' && mediaElementPlaybackPending()) {
        context._pumping = false;
        if (context._pumpTimer === null) {
          context._pumpTimer = setTimeout(function () {
            context._pumpTimer = null;
            if (context._state === 'running' && !context._closing) {
              context._startRealtimePump();
            }
          }, 0);
        }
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
  wakeAllAudioContexts();
};
AudioContext.prototype._advanceRealtimeForRead = function () {
  if (this._state === 'running' && !this._closing && !this._pumping && !this._inRender) {
    renderQuantum(this);
  }
};

AudioContext.prototype.resume = function () {
  if (this._state === 'closed' || this._closing) {
    return Promise.reject(audioDomError('InvalidStateError', 'The context is closed'));
  }
  if (audioRealmPlaybackBlocked()) {
    if (this._state === 'suspended' || this._state === 'running') {
      this._enterInterrupted();
    }
    return Promise.reject(audioDomError('InvalidStateError',
      'The AudioContext is not allowed to play while its frame is hidden'));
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
  var pendingSinks = this._pendingSinks || [];
  this._pendingSinks = [];
  for (var index = 0; index < pendingSinks.length; ++index) {
    if (!pendingSinks[index].settled) {
      pendingSinks[index].settled = true;
      pendingSinks[index].reject(audioDomError('InvalidStateError', 'The context is closed'));
    }
  }
  return this._requestState('closed');
};

AudioContext.prototype.getOutputTimestamp = function () {
  return { contextTime: this._renderTime, performanceTime: Date.now() };
};

AudioContext.prototype.setSinkId = function (sinkId) {
  var context = this;
  if (arguments.length < 1) {
    return Promise.reject(audioTypeError("Failed to execute 'setSinkId': 1 argument required, but only 0 present"));
  }
  if (context._documentDetached || context._state === 'closed' || context._closing ||
      !audioRealmIsFullyActive()) {
    if (!context._documentDetached) {
      context._closeForDocumentUnload();
    }
    return Promise.reject(audioDomError('InvalidStateError', 'The context is closed'));
  }
  var nextSink;
  try {
    if (typeof sinkId === 'object' && sinkId !== null) {
      if (sinkId.type !== 'none') {
        throw audioTypeError("Failed to execute 'setSinkId': The provided value is not a valid AudioSinkOptions type");
      }
      nextSink = createAudioSinkInfo('none');
    } else {
      var text = String(sinkId);
      if (text === '' || text === 'default' || text === 'device-1' || text === 'device-2') {
        nextSink = text;
      } else {
        throw audioDomError('NotFoundError', 'The audio output device was not found');
      }
    }
  } catch (error) {
    return Promise.reject(error);
  }
  var same = false;
  if (typeof nextSink === 'object') {
    same = typeof context._sinkId === 'object' && context._sinkId !== null &&
      context._sinkId.type === nextSink.type;
  } else {
    same = typeof context._sinkId === 'string' && context._sinkId === nextSink;
  }
  if (same) {
    return Promise.resolve();
  }
  var deferred = { resolve: null, reject: null, settled: false };
  var promise = new Promise(function (resolve, reject) {
    deferred.resolve = resolve;
    deferred.reject = reject;
  });
  var wasRunning = context._state === 'running';
  if (wasRunning) {
    Promise.resolve().then(function () {
      if (context._state === 'running') {
        context._setState('suspended');
        if (typeof context._stopRealtimePump === 'function') {
          context._stopRealtimePump();
        }
      }
    });
  }
  context._pendingSinks.push(deferred);
  var complete = function () {
    if (deferred.settled) {
      return;
    }
    deferred.settled = true;
    context._sinkId = nextSink;
    context._pendingSinks = context._pendingSinks.filter(function (item) {
      return item !== deferred;
    });
    deferred.resolve();
    Promise.resolve().then(function () {
      if (context._state === 'closed' || context._documentDetached) {
        return;
      }
      context.dispatchEvent(new Event('sinkchange'));
      if (wasRunning && context._state !== 'closed') {
        context._setState('running');
        if (typeof context._startRealtimePump === 'function' && !context._closing) {
          context._startRealtimePump();
        }
      }
    });
  };
  Promise.resolve().then(complete);
  return promise;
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
AudioContext.prototype.createMediaStreamTrackSource = function (track) {
  return new MediaStreamTrackAudioSourceNode(this, { mediaStreamTrack: track });
};

Object.defineProperty(AudioContext.prototype, Symbol.toStringTag, {
  value: 'AudioContext', configurable: true
});

function AudioPlaybackStats(context, token) {
  if (token !== __audioInternal) {
    throw audioTypeError("Illegal constructor");
  }
  this._context = context || null;
  this._totalDuration = 0;
  this._underrunDuration = 0;
  this._underrunEvents = 0;
  this._averageLatency = 0;
  this._minimumLatency = 0;
  this._maximumLatency = 0;
  this._startStamp = null;
  this._dirty = true;
}
AudioPlaybackStats.prototype._now = function () {
  if (typeof performance !== 'undefined' && performance !== null &&
      typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
};
AudioPlaybackStats.prototype._onContextRunning = function () {
  this._startStamp = this._now();
  this._dirty = true;
  var self = this;
  Promise.resolve().then(function () { self._dirty = true; });
};
AudioPlaybackStats.prototype._onContextStopped = function () {
  if (this._startStamp !== null) {
    var elapsed = (this._now() - this._startStamp) / 1000;
    if (elapsed > 0) {
      this._totalDuration += elapsed;
    }
    this._startStamp = null;
  }
  this._dirty = true;
  var self = this;
  Promise.resolve().then(function () { self._dirty = true; });
};
AudioPlaybackStats.prototype._sync = function () {
  if (!this._dirty) {
    return;
  }
  this._dirty = false;
  var context = this._context;
  if (context && context._state === 'running' && !context._closing) {
    if (this._startStamp === null) {
      this._startStamp = this._now();
    }
    var now = this._now();
    var elapsed = (now - this._startStamp) / 1000;
    if (elapsed > 0) {
      this._totalDuration += elapsed;
      this._startStamp = now;
    }
  }
  var self = this;
  Promise.resolve().then(function () {
    self._dirty = true;
  });
};
['underrunDuration', 'underrunEvents', 'totalDuration', 'averageLatency', 'minimumLatency', 'maximumLatency'].forEach(function (name) {
  Object.defineProperty(AudioPlaybackStats.prototype, name, {
    get: function () {
      this._sync();
      return this['_' + name];
    },
    enumerable: true,
    configurable: true
  });
});
AudioPlaybackStats.prototype.resetLatency = function () {
  this._sync();
  this._averageLatency = this._averageLatency;
  this._minimumLatency = this._averageLatency;
  this._maximumLatency = this._averageLatency;
};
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

// A minimal `MediaStream` and `MediaStreamTrack`. An audio track remembers the
// MediaStreamAudioDestinationNode of the stream that made it, and a clone
// shares that source while keeping its own enabled and ended state.
var NEXT_TRACK_ID = 0;
function MediaStreamTrack(kind, source) {
  NEXT_TRACK_ID += 1;
  this.id = 'zip-track-' + NEXT_TRACK_ID;
  this.kind = kind || 'audio';
  this._enabled = true;
  this.muted = false;
  this.readyState = 'live';
  this._source = source || null;
}
Object.defineProperty(MediaStreamTrack.prototype, 'enabled', {
  get: function () { return this._enabled; },
  set: function (value) {
    this._enabled = Boolean(value);
    wakeAllAudioContexts();
  },
  enumerable: true,
  configurable: true
});
MediaStreamTrack.prototype.stop = function () {
  this.readyState = 'ended';
  wakeAllAudioContexts();
};
MediaStreamTrack.prototype.clone = function () {
  var copy = new MediaStreamTrack(this.kind, this._source);
  return copy;
};
Object.defineProperty(MediaStreamTrack.prototype, Symbol.toStringTag, {
  value: 'MediaStreamTrack', configurable: true
});

function MediaStream(tracks) {
  this._tracks = [];
  this.id = 'zip-stream';
  if (tracks !== undefined && tracks !== null && typeof tracks.length === 'number') {
    for (var index = 0; index < tracks.length; ++index) {
      this._tracks.push(tracks[index]);
    }
  }
}
MediaStream.prototype.getTracks = function () { return this._tracks.slice(); };
MediaStream.prototype.getAudioTracks = function () {
  return this._tracks.filter(function (track) {
    return track && track.kind === 'audio';
  });
};
MediaStream.prototype.getVideoTracks = function () {
  return this._tracks.filter(function (track) {
    return track && track.kind === 'video';
  });
};
MediaStream.prototype.addTrack = function (track) {
  this._tracks.push(track);
  wakeAllAudioContexts();
};
MediaStream.prototype.removeTrack = function (track) {
  this._tracks = this._tracks.filter(function (item) { return item !== track; });
  wakeAllAudioContexts();
};
Object.defineProperty(MediaStream.prototype, Symbol.toStringTag, {
  value: 'MediaStream', configurable: true
});

// A small MediaDevices surface for the audio output tests: a default output,
// two named outputs, and a microphone capture that resolves to a live track.
function installMediaDevices() {
  if (typeof globalThis.navigator === 'undefined' || globalThis.navigator === null) {
    try {
      globalThis.navigator = {
        userAgent: 'Zip/0.1', platform: '', language: 'en', languages: ['en']
      };
    } catch (error) {
      return;
    }
  }
  if (globalThis.navigator.mediaDevices !== undefined) {
    return;
  }
  var devices = {
    getUserMedia: function (constraints) {
      void constraints;
      var stream = new MediaStream();
      stream.addTrack(new MediaStreamTrack('audio', null));
      return Promise.resolve(stream);
    },
    enumerateDevices: function () {
      return Promise.resolve([
        { deviceId: 'default', kind: 'audioinput', label: 'Default microphone', groupId: 'default' },
        { deviceId: '', kind: 'audiooutput', label: 'Default output', groupId: 'default' },
        { deviceId: 'device-1', kind: 'audiooutput', label: 'Speaker 1', groupId: 'group-1' },
        { deviceId: 'device-2', kind: 'audiooutput', label: 'Speaker 2', groupId: 'group-2' }
      ]);
    },
    selectAudioOutput: function () {
      return Promise.resolve({ deviceId: 'device-1', kind: 'audiooutput', label: 'Speaker 1', groupId: 'group-1' });
    }
  };
  Object.defineProperty(globalThis.navigator, 'mediaDevices', {
    value: devices, configurable: true
  });
}
installMediaDevices();


// ---------------------------------------------------------------------------
// HTMLMediaElement playback and MediaElementAudioSourceNode input

var MEDIA_ELEMENT_RECORDS = new WeakMap();
var MEDIA_ELEMENT_RECORD_LIST = [];

function mediaElementIs(value) {
  try {
    return value !== null && typeof value === 'object' &&
      (value.localName === 'audio' || value.localName === 'video');
  } catch (error) {
    return false;
  }
}

function mediaElementRecord(element) {
  var record = MEDIA_ELEMENT_RECORDS.get(element);
  if (record === undefined) {
    record = {
      element: element,
      src: undefined,
      crossOrigin: null,
      volume: 1,
      muted: false,
      loop: false,
      autoplay: false,
      paused: true,
      ended: false,
      readyState: 0,
      duration: NaN,
      networkState: 0,
      currentTime: 0,
      sinkId: '',
      srcObject: null,
      data: null,
      channels: 0,
      sampleRate: 0,
      position: 0,
      loading: false,
      loaded: false,
      loadToken: 0,
      playRequested: false,
      playResolvers: [],
      playEventScheduled: false,
      endedScheduled: false,
      sources: [],
      error: null
    };
    MEDIA_ELEMENT_RECORDS.set(element, record);
    MEDIA_ELEMENT_RECORD_LIST.push(record);
  }
  return record;
}

function mediaElementEnsure(element) {
  var record = mediaElementRecord(element);
  if (record.src === undefined) {
    var attribute = null;
    try {
      attribute = typeof element.getAttribute === 'function' ? element.getAttribute('src') : null;
    } catch (error) {}
    record.src = attribute === null || attribute === undefined ? '' : String(attribute);
    if (record.src !== '') {
      mediaElementStartLoad(element, record);
    }
  }
  return record;
}

function mediaElementResolvePlay(record, ok) {
  var pending = record.playResolvers;
  record.playResolvers = [];
  for (var index = 0; index < pending.length; ++index) {
    if (ok) {
      pending[index].resolve();
    } else {
      pending[index].reject(audioDomError('NotSupportedError', 'The media resource is not supported'));
    }
  }
}

function mediaElementSchedulePlay(element, record) {
  if (record.playEventScheduled) {
    return;
  }
  record.playEventScheduled = true;
  setTimeout(function () {
    record.playEventScheduled = false;
    if (record.paused) {
      return;
    }
    try {
      element.dispatchEvent(new Event('play'));
    } catch (error) {}
  }, 0);
}

function mediaElementDecode(buffer) {
  var bytes = new Uint8Array(buffer);
  var view = new DataView(buffer);
  if (bytes.length >= 12 && view.getUint32(0, false) === 0x52494646 &&
      view.getUint32(8, false) === 0x57415645) {
    var wav = decodeWav(view, bytes.length, undefined);
    var wavChannels = [];
    for (var channel = 0; channel < wav.numberOfChannels; ++channel) {
      wavChannels.push(wav.getChannelData(channel));
    }
    return { sampleRate: wav.sampleRate, channels: wavChannels };
  }
  if (typeof globalThis.__zipDecodeAudioBuffer === 'function') {
    var decoded = globalThis.__zipDecodeAudioBuffer(bytes);
    if (decoded !== null && decoded !== undefined && decoded.channels) {
      var channels = [];
      for (var index = 0; index < decoded.channels.length; ++index) {
        channels.push(new Float32Array(decoded.channels[index]));
      }
      return { sampleRate: Number(decoded.sampleRate), channels: channels };
    }
  }
  return null;
}

function mediaElementFinishLoad(element, record, token, decoded, ok) {
  if (token !== record.loadToken) {
    return;
  }
  record.loading = false;
  record.loaded = true;
  record.networkState = 1;
  record.readyState = 4;
  var duration = record.pendingDuration;
  record.pendingDuration = NaN;
  if (decoded !== null) {
    record.data = decoded;
    record.channels = decoded.channels.length;
    record.sampleRate = decoded.sampleRate;
    for (var index = 0; index < record.sources.length; ++index) {
      record.sources[index]._outputChannels = record.channels;
    }
  } else {
    record.data = null;
    record.channels = 0;
    record.sampleRate = 0;
    for (var sourceIndex = 0; sourceIndex < record.sources.length; ++sourceIndex) {
      record.sources[sourceIndex]._outputChannels = 1;
    }
    if (!ok) {
      record.error = true;
      setTimeout(function () {
        if (token === record.loadToken) {
          try { element.dispatchEvent(new Event('error')); } catch (error) {}
        }
      }, 0);
    }
  }
  if (ok) {
    if (isFinite(duration)) {
      record.duration = duration;
    } else if (decoded !== null && decoded.sampleRate > 0 && decoded.channels.length > 0) {
      var frames = 0;
      for (var channel = 0; channel < decoded.channels.length; ++channel) {
        frames = Math.max(frames, decoded.channels[channel].length);
      }
      if (frames > 0) record.duration = frames / decoded.sampleRate;
    }
    var timeline = ['loadedmetadata', 'durationchange', 'loadeddata',
      'canplay', 'canplaythrough'];
    for (var eventIndex = 0; eventIndex < timeline.length; ++eventIndex) {
      try {
        element.dispatchEvent(new Event(timeline[eventIndex]));
      } catch (error) {}
    }
  }
  if (record.autoplay && record.paused && record.srcObject === null) {
    record.paused = false;
    record.playRequested = true;
    mediaElementSchedulePlay(element, record);
  }
  mediaElementResolvePlay(record, true);
}

function mediaElementStartLoad(element, record) {
  record.loadToken += 1;
  var token = record.loadToken;
  record.loading = false;
  record.loaded = false;
  record.data = null;
  record.channels = 0;
  record.sampleRate = 0;
  record.position = 0;
  record.ended = false;
  record.readyState = 0;
  record.duration = NaN;
  record.pendingDuration = NaN;
  record.error = null;
  record.playEventScheduled = false;
  record.endedScheduled = false;
  if (record.src === '' || record.srcObject !== null) {
    record.networkState = 0;
    mediaElementResolvePlay(record, true);
    return;
  }
  record.networkState = 2;
  record.loading = true;
  var mode = record.crossOrigin === null || record.crossOrigin === undefined ? 'no-cors' : 'cors';
  var fetcher = typeof globalThis.__zipFetchMedia === 'function'
    ? globalThis.__zipFetchMedia : globalThis.fetch;
  if (typeof fetcher !== 'function') {
    mediaElementFinishLoad(element, record, token, null, true);
    return;
  }
  try {
    var requestPromise = typeof globalThis.__zipFetchMedia === 'function'
      ? fetcher.call(globalThis, record.src,
          element.localName === 'video' ? 'video' : 'audio', mode)
      : fetcher.call(globalThis, record.src, { mode: mode, credentials: 'same-origin' });
    requestPromise.then(function (response) {
      if (token !== record.loadToken) {
        return;
      }
      if (!response || response.type === 'opaque' || response.type === 'opaqueredirect' ||
          response.status === 0) {
        mediaElementFinishLoad(element, record, token, null, true);
        return;
      }
      if (response.status < 200 || response.status >= 300) {
        mediaElementFinishLoad(element, record, token, null, false);
        return;
      }
      return response.arrayBuffer().then(function (buffer) {
        if (token !== record.loadToken) {
          return;
        }
        var decoded = null;
        try {
          decoded = mediaElementDecode(buffer);
        } catch (error) {
          decoded = null;
        }
        try {
          if (typeof globalThis.__zipParseMediaDuration === 'function') {
            record.pendingDuration = globalThis.__zipParseMediaDuration(
              new Uint8Array(buffer));
          }
        } catch (error) {}
        mediaElementFinishLoad(element, record, token, decoded, true);
      }, function () {
        if (token === record.loadToken) {
          mediaElementFinishLoad(element, record, token, null, false);
        }
      });
    }, function () {
      if (token === record.loadToken) {
        mediaElementFinishLoad(element, record, token, null, false);
      }
    });
  } catch (error) {
    mediaElementFinishLoad(element, record, token, null, false);
  }
}

function mediaElementPlay(element) {
  var record = mediaElementEnsure(element);
  if (record.srcObject !== null) {
    record.loaded = true;
    record.paused = false;
    record.playRequested = true;
    record.ended = false;
    mediaElementSchedulePlay(element, record);
    return Promise.resolve();
  }
  if (record.src === undefined || record.src === '') {
    return Promise.reject(audioDomError('NotSupportedError', 'The media resource is not supported'));
  }
  if (!record.loading && !record.loaded) {
    mediaElementStartLoad(element, record);
  }
  record.paused = false;
  record.playRequested = true;
  record.ended = false;
  if (record.loaded) {
    mediaElementSchedulePlay(element, record);
    return Promise.resolve();
  }
  return new Promise(function (resolve, reject) {
    record.playResolvers.push({ resolve: resolve, reject: reject });
  });
}

function mediaElementPause(element) {
  var record = mediaElementEnsure(element);
  record.paused = true;
  record.playRequested = false;
  try { element.dispatchEvent(new Event('pause')); } catch (error) {}
}

function mediaElementSetSrc(element, value) {
  var record = mediaElementEnsure(element);
  var text = value === null || value === undefined ? '' : String(value);
  record.src = text;
  record.srcObject = null;
  record.paused = true;
  record.playRequested = false;
  record.ended = false;
  try {
    if (typeof element.setAttribute === 'function') {
      element.setAttribute('src', text);
    }
  } catch (error) {}
  mediaElementStartLoad(element, record);
}

function mediaElementSetSrcObject(element, value) {
  var record = mediaElementEnsure(element);
  record.srcObject = value === undefined ? null : value;
  if (record.srcObject !== null) {
    record.loadToken += 1;
    record.loading = false;
    record.loaded = true;
    record.networkState = 1;
    record.readyState = 4;
    record.data = null;
    record.channels = 2;
    record.sampleRate = 0;
    record.position = 0;
    record.ended = false;
    for (var index = 0; index < record.sources.length; ++index) {
      record.sources[index]._outputChannels = 2;
    }
    if (!record.paused || record.autoplay) {
      record.paused = false;
      record.playRequested = true;
      mediaElementSchedulePlay(element, record);
    }
    mediaElementResolvePlay(record, true);
  } else {
    record.loaded = false;
    record.channels = 0;
    record.data = null;
  }
}

function mediaElementSetSinkId(element, value) {
  var record = mediaElementEnsure(element);
  if (arguments.length < 2) {
    return Promise.reject(audioTypeError("Failed to execute 'setSinkId': 1 argument required, but only 0 present"));
  }
  var next;
  try {
    if (typeof value === 'object' && value !== null) {
      if (value.type !== 'none') {
        throw audioTypeError("Failed to execute 'setSinkId': The provided value is not a valid AudioSinkOptions type");
      }
      next = value;
    } else {
      var text = String(value);
      if (text !== '' && text !== 'default' && text !== 'device-1' && text !== 'device-2') {
        return Promise.reject(audioDomError('NotFoundError', 'The audio output device was not found'));
      }
      next = text;
    }
  } catch (error) {
    return Promise.reject(error);
  }
  return Promise.resolve().then(function () {
    record.sinkId = next;
    try { element.dispatchEvent(new Event('sinkchange')); } catch (error) {}
  });
}

function mediaElementPlaybackPending() {
  for (var index = 0; index < MEDIA_ELEMENT_RECORD_LIST.length; ++index) {
    var record = MEDIA_ELEMENT_RECORD_LIST[index];
    if (record.loading && (record.playRequested || record.autoplay)) {
      return true;
    }
  }
  return false;
}

function mediaElementProcess(node, outputs, start, count) {
  var out = outputs[0];
  if (!out) {
    return;
  }
  var element = node._mediaElement;
  var record = mediaElementEnsure(element);
  var gain = record.muted ? 0 : record.volume;
  if (!(gain > 0)) {
    gain = 0;
  }
  function silence() {
    for (var channel = 0; channel < out.length; ++channel) {
      out[channel].fill(0);
    }
  }
  if (record.paused || !record.loaded) {
    silence();
    return;
  }
  if (record.srcObject !== null) {
    var stream = record.srcObject;
    var tracks = stream && typeof stream.getAudioTracks === 'function' ? stream.getAudioTracks() : [];
    var track = tracks[0];
    if (!track || track.readyState === 'ended' || track.enabled === false ||
        track.muted === true || !track._source) {
      silence();
      return;
    }
    var destination = track._source;
    var destContext = destination._context;
    if (!destContext || destContext._state !== 'running' || destContext._closing ||
        !destination._ring) {
      silence();
      return;
    }
    var written = destination._writtenUntil || 0;
    if (written <= 0) {
      silence();
      return;
    }
    var ring = destination._ring;
    var ring2 = destination._ring2;
    var ringSize = destination._ringSize;
    var sameContext = node._context === destContext;
    for (var channel = 0; channel < out.length; ++channel) {
      var target = out[channel];
      var sourceRing = channel > 0 && ring2 ? ring2 : ring;
      for (var index = 0; index < count; ++index) {
        var destFrame;
        if (sameContext) {
          destFrame = start + index;
          if (destFrame >= written) {
            destFrame -= count;
          }
        } else {
          destFrame = written - count + index;
        }
        if (destFrame < 0 || destFrame < written - ringSize) {
          continue;
        }
        var slot = destFrame % ringSize;
        target[index] = f32(target[index] + sourceRing[slot] * gain);
      }
    }
    return;
  }
  var data = record.data;
  if (data === null || data.channels.length === 0) {
    silence();
    return;
  }
  var channels = data.channels;
  var length = channels[0].length;
  if (length === 0) {
    silence();
    return;
  }
  var step = data.sampleRate / node._context._sampleRate;
  var position = record.position;
  var endedNow = false;
  for (var channel = 0; channel < out.length; ++channel) {
    var source = channels[Math.min(channel, channels.length - 1)];
    var target = out[channel];
    for (var index = 0; index < count; ++index) {
      var p = position + index * step;
      if (p >= length) {
        if (record.loop) {
          p = p % length;
        } else {
          target[index] = 0;
          endedNow = true;
          continue;
        }
      }
      var lower = Math.floor(p);
      var upper = Math.min(lower + 1, length - 1);
      var fraction = p - lower;
      var sample = source[lower] + (source[upper] - source[lower]) * fraction;
      target[index] = f32(target[index] + sample * gain);
    }
  }
  if (record.loop) {
    record.position = (position + count * step) % length;
  } else {
    record.position = position + count * step;
    if (record.position >= length || endedNow) {
      record.position = length;
      record.paused = true;
      record.ended = true;
      if (!record.endedScheduled) {
        record.endedScheduled = true;
        setTimeout(function () {
          record.endedScheduled = false;
          if (record.ended) {
            try { element.dispatchEvent(new Event('ended')); } catch (error) {}
          }
        }, 0);
      }
    }
  }
}

function mediaDefineAccessor(name, getter, setter) {
  function install(prototype) {
    var existing = Object.getOwnPropertyDescriptor(prototype, name);
    Object.defineProperty(prototype, name, {
      get: function () {
        if (mediaElementIs(this)) {
          return getter.call(this);
        }
        if (existing && existing.get) {
          return existing.get.call(this);
        }
        return undefined;
      },
      set: function (value) {
        if (mediaElementIs(this)) {
          setter.call(this, value);
          return;
        }
        if (existing && existing.set) {
          existing.set.call(this, value);
        }
      },
      enumerable: true,
      configurable: true
    });
  }
  if (typeof globalThis.HTMLMediaElement === 'function' && globalThis.HTMLMediaElement.prototype) {
    install(globalThis.HTMLMediaElement.prototype);
  }
  if (typeof globalThis.Element === 'function' && globalThis.Element.prototype) {
    install(globalThis.Element.prototype);
  }
}

function mediaDefineMethod(name, method) {
  function install(prototype) {
    var existing = Object.getOwnPropertyDescriptor(prototype, name);
    Object.defineProperty(prototype, name, {
      value: function () {
        if (mediaElementIs(this)) {
          var args = [this];
          for (var index = 0; index < arguments.length; ++index) {
            args.push(arguments[index]);
          }
          return method.apply(this, args);
        }
        if (existing && typeof existing.value === 'function') {
          return existing.value.apply(this, arguments);
        }
        throw audioTypeError('Illegal invocation');
      },
      writable: true,
      configurable: true
    });
  }
  if (typeof globalThis.HTMLMediaElement === 'function' && globalThis.HTMLMediaElement.prototype) {
    install(globalThis.HTMLMediaElement.prototype);
  }
  if (typeof globalThis.Element === 'function' && globalThis.Element.prototype) {
    install(globalThis.Element.prototype);
  }
}

if (typeof globalThis.HTMLMediaElement === 'function' && globalThis.HTMLMediaElement.prototype) {
  mediaDefineAccessor('src',
    function () { return mediaElementEnsure(this).src || ''; },
    function (value) { mediaElementSetSrc(this, value); });
  mediaDefineAccessor('crossOrigin',
    function () { return mediaElementEnsure(this).crossOrigin; },
    function (value) {
      var record = mediaElementEnsure(this);
      record.crossOrigin = value === null || value === undefined ? null : String(value);
      if (record.src !== undefined && record.src !== '') {
        mediaElementStartLoad(this, record);
      }
    });
  mediaDefineAccessor('volume',
    function () { return mediaElementEnsure(this).volume; },
    function (value) {
      var number = Number(value);
      if (!isFinite(number)) {
        throw audioTypeError('The volume is not a finite number');
      }
      var record = mediaElementEnsure(this);
      record.volume = Math.min(1, Math.max(0, number));
    });
  mediaDefineAccessor('muted',
    function () { return mediaElementEnsure(this).muted; },
    function (value) { mediaElementEnsure(this).muted = Boolean(value); });
  mediaDefineAccessor('loop',
    function () { return mediaElementEnsure(this).loop; },
    function (value) { mediaElementEnsure(this).loop = Boolean(value); });
  mediaDefineAccessor('autoplay',
    function () { return mediaElementEnsure(this).autoplay; },
    function (value) {
      var record = mediaElementEnsure(this);
      record.autoplay = Boolean(value);
      if (record.autoplay && record.src !== undefined && record.src !== '' &&
          record.loaded && record.paused) {
        record.paused = false;
        record.playRequested = true;
        mediaElementSchedulePlay(this, record);
      }
    });
  mediaDefineAccessor('paused',
    function () { return mediaElementEnsure(this).paused; },
    function () {});
  mediaDefineAccessor('ended',
    function () { return mediaElementEnsure(this).ended; },
    function () {});
  mediaDefineAccessor('readyState',
    function () { return mediaElementEnsure(this).readyState; },
    function () {});
  mediaDefineAccessor('duration',
    function () { return mediaElementEnsure(this).duration; },
    function () {});
  mediaDefineAccessor('currentTime',
    function () {
      var record = mediaElementEnsure(this);
      return record.sampleRate > 0 ? record.position / record.sampleRate : 0;
    },
    function (value) {
      var record = mediaElementEnsure(this);
      var seconds = Number(value);
      if (record.sampleRate > 0 && isFinite(seconds)) {
        record.position = Math.max(0, seconds * record.sampleRate);
      }
    });
  mediaDefineAccessor('sinkId',
    function () { return mediaElementEnsure(this).sinkId; },
    function () {});
  mediaDefineAccessor('srcObject',
    function () { return mediaElementEnsure(this).srcObject; },
    function (value) { mediaElementSetSrcObject(this, value); });
  mediaDefineMethod('play', mediaElementPlay);
  mediaDefineMethod('pause', mediaElementPause);
  mediaDefineMethod('load', function () {
    var record = mediaElementEnsure(this);
    mediaElementStartLoad(this, record);
  });
  mediaDefineMethod('setSinkId', mediaElementSetSinkId);
}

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
globalThis.MediaStreamTrackAudioSourceNode = MediaStreamTrackAudioSourceNode;
globalThis.MediaStreamTrack = MediaStreamTrack;
globalThis.AudioWorkletNode = AudioWorkletNode;
globalThis.AudioListener = AudioListener;
globalThis.AudioProcessingEvent = AudioProcessingEvent;
globalThis.OfflineAudioCompletionEvent = OfflineAudioCompletionEvent;
globalThis.AudioPlaybackStats = AudioPlaybackStats;
globalThis.AudioSinkInfo = AudioSinkInfo;
globalThis.BaseAudioContext = BaseAudioContext;
globalThis.OfflineAudioContext = OfflineAudioContext;
OfflineAudioContext.__zipRealmGlobal = globalThis;
globalThis.AudioContext = AudioContext;
AudioContext.__zipRealmGlobal = globalThis;
installEventHandlerAttribute(BaseAudioContext.prototype, 'onstatechange', 'statechange');
installEventHandlerAttribute(OfflineAudioContext.prototype, 'oncomplete', 'complete');
installEventHandlerAttribute(AudioContext.prototype, 'onsinkchange', 'sinkchange');
installEventHandlerAttribute(AudioContext.prototype, 'onerror', 'error');

globalThis.AudioWorklet = AudioWorklet;
globalThis.MediaStream = MediaStream;
installMediaDevices();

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