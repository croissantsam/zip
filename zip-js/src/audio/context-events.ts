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

