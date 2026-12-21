// ---------------------------------------------------------------------------
// AudioContext

interface AudioStateRequest { target: string; resolve: (...args: never[]) => void; reject: (reason: unknown) => void }
interface AudioSinkDeferred {
  resolve: ((...args: never[]) => void) | null;
  reject: ((...args: never[]) => void) | null;
  settled: boolean;
}
interface AudioPlaybackStatsState {
  _context: BaseAudioContextInternal | null;
  _totalDuration: number;
  _underrunDuration: number;
  _underrunEvents: number;
  _averageLatency: number;
  _minimumLatency: number;
  _maximumLatency: number;
  _startStamp: number | null;
  _dirty: boolean;
  _now(): number;
  _sync(): void;
  _onContextRunning(): void;
  _onContextStopped(): void;
  underrunDuration: number;
  underrunEvents: number;
  totalDuration: number;
  averageLatency: number;
  minimumLatency: number;
  maximumLatency: number;
}
interface MediaStreamTrackState {
  id: string;
  kind: string;
  _enabled: boolean;
  muted: boolean;
  readyState: string;
  _source: unknown;
  stop(): void;
  clone(): MediaStreamTrackState;
}
interface MediaStreamState {
  _tracks: { kind?: string }[];
  id: string;
  getTracks(): unknown[];
  getAudioTracks(): unknown[];
  getVideoTracks(): unknown[];
  addTrack(track: unknown): void;
  removeTrack(track: unknown): void;
}
interface AudioContextInternal extends BaseAudioContextInternal {
  _sinkId: unknown;
  _stateBusy: boolean;
  _pumpTimer: number | null;
  _pumping: boolean;
  _stateQueue: AudioStateRequest[];
  _pendingSinks: AudioPendingReject[];
  _playbackStats: AudioPlaybackStatsState;
  _setState(state: string): void;
  _requestState(target: string): Promise<void>;
  _pumpStateQueue(): void;
  _startRealtimePump(): void;
  _stopRealtimePump(): void;
  _wakeRealtimePump(): void;
  _advanceRealtimeForRead(): void;
  _destinationView(): null;
}

function AudioContext(this: AudioContextInternal, options?: unknown) {
  var realmGlobal = (new.target && (new.target as unknown as { __zipRealmGlobal?: unknown }).__zipRealmGlobal) || globalThis;
  if (!audioRealmIsFullyActive(realmGlobal)) {
    throw audioDomError('InvalidStateError', 'The document is not fully active');
  }
  if (options !== undefined && options !== null && !isObject(options)) {
    throw audioTypeError("Failed to construct 'AudioContext': the provided value is not of type 'AudioContextOptions'");
  }
  (BaseAudioContext as unknown as (this: BaseAudioContextInternal) => void).call(this);
  this._interfaceName = 'AudioContext';
  var latency = dictMember(options, 'latencyHint');
  if (latency !== undefined) {
    if (typeof latency === 'string') {
      if (latency !== 'interactive' && latency !== 'balanced' && latency !== 'playback') {
        throw audioTypeError("The provided value '" + latency + "' is not a valid latency hint");
      }
    } else {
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
  var initialSink: unknown = '';
  var sinkRejected = false;
  if (sinkOption !== undefined) {
    if (typeof sinkOption === 'object' && sinkOption !== null) {
      if ((sinkOption as { type?: unknown }).type !== 'none') {
        throw audioTypeError("Failed to construct 'AudioContext': The provided value is not a valid AudioSinkOptions type");
      }
      initialSink = createAudioSinkInfo('none');
    } else {
      var sinkText = String(sinkOption);
      if (sinkText === '' || sinkText === 'default' || sinkText === 'device-1' || sinkText === 'device-2') {
        initialSink = sinkText;
      } else {
        sinkRejected = true;
      }
    }
  }
  this._sinkId = initialSink;
  this._pendingSinks = [];
  noteAudioVisibilityContext(this);
  this._playbackStats = new (AudioPlaybackStats as unknown as AudioCtor<AudioPlaybackStatsState>)(this, __audioInternal);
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
      } else {
        context._requestState('running').catch(function () {});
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
  get: function (this: AudioContextInternal) { return this._quantum / this._sampleRate; }, configurable: true
});
Object.defineProperty(AudioContext.prototype, 'outputLatency', {
  get: function () { return 0; }, configurable: true
});
Object.defineProperty(AudioContext.prototype, 'sinkId', {
  get: function (this: AudioContextInternal) { return this._sinkId; }, configurable: true
});
Object.defineProperty(AudioContext.prototype, 'playbackStats', {
  get: function (this: AudioContextInternal) { return this._playbackStats; }, configurable: true
});

AudioContext.prototype._destinationView = function (this: AudioContextInternal) {
  return null;
};

// The realtime context changes state in request order. Each transition runs
// from a timer, resolves its promise and then dispatches `statechange`, so a
// script that awaits `resume()` or `suspend()` sees the state of that step.
AudioContext.prototype._requestState = function (this: AudioContextInternal, target: string): Promise<void> {
  var context = this;
  return new Promise(function (resolve, reject) {
    context._stateQueue.push({ target: target, resolve: resolve, reject: reject });
    context._pumpStateQueue();
  });
};

AudioContext.prototype._pumpStateQueue = function (this: AudioContextInternal) {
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
    var item = context._stateQueue.shift()!;
    if (context._state === 'closed' || (context._closing && item.target !== 'closed')) {
      item.reject(audioDomError('InvalidStateError', 'The context is closed'));
    } else if (context._state === item.target) {
      item.resolve();
    } else {
      context._state = item.target;
      if (item.target === 'running') {
        if (context._playbackStats && typeof context._playbackStats._onContextRunning === 'function') {
          context._playbackStats._onContextRunning();
        }
        context._startRealtimePump();
      } else {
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
AudioContext.prototype._startRealtimePump = function (this: AudioContextInternal) {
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
      renderQuantum(context as unknown as BaseAudioContextInternal);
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
AudioContext.prototype._stopRealtimePump = function (this: AudioContextInternal) {
  if (this._pumpTimer !== null) {
    clearTimeout(this._pumpTimer);
    this._pumpTimer = null;
  }
  this._pumping = false;
};
AudioContext.prototype._wakeRealtimePump = function (this: AudioContextInternal) {
  if (this._state === 'running' && !this._closing) {
    this._startRealtimePump();
  }
  wakeAllAudioContexts();
};
AudioContext.prototype._advanceRealtimeForRead = function (this: AudioContextInternal) {
  if (this._state === 'running' && !this._closing && !this._pumping && !this._inRender) {
    renderQuantum(this as unknown as BaseAudioContextInternal);
  }
};

AudioContext.prototype.resume = function (this: AudioContextInternal) {
  if (this._state === 'closed' || this._closing) {
    return Promise.reject(audioDomError('InvalidStateError', 'The context is closed'));
  }
  if (audioRealmPlaybackBlocked()) {
    if (this._state === 'suspended' || this._state === 'running') {
      this._enterInterrupted();
    }
    return Promise.reject(audioDomError('InvalidStateError',
      'The AudioContext is not allowed to play while its frame is hidden'));
  }
  return this._requestState('running');
};

AudioContext.prototype.suspend = function (this: AudioContextInternal) {
  if (this._state === 'closed' || this._closing) {
    return Promise.reject(audioDomError('InvalidStateError', 'The context is closed'));
  }
  return this._requestState('suspended');
};

AudioContext.prototype.close = function (this: AudioContextInternal) {
  if (this._state === 'closed' || this._closing) {
    return Promise.reject(audioDomError('InvalidStateError', 'The context is closed'));
  }
  this._closing = true;
  var pendingSinks = this._pendingSinks || [];
  this._pendingSinks = [];
  for (var index = 0; index < pendingSinks.length; ++index) {
    if (!pendingSinks[index]!.settled) {
      pendingSinks[index]!.settled = true;
      pendingSinks[index]!.reject(audioDomError('InvalidStateError', 'The context is closed'));
    }
  }
  return this._requestState('closed');
};

AudioContext.prototype.getOutputTimestamp = function (this: AudioContextInternal) {
  return { contextTime: this._renderTime, performanceTime: Date.now() };
};

AudioContext.prototype.setSinkId = function (this: AudioContextInternal, sinkId: unknown) {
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
  var nextSink: unknown;
  try {
    if (typeof sinkId === 'object' && sinkId !== null) {
      if ((sinkId as { type?: unknown }).type !== 'none') {
        throw audioTypeError("Failed to execute 'setSinkId': The provided value is not a valid AudioSinkOptions type");
      }
      nextSink = createAudioSinkInfo('none');
    } else {
      var text = String(sinkId);
      if (text === '' || text === 'default' || text === 'device-1' || text === 'device-2') {
        nextSink = text;
      } else {
        throw audioDomError('NotFoundError', 'The audio output device was not found');
      }
    }
  } catch (error) {
    return Promise.reject(error);
  }
  var same = false;
  if (typeof nextSink === 'object' && nextSink !== null) {
    same = typeof context._sinkId === 'object' && context._sinkId !== null &&
      (context._sinkId as { type?: unknown }).type === (nextSink as { type?: unknown }).type;
  } else {
    same = typeof context._sinkId === 'string' && context._sinkId === nextSink;
  }
  if (same) {
    return Promise.resolve();
  }
  var deferred: AudioSinkDeferred = { resolve: null, reject: null, settled: false };
  var promise = new Promise<void>(function (resolve, reject) {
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
  context._pendingSinks.push(deferred as unknown as AudioPendingReject);
  var complete = function () {
    if (deferred.settled) {
      return;
    }
    deferred.settled = true;
    context._sinkId = nextSink;
    context._pendingSinks = context._pendingSinks!.filter(function (item) {
      return item !== (deferred as unknown as AudioPendingReject);
    });
    deferred.resolve!();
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

AudioContext.prototype.createMediaElementSource = function (this: AudioContextInternal, element: unknown) {
  return new (MediaElementAudioSourceNode as unknown as AudioCtor<unknown>)(this, { mediaElement: element });
};
AudioContext.prototype.createMediaStreamSource = function (this: AudioContextInternal, stream: unknown) {
  return new (MediaStreamAudioSourceNode as unknown as AudioCtor<unknown>)(this, { mediaStream: stream });
};
AudioContext.prototype.createMediaStreamDestination = function (this: AudioContextInternal) {
  return new (MediaStreamAudioDestinationNode as unknown as AudioCtor<unknown>)(this);
};
AudioContext.prototype.createMediaStreamTrackSource = function (this: AudioContextInternal, track: unknown) {
  return new (MediaStreamTrackAudioSourceNode as unknown as AudioCtor<unknown>)(this, { mediaStreamTrack: track });
};

Object.defineProperty(AudioContext.prototype, Symbol.toStringTag, {
  value: 'AudioContext', configurable: true
});

function AudioPlaybackStats(this: AudioPlaybackStatsState, context: BaseAudioContextInternal | null, token: unknown) {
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
AudioPlaybackStats.prototype._now = function (this: AudioPlaybackStatsState) {
  if (typeof performance !== 'undefined' && performance !== null &&
      typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
};
AudioPlaybackStats.prototype._onContextRunning = function (this: AudioPlaybackStatsState) {
  this._startStamp = this._now();
  this._dirty = true;
  var self = this;
  Promise.resolve().then(function () { self._dirty = true; });
};
AudioPlaybackStats.prototype._onContextStopped = function (this: AudioPlaybackStatsState) {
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
AudioPlaybackStats.prototype._sync = function (this: AudioPlaybackStatsState) {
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
    get: function (this: AudioPlaybackStatsState) {
      this._sync();
      return this['_' + name as keyof AudioPlaybackStatsState];
    },
    enumerable: true,
    configurable: true
  });
});
AudioPlaybackStats.prototype.resetLatency = function (this: AudioPlaybackStatsState) {
  this._sync();
  this._averageLatency = this._averageLatency;
  this._minimumLatency = this._averageLatency;
  this._maximumLatency = this._averageLatency;
};
AudioPlaybackStats.prototype.toJSON = function (this: AudioPlaybackStatsState) {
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
function MediaStreamTrack(this: MediaStreamTrackState, kind: string, source: unknown) {
  NEXT_TRACK_ID += 1;
  this.id = 'zip-track-' + NEXT_TRACK_ID;
  this.kind = kind || 'audio';
  this._enabled = true;
  this.muted = false;
  this.readyState = 'live';
  this._source = source || null;
}
Object.defineProperty(MediaStreamTrack.prototype, 'enabled', {
  get: function (this: MediaStreamTrackState) { return this._enabled; },
  set: function (this: MediaStreamTrackState, value: unknown) {
    this._enabled = Boolean(value);
    wakeAllAudioContexts();
  },
  enumerable: true,
  configurable: true
});
MediaStreamTrack.prototype.stop = function (this: MediaStreamTrackState) {
  this.readyState = 'ended';
  wakeAllAudioContexts();
};
MediaStreamTrack.prototype.clone = function (this: MediaStreamTrackState) {
  var copy = new (MediaStreamTrack as unknown as AudioCtor<MediaStreamTrackState>)(this.kind, this._source);
  return copy;
};
Object.defineProperty(MediaStreamTrack.prototype, Symbol.toStringTag, {
  value: 'MediaStreamTrack', configurable: true
});

function MediaStream(this: MediaStreamState, tracks?: ArrayLike<unknown>) {
  this._tracks = [];
  this.id = 'zip-stream';
  if (tracks !== undefined && tracks !== null && typeof tracks.length === 'number') {
    for (var index = 0; index < tracks.length; ++index) {
      this._tracks.push(tracks[index] as { kind?: string });
    }
  }
}
MediaStream.prototype.getTracks = function (this: MediaStreamState) { return this._tracks.slice(); };
MediaStream.prototype.getAudioTracks = function (this: MediaStreamState) {
  return this._tracks.filter(function (track) {
    return track && track.kind === 'audio';
  });
};
MediaStream.prototype.getVideoTracks = function (this: MediaStreamState) {
  return this._tracks.filter(function (track) {
    return track && track.kind === 'video';
  });
};
MediaStream.prototype.addTrack = function (this: MediaStreamState, track: { kind?: string }) {
  this._tracks.push(track);
  wakeAllAudioContexts();
};
MediaStream.prototype.removeTrack = function (this: MediaStreamState, track: unknown) {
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
      (globalThis as unknown as { navigator: unknown }).navigator = {
        userAgent: 'Zip/0.1', platform: '', language: 'en', languages: ['en']
      };
    } catch (error) {
      return;
    }
  }
  if (globalThis.navigator.mediaDevices !== undefined) {
    return;
  }
  var devices = {
    getUserMedia: function (constraints: unknown) {
      void constraints;
      var stream = new (MediaStream as unknown as AudioCtor<MediaStreamState>)();
      stream.addTrack(new (MediaStreamTrack as unknown as AudioCtor<{ kind?: string }>)('audio', null));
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


