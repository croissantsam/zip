// ---------------------------------------------------------------------------
// Convolver

interface ConvolverKernel {
  length: number;
  uniform: boolean;
  uniformValue: number;
  taps: number[];
  nonzero: number;
}
interface ConvolverImpulse {
  channels: ConvolverKernel[];
  length: number;
}
interface ConvolverState extends AudioNode {
  _normalize: boolean;
  _rawChannels: Float32Array[] | null;
  _impulse: ConvolverImpulse | null;
  _history: Float32Array[];
  _historyPosition: number;
  _uniformSums: Record<string, number>;
  _tailRemaining: number;
  _lastInputChannels: number;
  _buffer: { numberOfChannels: number } | null;
  buffer: unknown;
  normalize: boolean;
  _rebuildImpulse(): void;
}
interface CompressorState extends AudioNode {
  _reduction: number;
  _envelope: number;
  threshold: AudioParam;
  knee: AudioParam;
  ratio: AudioParam;
  attack: AudioParam;
  release: AudioParam;
  makeupGain: AudioParam;
  '__param_threshold': AudioParam;
  '__param_knee': AudioParam;
  '__param_ratio': AudioParam;
  '__param_attack': AudioParam;
  '__param_release': AudioParam;
  '__param_makeupGain': AudioParam;
}
interface ListenerParams {
  _positionX: AudioParam;
  _positionY: AudioParam;
  _positionZ: AudioParam;
  _forwardX: AudioParam;
  _forwardY: AudioParam;
  _forwardZ: AudioParam;
  _upX: AudioParam;
  _upY: AudioParam;
  _upZ: AudioParam;
}
interface PannerState extends AudioNode {
  _panningModel: string;
  _distanceModel: string;
  _refDistance: number;
  _maxDistance: number;
  _rolloff: number;
  _coneInner: number;
  _coneOuter: number;
  _coneOuterGain: number;
  positionX: AudioParam;
  positionY: AudioParam;
  positionZ: AudioParam;
  orientationX: AudioParam;
  orientationY: AudioParam;
  orientationZ: AudioParam;
  panningModel: string;
  distanceModel: string;
  refDistance: number;
  maxDistance: number;
  rolloffFactor: number;
  coneInnerAngle: number;
  coneOuterAngle: number;
  coneOuterGain: number;
  '__param_positionX': AudioParam;
  '__param_positionY': AudioParam;
  '__param_positionZ': AudioParam;
  '__param_orientationX': AudioParam;
  '__param_orientationY': AudioParam;
  '__param_orientationZ': AudioParam;
  _distanceGain(distance: number): number;
  _coneGain(listenerX: number, listenerY: number, listenerZ: number, x: number, y: number, z: number, index: number, rate: number): number;
}
interface EffectParamSource { input: number; kernel: number }
interface AudioBufferLike {
  numberOfChannels: number;
  sampleRate: number;
  length: number;
  getChannelData(channel: number): Float32Array;
}

function ConvolverNode(this: ConvolverState, context: BaseAudioContext, options?: Record<string, unknown>) {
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
  if (options !== undefined && isObject(options) && hasMember(options, 'buffer') && (options as { buffer?: unknown }).buffer !== undefined) {
    this.buffer = (options as { buffer?: unknown }).buffer;
  }
}
ConvolverNode.prototype = Object.create(AudioNode.prototype);
ConvolverNode.prototype.constructor = ConvolverNode;
ConvolverNode.prototype._rebuildImpulse = function (this: ConvolverState) {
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
      var samples = channels[channel]!;
      for (var index = 0; index < samples.length; ++index) {
        energy += samples[index]! * samples[index]!;
      }
    }
    scale = energy > 0 ? 1 / Math.sqrt(energy) : 1;
  }
  var length = 0;
  var prepared: Float32Array[] = [];
  for (var channel = 0; channel < channels.length; ++channel) {
    var source = channels[channel]!;
    if (source.length > length) {
      length = source.length;
    }
    var scaled = new Float32Array(source.length);
    for (var index = 0; index < source.length; ++index) {
      scaled[index] = f32(source[index]! * scale);
    }
    prepared.push(scaled);
  }
  var kernels: ConvolverKernel[] = [];
  for (var channel = 0; channel < prepared.length; ++channel) {
    var kernel = prepared[channel]!;
    var uniform = kernel.length > 0;
    var uniformValue = kernel.length > 0 ? kernel[0]! : 0;
    var taps: number[] = [];
    var nonzero = 0;
    for (var tap = 0; tap < kernel.length; ++tap) {
      if (uniform && kernel[tap] !== uniformValue) {
        uniform = false;
      }
      if (kernel[tap] !== 0) {
        nonzero++;
        taps.push(tap, kernel[tap]!);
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
  get: function (this: ConvolverState) { return this._buffer; },
  set: function (this: ConvolverState, value: unknown) {
    if (value !== null && !(value instanceof AudioBuffer)) {
      throw audioTypeError('The buffer is not an AudioBuffer');
    }
    if (value !== null) {
      if ((value as AudioBufferLike).numberOfChannels !== 1 && (value as AudioBufferLike).numberOfChannels !== 2 &&
          (value as AudioBufferLike).numberOfChannels !== 4) {
        throw audioDomError('NotSupportedError', 'The buffer has an unsupported number of channels');
      }
      if ((value as AudioBufferLike).sampleRate !== this._context._sampleRate) {
        throw audioDomError('NotSupportedError', 'The buffer sample rate does not match the context');
      }
      var detached = false;
      for (var checkChannel = 0; checkChannel < (value as AudioBufferLike).numberOfChannels; ++checkChannel) {
        if ((value as AudioBufferLike).getChannelData(checkChannel).length === 0 && (value as AudioBufferLike).length > 0) {
          detached = true;
        }
      }
      if (!detached) {
        acquireAudioBuffer(value as unknown as AudioBufferInstance);
      }
      var raw: Float32Array[] = [];
      if (detached) {
        for (var channel = 0; channel < (value as AudioBufferLike).numberOfChannels; ++channel) {
          raw.push(new Float32Array((value as AudioBufferLike).length));
        }
      } else {
        for (var acquireChannel = 0; acquireChannel < (value as AudioBufferLike).numberOfChannels; ++acquireChannel) {
          raw.push(new Float32Array((value as AudioBufferLike).getChannelData(acquireChannel)));
        }
      }
      this._rawChannels = raw;
    } else {
      this._rawChannels = null;
    }
    this._buffer = value as AudioBufferLike;
    this._rebuildImpulse();
  },
  configurable: true
});
Object.defineProperty(ConvolverNode.prototype, 'normalize', {
  get: function (this: ConvolverState) { return this._normalize; },
  set: function (this: ConvolverState, value: unknown) {
    this._normalize = value === true;
    if (this._rawChannels !== null) {
      this._rebuildImpulse();
    }
  },
  configurable: true
});
ConvolverNode.prototype._process = function (this: ConvolverState, inputs: (Float32Array[] | null)[], outputs: Float32Array[][], start: number, count: number) {
  var input = inputs[0]!;
  var output = outputs[0]!;
  for (var channel = 0; channel < output.length; ++channel) {
    output[channel]!.fill(0);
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
      fresh.set(this._history[0]!);
      for (var kernelIndex = 0; kernelIndex < responseCount; ++kernelIndex) {
        var sourceKey = '0:' + kernelIndex;
        if (this._uniformSums[sourceKey] !== undefined) {
          this._uniformSums['1:' + kernelIndex] = this._uniformSums[sourceKey]!;
        }
      }
    }
    this._history.push(fresh);
  }
  var historyPosition = this._historyPosition;
  var terms: EffectParamSource[][] = [];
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
    var liveInputs: number[] = [];
    if (active) {
      for (var inputChannel = 0; inputChannel < processCount; ++inputChannel) {
        liveInputs.push(input[Math.min(inputChannel, input.length - 1)]![index]!);
      }
    } else {
      for (var inputChannel = 0; inputChannel < processCount; ++inputChannel) {
        liveInputs.push(0);
      }
    }
    for (var outIndex = 0; outIndex < output.length && outIndex < terms.length; ++outIndex) {
      var sum = 0;
      var list = terms[outIndex]!;
      for (var t = 0; t < list.length; ++t) {
        var term = list[t]!;
        var kernel = kernels[term.kernel]!;
        var inputIndex = term.input;
        var current = inputIndex < liveInputs.length ? liveInputs[inputIndex]! : 0;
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
              ? this._history[inputIndex]![oldIndex]! : 0;
          running = running + current - oldSample;
          this._uniformSums[key] = running;
          sum += running * kernel.uniformValue + (running !== 0 ? 1e-7 : 0);
        } else {
          var history = inputIndex < this._history.length ? this._history[inputIndex]! : null;
          var taps = kernel.taps;
          for (var p = 0; p < taps.length; p += 2) {
            var tap = taps[p]!;
            var sample: number;
            if (tap === 0) {
              sample = current;
            } else if (history !== null) {
              sample = history[(framePosition - tap + memory) % memory]!;
            } else {
              sample = 0;
            }
            sum += sample * taps[p + 1]!;
          }
        }
      }
      output[outIndex]![index] = f32(output[outIndex]![index]! + f32(sum));
    }
    for (var writeChannel = 0; writeChannel < this._history.length; ++writeChannel) {
      var value = writeChannel < liveInputs.length ? liveInputs[writeChannel]! : 0;
      this._history[writeChannel]![framePosition] = value;
    }
    historyPosition = (historyPosition + 1) % memory;
  }
  this._historyPosition = historyPosition;
};

// ---------------------------------------------------------------------------
// Dynamics compressor

function DynamicsCompressorNode(this: CompressorState, context: BaseAudioContext, options?: Record<string, unknown>): void {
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
    var names: string[] = ['threshold', 'knee', 'ratio', 'attack', 'release'];
    for (var index = 0; index < names.length; ++index) {
      if (hasMember(options, names[index]!)) {
        (this as unknown as Record<string, AudioParam>)[names[index]!]!.value = options[names[index]!] as number;
      }
    }
    if (hasMember(options, 'makeupGain') && typeof (options as { makeupGain?: unknown }).makeupGain === 'number') {
      this.makeupGain.value = (options as { makeupGain?: unknown }).makeupGain as number;
    }
  }
}
DynamicsCompressorNode.prototype = Object.create(AudioNode.prototype);
DynamicsCompressorNode.prototype.constructor = DynamicsCompressorNode;
Object.defineProperty(DynamicsCompressorNode.prototype, 'reduction', {
  get: function (this: CompressorState) { return this._reduction; }, configurable: true
});
DynamicsCompressorNode.prototype._process = function (this: CompressorState, inputs: (Float32Array[] | null)[], outputs: Float32Array[][], start: number, count: number) {
  var input = inputs[0]!;
  var output = outputs[0]!;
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
    var from = input === null ? null : input[Math.min(channel, input.length - 1)]!;
    var into = output[channel]!;
    for (var index = 0; index < count; ++index) {
      var dry = from === null ? 0 : from[index]!;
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
      into[index] = f32(into[index]! + f32(dry * Math.pow(10, difference / 20)));
    }
  }
  this._reduction = reduction;
};

// ---------------------------------------------------------------------------
// Panner

function PannerNode(this: PannerState, context: BaseAudioContext, options?: Record<string, unknown>) {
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
      checkEnum((options as { panningModel?: string }).panningModel!, { equalpower: true, HRTF: true }, 'panning model');
      this.panningModel = (options as { panningModel?: string }).panningModel!;
    }
    if (hasMember(options, 'distanceModel')) {
      checkEnum((options as { distanceModel?: string }).distanceModel!, { linear: true, inverse: true, exponential: true }, 'distance model');
      this.distanceModel = (options as { distanceModel?: string }).distanceModel!;
    }
    var names: string[] = ['positionX', 'positionY', 'positionZ', 'orientationX', 'orientationY', 'orientationZ'];
    for (var index = 0; index < names.length; ++index) {
      if (hasMember(options, names[index]!)) {
        (this as unknown as Record<string, AudioParam>)[names[index]!]!.value = options[names[index]!] as number;
      }
    }
    if (hasMember(options, 'refDistance')) {
      this.refDistance = options['refDistance'] as number;
    }
    if (hasMember(options, 'maxDistance')) {
      this.maxDistance = options['maxDistance'] as number;
    }
    if (hasMember(options, 'rolloffFactor')) {
      this.rolloffFactor = options['rolloffFactor'] as number;
    }
    if (hasMember(options, 'coneInnerAngle')) {
      this.coneInnerAngle = options['coneInnerAngle'] as number;
    }
    if (hasMember(options, 'coneOuterAngle')) {
      this.coneOuterAngle = options['coneOuterAngle'] as number;
    }
    if (hasMember(options, 'coneOuterGain')) {
      this.coneOuterGain = options['coneOuterGain'] as number;
    }
  }
}
PannerNode.prototype = Object.create(AudioNode.prototype);
PannerNode.prototype.constructor = PannerNode;
Object.defineProperty(PannerNode.prototype, 'panningModel', {
  get: function (this: PannerState) { return this._panningModel; },
  set: function (this: PannerState, value: string) {
    if (value !== 'equalpower' && value !== 'HRTF') {
      return;
    }
    this._panningModel = value;
  },
  configurable: true
});
Object.defineProperty(PannerNode.prototype, 'distanceModel', {
  get: function (this: PannerState) { return this._distanceModel; },
  set: function (this: PannerState, value: string) {
    if (value !== 'linear' && value !== 'inverse' && value !== 'exponential') {
      return;
    }
    this._distanceModel = value;
  },
  configurable: true
});
Object.defineProperty(PannerNode.prototype, 'refDistance', {
  get: function (this: PannerState) { return this._refDistance; },
  set: function (this: PannerState, value: unknown) {
    var number = Number(value);
    if (!isFinite(number) || number < 0) {
      throw audioRangeError('The reference distance is invalid');
    }
    this._refDistance = number;
  },
  configurable: true
});
Object.defineProperty(PannerNode.prototype, 'maxDistance', {
  get: function (this: PannerState) { return this._maxDistance; },
  set: function (this: PannerState, value: unknown) {
    var number = Number(value);
    if (!isFinite(number) || number <= 0) {
      throw audioRangeError('The maximum distance is invalid');
    }
    this._maxDistance = number;
  },
  configurable: true
});
Object.defineProperty(PannerNode.prototype, 'rolloffFactor', {
  get: function (this: PannerState) { return this._rolloff; },
  set: function (this: PannerState, value: unknown) {
    var number = Number(value);
    if (!isFinite(number) || number < 0) {
      throw audioRangeError('The rolloff factor is invalid');
    }
    this._rolloff = number;
  },
  configurable: true
});
Object.defineProperty(PannerNode.prototype, 'coneInnerAngle', {
  get: function (this: PannerState) { return this._coneInner; },
  set: function (this: PannerState, value: unknown) { this._coneInner = Number(value); },
  configurable: true
});
Object.defineProperty(PannerNode.prototype, 'coneOuterAngle', {
  get: function (this: PannerState) { return this._coneOuter; },
  set: function (this: PannerState, value: unknown) { this._coneOuter = Number(value); },
  configurable: true
});
Object.defineProperty(PannerNode.prototype, 'coneOuterGain', {
  get: function (this: PannerState) { return this._coneOuterGain; },
  set: function (this: PannerState, value: unknown) {
    var number = Number(value);
    if (!isFinite(number) || number < 0 || number > 1) {
      throw audioDomError('InvalidStateError', 'The cone outer gain is out of range');
    }
    this._coneOuterGain = number;
  },
  configurable: true
});

PannerNode.prototype.setPosition = function (this: PannerState, x: unknown, y: unknown, z: unknown) {
  var px = toFloat(x, 'The position is not a valid float');
  var py = toFloat(y, 'The position is not a valid float');
  var pz = toFloat(z, 'The position is not a valid float');
  this.positionX.value = px;
  this.positionY.value = py;
  this.positionZ.value = pz;
};
PannerNode.prototype.setOrientation = function (this: PannerState, x: unknown, y: unknown, z: unknown) {
  var ox = toFloat(x, 'The orientation is not a valid float');
  var oy = toFloat(y, 'The orientation is not a valid float');
  var oz = toFloat(z, 'The orientation is not a valid float');
  this.orientationX.value = ox;
  this.orientationY.value = oy;
  this.orientationZ.value = oz;
};

PannerNode.prototype._distanceGain = function (this: PannerState, distance: number): number {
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

function normalizeVector(vector: number[]): number[] | null {
  var length = Math.sqrt(vector[0]! * vector[0]! + vector[1]! * vector[1]! + vector[2]! * vector[2]!);
  if (!(length > 0)) {
    return null;
  }
  return [vector[0]! / length, vector[1]! / length, vector[2]! / length];
}

PannerNode.prototype._coneGain = function (this: PannerState, listenerX: number, listenerY: number, listenerZ: number, x: number, y: number, z: number, index: number, rate: number): number {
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
  var dot = orientation[0]! * toListener[0]! + orientation[1]! * toListener[1]! + orientation[2]! * toListener[2]!;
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

PannerNode.prototype._process = function (this: PannerState, inputs: (Float32Array[] | null)[], outputs: Float32Array[][], start: number, count: number) {
  var input = inputs[0]!;
  var output = outputs[0]!;
  var rate = this._context._sampleRate;
  var listener = this._context.listener as unknown as ListenerParams;
  for (var channel = 0; channel < output.length; ++channel) {
    output[channel]!.fill(0);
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
      forward[1]! * up[2]! - forward[2]! * up[1]!,
      forward[2]! * up[0]! - forward[0]! * up[2]!,
      forward[0]! * up[1]! - forward[1]! * up[0]!
    ]) || [1, 0, 0];
    var upOrthogonal = normalizeVector([
      right[1]! * forward[2]! - right[2]! * forward[1]!,
      right[2]! * forward[0]! - right[0]! * forward[2]!,
      right[0]! * forward[1]! - right[1]! * forward[0]!
    ]);
    var upVector = upOrthogonal === null ? up : [-upOrthogonal[0]!, -upOrthogonal[1]!, -upOrthogonal[2]!];
    var x = this.positionX.sampleValue(index, rate);
    var y = this.positionY.sampleValue(index, rate);
    var z = this.positionZ.sampleValue(index, rate);
    var rx = x - listenerX;
    var ry = y - listenerY;
    var rz = z - listenerZ;
    var distance = Math.sqrt(rx * rx + ry * ry + rz * rz);
    var azimuth = 0;
    if (distance > 0) {
      var side = rx * right[0]! + ry * right[1]! + rz * right[2]!;
      var front = -(rx * forward[0]! + ry * forward[1]! + rz * forward[2]!);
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
    var left = 0;
    var rightGain = 0;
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
      var mono = input[0]![index]!;
      output[0]![index] = f32(output[0]![index]! + f32(f32(mono * left) * f32(distanceGain * coneGain * hrtfElevation)));
      if (output.length > 1) {
        output[1]![index] = f32(output[1]![index]! + f32(f32(mono * rightGain) * f32(distanceGain * coneGain * hrtfElevation)));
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
      output[0]![index] = f32(output[0]![index]! + f32(f32(input[0]![index]! * left) * f32(distanceGain * coneGain * hrtfElevation)));
      if (output.length > 1) {
        output[1]![index] = f32(output[1]![index]! + f32(f32(input[1]![index]! * rightGain) * f32(distanceGain * coneGain * hrtfElevation)));
      }
    }
  }
};

