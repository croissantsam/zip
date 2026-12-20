// ---------------------------------------------------------------------------
// IIR filter

function IIRFilterNode(context, options) {
  requireContext(context, 'IIRFilterNode');
  if (!isObject(options)) {
    throw audioTypeError("Failed to construct 'IIRFilterNode': the provided value is not of type 'IIRFilterOptions'");
  }
  var feedforward = options.feedforward;
  var feedback = options.feedback;
  if (feedforward === undefined || feedback === undefined || feedforward === null || feedback === null) {
    throw audioTypeError("Failed to construct 'IIRFilterNode': required member is not present");
  }
  var ff = Array.from(feedforward, Number);
  var fb = Array.from(feedback, Number);
  if (ff.length < 1 || fb.length < 1) {
    throw audioDomError('NotSupportedError', 'The filter coefficients are empty');
  }
  if (ff.length > 20 || fb.length > 20) {
    throw audioDomError('NotSupportedError', 'The filter has too many coefficients');
  }
  for (var coefficient = 0; coefficient < ff.length; ++coefficient) {
    if (!isFinite(ff[coefficient])) {
      throw audioTypeError('The feedforward coefficients must be finite');
    }
  }
  for (var coefficient = 0; coefficient < fb.length; ++coefficient) {
    if (!isFinite(fb[coefficient])) {
      throw audioTypeError('The feedback coefficients must be finite');
    }
  }
  var nonZero = false;
  for (var index = 0; index < ff.length; ++index) {
    if (ff[index] !== 0) {
      nonZero = true;
    }
  }
  if (!nonZero) {
    throw audioDomError('InvalidStateError', 'The feedforward coefficients are all zero');
  }
  if (fb[0] === 0) {
    throw audioDomError('InvalidStateError', 'The first feedback coefficient is zero');
  }
  AudioNode.call(this, context, 1, 1, 2, 'max', 'speakers');
  this._interfaceName = 'IIRFilterNode';
  this._feedforward = ff;
  this._feedback = fb;
  this._states = [];
  applyNodeOptions(this, options);
}
IIRFilterNode.prototype = Object.create(AudioNode.prototype);
IIRFilterNode.prototype.constructor = IIRFilterNode;
IIRFilterNode.prototype._process = function (inputs, outputs) {
  var input = inputs[0];
  var output = outputs[0];
  var ff = this._feedforward;
  var fb = this._feedback;
  var a0 = fb[0];
  while (this._states.length < output.length) {
    this._states.push({ x: new Float64Array(ff.length), y: new Float64Array(fb.length) });
  }
  for (var channel = 0; channel < output.length; ++channel) {
    var from = input === null ? null : input[Math.min(channel, input.length - 1)];
    var into = output[channel];
    var state = this._states[channel];
    var x = state.x;
    var y = state.y;
    for (var index = 0; index < into.length; ++index) {
      var dry = from === null ? 0 : from[index];
      for (var shift = x.length - 1; shift > 0; --shift) {
        x[shift] = x[shift - 1];
      }
      x[0] = dry;
      var value = 0;
      for (var term = 0; term < ff.length; ++term) {
        value += ff[term] * x[term];
      }
      for (var feedbackTerm = 1; feedbackTerm < fb.length; ++feedbackTerm) {
        value -= fb[feedbackTerm] * y[feedbackTerm - 1];
      }
      if (a0 !== 1) {
        value = value / a0;
      }
      for (var shift = y.length - 1; shift > 0; --shift) {
        y[shift] = y[shift - 1];
      }
      y[0] = value;
      into[index] = f32(into[index] + value);
    }
  }
};
IIRFilterNode.prototype.getFrequencyResponse = function (frequencyHz, magResponse, phaseResponse) {
  if (!(frequencyHz instanceof Float32Array) || !(magResponse instanceof Float32Array) ||
      !(phaseResponse instanceof Float32Array)) {
    throw audioTypeError('The response arrays must be Float32Array');
  }
  if (magResponse.length !== frequencyHz.length || phaseResponse.length !== frequencyHz.length) {
    throw audioDomError('InvalidAccessError', 'The response arrays must have the same length');
  }
  var rate = this._context._sampleRate;
  var ff = this._feedforward;
  var fb = this._feedback;
  for (var index = 0; index < frequencyHz.length; ++index) {
    var frequency = frequencyHz[index];
    if (!(frequency >= 0 && frequency <= rate / 2)) {
      magResponse[index] = NaN;
      phaseResponse[index] = NaN;
      continue;
    }
    var w = 2 * Math.PI * frequency / rate;
    var real = 0;
    var imag = 0;
    for (var term = 0; term < ff.length; ++term) {
      real += ff[term] * Math.cos(-w * term);
      imag += ff[term] * Math.sin(-w * term);
    }
    var aReal = 0;
    var aImag = 0;
    for (var term = 0; term < fb.length; ++term) {
      aReal += fb[term] * Math.cos(-w * term);
      aImag += fb[term] * Math.sin(-w * term);
    }
    var denominator = aReal * aReal + aImag * aImag;
    magResponse[index] = Math.sqrt((real * real + imag * imag) / denominator);
    phaseResponse[index] = Math.atan2(imag, real) - Math.atan2(aImag, aReal);
  }
};

// ---------------------------------------------------------------------------
// Wave shaper

function WaveShaperNode(context: BaseAudioContext, options?: Record<string, unknown>) {
  requireContext(context, 'WaveShaperNode');
  AudioNode.call(this, context, 1, 1, 2, 'max', 'speakers');
  this._interfaceName = 'WaveShaperNode';
  this._curve = null;
  this._oversample = 'none';
  applyNodeOptions(this, options);
  if (options !== undefined && isObject(options)) {
    if (hasMember(options, 'curve')) {
      this.curve = options.curve;
    }
    if (hasMember(options, 'oversample')) {
      checkEnum(options.oversample, { none: true, '2x': true, '4x': true }, 'oversample type');
      this.oversample = options.oversample;
    }
  }
}
WaveShaperNode.prototype = Object.create(AudioNode.prototype);
WaveShaperNode.prototype.constructor = WaveShaperNode;
Object.defineProperty(WaveShaperNode.prototype, 'curve', {
  get: function () { return this._curve; },
  set: function (value) {
    if (value === null) {
      this._curve = null;
      return;
    }
    this._curve = toCurveValues(value, 'The curve is not a sequence of numbers');
  },
  configurable: true
});
Object.defineProperty(WaveShaperNode.prototype, 'oversample', {
  get: function () { return this._oversample; },
  set: function (value) {
    if (value !== 'none' && value !== '2x' && value !== '4x') {
      return;
    }
    this._oversample = value;
  },
  configurable: true
});
WaveShaperNode.prototype._process = function (inputs, outputs) {
  var input = inputs[0];
  var output = outputs[0];
  var curve = this._curve;
  for (var channel = 0; channel < output.length; ++channel) {
    var into = output[channel];
    var from = input === null ? null : input[Math.min(channel, input.length - 1)];
    for (var index = 0; index < into.length; ++index) {
      var dry = from === null ? 0 : from[index];
      var value;
      if (curve === null || curve.length < 2) {
        value = dry;
      } else {
        var position = (dry + 1) / 2 * (curve.length - 1);
        if (position < 0) {
          position = 0;
        }
        if (position > curve.length - 1) {
          position = curve.length - 1;
        }
        var lower = Math.floor(position);
        var upper = Math.min(lower + 1, curve.length - 1);
        var fraction = position - lower;
        value = curve[lower] + (curve[upper] - curve[lower]) * fraction;
      }
      into[index] = f32(into[index] + value);
    }
  }
};

// ---------------------------------------------------------------------------
// Analyser

function AnalyserNode(context: BaseAudioContext, options?: Record<string, unknown>) {
  requireContext(context, 'AnalyserNode');
  AudioNode.call(this, context, 1, 1, 2, 'max', 'speakers');
  this._interfaceName = 'AnalyserNode';
  this._fftSize = 2048;
  this._minDecibels = -100;
  this._maxDecibels = -30;
  this._smoothing = 0.8;
  this._ring = new Float32Array(32768);
  this._write = 0;
  this._magnitudes = new Float32Array(1024);
  applyNodeOptions(this, options);
  if (options !== undefined && isObject(options)) {
    var minDecibels = hasMember(options, 'minDecibels') ? Number(options.minDecibels) : this._minDecibels;
    var maxDecibels = hasMember(options, 'maxDecibels') ? Number(options.maxDecibels) : this._maxDecibels;
    if (!isFinite(minDecibels) || !isFinite(maxDecibels)) {
      throw audioTypeError('The provided value is not finite');
    }
    if (maxDecibels <= minDecibels) {
      throw audioDomError('IndexSizeError', 'maxDecibels must be greater than minDecibels');
    }
    if (hasMember(options, 'fftSize')) {
      this.fftSize = options.fftSize;
    }
    this._minDecibels = minDecibels;
    this._maxDecibels = maxDecibels;
    if (hasMember(options, 'smoothingTimeConstant')) {
      this.smoothingTimeConstant = options.smoothingTimeConstant;
    }
  }
}
AnalyserNode.prototype = Object.create(AudioNode.prototype);
AnalyserNode.prototype.constructor = AnalyserNode;
Object.defineProperty(AnalyserNode.prototype, 'fftSize', {
  get: function () { return this._fftSize; },
  set: function (value) {
    var size = toULong(value);
    if (size < 32 || size > 32768 || (size & (size - 1)) !== 0) {
      throw audioDomError('IndexSizeError', 'The FFT size is not a power of two in range');
    }
    this._fftSize = size;
    this._magnitudes = new Float32Array(size / 2);
  },
  configurable: true
});
Object.defineProperty(AnalyserNode.prototype, 'frequencyBinCount', {
  get: function () { return this._fftSize / 2; }, configurable: true
});
Object.defineProperty(AnalyserNode.prototype, 'minDecibels', {
  get: function () { return this._minDecibels; },
  set: function (value) {
    var number = Number(value);
    if (!isFinite(number)) {
      throw audioTypeError('The provided value is not finite');
    }
    if (number >= this._maxDecibels) {
      throw audioDomError('IndexSizeError', 'minDecibels must be less than maxDecibels');
    }
    this._minDecibels = number;
  },
  configurable: true
});
Object.defineProperty(AnalyserNode.prototype, 'maxDecibels', {
  get: function () { return this._maxDecibels; },
  set: function (value) {
    var number = Number(value);
    if (!isFinite(number)) {
      throw audioTypeError('The provided value is not finite');
    }
    if (number <= this._minDecibels) {
      throw audioDomError('IndexSizeError', 'maxDecibels must be greater than minDecibels');
    }
    this._maxDecibels = number;
  },
  configurable: true
});
Object.defineProperty(AnalyserNode.prototype, 'smoothingTimeConstant', {
  get: function () { return this._smoothing; },
  set: function (value) {
    var number = Number(value);
    if (!isFinite(number)) {
      throw audioTypeError('The provided value is not finite');
    }
    if (number < 0 || number > 1) {
      throw audioDomError('IndexSizeError', 'The smoothing time constant is out of range');
    }
    this._smoothing = number;
  },
  configurable: true
});

// An in-place iterative radix-2 FFT.
function fft(real, imag) {
  var size = real.length;
  for (var index = 1, reverse = 0; index < size; ++index) {
    var bit = size >> 1;
    for (; reverse & bit; bit >>= 1) {
      reverse ^= bit;
    }
    reverse ^= bit;
    if (index < reverse) {
      var swap = real[index];
      real[index] = real[reverse];
      real[reverse] = swap;
      swap = imag[index];
      imag[index] = imag[reverse];
      imag[reverse] = swap;
    }
  }
  for (var length = 2; length <= size; length <<= 1) {
    var angle = -2 * Math.PI / length;
    var wReal = Math.cos(angle);
    var wImag = Math.sin(angle);
    for (var start = 0; start < size; start += length) {
      var currentReal = 1;
      var currentImag = 0;
      for (var offset = 0; offset < length / 2; ++offset) {
        var upper = start + offset;
        var lower = upper + length / 2;
        var realPart = real[lower] * currentReal - imag[lower] * currentImag;
        var imagPart = real[lower] * currentImag + imag[lower] * currentReal;
        real[lower] = real[upper] - realPart;
        imag[lower] = imag[upper] - imagPart;
        real[upper] += realPart;
        imag[upper] += imagPart;
        var nextReal = currentReal * wReal - currentImag * wImag;
        currentImag = currentReal * wImag + currentImag * wReal;
        currentReal = nextReal;
      }
    }
  }
}

AnalyserNode.prototype._process = function (inputs, outputs, start, count) {
  var input = inputs[0];
  var output = outputs[0];
  var active = input !== null && input !== undefined && input.length > 0;
  var length = count === undefined ? (active ? input[0].length : 128) : count;
  if (active) {
    for (var channel = 0; channel < output.length; ++channel) {
      var into = output[channel];
      var source = input[Math.min(channel, input.length - 1)];
      for (var index = 0; index < length; ++index) {
        into[index] = source[index];
      }
    }
  } else {
    for (var silentChannel = 0; silentChannel < output.length; ++silentChannel) {
      output[silentChannel].fill(0);
    }
  }
  var from = active ? input[0] : null;
  for (var sample = 0; sample < length; ++sample) {
    this._ring[this._write] = from === null ? 0 : from[sample];
    this._write = (this._write + 1) % this._ring.length;
  }
  var size = this._fftSize;
  var real = new Float64Array(size);
  var imag = new Float64Array(size);
  for (var index = 0; index < size; ++index) {
    var position = (this._write - size + index + this._ring.length) % this._ring.length;
    var window = 0.5 * (1 - Math.cos(2 * Math.PI * index / (size - 1)));
    real[index] = this._ring[position] * window;
  }
  fft(real, imag);
  var bins = this._magnitudes;
  var smoothing = this._smoothing;
  for (var index = 0; index < bins.length; ++index) {
    var magnitude = Math.sqrt(real[index] * real[index] + imag[index] * imag[index]);
    bins[index] = bins[index] * smoothing + magnitude * (1 - smoothing);
  }
};

AnalyserNode.prototype.getFloatFrequencyData = function (array) {
  if (this._context && typeof this._context._advanceRealtimeForRead === 'function') {
    this._context._advanceRealtimeForRead();
  }
  var bins = this._magnitudes;
  for (var index = 0; index < array.length; ++index) {
    var magnitude = index < bins.length ? bins[index] : 0;
    if (!(magnitude > 0)) {
      array[index] = -Infinity;
      continue;
    }
    var db = 20 * Math.log10(magnitude);
    array[index] = db < this._minDecibels ? this._minDecibels : db;
  }
};
AnalyserNode.prototype.getByteFrequencyData = function (array) {
  if (this._context && typeof this._context._advanceRealtimeForRead === 'function') {
    this._context._advanceRealtimeForRead();
  }
  var bins = this._magnitudes;
  var range = this._maxDecibels - this._minDecibels;
  for (var index = 0; index < array.length; ++index) {
    var magnitude = index < bins.length ? bins[index] : 0;
    var db = 20 * Math.log10(Math.max(magnitude, 1e-12));
    var normalized = (db - this._minDecibels) / range;
    if (normalized < 0) {
      normalized = 0;
    }
    if (normalized > 1) {
      normalized = 1;
    }
    array[index] = Math.round(normalized * 255);
  }
};
AnalyserNode.prototype.getFloatTimeDomainData = function (array) {
  if (this._context && typeof this._context._advanceRealtimeForRead === 'function') {
    this._context._advanceRealtimeForRead();
  }
  for (var index = 0; index < array.length; ++index) {
    var position = (this._write - array.length + index + this._ring.length) % this._ring.length;
    array[index] = this._ring[position];
  }
};
AnalyserNode.prototype.getByteTimeDomainData = function (array) {
  for (var index = 0; index < array.length; ++index) {
    var position = (this._write - array.length + index + this._ring.length) % this._ring.length;
    var value = this._ring[position];
    if (value < -1) {
      value = -1;
    }
    if (value > 1) {
      value = 1;
    }
    array[index] = Math.round((value + 1) * 127.5);
  }
};

