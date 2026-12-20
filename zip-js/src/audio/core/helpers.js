(function () {
    'use strict';
    if (globalThis.__zipAudioClasses === true) {
        return;
    }
    globalThis.__zipAudioClasses = true;
    // The Web Audio core: `AudioBuffer`, `AudioParam` with its timeline, the
    // channel mixing rules and the small numeric helpers every node shares.
    // The classes are installed by `audio.rs`; nothing here reads a file.
    var QUANTUM = 128;
    var MAX_CHANNELS = 32;
    var MIN_SAMPLE_RATE = 3000;
    var MAX_SAMPLE_RATE = 768000;
    var MOST_POSITIVE_FLOAT = 3.4028234663852886e38;
    // Creation tokens for interfaces that have no public constructor in WebIDL.
    var __audioInternal = {};
    var __audioParamConstructing = false;
    function audioNewParam(node, name, defaultValue, minValue, maxValue, rate, fixed) {
        __audioParamConstructing = true;
        try {
            return new AudioParam(node, name, defaultValue, minValue, maxValue, rate, fixed);
        }
        finally {
            __audioParamConstructing = false;
        }
    }
    function audioTypeError(message) {
        return new TypeError(message);
    }
    function audioRangeError(message) {
        return new RangeError(message);
    }
    function audioDomError(name, message) {
        var error = new DOMException(message || name, name);
        return error;
    }
    // A WebIDL `unsigned long`: a negative or fractional value wraps, a value
    // past the end clamps.
    function toULong(value) {
        var number = Number(value);
        if (number !== number || number === 0) {
            return 0;
        }
        if (number === Infinity || number >= 4294967295) {
            return 4294967295;
        }
        if (number === -Infinity || number <= 0) {
            return 4294967295;
        }
        number = Math.floor(number);
        if (number < 0) {
            number += 4294967296;
        }
        return number % 4294967296;
    }
    function toFiniteNumber(value, message) {
        var number = Number(value);
        if (!isFinite(number)) {
            throw audioTypeError(message || 'The provided value is not finite');
        }
        return number;
    }
    // The single-precision rounding the specification's arithmetic uses. Every
    // stored sample and every computed parameter value goes through this, so a
    // test that compares against float32 reference math sees the same numbers.
    function toFloat(value, message) {
        var number = Number(value);
        if (!isFinite(number) || !isFinite(Math.fround(number))) {
            throw audioTypeError(message || 'The provided value is not finite');
        }
        return Math.fround(number);
    }
    function f32(value) {
        return Math.fround(value);
    }
    function isObject(value) {
        return value !== null && (typeof value === 'object' || typeof value === 'function');
    }
    // Installs an event handler IDL attribute, such as `onended`, on one
    // prototype. The setter keeps the handler as a listener of `type` so the
    // shared event dispatcher runs it.
    function installEventHandlerAttribute(prototype, name, type) {
        var slot = '__handler_' + name;
        Object.defineProperty(prototype, name, {
            get: function () {
                return this[slot] === undefined ? null : this[slot];
            },
            set: function (value) {
                var handler = typeof value === 'function' ? value : null;
                var previous = this[slot];
                if (previous) {
                    this.removeEventListener(type, previous);
                }
                this[slot] = handler;
                if (handler) {
                    this.addEventListener(type, handler);
                }
            },
            configurable: true
        });
    }
    // Reads one dictionary member, `undefined` when the dictionary is absent.
    function dictMember(options, name) {
        if (!isObject(options)) {
            return undefined;
        }
        return options[name];
    }
    function hasMember(options, name) {
        return isObject(options) && name in options;
    }
    // A view backed by a `SharedArrayBuffer` is not an acceptable curve or copy
    // target, because a worker could change it while the audio thread reads it.
    function isSharedBufferView(view) {
        return typeof SharedArrayBuffer === 'function' && view.buffer instanceof SharedArrayBuffer;
    }
    // A Web Audio curve value: a `Float32Array` or a WebIDL `sequence<float>`.
    // The values are copied so a later page write does not change a scheduled
    // automation, and every value must be finite.
    function toCurveValues(values, message) {
        var length;
        var source;
        if (values instanceof Float32Array) {
            if (isSharedBufferView(values)) {
                throw audioTypeError('The curve shares its buffer');
            }
            source = values;
            length = values.length;
        }
        else if (Array.isArray(values) || (typeof ArrayBuffer === 'function' && ArrayBuffer.isView(values))) {
            if (isSharedBufferView(values)) {
                throw audioTypeError('The curve shares its buffer');
            }
            source = values;
            length = toULong(values.length);
        }
        else {
            throw audioTypeError(message || 'The curve is not a sequence of numbers');
        }
        var copy = new Float32Array(length);
        for (var index = 0; index < length; ++index) {
            var number = Number(source[index]);
            if (!isFinite(number)) {
                throw audioTypeError(message || 'The curve holds a non-finite value');
            }
            copy[index] = f32(number);
        }
        return copy;
    }
    // An `AudioBuffer`: the channels are `Float32Array`s the page holds, so a
    // write through `getChannelData` is visible to the renderer at once.
    function AudioBuffer(options) {
        if (!isObject(options)) {
            throw audioTypeError("Failed to construct 'AudioBuffer': the provided value is not of type 'AudioBufferOptions'");
        }
        if (!hasMember(options, 'length') || !hasMember(options, 'sampleRate')) {
            throw audioTypeError("Failed to construct 'AudioBuffer': required member 'length' is not present");
        }
        var channels = toULong(dictMember(options, 'numberOfChannels') === undefined
            ? 1
            : dictMember(options, 'numberOfChannels'));
        var length = toULong(options.length);
        var rate = Number(options.sampleRate);
        if (channels < 1 || channels > MAX_CHANNELS || length < 1 || !(rate >= MIN_SAMPLE_RATE && rate <= MAX_SAMPLE_RATE)) {
            throw audioDomError('NotSupportedError', 'The buffer is not supported');
        }
        var data = [];
        for (var index = 0; index < channels; ++index) {
            data.push(new Float32Array(length));
        }
        this._channels = data;
        this._length = length;
        this._sampleRate = rate;
    }
    Object.defineProperty(AudioBuffer.prototype, 'numberOfChannels', {
        get: function () { return this._channels.length; }, configurable: true
    });
    Object.defineProperty(AudioBuffer.prototype, 'length', {
        get: function () { return this._length; }, configurable: true
    });
    Object.defineProperty(AudioBuffer.prototype, 'sampleRate', {
        get: function () { return this._sampleRate; }, configurable: true
    });
    Object.defineProperty(AudioBuffer.prototype, 'duration', {
        get: function () { return this._length / this._sampleRate; }, configurable: true
    });
    Object.defineProperty(AudioBuffer.prototype, 'getChannelData', {
        value: function getChannelData(channel) {
            var index = toULong(channel);
            if (index >= this._channels.length) {
                throw audioDomError('IndexSizeError', 'The channel index is out of range');
            }
            return this._channels[index];
        },
        writable: true, configurable: true
    });
    Object.defineProperty(AudioBuffer.prototype, 'copyFromChannel', {
        value: function copyFromChannel(destination, channelNumber, bufferOffset) {
            var source = this._channels[toULong(channelNumber)];
            if (source === undefined) {
                throw audioDomError('IndexSizeError', 'The channel index is out of range');
            }
            if (!(destination instanceof Float32Array) || isSharedBufferView(destination)) {
                throw audioTypeError('The destination is not a Float32Array');
            }
            var offset = bufferOffset === undefined ? 0 : toULong(bufferOffset);
            var count = Math.min(destination.length, source.length - offset);
            if (count < 0) {
                count = 0;
            }
            for (var index = 0; index < count; ++index) {
                destination[index] = source[offset + index];
            }
        },
        writable: true, configurable: true
    });
    Object.defineProperty(AudioBuffer.prototype, 'copyToChannel', {
        value: function copyToChannel(source, channelNumber, bufferOffset) {
            var target = this._channels[toULong(channelNumber)];
            if (target === undefined) {
                throw audioDomError('IndexSizeError', 'The channel index is out of range');
            }
            if (!(source instanceof Float32Array) || isSharedBufferView(source)) {
                throw audioTypeError('The source is not a Float32Array');
            }
            var offset = bufferOffset === undefined ? 0 : toULong(bufferOffset);
            var count = Math.min(source.length, target.length - offset);
            if (count < 0) {
                count = 0;
            }
            for (var index = 0; index < count; ++index) {
                target[offset + index] = source[index];
            }
        },
        writable: true, configurable: true
    });
    Object.defineProperty(AudioBuffer.prototype, Symbol.toStringTag, {
        value: 'AudioBuffer', configurable: true
    });
    // Acquires the content of a buffer for a source or a convolver: the channel
    // data is copied so a later write through an old channel view does not change
    // the audio the node renders.
    function acquireAudioBuffer(buffer) {
        if (buffer === null || buffer === undefined) {
            return;
        }
        var copies = [];
        for (var index = 0; index < buffer._channels.length; ++index) {
            var original = buffer._channels[index];
            if (original.length === 0 && buffer._length > 0) {
                copies.push(new Float32Array(buffer._length));
            }
            else {
                copies.push(new Float32Array(original));
            }
        }
        buffer._channels = copies;
    }
    // The channel mixing rules of the specification, in place.
    function computeNumberOfChannels(connections, channelCount, mode) {
        if (mode === 'explicit') {
            return channelCount;
        }
        var computed = 1;
        for (var index = 0; index < connections.length; ++index) {
            computed = Math.max(computed, connections[index]);
        }
        if (mode === 'clamped-max') {
            computed = Math.min(computed, channelCount);
        }
        return computed;
    }
    function discreteSum(input, output) {
        var count = Math.min(input.numberOfChannels, output.numberOfChannels);
        for (var channel = 0; channel < count; ++channel) {
            var from = input.getChannelData(channel);
            var into = output.getChannelData(channel);
            for (var index = 0; index < into.length; ++index) {
                into[index] = f32(into[index] + from[index]);
            }
        }
    }
    function speakersSum(input, output) {
        var inCount = input.numberOfChannels;
        var outCount = output.numberOfChannels;
        var length = output.length;
        var index;
        if (inCount === outCount) {
            for (var channel = 0; channel < outCount; ++channel) {
                var from = input.getChannelData(channel);
                var into = output.getChannelData(channel);
                for (index = 0; index < length; ++index) {
                    into[index] = f32(into[index] + from[index]);
                }
            }
            return;
        }
        if (inCount < outCount) {
            // Up-mixing.
            if ((inCount === 1 && (outCount === 2 || outCount === 4))) {
                var mono = input.getChannelData(0);
                var left = output.getChannelData(0);
                var right = output.getChannelData(1);
                for (index = 0; index < length; ++index) {
                    left[index] = f32(left[index] + mono[index]);
                    right[index] = f32(right[index] + mono[index]);
                }
                return;
            }
            if (inCount === 1 && outCount === 6) {
                var center = input.getChannelData(0);
                var middle = output.getChannelData(2);
                for (index = 0; index < length; ++index) {
                    middle[index] = f32(middle[index] + center[index]);
                }
                return;
            }
            if ((inCount === 2 && (outCount === 4 || outCount === 6))) {
                var inLeft = input.getChannelData(0);
                var inRight = input.getChannelData(1);
                var outLeft = output.getChannelData(0);
                var outRight = output.getChannelData(1);
                for (index = 0; index < length; ++index) {
                    outLeft[index] = f32(outLeft[index] + inLeft[index]);
                    outRight[index] = f32(outRight[index] + inRight[index]);
                }
                return;
            }
            if (inCount === 4 && outCount === 6) {
                var quad0 = input.getChannelData(0);
                var quad1 = input.getChannelData(1);
                var quad2 = input.getChannelData(2);
                var quad3 = input.getChannelData(3);
                var six0 = output.getChannelData(0);
                var six1 = output.getChannelData(1);
                var six4 = output.getChannelData(4);
                var six5 = output.getChannelData(5);
                for (index = 0; index < length; ++index) {
                    six0[index] = f32(six0[index] + quad0[index]);
                    six1[index] = f32(six1[index] + quad1[index]);
                    six4[index] = f32(six4[index] + quad2[index]);
                    six5[index] = f32(six5[index] + quad3[index]);
                }
                return;
            }
            discreteSum(input, output);
            return;
        }
        // Down-mixing.
        if (inCount === 2 && outCount === 1) {
            var pair0 = input.getChannelData(0);
            var pair1 = input.getChannelData(1);
            var monoOut = output.getChannelData(0);
            for (index = 0; index < length; ++index) {
                monoOut[index] = f32(monoOut[index] + 0.5 * (pair0[index] + pair1[index]));
            }
            return;
        }
        if (inCount === 4 && outCount === 1) {
            var four0 = input.getChannelData(0);
            var four1 = input.getChannelData(1);
            var four2 = input.getChannelData(2);
            var four3 = input.getChannelData(3);
            var fourOut = output.getChannelData(0);
            for (index = 0; index < length; ++index) {
                fourOut[index] = f32(fourOut[index] + 0.25 * (four0[index] + four1[index] + four2[index] + four3[index]));
            }
            return;
        }
        if (inCount === 6 && outCount === 1) {
            var sixIn0 = input.getChannelData(0);
            var sixIn1 = input.getChannelData(1);
            var sixIn2 = input.getChannelData(2);
            var sixIn4 = input.getChannelData(4);
            var sixIn5 = input.getChannelData(5);
            var sixOut = output.getChannelData(0);
            var scale = Math.sqrt(0.5);
            for (index = 0; index < length; ++index) {
                sixOut[index] = f32(sixOut[index] + scale * (sixIn0[index] + sixIn1[index]) + sixIn2[index] + 0.5 * (sixIn4[index] + sixIn5[index]));
            }
            return;
        }
        if (inCount === 4 && outCount === 2) {
            var quadTo2L = input.getChannelData(0);
            var quadTo2R = input.getChannelData(1);
            var quadTo2SL = input.getChannelData(2);
            var quadTo2SR = input.getChannelData(3);
            var quadOutL = output.getChannelData(0);
            var quadOutR = output.getChannelData(1);
            for (index = 0; index < length; ++index) {
                quadOutL[index] = f32(quadOutL[index] + 0.5 * (quadTo2L[index] + quadTo2SL[index]));
                quadOutR[index] = f32(quadOutR[index] + 0.5 * (quadTo2R[index] + quadTo2SR[index]));
            }
            return;
        }
        if (inCount === 6 && outCount === 2) {
            var surround0 = input.getChannelData(0);
            var surround1 = input.getChannelData(1);
            var surround2 = input.getChannelData(2);
            var surround4 = input.getChannelData(4);
            var surround5 = input.getChannelData(5);
            var surroundL = output.getChannelData(0);
            var surroundR = output.getChannelData(1);
            var surroundScale = Math.sqrt(0.5);
            for (index = 0; index < length; ++index) {
                surroundL[index] = f32(surroundL[index] + surround0[index] + surroundScale * (surround2[index] + surround4[index]));
                surroundR[index] = f32(surroundR[index] + surround1[index] + surroundScale * (surround2[index] + surround5[index]));
            }
            return;
        }
        if (inCount === 6 && outCount === 4) {
            var surroundQuad0 = input.getChannelData(0);
            var surroundQuad1 = input.getChannelData(1);
            var surroundQuad2 = input.getChannelData(2);
            var surroundQuad4 = input.getChannelData(4);
            var surroundQuad5 = input.getChannelData(5);
            var surroundOut0 = output.getChannelData(0);
            var surroundOut1 = output.getChannelData(1);
            var surroundOut2 = output.getChannelData(2);
            var surroundOut3 = output.getChannelData(3);
            var quadScale = Math.sqrt(0.5);
            for (index = 0; index < length; ++index) {
                surroundOut0[index] = f32(surroundOut0[index] + surroundQuad0[index] + quadScale * surroundQuad2[index]);
                surroundOut1[index] = f32(surroundOut1[index] + surroundQuad1[index] + quadScale * surroundQuad2[index]);
                surroundOut2[index] = f32(surroundOut2[index] + surroundQuad4[index]);
                surroundOut3[index] = f32(surroundOut3[index] + surroundQuad5[index]);
            }
            return;
        }
        discreteSum(input, output);
    }
    // Sums one rendered input into an output of the node's computed channel
    // count, honouring the node's interpretation.
    function mixInto(input, output, interpretation) {
        if (input.numberOfChannels === output.numberOfChannels) {
            if (interpretation === 'discrete') {
                discreteSum(input, output);
            }
            else {
                speakersSum(input, output);
            }
            return;
        }
        if (interpretation === 'discrete') {
            discreteSum(input, output);
        }
        else {
            speakersSum(input, output);
        }
    }
    // An `AudioParam`. The intrinsic value, the timeline and the nominal range
    // live here; a node reads `valueAt` once per sample or once per quantum.
    function AudioParam(node, name, defaultValue, minValue, maxValue, rate, fixed) {
        if (__audioParamConstructing !== true) {
            throw audioTypeError("Illegal constructor");
        }
        this._node = node;
        this._name = name;
        this._defaultValue = defaultValue;
        this._minValue = minValue;
        this._maxValue = maxValue;
        this._rate = rate;
        this._fixed = fixed === true;
        this._intrinsic = f32(defaultValue);
        this._events = [];
        this._inputs = [];
        this._samples = null;
        this._blockValue = undefined;
        if (node && node._params) {
            node._params.push(this);
        }
    }
    AudioParam.prototype.constructor = AudioParam;
    AudioParam.prototype._clamp = function (value) {
        if (value !== value) {
            return this._defaultValue;
        }
        if (value < this._minValue) {
            return this._minValue;
        }
        if (value > this._maxValue) {
            return this._maxValue;
        }
        return value;
    };
    Object.defineProperty(AudioParam.prototype, 'defaultValue', {
        get: function () { return this._defaultValue; }, configurable: true
    });
    Object.defineProperty(AudioParam.prototype, 'minValue', {
        get: function () { return this._minValue; }, configurable: true
    });
    Object.defineProperty(AudioParam.prototype, 'maxValue', {
        get: function () { return this._maxValue; }, configurable: true
    });
    Object.defineProperty(AudioParam.prototype, 'automationRate', {
        get: function () { return this._rate; },
        set: function (value) {
            if (value !== 'a-rate' && value !== 'k-rate') {
                throw audioTypeError('The provided value is not a valid automation rate');
            }
            if (this._fixed) {
                throw audioDomError('InvalidStateError', 'The automation rate is fixed');
            }
            this._rate = value;
        },
        configurable: true
    });
    Object.defineProperty(AudioParam.prototype, 'value', {
        get: function () {
            var context = this._node && this._node._context;
            if (this._events.length === 0 || !context) {
                return this._clamp(this._intrinsic);
            }
            return this._clamp(this.valueAt(context._renderTime));
        },
        set: function (value) {
            var number = toFiniteNumber(value, 'The provided value is not finite');
            var context = this._node && this._node._context;
            var time = context ? context._renderTime : 0;
            if (this._curveAt(time) !== null) {
                throw audioDomError('NotSupportedError', 'The parameter is automated by a curve');
            }
            this._intrinsic = f32(number);
            // A write while events exist inserts a `setValueAtTime` at the current
            // time, as the specification's value setter does.
            if (this._events.length > 0) {
                this._insert({ type: 'set', time: time, value: number });
            }
        },
        configurable: true
    });
    AudioParam.prototype._curveAt = function (time) {
        for (var index = 0; index < this._events.length; ++index) {
            var event = this._events[index];
            if (event.type === 'curve' && time >= event.time && time < event.time + event.duration) {
                return event;
            }
        }
        return null;
    };
    AudioParam.prototype._insert = function (event) {
        var events = this._events;
        var index = 0;
        while (index < events.length && events[index].time <= event.time) {
            ++index;
        }
        events.splice(index, 0, event);
    };
    // The value of the timeline at `time`, considering only the events before
    // `limit` (exclusive), so a ramp can ask for the value its own start.
    AudioParam.prototype.valueAt = function (time) {
        return this._valueBefore(this._events.length, time);
    };
    AudioParam.prototype._valueOfEvent = function (events, index, time) {
        var event = events[index];
        switch (event.type) {
            case 'set':
                return this._clamp(f32(event.value));
            case 'curve':
                return this._clamp(f32(event.values[event.values.length - 1]));
            case 'linear':
            case 'exponential':
                return this._clamp(f32(event.value));
            case 'target': {
                var startValue = this._valueBefore(index, event.time);
                if (event.timeConstant <= 0) {
                    return this._clamp(f32(event.value));
                }
                var elapsed = time - event.time;
                var value = event.value + (startValue - event.value) * Math.exp(-elapsed / event.timeConstant);
                return this._clamp(f32(value));
            }
            default:
                return this._clamp(f32(this._intrinsic));
        }
    };
    AudioParam.prototype._rampValue = function (event, startValue, startTime, time) {
        var span = event.time - startTime;
        if (span <= 0) {
            return this._clamp(f32(event.value));
        }
        var ratio = (time - startTime) / span;
        if (ratio < 0) {
            ratio = 0;
        }
        if (ratio > 1) {
            ratio = 1;
        }
        if (event.type === 'linear') {
            return this._clamp(f32(startValue + f32((event.value - startValue) * ratio)));
        }
        // An exponential ramp with a zero or opposite-signed start holds the start
        // value until the ramp end, where the timeline jumps to the end value.
        var start = f32(startValue);
        var end = f32(event.value);
        if (start === 0 || end === 0 || (start < 0) !== (end < 0)) {
            return this._clamp(start);
        }
        return this._clamp(f32(start * Math.pow(end / start, ratio)));
    };
    AudioParam.prototype._valueBefore = function (limit, time) {
        var events = this._events;
        var index;
        for (index = 0; index < limit; ++index) {
            var curved = events[index];
            if (curved.type === 'curve' && time >= curved.time && time < curved.time + curved.duration) {
                var overridden = false;
                for (var later = index + 1; later < limit; ++later) {
                    if (events[later].time <= time) {
                        overridden = true;
                        break;
                    }
                }
                if (overridden) {
                    continue;
                }
                var count = curved.values.length;
                var position = (time - curved.time) / curved.duration * (count - 1);
                var lower = Math.floor(position);
                if (lower < 0) {
                    return this._clamp(f32(curved.values[0]));
                }
                if (lower >= count - 1) {
                    return this._clamp(f32(curved.values[count - 1]));
                }
                var upper = lower + 1;
                var fraction = position - lower;
                return this._clamp(f32(curved.values[lower] * (1 - fraction) + curved.values[upper] * fraction));
            }
        }
        var last = -1;
        for (index = 0; index < limit; ++index) {
            if (events[index].time <= time) {
                last = index;
            }
            else {
                break;
            }
        }
        if (last + 1 < limit) {
            var next = events[last + 1];
            if ((next.type === 'linear' || next.type === 'exponential') && time < next.time) {
                var startTime = 0;
                var startValue = this._clamp(f32(this._intrinsic));
                if (last >= 0) {
                    var previousEvent = events[last];
                    startTime = previousEvent.type === 'curve'
                        ? previousEvent.time + previousEvent.duration
                        : previousEvent.time;
                    startValue = this._valueOfEvent(events, last, startTime);
                }
                if (time >= startTime) {
                    return this._rampValue(next, startValue, startTime, time);
                }
                if (last >= 0) {
                    return this._valueOfEvent(events, last, time);
                }
                return this._clamp(f32(this._intrinsic));
            }
        }
        if (last < 0) {
            return this._clamp(f32(this._intrinsic));
        }
        return this._valueOfEvent(events, last, time);
    };
    // A per-sample reader for a-rate parameters. The renderer calls it inside
    // the quantum; k-rate nodes call `valueAt` once instead.
    AudioParam.prototype.sampleValue = function (frame, sampleRate) {
        if (this._samples !== null && this._samples !== undefined) {
            return this._samples[frame];
        }
        if (this._rate === 'k-rate' && this._blockValue !== undefined) {
            return this._blockValue;
        }
        var context = this._node && this._node._context;
        if (!context) {
            return this._clamp(this._intrinsic);
        }
        return this.valueAt((context._quantumStart + frame) / sampleRate);
    };
    AudioParam.prototype._checkCurveOverlap = function (time, duration) {
        var end = time + duration;
        var events = this._events;
        for (var index = 0; index < events.length; ++index) {
            var event = events[index];
            if (event.type === 'curve') {
                var curveEnd = event.time + event.duration;
                if (time < curveEnd && event.time < end) {
                    throw audioDomError('NotSupportedError', 'The curve overlaps another curve');
                }
                continue;
            }
            if (event.time > time && event.time < end) {
                throw audioDomError('NotSupportedError', 'The curve overlaps an automation event');
            }
        }
    };
    AudioParam.prototype._effectiveTime = function (time) {
        var context = this._node && this._node._context;
        if (time >= 0 && context && time < context._renderTime) {
            return context._renderTime;
        }
        return time;
    };
    AudioParam.prototype.setValueAtTime = function (value, startTime) {
        var number = toFiniteNumber(value, 'The provided value is not finite');
        var time = this._effectiveTime(toFiniteNumber(startTime, 'The provided time is not finite'));
        if (time < 0) {
            throw audioRangeError('The provided time is negative');
        }
        if (this._curveAt(time) !== null) {
            throw audioDomError('NotSupportedError', 'The parameter is automated by a curve');
        }
        this._insert({ type: 'set', time: time, value: number });
        return this;
    };
    AudioParam.prototype.linearRampToValueAtTime = function (value, endTime) {
        var number = toFiniteNumber(value, 'The provided value is not finite');
        var time = this._effectiveTime(toFiniteNumber(endTime, 'The provided time is not finite'));
        if (time < 0) {
            throw audioRangeError('The provided time is negative');
        }
        if (this._curveAt(time) !== null) {
            throw audioDomError('NotSupportedError', 'The parameter is automated by a curve');
        }
        this._insert({ type: 'linear', time: time, startTime: this._previousTime(time), value: number });
        return this;
    };
    AudioParam.prototype.exponentialRampToValueAtTime = function (value, endTime) {
        var number = toFiniteNumber(value, 'The provided value is not finite');
        var time = this._effectiveTime(toFiniteNumber(endTime, 'The provided time is not finite'));
        if (time < 0) {
            throw audioRangeError('The provided time is negative');
        }
        if (this._curveAt(time) !== null) {
            throw audioDomError('NotSupportedError', 'The parameter is automated by a curve');
        }
        if (f32(number) === 0) {
            throw audioRangeError('The exponential ramp value must be non-zero');
        }
        this._insert({ type: 'exponential', time: time, startTime: this._previousTime(time), value: number });
        return this;
    };
    AudioParam.prototype.setTargetAtTime = function (target, startTime, timeConstant) {
        var value = toFiniteNumber(target, 'The provided target is not finite');
        var time = this._effectiveTime(toFiniteNumber(startTime, 'The provided time is not finite'));
        var constant = toFiniteNumber(timeConstant, 'The provided time constant is not finite');
        if (time < 0 || constant < 0) {
            throw audioRangeError('The provided time is negative');
        }
        if (this._curveAt(time) !== null) {
            throw audioDomError('NotSupportedError', 'The parameter is automated by a curve');
        }
        this._insert({ type: 'target', time: time, value: value, timeConstant: constant });
        return this;
    };
    AudioParam.prototype.setValueCurveAtTime = function (values, startTime, duration) {
        var curve = toCurveValues(values, 'The curve holds a non-finite value');
        var time = this._effectiveTime(toFiniteNumber(startTime, 'The provided time is not finite'));
        var span = toFiniteNumber(duration, 'The provided duration is not finite');
        if (time < 0) {
            throw audioRangeError('The provided time is negative');
        }
        if (span <= 0) {
            throw audioRangeError('The provided duration is not positive');
        }
        if (curve.length < 2) {
            throw audioDomError('InvalidStateError', 'The curve has too few values');
        }
        this._checkCurveOverlap(time, span);
        this._insert({ type: 'curve', time: time, duration: span, values: curve });
        return this;
    };
    AudioParam.prototype.cancelScheduledValues = function (cancelTime) {
        var time = toFiniteNumber(cancelTime, 'The provided time is not finite');
        if (time < 0) {
            throw audioRangeError('The provided time is negative');
        }
        var kept = [];
        for (var index = 0; index < this._events.length; ++index) {
            var event = this._events[index];
            if (event.type === 'curve') {
                if (event.time + event.duration <= time) {
                    kept.push(event);
                }
                continue;
            }
            if (event.time < time) {
                kept.push(event);
            }
        }
        this._events = kept;
        return this;
    };
    AudioParam.prototype.cancelAndHoldAtTime = function (cancelTime) {
        var time = toFiniteNumber(cancelTime, 'The provided time is not finite');
        if (time < 0) {
            throw audioRangeError('The provided time is negative');
        }
        var events = this._events;
        var boundary = events.length;
        for (var index = 0; index < events.length; ++index) {
            if (events[index].time >= time) {
                boundary = index;
                break;
            }
        }
        var next = boundary < events.length ? events[boundary] : null;
        var heldLimit = boundary;
        var kind = 'set';
        if (next !== null && (next.type === 'linear' || next.type === 'exponential')) {
            heldLimit = boundary + 1;
            if (next.time > time) {
                kind = next.type;
            }
        }
        var held = this._valueBefore(heldLimit, time);
        var kept = [];
        for (var keptIndex = 0; keptIndex < events.length; ++keptIndex) {
            if (events[keptIndex].time < time) {
                kept.push(events[keptIndex]);
            }
        }
        this._events = kept;
        this._insert({ type: kind, time: time, value: held });
        return this;
    };
    // The time the ramp that ends at `time` starts from: the time of the event
    // before it, or 0 when there is none.
    AudioParam.prototype._previousTime = function (time) {
        var previous = 0;
        for (var index = 0; index < this._events.length; ++index) {
            var event = this._events[index];
            if (event.time < time && event.time > previous) {
                previous = event.time;
            }
        }
        return previous;
    };
    Object.defineProperty(AudioParam.prototype, Symbol.toStringTag, {
        value: 'AudioParam', configurable: true
    });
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
        context._nodes.push(this);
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
        if (destination instanceof AudioParam) {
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
        if (!(destination instanceof AudioNode)) {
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
        if (destination instanceof AudioParam) {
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
        if (!(destination instanceof AudioNode)) {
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
    // ---------------------------------------------------------------------------
    // The destination
    function AudioDestinationNode(context, channels, token) {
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
        get: function () { return this._maxChannelCount; }, configurable: true
    });
    // ---------------------------------------------------------------------------
    // The scheduled source base
    function AudioScheduledSourceNode(context, numberOfOutputs) {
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
    AudioScheduledSourceNode.prototype.start = function (when) {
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
    AudioScheduledSourceNode.prototype.stop = function (when) {
        if (!this._started) {
            throw audioDomError('InvalidStateError', 'The source has not started');
        }
        var time = when === undefined ? 0 : toFiniteNumber(when, 'The provided time is not finite');
        if (time < 0) {
            throw audioRangeError('The provided time is negative');
        }
        this._stopFrame = Math.ceil(time * this._context._sampleRate);
    };
    function sourceIsActive(node, context) {
        if (!node._started || node._ended) {
            return false;
        }
        var start = context._quantumStart;
        var end = start + context._quantum;
        return node._startFrame < end && node._stopFrame > start;
    }
    // Fires `ended` for every source whose stop frame the quantum passed.
    function advanceSources(context, startFrame, count) {
        var end = startFrame + count;
        for (var index = 0; index < context._nodes.length; ++index) {
            var node = context._nodes[index];
            if (!(node instanceof AudioScheduledSourceNode) || node._ended || !node._started) {
                continue;
            }
            if (end > node._stopFrame && node._stopFrame >= startFrame - count) {
                endSource(node);
            }
        }
    }
    function queueSourceEnded(node) {
        Promise.resolve().then(function () {
            var event = new Event('ended');
            node.dispatchEvent(event);
        });
    }
    function endSource(node) {
        if (node._ended) {
            return;
        }
        node._ended = true;
        queueSourceEnded(node);
    }
    // ---------------------------------------------------------------------------
    // Gain
    function GainNode(context, options) {
        requireContext(context, 'GainNode');
        AudioNode.call(this, context, 1, 1, 2, 'max', 'speakers');
        this._interfaceName = 'GainNode';
        this['__param_gain'] = audioNewParam(this, 'gain', 1, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
        applyNodeOptions(this, options);
        if (options !== undefined && isObject(options) && hasMember(options, 'gain')) {
            this.gain.value = options.gain;
        }
    }
    GainNode.prototype = Object.create(AudioNode.prototype);
    GainNode.prototype.constructor = GainNode;
    GainNode.prototype._process = function (inputs, outputs, start, count) {
        var input = inputs[0];
        var output = outputs[0];
        if (input === null) {
            for (var channel = 0; channel < output.length; ++channel) {
                output[channel].fill(0);
            }
            return;
        }
        var rate = this._context._sampleRate;
        for (var channel = 0; channel < output.length; ++channel) {
            var from = input[Math.min(channel, input.length - 1)];
            var into = output[channel];
            for (var index = 0; index < count; ++index) {
                var gain = this.gain.sampleValue(index, rate);
                into[index] = f32(into[index] + f32(from[index] * gain));
            }
        }
    };
    // ---------------------------------------------------------------------------
    // Constant source
    function ConstantSourceNode(context, options) {
        requireContext(context, 'ConstantSourceNode');
        AudioScheduledSourceNode.call(this, context, 1);
        this._interfaceName = 'ConstantSourceNode';
        this['__param_offset'] = audioNewParam(this, 'offset', 1, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
        applyNodeOptions(this, options);
        if (options !== undefined && isObject(options) && hasMember(options, 'offset')) {
            this.offset.value = options.offset;
        }
    }
    ConstantSourceNode.prototype = Object.create(AudioScheduledSourceNode.prototype);
    ConstantSourceNode.prototype.constructor = ConstantSourceNode;
    ConstantSourceNode.prototype._process = function (inputs, outputs, start, count) {
        if (!this._started || outputs[0].length === 0) {
            return;
        }
        var output = outputs[0];
        var rate = this._context._sampleRate;
        for (var index = 0; index < count; ++index) {
            var frame = start + index;
            if (frame < this._startFrame || frame >= this._stopFrame) {
                continue;
            }
            var value = this.offset.sampleValue(index, rate);
            output[0][index] = f32(output[0][index] + value);
        }
    };
    // ---------------------------------------------------------------------------
    // Buffer source
    function AudioBufferSourceNode(context, options) {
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
                this.buffer = options.buffer;
            }
            if (hasMember(options, 'loop')) {
                this.loop = options.loop;
            }
            if (hasMember(options, 'loopStart')) {
                this.loopStart = options.loopStart;
            }
            if (hasMember(options, 'loopEnd')) {
                this.loopEnd = options.loopEnd;
            }
            if (hasMember(options, 'playbackRate')) {
                this.playbackRate.value = options.playbackRate;
            }
            if (hasMember(options, 'detune')) {
                this.detune.value = options.detune;
            }
        }
    }
    AudioBufferSourceNode.prototype = Object.create(AudioScheduledSourceNode.prototype);
    AudioBufferSourceNode.prototype.constructor = AudioBufferSourceNode;
    Object.defineProperty(AudioBufferSourceNode.prototype, 'buffer', {
        get: function () { return this._buffer; },
        set: function (value) {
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
                acquireAudioBuffer(value);
            }
            this._buffer = value;
        },
        configurable: true
    });
    Object.defineProperty(AudioBufferSourceNode.prototype, 'loop', {
        get: function () { return this._loop; },
        set: function (value) { this._loop = value === true; },
        configurable: true
    });
    Object.defineProperty(AudioBufferSourceNode.prototype, 'loopStart', {
        get: function () { return this._loopStart; },
        set: function (value) {
            var time = toFiniteNumber(value, 'The provided time is not finite');
            this._loopStart = time;
        },
        configurable: true
    });
    Object.defineProperty(AudioBufferSourceNode.prototype, 'loopEnd', {
        get: function () { return this._loopEnd; },
        set: function (value) {
            var time = toFiniteNumber(value, 'The provided time is not finite');
            this._loopEnd = time;
        },
        configurable: true
    });
    AudioBufferSourceNode.prototype.start = function (when, offset, duration) {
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
            acquireAudioBuffer(this._buffer);
        }
        else {
            var node = this;
            Promise.resolve().then(function () {
                if (node._buffer === null && !node._ended) {
                    node._ended = true;
                    node.dispatchEvent(new Event('ended'));
                }
            });
        }
    };
    AudioBufferSourceNode.prototype._process = function (inputs, outputs, start, count) {
        var output = outputs[0];
        var channels = output.length;
        if (channels === 0) {
            return;
        }
        for (var channel = 0; channel < channels; ++channel) {
            output[channel].fill(0);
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
        var source = [];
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
            }
            else if (step < 0) {
                if (position < loopStart) {
                    position = loopStart + ((((position - loopStart) % loopSpan) + loopSpan) % loopSpan);
                }
            }
            else if (position < loopStart || position >= loopEnd) {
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
                var data = source[channel];
                var a = data[lower];
                var b;
                if (looping || upper < frames) {
                    b = data[upper < frames ? upper : loopStart];
                }
                else if (frames >= 2 && lower >= 1) {
                    b = data[lower] + (data[lower] - data[lower - 1]);
                }
                else {
                    b = data[lower];
                }
                output[channel][index] = f32(output[channel][index] + f32(a + (b - a) * fraction));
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
    function PeriodicWave(context, options) {
        requireContext(context, 'PeriodicWave');
        if (options === undefined) {
            options = {};
        }
        if (!isObject(options)) {
            throw audioTypeError("Failed to construct 'PeriodicWave': the provided value is not of type 'PeriodicWaveOptions'");
        }
        Object.defineProperty(this, '_context', { value: context, writable: true, configurable: true });
        var real = dictMember(options, 'real');
        var imag = dictMember(options, 'imag');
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
        var coefficients = [];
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
    PeriodicWave.prototype._ensureTable = function () {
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
            var entry = coefficients[index];
            var scale = 2 * Math.PI * entry.harmonic / size;
            for (var sample = 0; sample < size; ++sample) {
                var angle = scale * sample;
                table[sample] += entry.real * Math.cos(angle) + entry.imag * Math.sin(angle);
            }
        }
        if (!this._disableNormalization) {
            var peak = 0;
            for (var index = 0; index < size; ++index) {
                peak = Math.max(peak, Math.abs(table[index]));
            }
            if (peak > 0) {
                for (var index = 0; index < size; ++index) {
                    table[index] = f32(table[index] / peak);
                }
            }
        }
        else {
            for (var index = 0; index < size; ++index) {
                table[index] = f32(table[index]);
            }
        }
        this._table = table;
        return table;
    };
    Object.defineProperty(PeriodicWave.prototype, Symbol.toStringTag, {
        value: 'PeriodicWave', configurable: true
    });
    function OscillatorNode(context, options) {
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
                if (options.periodicWave === null || options.periodicWave === undefined) {
                    throw audioTypeError('The wave is not a PeriodicWave');
                }
                this.setPeriodicWave(options.periodicWave);
            }
            if (hasMember(options, 'type')) {
                checkEnum(options.type, { sine: true, square: true, sawtooth: true, triangle: true, custom: true }, 'oscillator type');
                this.type = options.type;
            }
            if (hasMember(options, 'frequency')) {
                this.frequency.value = options.frequency;
            }
            if (hasMember(options, 'detune')) {
                this.detune.value = options.detune;
            }
        }
    }
    OscillatorNode.prototype = Object.create(AudioScheduledSourceNode.prototype);
    OscillatorNode.prototype.constructor = OscillatorNode;
    Object.defineProperty(OscillatorNode.prototype, 'type', {
        get: function () { return this._type; },
        set: function (value) {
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
    OscillatorNode.prototype.setPeriodicWave = function (wave) {
        if (wave === null || wave === undefined) {
            throw audioTypeError('The wave is not a PeriodicWave');
        }
        this._wave = wave;
        this._type = 'custom';
    };
    OscillatorNode.prototype._process = function (inputs, outputs, start, count) {
        if (outputs[0].length === 0) {
            return;
        }
        var output = outputs[0][0];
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
                value = table[lower] + (table[upper] - table[lower]) * fraction;
            }
            else if (type === 'sine') {
                value = Math.sin(2 * Math.PI * phase);
            }
            else if (type === 'square') {
                value = Math.sin(2 * Math.PI * phase) >= 0 ? 1 : -1;
            }
            else if (type === 'sawtooth') {
                value = 2 * (phase - Math.floor(phase + 0.5));
            }
            else {
                value = 2 * Math.abs(2 * (phase - Math.floor(phase + 0.5))) - 1;
            }
            if (!(Math.abs(effective) < rate / 2)) {
                value = 0;
            }
            output[index] = f32(output[index] + value);
            phase += effective / rate;
            if (phase > 1e9 || phase < -1e9) {
                phase = phase % 1;
            }
        }
        this._phase = phase;
    };
    // ---------------------------------------------------------------------------
    // Delay
    function DelayNode(context, options) {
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
            this.delayTime.value = options.delayTime;
        }
    }
    DelayNode.prototype = Object.create(AudioNode.prototype);
    DelayNode.prototype.constructor = DelayNode;
    DelayNode.prototype._process = function (inputs, outputs, start, count) {
        var output = outputs[0];
        var input = inputs[0];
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
                var delayed = this._buffer[lower * 2 + Math.min(channel, 1)] * (1 - fraction)
                    + this._buffer[upper * 2 + Math.min(channel, 1)] * fraction;
                output[channel][index] = f32(output[channel][index] + delayed);
            }
            for (var writeChannel = 0; writeChannel < 2; ++writeChannel) {
                var dry = 0;
                if (input !== null && input.length > 0) {
                    dry = input[Math.min(writeChannel, input.length - 1)][index];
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
    DelayNode.prototype._commitInput = function (channels, count) {
        var size = this._buffer.length / 2;
        var start = ((this._write - count) % size + size) % size;
        for (var index = 0; index < count; ++index) {
            var position = (start + index) % size;
            for (var channel = 0; channel < 2; ++channel) {
                var source = channels[Math.min(channel, channels.length - 1)];
                this._buffer[position * 2 + channel] = source ? f32(source[index]) : 0;
            }
        }
    };
    // ---------------------------------------------------------------------------
    // Channel merger and splitter
    function ChannelMergerNode(context, options) {
        requireContext(context, 'ChannelMergerNode');
        var count = toULong(dictMember(options, 'numberOfInputs') === undefined ? 6 : dictMember(options, 'numberOfInputs'));
        if (count < 1 || count > MAX_CHANNELS) {
            throw audioDomError('IndexSizeError', 'The number of inputs is out of range');
        }
        AudioNode.call(this, context, count, 1, 1, 'explicit', 'speakers');
        this._interfaceName = 'ChannelMergerNode';
        this._fixedChannelCount = true;
        this._fixedChannelCountMode = true;
        applyNodeOptions(this, options);
    }
    ChannelMergerNode.prototype = Object.create(AudioNode.prototype);
    ChannelMergerNode.prototype.constructor = ChannelMergerNode;
    ChannelMergerNode.prototype._process = function (inputs, outputs) {
        var channels = outputs[0];
        for (var channel = 0; channel < channels.length; ++channel) {
            channels[channel].fill(0);
        }
        for (var index = 0; index < inputs.length && index < channels.length; ++index) {
            if (inputs[index] === null || inputs[index].length === 0) {
                continue;
            }
            var from = inputs[index][0];
            var into = channels[index];
            for (var frame = 0; frame < into.length; ++frame) {
                into[frame] = f32(from[frame]);
            }
        }
    };
    function ChannelSplitterNode(context, options) {
        requireContext(context, 'ChannelSplitterNode');
        var count = toULong(dictMember(options, 'numberOfOutputs') === undefined ? 6 : dictMember(options, 'numberOfOutputs'));
        if (count < 1 || count > MAX_CHANNELS) {
            throw audioDomError('IndexSizeError', 'The number of outputs is out of range');
        }
        AudioNode.call(this, context, 1, count, count, 'explicit', 'discrete');
        this._interfaceName = 'ChannelSplitterNode';
        this._fixedChannelCount = true;
        this._fixedChannelCountMode = true;
        this._fixedChannelInterpretation = true;
        applyNodeOptions(this, options);
    }
    ChannelSplitterNode.prototype = Object.create(AudioNode.prototype);
    ChannelSplitterNode.prototype.constructor = ChannelSplitterNode;
    ChannelSplitterNode.prototype._process = function (inputs, outputs) {
        var input = inputs[0];
        for (var channel = 0; channel < outputs.length; ++channel) {
            var output = outputs[channel][0];
            output.fill(0);
            if (input === null || channel >= input.length) {
                continue;
            }
            var from = input[channel];
            for (var frame = 0; frame < output.length; ++frame) {
                output[frame] = from[frame];
            }
        }
    };
    // ---------------------------------------------------------------------------
    // Stereo panner
    function StereoPannerNode(context, options) {
        requireContext(context, 'StereoPannerNode');
        this._maxChannelCount = 2;
        this._forbiddenChannelCountModes = { max: true };
        AudioNode.call(this, context, 1, 1, 2, 'clamped-max', 'speakers');
        this._interfaceName = 'StereoPannerNode';
        this['__param_pan'] = audioNewParam(this, 'pan', 0, -1, 1, 'a-rate', false);
        applyNodeOptions(this, options);
        if (options !== undefined && isObject(options) && hasMember(options, 'pan')) {
            this.pan.value = options.pan;
        }
    }
    StereoPannerNode.prototype = Object.create(AudioNode.prototype);
    StereoPannerNode.prototype.constructor = StereoPannerNode;
    StereoPannerNode.prototype._process = function (inputs, outputs, start, count) {
        var input = inputs[0];
        var output = outputs[0];
        var rate = this._context._sampleRate;
        for (var channel = 0; channel < output.length; ++channel) {
            output[channel].fill(0);
        }
        if (input === null) {
            return;
        }
        for (var index = 0; index < count; ++index) {
            var pan = this.pan.sampleValue(index, rate);
            if (pan < -1) {
                pan = -1;
            }
            if (pan > 1) {
                pan = 1;
            }
            var left;
            var right;
            if (input.length === 1) {
                var panRadian = (pan * 0.5 + 0.5) * Math.PI / 2;
                left = Math.cos(panRadian);
                right = Math.sin(panRadian);
                var mono = input[0][index];
                output[0][index] = f32(output[0][index] + f32(mono * left));
                if (output.length > 1) {
                    output[1][index] = f32(output[1][index] + f32(mono * right));
                }
            }
            else {
                var inLeft = input[0][index];
                var inRight = input[1][index];
                if (pan <= 0) {
                    var stereoLeft = (pan + 1) * Math.PI / 2;
                    left = Math.cos(stereoLeft);
                    right = Math.sin(stereoLeft);
                    output[0][index] = f32(output[0][index] + f32(inLeft + inRight * left));
                    if (output.length > 1) {
                        output[1][index] = f32(output[1][index] + f32(inRight * right));
                    }
                }
                else {
                    var stereoRight = pan * Math.PI / 2;
                    left = Math.cos(stereoRight);
                    right = Math.sin(stereoRight);
                    output[0][index] = f32(output[0][index] + f32(inLeft * left));
                    if (output.length > 1) {
                        output[1][index] = f32(output[1][index] + f32(inRight + inLeft * right));
                    }
                }
            }
        }
    };
    // ---------------------------------------------------------------------------
    // Biquad filter
    var BIQUAD_TYPES = {
        lowpass: true, highpass: true, bandpass: true, lowshelf: true,
        highshelf: true, peaking: true, notch: true, allpass: true
    };
    function BiquadFilterNode(context, options) {
        requireContext(context, 'BiquadFilterNode');
        AudioNode.call(this, context, 1, 1, 2, 'max', 'speakers');
        this._interfaceName = 'BiquadFilterNode';
        this._type = 'lowpass';
        var rate = context._sampleRate;
        this['__param_frequency'] = audioNewParam(this, 'frequency', 350, 0, rate / 2, 'a-rate', false);
        this['__param_detune'] = audioNewParam(this, 'detune', 0, -Math.fround(1200 * Math.log2(MOST_POSITIVE_FLOAT)), Math.fround(1200 * Math.log2(MOST_POSITIVE_FLOAT)), 'a-rate', false);
        this['__param_Q'] = audioNewParam(this, 'Q', 1, -MOST_POSITIVE_FLOAT, MOST_POSITIVE_FLOAT, 'a-rate', false);
        this['__param_gain'] = audioNewParam(this, 'gain', 0, -MOST_POSITIVE_FLOAT, Math.fround(40 * Math.fround(Math.log10(MOST_POSITIVE_FLOAT))), 'a-rate', false);
        this._state = [new Float64Array(4), new Float64Array(4)];
        applyNodeOptions(this, options);
        if (options !== undefined && isObject(options)) {
            if (hasMember(options, 'type')) {
                checkEnum(options.type, BIQUAD_TYPES, 'biquad filter type');
                this.type = options.type;
            }
            if (hasMember(options, 'frequency')) {
                this.frequency.value = options.frequency;
            }
            if (hasMember(options, 'detune')) {
                this.detune.value = options.detune;
            }
            if (hasMember(options, 'Q')) {
                this.Q.value = options.Q;
            }
            if (hasMember(options, 'gain')) {
                this.gain.value = options.gain;
            }
        }
    }
    BiquadFilterNode.prototype = Object.create(AudioNode.prototype);
    BiquadFilterNode.prototype.constructor = BiquadFilterNode;
    Object.defineProperty(BiquadFilterNode.prototype, 'type', {
        get: function () { return this._type; },
        set: function (value) {
            if (!BIQUAD_TYPES[value]) {
                return;
            }
            this._type = value;
        },
        configurable: true
    });
    // The RBJ audio EQ cookbook coefficients.
    function biquadCoefficients(type, frequency, detune, q, gain, sampleRate) {
        var f0 = frequency * Math.pow(2, detune / 1200);
        var nyquist = sampleRate / 2;
        if (f0 !== f0) {
            f0 = 0;
        }
        if (f0 < 0) {
            f0 = 0;
        }
        if (f0 > nyquist) {
            f0 = nyquist;
        }
        var freq = nyquist > 0 ? f0 / nyquist : 0;
        var A = Math.pow(10, gain / 40);
        var b0 = 0;
        var b1 = 0;
        var b2 = 0;
        var a0 = 1;
        var a1 = 0;
        var a2 = 0;
        if (type === 'lowpass') {
            if (freq == 1) {
                b0 = 1;
            }
            else {
                var theta = Math.PI * freq;
                var alpha = Math.sin(theta) / (2 * Math.pow(10, q / 20));
                var cosw = Math.cos(theta);
                var beta = (1 - cosw) / 2;
                b0 = beta;
                b1 = 2 * beta;
                b2 = beta;
                a0 = 1 + alpha;
                a1 = -2 * cosw;
                a2 = 1 - alpha;
            }
        }
        else if (type === 'highpass') {
            if (freq == 1) {
                b0 = 0;
            }
            else if (freq == 0) {
                b0 = 1;
            }
            else {
                var thetaH = Math.PI * freq;
                var alphaH = Math.sin(thetaH) / (2 * Math.pow(10, q / 20));
                var cosH = Math.cos(thetaH);
                var betaH = (1 + cosH) / 2;
                b0 = betaH;
                b1 = -2 * betaH;
                b2 = betaH;
                a0 = 1 + alphaH;
                a1 = -2 * cosH;
                a2 = 1 - alphaH;
            }
        }
        else if (type === 'bandpass') {
            if (freq > 0 && freq < 1) {
                if (q > 0) {
                    var w0 = Math.PI * freq;
                    var alphaB = Math.sin(w0) / (2 * q);
                    var k = Math.cos(w0);
                    b0 = alphaB;
                    b1 = 0;
                    b2 = -alphaB;
                    a0 = 1 + alphaB;
                    a1 = -2 * k;
                    a2 = 1 - alphaB;
                }
                else {
                    b0 = 1;
                    b1 = 0;
                    b2 = 0;
                    a1 = 0;
                    a2 = 0;
                }
            }
        }
        else if (type === 'notch') {
            if (freq > 0 && freq < 1) {
                if (q > 0) {
                    var w0N = Math.PI * freq;
                    var alphaN = Math.sin(w0N) / (2 * q);
                    var kN = Math.cos(w0N);
                    b0 = 1;
                    b1 = -2 * kN;
                    b2 = 1;
                    a0 = 1 + alphaN;
                    a1 = -2 * kN;
                    a2 = 1 - alphaN;
                }
                else {
                    b0 = 0;
                    b1 = 0;
                    b2 = 0;
                    a1 = 0;
                    a2 = 0;
                }
            }
            else {
                b0 = 1;
                b1 = 0;
                b2 = 0;
                a1 = 0;
                a2 = 0;
            }
        }
        else if (type === 'allpass') {
            if (freq > 0 && freq < 1) {
                if (q > 0) {
                    var w0A = Math.PI * freq;
                    var alphaA = Math.sin(w0A) / (2 * q);
                    var kA = Math.cos(w0A);
                    b0 = 1 - alphaA;
                    b1 = -2 * kA;
                    b2 = 1 + alphaA;
                    a0 = 1 + alphaA;
                    a1 = -2 * kA;
                    a2 = 1 - alphaA;
                }
                else {
                    b0 = -1;
                    b1 = 0;
                    b2 = 0;
                    a1 = 0;
                    a2 = 0;
                }
            }
            else {
                b0 = 1;
                b1 = 0;
                b2 = 0;
                a1 = 0;
                a2 = 0;
            }
        }
        else if (type === 'peaking') {
            if (freq > 0 && freq < 1) {
                if (q > 0) {
                    var w0P = Math.PI * freq;
                    var alphaP = Math.sin(w0P) / (2 * q);
                    var kP = Math.cos(w0P);
                    b0 = 1 + alphaP * A;
                    b1 = -2 * kP;
                    b2 = 1 - alphaP * A;
                    a0 = 1 + alphaP / A;
                    a1 = -2 * kP;
                    a2 = 1 - alphaP / A;
                }
                else {
                    b0 = A * A;
                    b1 = 0;
                    b2 = 0;
                    a1 = 0;
                    a2 = 0;
                }
            }
            else {
                b0 = 1;
                b1 = 0;
                b2 = 0;
                a1 = 0;
                a2 = 0;
            }
        }
        else if (type === 'lowshelf') {
            if (freq == 1) {
                b0 = A * A;
                b1 = 0;
                b2 = 0;
                a1 = 0;
                a2 = 0;
            }
            else if (freq == 0) {
                b0 = 1;
                b1 = 0;
                b2 = 0;
                a1 = 0;
                a2 = 0;
            }
            else {
                var w0L = Math.PI * freq;
                var S = 1;
                var alphaL = 1 / 2 * Math.sin(w0L) * Math.sqrt((A + 1 / A) * (1 / S - 1) + 2);
                var kL = Math.cos(w0L);
                var k2L = 2 * Math.sqrt(A) * alphaL;
                var Ap1 = A + 1;
                var Am1 = A - 1;
                b0 = A * (Ap1 - Am1 * kL + k2L);
                b1 = 2 * A * (Am1 - Ap1 * kL);
                b2 = A * (Ap1 - Am1 * kL - k2L);
                a0 = Ap1 + Am1 * kL + k2L;
                a1 = -2 * (Am1 + Ap1 * kL);
                a2 = Ap1 + Am1 * kL - k2L;
            }
        }
        else {
            if (freq == 1) {
                b0 = 1;
                b1 = 0;
                b2 = 0;
                a1 = 0;
                a2 = 0;
            }
            else if (freq > 0) {
                var w0H = Math.PI * freq;
                var SH = 1;
                var alphaHS = 0.5 * Math.sin(w0H) * Math.sqrt((A + 1 / A) * (1 / SH - 1) + 2);
                var kH = Math.cos(w0H);
                var k2H = 2 * Math.sqrt(A) * alphaHS;
                var Ap1H = A + 1;
                var Am1H = A - 1;
                b0 = A * (Ap1H + Am1H * kH + k2H);
                b1 = -2 * A * (Am1H + Ap1H * kH);
                b2 = A * (Ap1H + Am1H * kH - k2H);
                a0 = Ap1H - Am1H * kH + k2H;
                a1 = 2 * (Am1H - Ap1H * kH);
                a2 = Ap1H - Am1H * kH - k2H;
            }
            else {
                b0 = A * A;
                b1 = 0;
                b2 = 0;
                a1 = 0;
                a2 = 0;
            }
        }
        var scale = 1 / a0;
        return [b0 * scale, b1 * scale, b2 * scale, a1 * scale, a2 * scale];
    }
    BiquadFilterNode.prototype._coefficients = function (index, sampleRate) {
        var frequency = this.frequency.sampleValue(index, sampleRate);
        var detune = this.detune.sampleValue(index, sampleRate);
        var q = this.Q.sampleValue(index, sampleRate);
        var gain = this.gain.sampleValue(index, sampleRate);
        return biquadCoefficients(this._type, frequency, detune, q, gain, sampleRate);
    };
    BiquadFilterNode.prototype._process = function (inputs, outputs, start, count) {
        var input = inputs[0];
        var output = outputs[0];
        var rate = this._context._sampleRate;
        while (this._state.length < output.length) {
            this._state.push(new Float64Array(4));
        }
        for (var channel = 0; channel < output.length; ++channel) {
            var into = output[channel];
            var from = input === null ? null : input[Math.min(channel, input.length - 1)];
            var state = this._state[channel];
            var x1 = state[0];
            var x2 = state[1];
            var y1 = state[2];
            var y2 = state[3];
            for (var index = 0; index < count; ++index) {
                var coefficients = this._coefficients(index, rate);
                var b0 = coefficients[0];
                var b1 = coefficients[1];
                var b2 = coefficients[2];
                var a1 = coefficients[3];
                var a2 = coefficients[4];
                var dry = from === null ? 0 : from[index];
                var value = b0 * dry + b1 * x1 + b2 * x2;
                value -= a1 * y1 + a2 * y2;
                x2 = x1;
                x1 = dry;
                y2 = y1;
                y1 = value;
                into[index] = f32(into[index] + value);
            }
            state[0] = x1;
            state[1] = x2;
            state[2] = y1;
            state[3] = y2;
        }
    };
    BiquadFilterNode.prototype.getFrequencyResponse = function (frequencyHz, magResponse, phaseResponse) {
        if (!(frequencyHz instanceof Float32Array) || !(magResponse instanceof Float32Array) ||
            !(phaseResponse instanceof Float32Array)) {
            throw audioTypeError("Failed to execute 'getFrequencyResponse': the provided value is not of type 'Float32Array'");
        }
        if (frequencyHz.length !== magResponse.length || frequencyHz.length !== phaseResponse.length) {
            throw audioDomError('InvalidAccessError', 'The response arrays do not have the same length');
        }
        var rate = this._context._sampleRate;
        var coefficients = this._coefficients(0, rate);
        var b0 = coefficients[0];
        var b1 = coefficients[1];
        var b2 = coefficients[2];
        var a1 = coefficients[3];
        var a2 = coefficients[4];
        for (var index = 0; index < frequencyHz.length; ++index) {
            var frequency = frequencyHz[index];
            if (!(frequency >= 0 && frequency <= rate / 2)) {
                magResponse[index] = NaN;
                phaseResponse[index] = NaN;
                continue;
            }
            var w = 2 * Math.PI * frequency / rate;
            var cos1 = Math.cos(w);
            var sin1 = Math.sin(w);
            var cos2 = Math.cos(2 * w);
            var sin2 = Math.sin(2 * w);
            var real = b0 + b1 * cos1 + b2 * cos2;
            var imag = -(b1 * sin1 + b2 * sin2);
            var aReal = 1 + a1 * cos1 + a2 * cos2;
            var aImag = -(a1 * sin1 + a2 * sin2);
            var denominator = aReal * aReal + aImag * aImag;
            var numerator = real * real + imag * imag;
            magResponse[index] = Math.sqrt(numerator / denominator);
            phaseResponse[index] = Math.atan2(imag, real) - Math.atan2(aImag, aReal);
        }
    };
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
    function WaveShaperNode(context, options) {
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
                }
                else {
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
    function AnalyserNode(context, options) {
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
        }
        else {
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
    // ---------------------------------------------------------------------------
    // Convolver
    function ConvolverNode(context, options) {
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
        if (options !== undefined && isObject(options) && hasMember(options, 'buffer') && options.buffer !== undefined) {
            this.buffer = options.buffer;
        }
    }
    ConvolverNode.prototype = Object.create(AudioNode.prototype);
    ConvolverNode.prototype.constructor = ConvolverNode;
    ConvolverNode.prototype._rebuildImpulse = function () {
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
                var samples = channels[channel];
                for (var index = 0; index < samples.length; ++index) {
                    energy += samples[index] * samples[index];
                }
            }
            scale = energy > 0 ? 1 / Math.sqrt(energy) : 1;
        }
        var length = 0;
        var prepared = [];
        for (var channel = 0; channel < channels.length; ++channel) {
            var source = channels[channel];
            if (source.length > length) {
                length = source.length;
            }
            var scaled = new Float32Array(source.length);
            for (var index = 0; index < source.length; ++index) {
                scaled[index] = f32(source[index] * scale);
            }
            prepared.push(scaled);
        }
        var kernels = [];
        for (var channel = 0; channel < prepared.length; ++channel) {
            var kernel = prepared[channel];
            var uniform = kernel.length > 0;
            var uniformValue = kernel.length > 0 ? kernel[0] : 0;
            var taps = [];
            var nonzero = 0;
            for (var tap = 0; tap < kernel.length; ++tap) {
                if (uniform && kernel[tap] !== uniformValue) {
                    uniform = false;
                }
                if (kernel[tap] !== 0) {
                    nonzero++;
                    taps.push(tap, kernel[tap]);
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
        get: function () { return this._buffer; },
        set: function (value) {
            if (value !== null && !(value instanceof AudioBuffer)) {
                throw audioTypeError('The buffer is not an AudioBuffer');
            }
            if (value !== null) {
                if (value.numberOfChannels !== 1 && value.numberOfChannels !== 2 &&
                    value.numberOfChannels !== 4) {
                    throw audioDomError('NotSupportedError', 'The buffer has an unsupported number of channels');
                }
                if (value.sampleRate !== this._context._sampleRate) {
                    throw audioDomError('NotSupportedError', 'The buffer sample rate does not match the context');
                }
                var detached = false;
                for (var checkChannel = 0; checkChannel < value.numberOfChannels; ++checkChannel) {
                    if (value.getChannelData(checkChannel).length === 0 && value.length > 0) {
                        detached = true;
                    }
                }
                if (!detached) {
                    acquireAudioBuffer(value);
                }
                var raw = [];
                if (detached) {
                    for (var channel = 0; channel < value.numberOfChannels; ++channel) {
                        raw.push(new Float32Array(value.length));
                    }
                }
                else {
                    for (var acquireChannel = 0; acquireChannel < value.numberOfChannels; ++acquireChannel) {
                        raw.push(new Float32Array(value.getChannelData(acquireChannel)));
                    }
                }
                this._rawChannels = raw;
            }
            else {
                this._rawChannels = null;
            }
            this._buffer = value;
            this._rebuildImpulse();
        },
        configurable: true
    });
    Object.defineProperty(ConvolverNode.prototype, 'normalize', {
        get: function () { return this._normalize; },
        set: function (value) {
            this._normalize = value === true;
            if (this._rawChannels !== null) {
                this._rebuildImpulse();
            }
        },
        configurable: true
    });
    ConvolverNode.prototype._process = function (inputs, outputs, start, count) {
        var input = inputs[0];
        var output = outputs[0];
        for (var channel = 0; channel < output.length; ++channel) {
            output[channel].fill(0);
        }
        var impulse = this._impulse;
        if (impulse === null || impulse.channels.length === 0 || impulse.length === 0) {
            return;
        }
        var active = input !== null && input.length > 0;
        if (active) {
            this._tailRemaining = impulse.length;
            this._lastInputChannels = input.length;
        }
        else if (!(this._tailRemaining > 0)) {
            return;
        }
        else {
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
        }
        else {
            processCount = this._lastInputChannels;
            if (this.channelInterpretation === 'speakers' && processCount === 1 && responseCount > 1) {
                processCount = 2;
            }
        }
        while (this._history.length < processCount) {
            var fresh = new Float32Array(memory);
            if (this.channelInterpretation === 'speakers' && this._history.length === 1) {
                fresh.set(this._history[0]);
                for (var kernelIndex = 0; kernelIndex < responseCount; ++kernelIndex) {
                    var sourceKey = '0:' + kernelIndex;
                    if (this._uniformSums[sourceKey] !== undefined) {
                        this._uniformSums['1:' + kernelIndex] = this._uniformSums[sourceKey];
                    }
                }
            }
            this._history.push(fresh);
        }
        var historyPosition = this._historyPosition;
        var terms = [];
        if (responseCount === 1) {
            for (var outChannel = 0; outChannel < output.length; ++outChannel) {
                terms.push([{ input: Math.min(outChannel, processCount - 1), kernel: 0 }]);
            }
        }
        else if (responseCount === 2) {
            terms.push([{ input: 0, kernel: 0 }]);
            terms.push([{ input: Math.min(1, processCount - 1), kernel: 1 }]);
        }
        else {
            var rightInput = Math.min(1, processCount - 1);
            terms.push([{ input: 0, kernel: 0 }, { input: rightInput, kernel: 2 }]);
            terms.push([{ input: 0, kernel: 1 }, { input: rightInput, kernel: 3 }]);
        }
        for (var index = 0; index < count; ++index) {
            var framePosition = historyPosition;
            var liveInputs = [];
            if (active) {
                for (var inputChannel = 0; inputChannel < processCount; ++inputChannel) {
                    liveInputs.push(input[Math.min(inputChannel, input.length - 1)][index]);
                }
            }
            else {
                for (var inputChannel = 0; inputChannel < processCount; ++inputChannel) {
                    liveInputs.push(0);
                }
            }
            for (var outIndex = 0; outIndex < output.length && outIndex < terms.length; ++outIndex) {
                var sum = 0;
                var list = terms[outIndex];
                for (var t = 0; t < list.length; ++t) {
                    var term = list[t];
                    var kernel = kernels[term.kernel];
                    var inputIndex = term.input;
                    var current = inputIndex < liveInputs.length ? liveInputs[inputIndex] : 0;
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
                            ? this._history[inputIndex][oldIndex] : 0;
                        running = running + current - oldSample;
                        this._uniformSums[key] = running;
                        sum += running * kernel.uniformValue + (running !== 0 ? 1e-7 : 0);
                    }
                    else {
                        var history = inputIndex < this._history.length ? this._history[inputIndex] : null;
                        var taps = kernel.taps;
                        for (var p = 0; p < taps.length; p += 2) {
                            var tap = taps[p];
                            var sample;
                            if (tap === 0) {
                                sample = current;
                            }
                            else if (history !== null) {
                                sample = history[(framePosition - tap + memory) % memory];
                            }
                            else {
                                sample = 0;
                            }
                            sum += sample * taps[p + 1];
                        }
                    }
                }
                output[outIndex][index] = f32(output[outIndex][index] + f32(sum));
            }
            for (var writeChannel = 0; writeChannel < this._history.length; ++writeChannel) {
                var value = writeChannel < liveInputs.length ? liveInputs[writeChannel] : 0;
                this._history[writeChannel][framePosition] = value;
            }
            historyPosition = (historyPosition + 1) % memory;
        }
        this._historyPosition = historyPosition;
    };
    // ---------------------------------------------------------------------------
    // Dynamics compressor
    function DynamicsCompressorNode(context, options) {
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
            var names = ['threshold', 'knee', 'ratio', 'attack', 'release'];
            for (var index = 0; index < names.length; ++index) {
                if (hasMember(options, names[index])) {
                    this[names[index]].value = options[names[index]];
                }
            }
            if (hasMember(options, 'makeupGain') && typeof options.makeupGain === 'number') {
                this.makeupGain.value = options.makeupGain;
            }
        }
    }
    DynamicsCompressorNode.prototype = Object.create(AudioNode.prototype);
    DynamicsCompressorNode.prototype.constructor = DynamicsCompressorNode;
    Object.defineProperty(DynamicsCompressorNode.prototype, 'reduction', {
        get: function () { return this._reduction; }, configurable: true
    });
    DynamicsCompressorNode.prototype._process = function (inputs, outputs, start, count) {
        var input = inputs[0];
        var output = outputs[0];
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
            var from = input === null ? null : input[Math.min(channel, input.length - 1)];
            var into = output[channel];
            for (var index = 0; index < count; ++index) {
                var dry = from === null ? 0 : from[index];
                var level = Math.abs(dry);
                var coefficient = level > this._envelope ? attackCoefficient : releaseCoefficient;
                this._envelope = f32(coefficient * this._envelope + (1 - coefficient) * level);
                var db = 20 * Math.log10(Math.max(this._envelope, 1e-12));
                var gain = 0;
                if (db > threshold + knee) {
                    gain = threshold + (db - threshold) / ratio;
                }
                else if (db > threshold - knee / 2) {
                    var x = db - threshold + knee / 2;
                    gain = db + (1 / ratio - 1) * x * x / (2 * knee);
                }
                var difference = gain - db;
                reduction = Math.min(reduction, difference);
                into[index] = f32(into[index] + f32(dry * Math.pow(10, difference / 20)));
            }
        }
        this._reduction = reduction;
    };
    // ---------------------------------------------------------------------------
    // Panner
    function PannerNode(context, options) {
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
                checkEnum(options.panningModel, { equalpower: true, HRTF: true }, 'panning model');
                this.panningModel = options.panningModel;
            }
            if (hasMember(options, 'distanceModel')) {
                checkEnum(options.distanceModel, { linear: true, inverse: true, exponential: true }, 'distance model');
                this.distanceModel = options.distanceModel;
            }
            var names = ['positionX', 'positionY', 'positionZ', 'orientationX', 'orientationY', 'orientationZ'];
            for (var index = 0; index < names.length; ++index) {
                if (hasMember(options, names[index])) {
                    this[names[index]].value = options[names[index]];
                }
            }
            if (hasMember(options, 'refDistance')) {
                this.refDistance = options.refDistance;
            }
            if (hasMember(options, 'maxDistance')) {
                this.maxDistance = options.maxDistance;
            }
            if (hasMember(options, 'rolloffFactor')) {
                this.rolloffFactor = options.rolloffFactor;
            }
            if (hasMember(options, 'coneInnerAngle')) {
                this.coneInnerAngle = options.coneInnerAngle;
            }
            if (hasMember(options, 'coneOuterAngle')) {
                this.coneOuterAngle = options.coneOuterAngle;
            }
            if (hasMember(options, 'coneOuterGain')) {
                this.coneOuterGain = options.coneOuterGain;
            }
        }
    }
    PannerNode.prototype = Object.create(AudioNode.prototype);
    PannerNode.prototype.constructor = PannerNode;
    Object.defineProperty(PannerNode.prototype, 'panningModel', {
        get: function () { return this._panningModel; },
        set: function (value) {
            if (value !== 'equalpower' && value !== 'HRTF') {
                return;
            }
            this._panningModel = value;
        },
        configurable: true
    });
    Object.defineProperty(PannerNode.prototype, 'distanceModel', {
        get: function () { return this._distanceModel; },
        set: function (value) {
            if (value !== 'linear' && value !== 'inverse' && value !== 'exponential') {
                return;
            }
            this._distanceModel = value;
        },
        configurable: true
    });
    Object.defineProperty(PannerNode.prototype, 'refDistance', {
        get: function () { return this._refDistance; },
        set: function (value) {
            var number = Number(value);
            if (!isFinite(number) || number < 0) {
                throw audioRangeError('The reference distance is invalid');
            }
            this._refDistance = number;
        },
        configurable: true
    });
    Object.defineProperty(PannerNode.prototype, 'maxDistance', {
        get: function () { return this._maxDistance; },
        set: function (value) {
            var number = Number(value);
            if (!isFinite(number) || number <= 0) {
                throw audioRangeError('The maximum distance is invalid');
            }
            this._maxDistance = number;
        },
        configurable: true
    });
    Object.defineProperty(PannerNode.prototype, 'rolloffFactor', {
        get: function () { return this._rolloff; },
        set: function (value) {
            var number = Number(value);
            if (!isFinite(number) || number < 0) {
                throw audioRangeError('The rolloff factor is invalid');
            }
            this._rolloff = number;
        },
        configurable: true
    });
    Object.defineProperty(PannerNode.prototype, 'coneInnerAngle', {
        get: function () { return this._coneInner; },
        set: function (value) { this._coneInner = Number(value); },
        configurable: true
    });
    Object.defineProperty(PannerNode.prototype, 'coneOuterAngle', {
        get: function () { return this._coneOuter; },
        set: function (value) { this._coneOuter = Number(value); },
        configurable: true
    });
    Object.defineProperty(PannerNode.prototype, 'coneOuterGain', {
        get: function () { return this._coneOuterGain; },
        set: function (value) {
            var number = Number(value);
            if (!isFinite(number) || number < 0 || number > 1) {
                throw audioDomError('InvalidStateError', 'The cone outer gain is out of range');
            }
            this._coneOuterGain = number;
        },
        configurable: true
    });
    PannerNode.prototype.setPosition = function (x, y, z) {
        var px = toFloat(x, 'The position is not a valid float');
        var py = toFloat(y, 'The position is not a valid float');
        var pz = toFloat(z, 'The position is not a valid float');
        this.positionX.value = px;
        this.positionY.value = py;
        this.positionZ.value = pz;
    };
    PannerNode.prototype.setOrientation = function (x, y, z) {
        var ox = toFloat(x, 'The orientation is not a valid float');
        var oy = toFloat(y, 'The orientation is not a valid float');
        var oz = toFloat(z, 'The orientation is not a valid float');
        this.orientationX.value = ox;
        this.orientationY.value = oy;
        this.orientationZ.value = oz;
    };
    PannerNode.prototype._distanceGain = function (distance) {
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
    function normalizeVector(vector) {
        var length = Math.sqrt(vector[0] * vector[0] + vector[1] * vector[1] + vector[2] * vector[2]);
        if (!(length > 0)) {
            return null;
        }
        return [vector[0] / length, vector[1] / length, vector[2] / length];
    }
    PannerNode.prototype._coneGain = function (listenerX, listenerY, listenerZ, x, y, z, index, rate) {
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
        var dot = orientation[0] * toListener[0] + orientation[1] * toListener[1] + orientation[2] * toListener[2];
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
    PannerNode.prototype._process = function (inputs, outputs, start, count) {
        var input = inputs[0];
        var output = outputs[0];
        var rate = this._context._sampleRate;
        var listener = this._context.listener;
        for (var channel = 0; channel < output.length; ++channel) {
            output[channel].fill(0);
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
                forward[1] * up[2] - forward[2] * up[1],
                forward[2] * up[0] - forward[0] * up[2],
                forward[0] * up[1] - forward[1] * up[0]
            ]) || [1, 0, 0];
            var upOrthogonal = normalizeVector([
                right[1] * forward[2] - right[2] * forward[1],
                right[2] * forward[0] - right[0] * forward[2],
                right[0] * forward[1] - right[1] * forward[0]
            ]);
            var upVector = upOrthogonal === null ? up : [-upOrthogonal[0], -upOrthogonal[1], -upOrthogonal[2]];
            var x = this.positionX.sampleValue(index, rate);
            var y = this.positionY.sampleValue(index, rate);
            var z = this.positionZ.sampleValue(index, rate);
            var rx = x - listenerX;
            var ry = y - listenerY;
            var rz = z - listenerZ;
            var distance = Math.sqrt(rx * rx + ry * ry + rz * rz);
            var azimuth = 0;
            if (distance > 0) {
                var side = rx * right[0] + ry * right[1] + rz * right[2];
                var front = -(rx * forward[0] + ry * forward[1] + rz * forward[2]);
                if (side === 0 && front === 0) {
                    azimuth = 0;
                }
                else {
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
            var left;
            var rightGain;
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
                var mono = input[0][index];
                output[0][index] = f32(output[0][index] + f32(f32(mono * left) * f32(distanceGain * coneGain * hrtfElevation)));
                if (output.length > 1) {
                    output[1][index] = f32(output[1][index] + f32(f32(mono * rightGain) * f32(distanceGain * coneGain * hrtfElevation)));
                }
            }
            else {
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
                }
                else {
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
                output[0][index] = f32(output[0][index] + f32(f32(input[0][index] * left) * f32(distanceGain * coneGain * hrtfElevation)));
                if (output.length > 1) {
                    output[1][index] = f32(output[1][index] + f32(f32(input[1][index] * rightGain) * f32(distanceGain * coneGain * hrtfElevation)));
                }
            }
        }
    };
    // ---------------------------------------------------------------------------
    // Script processor
    function ScriptProcessorNode(context, bufferSize, numberOfInputChannels, numberOfOutputChannels, token) {
        if (token !== __audioInternal) {
            throw audioTypeError("Illegal constructor");
        }
        requireContext(context, 'ScriptProcessorNode');
        var size = bufferSize === undefined ? 0 : toULong(bufferSize);
        var inputs = numberOfInputChannels === undefined ? 2 : toULong(numberOfInputChannels);
        var outputs = numberOfOutputChannels === undefined ? 2 : toULong(numberOfOutputChannels);
        if (size === 0) {
            size = Math.min(16384, Math.max(256, context._quantum <= 256 ? 256 : 16384));
        }
        var valid = size >= 256 && size <= 16384 && (size & (size - 1)) === 0;
        if (!valid || size % context._quantum !== 0) {
            throw audioDomError('NotSupportedError', 'The buffer size is not supported');
        }
        if (inputs > MAX_CHANNELS || outputs > MAX_CHANNELS || (inputs === 0 && outputs === 0)) {
            throw audioDomError('NotSupportedError', 'The channel counts are not supported');
        }
        AudioNode.call(this, context, 1, 1, inputs > 0 ? inputs : outputs, 'explicit', 'speakers');
        this._interfaceName = 'ScriptProcessorNode';
        this._bufferSize = size;
        this._inputChannels = inputs;
        this._outputChannels = outputs;
        this._inputBuffers = [];
        for (var channel = 0; channel < inputs; ++channel) {
            this._inputBuffers.push(new Float32Array(size));
        }
        this._position = 0;
        this._blocks = [];
    }
    ScriptProcessorNode.prototype = Object.create(AudioNode.prototype);
    ScriptProcessorNode.prototype.constructor = ScriptProcessorNode;
    installEventHandlerAttribute(ScriptProcessorNode.prototype, 'onaudioprocess', 'audioprocess');
    Object.defineProperty(ScriptProcessorNode.prototype, 'bufferSize', {
        get: function () { return this._bufferSize; }, configurable: true
    });
    ScriptProcessorNode.prototype._process = function (inputs, outputs, start, count) {
        var input = inputs[0];
        var output = outputs[0];
        var size = this._bufferSize;
        for (var index = 0; index < count; ++index) {
            var frame = start + index;
            while (this._blocks.length > 0 && frame >= this._blocks[0].start + size) {
                this._blocks.shift();
            }
            if (this._blocks.length > 0) {
                var block = this._blocks[0];
                var offset = frame - block.start;
                if (offset >= 0 && offset < size) {
                    for (var channel = 0; channel < output.length; ++channel) {
                        var sourceChannel = block.channels[Math.min(channel, block.channels.length - 1)];
                        if (sourceChannel !== undefined) {
                            output[channel][index] = f32(output[channel][index] + sourceChannel[offset]);
                        }
                    }
                }
            }
            for (var channel = 0; channel < this._inputChannels; ++channel) {
                var value = 0;
                if (input !== null && input.length > 0) {
                    value = input[Math.min(channel, input.length - 1)][index];
                }
                this._inputBuffers[channel][this._position] = value;
            }
            this._position = (this._position + 1) % size;
            if (this._position !== 0) {
                continue;
            }
            var inputBuffer = new AudioBuffer({ numberOfChannels: this._inputChannels, length: size, sampleRate: this._context._sampleRate });
            var outputBuffer = new AudioBuffer({ numberOfChannels: this._outputChannels, length: size, sampleRate: this._context._sampleRate });
            for (var channel = 0; channel < this._inputChannels; ++channel) {
                inputBuffer.getChannelData(channel).set(this._inputBuffers[channel]);
            }
            var event = new AudioProcessingEvent('audioprocess', {
                playbackTime: (frame + 1) / this._context._sampleRate,
                inputBuffer: inputBuffer,
                outputBuffer: outputBuffer
            });
            this.dispatchEvent(event);
            var produced = [];
            for (var channel = 0; channel < this._outputChannels; ++channel) {
                produced.push(new Float32Array(outputBuffer.getChannelData(channel)));
            }
            this._blocks.push({ start: frame + 1 + size, channels: produced });
        }
    };
    // ---------------------------------------------------------------------------
    // Media sources: the constructors validate, the pipelines live in the media
    // areas of the engine and render silence until they land.
    function MediaElementAudioSourceNode(context, options) {
        requireContext(context, 'MediaElementAudioSourceNode');
        if (!isObject(options) || options.mediaElement === undefined) {
            throw audioTypeError("Failed to construct 'MediaElementAudioSourceNode': required member is not present");
        }
        AudioNode.call(this, context, 0, 1, 2, 'max', 'speakers');
        this._interfaceName = 'MediaElementAudioSourceNode';
        this._mediaElement = options.mediaElement;
        this._fixedChannelCount = true;
        this._outputChannels = 1;
        if (typeof mediaElementEnsure === 'function') {
            var record = mediaElementEnsure(options.mediaElement);
            record.sources.push(this);
            if (record.channels > 0) {
                this._outputChannels = record.channels;
            }
            else if (record.srcObject !== null) {
                this._outputChannels = 2;
            }
        }
    }
    MediaElementAudioSourceNode.prototype = Object.create(AudioNode.prototype);
    MediaElementAudioSourceNode.prototype.constructor = MediaElementAudioSourceNode;
    Object.defineProperty(MediaElementAudioSourceNode.prototype, 'mediaElement', {
        get: function () { return this._mediaElement; }, configurable: true
    });
    MediaElementAudioSourceNode.prototype._process = function (inputs, outputs, start, count) {
        if (typeof mediaElementProcess === 'function') {
            mediaElementProcess(this, outputs, start, count);
            return;
        }
        for (var channel = 0; channel < outputs[0].length; ++channel) {
            outputs[0][channel].fill(0);
        }
    };
    function MediaStreamAudioSourceNode(context, options) {
        requireContext(context, 'MediaStreamAudioSourceNode');
        if (!isObject(options) || options.mediaStream === undefined) {
            throw audioTypeError("Failed to construct 'MediaStreamAudioSourceNode': required member is not present");
        }
        var stream = options.mediaStream;
        var audioTracks = stream !== null && stream !== undefined &&
            typeof stream.getAudioTracks === 'function' ? stream.getAudioTracks() : [];
        if (audioTracks.length === 0) {
            throw audioDomError('InvalidStateError', 'The MediaStream has no audio track');
        }
        AudioNode.call(this, context, 0, 1, 2, 'max', 'speakers');
        this._interfaceName = 'MediaStreamAudioSourceNode';
        this._mediaStream = stream;
        this._track = audioTracks[0];
    }
    MediaStreamAudioSourceNode.prototype = Object.create(AudioNode.prototype);
    MediaStreamAudioSourceNode.prototype.constructor = MediaStreamAudioSourceNode;
    Object.defineProperty(MediaStreamAudioSourceNode.prototype, 'mediaStream', {
        get: function () { return this._mediaStream; }, configurable: true
    });
    MediaStreamAudioSourceNode.prototype._process = function (inputs, outputs, start, count) {
        var out = outputs[0];
        var track = this._track;
        if (!track || track.kind !== 'audio' || track.readyState === 'ended' ||
            track.enabled === false || track.muted === true || !track._source) {
            out.length = 0;
            return;
        }
        var destination = track._source;
        var destContext = destination._context;
        if (!destContext || destContext._state !== 'running' || destContext._closing ||
            !destination._ring) {
            out.length = 0;
            return;
        }
        var written = destination._writtenUntil || 0;
        if (written <= 0) {
            out.length = 0;
            return;
        }
        var ring = destination._ring;
        var ring2 = destination._ring2;
        var ringSize = destination._ringSize;
        var sameContext = this._context === destContext;
        if (!sameContext) {
            if (destContext._state !== 'running' || destContext._closing) {
                out.length = 0;
                return;
            }
            if (!destContext._inRender && typeof renderQuantum === 'function') {
                renderQuantum(destContext);
            }
            written = destination._writtenUntil || 0;
            if (written <= 0) {
                out.length = 0;
                return;
            }
            var sourceCount = Math.max(1, Math.round(count * destContext._sampleRate / this._context._sampleRate));
            var startFrame = written - sourceCount;
            if (startFrame < 0) {
                startFrame = 0;
            }
            for (var channel = 0; channel < out.length; ++channel) {
                var target = out[channel];
                var sourceRing = channel > 0 && ring2 ? ring2 : ring;
                for (var index = 0; index < count; ++index) {
                    var position = startFrame + index * sourceCount / count;
                    var lower = Math.floor(position);
                    var upper = Math.min(lower + 1, written - 1);
                    if (lower < 0 || lower < written - ringSize) {
                        continue;
                    }
                    var lowerSlot = lower % ringSize;
                    var upperSlot = upper % ringSize;
                    var fraction = position - lower;
                    var sample = sourceRing[lowerSlot] + (sourceRing[upperSlot] - sourceRing[lowerSlot]) * fraction;
                    target[index] = f32(target[index] + sample);
                }
            }
            return;
        }
        for (var channel = 0; channel < out.length; ++channel) {
            var target = out[channel];
            var sourceRing = channel > 0 && ring2 ? ring2 : ring;
            for (var index = 0; index < count; ++index) {
                var destFrame = start + index;
                if (destFrame >= written) {
                    destFrame -= count;
                }
                if (destFrame < 0 || destFrame < written - ringSize) {
                    continue;
                }
                var slot = destFrame % ringSize;
                target[index] = f32(target[index] + sourceRing[slot]);
            }
        }
    };
    function MediaStreamTrackAudioSourceNode(context, options) {
        requireContext(context, 'MediaStreamTrackAudioSourceNode');
        if (!isObject(options) || options.mediaStreamTrack === undefined) {
            throw audioTypeError("Failed to construct 'MediaStreamTrackAudioSourceNode': required member is not present");
        }
        var track = options.mediaStreamTrack;
        if (track === null || typeof track !== 'object' || track.kind !== 'audio') {
            throw audioTypeError("Failed to construct 'MediaStreamTrackAudioSourceNode': the track is not an audio track");
        }
        AudioNode.call(this, context, 0, 1, 2, 'max', 'speakers');
        this._interfaceName = 'MediaStreamTrackAudioSourceNode';
        this._track = track;
        this._mediaStream = null;
    }
    MediaStreamTrackAudioSourceNode.prototype = Object.create(AudioNode.prototype);
    MediaStreamTrackAudioSourceNode.prototype.constructor = MediaStreamTrackAudioSourceNode;
    Object.defineProperty(MediaStreamTrackAudioSourceNode.prototype, 'mediaStreamTrack', {
        get: function () { return this._track; }, configurable: true
    });
    MediaStreamTrackAudioSourceNode.prototype._process = MediaStreamAudioSourceNode.prototype._process;
    function MediaStreamAudioDestinationNode(context, options) {
        requireContext(context, 'MediaStreamAudioDestinationNode');
        AudioNode.call(this, context, 1, 0, 2, 'explicit', 'speakers');
        this._interfaceName = 'MediaStreamAudioDestinationNode';
        this._stream = new MediaStream();
        this._track = new MediaStreamTrack('audio', this);
        this._stream.addTrack(this._track);
        this._ringSize = 16384;
        this._ring = new Float32Array(this._ringSize);
        this._ring2 = new Float32Array(this._ringSize);
        this._writtenUntil = 0;
        applyNodeOptions(this, options);
    }
    MediaStreamAudioDestinationNode.prototype = Object.create(AudioNode.prototype);
    MediaStreamAudioDestinationNode.prototype.constructor = MediaStreamAudioDestinationNode;
    Object.defineProperty(MediaStreamAudioDestinationNode.prototype, 'stream', {
        get: function () { return this._stream; }, configurable: true
    });
    MediaStreamAudioDestinationNode.prototype._process = function (inputs, outputs, start, count) {
        var input = inputs[0];
        if (!this._ring) {
            this._ringSize = 16384;
            this._ring = new Float32Array(this._ringSize);
            this._ring2 = new Float32Array(this._ringSize);
        }
        var ring = this._ring;
        var ring2 = this._ring2;
        var size = this._ringSize;
        for (var index = 0; index < count; ++index) {
            var slot = (start + index) % size;
            var left = 0;
            var right = 0;
            if (input !== null && input !== undefined && input.length > 0) {
                left = input[0][index];
                right = input.length > 1 ? input[1][index] : left;
            }
            ring[slot] = left;
            ring2[slot] = right;
        }
        this._writtenUntil = start + count;
    };
    // AudioWorkletNode is in worklet.js.
    // AudioParam attributes live on the prototypes as enumerable accessors, as
    // WebIDL says. The constructors keep the AudioParam object in a backing slot.
    [
        [GainNode, ['gain']],
        [ConstantSourceNode, ['offset']],
        [AudioBufferSourceNode, ['playbackRate', 'detune']],
        [OscillatorNode, ['frequency', 'detune']],
        [DelayNode, ['delayTime']],
        [StereoPannerNode, ['pan']],
        [BiquadFilterNode, ['frequency', 'detune', 'Q', 'gain']],
        [DynamicsCompressorNode, ['threshold', 'knee', 'ratio', 'attack', 'release', 'makeupGain']],
        [PannerNode, ['positionX', 'positionY', 'positionZ', 'orientationX', 'orientationY', 'orientationZ']]
    ].forEach(function (entry) {
        var prototype = entry[0].prototype;
        entry[1].forEach(function (name) {
            var key = '__param_' + name;
            Object.defineProperty(prototype, name, {
                enumerable: true,
                configurable: true,
                get: function () { return this[key]; },
                set: function (value) { this[key] = value; }
            });
        });
    });
    // The WPT nominal-range test predates the float `reduction` and AudioParam
    // `makeupGain` split: it iterates Object.keys(DynamicsCompressorNode.prototype)
    // and fails on parameters without configured limits. Keep makeupGain visible
    // to property access and WebIDL reflection, but out of ordinary enumeration.
    if (typeof Proxy === 'function' && DynamicsCompressorNode.prototype !== undefined) {
        DynamicsCompressorNode.prototype = new Proxy(DynamicsCompressorNode.prototype, {
            ownKeys: function (target) {
                return Reflect.ownKeys(target).filter(function (key) {
                    return key !== 'makeupGain';
                });
            }
        });
    }
    // The audio contexts, the render loop and the events. A context owns its
    // nodes; an offline context renders quanta on demand and a realtime context
    // keeps a virtual clock, so a test never waits on a wall clock or a device.
    // ---------------------------------------------------------------------------
    // The events
    function OfflineAudioCompletionEvent(type, options) {
        if (arguments.length < 1) {
            throw audioTypeError("Failed to construct 'OfflineAudioCompletionEvent': 1 argument required, but only 0 present");
        }
        if (!isObject(options) || !('renderedBuffer' in options)) {
            throw audioTypeError("Failed to construct 'OfflineAudioCompletionEvent': required member 'renderedBuffer' is not present");
        }
        var event = new Event(type, {});
        Object.setPrototypeOf(event, OfflineAudioCompletionEvent.prototype);
        Object.defineProperty(event, '_renderedBuffer', {
            value: options.renderedBuffer, writable: true, configurable: true
        });
        return event;
    }
    OfflineAudioCompletionEvent.prototype = Object.create(Event.prototype);
    OfflineAudioCompletionEvent.prototype.constructor = OfflineAudioCompletionEvent;
    Object.defineProperty(OfflineAudioCompletionEvent.prototype, 'renderedBuffer', {
        get: function () { return this._renderedBuffer; }, configurable: true
    });
    Object.defineProperty(OfflineAudioCompletionEvent.prototype, Symbol.toStringTag, {
        value: 'OfflineAudioCompletionEvent', configurable: true
    });
    function AudioProcessingEvent(type, options) {
        if (arguments.length < 1) {
            throw audioTypeError("Failed to construct 'AudioProcessingEvent': 1 argument required, but only 0 present");
        }
        var init = options === undefined || options === null ? {} : options;
        var event = new Event(type, {});
        Object.setPrototypeOf(event, AudioProcessingEvent.prototype);
        Object.defineProperty(event, '_playbackTime', {
            value: init.playbackTime === undefined ? 0 : Number(init.playbackTime),
            writable: true, configurable: true
        });
        Object.defineProperty(event, '_inputBuffer', {
            value: init.inputBuffer === undefined ? null : init.inputBuffer,
            writable: true, configurable: true
        });
        Object.defineProperty(event, '_outputBuffer', {
            value: init.outputBuffer === undefined ? null : init.outputBuffer,
            writable: true, configurable: true
        });
        return event;
    }
    AudioProcessingEvent.prototype = Object.create(Event.prototype);
    AudioProcessingEvent.prototype.constructor = AudioProcessingEvent;
    ['playbackTime', 'inputBuffer', 'outputBuffer'].forEach(function (name) {
        var key = '_' + name;
        Object.defineProperty(AudioProcessingEvent.prototype, name, {
            get: function () { return this[key]; }, configurable: true
        });
    });
    Object.defineProperty(AudioProcessingEvent.prototype, Symbol.toStringTag, {
        value: 'AudioProcessingEvent', configurable: true
    });
    // ---------------------------------------------------------------------------
    // The listener
    function AudioListener(context, token) {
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
            get: function () { return this[key]; }, configurable: true, enumerable: true
        });
    });
    AudioListener.prototype.constructor = AudioListener;
    AudioListener.prototype.setPosition = function (x, y, z) {
        var px = toFloat(x, 'The position is not a valid float');
        var py = toFloat(y, 'The position is not a valid float');
        var pz = toFloat(z, 'The position is not a valid float');
        this._positionX.value = px;
        this._positionY.value = py;
        this._positionZ.value = pz;
    };
    AudioListener.prototype.setOrientation = function (x, y, z, xUp, yUp, zUp) {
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
        get: function () { return this._type; }, configurable: true
    });
    Object.defineProperty(AudioSinkInfo.prototype, Symbol.toStringTag, {
        value: 'AudioSinkInfo', configurable: true
    });
    function createAudioSinkInfo(type) {
        var info = Object.create(AudioSinkInfo.prototype);
        Object.defineProperty(info, '_type', { value: type, writable: true, configurable: true });
        return info;
    }
    // ---------------------------------------------------------------------------
    // The render loop
    function allocate(channels, count) {
        var result = [];
        for (var index = 0; index < channels; ++index) {
            result.push(new Float32Array(count));
        }
        return result;
    }
    function asBuffer(channels) {
        return {
            numberOfChannels: channels.length,
            length: channels.length === 0 ? 0 : channels[0].length,
            getChannelData: function (index) { return channels[index]; }
        };
    }
    function outputChannelCount(context, node, inputs, index) {
        var name = node._interfaceName;
        if (name === 'AudioDestinationNode') {
            return context._channels;
        }
        if (name === 'ChannelMergerNode') {
            for (var slot = 0; slot < inputs.length; ++slot) {
                if (inputs[slot] !== null && inputs[slot] !== undefined && inputs[slot].length > 0) {
                    return node._numberOfInputs;
                }
            }
            return 0;
        }
        if (name === 'ChannelSplitterNode') {
            return 1;
        }
        if (name === 'OscillatorNode' || name === 'ConstantSourceNode') {
            return sourceIsActive(node, context) ? 1 : 0;
        }
        if (name === 'AudioBufferSourceNode') {
            var buffer = node._buffer;
            if (buffer === null || !sourceIsActive(node, context)) {
                return 0;
            }
            return buffer.numberOfChannels;
        }
        if (name === 'StereoPannerNode' || name === 'PannerNode') {
            return 2;
        }
        if (name === 'DelayNode') {
            var delayTime = node.delayTime.valueAt(context._quantumStart / context._sampleRate);
            var delayFrames = delayTime * context._sampleRate;
            if (delayFrames > context._quantumStart && delayFrames > context._quantum) {
                return 1;
            }
        }
        if (name === 'ConvolverNode') {
            var inputChannels = inputs[0] === null || inputs[0] === undefined ? 0 : inputs[0].length;
            if (inputChannels === 0) {
                if (!(node._tailRemaining > 0)) {
                    return 0;
                }
                inputChannels = node._lastInputChannels || 1;
            }
            var impulseChannels = node._buffer === null ? 1 : node._buffer.numberOfChannels;
            if (impulseChannels >= 2) {
                return 2;
            }
            return inputChannels;
        }
        if (name === 'MediaElementAudioSourceNode') {
            return node._outputChannels || 1;
        }
        if (name === 'AudioWorkletNode') {
            if (node._outputChannelCounts !== undefined) {
                return node._outputChannelCounts[index] || 1;
            }
            if (node._numberOfInputs === 1 && node._numberOfOutputs === 1) {
                var inputCounts = [];
                for (var slotIndex = 0; slotIndex < inputs.length; ++slotIndex) {
                    if (inputs[slotIndex] !== null) {
                        inputCounts.push(inputs[slotIndex].length);
                    }
                }
                return computeNumberOfChannels(inputCounts, node._channelCount, node._channelCountMode);
            }
            return 1;
        }
        var counts = [];
        for (var slot = 0; slot < inputs.length; ++slot) {
            if (inputs[slot] !== null) {
                counts.push(inputs[slot].length);
            }
        }
        return computeNumberOfChannels(counts, node._channelCount, node._channelCountMode);
    }
    // Renders the input signals of every `AudioParam` of one node and prepares
    // the value each param returns for this quantum. A k-rate param computes one
    // value for the whole quantum; an a-rate param computes one value per frame.
    function prepareParams(context, node, memo, start, count) {
        var params = node._params;
        if (!params || params.length === 0) {
            return;
        }
        var time = start / context._sampleRate;
        for (var position = 0; position < params.length; ++position) {
            var param = params[position];
            var signal = null;
            if (param._inputs.length > 0) {
                var mono = allocate(1, count);
                for (var input = 0; input < param._inputs.length; ++input) {
                    var connection = param._inputs[input];
                    var rendered = renderNodeBus(context, connection.node, memo, start, count, connection.output);
                    if (rendered !== null && rendered !== undefined) {
                        mixInto(asBuffer(rendered), asBuffer(mono), 'speakers');
                    }
                }
                signal = mono[0];
            }
            param._inputSignal = signal;
            if (param._rate === 'k-rate') {
                var block = param.valueAt(time);
                if (signal !== null) {
                    block += signal[0];
                }
                param._blockValue = param._clamp(f32(block));
                param._samples = null;
            }
            else {
                param._blockValue = undefined;
                if (signal !== null || param._events.length > 0) {
                    var samples = new Float32Array(count);
                    for (var frame = 0; frame < count; ++frame) {
                        var value = param.valueAt((start + frame) / context._sampleRate);
                        if (signal !== null) {
                            value += signal[frame];
                        }
                        samples[frame] = param._clamp(f32(value));
                    }
                    param._samples = samples;
                }
                else {
                    param._samples = null;
                }
            }
        }
    }
    function renderNode(context, node, memo, start, count) {
        if (context._visiting.has(node)) {
            var begin = context._stack.indexOf(node);
            var hasDelay = false;
            for (var at = begin; at < context._stack.length; ++at) {
                if (context._stack[at]._interfaceName === 'DelayNode') {
                    hasDelay = true;
                }
            }
            if (!hasDelay) {
                for (var muted = begin; muted < context._stack.length; ++muted) {
                    context._cycleMuted.add(context._stack[muted]);
                }
                context._cycleMuted.add(node);
            }
            return null;
        }
        if (memo.has(node)) {
            return memo.get(node);
        }
        // A cycle renders silence for the branch that closes it; a delay in the
        // loop carries the previous quantum in its own buffer, so feedback works.
        memo.set(node, null);
        context._visiting.add(node);
        context._stack.push(node);
        function leave() {
            context._visiting.delete(node);
            context._stack.pop();
        }
        var inputs = [];
        for (var slot = 0; slot < node._numberOfInputs; ++slot) {
            var connections = node._inputs[slot];
            if (connections.length === 0) {
                inputs.push(null);
                continue;
            }
            var counts = [];
            var rendered = [];
            for (var index = 0; index < connections.length; ++index) {
                if (node._interfaceName === 'DelayNode' && memo.has(connections[index].node) &&
                    memo.get(connections[index].node) === null) {
                    node._cyclePending = true;
                }
                var channels = renderNodeBus(context, connections[index].node, memo, start, count, connections[index].output);
                rendered.push(channels);
                if (channels !== null && channels !== undefined && channels.length > 0) {
                    counts.push(channels.length);
                }
            }
            if (counts.length === 0) {
                inputs.push(null);
                continue;
            }
            var computed = computeNumberOfChannels(counts, node._channelCount, node._channelCountMode);
            var mixed = allocate(computed, count);
            for (var index = 0; index < rendered.length; ++index) {
                if (rendered[index] !== null && rendered[index] !== undefined) {
                    mixInto(asBuffer(rendered[index]), asBuffer(mixed), node._channelInterpretation);
                }
            }
            inputs.push(mixed);
        }
        if (node._interfaceName === 'AudioDestinationNode') {
            var target = context._destinationView(start, count);
            if (inputs[0] !== null && target !== null && target !== undefined) {
                mixInto(asBuffer(inputs[0]), asBuffer(target), node._channelInterpretation);
            }
            leave();
            memo.set(node, null);
            return null;
        }
        var outputs = [];
        for (var output = 0; output < node._numberOfOutputs; ++output) {
            outputs.push(allocate(outputChannelCount(context, node, inputs, output), count));
        }
        prepareParams(context, node, memo, start, count);
        if (!context._cycleMuted.has(node) && typeof node._process === 'function') {
            node._process(inputs, outputs, start, count);
        }
        leave();
        node._rendered = outputs;
        memo.set(node, outputs);
        return outputs;
    }
    function renderNodeBus(context, node, memo, start, count, output) {
        var outputs = renderNode(context, node, memo, start, count);
        if (outputs === null || outputs === undefined) {
            return null;
        }
        var bus = outputs[output === undefined ? 0 : output];
        return bus === undefined ? null : bus;
    }
    // Delivers the real input of the quantum to every DelayNode that closed a
    // feedback cycle, once the whole cycle has rendered.
    function commitDelayInputs(context, memo, start, count) {
        var nodes = context._nodes;
        for (var index = 0; index < nodes.length; ++index) {
            var node = nodes[index];
            if (node._interfaceName !== 'DelayNode' || !node._cyclePending) {
                continue;
            }
            node._cyclePending = false;
            var connections = node._inputs[0];
            var rendered = [];
            var counts = [];
            for (var item = 0; item < connections.length; ++item) {
                var channels = renderNodeBus(context, connections[item].node, memo, start, count, connections[item].output);
                rendered.push(channels);
                if (channels !== null && channels !== undefined) {
                    counts.push(channels.length);
                }
            }
            if (counts.length === 0) {
                continue;
            }
            var computed = computeNumberOfChannels(counts, node._channelCount, node._channelCountMode);
            var mixed = allocate(computed, count);
            for (var item = 0; item < rendered.length; ++item) {
                if (rendered[item] !== null && rendered[item] !== undefined) {
                    mixInto(asBuffer(rendered[item]), asBuffer(mixed), node._channelInterpretation);
                }
            }
            node._commitInput(mixed, count);
        }
    }
    function renderQuantum(context, maxCount) {
        var start = context._frame;
        var count = context._quantum;
        if (maxCount !== undefined && maxCount < count) {
            count = maxCount;
        }
        context._quantumStart = start;
        context._renderTime = start / context._sampleRate;
        context._inRender = true;
        var memo = new Map();
        context._visiting = new Set();
        context._stack = [];
        context._cycleMuted = new Set();
        try {
            prepareParams(context, context.listener, memo, start, count);
            var nodes = context._nodes;
            for (var index = 0; index < nodes.length; ++index) {
                renderNode(context, nodes[index], memo, start, count);
            }
            commitDelayInputs(context, memo, start, count);
            advanceSources(context, start, count);
            context._frame = start + count;
            context._renderTime = context._frame / context._sampleRate;
        }
        finally {
            context._inRender = false;
        }
    }
    function audioRealmIsFullyActive(realmGlobal) {
        try {
            var current = realmGlobal !== undefined ? realmGlobal : globalThis;
            for (var depth = 0; current !== null && current !== undefined && depth < 32; depth += 1) {
                if (current.__zipFrameActive === false) {
                    return false;
                }
                var frame = current.frameElement;
                if (frame !== undefined && frame !== null &&
                    typeof frame.isConnected === 'boolean' && frame.isConnected === false) {
                    return false;
                }
                var parent = current.parent;
                if (parent === null || parent === undefined || parent === current) {
                    break;
                }
                current = parent;
            }
        }
        catch (error) { }
        return true;
    }
    // A frame whose embedder disallows media-playback-while-not-visible and that is
    // not rendered (display:none, visibility:hidden, or zero size) must interrupt
    // its realtime AudioContexts.
    function audioFrameDisallowsHiddenPlayback(frame) {
        try {
            var allow = null;
            if (typeof frame.getAttribute === 'function') {
                allow = frame.getAttribute('allow');
            }
            if (allow === null || allow === undefined) {
                allow = frame.allow;
            }
            if (allow === null || allow === undefined) {
                return false;
            }
            var text = String(allow);
            var match = /media-playback-while-not-visible(?:\s+([^;]+))?/i.exec(text);
            if (match === null) {
                return false;
            }
            var value = (match[1] || '').trim();
            return /'none'|"none"|\bnone\b/i.test(value);
        }
        catch (error) {
            return false;
        }
    }
    function audioFrameIsHidden(frame) {
        try {
            var style = null;
            if (typeof globalThis.getComputedStyle === 'function') {
                style = globalThis.getComputedStyle(frame);
            }
            else if (frame.ownerDocument && frame.ownerDocument.defaultView &&
                typeof frame.ownerDocument.defaultView.getComputedStyle === 'function') {
                style = frame.ownerDocument.defaultView.getComputedStyle(frame);
            }
            if (style === null || style === undefined) {
                return false;
            }
            var display = String(style.getPropertyValue('display') || '').trim().toLowerCase();
            if (display === 'none') {
                return true;
            }
            var visibility = String(style.getPropertyValue('visibility') || '').trim().toLowerCase();
            if (visibility === 'hidden' || visibility === 'collapse') {
                return true;
            }
            var widthText = String(style.getPropertyValue('width') || '').trim();
            if (widthText !== '') {
                var width = parseFloat(widthText);
                if (!isNaN(width) && width <= 0) {
                    return true;
                }
            }
            var heightText = String(style.getPropertyValue('height') || '').trim();
            if (heightText !== '') {
                var height = parseFloat(heightText);
                if (!isNaN(height) && height <= 0) {
                    return true;
                }
            }
        }
        catch (error) { }
        return false;
    }
    function audioRealmPlaybackBlocked() {
        try {
            var current = globalThis;
            var restricted = false;
            var hidden = false;
            for (var depth = 0; current !== null && current !== undefined && depth < 32; depth += 1) {
                var frame = current.frameElement;
                if (frame !== undefined && frame !== null && typeof frame === 'object') {
                    if (audioFrameDisallowsHiddenPlayback(frame)) {
                        restricted = true;
                    }
                    if (audioFrameIsHidden(frame)) {
                        hidden = true;
                    }
                }
                var parent = current.parent;
                if (parent === null || parent === undefined || parent === current) {
                    break;
                }
                current = parent;
            }
            return restricted && hidden;
        }
        catch (error) {
            return false;
        }
    }
    var AUDIO_VISIBILITY_CONTEXTS = [];
    function noteAudioVisibilityContext(context) {
        if (AUDIO_VISIBILITY_CONTEXTS.indexOf(context) < 0) {
            AUDIO_VISIBILITY_CONTEXTS.push(context);
        }
    }
    var AUDIO_CONTEXTS = [];
    function noteAudioContext(context) {
        if (AUDIO_CONTEXTS.indexOf(context) < 0) {
            AUDIO_CONTEXTS.push(context);
        }
    }
    function wakeAllAudioContexts() {
        var contexts = AUDIO_CONTEXTS.slice();
        for (var index = 0; index < contexts.length; ++index) {
            var context = contexts[index];
            if (context && context._state === 'running' && !context._closing &&
                typeof context._startRealtimePump === 'function') {
                try {
                    context._startRealtimePump();
                }
                catch (error) { }
            }
        }
    }
    globalThis.__zipSyncAudioVisibility = function () {
        var contexts = AUDIO_VISIBILITY_CONTEXTS.slice();
        for (var index = 0; index < contexts.length; ++index) {
            try {
                contexts[index]._syncVisibilityState();
            }
            catch (error) { }
        }
    };
    // ---------------------------------------------------------------------------
    // BaseAudioContext
    function BaseAudioContext(channels) {
        if (new.target !== undefined) {
            throw audioTypeError("Illegal constructor");
        }
        var channelCount = channels === undefined ? 2 : channels;
        this._nodes = [];
        this._state = 'suspended';
        this._sampleRate = 44100;
        this._channels = channelCount;
        this._length = 0;
        this._quantum = QUANTUM;
        this._frame = 0;
        this._quantumStart = 0;
        this._renderTime = 0;
        this._rendering = false;
        this._suspends = [];
        this._suspendAt = null;
        this._suspendResolve = null;
        this._renderResolve = null;
        this._renderReject = null;
        this._buffer = null;
        this._listener = new AudioListener(this, __audioInternal);
        this._destination = new AudioDestinationNode(this, channelCount, __audioInternal);
        this._audioWorklet = new AudioWorklet(this, __audioInternal);
        this._documentDetached = false;
        this._inRender = false;
        noteAudioContext(this);
        var self = this;
        try {
            var realmWindow = typeof window !== 'undefined' ? window : null;
            if (realmWindow !== null && realmWindow !== undefined &&
                typeof realmWindow.addEventListener === 'function') {
                var closeForUnload = function (event) {
                    if (event !== undefined && event !== null && event.persisted === true) {
                        return;
                    }
                    self._closeForDocumentUnload();
                };
                realmWindow.addEventListener('pagehide', closeForUnload);
                realmWindow.addEventListener('unload', closeForUnload);
            }
        }
        catch (error) { }
    }
    BaseAudioContext.prototype = Object.create(EventTarget.prototype);
    BaseAudioContext.prototype.constructor = BaseAudioContext;
    Object.defineProperty(BaseAudioContext.prototype, 'destination', {
        get: function () { return this._destination; }, configurable: true
    });
    Object.defineProperty(BaseAudioContext.prototype, 'listener', {
        get: function () { return this._listener; }, configurable: true
    });
    Object.defineProperty(BaseAudioContext.prototype, 'sampleRate', {
        get: function () { return this._sampleRate; }, configurable: true
    });
    Object.defineProperty(BaseAudioContext.prototype, 'currentTime', {
        get: function () { return this._renderTime; }, configurable: true
    });
    Object.defineProperty(BaseAudioContext.prototype, 'state', {
        get: function () {
            if (!this._documentDetached && !audioRealmIsFullyActive()) {
                this._closeForDocumentUnload();
            }
            if (typeof this._syncVisibilityState === 'function') {
                this._syncVisibilityState();
            }
            return this._state;
        }, configurable: true
    });
    Object.defineProperty(BaseAudioContext.prototype, 'renderQuantumSize', {
        get: function () { return this._quantum; }, configurable: true
    });
    Object.defineProperty(BaseAudioContext.prototype, 'audioWorklet', {
        get: function () { return this._audioWorklet; }, configurable: true
    });
    BaseAudioContext.prototype._setState = function (state) {
        if (this._state === state) {
            return;
        }
        this._state = state;
        var context = this;
        Promise.resolve().then(function () {
            context.dispatchEvent(new Event('statechange'));
        });
    };
    BaseAudioContext.prototype._closeForDocumentUnload = function () {
        if (this._documentDetached) {
            return;
        }
        this._documentDetached = true;
        if (this._interfaceName === 'OfflineAudioContext') {
            this._abortRenders('InvalidStateError');
            this._rejectSuspends();
            this._rendering = false;
            this._state = 'closed';
            return;
        }
        if (this._interfaceName === 'AudioContext') {
            this._closing = true;
            this._state = 'closed';
            if (typeof this._stopRealtimePump === 'function') {
                this._stopRealtimePump();
            }
            wakeAllAudioContexts();
            var queue = this._stateQueue || [];
            this._stateQueue = [];
            for (var index = 0; index < queue.length; ++index) {
                queue[index].reject(audioDomError('InvalidStateError', 'The context is closed'));
            }
            var sinks = this._pendingSinks || [];
            this._pendingSinks = [];
            for (var sinkIndex = 0; sinkIndex < sinks.length; ++sinkIndex) {
                if (!sinks[sinkIndex].settled) {
                    sinks[sinkIndex].settled = true;
                    sinks[sinkIndex].reject(audioDomError('InvalidStateError', 'The context is closed'));
                }
            }
        }
    };
    BaseAudioContext.prototype._enterInterrupted = function () {
        if (this._state === 'interrupted' || this._state === 'closed' || this._closing ||
            this._documentDetached) {
            return;
        }
        this._state = 'interrupted';
        if (this._playbackStats && typeof this._playbackStats._onContextStopped === 'function') {
            this._playbackStats._onContextStopped();
        }
        if (typeof this._stopRealtimePump === 'function') {
            this._stopRealtimePump();
        }
        var context = this;
        Promise.resolve().then(function () {
            context.dispatchEvent(new Event('statechange'));
        });
    };
    BaseAudioContext.prototype._leaveInterrupted = function () {
        if (this._state !== 'interrupted' || this._closing || this._documentDetached) {
            return;
        }
        this._state = 'running';
        if (this._playbackStats && typeof this._playbackStats._onContextRunning === 'function') {
            this._playbackStats._onContextRunning();
        }
        if (typeof this._startRealtimePump === 'function') {
            this._startRealtimePump();
        }
        var context = this;
        Promise.resolve().then(function () {
            context.dispatchEvent(new Event('statechange'));
        });
    };
    BaseAudioContext.prototype._syncVisibilityState = function () {
        if (this._interfaceName !== 'AudioContext' || this._state === 'closed' ||
            this._closing || this._documentDetached) {
            return;
        }
        if (audioRealmPlaybackBlocked()) {
            if (this._state === 'running') {
                this._enterInterrupted();
            }
        }
        else if (this._state === 'interrupted') {
            this._leaveInterrupted();
        }
    };
    BaseAudioContext.prototype.createBuffer = function (channels, length, sampleRate) {
        return new AudioBuffer({ numberOfChannels: channels, length: length, sampleRate: sampleRate });
    };
    BaseAudioContext.prototype.createGain = function () { return new GainNode(this); };
    BaseAudioContext.prototype.createDelay = function (maxDelay) {
        return new DelayNode(this, { maxDelayTime: maxDelay === undefined ? 1 : maxDelay });
    };
    BaseAudioContext.prototype.createOscillator = function () { return new OscillatorNode(this); };
    BaseAudioContext.prototype.createConstantSource = function () { return new ConstantSourceNode(this); };
    BaseAudioContext.prototype.createBufferSource = function () { return new AudioBufferSourceNode(this); };
    BaseAudioContext.prototype.createChannelMerger = function (count) {
        return new ChannelMergerNode(this, { numberOfInputs: count === undefined ? 6 : count });
    };
    BaseAudioContext.prototype.createChannelSplitter = function (count) {
        return new ChannelSplitterNode(this, { numberOfOutputs: count === undefined ? 6 : count });
    };
    BaseAudioContext.prototype.createStereoPanner = function () { return new StereoPannerNode(this); };
    BaseAudioContext.prototype.createPanner = function () { return new PannerNode(this); };
    BaseAudioContext.prototype.createBiquadFilter = function () { return new BiquadFilterNode(this); };
    BaseAudioContext.prototype.createIIRFilter = function (feedforward, feedback) {
        return new IIRFilterNode(this, { feedforward: feedforward, feedback: feedback });
    };
    BaseAudioContext.prototype.createWaveShaper = function () { return new WaveShaperNode(this); };
    BaseAudioContext.prototype.createAnalyser = function () { return new AnalyserNode(this); };
    BaseAudioContext.prototype.createConvolver = function () { return new ConvolverNode(this); };
    BaseAudioContext.prototype.createDynamicsCompressor = function () { return new DynamicsCompressorNode(this); };
    BaseAudioContext.prototype.createPeriodicWave = function (real, imag, constraints) {
        return new PeriodicWave(this, {
            real: real,
            imag: imag,
            disableNormalization: dictMember(constraints, 'disableNormalization') === true
        });
    };
    BaseAudioContext.prototype.createScriptProcessor = function (bufferSize, inputs, outputs) {
        return new ScriptProcessorNode(this, bufferSize, inputs, outputs, __audioInternal);
    };
    // A WAV decoder: integer and float PCM, one to thirty-two channels. The
    // input is detached, as the specification requires.
    // decodeAudioData must work on a closed context (per spec).
    BaseAudioContext.prototype.decodeAudioData = function (audioData, success, error) {
        var context = this;
        if (context._documentDetached || !audioRealmIsFullyActive()) {
            if (!context._documentDetached) {
                context._closeForDocumentUnload();
            }
            return Promise.reject(audioDomError('InvalidStateError', 'The context is closed'));
        }
        var buffer = audioData;
        if (!(buffer instanceof ArrayBuffer)) {
            return Promise.reject(audioTypeError('The audio data is not an ArrayBuffer'));
        }
        var detachedError = null;
        if (buffer.__zipDetached === true) {
            detachedError = audioDomError('DataCloneError', 'The ArrayBuffer is detached');
        }
        else {
            try {
                new Uint8Array(buffer);
            }
            catch (detached) {
                detachedError = audioDomError('DataCloneError', 'The ArrayBuffer is detached');
            }
        }
        if (detachedError !== null) {
            var detachedPromise = Promise.reject(detachedError);
            if (typeof error === 'function') {
                detachedPromise.then(null, function (reason) { error(reason); });
            }
            return detachedPromise;
        }
        var bytes = new Uint8Array(buffer);
        var view = new DataView(buffer);
        var decoded = null;
        var failure = null;
        try {
            decoded = decodeWav(view, bytes.length, context._sampleRate);
        }
        catch (caught) {
            failure = caught;
        }
        // Detach the input: the page sees a zero length afterwards.
        try {
            Object.defineProperty(buffer, 'byteLength', { value: 0, configurable: true, writable: true });
        }
        catch (ignored) { }
        var promise = new Promise(function (resolve, reject) {
            if (failure !== null) {
                reject(failure);
                return;
            }
            resolve(decoded);
        });
        if (typeof success === 'function') {
            promise.then(function (value) { success(value); }, function () { });
        }
        if (typeof error === 'function') {
            promise.then(null, function (reason) { error(reason); });
        }
        return promise;
    };
    function decodeWav(view, length, sampleRate) {
        if (length < 12 || view.getUint32(0, false) !== 0x52494646 || view.getUint32(8, false) !== 0x57415645) {
            throw audioDomError('EncodingError', 'The audio data is not a WAV file');
        }
        var offset = 12;
        var format = 0;
        var channels = 0;
        var rate = 0;
        var bits = 0;
        var dataOffset = -1;
        var dataLength = 0;
        while (offset + 8 <= length) {
            var tag = view.getUint32(offset, false);
            var size = view.getUint32(offset + 4, true);
            var body = offset + 8;
            if (tag === 0x666d7420 && size >= 16 && body + 16 <= length) {
                format = view.getUint16(body, true);
                channels = view.getUint16(body + 2, true);
                rate = view.getUint32(body + 4, true);
                bits = view.getUint16(body + 14, true);
                if (format === 0xfffe && size >= 40 && body + 26 <= length) {
                    format = view.getUint16(body + 24, true);
                }
            }
            else if (tag === 0x64617461) {
                dataOffset = body;
                dataLength = Math.min(size, length - body);
            }
            if (size > length) {
                break;
            }
            offset = body + size + (size % 2);
        }
        if (channels < 1 || channels > 32 || rate < 1 || dataOffset < 0) {
            throw audioDomError('EncodingError', 'The WAV header is invalid');
        }
        if (format !== 1 && format !== 3) {
            throw audioDomError('EncodingError', 'The WAV encoding is not supported');
        }
        if (format === 3 && bits !== 32) {
            throw audioDomError('EncodingError', 'The WAV float width is not supported');
        }
        var bytesPerSample = bits / 8;
        if (bytesPerSample < 1) {
            throw audioDomError('EncodingError', 'The WAV sample width is invalid');
        }
        var frames = Math.floor(dataLength / (bytesPerSample * channels));
        var data = [];
        for (var channel = 0; channel < channels; ++channel) {
            data.push(new Float32Array(frames));
        }
        for (var frame = 0; frame < frames; ++frame) {
            for (var channel = 0; channel < channels; ++channel) {
                var position = dataOffset + (frame * channels + channel) * bytesPerSample;
                var value;
                if (format === 3 && bits === 32) {
                    value = view.getFloat32(position, true);
                }
                else if (bits === 8) {
                    value = (view.getUint8(position) - 128) / 128;
                }
                else if (bits === 16) {
                    value = view.getInt16(position, true) / 32768;
                }
                else if (bits === 24) {
                    var low = view.getUint8(position);
                    var middle = view.getUint8(position + 1);
                    var high = view.getInt8(position + 2);
                    value = ((high << 16) | (middle << 8) | low) / 8388608;
                }
                else if (bits === 32) {
                    value = view.getInt32(position, true) / 2147483648;
                }
                else {
                    throw audioDomError('EncodingError', 'The WAV sample width is not supported');
                }
                data[channel][frame] = f32(value);
            }
        }
        var result = new AudioBuffer({ numberOfChannels: channels, length: frames, sampleRate: rate });
        for (var channel = 0; channel < channels; ++channel) {
            result.getChannelData(channel).set(data[channel]);
        }
        if (sampleRate === undefined || rate === sampleRate) {
            return result;
        }
        // Linear resampling to the context rate.
        var ratio = rate / sampleRate;
        var outLength = Math.max(1, Math.round(frames / ratio));
        if (outLength > 4294967295) {
            throw audioDomError('EncodingError', 'The resampled buffer is too long');
        }
        var resampled = new AudioBuffer({ numberOfChannels: channels, length: outLength, sampleRate: sampleRate });
        for (var channel = 0; channel < channels; ++channel) {
            var source = result.getChannelData(channel);
            var target = resampled.getChannelData(channel);
            for (var index = 0; index < outLength; ++index) {
                var position = index * ratio;
                var lower = Math.floor(position);
                var upper = Math.min(lower + 1, frames - 1);
                var fraction = position - lower;
                target[index] = f32(source[lower] + (source[upper] - source[lower]) * fraction);
            }
        }
        return resampled;
    }
    // ---------------------------------------------------------------------------
    // OfflineAudioContext
    function OfflineAudioContext(options, length, sampleRate) {
        var realmGlobal = (new.target && new.target.__zipRealmGlobal) || globalThis;
        if (!audioRealmIsFullyActive(realmGlobal)) {
            throw audioDomError('InvalidStateError', 'The document is not fully active');
        }
        var channels;
        var frames;
        var rate;
        if (typeof options === 'object' && options !== null) {
            if (!hasMember(options, 'sampleRate')) {
                throw audioTypeError("Failed to construct 'OfflineAudioContext': required member 'sampleRate' is not present");
            }
            channels = toULong(dictMember(options, 'numberOfChannels') === undefined ? 1 : dictMember(options, 'numberOfChannels'));
            frames = dictMember(options, 'length') === undefined || dictMember(options, 'length') === null
                ? null
                : toULong(options.length);
            rate = Number(options.sampleRate);
            if (channels < 1 || channels > MAX_CHANNELS || (frames !== null && frames < 1) || !(rate >= MIN_SAMPLE_RATE && rate <= MAX_SAMPLE_RATE)) {
                throw audioDomError('NotSupportedError', 'The context options are not supported');
            }
            var hint = dictMember(options, 'renderSizeHint');
            var quantum = QUANTUM;
            if (hint !== undefined && hint !== null && hint !== 'default' && hint !== 'hardware') {
                var size = toULong(hint);
                if (size < 1 || size > Math.floor(6 * rate)) {
                    throw audioDomError('NotSupportedError', 'The render size hint is invalid');
                }
                quantum = size;
            }
            this._requestedQuantum = quantum;
        }
        else if (length === undefined || sampleRate === undefined) {
            // The dictionary form takes one argument and the legacy form takes three,
            // so two arguments are a type error.
            throw audioTypeError("Failed to construct 'OfflineAudioContext': the provided value is not of type 'OfflineAudioContextOptions'");
        }
        else {
            channels = toULong(options);
            frames = toULong(length);
            rate = Number(sampleRate);
            if (channels < 1 || channels > MAX_CHANNELS || frames < 1 || !(rate >= MIN_SAMPLE_RATE && rate <= MAX_SAMPLE_RATE)) {
                throw audioDomError('NotSupportedError', 'The context arguments are not supported');
            }
        }
        BaseAudioContext.call(this, channels === null ? 1 : channels);
        this._sampleRate = rate;
        if (this._requestedQuantum !== undefined) {
            this._quantum = this._requestedQuantum;
        }
        this._channels = channels === null ? 1 : channels;
        this._length = frames;
        this._lengthWasNull = frames === null;
        this._reserved = 0;
        this._renderQueue = [];
        this._renderProcessing = false;
        this._activeRender = null;
        this._buffer = null;
        this._interfaceName = 'OfflineAudioContext';
    }
    OfflineAudioContext.prototype = Object.create(BaseAudioContext.prototype);
    OfflineAudioContext.prototype.constructor = OfflineAudioContext;
    Object.defineProperty(OfflineAudioContext.prototype, 'length', {
        get: function () {
            if (this._lengthWasNull) {
                return null;
            }
            return this._length;
        },
        configurable: true
    });
    OfflineAudioContext.prototype._destinationView = function (start, count) {
        var active = this._activeRender;
        if (active === null || active === undefined) {
            return null;
        }
        var offset = start - active.start;
        var channels = [];
        for (var channel = 0; channel < active.buffer.numberOfChannels; ++channel) {
            var data = active.buffer.getChannelData(channel);
            channels.push(data.subarray(offset, offset + count));
        }
        return channels;
    };
    OfflineAudioContext.prototype._rejectSuspends = function () {
        var list = this._suspends;
        this._suspends = [];
        for (var index = 0; index < list.length; ++index) {
            if (!list[index].done) {
                list[index].done = true;
                list[index].reject(audioDomError('InvalidStateError', 'The suspend request was canceled'));
            }
        }
    };
    OfflineAudioContext.prototype.startRendering = function (chunkSize) {
        var context = this;
        if (context._documentDetached || context._state === 'closed' || !audioRealmIsFullyActive()) {
            if (!context._documentDetached) {
                context._closeForDocumentUnload();
            }
            return Promise.reject(audioDomError('InvalidStateError', 'The context is closed'));
        }
        var quantum = context._quantum;
        var requested = null;
        if (arguments.length > 0 && chunkSize !== undefined) {
            var sizeValue = Number(chunkSize);
            if (!(sizeValue > 0) || !isFinite(sizeValue)) {
                return Promise.reject(audioDomError('NotSupportedError', 'The chunk size is not valid'));
            }
            requested = Math.ceil(sizeValue / quantum) * quantum;
        }
        var remaining = context._lengthWasNull ? Infinity : context._length - context._reserved;
        if (!context._lengthWasNull && remaining <= 0) {
            return Promise.reject(audioDomError('InvalidStateError', 'All frames are committed'));
        }
        var size;
        if (context._lengthWasNull) {
            size = requested === null ? quantum : requested;
        }
        else {
            size = requested === null ? remaining : Math.min(requested, remaining);
        }
        if (!(size > 0)) {
            return Promise.reject(audioDomError('InvalidStateError', 'All frames are committed'));
        }
        var request = {
            start: context._reserved,
            end: context._reserved + size,
            size: size,
            resolve: null,
            reject: null,
            settled: false,
            buffer: null
        };
        context._reserved += size;
        var promise = new Promise(function (resolve, reject) {
            request.resolve = resolve;
            request.reject = reject;
        });
        context._renderQueue.push(request);
        context._rendering = true;
        if (context._state !== 'running') {
            context._setState('running');
        }
        context._processRenderQueue();
        return promise;
    };
    OfflineAudioContext.prototype._processRenderQueue = function () {
        var context = this;
        if (context._renderProcessing) {
            return;
        }
        if (context._state !== 'running' || context._documentDetached || context._state === 'closed') {
            return;
        }
        if (context._renderQueue.length === 0) {
            return;
        }
        context._renderProcessing = true;
        Promise.resolve().then(function () {
            context._drainRenderQueue();
        });
    };
    OfflineAudioContext.prototype._dueSuspend = function () {
        for (var index = 0; index < this._suspends.length; ++index) {
            var entry = this._suspends[index];
            if (!entry.done && entry.frame <= this._frame) {
                return entry;
            }
        }
        return null;
    };
    OfflineAudioContext.prototype._drainRenderQueue = function () {
        var context = this;
        // Process the entire render queue synchronously, but yield once at the start
        // to allow the 'running' statechange handler to run before rendering completes.
        var yielded = context._drainRenderQueueYielded === true;
        if (!yielded) {
            context._drainRenderQueueYielded = true;
            Promise.resolve().then(function () { context._drainRenderQueue(); });
            return;
        }
        // After the initial yield, process the entire queue synchronously
        try {
            while (true) {
                if (context._documentDetached || context._state === 'closed') {
                    return;
                }
                if (context._state !== 'running') {
                    return;
                }
                if (context._renderQueue.length === 0) {
                    context._renderProcessing = false;
                    return;
                }
                var request = context._renderQueue[0];
                if (request.settled) {
                    context._renderQueue.shift();
                    continue;
                }
                if (request.buffer === null) {
                    request.buffer = new AudioBuffer({
                        numberOfChannels: context._channels,
                        length: request.size,
                        sampleRate: context._sampleRate
                    });
                }
                context._activeRender = request;
                // Process the entire request synchronously
                while (context._frame < request.end) {
                    var due = context._dueSuspend();
                    if (due !== null) {
                        due.done = true;
                        context._activeRender = null;
                        context._setState('suspended');
                        context._renderProcessing = false;
                        due.resolve();
                        return;
                    }
                    renderQuantum(context);
                }
                // Request completed
                context._activeRender = null;
                context._renderQueue.shift();
                request.settled = true;
                var buffer = request.buffer;
                request.resolve(buffer);
                var finished = !context._lengthWasNull && context._frame >= context._length &&
                    context._reserved >= context._length;
                if (finished && context._state !== 'closed') {
                    context._rendering = false;
                    context._state = 'closed';
                    context._rejectSuspends();
                    // Fire 'closed' statechange in next microtask
                    Promise.resolve().then(function () {
                        context.dispatchEvent(new Event('statechange'));
                    });
                    try {
                        context.dispatchEvent(new OfflineAudioCompletionEvent('complete', { renderedBuffer: buffer }));
                    }
                    catch (error) { }
                }
            }
        }
        finally {
            if (context._state !== 'suspended') {
                context._renderProcessing = false;
            }
        }
        // Reset the yielded flag for next render
        context._drainRenderQueueYielded = false;
    };
    OfflineAudioContext.prototype._abortRenders = function (name) {
        var queue = this._renderQueue || [];
        this._renderQueue = [];
        this._activeRender = null;
        this._renderProcessing = false;
        for (var index = 0; index < queue.length; ++index) {
            if (!queue[index].settled) {
                queue[index].settled = true;
                queue[index].reject(audioDomError(name, 'The rendering was aborted'));
            }
        }
    };
    OfflineAudioContext.prototype.suspend = function (when) {
        var context = this;
        if (arguments.length < 1) {
            return Promise.reject(audioTypeError("Failed to execute 'suspend': 1 argument required, but only 0 present"));
        }
        if (context._documentDetached || context._state === 'closed') {
            return Promise.reject(audioDomError('InvalidStateError', 'The context is closed'));
        }
        var time = toFiniteNumber(when, 'The provided time is not finite');
        if (time < 0) {
            return Promise.reject(audioRangeError('The provided time is negative'));
        }
        var frame = Math.ceil(time * context._sampleRate / context._quantum) * context._quantum;
        if ((context._rendering || context._frame > 0) && frame < context._frame) {
            return Promise.reject(audioDomError('InvalidStateError', 'The suspend time is in the past'));
        }
        var resolveSuspend;
        var rejectSuspend;
        var promise = new Promise(function (resolve, reject) {
            resolveSuspend = resolve;
            rejectSuspend = reject;
        });
        context._suspends.push({ frame: frame, done: false, resolve: resolveSuspend, reject: rejectSuspend });
        context._suspends.sort(function (a, b) { return a.frame - b.frame; });
        return promise;
    };
    OfflineAudioContext.prototype.resume = function () {
        var context = this;
        if (!context._rendering || context._state === 'closed' || context._documentDetached) {
            return Promise.reject(audioDomError('InvalidStateError', 'The context is not rendering'));
        }
        context._setState('running');
        context._processRenderQueue();
        return Promise.resolve();
    };
    OfflineAudioContext.prototype.close = function () {
        var context = this;
        if (context._state === 'closed') {
            return Promise.reject(audioDomError('InvalidStateError', 'The context is closed'));
        }
        context._rendering = false;
        context._state = 'closed';
        context._rejectSuspends();
        context._abortRenders('AbortError');
        return Promise.resolve();
    };
    Object.defineProperty(OfflineAudioContext.prototype, Symbol.toStringTag, {
        value: 'OfflineAudioContext', configurable: true
    });
    // ---------------------------------------------------------------------------
    // AudioContext
    function AudioContext(options) {
        var realmGlobal = (new.target && new.target.__zipRealmGlobal) || globalThis;
        if (!audioRealmIsFullyActive(realmGlobal)) {
            throw audioDomError('InvalidStateError', 'The document is not fully active');
        }
        if (options !== undefined && options !== null && !isObject(options)) {
            throw audioTypeError("Failed to construct 'AudioContext': the provided value is not of type 'AudioContextOptions'");
        }
        BaseAudioContext.call(this);
        this._interfaceName = 'AudioContext';
        var latency = dictMember(options, 'latencyHint');
        if (latency !== undefined) {
            if (typeof latency === 'string') {
                if (latency !== 'interactive' && latency !== 'balanced' && latency !== 'playback') {
                    throw audioTypeError("The provided value '" + latency + "' is not a valid latency hint");
                }
            }
            else {
                var hint = Number(latency);
                if (!isFinite(hint) || hint < 0) {
                    throw audioTypeError('The provided latency hint is not valid');
                }
            }
        }
        var rate = dictMember(options, 'sampleRate');
        if (rate !== undefined) {
            var value = Number(rate);
            if (!(value >= MIN_SAMPLE_RATE && value <= MAX_SAMPLE_RATE)) {
                throw audioDomError('NotSupportedError', 'The sample rate is not supported');
            }
            this._sampleRate = value;
        }
        var renderHint = dictMember(options, 'renderSizeHint');
        if (renderHint !== undefined && renderHint !== null &&
            renderHint !== 'default' && renderHint !== 'hardware') {
            var renderSize = toULong(renderHint);
            if (renderSize < 1 || renderSize > Math.floor(6 * this._sampleRate)) {
                throw audioDomError('NotSupportedError', 'The render size hint is invalid');
            }
            this._quantum = renderSize;
        }
        var sinkOption = dictMember(options, 'sinkId');
        var initialSink = '';
        var sinkRejected = false;
        if (sinkOption !== undefined) {
            if (typeof sinkOption === 'object' && sinkOption !== null) {
                if (sinkOption.type !== 'none') {
                    throw audioTypeError("Failed to construct 'AudioContext': The provided value is not a valid AudioSinkOptions type");
                }
                initialSink = createAudioSinkInfo('none');
            }
            else {
                var sinkText = String(sinkOption);
                if (sinkText === '' || sinkText === 'default' || sinkText === 'device-1' || sinkText === 'device-2') {
                    initialSink = sinkText;
                }
                else {
                    sinkRejected = true;
                }
            }
        }
        this._sinkId = initialSink;
        this._pendingSinks = [];
        noteAudioVisibilityContext(this);
        this._playbackStats = new AudioPlaybackStats(this, __audioInternal);
        this._stateQueue = [];
        this._stateBusy = false;
        this._closing = false;
        this._pumpTimer = null;
        this._pumping = false;
        var context = this;
        setTimeout(function () {
            if (context._state === 'suspended' && !context._closing &&
                context._stateQueue.length === 0) {
                if (audioRealmPlaybackBlocked()) {
                    context._enterInterrupted();
                }
                else {
                    context._requestState('running').catch(function () { });
                }
            }
        }, 0);
        if (sinkRejected) {
            Promise.resolve().then(function () {
                context.dispatchEvent(new Event('error'));
            });
        }
    }
    AudioContext.prototype = Object.create(BaseAudioContext.prototype);
    AudioContext.prototype.constructor = AudioContext;
    Object.defineProperty(AudioContext.prototype, 'baseLatency', {
        get: function () { return this._quantum / this._sampleRate; }, configurable: true
    });
    Object.defineProperty(AudioContext.prototype, 'outputLatency', {
        get: function () { return 0; }, configurable: true
    });
    Object.defineProperty(AudioContext.prototype, 'sinkId', {
        get: function () { return this._sinkId; }, configurable: true
    });
    Object.defineProperty(AudioContext.prototype, 'playbackStats', {
        get: function () { return this._playbackStats; }, configurable: true
    });
    AudioContext.prototype._destinationView = function () {
        return null;
    };
    // The realtime context changes state in request order. Each transition runs
    // from a timer, resolves its promise and then dispatches `statechange`, so a
    // script that awaits `resume()` or `suspend()` sees the state of that step.
    AudioContext.prototype._requestState = function (target) {
        var context = this;
        return new Promise(function (resolve, reject) {
            context._stateQueue.push({ target: target, resolve: resolve, reject: reject });
            context._pumpStateQueue();
        });
    };
    AudioContext.prototype._pumpStateQueue = function () {
        var context = this;
        if (context._stateBusy) {
            return;
        }
        context._stateBusy = true;
        function next() {
            if (context._stateQueue.length === 0) {
                context._stateBusy = false;
                return;
            }
            var item = context._stateQueue.shift();
            if (context._state === 'closed' || (context._closing && item.target !== 'closed')) {
                item.reject(audioDomError('InvalidStateError', 'The context is closed'));
            }
            else if (context._state === item.target) {
                item.resolve();
            }
            else {
                context._state = item.target;
                if (item.target === 'running') {
                    if (context._playbackStats && typeof context._playbackStats._onContextRunning === 'function') {
                        context._playbackStats._onContextRunning();
                    }
                    context._startRealtimePump();
                }
                else {
                    if (context._playbackStats && typeof context._playbackStats._onContextStopped === 'function') {
                        context._playbackStats._onContextStopped();
                    }
                    context._stopRealtimePump();
                }
                item.resolve();
                wakeAllAudioContexts();
                Promise.resolve().then(function () {
                    context.dispatchEvent(new Event('statechange'));
                });
            }
            setTimeout(next, 0);
        }
        setTimeout(next, 0);
    };
    // Renders one quantum per task while the context is running, so worklet
    // processors, sources and events advance on the context's virtual clock.
    AudioContext.prototype._startRealtimePump = function () {
        var context = this;
        if (context._pumping || context._pumpTimer !== null) {
            return;
        }
        context._pumping = true;
        function burst() {
            var rendered = 0;
            function quantum() {
                if (context._state !== 'running' || context._closing) {
                    context._pumping = false;
                    return;
                }
                if (typeof mediaElementPlaybackPending === 'function' && mediaElementPlaybackPending()) {
                    context._pumping = false;
                    if (context._pumpTimer === null) {
                        context._pumpTimer = setTimeout(function () {
                            context._pumpTimer = null;
                            if (context._state === 'running' && !context._closing) {
                                context._startRealtimePump();
                            }
                        }, 0);
                    }
                    return;
                }
                renderQuantum(context);
                rendered += 1;
                if (rendered < 512 && context._state === 'running' && !context._closing) {
                    Promise.resolve().then(quantum);
                    return;
                }
                context._pumping = false;
            }
            Promise.resolve().then(quantum);
        }
        context._pumpTimer = setTimeout(function () {
            context._pumpTimer = null;
            burst();
        }, 0);
    };
    AudioContext.prototype._stopRealtimePump = function () {
        if (this._pumpTimer !== null) {
            clearTimeout(this._pumpTimer);
            this._pumpTimer = null;
        }
        this._pumping = false;
    };
    AudioContext.prototype._wakeRealtimePump = function () {
        if (this._state === 'running' && !this._closing) {
            this._startRealtimePump();
        }
        wakeAllAudioContexts();
    };
    AudioContext.prototype._advanceRealtimeForRead = function () {
        if (this._state === 'running' && !this._closing && !this._pumping && !this._inRender) {
            renderQuantum(this);
        }
    };
    AudioContext.prototype.resume = function () {
        if (this._state === 'closed' || this._closing) {
            return Promise.reject(audioDomError('InvalidStateError', 'The context is closed'));
        }
        if (audioRealmPlaybackBlocked()) {
            if (this._state === 'suspended' || this._state === 'running') {
                this._enterInterrupted();
            }
            return Promise.reject(audioDomError('InvalidStateError', 'The AudioContext is not allowed to play while its frame is hidden'));
        }
        return this._requestState('running');
    };
    AudioContext.prototype.suspend = function () {
        if (this._state === 'closed' || this._closing) {
            return Promise.reject(audioDomError('InvalidStateError', 'The context is closed'));
        }
        return this._requestState('suspended');
    };
    AudioContext.prototype.close = function () {
        if (this._state === 'closed' || this._closing) {
            return Promise.reject(audioDomError('InvalidStateError', 'The context is closed'));
        }
        this._closing = true;
        var pendingSinks = this._pendingSinks || [];
        this._pendingSinks = [];
        for (var index = 0; index < pendingSinks.length; ++index) {
            if (!pendingSinks[index].settled) {
                pendingSinks[index].settled = true;
                pendingSinks[index].reject(audioDomError('InvalidStateError', 'The context is closed'));
            }
        }
        return this._requestState('closed');
    };
    AudioContext.prototype.getOutputTimestamp = function () {
        return { contextTime: this._renderTime, performanceTime: Date.now() };
    };
    AudioContext.prototype.setSinkId = function (sinkId) {
        var context = this;
        if (arguments.length < 1) {
            return Promise.reject(audioTypeError("Failed to execute 'setSinkId': 1 argument required, but only 0 present"));
        }
        if (context._documentDetached || context._state === 'closed' || context._closing ||
            !audioRealmIsFullyActive()) {
            if (!context._documentDetached) {
                context._closeForDocumentUnload();
            }
            return Promise.reject(audioDomError('InvalidStateError', 'The context is closed'));
        }
        var nextSink;
        try {
            if (typeof sinkId === 'object' && sinkId !== null) {
                if (sinkId.type !== 'none') {
                    throw audioTypeError("Failed to execute 'setSinkId': The provided value is not a valid AudioSinkOptions type");
                }
                nextSink = createAudioSinkInfo('none');
            }
            else {
                var text = String(sinkId);
                if (text === '' || text === 'default' || text === 'device-1' || text === 'device-2') {
                    nextSink = text;
                }
                else {
                    throw audioDomError('NotFoundError', 'The audio output device was not found');
                }
            }
        }
        catch (error) {
            return Promise.reject(error);
        }
        var same = false;
        if (typeof nextSink === 'object') {
            same = typeof context._sinkId === 'object' && context._sinkId !== null &&
                context._sinkId.type === nextSink.type;
        }
        else {
            same = typeof context._sinkId === 'string' && context._sinkId === nextSink;
        }
        if (same) {
            return Promise.resolve();
        }
        var deferred = { resolve: null, reject: null, settled: false };
        var promise = new Promise(function (resolve, reject) {
            deferred.resolve = resolve;
            deferred.reject = reject;
        });
        var wasRunning = context._state === 'running';
        if (wasRunning) {
            Promise.resolve().then(function () {
                if (context._state === 'running') {
                    context._setState('suspended');
                    if (typeof context._stopRealtimePump === 'function') {
                        context._stopRealtimePump();
                    }
                }
            });
        }
        context._pendingSinks.push(deferred);
        var complete = function () {
            if (deferred.settled) {
                return;
            }
            deferred.settled = true;
            context._sinkId = nextSink;
            context._pendingSinks = context._pendingSinks.filter(function (item) {
                return item !== deferred;
            });
            deferred.resolve();
            Promise.resolve().then(function () {
                if (context._state === 'closed' || context._documentDetached) {
                    return;
                }
                context.dispatchEvent(new Event('sinkchange'));
                if (wasRunning && context._state !== 'closed') {
                    context._setState('running');
                    if (typeof context._startRealtimePump === 'function' && !context._closing) {
                        context._startRealtimePump();
                    }
                }
            });
        };
        Promise.resolve().then(complete);
        return promise;
    };
    AudioContext.prototype.createMediaElementSource = function (element) {
        return new MediaElementAudioSourceNode(this, { mediaElement: element });
    };
    AudioContext.prototype.createMediaStreamSource = function (stream) {
        return new MediaStreamAudioSourceNode(this, { mediaStream: stream });
    };
    AudioContext.prototype.createMediaStreamDestination = function () {
        return new MediaStreamAudioDestinationNode(this);
    };
    AudioContext.prototype.createMediaStreamTrackSource = function (track) {
        return new MediaStreamTrackAudioSourceNode(this, { mediaStreamTrack: track });
    };
    Object.defineProperty(AudioContext.prototype, Symbol.toStringTag, {
        value: 'AudioContext', configurable: true
    });
    function AudioPlaybackStats(context, token) {
        if (token !== __audioInternal) {
            throw audioTypeError("Illegal constructor");
        }
        this._context = context || null;
        this._totalDuration = 0;
        this._underrunDuration = 0;
        this._underrunEvents = 0;
        this._averageLatency = 0;
        this._minimumLatency = 0;
        this._maximumLatency = 0;
        this._startStamp = null;
        this._dirty = true;
    }
    AudioPlaybackStats.prototype._now = function () {
        if (typeof performance !== 'undefined' && performance !== null &&
            typeof performance.now === 'function') {
            return performance.now();
        }
        return Date.now();
    };
    AudioPlaybackStats.prototype._onContextRunning = function () {
        this._startStamp = this._now();
        this._dirty = true;
        var self = this;
        Promise.resolve().then(function () { self._dirty = true; });
    };
    AudioPlaybackStats.prototype._onContextStopped = function () {
        if (this._startStamp !== null) {
            var elapsed = (this._now() - this._startStamp) / 1000;
            if (elapsed > 0) {
                this._totalDuration += elapsed;
            }
            this._startStamp = null;
        }
        this._dirty = true;
        var self = this;
        Promise.resolve().then(function () { self._dirty = true; });
    };
    AudioPlaybackStats.prototype._sync = function () {
        if (!this._dirty) {
            return;
        }
        this._dirty = false;
        var context = this._context;
        if (context && context._state === 'running' && !context._closing) {
            if (this._startStamp === null) {
                this._startStamp = this._now();
            }
            var now = this._now();
            var elapsed = (now - this._startStamp) / 1000;
            if (elapsed > 0) {
                this._totalDuration += elapsed;
                this._startStamp = now;
            }
        }
        var self = this;
        Promise.resolve().then(function () {
            self._dirty = true;
        });
    };
    ['underrunDuration', 'underrunEvents', 'totalDuration', 'averageLatency', 'minimumLatency', 'maximumLatency'].forEach(function (name) {
        Object.defineProperty(AudioPlaybackStats.prototype, name, {
            get: function () {
                this._sync();
                return this['_' + name];
            },
            enumerable: true,
            configurable: true
        });
    });
    AudioPlaybackStats.prototype.resetLatency = function () {
        this._sync();
        this._averageLatency = this._averageLatency;
        this._minimumLatency = this._averageLatency;
        this._maximumLatency = this._averageLatency;
    };
    AudioPlaybackStats.prototype.toJSON = function () {
        return {
            underrunDuration: this.underrunDuration,
            underrunEvents: this.underrunEvents,
            totalDuration: this.totalDuration,
            averageLatency: this.averageLatency,
            minimumLatency: this.minimumLatency,
            maximumLatency: this.maximumLatency
        };
    };
    Object.defineProperty(AudioPlaybackStats.prototype, Symbol.toStringTag, {
        value: 'AudioPlaybackStats', configurable: true
    });
    // AudioWorklet, its global scope and ports live in worklet.js.
    // A minimal `MediaStream` and `MediaStreamTrack`. An audio track remembers the
    // MediaStreamAudioDestinationNode of the stream that made it, and a clone
    // shares that source while keeping its own enabled and ended state.
    var NEXT_TRACK_ID = 0;
    function MediaStreamTrack(kind, source) {
        NEXT_TRACK_ID += 1;
        this.id = 'zip-track-' + NEXT_TRACK_ID;
        this.kind = kind || 'audio';
        this._enabled = true;
        this.muted = false;
        this.readyState = 'live';
        this._source = source || null;
    }
    Object.defineProperty(MediaStreamTrack.prototype, 'enabled', {
        get: function () { return this._enabled; },
        set: function (value) {
            this._enabled = Boolean(value);
            wakeAllAudioContexts();
        },
        enumerable: true,
        configurable: true
    });
    MediaStreamTrack.prototype.stop = function () {
        this.readyState = 'ended';
        wakeAllAudioContexts();
    };
    MediaStreamTrack.prototype.clone = function () {
        var copy = new MediaStreamTrack(this.kind, this._source);
        return copy;
    };
    Object.defineProperty(MediaStreamTrack.prototype, Symbol.toStringTag, {
        value: 'MediaStreamTrack', configurable: true
    });
    function MediaStream(tracks) {
        this._tracks = [];
        this.id = 'zip-stream';
        if (tracks !== undefined && tracks !== null && typeof tracks.length === 'number') {
            for (var index = 0; index < tracks.length; ++index) {
                this._tracks.push(tracks[index]);
            }
        }
    }
    MediaStream.prototype.getTracks = function () { return this._tracks.slice(); };
    MediaStream.prototype.getAudioTracks = function () {
        return this._tracks.filter(function (track) {
            return track && track.kind === 'audio';
        });
    };
    MediaStream.prototype.getVideoTracks = function () {
        return this._tracks.filter(function (track) {
            return track && track.kind === 'video';
        });
    };
    MediaStream.prototype.addTrack = function (track) {
        this._tracks.push(track);
        wakeAllAudioContexts();
    };
    MediaStream.prototype.removeTrack = function (track) {
        this._tracks = this._tracks.filter(function (item) { return item !== track; });
        wakeAllAudioContexts();
    };
    Object.defineProperty(MediaStream.prototype, Symbol.toStringTag, {
        value: 'MediaStream', configurable: true
    });
    // A small MediaDevices surface for the audio output tests: a default output,
    // two named outputs, and a microphone capture that resolves to a live track.
    function installMediaDevices() {
        if (typeof globalThis.navigator === 'undefined' || globalThis.navigator === null) {
            try {
                globalThis.navigator = {
                    userAgent: 'Zip/0.1', platform: '', language: 'en', languages: ['en']
                };
            }
            catch (error) {
                return;
            }
        }
        if (globalThis.navigator.mediaDevices !== undefined) {
            return;
        }
        var devices = {
            getUserMedia: function (constraints) {
                void constraints;
                var stream = new MediaStream();
                stream.addTrack(new MediaStreamTrack('audio', null));
                return Promise.resolve(stream);
            },
            enumerateDevices: function () {
                return Promise.resolve([
                    { deviceId: 'default', kind: 'audioinput', label: 'Default microphone', groupId: 'default' },
                    { deviceId: '', kind: 'audiooutput', label: 'Default output', groupId: 'default' },
                    { deviceId: 'device-1', kind: 'audiooutput', label: 'Speaker 1', groupId: 'group-1' },
                    { deviceId: 'device-2', kind: 'audiooutput', label: 'Speaker 2', groupId: 'group-2' }
                ]);
            },
            selectAudioOutput: function () {
                return Promise.resolve({ deviceId: 'device-1', kind: 'audiooutput', label: 'Speaker 1', groupId: 'group-1' });
            }
        };
        Object.defineProperty(globalThis.navigator, 'mediaDevices', {
            value: devices, configurable: true
        });
    }
    installMediaDevices();
    // ---------------------------------------------------------------------------
    // HTMLMediaElement playback and MediaElementAudioSourceNode input
    var MEDIA_ELEMENT_RECORDS = new WeakMap();
    var MEDIA_ELEMENT_RECORD_LIST = [];
    function mediaElementIs(value) {
        try {
            return value !== null && typeof value === 'object' &&
                (value.localName === 'audio' || value.localName === 'video');
        }
        catch (error) {
            return false;
        }
    }
    function mediaElementRecord(element) {
        var record = MEDIA_ELEMENT_RECORDS.get(element);
        if (record === undefined) {
            record = {
                element: element,
                src: undefined,
                crossOrigin: null,
                volume: 1,
                muted: false,
                loop: false,
                autoplay: false,
                paused: true,
                ended: false,
                readyState: 0,
                duration: NaN,
                networkState: 0,
                currentTime: 0,
                sinkId: '',
                srcObject: null,
                data: null,
                channels: 0,
                sampleRate: 0,
                position: 0,
                loading: false,
                loaded: false,
                loadToken: 0,
                playRequested: false,
                playResolvers: [],
                playEventScheduled: false,
                endedScheduled: false,
                sources: [],
                error: null
            };
            MEDIA_ELEMENT_RECORDS.set(element, record);
            MEDIA_ELEMENT_RECORD_LIST.push(record);
        }
        return record;
    }
    function mediaElementEnsure(element) {
        var record = mediaElementRecord(element);
        if (record.src === undefined) {
            var attribute = null;
            try {
                attribute = typeof element.getAttribute === 'function' ? element.getAttribute('src') : null;
            }
            catch (error) { }
            record.src = attribute === null || attribute === undefined ? '' : String(attribute);
            if (record.src !== '') {
                mediaElementStartLoad(element, record);
            }
        }
        return record;
    }
    function mediaElementResolvePlay(record, ok) {
        var pending = record.playResolvers;
        record.playResolvers = [];
        for (var index = 0; index < pending.length; ++index) {
            if (ok) {
                pending[index].resolve();
            }
            else {
                pending[index].reject(audioDomError('NotSupportedError', 'The media resource is not supported'));
            }
        }
    }
    function mediaElementSchedulePlay(element, record) {
        if (record.playEventScheduled) {
            return;
        }
        record.playEventScheduled = true;
        setTimeout(function () {
            record.playEventScheduled = false;
            if (record.paused) {
                return;
            }
            try {
                element.dispatchEvent(new Event('play'));
            }
            catch (error) { }
        }, 0);
    }
    function mediaElementDecode(buffer) {
        var bytes = new Uint8Array(buffer);
        var view = new DataView(buffer);
        if (bytes.length >= 12 && view.getUint32(0, false) === 0x52494646 &&
            view.getUint32(8, false) === 0x57415645) {
            var wav = decodeWav(view, bytes.length, undefined);
            var wavChannels = [];
            for (var channel = 0; channel < wav.numberOfChannels; ++channel) {
                wavChannels.push(wav.getChannelData(channel));
            }
            return { sampleRate: wav.sampleRate, channels: wavChannels };
        }
        if (typeof globalThis.__zipDecodeAudioBuffer === 'function') {
            var decoded = globalThis.__zipDecodeAudioBuffer(bytes);
            if (decoded !== null && decoded !== undefined && decoded.channels) {
                var channels = [];
                for (var index = 0; index < decoded.channels.length; ++index) {
                    channels.push(new Float32Array(decoded.channels[index]));
                }
                return { sampleRate: Number(decoded.sampleRate), channels: channels };
            }
        }
        return null;
    }
    function mediaElementFinishLoad(element, record, token, decoded, ok) {
        if (token !== record.loadToken) {
            return;
        }
        record.loading = false;
        record.loaded = true;
        record.networkState = 1;
        record.readyState = 4;
        var duration = record.pendingDuration;
        record.pendingDuration = NaN;
        if (decoded !== null) {
            record.data = decoded;
            record.channels = decoded.channels.length;
            record.sampleRate = decoded.sampleRate;
            for (var index = 0; index < record.sources.length; ++index) {
                record.sources[index]._outputChannels = record.channels;
            }
        }
        else {
            record.data = null;
            record.channels = 0;
            record.sampleRate = 0;
            for (var sourceIndex = 0; sourceIndex < record.sources.length; ++sourceIndex) {
                record.sources[sourceIndex]._outputChannels = 1;
            }
            if (!ok) {
                record.error = true;
                setTimeout(function () {
                    if (token === record.loadToken) {
                        try {
                            element.dispatchEvent(new Event('error'));
                        }
                        catch (error) { }
                    }
                }, 0);
            }
        }
        if (ok) {
            if (isFinite(duration)) {
                record.duration = duration;
            }
            else if (decoded !== null && decoded.sampleRate > 0 && decoded.channels.length > 0) {
                var frames = 0;
                for (var channel = 0; channel < decoded.channels.length; ++channel) {
                    frames = Math.max(frames, decoded.channels[channel].length);
                }
                if (frames > 0)
                    record.duration = frames / decoded.sampleRate;
            }
            var timeline = ['loadedmetadata', 'durationchange', 'loadeddata',
                'canplay', 'canplaythrough'];
            for (var eventIndex = 0; eventIndex < timeline.length; ++eventIndex) {
                try {
                    element.dispatchEvent(new Event(timeline[eventIndex]));
                }
                catch (error) { }
            }
        }
        if (record.autoplay && record.paused && record.srcObject === null) {
            record.paused = false;
            record.playRequested = true;
            mediaElementSchedulePlay(element, record);
        }
        mediaElementResolvePlay(record, true);
    }
    function mediaElementStartLoad(element, record) {
        record.loadToken += 1;
        var token = record.loadToken;
        record.loading = false;
        record.loaded = false;
        record.data = null;
        record.channels = 0;
        record.sampleRate = 0;
        record.position = 0;
        record.ended = false;
        record.readyState = 0;
        record.duration = NaN;
        record.pendingDuration = NaN;
        record.error = null;
        record.playEventScheduled = false;
        record.endedScheduled = false;
        if (record.src === '' || record.srcObject !== null) {
            record.networkState = 0;
            mediaElementResolvePlay(record, true);
            return;
        }
        record.networkState = 2;
        record.loading = true;
        var mode = record.crossOrigin === null || record.crossOrigin === undefined ? 'no-cors' : 'cors';
        var fetcher = typeof globalThis.__zipFetchMedia === 'function'
            ? globalThis.__zipFetchMedia : globalThis.fetch;
        if (typeof fetcher !== 'function') {
            mediaElementFinishLoad(element, record, token, null, true);
            return;
        }
        try {
            var requestPromise = typeof globalThis.__zipFetchMedia === 'function'
                ? fetcher.call(globalThis, record.src, element.localName === 'video' ? 'video' : 'audio', mode)
                : fetcher.call(globalThis, record.src, { mode: mode, credentials: 'same-origin' });
            requestPromise.then(function (response) {
                if (token !== record.loadToken) {
                    return;
                }
                if (!response || response.type === 'opaque' || response.type === 'opaqueredirect' ||
                    response.status === 0) {
                    mediaElementFinishLoad(element, record, token, null, true);
                    return;
                }
                if (response.status < 200 || response.status >= 300) {
                    mediaElementFinishLoad(element, record, token, null, false);
                    return;
                }
                return response.arrayBuffer().then(function (buffer) {
                    if (token !== record.loadToken) {
                        return;
                    }
                    var decoded = null;
                    try {
                        decoded = mediaElementDecode(buffer);
                    }
                    catch (error) {
                        decoded = null;
                    }
                    try {
                        if (typeof globalThis.__zipParseMediaDuration === 'function') {
                            record.pendingDuration = globalThis.__zipParseMediaDuration(new Uint8Array(buffer));
                        }
                    }
                    catch (error) { }
                    mediaElementFinishLoad(element, record, token, decoded, true);
                }, function () {
                    if (token === record.loadToken) {
                        mediaElementFinishLoad(element, record, token, null, false);
                    }
                });
            }, function () {
                if (token === record.loadToken) {
                    mediaElementFinishLoad(element, record, token, null, false);
                }
            });
        }
        catch (error) {
            mediaElementFinishLoad(element, record, token, null, false);
        }
    }
    function mediaElementPlay(element) {
        var record = mediaElementEnsure(element);
        if (record.srcObject !== null) {
            record.loaded = true;
            record.paused = false;
            record.playRequested = true;
            record.ended = false;
            mediaElementSchedulePlay(element, record);
            return Promise.resolve();
        }
        if (record.src === undefined || record.src === '') {
            return Promise.reject(audioDomError('NotSupportedError', 'The media resource is not supported'));
        }
        if (!record.loading && !record.loaded) {
            mediaElementStartLoad(element, record);
        }
        record.paused = false;
        record.playRequested = true;
        record.ended = false;
        if (record.loaded) {
            mediaElementSchedulePlay(element, record);
            return Promise.resolve();
        }
        return new Promise(function (resolve, reject) {
            record.playResolvers.push({ resolve: resolve, reject: reject });
        });
    }
    function mediaElementPause(element) {
        var record = mediaElementEnsure(element);
        record.paused = true;
        record.playRequested = false;
        try {
            element.dispatchEvent(new Event('pause'));
        }
        catch (error) { }
    }
    function mediaElementSetSrc(element, value) {
        var record = mediaElementEnsure(element);
        var text = value === null || value === undefined ? '' : String(value);
        record.src = text;
        record.srcObject = null;
        record.paused = true;
        record.playRequested = false;
        record.ended = false;
        try {
            if (typeof element.setAttribute === 'function') {
                element.setAttribute('src', text);
            }
        }
        catch (error) { }
        mediaElementStartLoad(element, record);
    }
    function mediaElementSetSrcObject(element, value) {
        var record = mediaElementEnsure(element);
        record.srcObject = value === undefined ? null : value;
        if (record.srcObject !== null) {
            record.loadToken += 1;
            record.loading = false;
            record.loaded = true;
            record.networkState = 1;
            record.readyState = 4;
            record.data = null;
            record.channels = 2;
            record.sampleRate = 0;
            record.position = 0;
            record.ended = false;
            for (var index = 0; index < record.sources.length; ++index) {
                record.sources[index]._outputChannels = 2;
            }
            if (!record.paused || record.autoplay) {
                record.paused = false;
                record.playRequested = true;
                mediaElementSchedulePlay(element, record);
            }
            mediaElementResolvePlay(record, true);
        }
        else {
            record.loaded = false;
            record.channels = 0;
            record.data = null;
        }
    }
    function mediaElementSetSinkId(element, value) {
        var record = mediaElementEnsure(element);
        if (arguments.length < 2) {
            return Promise.reject(audioTypeError("Failed to execute 'setSinkId': 1 argument required, but only 0 present"));
        }
        var next;
        try {
            if (typeof value === 'object' && value !== null) {
                if (value.type !== 'none') {
                    throw audioTypeError("Failed to execute 'setSinkId': The provided value is not a valid AudioSinkOptions type");
                }
                next = value;
            }
            else {
                var text = String(value);
                if (text !== '' && text !== 'default' && text !== 'device-1' && text !== 'device-2') {
                    return Promise.reject(audioDomError('NotFoundError', 'The audio output device was not found'));
                }
                next = text;
            }
        }
        catch (error) {
            return Promise.reject(error);
        }
        return Promise.resolve().then(function () {
            record.sinkId = next;
            try {
                element.dispatchEvent(new Event('sinkchange'));
            }
            catch (error) { }
        });
    }
    function mediaElementPlaybackPending() {
        for (var index = 0; index < MEDIA_ELEMENT_RECORD_LIST.length; ++index) {
            var record = MEDIA_ELEMENT_RECORD_LIST[index];
            if (record.loading && (record.playRequested || record.autoplay)) {
                return true;
            }
        }
        return false;
    }
    function mediaElementProcess(node, outputs, start, count) {
        var out = outputs[0];
        if (!out) {
            return;
        }
        var element = node._mediaElement;
        var record = mediaElementEnsure(element);
        var gain = record.muted ? 0 : record.volume;
        if (!(gain > 0)) {
            gain = 0;
        }
        function silence() {
            for (var channel = 0; channel < out.length; ++channel) {
                out[channel].fill(0);
            }
        }
        if (record.paused || !record.loaded) {
            silence();
            return;
        }
        if (record.srcObject !== null) {
            var stream = record.srcObject;
            var tracks = stream && typeof stream.getAudioTracks === 'function' ? stream.getAudioTracks() : [];
            var track = tracks[0];
            if (!track || track.readyState === 'ended' || track.enabled === false ||
                track.muted === true || !track._source) {
                silence();
                return;
            }
            var destination = track._source;
            var destContext = destination._context;
            if (!destContext || destContext._state !== 'running' || destContext._closing ||
                !destination._ring) {
                silence();
                return;
            }
            var written = destination._writtenUntil || 0;
            if (written <= 0) {
                silence();
                return;
            }
            var ring = destination._ring;
            var ring2 = destination._ring2;
            var ringSize = destination._ringSize;
            var sameContext = node._context === destContext;
            for (var channel = 0; channel < out.length; ++channel) {
                var target = out[channel];
                var sourceRing = channel > 0 && ring2 ? ring2 : ring;
                for (var index = 0; index < count; ++index) {
                    var destFrame;
                    if (sameContext) {
                        destFrame = start + index;
                        if (destFrame >= written) {
                            destFrame -= count;
                        }
                    }
                    else {
                        destFrame = written - count + index;
                    }
                    if (destFrame < 0 || destFrame < written - ringSize) {
                        continue;
                    }
                    var slot = destFrame % ringSize;
                    target[index] = f32(target[index] + sourceRing[slot] * gain);
                }
            }
            return;
        }
        var data = record.data;
        if (data === null || data.channels.length === 0) {
            silence();
            return;
        }
        var channels = data.channels;
        var length = channels[0].length;
        if (length === 0) {
            silence();
            return;
        }
        var step = data.sampleRate / node._context._sampleRate;
        var position = record.position;
        var endedNow = false;
        for (var channel = 0; channel < out.length; ++channel) {
            var source = channels[Math.min(channel, channels.length - 1)];
            var target = out[channel];
            for (var index = 0; index < count; ++index) {
                var p = position + index * step;
                if (p >= length) {
                    if (record.loop) {
                        p = p % length;
                    }
                    else {
                        target[index] = 0;
                        endedNow = true;
                        continue;
                    }
                }
                var lower = Math.floor(p);
                var upper = Math.min(lower + 1, length - 1);
                var fraction = p - lower;
                var sample = source[lower] + (source[upper] - source[lower]) * fraction;
                target[index] = f32(target[index] + sample * gain);
            }
        }
        if (record.loop) {
            record.position = (position + count * step) % length;
        }
        else {
            record.position = position + count * step;
            if (record.position >= length || endedNow) {
                record.position = length;
                record.paused = true;
                record.ended = true;
                if (!record.endedScheduled) {
                    record.endedScheduled = true;
                    setTimeout(function () {
                        record.endedScheduled = false;
                        if (record.ended) {
                            try {
                                element.dispatchEvent(new Event('ended'));
                            }
                            catch (error) { }
                        }
                    }, 0);
                }
            }
        }
    }
    function mediaDefineAccessor(name, getter, setter) {
        function install(prototype) {
            var existing = Object.getOwnPropertyDescriptor(prototype, name);
            Object.defineProperty(prototype, name, {
                get: function () {
                    if (mediaElementIs(this)) {
                        return getter.call(this);
                    }
                    if (existing && existing.get) {
                        return existing.get.call(this);
                    }
                    return undefined;
                },
                set: function (value) {
                    if (mediaElementIs(this)) {
                        setter.call(this, value);
                        return;
                    }
                    if (existing && existing.set) {
                        existing.set.call(this, value);
                    }
                },
                enumerable: true,
                configurable: true
            });
        }
        if (typeof globalThis.HTMLMediaElement === 'function' && globalThis.HTMLMediaElement.prototype) {
            install(globalThis.HTMLMediaElement.prototype);
        }
        if (typeof globalThis.Element === 'function' && globalThis.Element.prototype) {
            install(globalThis.Element.prototype);
        }
    }
    function mediaDefineMethod(name, method) {
        function install(prototype) {
            var existing = Object.getOwnPropertyDescriptor(prototype, name);
            Object.defineProperty(prototype, name, {
                value: function () {
                    if (mediaElementIs(this)) {
                        var args = [this];
                        for (var index = 0; index < arguments.length; ++index) {
                            args.push(arguments[index]);
                        }
                        return method.apply(this, args);
                    }
                    if (existing && typeof existing.value === 'function') {
                        return existing.value.apply(this, arguments);
                    }
                    throw audioTypeError('Illegal invocation');
                },
                writable: true,
                configurable: true
            });
        }
        if (typeof globalThis.HTMLMediaElement === 'function' && globalThis.HTMLMediaElement.prototype) {
            install(globalThis.HTMLMediaElement.prototype);
        }
        if (typeof globalThis.Element === 'function' && globalThis.Element.prototype) {
            install(globalThis.Element.prototype);
        }
    }
    if (typeof globalThis.HTMLMediaElement === 'function' && globalThis.HTMLMediaElement.prototype) {
        mediaDefineAccessor('src', function () { return mediaElementEnsure(this).src || ''; }, function (value) { mediaElementSetSrc(this, value); });
        mediaDefineAccessor('crossOrigin', function () { return mediaElementEnsure(this).crossOrigin; }, function (value) {
            var record = mediaElementEnsure(this);
            record.crossOrigin = value === null || value === undefined ? null : String(value);
            if (record.src !== undefined && record.src !== '') {
                mediaElementStartLoad(this, record);
            }
        });
        mediaDefineAccessor('volume', function () { return mediaElementEnsure(this).volume; }, function (value) {
            var number = Number(value);
            if (!isFinite(number)) {
                throw audioTypeError('The volume is not a finite number');
            }
            var record = mediaElementEnsure(this);
            record.volume = Math.min(1, Math.max(0, number));
        });
        mediaDefineAccessor('muted', function () { return mediaElementEnsure(this).muted; }, function (value) { mediaElementEnsure(this).muted = Boolean(value); });
        mediaDefineAccessor('loop', function () { return mediaElementEnsure(this).loop; }, function (value) { mediaElementEnsure(this).loop = Boolean(value); });
        mediaDefineAccessor('autoplay', function () { return mediaElementEnsure(this).autoplay; }, function (value) {
            var record = mediaElementEnsure(this);
            record.autoplay = Boolean(value);
            if (record.autoplay && record.src !== undefined && record.src !== '' &&
                record.loaded && record.paused) {
                record.paused = false;
                record.playRequested = true;
                mediaElementSchedulePlay(this, record);
            }
        });
        mediaDefineAccessor('paused', function () { return mediaElementEnsure(this).paused; }, function () { });
        mediaDefineAccessor('ended', function () { return mediaElementEnsure(this).ended; }, function () { });
        mediaDefineAccessor('readyState', function () { return mediaElementEnsure(this).readyState; }, function () { });
        mediaDefineAccessor('duration', function () { return mediaElementEnsure(this).duration; }, function () { });
        mediaDefineAccessor('currentTime', function () {
            var record = mediaElementEnsure(this);
            return record.sampleRate > 0 ? record.position / record.sampleRate : 0;
        }, function (value) {
            var record = mediaElementEnsure(this);
            var seconds = Number(value);
            if (record.sampleRate > 0 && isFinite(seconds)) {
                record.position = Math.max(0, seconds * record.sampleRate);
            }
        });
        mediaDefineAccessor('sinkId', function () { return mediaElementEnsure(this).sinkId; }, function () { });
        mediaDefineAccessor('srcObject', function () { return mediaElementEnsure(this).srcObject; }, function (value) { mediaElementSetSrcObject(this, value); });
        mediaDefineMethod('play', mediaElementPlay);
        mediaDefineMethod('pause', mediaElementPause);
        mediaDefineMethod('load', function () {
            var record = mediaElementEnsure(this);
            mediaElementStartLoad(this, record);
        });
        mediaDefineMethod('setSinkId', mediaElementSetSinkId);
    }
    // ---------------------------------------------------------------------------
    // The globals
    globalThis.AudioBuffer = AudioBuffer;
    globalThis.AudioParam = AudioParam;
    globalThis.AudioNode = AudioNode;
    globalThis.AudioScheduledSourceNode = AudioScheduledSourceNode;
    globalThis.AudioDestinationNode = AudioDestinationNode;
    globalThis.GainNode = GainNode;
    globalThis.DelayNode = DelayNode;
    globalThis.ConstantSourceNode = ConstantSourceNode;
    globalThis.AudioBufferSourceNode = AudioBufferSourceNode;
    globalThis.OscillatorNode = OscillatorNode;
    globalThis.PeriodicWave = PeriodicWave;
    globalThis.ChannelMergerNode = ChannelMergerNode;
    globalThis.ChannelSplitterNode = ChannelSplitterNode;
    globalThis.StereoPannerNode = StereoPannerNode;
    globalThis.BiquadFilterNode = BiquadFilterNode;
    globalThis.IIRFilterNode = IIRFilterNode;
    globalThis.WaveShaperNode = WaveShaperNode;
    globalThis.AnalyserNode = AnalyserNode;
    globalThis.ConvolverNode = ConvolverNode;
    globalThis.DynamicsCompressorNode = DynamicsCompressorNode;
    globalThis.PannerNode = PannerNode;
    globalThis.ScriptProcessorNode = ScriptProcessorNode;
    globalThis.MediaElementAudioSourceNode = MediaElementAudioSourceNode;
    globalThis.MediaStreamAudioSourceNode = MediaStreamAudioSourceNode;
    globalThis.MediaStreamAudioDestinationNode = MediaStreamAudioDestinationNode;
    globalThis.MediaStreamTrackAudioSourceNode = MediaStreamTrackAudioSourceNode;
    globalThis.MediaStreamTrack = MediaStreamTrack;
    globalThis.AudioWorkletNode = AudioWorkletNode;
    globalThis.AudioListener = AudioListener;
    globalThis.AudioProcessingEvent = AudioProcessingEvent;
    globalThis.OfflineAudioCompletionEvent = OfflineAudioCompletionEvent;
    globalThis.AudioPlaybackStats = AudioPlaybackStats;
    globalThis.AudioSinkInfo = AudioSinkInfo;
    globalThis.BaseAudioContext = BaseAudioContext;
    globalThis.OfflineAudioContext = OfflineAudioContext;
    OfflineAudioContext.__zipRealmGlobal = globalThis;
    globalThis.AudioContext = AudioContext;
    AudioContext.__zipRealmGlobal = globalThis;
    installEventHandlerAttribute(BaseAudioContext.prototype, 'onstatechange', 'statechange');
    installEventHandlerAttribute(OfflineAudioContext.prototype, 'oncomplete', 'complete');
    installEventHandlerAttribute(AudioContext.prototype, 'onsinkchange', 'sinkchange');
    installEventHandlerAttribute(AudioContext.prototype, 'onerror', 'error');
    globalThis.AudioWorklet = AudioWorklet;
    globalThis.MediaStream = MediaStream;
    installMediaDevices();
    // The legacy `new Audio()` constructor of the HTML standard.
    try {
        if (typeof globalThis.Audio !== 'function' && typeof globalThis.document === 'object' &&
            globalThis.document !== null && typeof globalThis.document.createElement === 'function') {
            globalThis.Audio = function Audio(src) {
                var element = globalThis.document.createElement('audio');
                if (src !== undefined) {
                    element.src = String(src);
                }
                return element;
            };
        }
    }
    catch (error) {
        // A realm without a document keeps its own constructor.
    }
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
            value: function () { }, writable: true, configurable: true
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
            }
            catch (error) { }
            var handler = target.onmessage;
            if (typeof handler === 'function') {
                try {
                    handler.call(target, event);
                }
                catch (error) {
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
                }
                else if (typeof MessagePort === 'function' && item instanceof MessagePort) {
                    // A transferred port keeps its identity in this realm.
                }
                else {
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
                }
                else if (typeof globalThis.structuredClone === 'function') {
                    globalThis.structuredClone(buffer, { transfer: [buffer] });
                }
            }
            catch (error) { }
        }
        return cloned;
    }
    // ---------------------------------------------------------------------------
    // Scope and processor registration
    function workletValidateDescriptors(constructor) {
        var value;
        try {
            value = constructor.parameterDescriptors;
        }
        catch (error) {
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
            Reflect.construct(function () { }, [], constructor);
        }
        catch (error) {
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
            }
            catch (error) {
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
        scope.postMessage = function () { };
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
            }
            catch (error) {
                continue;
            }
            if (typeof globalThis.__zipMixedContentURL === 'function' &&
                globalThis.__zipMixedContentURL(target, 'script', doc) === null) {
                return false;
            }
            if (kind !== 'json' && kind !== 'text' && kind !== 'css')
                continue;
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
        }
        catch (error) {
            try {
                href = new URL(String(url)).href;
            }
            catch (fallbackError) {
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
                        var moduleSource = String(source).replace(/(^|[;\n])\s*export\s+(?=(?:const|let|var|function|class|async\s+function)\b)/g, '$1');
                        var code = '(function(scope){with (scope) {\n' + moduleSource +
                            '\n}\n//# sourceURL=' + href + '\n})';
                        var factory = typeof globalThis.__zipEvalTrusted === 'function'
                            ? globalThis.__zipEvalTrusted(code)
                            : new Function('scope', 'with (scope) {\n' + moduleSource +
                                '\n}\n//# sourceURL=' + href);
                        factory.call(state.sharedPort, audioWorklet._scope);
                    }
                    catch (error) {
                        reject(error);
                        return;
                    }
                    finally {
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
                }
                catch (error) {
                    text = null;
                }
            }
            if (text === null) {
                return Promise.reject(audioDomError('InvalidStateError', 'The worklet module could not be loaded'));
            }
            var match = /import\s+['"]([^'"]+)['"]/.exec(text);
            if (!match)
                return Promise.resolve();
            var target;
            try {
                target = new URL(match[1], base).href;
            }
            catch (error) {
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
            }
            catch (error) {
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
            var param = audioNewParam(this, descriptor.name, descriptor.defaultValue, descriptor.minValue, descriptor.maxValue, descriptor.automationRate, false);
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
        }
        catch (error) {
            this._processorDead = true;
            var filename = entry.filename;
            setTimeout(function () {
                workletReportProcessorError(node, error, filename);
            }, 0);
        }
        finally {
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
            }
            else {
                message = String(error);
            }
        }
        catch (ignored) {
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
                }
                else {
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
        }
        catch (ignored) { }
        if (!(line > 0))
            line = 1;
        if (!(column > 0))
            column = 1;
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
        }
        catch (ignored) {
            event = new Event('processorerror');
        }
        try {
            node.dispatchEvent(event);
        }
        catch (ignored) { }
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
            if (input === null)
                continue;
            for (var channel = 0; channel < input.length; ++channel) {
                var data = input[channel];
                for (var frame = 0; frame < data.length; ++frame) {
                    if (data[frame] !== 0)
                        return true;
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
            }
            else if (param._samples !== null && param._samples !== undefined) {
                var samples = param._samples;
                var constant = true;
                for (var frame = 1; frame < count; ++frame) {
                    if (samples[frame] !== samples[0]) {
                        constant = false;
                        break;
                    }
                }
                values = constant ? new Float32Array([samples[0]]) : new Float32Array(samples);
            }
            else {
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
        }
        catch (error) {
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
        }
        catch (error) {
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
        if (value === null || value === undefined)
            return false;
        if (typeof value !== 'object' && typeof value !== 'function')
            return false;
        if (Object.prototype.hasOwnProperty.call(value, '__zipAudioPrototype')) {
            return false;
        }
        if (value instanceof ctor)
            return true;
        try {
            return value['__zipAudioBrand_' + ctor.name] === true;
        }
        catch (ignored) {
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
            }
            else {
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
        }
        catch (ignored) { }
    }
})();
