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

function AudioParamMap(entries, token) {
  if (token !== __audioInternal) {
    throw audioTypeError("Illegal constructor");
  }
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
    if (target._closed) {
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

function Worklet() {
  throw audioTypeError("Illegal constructor");
}
Worklet.prototype = Object.create(Object.prototype);
Worklet.prototype.constructor = Worklet;

function AudioWorklet(context, token) {
  if (token !== __audioInternal) {
    throw audioTypeError("Illegal constructor");
  }
  this._context = context;
  this._processors = Object.create(null);
  this._modules = [];
  var shared = workletPortPair();
  shared[0]._audioContext = context;
  shared[1]._audioContext = context;
  this._port = shared[0];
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
  scope.postMessage = function () {};
  scope.globalThis = scope;
  scope.self = scope;
  this._scope = scope;
}
AudioWorklet.prototype = Object.create(Worklet.prototype);
AudioWorklet.prototype.constructor = AudioWorklet;
Object.defineProperty(AudioWorklet.prototype, 'port', {
  get: function () { return this._port; }, configurable: true
});
function workletCheckModuleImports(source, base, doc) {
  if (typeof source !== 'string' ||
      typeof globalThis.__zipCSPAllowFetch !== 'function') {
    return true;
  }
  var pattern = /import\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]\s*(?:with\s*\{([^}]*)\})?/g;
  var match;
  while ((match = pattern.exec(source)) !== null) {
    var attributes = match[2] || '';
    var typeMatch = /type\s*:\s*['"]([^'"]+)['"]/.exec(attributes);
    var kind = typeMatch ? typeMatch[1].toLowerCase() : 'javascript';
    var target;
    try {
      target = new URL(match[1], base).href;
    } catch (error) {
      continue;
    }
    if (typeof globalThis.__zipMixedContentURL === 'function' &&
        globalThis.__zipMixedContentURL(target, 'script', doc) === null) {
      return false;
    }
    if (kind !== 'json' && kind !== 'text' && kind !== 'css') continue;
    var directive = kind === 'css' ? 'style-src-elem' : 'connect-src';
    if (doc && typeof globalThis.__zipCSPAllowFetch === 'function' &&
        globalThis.__zipCSPAllowFetch(doc, directive, target, {}) === false) {
      return false;
    }
  }
  return true;
}

Worklet.prototype.addModule = function (url) {
  var audioWorklet = this;
  var state = this._state;
  var doc = typeof document === 'undefined' ? null : document;
  var base = doc && (doc.URL || doc.baseURI) ||
    (typeof location === 'object' && location && location.href) || '';
  var href;
  try {
    href = new URL(String(url), base).href;
  } catch (error) {
    try {
      href = new URL(String(url)).href;
    } catch (fallbackError) {
      return Promise.reject(error);
    }
  }
  if (audioWorklet._modules.indexOf(href) !== -1) {
    return Promise.resolve();
  }
  if (typeof globalThis.__zipMixedContentURL === 'function' &&
      globalThis.__zipMixedContentURL(href, 'script', doc) === null) {
    return Promise.reject(audioDomError('AbortError', 'The worklet module could not be loaded'));
  }
  if (doc && typeof globalThis.__zipCSPAllowFetch === 'function' &&
      globalThis.__zipCSPAllowFetch(doc, 'script-src', href, {}) === false) {
    return Promise.reject(audioDomError('InvalidStateError', 'The worklet module could not be loaded'));
  }
  var evaluate = function (source) {
    if (!workletCheckModuleImports(source, href, doc)) {
      return Promise.reject(audioDomError('AbortError', 'The worklet module could not be loaded'));
    }
    return new Promise(function (resolve, reject) {
      Promise.resolve().then(function () {
        var previous = state.moduleUrl;
        state.moduleUrl = href;
        try {
          var moduleSource = String(source).replace(
            /(^|[;\n])\s*export\s+(?=(?:const|let|var|function|class|async\s+function)\b)/g,
            '$1');
          var code = '(function(scope){with (scope) {\n' + moduleSource +
            '\n}\n//# sourceURL=' + href + '\n})';
          var factory = typeof globalThis.__zipEvalTrusted === 'function'
            ? globalThis.__zipEvalTrusted(code)
            : new Function('scope', 'with (scope) {\n' + moduleSource +
                '\n}\n//# sourceURL=' + href);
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
  if (href.indexOf('data:') === 0) {
    var comma = href.indexOf(',');
    var text = null;
    if (comma >= 0) {
      try {
        var meta = href.slice(5, comma);
        var body = href.slice(comma + 1);
        text = meta.indexOf(';base64') >= 0 ? atob(body) : decodeURIComponent(body);
      } catch (error) { text = null; }
    }
    if (text === null) {
      return Promise.reject(audioDomError('InvalidStateError', 'The worklet module could not be loaded'));
    }
    var match = /import\s+['"]([^'"]+)['"]/.exec(text);
    if (!match) return Promise.resolve();
    var target;
    try {
      target = new URL(match[1], base).href;
    } catch (error) {
      return Promise.reject(audioDomError('InvalidStateError', 'The worklet module could not be loaded'));
    }
    if (typeof globalThis.__zipMixedContentURL === 'function' &&
        globalThis.__zipMixedContentURL(target, 'script', doc) === null) {
      return Promise.reject(audioDomError('AbortError', 'The worklet module could not be loaded'));
    }
    if (doc && typeof globalThis.__zipCSPAllowFetch === 'function' &&
        globalThis.__zipCSPAllowFetch(doc, 'script-src', target, {}) === false) {
      return Promise.reject(audioDomError('InvalidStateError', 'The worklet module could not be loaded'));
    }
    if (typeof globalThis.__zipFetchScript === 'function') {
      var dataCheck = function (next) {
        if (doc && typeof globalThis.__zipCSPAllowFetch === 'function' &&
            globalThis.__zipCSPAllowFetch(doc, 'script-src', next, {}) === false) {
          return false;
        }
        return true;
      };
      return globalThis.__zipFetchScript(target, {
        method: 'GET', mode: 'no-cors', credentials: 'same-origin'
      }, dataCheck).then(function (response) {
        if (!response || response.ok === false) {
          throw audioDomError('InvalidStateError', 'The worklet module could not be loaded');
        }
        return undefined;
      }, function () {
        throw audioDomError('InvalidStateError', 'The worklet module could not be loaded');
      });
    }
    return Promise.resolve();
  }
  if (href.indexOf('blob:') === 0 || typeof globalThis.__zipFetchScript !== 'function') {
    var source;
    try {
      source = workletReadModuleSource(href);
    } catch (error) {
      return Promise.reject(error);
    }
    if (typeof source !== 'string') {
      return Promise.reject(audioDomError('InvalidStateError', 'The worklet module could not be loaded'));
    }
    return evaluate(source);
  }
  var check = function (next) {
    if (doc && typeof globalThis.__zipCSPAllowFetch === 'function' &&
        globalThis.__zipCSPAllowFetch(doc, 'script-src', next, {}) === false) {
      return false;
    }
    return true;
  };
  return globalThis.__zipFetchScript(href, {
    method: 'GET', mode: 'no-cors', credentials: 'same-origin'
  }, check).then(function (response) {
    if (!response || response.ok === false) {
      throw audioDomError('InvalidStateError', 'The worklet module could not be loaded');
    }
    return response.text();
  }, function () {
    throw audioDomError('InvalidStateError', 'The worklet module could not be loaded');
  }).then(function (source) {
    return evaluate(source);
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
    var param = audioNewParam(this, descriptor.name, descriptor.defaultValue,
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
  this._parameterMap = new AudioParamMap(entries, __audioInternal);
  applyNodeOptions(this, options);
  var processorOptions = {};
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
globalThis.Worklet = Worklet;

// ---------------------------------------------------------------------------
// WebIDL conformance pass
//
// The audio classes are hand-written plain constructors, so their interface
// objects, prototypes and members need the exact property attributes and brand
// checks WebIDL requires. Normalising them here keeps the rendering code free
// of boilerplate and gives idlharness the shapes it checks.

function __idlSetNameLength(fn, name, length) {
  Object.defineProperty(fn, 'name', { value: name, configurable: true });
  Object.defineProperty(fn, 'length', { value: length, configurable: true });
  return fn;
}

function __idlInterface(ctor, parent, length) {
  Object.defineProperty(ctor, 'length', { value: length, writable: false, enumerable: false, configurable: true });
  if (parent !== null && parent !== undefined) {
    Object.setPrototypeOf(ctor, parent);
    if (Object.getPrototypeOf(ctor.prototype) !== parent.prototype) {
      Object.setPrototypeOf(ctor.prototype, parent.prototype);
    }
  }
  var descriptor = Object.getOwnPropertyDescriptor(ctor, 'prototype');
  if (descriptor !== undefined && descriptor.writable) {
    Object.defineProperty(ctor, 'prototype', { writable: false });
  }
  Object.defineProperty(ctor.prototype, 'constructor', {
    value: ctor, writable: true, enumerable: false, configurable: true
  });
  Object.defineProperty(ctor.prototype, '__zipAudioBrand_' + ctor.name, {
    value: true, writable: false, enumerable: false, configurable: true
  });
  Object.defineProperty(ctor.prototype, '__zipAudioPrototype', {
    value: true, writable: false, enumerable: false, configurable: true
  });
  var globalDescriptor = Object.getOwnPropertyDescriptor(globalThis, ctor.name);
  if (globalDescriptor !== undefined) {
    Object.defineProperty(globalThis, ctor.name, {
      value: ctor, writable: true, enumerable: false, configurable: true
    });
  }
}

function __idlBrandMatches(ctor, value) {
  if (value === null || value === undefined) return false;
  if (typeof value !== 'object' && typeof value !== 'function') return false;
  if (Object.prototype.hasOwnProperty.call(value, '__zipAudioPrototype')) {
    return false;
  }
  if (value instanceof ctor) return true;
  try {
    return value['__zipAudioBrand_' + ctor.name] === true;
  } catch (ignored) {
    return false;
  }
}

function __idlAttribute(ctor, name, writable) {
  var proto = ctor.prototype;
  var descriptor = Object.getOwnPropertyDescriptor(proto, name);
  if (descriptor === undefined || typeof descriptor.get !== 'function') {
    throw new Error('Missing WebIDL attribute ' + ctor.name + '.' + name);
  }
  var getImpl = descriptor.get;
  var setImpl = descriptor.set;
  var get = function () {
    if (!__idlBrandMatches(ctor, this)) {
      throw new TypeError('Illegal invocation');
    }
    return getImpl.call(this);
  };
  __idlSetNameLength(get, 'get ' + name, 0);
  var next = { get: get, set: undefined, enumerable: true, configurable: true };
  if (writable) {
    if (typeof setImpl !== 'function') {
      throw new Error('Missing WebIDL setter ' + ctor.name + '.' + name);
    }
    var set = function (value) {
      if (!__idlBrandMatches(ctor, this)) {
        throw new TypeError('Illegal invocation');
      }
      return setImpl.call(this, value);
    };
    __idlSetNameLength(set, 'set ' + name, 1);
    next.set = set;
  }
  Object.defineProperty(proto, name, next);
}

function __idlOperation(ctor, name, required, returnsPromise) {
  var proto = ctor.prototype;
  var descriptor = Object.getOwnPropertyDescriptor(proto, name);
  if (descriptor === undefined || typeof descriptor.value !== 'function') {
    throw new Error('Missing WebIDL operation ' + ctor.name + '.' + name);
  }
  var impl = descriptor.value;
  var wrapper = function () {
    if (!__idlBrandMatches(ctor, this)) {
      if (returnsPromise) {
        return Promise.reject(new TypeError('Illegal invocation'));
      }
      throw new TypeError('Illegal invocation');
    }
    if (arguments.length < required) {
      var error = new TypeError("Failed to execute '" + name + "': " + required +
        (required === 1 ? ' argument' : ' arguments') + ' required, but only ' +
        arguments.length + ' present');
      if (returnsPromise) {
        return Promise.reject(error);
      }
      throw error;
    }
    return impl.apply(this, arguments);
  };
  __idlSetNameLength(wrapper, name, required);
  Object.defineProperty(proto, name, {
    value: wrapper, writable: true, enumerable: true, configurable: true
  });
}

function __idlDefineInterface(ctor, parent, length, attributes, operations) {
  __idlInterface(ctor, parent, length);
  for (var attributeIndex = 0; attributeIndex < attributes.length; ++attributeIndex) {
    var attribute = attributes[attributeIndex];
    if (typeof attribute === 'string') {
      __idlAttribute(ctor, attribute, false);
    } else {
      __idlAttribute(ctor, attribute[0], attribute[1] === true);
    }
  }
  for (var operationIndex = 0; operationIndex < operations.length; ++operationIndex) {
    var operation = operations[operationIndex];
    __idlOperation(ctor, operation[0], operation[1], operation[2] === true);
  }
}

function __zipConformAudioIDL() {
  var RW = true;
  var RO = false;
  __idlDefineInterface(BaseAudioContext, EventTarget, 0, [
    'destination', 'sampleRate', 'currentTime', 'listener', 'state',
    'renderQuantumSize', 'audioWorklet', ['onstatechange', RW]
  ], [
    ['createAnalyser', 0], ['createBiquadFilter', 0], ['createBuffer', 3],
    ['createBufferSource', 0], ['createChannelMerger', 0], ['createChannelSplitter', 0],
    ['createConstantSource', 0], ['createConvolver', 0], ['createDelay', 0],
    ['createDynamicsCompressor', 0], ['createGain', 0], ['createIIRFilter', 2],
    ['createOscillator', 0], ['createPanner', 0], ['createPeriodicWave', 2],
    ['createScriptProcessor', 0], ['createStereoPanner', 0], ['createWaveShaper', 0],
    ['decodeAudioData', 1, true]
  ]);
  __idlDefineInterface(AudioContext, BaseAudioContext, 0, [
    'baseLatency', 'outputLatency', 'sinkId', ['onsinkchange', RW],
    ['onerror', RW], 'playbackStats'
  ], [
    ['getOutputTimestamp', 0], ['resume', 0, true], ['suspend', 0, true], ['close', 0, true],
    ['setSinkId', 1, true], ['createMediaElementSource', 1], ['createMediaStreamSource', 1],
    ['createMediaStreamTrackSource', 1], ['createMediaStreamDestination', 0]
  ]);
  __idlDefineInterface(AudioSinkInfo, null, 0, ['type'], []);
  __idlDefineInterface(OfflineAudioContext, BaseAudioContext, 1, [
    'length', ['oncomplete', RW]
  ], [
    ['startRendering', 0, true], ['resume', 0, true], ['suspend', 1, true], ['close', 0, true]
  ]);
  __idlDefineInterface(OfflineAudioCompletionEvent, Event, 2, ['renderedBuffer'], []);
  __idlDefineInterface(AudioBuffer, null, 1, [
    'sampleRate', 'length', 'duration', 'numberOfChannels'
  ], [
    ['getChannelData', 1], ['copyFromChannel', 2], ['copyToChannel', 2]
  ]);
  __idlDefineInterface(AudioNode, EventTarget, 0, [
    'context', 'numberOfInputs', 'numberOfOutputs',
    ['channelCount', RW], ['channelCountMode', RW], ['channelInterpretation', RW]
  ], [
    ['connect', 1], ['disconnect', 0]
  ]);
  __idlDefineInterface(AudioParam, null, 0, [
    ['value', RW], ['automationRate', RW], 'defaultValue', 'minValue', 'maxValue'
  ], [
    ['setValueAtTime', 2], ['linearRampToValueAtTime', 2],
    ['exponentialRampToValueAtTime', 2], ['setTargetAtTime', 3],
    ['setValueCurveAtTime', 3], ['cancelScheduledValues', 1],
    ['cancelAndHoldAtTime', 1]
  ]);
  __idlDefineInterface(AudioScheduledSourceNode, AudioNode, 0, [
    ['onended', RW]
  ], [
    ['start', 0], ['stop', 0]
  ]);
  __idlDefineInterface(AnalyserNode, AudioNode, 1, [
    ['fftSize', RW], 'frequencyBinCount', ['minDecibels', RW],
    ['maxDecibels', RW], ['smoothingTimeConstant', RW]
  ], [
    ['getFloatFrequencyData', 1], ['getByteFrequencyData', 1],
    ['getFloatTimeDomainData', 1], ['getByteTimeDomainData', 1]
  ]);
  __idlDefineInterface(AudioBufferSourceNode, AudioScheduledSourceNode, 1, [
    ['buffer', RW], 'playbackRate', 'detune', ['loop', RW],
    ['loopStart', RW], ['loopEnd', RW]
  ], [
    ['start', 0]
  ]);
  __idlDefineInterface(AudioDestinationNode, AudioNode, 0, ['maxChannelCount'], []);
  __idlDefineInterface(AudioListener, null, 0, [
    'positionX', 'positionY', 'positionZ', 'forwardX', 'forwardY', 'forwardZ',
    'upX', 'upY', 'upZ'
  ], [
    ['setPosition', 3], ['setOrientation', 6]
  ]);
  __idlDefineInterface(AudioProcessingEvent, Event, 2, [
    'playbackTime', 'inputBuffer', 'outputBuffer'
  ], []);
  __idlDefineInterface(BiquadFilterNode, AudioNode, 1, [
    ['type', RW], 'frequency', 'detune', 'Q', 'gain'
  ], [
    ['getFrequencyResponse', 3]
  ]);
  __idlDefineInterface(ChannelMergerNode, AudioNode, 1, [], []);
  __idlDefineInterface(ChannelSplitterNode, AudioNode, 1, [], []);
  __idlDefineInterface(ConstantSourceNode, AudioScheduledSourceNode, 1, ['offset'], []);
  __idlDefineInterface(ConvolverNode, AudioNode, 1, [
    ['buffer', RW], ['normalize', RW]
  ], []);
  __idlDefineInterface(DelayNode, AudioNode, 1, ['delayTime'], []);
  __idlDefineInterface(DynamicsCompressorNode, AudioNode, 1, [
    'threshold', 'knee', 'ratio', 'reduction', 'attack', 'release', 'makeupGain'
  ], []);
  __idlDefineInterface(GainNode, AudioNode, 1, ['gain'], []);
  __idlDefineInterface(IIRFilterNode, AudioNode, 2, [], [
    ['getFrequencyResponse', 3]
  ]);
  __idlDefineInterface(MediaElementAudioSourceNode, AudioNode, 2, ['mediaElement'], []);
  __idlDefineInterface(MediaStreamAudioDestinationNode, AudioNode, 1, ['stream'], []);
  __idlDefineInterface(MediaStreamAudioSourceNode, AudioNode, 2, ['mediaStream'], []);
  __idlDefineInterface(MediaStreamTrackAudioSourceNode, AudioNode, 2, [], []);
  __idlDefineInterface(OscillatorNode, AudioScheduledSourceNode, 1, [
    ['type', RW], 'frequency', 'detune'
  ], [
    ['setPeriodicWave', 1]
  ]);
  __idlDefineInterface(PannerNode, AudioNode, 1, [
    ['panningModel', RW], 'positionX', 'positionY', 'positionZ',
    'orientationX', 'orientationY', 'orientationZ', ['distanceModel', RW],
    ['refDistance', RW], ['maxDistance', RW], ['rolloffFactor', RW],
    ['coneInnerAngle', RW], ['coneOuterAngle', RW], ['coneOuterGain', RW]
  ], [
    ['setPosition', 3], ['setOrientation', 3]
  ]);
  __idlDefineInterface(PeriodicWave, null, 1, [], []);
  __idlDefineInterface(ScriptProcessorNode, AudioNode, 0, [
    ['onaudioprocess', RW], 'bufferSize'
  ], []);
  __idlDefineInterface(StereoPannerNode, AudioNode, 1, ['pan'], []);
  __idlDefineInterface(WaveShaperNode, AudioNode, 1, [
    ['curve', RW], ['oversample', RW]
  ], []);
  __idlDefineInterface(Worklet, null, 0, [], [['addModule', 1, true]]);
  __idlDefineInterface(AudioWorklet, Worklet, 0, ['port'], []);
  __idlDefineInterface(AudioParamMap, null, 0, ['size'], [
    ['get', 1], ['has', 1], ['keys', 0], ['values', 0], ['entries', 0],
    ['forEach', 1]
  ]);
  Object.defineProperty(AudioParamMap.prototype, Symbol.iterator, {
    value: AudioParamMap.prototype.entries,
    writable: true, enumerable: false, configurable: true
  });
  __idlDefineInterface(AudioWorkletNode, AudioNode, 2, [
    'parameters', 'port', ['onprocessorerror', RW]
  ], []);
  __idlDefineInterface(AudioPlaybackStats, null, 0, [
    'underrunDuration', 'underrunEvents', 'totalDuration',
    'averageLatency', 'minimumLatency', 'maximumLatency'
  ], [
    ['resetLatency', 0], ['toJSON', 0]
  ]);
}

__zipConformAudioIDL();
if (!('crossOriginIsolated' in globalThis)) {
  try {
    Object.defineProperty(globalThis, 'crossOriginIsolated', {
      value: false, writable: true, configurable: true
    });
  } catch (ignored) {}
}
