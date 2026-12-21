// ---------------------------------------------------------------------------
// HTMLMediaElement playback and MediaElementAudioSourceNode input

interface MediaElementLike {
  localName?: string;
  getAttribute?(name: string): unknown;
  setAttribute?(name: string, value: string): void;
  dispatchEvent(event: Event): boolean;
}
interface MediaPlayResolver { resolve: (...args: never[]) => void; reject: (reason: unknown) => void }
interface MediaElementDecoded { sampleRate: number; channels: Float32Array[] }
interface MediaElementRecord {
  element: MediaElementLike;
  src: string | undefined;
  crossOrigin: string | null | undefined;
  volume: number;
  muted: boolean;
  loop: boolean;
  autoplay: boolean;
  paused: boolean;
  ended: boolean;
  readyState: number;
  duration: number;
  networkState: number;
  currentTime: number;
  sinkId: unknown;
  srcObject: unknown;
  data: MediaElementDecoded | null;
  channels: number;
  sampleRate: number;
  position: number;
  loading: boolean;
  loaded: boolean;
  loadToken: number;
  playRequested: boolean;
  playResolvers: MediaPlayResolver[];
  playEventScheduled: boolean;
  endedScheduled: boolean;
  sources: { _outputChannels: number }[];
  error: unknown;
  pendingDuration: number;
}
var MEDIA_ELEMENT_RECORDS = new WeakMap<object, MediaElementRecord>();
var MEDIA_ELEMENT_RECORD_LIST: MediaElementRecord[] = [];

function mediaElementIs(value: unknown): boolean {
  try {
    return value !== null && typeof value === 'object' &&
      ((value as { localName?: string }).localName === 'audio' || (value as { localName?: string }).localName === 'video');
  } catch (error) {
    return false;
  }
}

function mediaElementRecord(element: MediaElementLike): MediaElementRecord {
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
      error: null,
      pendingDuration: NaN
    };
    MEDIA_ELEMENT_RECORDS.set(element, record);
    MEDIA_ELEMENT_RECORD_LIST.push(record);
  }
  return record;
}

function mediaElementEnsure(element: MediaElementLike): MediaElementRecord {
  var record = mediaElementRecord(element);
  if (record.src === undefined) {
    var attribute = null;
    try {
      attribute = typeof element.getAttribute === 'function' ? element.getAttribute('src') : null;
    } catch (error) {}
    record.src = attribute === null || attribute === undefined ? '' : String(attribute);
    if (record.src !== '') {
      mediaElementStartLoad(element, record);
    }
  }
  return record;
}

function mediaElementResolvePlay(record: MediaElementRecord, ok: boolean) {
  var pending = record.playResolvers;
  record.playResolvers = [];
  for (var index = 0; index < pending.length; ++index) {
    if (ok) {
      pending[index]!.resolve();
    } else {
      pending[index]!.reject(audioDomError('NotSupportedError', 'The media resource is not supported'));
    }
  }
}

function mediaElementSchedulePlay(element: MediaElementLike, record: MediaElementRecord) {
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
    } catch (error) {}
  }, 0);
}

function mediaElementDecode(buffer: ArrayBuffer): MediaElementDecoded | null {
  var bytes = new Uint8Array(buffer);
  var view = new DataView(buffer);
  if (bytes.length >= 12 && view.getUint32(0, false) === 0x52494646 &&
      view.getUint32(8, false) === 0x57415645) {
    var wav = decodeWav(view, bytes.length, undefined) as unknown as { numberOfChannels: number; sampleRate: number; getChannelData(channel: number): Float32Array };
    var wavChannels: Float32Array[] = [];
    for (var channel = 0; channel < wav.numberOfChannels; ++channel) {
      wavChannels.push(wav.getChannelData(channel));
    }
    return { sampleRate: wav.sampleRate, channels: wavChannels };
  }
  if (typeof globalThis.__zipDecodeAudioBuffer === 'function') {
    var decoded = globalThis.__zipDecodeAudioBuffer(bytes) as unknown as {
      channels?: ArrayLike<ArrayLike<number>>;
      sampleRate?: unknown;
    } | null | undefined;
    if (decoded !== null && decoded !== undefined && decoded.channels) {
      var channels: Float32Array[] = [];
      for (var index = 0; index < decoded.channels.length; ++index) {
        channels.push(new Float32Array(decoded.channels[index]!));
      }
      return { sampleRate: Number(decoded.sampleRate), channels: channels };
    }
  }
  return null;
}

function mediaElementFinishLoad(element: MediaElementLike, record: MediaElementRecord, token: number, decoded: MediaElementDecoded | null, ok: boolean) {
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
      record.sources[index]!._outputChannels = record.channels;
    }
  } else {
    record.data = null;
    record.channels = 0;
    record.sampleRate = 0;
    for (var sourceIndex = 0; sourceIndex < record.sources.length; ++sourceIndex) {
      record.sources[sourceIndex]!._outputChannels = 1;
    }
    if (!ok) {
      record.error = true;
      setTimeout(function () {
        if (token === record.loadToken) {
          try { element.dispatchEvent(new Event('error')); } catch (error) {}
        }
      }, 0);
    }
  }
  if (ok) {
    if (isFinite(duration)) {
      record.duration = duration;
    } else if (decoded !== null && decoded.sampleRate > 0 && decoded.channels.length > 0) {
      var frames = 0;
      for (var channel = 0; channel < decoded.channels.length; ++channel) {
        frames = Math.max(frames, decoded.channels[channel]!.length);
      }
      if (frames > 0) record.duration = frames / decoded.sampleRate;
    }
    var timeline = ['loadedmetadata', 'durationchange', 'loadeddata',
      'canplay', 'canplaythrough'];
    for (var eventIndex = 0; eventIndex < timeline.length; ++eventIndex) {
      try {
        element.dispatchEvent(new Event(timeline[eventIndex]!));
      } catch (error) {}
    }
  }
  if (record.autoplay && record.paused && record.srcObject === null) {
    record.paused = false;
    record.playRequested = true;
    mediaElementSchedulePlay(element, record);
  }
  mediaElementResolvePlay(record, true);
}

function mediaElementStartLoad(element: MediaElementLike, record: MediaElementRecord) {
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
  var fetcher = (typeof globalThis.__zipFetchMedia === 'function'
    ? globalThis.__zipFetchMedia : globalThis.fetch) as unknown as (...args: unknown[]) => Promise<{ type?: string; status: number; arrayBuffer(): Promise<ArrayBuffer> }>;
  if (typeof fetcher !== 'function') {
    mediaElementFinishLoad(element, record, token, null, true);
    return;
  }
  try {
    var requestPromise = typeof globalThis.__zipFetchMedia === 'function'
      ? fetcher.call(globalThis, record.src,
          element.localName === 'video' ? 'video' : 'audio', mode)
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
      return response.arrayBuffer().then(function (buffer: ArrayBuffer) {
        if (token !== record.loadToken) {
          return;
        }
        var decoded: MediaElementDecoded | null = null;
        try {
          decoded = mediaElementDecode(buffer);
        } catch (error) {
          decoded = null;
        }
        try {
          if (typeof globalThis.__zipParseMediaDuration === 'function') {
            record.pendingDuration = globalThis.__zipParseMediaDuration(
              new Uint8Array(buffer)) as number;
          }
        } catch (error) {}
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
  } catch (error) {
    mediaElementFinishLoad(element, record, token, null, false);
  }
}

function mediaElementPlay(element: MediaElementLike) {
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

function mediaElementPause(element: MediaElementLike) {
  var record = mediaElementEnsure(element);
  record.paused = true;
  record.playRequested = false;
  try { element.dispatchEvent(new Event('pause')); } catch (error) {}
}

function mediaElementSetSrc(element: MediaElementLike, value: unknown) {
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
  } catch (error) {}
  mediaElementStartLoad(element, record);
}

function mediaElementSetSrcObject(element: MediaElementLike, value: unknown) {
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
      record.sources[index]!._outputChannels = 2;
    }
    if (!record.paused || record.autoplay) {
      record.paused = false;
      record.playRequested = true;
      mediaElementSchedulePlay(element, record);
    }
    mediaElementResolvePlay(record, true);
  } else {
    record.loaded = false;
    record.channels = 0;
    record.data = null;
  }
}

function mediaElementSetSinkId(element: MediaElementLike, value: unknown) {
  var record = mediaElementEnsure(element);
  if (arguments.length < 2) {
    return Promise.reject(audioTypeError("Failed to execute 'setSinkId': 1 argument required, but only 0 present"));
  }
  var next: unknown;
  try {
    if (typeof value === 'object' && value !== null) {
      if ((value as { type?: unknown }).type !== 'none') {
        throw audioTypeError("Failed to execute 'setSinkId': The provided value is not a valid AudioSinkOptions type");
      }
      next = value;
    } else {
      var text = String(value);
      if (text !== '' && text !== 'default' && text !== 'device-1' && text !== 'device-2') {
        return Promise.reject(audioDomError('NotFoundError', 'The audio output device was not found'));
      }
      next = text;
    }
  } catch (error) {
    return Promise.reject(error);
  }
  return Promise.resolve().then(function () {
    record.sinkId = next;
    try { element.dispatchEvent(new Event('sinkchange')); } catch (error) {}
  });
}

function mediaElementPlaybackPending() {
  for (var index = 0; index < MEDIA_ELEMENT_RECORD_LIST.length; ++index) {
    var record = MEDIA_ELEMENT_RECORD_LIST[index]!;
    if (record.loading && (record.playRequested || record.autoplay)) {
      return true;
    }
  }
  return false;
}

function mediaElementProcess(node: MediaElementSourceState, outputs: Float32Array[][], start: number, count: number) {
  var out = outputs[0]!;
  if (!out) {
    return;
  }
  var element = node._mediaElement as MediaElementLike;
  var record = mediaElementEnsure(element);
  var gain = record.muted ? 0 : record.volume;
  if (!(gain > 0)) {
    gain = 0;
  }
  function silence() {
    for (var channel = 0; channel < out.length; ++channel) {
      out[channel]!.fill(0);
    }
  }
  if (record.paused || !record.loaded) {
    silence();
    return;
  }
  if (record.srcObject !== null) {
    var stream = record.srcObject as { getAudioTracks?: () => MediaTrackLike[] } | null;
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
    var ring = destination._ring!;
    var ring2 = destination._ring2;
    var ringSize = destination._ringSize;
    var sameContext = node._context === destContext;
    for (var channel = 0; channel < out.length; ++channel) {
      var target = out[channel]!;
      var sourceRing = channel > 0 && ring2 ? ring2 : ring;
      for (var index = 0; index < count; ++index) {
        var destFrame;
        if (sameContext) {
          destFrame = start + index;
          if (destFrame >= written) {
            destFrame -= count;
          }
        } else {
          destFrame = written - count + index;
        }
        if (destFrame < 0 || destFrame < written - ringSize) {
          continue;
        }
        var slot = destFrame % ringSize;
        target[index] = f32(target[index]! + sourceRing[slot]! * gain);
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
  var length = channels[0]!.length;
  if (length === 0) {
    silence();
    return;
  }
  var step = data.sampleRate / node._context._sampleRate;
  var position = record.position;
  var endedNow = false;
  for (var channel = 0; channel < out.length; ++channel) {
    var source = channels[Math.min(channel, channels.length - 1)]!;
    var target = out[channel]!;
    for (var index = 0; index < count; ++index) {
      var p = position + index * step;
      if (p >= length) {
        if (record.loop) {
          p = p % length;
        } else {
          target[index] = 0;
          endedNow = true;
          continue;
        }
      }
      var lower = Math.floor(p);
      var upper = Math.min(lower + 1, length - 1);
      var fraction = p - lower;
      var sample = source[lower]! + (source[upper]! - source[lower]!) * fraction;
      target[index] = f32(target[index]! + sample * gain);
    }
  }
  if (record.loop) {
    record.position = (position + count * step) % length;
  } else {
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
            try { element.dispatchEvent(new Event('ended')); } catch (error) {}
          }
        }, 0);
      }
    }
  }
}

function mediaDefineAccessor(name: string, getter: (this: MediaElementLike) => unknown, setter: (this: MediaElementLike, value: unknown) => void) {
  function install(prototype: object) {
    var existing = Object.getOwnPropertyDescriptor(prototype, name);
    Object.defineProperty(prototype, name, {
      get: function (this: MediaElementLike) {
        if (mediaElementIs(this)) {
          return getter.call(this);
        }
        if (existing && existing.get) {
          return existing.get.call(this);
        }
        return undefined;
      },
      set: function (this: MediaElementLike, value: unknown) {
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

function mediaDefineMethod(name: string, method: (...args: never[]) => unknown) {
  function install(prototype: object) {
    var existing = Object.getOwnPropertyDescriptor(prototype, name);
    Object.defineProperty(prototype, name, {
      value: function (this: MediaElementLike) {
        if (mediaElementIs(this)) {
          var args: unknown[] = [this];
          for (var index = 0; index < arguments.length; ++index) {
            args.push(arguments[index]);
          }
          return (method as unknown as (...args: unknown[]) => unknown).apply(this, args);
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
  mediaDefineAccessor('src',
    function () { return mediaElementEnsure(this).src || ''; },
    function (value) { mediaElementSetSrc(this, value); });
  mediaDefineAccessor('crossOrigin',
    function () { return mediaElementEnsure(this).crossOrigin; },
    function (value) {
      var record = mediaElementEnsure(this);
      record.crossOrigin = value === null || value === undefined ? null : String(value);
      if (record.src !== undefined && record.src !== '') {
        mediaElementStartLoad(this, record);
      }
    });
  mediaDefineAccessor('volume',
    function () { return mediaElementEnsure(this).volume; },
    function (value) {
      var number = Number(value);
      if (!isFinite(number)) {
        throw audioTypeError('The volume is not a finite number');
      }
      var record = mediaElementEnsure(this);
      record.volume = Math.min(1, Math.max(0, number));
    });
  mediaDefineAccessor('muted',
    function () { return mediaElementEnsure(this).muted; },
    function (value) { mediaElementEnsure(this).muted = Boolean(value); });
  mediaDefineAccessor('loop',
    function () { return mediaElementEnsure(this).loop; },
    function (value) { mediaElementEnsure(this).loop = Boolean(value); });
  mediaDefineAccessor('autoplay',
    function () { return mediaElementEnsure(this).autoplay; },
    function (value) {
      var record = mediaElementEnsure(this);
      record.autoplay = Boolean(value);
      if (record.autoplay && record.src !== undefined && record.src !== '' &&
          record.loaded && record.paused) {
        record.paused = false;
        record.playRequested = true;
        mediaElementSchedulePlay(this, record);
      }
    });
  mediaDefineAccessor('paused',
    function () { return mediaElementEnsure(this).paused; },
    function () {});
  mediaDefineAccessor('ended',
    function () { return mediaElementEnsure(this).ended; },
    function () {});
  mediaDefineAccessor('readyState',
    function () { return mediaElementEnsure(this).readyState; },
    function () {});
  mediaDefineAccessor('duration',
    function () { return mediaElementEnsure(this).duration; },
    function () {});
  mediaDefineAccessor('currentTime',
    function () {
      var record = mediaElementEnsure(this);
      return record.sampleRate > 0 ? record.position / record.sampleRate : 0;
    },
    function (value) {
      var record = mediaElementEnsure(this);
      var seconds = Number(value);
      if (record.sampleRate > 0 && isFinite(seconds)) {
        record.position = Math.max(0, seconds * record.sampleRate);
      }
    });
  mediaDefineAccessor('sinkId',
    function () { return mediaElementEnsure(this).sinkId; },
    function () {});
  mediaDefineAccessor('srcObject',
    function () { return mediaElementEnsure(this).srcObject; },
    function (value) { mediaElementSetSrcObject(this, value); });
  mediaDefineMethod('play', mediaElementPlay);
  mediaDefineMethod('pause', mediaElementPause);
  mediaDefineMethod('load', function (this: MediaElementLike) {
    var record = mediaElementEnsure(this);
    mediaElementStartLoad(this, record);
  });
  mediaDefineMethod('setSinkId', mediaElementSetSinkId);
}

