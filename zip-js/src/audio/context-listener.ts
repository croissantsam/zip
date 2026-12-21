interface AudioListenerLike {
  _context: BaseAudioContext;
  _params: AudioParam[];
  _positionX: AudioParam;
  _positionY: AudioParam;
  _positionZ: AudioParam;
  _forwardX: AudioParam;
  _forwardY: AudioParam;
  _forwardZ: AudioParam;
  _upX: AudioParam;
  _upY: AudioParam;
  _upZ: AudioParam;
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------
// The listener

function AudioListener(this: AudioListenerLike, context: BaseAudioContext, token: unknown) {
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
    get: function (this: AudioListenerLike) { return this[key]; }, configurable: true, enumerable: true
  });
});
AudioListener.prototype.constructor = AudioListener;
AudioListener.prototype.setPosition = function (this: AudioListenerLike, x: unknown, y: unknown, z: unknown) {
  var px = toFloat(x, 'The position is not a valid float');
  var py = toFloat(y, 'The position is not a valid float');
  var pz = toFloat(z, 'The position is not a valid float');
  this._positionX.value = px;
  this._positionY.value = py;
  this._positionZ.value = pz;
};
AudioListener.prototype.setOrientation = function (this: AudioListenerLike, x: unknown, y: unknown, z: unknown, xUp: unknown, yUp: unknown, zUp: unknown) {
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
  get: function (this: { _type?: unknown }) { return this._type; }, configurable: true
});
Object.defineProperty(AudioSinkInfo.prototype, Symbol.toStringTag, {
  value: 'AudioSinkInfo', configurable: true
});
function createAudioSinkInfo(type: unknown): { _type?: unknown } {
  var info = Object.create(AudioSinkInfo.prototype);
  Object.defineProperty(info, '_type', { value: type, writable: true, configurable: true });
  return info;
}

