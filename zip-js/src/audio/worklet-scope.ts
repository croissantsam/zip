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

interface WorkletFetchPromise<T> {
  then<U>(onFulfilled: (value: T) => U, onRejected?: () => unknown): WorkletFetchPromise<U>;
}
interface WorkletFetchResponse {
  ok?: boolean;
  text(): string;
}
function workletReadModuleSource(url) {
  if (url.indexOf('blob:') === 0) {
    if (typeof globalThis.__zipObjectUrl !== 'function' || typeof Blob !== 'function' ||
        typeof (Blob as unknown as { __bytes?: unknown }).__bytes !== 'function') {
      return undefined;
    }
    var blob = globalThis.__zipObjectUrl(url);
    if (blob === undefined || blob === null) {
      return undefined;
    }
    try {
      var bytes = new Uint8Array((Blob as unknown as { __bytes: (b: unknown) => ArrayBufferLike }).__bytes(blob));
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
    return new Promise<void>(function (resolve, reject) {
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
          (factory as unknown as { call: (thisArg: unknown, ...args: unknown[]) => unknown }).call(state.sharedPort, audioWorklet._scope);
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
      return (globalThis.__zipFetchScript(target, {
        method: 'GET', mode: 'no-cors', credentials: 'same-origin'
      }, dataCheck) as unknown as WorkletFetchPromise<WorkletFetchResponse>).then(function (response) {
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
  return (globalThis.__zipFetchScript(href, {
    method: 'GET', mode: 'no-cors', credentials: 'same-origin'
  }, check) as unknown as WorkletFetchPromise<WorkletFetchResponse>).then(function (response) {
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

