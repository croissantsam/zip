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

