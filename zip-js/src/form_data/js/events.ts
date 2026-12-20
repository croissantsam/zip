  (globalThis as unknown as { FormData: unknown }).FormData = FormData;

  // `FormDataEvent` is an `Event` with one extra member. `Event` is installed
  // after this module in a realm, so the constructor reads it when a page makes
  // the event, not when the realm opens.
  function FormDataEvent(type, init) {
    if (!new.target) {
      throw new TypeError("Failed to construct 'FormDataEvent': use 'new'");
    }
    if (arguments.length < 2 || init === null || typeof init !== 'object') {
      throw new TypeError("Failed to construct 'FormDataEvent': a dictionary is required");
    }
    if (init.formData === null || init.formData === undefined ||
        !(init.formData instanceof FormData)) {
      throw new TypeError("Failed to construct 'FormDataEvent': formData is not a FormData");
    }
    if (Object.getPrototypeOf(FormDataEvent.prototype) !== Event.prototype) {
      Object.setPrototypeOf(FormDataEvent.prototype, Event.prototype);
    }
    var event = Reflect.construct(Event, [type, init], new.target);
    Object.defineProperty(event, 'formData', {
      value: init.formData, enumerable: true, configurable: true
    });
    return event;
  }
  Object.defineProperty(FormDataEvent.prototype, Symbol.toStringTag, {
    value: 'FormDataEvent', configurable: true
  });
  (globalThis as unknown as { FormDataEvent: unknown }).FormDataEvent = FormDataEvent;

  function SubmitEvent(type, init) {
    if (!new.target) {
      throw new TypeError("Failed to construct 'SubmitEvent': use 'new'");
    }
    if (arguments.length < 1) {
      throw new TypeError("Failed to construct 'SubmitEvent': 1 argument required");
    }
    if (Object.getPrototypeOf(SubmitEvent.prototype) !== Event.prototype) {
      Object.setPrototypeOf(SubmitEvent.prototype, Event.prototype);
    }
    var submitter = null;
    if (init !== null && init !== undefined && typeof init === 'object' &&
        init.submitter !== null && init.submitter !== undefined) {
      if (typeof init.submitter !== 'object' || init.submitter.nodeType !== 1) {
        throw new TypeError("Failed to construct 'SubmitEvent': submitter is not an element");
      }
      submitter = init.submitter;
    }
    var event = Reflect.construct(Event, [type, init], new.target);
    Object.defineProperty(event, 'submitter', {
      value: submitter, enumerable: true, configurable: true
    });
    return event;
  }
  Object.defineProperty(SubmitEvent.prototype, Symbol.toStringTag, {
    value: 'SubmitEvent', configurable: true
  });
  (globalThis as unknown as { SubmitEvent: unknown }).SubmitEvent = SubmitEvent;
})();
