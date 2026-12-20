// The Web Audio nodes: the graph base, the sources, the filters and the
// processing each node does for one render quantum. A node reads and writes
// `Float32Array`s the realm owns; nothing here touches a device.

// ---------------------------------------------------------------------------
// The node base

interface AudioNodeConnection {
  node: AudioNode;
  output: number;
}
interface AudioListenerState {
  _params: AudioParam[];
}
interface BaseAudioContext {
  _nodes: AudioNode[];
  _sampleRate: number;
  _renderTime: number;
  _quantumStart: number;
  _quantum: number;
  _frame: number;
  _inRender: boolean;
  _visiting: unknown;
  _stack: unknown[];
  _cycleMuted: unknown;
  listener: AudioListenerState | null;
  _advanceRealtimeForRead: (...args: unknown[]) => unknown;
  _wakeRealtimePump: (...args: unknown[]) => unknown;
}
interface AudioNode {
  _context: BaseAudioContext;
  _inputs: AudioNodeConnection[][];
  _numberOfInputs: number;
  _params: AudioParam[];
}
interface AudioParam {
  _context: BaseAudioContext;
  _inputs: AudioNodeConnection[];
  _node: AudioNode;
  _numberOfInputs: number;
}
interface AudioScheduledSourceNode {
  _ended: boolean;
  _started: boolean;
  _stopFrame: number;
}

function AudioNode(context, numberOfInputs, numberOfOutputs, channelCount, mode, interpretation) {
  if (new.target !== undefined) {
    throw audioTypeError("Illegal constructor");
  }
  if (!(context instanceof BaseAudioContext)) {
    throw audioTypeError("Failed to construct 'AudioNode': the provided value is not of type 'BaseAudioContext'");
  }
  this._context = context;
  this._numberOfInputs = numberOfInputs;
  this._numberOfOutputs = numberOfOutputs;
  this._channelCount = channelCount;
  this._channelCountMode = mode;
  this._channelInterpretation = interpretation;
  this._inputs = [];
  this._outputs = [];
  this._params = [];
  for (var index = 0; index < numberOfInputs; ++index) {
    this._inputs.push([]);
  }
  for (var output = 0; output < numberOfOutputs; ++output) {
    this._outputs.push([]);
  }
  // The rendered channels of the last quantum, by output index.
  this._rendered = [];
  (context as BaseAudioContext)._nodes.push(this);
}
AudioNode.prototype = Object.create(EventTarget.prototype);
AudioNode.prototype.constructor = AudioNode;

Object.defineProperty(AudioNode.prototype, 'context', {
  get: function () { return this._context; }, configurable: true
});
Object.defineProperty(AudioNode.prototype, 'numberOfInputs', {
  get: function () { return this._numberOfInputs; }, configurable: true
});
Object.defineProperty(AudioNode.prototype, 'numberOfOutputs', {
  get: function () { return this._numberOfOutputs; }, configurable: true
});
Object.defineProperty(AudioNode.prototype, 'channelCount', {
  get: function () { return this._channelCount; },
  set: function (value) {
    var count = toULong(value);
    var limit = this._maxChannelCount === undefined ? MAX_CHANNELS : this._maxChannelCount;
    if (count < 1) {
      throw audioDomError('NotSupportedError', 'The channel count is out of range');
    }
    if (count > limit) {
      if (this._interfaceName === 'AudioDestinationNode') {
        throw audioDomError('IndexSizeError', 'The channel count is above the maximum');
      }
      throw audioDomError('NotSupportedError', 'The channel count is above the maximum');
    }
    if (this._fixedChannelCount && count !== this._channelCount) {
      throw audioDomError('InvalidStateError', 'The channel count is fixed');
    }
    this._channelCount = count;
  },
  configurable: true
});
Object.defineProperty(AudioNode.prototype, 'channelCountMode', {
  get: function () { return this._channelCountMode; },
  set: function (value) {
    if (value !== 'max' && value !== 'clamped-max' && value !== 'explicit') {
      return;
    }
    if (this._fixedChannelCountMode && value !== this._channelCountMode) {
      throw audioDomError('InvalidStateError', 'The channel count mode is fixed');
    }
    if (this._forbiddenChannelCountModes !== undefined && this._forbiddenChannelCountModes[value] === true) {
      throw audioDomError('NotSupportedError', 'The channel count mode is not supported');
    }
    this._channelCountMode = value;
  },
  configurable: true
});
Object.defineProperty(AudioNode.prototype, 'channelInterpretation', {
  get: function () { return this._channelInterpretation; },
  set: function (value) {
    if (value !== 'speakers' && value !== 'discrete') {
      return;
    }
    if (this._fixedChannelInterpretation && value !== this._channelInterpretation) {
      throw audioDomError('InvalidStateError', 'The channel interpretation is fixed');
    }
    this._channelInterpretation = value;
  },
  configurable: true
});

AudioNode.prototype.connect = function (destination, output, input) {
  var from = output === undefined ? 0 : toULong(output);
  if (destination instanceof (AudioParam as unknown as { new (...args: unknown[]): AudioParam })) {
    if (input !== undefined) {
      throw audioTypeError('An AudioParam destination takes no input index');
    }
    var owner = destination._node;
    if (owner && owner._context && owner._context !== this._context) {
      throw audioDomError('InvalidAccessError', 'The nodes belong to different contexts');
    }
    if (from >= this._numberOfOutputs) {
      throw audioDomError('IndexSizeError', 'The output index is out of range');
    }
    destination._inputs.push({ node: this, output: from });
    return undefined;
  }
  if (!(destination instanceof (AudioNode as unknown as { new (...args: unknown[]): AudioNode }))) {
    throw audioTypeError('The destination is not an AudioNode or an AudioParam');
  }
  if (destination._context !== this._context) {
    throw audioDomError('InvalidAccessError', 'The nodes belong to different contexts');
  }
  var to = input === undefined ? 0 : toULong(input);
  if (from >= this._numberOfOutputs) {
    throw audioDomError('IndexSizeError', 'The output index is out of range');
  }
  if (to >= destination._numberOfInputs) {
    throw audioDomError('IndexSizeError', 'The input index is out of range');
  }
  destination._inputs[to].push({ node: this, output: from });
  return destination;
};

// Removes every connection that leaves this node, optionally limited to one
// output. The walk covers node inputs and the input lists of every
// `AudioParam` in the context.
AudioNode.prototype._disconnectAll = function (outputIndex) {
  var context = this._context;
  var self = this;
  function matches(entry) {
    return entry.node === self && (outputIndex === null || entry.output === outputIndex);
  }
  function prune(list) {
    for (var index = list.length - 1; index >= 0; --index) {
      if (matches(list[index])) {
        list.splice(index, 1);
      }
    }
  }
  for (var target = 0; target < context._nodes.length; ++target) {
    var node = context._nodes[target];
    for (var slot = 0; slot < node._inputs.length; ++slot) {
      prune(node._inputs[slot]);
    }
    for (var p = 0; p < node._params.length; ++p) {
      prune(node._params[p]._inputs);
    }
  }
  if (context.listener && context.listener._params) {
    for (var l = 0; l < context.listener._params.length; ++l) {
      prune(context.listener._params[l]._inputs);
    }
  }
};

AudioNode.prototype.disconnect = function (destination, output, input) {
  if (destination === undefined) {
    this._disconnectAll(null);
    return;
  }
  if (typeof destination === 'number') {
    var only = toULong(destination);
    if (only >= this._numberOfOutputs) {
      throw audioDomError('IndexSizeError', 'The output index is out of range');
    }
    this._disconnectAll(only);
    return;
  }
  if (destination instanceof (AudioParam as unknown as { new (...args: unknown[]): AudioParam })) {
    var owner = destination._node;
    if (owner && owner._context && owner._context !== this._context) {
      throw audioDomError('InvalidAccessError', 'The nodes belong to different contexts');
    }
    var outParam = output === undefined ? null : toULong(output);
    if (outParam !== null && outParam >= this._numberOfOutputs) {
      throw audioDomError('IndexSizeError', 'The output index is out of range');
    }
    var removedParam = false;
    for (var index = destination._inputs.length - 1; index >= 0; --index) {
      var entry = destination._inputs[index];
      if (entry.node === this && (outParam === null || entry.output === outParam)) {
        destination._inputs.splice(index, 1);
        removedParam = true;
      }
    }
    if (!removedParam) {
      throw audioDomError('InvalidAccessError', 'The nodes are not connected');
    }
    return;
  }
  if (!(destination instanceof (AudioNode as unknown as { new (...args: unknown[]): AudioNode }))) {
    throw audioTypeError('The destination is not an AudioNode or an AudioParam');
  }
  if (destination._context !== this._context) {
    throw audioDomError('InvalidAccessError', 'The nodes belong to different contexts');
  }
  var outNode = output === undefined ? null : toULong(output);
  var inNode = input === undefined ? null : toULong(input);
  if (outNode !== null && outNode >= this._numberOfOutputs) {
    throw audioDomError('IndexSizeError', 'The output index is out of range');
  }
  if (inNode !== null && inNode >= destination._numberOfInputs) {
    throw audioDomError('IndexSizeError', 'The input index is out of range');
  }
  var removedNode = false;
  for (var slot = 0; slot < destination._inputs.length; ++slot) {
    if (inNode !== null && slot !== inNode) {
      continue;
    }
    var list = destination._inputs[slot];
    for (var i = list.length - 1; i >= 0; --i) {
      var item = list[i];
      if (item.node === this && (outNode === null || item.output === outNode)) {
        list.splice(i, 1);
        removedNode = true;
      }
    }
  }
  if (!removedNode) {
    throw audioDomError('InvalidAccessError', 'The nodes are not connected');
  }
};

Object.defineProperty(AudioNode.prototype, Symbol.toStringTag, {
  get: function () {
    return this._interfaceName || 'AudioNode';
  }, configurable: true
});

// A dictionary member of an enum type: the conversion throws, while an
// assignment to the attribute ignores a value the enum does not hold.
function checkEnum(value, valid, name) {
  if (valid[value] !== true) {
    throw audioTypeError("The provided value '" + value + "' is not a valid " + name);
  }
  return value;
}

var CHANNEL_MODES = { max: true, 'clamped-max': true, explicit: true };
var CHANNEL_INTERPRETATIONS = { speakers: true, discrete: true };

// Reads the `AudioNodeOptions` dictionary in specification order.
function applyNodeOptions(node, options) {
  if (options === undefined || options === null) {
    return;
  }
  if (!isObject(options)) {
    throw audioTypeError("Failed to construct the node: the provided value is not of type 'AudioNodeOptions'");
  }
  if (hasMember(options, 'channelCount') && options.channelCount !== undefined) {
    node.channelCount = options.channelCount;
  }
  if (hasMember(options, 'channelCountMode') && options.channelCountMode !== undefined) {
    checkEnum(options.channelCountMode, CHANNEL_MODES, 'channel count mode');
    node.channelCountMode = options.channelCountMode;
  }
  if (hasMember(options, 'channelInterpretation') && options.channelInterpretation !== undefined) {
    checkEnum(options.channelInterpretation, CHANNEL_INTERPRETATIONS, 'channel interpretation');
    node.channelInterpretation = options.channelInterpretation;
  }
}

function requireContext(context, name) {
  if (!(context instanceof BaseAudioContext)) {
    throw audioTypeError("Failed to construct '" + name + "': the provided value is not of type 'BaseAudioContext'");
  }
}

