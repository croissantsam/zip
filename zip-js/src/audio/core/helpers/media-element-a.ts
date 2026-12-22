import { host as zipHost } from 'zip:host';
import { audioDomError } from './base';
import { decodeWav } from './base-context';
import type { MediaElementDecoded, MediaElementLike, MediaElementRecord } from './types';

export var MEDIA_ELEMENT_RECORDS = new WeakMap<object, MediaElementRecord>();
export var MEDIA_ELEMENT_RECORD_LIST: MediaElementRecord[] = [];

export function mediaElementIs(value: unknown): boolean {
  try {
    return (
      value !== null &&
      typeof value === 'object' &&
      ((value as { localName?: string }).localName === 'audio' ||
        (value as { localName?: string }).localName === 'video')
    );
  } catch (error) {
    return false;
  }
}

export function mediaElementRecord(element: MediaElementLike): MediaElementRecord {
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
      pendingDuration: NaN,
    };
    MEDIA_ELEMENT_RECORDS.set(element, record);
    MEDIA_ELEMENT_RECORD_LIST.push(record);
  }
  return record;
}

export function mediaElementEnsure(element: MediaElementLike): MediaElementRecord {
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

export function mediaElementResolvePlay(record: MediaElementRecord, ok: boolean) {
  var pending = record.playResolvers;
  record.playResolvers = [];
  for (var index = 0; index < pending.length; ++index) {
    if (ok) {
      pending[index]!.resolve();
    } else {
      pending[index]!.reject(
        audioDomError('NotSupportedError', 'The media resource is not supported'),
      );
    }
  }
}

export function mediaElementSchedulePlay(element: MediaElementLike, record: MediaElementRecord) {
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

export function mediaElementDecode(buffer: ArrayBuffer): MediaElementDecoded | null {
  var bytes = new Uint8Array(buffer);
  var view = new DataView(buffer);
  if (
    bytes.length >= 12 &&
    view.getUint32(0, false) === 0x52494646 &&
    view.getUint32(8, false) === 0x57415645
  ) {
    var wav = decodeWav(view, bytes.length, undefined) as unknown as {
      numberOfChannels: number;
      sampleRate: number;
      getChannelData(channel: number): Float32Array;
    };
    var wavChannels: Float32Array[] = [];
    for (var channel = 0; channel < wav.numberOfChannels; ++channel) {
      wavChannels.push(wav.getChannelData(channel));
    }
    return { sampleRate: wav.sampleRate, channels: wavChannels };
  }
  if (typeof zipHost.__zipDecodeAudioBuffer === 'function') {
    var decoded = zipHost.__zipDecodeAudioBuffer(bytes) as unknown as
      | {
          channels?: ArrayLike<ArrayLike<number>>;
          sampleRate?: unknown;
        }
      | null
      | undefined;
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

export function mediaElementFinishLoad(
  element: MediaElementLike,
  record: MediaElementRecord,
  token: number,
  decoded: MediaElementDecoded | null,
  ok: boolean,
) {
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
    // A resource that cannot be decoded is a load failure, whether the
    // response was empty or its bytes are not media data.
    record.loaded = false;
    record.error = true;
    setTimeout(function () {
      if (token === record.loadToken) {
        try {
          element.dispatchEvent(new Event('error'));
        } catch (error) {}
      }
    }, 0);
  }
  if (ok && decoded !== null) {
    if (isFinite(duration)) {
      record.duration = duration;
    } else if (decoded !== null && decoded.sampleRate > 0 && decoded.channels.length > 0) {
      var frames = 0;
      for (var channel = 0; channel < decoded.channels.length; ++channel) {
        frames = Math.max(frames, decoded.channels[channel]!.length);
      }
      if (frames > 0) record.duration = frames / decoded.sampleRate;
    }
    var timeline = ['loadedmetadata', 'durationchange', 'loadeddata', 'canplay', 'canplaythrough'];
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

export function mediaElementStartLoad(element: MediaElementLike, record: MediaElementRecord) {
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
  var fetcher = (typeof zipHost.__zipFetchMedia === 'function'
    ? zipHost.__zipFetchMedia
    : globalThis.fetch) as unknown as (
    ...args: unknown[]
  ) => Promise<{ type?: string; status: number; arrayBuffer(): Promise<ArrayBuffer> }>;
  if (typeof fetcher !== 'function') {
    mediaElementFinishLoad(element, record, token, null, true);
    return;
  }
  try {
    var requestPromise =
      typeof zipHost.__zipFetchMedia === 'function'
        ? fetcher.call(
            globalThis,
            record.src,
            element.localName === 'video' ? 'video' : 'audio',
            mode,
          )
        : fetcher.call(globalThis, record.src, { mode: mode, credentials: 'same-origin' });
    requestPromise.then(
      function (response) {
        if (token !== record.loadToken) {
          return;
        }
        if (
          !response ||
          response.type === 'opaque' ||
          response.type === 'opaqueredirect' ||
          response.status === 0
        ) {
          mediaElementFinishLoad(element, record, token, null, true);
          return;
        }
        if (response.status < 200 || response.status >= 300) {
          mediaElementFinishLoad(element, record, token, null, false);
          return;
        }
        return response.arrayBuffer().then(
          function (buffer: ArrayBuffer) {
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
              if (typeof zipHost.__zipParseMediaDuration === 'function') {
                record.pendingDuration = zipHost.__zipParseMediaDuration(
                  new Uint8Array(buffer),
                ) as number;
              }
            } catch (error) {}
            mediaElementFinishLoad(element, record, token, decoded, true);
          },
          function () {
            if (token === record.loadToken) {
              mediaElementFinishLoad(element, record, token, null, false);
            }
          },
        );
      },
      function () {
        if (token === record.loadToken) {
          mediaElementFinishLoad(element, record, token, null, false);
        }
      },
    );
  } catch (error) {
    mediaElementFinishLoad(element, record, token, null, false);
  }
}

export function mediaElementPlay(element: MediaElementLike) {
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
    return Promise.reject(
      audioDomError('NotSupportedError', 'The media resource is not supported'),
    );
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

export function mediaElementPause(element: MediaElementLike) {
  var record = mediaElementEnsure(element);
  record.paused = true;
  record.playRequested = false;
  try {
    element.dispatchEvent(new Event('pause'));
  } catch (error) {}
}
