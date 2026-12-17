// The AudioWorklet: its global scope, processors, ports and parameter map.
// The processor code runs in the page realm through a scope object, so no V8
// context or host bridge beyond the module loader is needed.

var __workletConstruction = null;

function AudioWorkletProcessor() {
  if (!(this instanceof AudioWorkletProcessor)) {
    throw audioTypeError("Failed to construct 'AudioWorkletProcessor': constructor requires 'new'.");
  }
  var construction = __workletConstruction;
  if (construction === null || construction.used) {
    throw audioTypeError("Failed to construct 'AudioWorkletProcessor': a processor was already constructed for this node.");
  }
  construction.used = true;
  Object.defineProperty(this, '_port', {
    value: construction.port, writable: true, configurable: true
  });
}
AudioWorkletProcessor.prototype = Object.create(Object.prototype);
AudioWorkletProcessor.prototype.constructor = AudioWorkletProcessor;
Object.defineProperty(AudioWorkletProcessor.prototype, 'port', {
  get: function () { return this._port; }, configurable: true
});
Object.defineProperty(AudioWorkletProcessor.prototype, Symbol.toStringTag, {
  value: 'AudioWorkletProcessor', configurable: true
});

function AudioParamMap(entries) {
  this._map = new Map(entries);
}
Object.defineProperty(AudioParamMap.prototype, 'size', {
  get: function () { return this._map.size; }, configurable: true
});
AudioParamMap.prototype.get = function (key) {
  return this._map.get(String(key));
};
AudioParamMap.prototype.has = function (key) {
  return this._map.has(String(key));
};
AudioParamMap.prototype.keys = function () { return this._map.keys(); };
AudioParamMap.prototype.values = function () { return this._map.values(); };
AudioParamMap.prototype.entries = function () { return this._map.entries(); };
AudioParamMap.prototype.forEach = function (callback, thisArg) {
  var map = this._map;
  map.forEach(function (value, key) {
    callback.call(thisArg, value, key, this);
  }, this);
};
AudioParamMap.prototype[Symbol.iterator] = function () {
  return this._map[Symbol.iterator]();
};
Object.defineProperty(AudioParamMap.prototype, Symbol.toStringTag, {
  value: 'AudioParamMap', configurable: true
});

// ---------------------------------------------------------------------------
// Message ports

function workletMakePort() {
  var prototype = typeof MessagePort === 'function' ? MessagePort.prototype : EventTarget.prototype;
  var port = Object.create(prototype);
  port.onmessage = null;
  port.onmessageerror = null;
  port._peer = null;
  port._closed = false;
  Object.defineProperty(port, 'postMessage', {
    value: function (message, transfer) {
      workletPostToPort(port, message, transfer);
    },
    writable: true, configurable: true
  });
  Object.defineProperty(port, 'start', {
    value: function () {}, writable: true, configurable: true
  });
  Object.defineProperty(port, 'close', {
    value: function () { port._closed = true; }, writable: true, configurable: true
  });
  return port;
}

function workletPortPair() {
  var first = workletMakePort();
  var second = workletMakePort();
  first._peer = second;
  second._peer = first;
  return [first, second];
}

function workletPostToPort(port, message, transfer) {
  var target = port._peer;
  if (port._closed || target === null || target._closed) {
    return;
  }
  if (port._audioContext && typeof port._audioContext._wakeRealtimePump === 'function') {
    port._audioContext._wakeRealtimePump();
  }
  var data = workletCloneMessage(message, transfer);
  setTimeout(function () {
    if (port._closed || target._closed) {
      return;
    }
    var event = new MessageEvent('message', { data: data });
    try {
      target.dispatchEvent(event);
    } catch (error) {}
    var handler = target.onmessage;
    if (typeof handler === 'function') {
      try {
        handler.call(target, event);
      } catch (error) {
        workletReportHandlerError(error);
      }
    }
  }, 0);
}

function workletReportHandlerError(error) {
  // A throwing onmessage handler reports to the worklet global and does not
  // stop the processor.
}

function workletCloneBuffer(buffer, state) {
  if (state.transferred.has(buffer)) {
    return state.transferred.get(buffer);
  }
  if (state.seen.has(buffer)) {
    return state.seen.get(buffer);
  }
  var copy;
  if (typeof SharedArrayBuffer === 'function' && buffer instanceof SharedArrayBuffer) {
    return buffer;
  }
  copy = new ArrayBuffer(buffer.byteLength);
  new Uint8Array(copy).set(new Uint8Array(buffer));
  state.seen.set(buffer, copy);
  return copy;
}

function workletCloneValue(value, state) {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) {
    return value;
  }
  if (typeof value === 'function') {
    throw audioDomError('DataCloneError', 'A function cannot be cloned');
  }
  if (typeof SharedArrayBuffer === 'function' && value instanceof SharedArrayBuffer) {
    return value;
  }
  if (typeof WebAssembly === 'object' && WebAssembly !== null &&
      (value instanceof WebAssembly.Module || value instanceof WebAssembly.Memory)) {
    return value;
  }
  if (value instanceof ArrayBuffer) {
    return workletCloneBuffer(value, state);
  }
  if (ArrayBuffer.isView(value)) {
    var buffer = workletCloneBuffer(value.buffer, state);
    if (typeof DataView === 'function' && value instanceof DataView) {
      return new DataView(buffer, value.byteOffset, value.byteLength);
    }
    return new value.constructor(buffer, value.byteOffset, value.length);
  }
  if (state.seen.has(value)) {
    return state.seen.get(value);
  }
  if (Array.isArray(value)) {
    var list = [];
    state.seen.set(value, list);
    for (var index = 0; index < value.length; ++index) {
      list.push(workletCloneValue(value[index], state));
    }
    return list;
  }
  if (typeof Blob === 'function' && value instanceof Blob) {
    return value;
  }
  if (value instanceof Date) {
    return new Date(value.getTime());
  }
  if (value instanceof RegExp) {
    return new RegExp(value.source, value.flags);
  }
  var object = {};
  state.seen.set(value, object);
  var keys = Object.keys(value);
  for (var position = 0; position < keys.length; ++position) {
    object[keys[position]] = workletCloneValue(value[keys[position]], state);
  }
  return object;
}

function workletCloneMessage(message, transfer) {
  var state = {
    transferred: new Map(),
    seen: new Map(),
    detach: []
  };
  if (transfer !== undefined && transfer !== null) {
    if (typeof transfer[Symbol.iterator] !== 'function') {
      throw audioTypeError('The transfer list is not iterable');
    }
    for (var item of transfer) {
      if (item instanceof ArrayBuffer) {
        if (state.transferred.has(item)) {
          continue;
        }
        var copy = new ArrayBuffer(item.byteLength);
        new Uint8Array(copy).set(new Uint8Array(item));
        state.transferred.set(item, copy);
        state.detach.push(item);
      } else if (typeof MessagePort === 'function' && item instanceof MessagePort) {
        // A transferred port keeps its identity in this realm.
      } else {
        throw audioDomError('DataCloneError', 'The transfer list contains an unsupported value');
      }
    }
  }
  var cloned = workletCloneValue(message, state);
  for (var index = 0; index < state.detach.length; ++index) {
    var buffer = state.detach[index];
    try {
      if (typeof buffer.transfer === 'function') {
        buffer.transfer();
      } else if (typeof globalThis.structuredClone === 'function') {
        globalThis.structuredClone(buffer, { transfer: [buffer] });
      }
    } catch (error) {}
  }
  return cloned;
}

// ---------------------------------------------------------------------------
// Scope and processor registration

function workletValidateDescriptors(constructor) {
  var value;
  try {
    value = constructor.parameterDescriptors;
  } catch (error) {
    throw error;
  }
  if (value === undefined) {
    return [];
  }
  if (value === null || (typeof value !== 'object' && typeof value !== 'function') ||
      typeof value[Symbol.iterator] !== 'function') {
    throw audioTypeError('parameterDescriptors must be an iterable');
  }
  var list = [];
  var names = Object.create(null);
  for (var item of value) {
    if (item === null || typeof item !== 'object') {
      throw audioTypeError('A parameter descriptor must be an object');
    }
    var name = item.name;
    if (typeof name !== 'string' || name.length === 0) {
      throw audioTypeError('A parameter descriptor needs a non-empty name');
    }
    if (names[name] === true) {
      throw audioDomError('NotSupportedError', 'The parameter name is duplicated');
    }
    names[name] = true;
    var defaultValue = item.defaultValue === undefined ? 0 : Number(item.defaultValue);
    var minValue = item.minValue === undefined ? -MOST_POSITIVE_FLOAT : Number(item.minValue);
    var maxValue = item.maxValue === undefined ? MOST_POSITIVE_FLOAT : Number(item.maxValue);
    if (!isFinite(defaultValue) || !isFinite(minValue) || !isFinite(maxValue)) {
      throw audioDomError('InvalidStateError', 'The parameter range is not finite');
    }
    if (defaultValue < minValue || defaultValue > maxValue) {
      throw audioDomError('InvalidStateError', 'The default value is outside the parameter range');
    }
    var rate = item.automationRate === undefined ? 'a-rate' : item.automationRate;
    if (rate !== 'a-rate' && rate !== 'k-rate') {
      throw audioTypeError('The automation rate is not valid');
    }
    list.push({
      name: name,
      defaultValue: f32(defaultValue),
      minValue: f32(minValue),
      maxValue: f32(maxValue),
      automationRate: rate
    });
  }
  return list;
}

function workletRegisterProcessor(state, name, constructor) {
  if (arguments.length < 2) {
    throw audioTypeError("Failed to execute 'registerProcessor': 2 arguments required");
  }
  if (typeof name !== 'string') {
    throw audioTypeError('The processor name must be a string');
  }
  if (name.length === 0) {
    throw audioDomError('NotSupportedError', 'The processor name must not be empty');
  }
  if (typeof constructor !== 'function') {
    throw audioTypeError('The processor constructor must be a function');
  }
  try {
    Reflect.construct(function () {}, [], constructor);
  } catch (error) {
    throw audioTypeError('The processor constructor is not a constructor');
  }
  if (Object.prototype.hasOwnProperty.call(state.processors, name)) {
    throw audioDomError('NotSupportedError', 'The processor name is already registered');
  }
  var descriptors = workletValidateDescriptors(constructor);
  state.processors[name] = {
    constructor: constructor,
    descriptors: descriptors,
    filename: state.moduleUrl
  };
}

function workletReadModuleSource(url) {
  if (url.indexOf('blob:') === 0) {
    if (typeof globalThis.__zipObjectUrl !== 'function' || typeof Blob !== 'function' ||
        typeof Blob.__bytes !== 'function') {
      return undefined;
    }
    var blob = globalThis.__zipObjectUrl(url);
    if (blob === undefined || blob === null) {
      return undefined;
    }
    try {
      var bytes = new Uint8Array(Blob.__bytes(blob));
      return new TextDecoder('utf-8').decode(bytes);
    } catch (error) {
      return undefined;
    }
  }
  if (typeof globalThis.__zipAudioWorkletLoad !== 'function') {
    return undefined;
  }
  return globalThis.__zipAudioWorkletLoad(url);
}

function AudioWorklet(context) {
  this._context = context;
  this._processors = Object.create(null);
  this._modules = [];
  var shared = workletPortPair();
  shared[0]._audioContext = context;
  shared[1]._audioContext = context;
  this.port = shared[0];
  var state = {
    context: context,
    processors: this._processors,
    moduleUrl: '',
    sharedPort: shared[1]
  };
  this._state = state;
  var scope = Object.create(null);
  Object.defineProperty(scope, 'currentFrame', {
    get: function () { return context._frame; }, configurable: true
  });
  Object.defineProperty(scope, 'currentTime', {
    get: function () { return context._frame / context._sampleRate; }, configurable: true
  });
  Object.defineProperty(scope, 'sampleRate', {
    get: function () { return context._sampleRate; }, configurable: true
  });
  Object.defineProperty(scope, 'renderQuantumSize', {
    get: function () { return context._quantum; }, configurable: true
  });
  scope.AudioWorkletProcessor = AudioWorkletProcessor;
  scope.registerProcessor = function (name, constructor) {
    workletRegisterProcessor(state, name, constructor);
  };
  scope.port = state.sharedPort;
  scope.globalThis = scope;
  scope.self = scope;
  this._scope = scope;
}
AudioWorklet.prototype.addModule = function (url) {
  var audioWorklet = this;
  var state = this._state;
  var href;
  try {
    href = String(url);
  } catch (error) {
    return Promise.reject(error);
  }
  if (audioWorklet._modules.indexOf(href) !== -1) {
    return Promise.resolve();
  }
  var source;
  try {
    source = workletReadModuleSource(href);
  } catch (error) {
    return Promise.reject(error);
  }
  if (typeof source !== 'string') {
    return Promise.reject(audioDomError('InvalidStateError', 'The worklet module could not be loaded'));
  }
  return new Promise(function (resolve, reject) {
    Promise.resolve().then(function () {
      var previous = state.moduleUrl;
      state.moduleUrl = href;
      try {
        var factory = new Function(
          'scope',
          'with (scope) {\n' + source + '\n}\n//# sourceURL=' + href
        );
        factory.call(state.sharedPort, audioWorklet._scope);
      } catch (error) {
        reject(error);
        return;
      } finally {
        state.moduleUrl = previous;
      }
      audioWorklet._modules.push(href);
      resolve();
    });
  });
};
Object.defineProperty(AudioWorklet.prototype, Symbol.toStringTag, {
  value: 'AudioWorklet', configurable: true
});

function workletOptionsHaveBlob(value, seen) {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  if (seen.has(value)) {
    return false;
  }
  seen.add(value);
  if (typeof Blob === 'function' && value instanceof Blob) {
    return true;
  }
  var keys = Object.keys(value);
  for (var index = 0; index < keys.length; ++index) {
    if (workletOptionsHaveBlob(value[keys[index]], seen)) {
      return true;
    }
  }
  return false;
}

function workletCheckOptionsClone(value, isolated) {
  if (value === null || typeof value !== 'object') {
    return;
  }
  if (typeof SharedArrayBuffer === 'function' && value instanceof SharedArrayBuffer) {
    if (!isolated) {
      throw audioDomError('DataCloneError', 'A SharedArrayBuffer needs cross-origin isolation');
    }
    return;
  }
  if (typeof WebAssembly === 'object' && WebAssembly !== null &&
      value instanceof WebAssembly.Memory) {
    throw audioDomError('DataCloneError', 'A WebAssembly.Memory cannot be cloned');
  }
  var keys = Object.keys(value);
  for (var index = 0; index < keys.length; ++index) {
    workletCheckOptionsClone(value[keys[index]], isolated);
  }
}

// ---------------------------------------------------------------------------
// AudioWorkletNode

function AudioWorkletNode(context, name, options) {
  requireContext(context, 'AudioWorkletNode');
  if (typeof name !== 'string') {
    throw audioTypeError('The processor name is not a string');
  }
  var entry = context._audioWorklet._processors[name];
  if (entry === undefined) {
    throw audioDomError('InvalidStateError', 'The processor is not registered');
  }
  if (options !== undefined && options !== null && !isObject(options)) {
    throw audioTypeError("Failed to construct 'AudioWorkletNode': the provided value is not of type 'AudioWorkletNodeOptions'");
  }
  var inputs = toULong(dictMember(options, 'numberOfInputs') === undefined ? 1 : dictMember(options, 'numberOfInputs'));
  var outputs = toULong(dictMember(options, 'numberOfOutputs') === undefined ? 1 : dictMember(options, 'numberOfOutputs'));
  if (inputs === 0 && outputs === 0) {
    throw audioDomError('NotSupportedError', 'The node needs an input or an output');
  }
  var outputCounts = undefined;
  var countOption = dictMember(options, 'outputChannelCount');
  if (countOption !== undefined) {
    if (countOption === null || typeof countOption[Symbol.iterator] !== 'function') {
      throw audioTypeError('outputChannelCount must be a sequence');
    }
    outputCounts = [];
    for (var count of countOption) {
      var channels = toULong(count);
      if (channels < 1 || channels > MAX_CHANNELS) {
        throw audioDomError('NotSupportedError', 'The output channel count is out of range');
      }
      outputCounts.push(channels);
    }
    if (outputCounts.length !== outputs) {
      throw audioDomError('InvalidStateError', 'outputChannelCount must match numberOfOutputs');
    }
  }
  AudioNode.call(this, context, inputs, outputs, 2, 'max', 'speakers');
  this._interfaceName = 'AudioWorkletNode';
  this._outputChannelCounts = outputCounts;
  this._processor = null;
  this._processorDead = false;
  this._processorFilename = entry.filename;
  this._workletActive = true;
  var pair = workletPortPair();
  pair[0]._audioContext = context;
  pair[1]._audioContext = context;
  this._port = pair[0];
  var workletPort = pair[1];
  var descriptors = entry.descriptors;
  var entries = [];
  for (var index = 0; index < descriptors.length; ++index) {
    var descriptor = descriptors[index];
    var param = new AudioParam(this, descriptor.name, descriptor.defaultValue,
        descriptor.minValue, descriptor.maxValue, descriptor.automationRate, false);
    if (dictMember(options, 'parameterData') !== undefined &&
        dictMember(options, 'parameterData') !== null &&
        descriptor.name in options.parameterData) {
      var initial = options.parameterData[descriptor.name];
      if (initial !== undefined) {
        param._intrinsic = f32(Number(initial));
      }
    }
    entries.push([descriptor.name, param]);
  }
  this._parameterMap = new AudioParamMap(entries);
  applyNodeOptions(this, options);
  var processorOptions = Object.create(null);
  processorOptions.numberOfInputs = inputs;
  processorOptions.numberOfOutputs = outputs;
  if (outputCounts !== undefined) {
    processorOptions.outputChannelCount = outputCounts.slice();
  }
  if (hasMember(options, 'channelCount')) {
    processorOptions.channelCount = this._channelCount;
  }
  if (hasMember(options, 'channelCountMode')) {
    processorOptions.channelCountMode = this._channelCountMode;
  }
  if (hasMember(options, 'channelInterpretation')) {
    processorOptions.channelInterpretation = this._channelInterpretation;
  }
  if (hasMember(options, 'parameterData')) {
    processorOptions.parameterData = options.parameterData;
  }
  var rawProcessorOptions = dictMember(options, 'processorOptions');
  var isolated = globalThis.crossOriginIsolated === true;
  if (rawProcessorOptions !== undefined && rawProcessorOptions !== null) {
    workletCheckOptionsClone(rawProcessorOptions, isolated);
  }
  if (rawProcessorOptions !== undefined) {
    processorOptions.processorOptions = rawProcessorOptions;
  }
  var node = this;
  if (workletOptionsHaveBlob(rawProcessorOptions, new Set())) {
    node._processorDead = true;
    var blobError = audioDomError('DataCloneError', 'The processorOptions could not be cloned');
    setTimeout(function () {
      workletReportProcessorError(node, blobError, entry.filename);
    }, 0);
    return;
  }
  var construction = { port: workletPort, used: false };
  var previous = __workletConstruction;
  __workletConstruction = construction;
  try {
    this._processor = new entry.constructor(processorOptions);
  } catch (error) {
    this._processorDead = true;
    var filename = entry.filename;
    setTimeout(function () {
      workletReportProcessorError(node, error, filename);
    }, 0);
  } finally {
    __workletConstruction = previous;
  }
  if (typeof context._wakeRealtimePump === 'function') {
    context._wakeRealtimePump();
  }
}
AudioWorkletNode.prototype = Object.create(AudioNode.prototype);
AudioWorkletNode.prototype.constructor = AudioWorkletNode;
installEventHandlerAttribute(AudioWorkletNode.prototype, 'onprocessorerror', 'processorerror');
Object.defineProperty(AudioWorkletNode.prototype, 'parameters', {
  get: function () { return this._parameterMap; }, configurable: true
});
Object.defineProperty(AudioWorkletNode.prototype, 'port', {
  get: function () { return this._port; }, configurable: true
});
Object.defineProperty(AudioWorkletNode.prototype, Symbol.toStringTag, {
  value: 'AudioWorkletNode', configurable: true
});

function workletErrorDetails(error, filename) {
  var message = '';
  try {
    if (error !== null && error !== undefined && error.message !== undefined) {
      message = String(error.message);
    } else {
      message = String(error);
    }
  } catch (ignored) {
    message = '';
  }
  if (message === '') {
    message = 'The audio worklet processor threw an exception.';
  }
  var line = 1;
  var column = 1;
  try {
    if (error !== null && typeof error === 'object' && typeof error.stack === 'string') {
      var match = /:(\d+):(\d+)\)?\s*$/m.exec(error.stack);
      if (match !== null) {
        line = Number(match[1]);
        column = Number(match[2]);
      } else {
        var lines = error.stack.split('\n');
        for (var index = 0; index < lines.length; ++index) {
          var found = /:(\d+):(\d+)/.exec(lines[index]);
          if (found !== null) {
            line = Number(found[1]);
            column = Number(found[2]);
          }
        }
      }
    }
  } catch (ignored) {}
  if (!(line > 0)) line = 1;
  if (!(column > 0)) column = 1;
  return {
    message: message,
    filename: filename || '',
    lineno: line,
    colno: column
  };
}

function workletReportProcessorError(node, error, filename) {
  var info = workletErrorDetails(error, filename);
  var event;
  try {
    event = new ErrorEvent('processorerror', {
      message: info.message,
      filename: info.filename,
      lineno: info.lineno,
      colno: info.colno,
      error: error instanceof Error ? error : null
    });
  } catch (ignored) {
    event = new Event('processorerror');
  }
  try {
    node.dispatchEvent(event);
  } catch (ignored) {}
}

function workletSilence(outputs) {
  for (var index = 0; index < outputs.length; ++index) {
    for (var channel = 0; channel < outputs[index].length; ++channel) {
      outputs[index][channel].fill(0);
    }
  }
}

function workletHasSignal(inputs) {
  for (var slot = 0; slot < inputs.length; ++slot) {
    var input = inputs[slot];
    if (input === null) continue;
    for (var channel = 0; channel < input.length; ++channel) {
      var data = input[channel];
      for (var frame = 0; frame < data.length; ++frame) {
        if (data[frame] !== 0) return true;
      }
    }
  }
  return false;
}

function workletParameterValues(node, count) {
  var parameters = {};
  var params = node._params;
  for (var index = 0; index < params.length; ++index) {
    var param = params[index];
    var values;
    if (param._rate === 'k-rate') {
      var block = param._blockValue === undefined ? param.valueAt(node._context._renderTime) : param._blockValue;
      values = new Float32Array([param._clamp(f32(block))]);
    } else if (param._samples !== null && param._samples !== undefined) {
      var samples = param._samples;
      var constant = true;
      for (var frame = 1; frame < count; ++frame) {
        if (samples[frame] !== samples[0]) {
          constant = false;
          break;
        }
      }
      values = constant ? new Float32Array([samples[0]]) : new Float32Array(samples);
    } else {
      var fallback = param.valueAt(node._context._renderTime);
      values = new Float32Array([param._clamp(f32(fallback))]);
    }
    parameters[param._name] = values;
  }
  return parameters;
}

AudioWorkletNode.prototype._process = function (inputs, outputs, start, count) {
  if (this._processorDead || this._processor === null) {
    workletSilence(outputs);
    return;
  }
  var activeInput = workletHasSignal(inputs);
  if (!this._workletActive && !activeInput) {
    workletSilence(outputs);
    return;
  }
  var inputList = [];
  for (var index = 0; index < this._numberOfInputs; ++index) {
    var input = index < inputs.length ? inputs[index] : null;
    if (input === null || input === undefined) {
      inputList.push(Object.freeze([]));
      continue;
    }
    var channels = [];
    for (var channel = 0; channel < input.length; ++channel) {
      channels.push(new Float32Array(input[channel]));
    }
    inputList.push(Object.freeze(channels));
  }
  Object.freeze(inputList);
  var outputList = [];
  for (var bus = 0; bus < outputs.length; ++bus) {
    var outChannels = [];
    for (var outChannel = 0; outChannel < outputs[bus].length; ++outChannel) {
      outChannels.push(outputs[bus][outChannel]);
    }
    outputList.push(Object.freeze(outChannels));
  }
  Object.freeze(outputList);
  var parameters;
  try {
    parameters = workletParameterValues(this, count);
  } catch (error) {
    this._processorDead = true;
    workletSilence(outputs);
    workletReportProcessorError(this, error, this._processorFilename || '');
    return;
  }
  var keep;
  try {
    var method = this._processor.process;
    if (typeof method !== 'function') {
      throw audioTypeError('The processor has no callable process method');
    }
    keep = Boolean(method.call(this._processor, inputList, outputList, parameters));
  } catch (error) {
    this._processorDead = true;
    workletSilence(outputs);
    workletReportProcessorError(this, error, this._processorFilename || '');
    return;
  }
  this._workletActive = keep;
};

globalThis.AudioParamMap = AudioParamMap;
if (!('crossOriginIsolated' in globalThis)) {
  try {
    Object.defineProperty(globalThis, 'crossOriginIsolated', {
      value: false, writable: true, configurable: true
    });
  } catch (ignored) {}
}
