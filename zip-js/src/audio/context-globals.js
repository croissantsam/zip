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
} catch (error) {
  // A realm without a document keeps its own constructor.
}