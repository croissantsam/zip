interface AudioBufferLike {
  sampleRate: number;
  length: number;
  duration: number;
  numberOfChannels: number;
  getChannelData(channel: number): Float32Array;
}
interface AudioParam {
  value: number;
  sampleValue(index: number, rate: number): number;
}
type AudioParamLike = AudioParam;
interface AudioBufferSourceState extends AudioNode, AudioScheduledSourceNode {
  _context: BaseAudioContext;
  _interfaceName: string;
  _buffer: AudioBufferLike | null;
  _loop: boolean;
  _loopStart: number;
  _loopEnd: number;
  _offset: number;
  _duration: number;
  _position: number | null;
  _consumed: number;
  _startExact: number;
  _startFrame: number;
  _bufferSet: boolean;
  _started: boolean;
  _ended: boolean;
  _stopFrame: number;
  playbackRate: AudioParamLike;
  detune: AudioParamLike;
  ['__param_playbackRate']: AudioParamLike;
  ['__param_detune']: AudioParamLike;
  dispatchEvent(event: Event): boolean;
  buffer: AudioBufferLike | null;
  loop: boolean;
  loopStart: number;
  loopEnd: number;
}
interface PeriodicWaveState {
  _context: BaseAudioContext;
  _coefficients: { harmonic: number; real: number; imag: number }[];
  _length: number;
  _disableNormalization: boolean;
  _table: Float32Array | null;
  _sampleRate: number;
  _ensureTable(): Float32Array;
}
interface PeriodicWaveOptionsLike {
  real?: unknown;
  imag?: unknown;
  disableNormalization?: unknown;
}
interface OscillatorState extends AudioNode, AudioScheduledSourceNode {
  _context: BaseAudioContext;
  _interfaceName: string;
  _type: string;
  _wave: PeriodicWaveState | null;
  _phase: number;
  _started: boolean;
  _startFrame: number;
  _stopFrame: number;
  frequency: AudioParamLike;
  detune: AudioParamLike;
  ['__param_frequency']: AudioParamLike;
  ['__param_detune']: AudioParamLike;
  setPeriodicWave(wave: unknown): void;
  type: string;
}
interface DelayState extends AudioNode {
  _context: BaseAudioContext;
  _interfaceName: string;
  _maxDelay: number;
  _buffer: Float32Array;
  _write: number;
  _cyclePending: boolean;
  delayTime: AudioParamLike;
  ['__param_delayTime']: AudioParamLike;
  _commitInput(channels: Float32Array[], count: number): void;
}
interface AudioNodeState {
  _context: BaseAudioContext;
  _interfaceName: string;
  _buffer: Float32Array;
  _write: number;
}
function AudioBufferSourceNode(this: AudioBufferSourceState, context: BaseAudioContext, options?: Record<string, unknown>) {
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
  this._bufferSet = false;
  this['__param_playbackRate'] = audioNewParam(this, 'playbackRate', 1, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'k-rate', true);
  this['__param_detune'] = audioNewParam(this, 'detune', 0, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'k-rate', true);
  applyNodeOptions(this, options);
  if (options !== undefined && isObject(options)) {
    if (hasMember(options, 'buffer')) {
      this.buffer = options['buffer'] as AudioBufferLike | null;
    }
    if (hasMember(options, 'loop')) {
      this.loop = options['loop'] as boolean;
    }
    if (hasMember(options, 'loopStart')) {
      this.loopStart = options['loopStart'] as number;
    }
    if (hasMember(options, 'loopEnd')) {
      this.loopEnd = options['loopEnd'] as number;
    }
    if (hasMember(options, 'playbackRate')) {
      this.playbackRate.value = options['playbackRate'] as number;
    }
    if (hasMember(options, 'detune')) {
      this.detune.value = options['detune'] as number;
    }
  }
}
AudioBufferSourceNode.prototype = Object.create(AudioScheduledSourceNode.prototype);
AudioBufferSourceNode.prototype.constructor = AudioBufferSourceNode;

Object.defineProperty(AudioBufferSourceNode.prototype, 'buffer', {
  get: function (this: AudioBufferSourceState) { return this._buffer; },
  set: function (this: AudioBufferSourceState, value: AudioBufferLike | null) {
    if (value !== null && !(value instanceof AudioBuffer)) {
      throw audioTypeError('The buffer is not an AudioBuffer');
    }
    if (value !== null) {
      if (this._bufferSet) {
        throw audioDomError('InvalidStateError', 'The buffer has already been set');
      }
      this._bufferSet = true;
    }
    if (this._started && value !== null) {
      acquireAudioBuffer(value as unknown as AudioBufferInstance);
    }
    this._buffer = value;
  },
  configurable: true
});
Object.defineProperty(AudioBufferSourceNode.prototype, 'loop', {
  get: function (this: AudioBufferSourceState) { return this._loop; },
  set: function (this: AudioBufferSourceState, value: unknown) { this._loop = value === true; },
  configurable: true
});
Object.defineProperty(AudioBufferSourceNode.prototype, 'loopStart', {
  get: function (this: AudioBufferSourceState) { return this._loopStart; },
  set: function (this: AudioBufferSourceState, value: unknown) {
    var time = toFiniteNumber(value, 'The provided time is not finite');
    this._loopStart = time;
  },
  configurable: true
});
Object.defineProperty(AudioBufferSourceNode.prototype, 'loopEnd', {
  get: function (this: AudioBufferSourceState) { return this._loopEnd; },
  set: function (this: AudioBufferSourceState, value: unknown) {
    var time = toFiniteNumber(value, 'The provided time is not finite');
    this._loopEnd = time;
  },
  configurable: true
});

AudioBufferSourceNode.prototype.start = function (this: AudioBufferSourceState, when?: unknown, offset?: unknown, duration?: unknown) {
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
    acquireAudioBuffer(this._buffer as unknown as AudioBufferInstance);
  } else {
    var node = this;
    Promise.resolve().then(function () {
      if (node._buffer === null && !node._ended) {
        node._ended = true;
        node.dispatchEvent(new Event('ended'));
      }
    });
  }
};

AudioBufferSourceNode.prototype._process = function (this: AudioBufferSourceState, inputs: Float32Array[][], outputs: Float32Array[][], start: number, count: number) {
  var output = outputs[0]!;
  var channels = output.length;
  if (channels === 0) {
    return;
  }
  for (var channel = 0; channel < channels; ++channel) {
    output[channel]!.fill(0);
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
  var loopStart = Math.max(0, this._loopStart * bufferRate);
  var loopEnd = (this._loopEnd !== 0 ? this._loopEnd : buffer.duration) * bufferRate;
  if (loopEnd > frames) {
    loopEnd = frames;
  }
  if (loopStart >= loopEnd || loopEnd <= 0) {
    loopStart = 0;
    loopEnd = frames;
  }
  var looping = this._loop;
  var loopSpan = loopEnd - loopStart;
  var source: Float32Array[] = [];
  for (var channel = 0; channel < channels; ++channel) {
    source.push(buffer.getChannelData(channel % buffer.numberOfChannels));
  }
  for (var index = 0; index < count; ++index) {
    var frame = start + index;
    if (frame < this._startFrame) {
      continue;
    }
    if (position === null) {
      this._consumed = (frame - this._startExact) * Math.abs(step);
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
      if (step < 0 && position > frames) {
        position = frames;
      }
      if (looping && step < 0 && position < loopStart) {
        position = loopStart;
      }
    }
    if (!looping) {
      if (position < 0 || (position >= frames && step >= 0)) {
        endSource(this);
        break;
      }
    } else if (step < 0) {
      if (position < loopStart) {
        position = loopStart + ((((position - loopStart) % loopSpan) + loopSpan) % loopSpan);
      }
    } else if (position < loopStart || position >= loopEnd) {
      position = loopStart + ((((position - loopStart) % loopSpan) + loopSpan) % loopSpan);
    }
    if (position >= frames) {
      position += step;
      this._consumed += Math.abs(step);
      continue;
    }
    var lower = Math.floor(position);
    var upper = lower + 1;
    var fraction = position - lower;
    if (looping && upper >= loopEnd) {
      upper = loopStart;
    }
    for (var channel = 0; channel < channels; ++channel) {
      var data = source[channel]!;
      var a = data[lower]!;
      var b;
      if (looping || upper < frames) {
        b = data[upper < frames ? upper : loopStart]!;
      } else if (frames >= 2 && lower >= 1) {
        b = data[lower]! + (data[lower]! - data[lower - 1]!);
      } else {
        b = data[lower]!;
      }
      output[channel]![index] = f32(output[channel]![index]! + f32(a + (b! - a) * fraction));
    }
    position += step;
    this._consumed += Math.abs(step);
  }
  this._position = position;
  if (!this._ended && position !== null) {
    if ((!looping && (position < 0 || (step >= 0 && position >= frames))) || this._consumed >= consumedLimit) {
      endSource(this);
    }
  }
};

// ---------------------------------------------------------------------------
// Oscillator and periodic wave

function PeriodicWave(this: PeriodicWaveState, context: BaseAudioContext, options?: unknown) {
  requireContext(context, 'PeriodicWave');
  if (options === undefined) {
    options = {} as PeriodicWaveOptionsLike;
  }
  if (!isObject(options)) {
    throw audioTypeError("Failed to construct 'PeriodicWave': the provided value is not of type 'PeriodicWaveOptions'");
  }
  Object.defineProperty(this, '_context', { value: context, writable: true, configurable: true });
  var real = dictMember(options, 'real') as ArrayLike<number> | undefined;
  var imag = dictMember(options, 'imag') as ArrayLike<number> | undefined;
  if (real === undefined && imag === undefined) {
    real = [0, 0];
    imag = [0, 0];
  }
  var realLength = real === undefined ? -1 : toULong(real.length);
  var imagLength = imag === undefined ? -1 : toULong(imag.length);
  var length = Math.max(realLength, imagLength);
  if ((realLength >= 0 && imagLength >= 0 && realLength !== imagLength) || length < 2) {
    throw audioDomError('IndexSizeError', 'The harmonic arrays have an invalid length');
  }
  for (var valueIndex = 0; valueIndex < length; ++valueIndex) {
    if (real !== undefined && !isFinite(Number(real[valueIndex]))) {
      throw audioTypeError('The harmonic values must be finite');
    }
    if (imag !== undefined && !isFinite(Number(imag[valueIndex]))) {
      throw audioTypeError('The harmonic values must be finite');
    }
  }
  var disable = dictMember(options, 'disableNormalization') === true;
  var sampleRate = context._sampleRate;
  var coefficients: { harmonic: number; real: number; imag: number }[] = [];
  for (var harmonic = 1; harmonic < length; ++harmonic) {
    var a = real === undefined ? 0 : Number(real[harmonic]);
    var b = imag === undefined ? 0 : Number(imag[harmonic]);
    if (a !== 0 || b !== 0) {
      coefficients.push({ harmonic: harmonic, real: a, imag: b });
    }
  }
  Object.defineProperty(this, '_coefficients', { value: coefficients, writable: true, configurable: true });
  Object.defineProperty(this, '_length', { value: length, writable: true, configurable: true });
  Object.defineProperty(this, '_disableNormalization', { value: disable, writable: true, configurable: true });
  Object.defineProperty(this, '_table', { value: null, writable: true, configurable: true });
  Object.defineProperty(this, '_sampleRate', { value: sampleRate, writable: true, configurable: true });
}
PeriodicWave.prototype._ensureTable = function (this: PeriodicWaveState) {
  if (this._table !== null) {
    return this._table;
  }
  var size = 8192;
  while (size < this._length * 4 && size < 65536) {
    size <<= 1;
  }
  var table = new Float32Array(size);
  var coefficients = this._coefficients;
  for (var index = 0; index < coefficients.length; ++index) {
    var entry = coefficients[index]!;
    var scale = 2 * Math.PI * entry.harmonic / size;
    for (var sample = 0; sample < size; ++sample) {
      var angle = scale * sample;
      table[sample]! += entry.real * Math.cos(angle) + entry.imag * Math.sin(angle);
    }
  }
  if (!this._disableNormalization) {
    var peak = 0;
    for (var index = 0; index < size; ++index) {
      peak = Math.max(peak, Math.abs(table[index]!));
    }
    if (peak > 0) {
      for (var index = 0; index < size; ++index) {
        table[index] = f32(table[index]! / peak);
      }
    }
  } else {
    for (var index = 0; index < size; ++index) {
      table[index] = f32(table[index]!);
    }
  }
  this._table = table;
  return table;
};
Object.defineProperty(PeriodicWave.prototype, Symbol.toStringTag, {
  value: 'PeriodicWave', configurable: true
});

function OscillatorNode(this: OscillatorState, context: BaseAudioContext, options?: Record<string, unknown>) {
  requireContext(context, 'OscillatorNode');
  AudioScheduledSourceNode.call(this, context, 1);
  this._interfaceName = 'OscillatorNode';
  this._type = 'sine';
  this._wave = null;
  this._phase = 0;
  this['__param_frequency'] = audioNewParam(this, 'frequency', 440, -context._sampleRate / 2, context._sampleRate / 2, 'a-rate', false);
  this['__param_detune'] = audioNewParam(this, 'detune', 0, -Math.fround(1200 * Math.log2(MOST_POSITIVE_FLOAT)), Math.fround(1200 * Math.log2(MOST_POSITIVE_FLOAT)), 'a-rate', false);
  applyNodeOptions(this, options);
  if (options !== undefined && isObject(options)) {
    if (hasMember(options, 'periodicWave')) {
      if (options['periodicWave'] === null || options['periodicWave'] === undefined) {
        throw audioTypeError('The wave is not a PeriodicWave');
      }
      this.setPeriodicWave(options['periodicWave']);
    }
    if (hasMember(options, 'type')) {
      checkEnum(options['type'] as string, { sine: true, square: true, sawtooth: true, triangle: true, custom: true }, 'oscillator type');
      this.type = options['type'] as string;
    }
    if (hasMember(options, 'frequency')) {
      this.frequency.value = options['frequency'] as number;
    }
    if (hasMember(options, 'detune')) {
      this.detune.value = options['detune'] as number;
    }
  }
}
OscillatorNode.prototype = Object.create(AudioScheduledSourceNode.prototype);
OscillatorNode.prototype.constructor = OscillatorNode;

Object.defineProperty(OscillatorNode.prototype, 'type', {
  get: function (this: OscillatorState) { return this._type; },
  set: function (this: OscillatorState, value: unknown) {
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

OscillatorNode.prototype.setPeriodicWave = function (this: OscillatorState, wave: unknown) {
  if (wave === null || wave === undefined) {
    throw audioTypeError('The wave is not a PeriodicWave');
  }
  this._wave = wave as PeriodicWaveState;
  this._type = 'custom';
};

OscillatorNode.prototype._process = function (this: OscillatorState, inputs: Float32Array[][], outputs: Float32Array[][], start: number, count: number) {
  if (outputs[0]!.length === 0) {
    return;
  }
  var output = outputs[0]![0]!;
  var rate = this._context._sampleRate;
  var phase = this._phase;
  var type = this._type;
  var table = this._wave === null ? null : this._wave._ensureTable();
  for (var index = 0; index < count; ++index) {
    var frame = start + index;
    if (!this._started || frame < this._startFrame || frame >= this._stopFrame) {
      continue;
    }
    var frequency = this.frequency.sampleValue(index, rate);
    var detune = this.detune.sampleValue(index, rate);
    var effective = frequency * Math.pow(2, detune / 1200);
    var value;
    if (table !== null) {
      var cycle = phase - Math.floor(phase);
      var position = cycle * table.length;
      var lower = Math.floor(position) % table.length;
      var upper = (lower + 1) % table.length;
      var fraction = position - Math.floor(position);
      value = table[lower]! + (table[upper]! - table[lower]!) * fraction;
    } else if (type === 'sine') {
      value = Math.sin(2 * Math.PI * phase);
    } else if (type === 'square') {
      value = Math.sin(2 * Math.PI * phase) >= 0 ? 1 : -1;
    } else if (type === 'sawtooth') {
      value = 2 * (phase - Math.floor(phase + 0.5));
    } else {
      value = 2 * Math.abs(2 * (phase - Math.floor(phase + 0.5))) - 1;
    }
    if (!(Math.abs(effective) < rate / 2)) {
      value = 0;
    }
    output[index] = f32(output[index]! + value);
    phase += effective / rate;
    if (phase > 1e9 || phase < -1e9) {
      phase = phase % 1;
    }
  }
  this._phase = phase;
};

// ---------------------------------------------------------------------------
// Delay

function DelayNode(this: DelayState, context: BaseAudioContext, options?: unknown) {
  requireContext(context, 'DelayNode');
  var rawDelay = dictMember(options, 'maxDelayTime') === undefined ? 1 : Number(dictMember(options, 'maxDelayTime'));
  if (!isFinite(rawDelay)) {
    throw audioTypeError('The maximum delay time is not finite');
  }
  if (rawDelay <= 0 || rawDelay >= 180) {
    throw audioDomError('NotSupportedError', 'The maximum delay time is invalid');
  }
  AudioNode.call(this, context, 1, 1, 2, 'max', 'speakers');
  this._interfaceName = 'DelayNode';
  var maxDelay = rawDelay;
  this._maxDelay = maxDelay;
  this['__param_delayTime'] = audioNewParam(this, 'delayTime', 0, 0, maxDelay, 'a-rate', false);
  var size = Math.max(1, Math.ceil(maxDelay * context._sampleRate) + 1);
  this._buffer = new Float32Array(size * 2);
  this._write = 0;
  this._cyclePending = false;
  applyNodeOptions(this, options);
  if (options !== undefined && isObject(options) && hasMember(options, 'delayTime')) {
    this.delayTime.value = options['delayTime'] as number;
  }
}
DelayNode.prototype = Object.create(AudioNode.prototype);
DelayNode.prototype.constructor = DelayNode;
DelayNode.prototype._process = function (this: DelayState, inputs: Float32Array[][], outputs: Float32Array[][], start: number, count: number) {
  var output = outputs[0]!;
  var input = inputs[0]!;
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
      var delayed = this._buffer[lower * 2 + Math.min(channel, 1)]! * (1 - fraction)
          + this._buffer[upper * 2 + Math.min(channel, 1)]! * fraction;
      output[channel]![index] = f32(output[channel]![index]! + delayed);
    }
    for (var writeChannel = 0; writeChannel < 2; ++writeChannel) {
      var dry = 0;
      if (input !== null && input.length > 0) {
        dry = input[Math.min(writeChannel, input.length - 1)]![index]!;
      }
      this._buffer[write * 2 + writeChannel] = f32(dry);
    }
    write = (write + 1) % size;
  }
  this._write = write;
};

// A DelayNode on a feedback cycle reads its input only after the cycle has
// rendered. Its `_process` already produced the delayed output; this writes
// the real input of the quantum into the samples `_process` reserved.
DelayNode.prototype._commitInput = function (this: DelayState, channels: Float32Array[], count: number) {
  var size = this._buffer.length / 2;
  var start = ((this._write - count) % size + size) % size;
  for (var index = 0; index < count; ++index) {
    var position = (start + index) % size;
    for (var channel = 0; channel < 2; ++channel) {
      var source = channels[Math.min(channel, channels.length - 1)];
      this._buffer[position * 2 + channel] = source ? f32(source[index]!) : 0;
    }
  }
};

