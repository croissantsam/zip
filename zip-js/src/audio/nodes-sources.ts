interface AudioDestinationNodeState extends AudioNode {}
interface GainNodeState extends AudioScheduledSourceNode {
  __param_gain: AudioParam;
  gain: AudioParam;
  _process(inputs: (Float32Array[] | null)[], outputs: Float32Array[][], start: number, count: number): void;
}
interface ConstantSourceNodeState extends AudioScheduledSourceNode {
  __param_offset: AudioParam;
  offset: AudioParam;
  _process(inputs: (Float32Array[] | null)[], outputs: Float32Array[][], start: number, count: number): void;
}

// ---------------------------------------------------------------------------
// The destination

function AudioDestinationNode(this: AudioDestinationNodeState, context: BaseAudioContext, channels: number, token: unknown): void {
  if (token !== __audioInternal) {
    throw audioTypeError("Illegal constructor");
  }
  AudioNode.call(this, context, 1, 1, channels, 'explicit', 'speakers');
  this._interfaceName = 'AudioDestinationNode';
  this._fixedChannelCountMode = true;
  this._maxChannelCount = MAX_CHANNELS;
}
AudioDestinationNode.prototype = Object.create(AudioNode.prototype);
AudioDestinationNode.prototype.constructor = AudioDestinationNode;
Object.defineProperty(AudioDestinationNode.prototype, 'maxChannelCount', {
  get: function (this: AudioDestinationNodeState) { return this._maxChannelCount; }, configurable: true
});

// ---------------------------------------------------------------------------
// The scheduled source base

function AudioScheduledSourceNode(this: AudioScheduledSourceNode, context: BaseAudioContext, numberOfOutputs: number): void {
  if (new.target !== undefined) {
    throw audioTypeError("Illegal constructor");
  }
  AudioNode.call(this, context, 0, numberOfOutputs, 2, 'max', 'speakers');
  this._started = false;
  this._startFrame = 0;
  this._stopFrame = Infinity;
  this._ended = false;
  this._interfaceName = 'AudioScheduledSourceNode';
}
AudioScheduledSourceNode.prototype = Object.create(AudioNode.prototype);
AudioScheduledSourceNode.prototype.constructor = AudioScheduledSourceNode;
installEventHandlerAttribute(AudioScheduledSourceNode.prototype, 'onended', 'ended');

AudioScheduledSourceNode.prototype.start = function (this: AudioScheduledSourceNode, when?: unknown): void {
  if (this._started) {
    throw audioDomError('InvalidStateError', 'The source has already started');
  }
  var time = when === undefined ? 0 : toFiniteNumber(when, 'The provided time is not finite');
  if (time < 0) {
    throw audioRangeError('The provided time is negative');
  }
  this._started = true;
  this._startFrame = Math.round(time * this._context._sampleRate);
  if (typeof this._context._wakeRealtimePump === 'function') {
    this._context._wakeRealtimePump();
  }
};

AudioScheduledSourceNode.prototype.stop = function (this: AudioScheduledSourceNode, when?: unknown): void {
  if (!this._started) {
    throw audioDomError('InvalidStateError', 'The source has not started');
  }
  var time = when === undefined ? 0 : toFiniteNumber(when, 'The provided time is not finite');
  if (time < 0) {
    throw audioRangeError('The provided time is negative');
  }
  this._stopFrame = Math.ceil(time * this._context._sampleRate);
};

function sourceIsActive(node: AudioScheduledSourceNode, context: BaseAudioContext): boolean {
  if (!node._started || node._ended) {
    return false;
  }
  var start = context._quantumStart;
  var end = start + context._quantum;
  return node._startFrame < end && node._stopFrame > start;
}

// Fires `ended` for every source whose stop frame the quantum passed.
function advanceSources(context: BaseAudioContext, startFrame: number, count: number): void {
  var end = startFrame + count;
  for (var index = 0; index < context._nodes.length; ++index) {
    var node = context._nodes[index]!;
    if (!(node instanceof (AudioScheduledSourceNode as unknown as { new (...args: unknown[]): AudioScheduledSourceNode })) || (node as AudioScheduledSourceNode)._ended || !(node as AudioScheduledSourceNode)._started) {
      continue;
    }
    if (end > (node as AudioScheduledSourceNode)._stopFrame && (node as AudioScheduledSourceNode)._stopFrame >= startFrame - count) {
      endSource(node as AudioScheduledSourceNode);
    }
  }
}

function queueSourceEnded(node: AudioScheduledSourceNode): void {
  Promise.resolve().then(function () {
    var event = new Event('ended');
    node.dispatchEvent(event);
  });
}

function endSource(node: AudioScheduledSourceNode): void {
  if (node._ended) {
    return;
  }
  node._ended = true;
  queueSourceEnded(node);
}

// ---------------------------------------------------------------------------
// Gain

function GainNode(this: GainNodeState, context: BaseAudioContext, options?: unknown): void {
  requireContext(context, 'GainNode');
  AudioNode.call(this, context, 1, 1, 2, 'max', 'speakers');
  this._interfaceName = 'GainNode';
  this['__param_gain'] = audioNewParam(this, 'gain', 1, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
  applyNodeOptions(this, options);
  if (options !== undefined && isObject(options) && hasMember(options, 'gain')) {
    this.gain.value = (options as { gain: number }).gain;
  }
}
GainNode.prototype = Object.create(AudioNode.prototype);
GainNode.prototype.constructor = GainNode;
GainNode.prototype._process = function (this: GainNodeState, inputs: (Float32Array[] | null)[], outputs: Float32Array[][], start: number, count: number): void {
  var input = inputs[0];
  var output = outputs[0]!;
  if (input === null || input === undefined) {
    for (var channel = 0; channel < output.length; ++channel) {
      output[channel]!.fill(0);
    }
    return;
  }
  var rate = this._context._sampleRate;
  for (var channel = 0; channel < output.length; ++channel) {
    var from = input[Math.min(channel, input.length - 1)]!;
    var into = output[channel]!;
    for (var index = 0; index < count; ++index) {
      var gain = this.gain.sampleValue(index, rate);
      into[index] = f32(into[index]! + f32(from[index]! * gain));
    }
  }
};

// ---------------------------------------------------------------------------
// Constant source

function ConstantSourceNode(this: ConstantSourceNodeState, context: BaseAudioContext, options?: unknown): void {
  requireContext(context, 'ConstantSourceNode');
  AudioScheduledSourceNode.call(this, context, 1);
  this._interfaceName = 'ConstantSourceNode';
  this['__param_offset'] = audioNewParam(this, 'offset', 1, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
  applyNodeOptions(this, options);
  if (options !== undefined && isObject(options) && hasMember(options, 'offset')) {
    this.offset.value = (options as { offset: number }).offset;
  }
}
ConstantSourceNode.prototype = Object.create(AudioScheduledSourceNode.prototype);
ConstantSourceNode.prototype.constructor = ConstantSourceNode;
ConstantSourceNode.prototype._process = function (this: ConstantSourceNodeState, inputs: (Float32Array[] | null)[], outputs: Float32Array[][], start: number, count: number): void {
  if (!this._started || outputs[0]!.length === 0) {
    return;
  }
  var output = outputs[0]!;
  var rate = this._context._sampleRate;
  for (var index = 0; index < count; ++index) {
    var frame = start + index;
    if (frame < this._startFrame || frame >= this._stopFrame) {
      continue;
    }
    var value = this.offset.sampleValue(index, rate);
    output[0]![index] = f32(output[0]![index]! + value);
  }
};

// ---------------------------------------------------------------------------
// Buffer source

