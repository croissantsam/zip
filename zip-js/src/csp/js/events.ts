  // ----- SecurityPolicyViolationEvent -----

  globalThis.__zipCSPInstallViolationEvent = function () {
    if ((globalThis as unknown as ZipCspGlobals).__zipCSPViolationInstalled === true) return;
    var Base = globalThis.Event;
    if (typeof Base !== 'function') return;
    (globalThis as unknown as ZipCspGlobals).__zipCSPViolationInstalled = true;
    interface ZipCspEventValues {
      [key: string]: string | number;
      documentURI: string; referrer: string; blockedURI: string; effectiveDirective: string;
      violatedDirective: string; originalPolicy: string; sourceFile: string; sample: string;
      disposition: string; statusCode: number; lineNumber: number; columnNumber: number;
    }
    var VALUES = new WeakMap<object, ZipCspEventValues>();
    function fieldValues(receiver: unknown): ZipCspEventValues {
      var values = VALUES.get(receiver as object);
      if (values === undefined) {
        throw new TypeError('Illegal invocation');
      }
      return values;
    }
    var TEXT_FIELDS = ['documentURI', 'referrer', 'blockedURI',
      'effectiveDirective', 'violatedDirective', 'originalPolicy', 'sourceFile',
      'sample'];
    var NUMBER_FIELDS = ['statusCode', 'lineNumber', 'columnNumber'];
    function SecurityPolicyViolationEvent(type: unknown, init: unknown) {
      if (arguments.length < 1) {
        throw new TypeError("Failed to construct 'SecurityPolicyViolationEvent': " +
          "1 argument required, but only 0 present.");
      }
      if (!new.target) {
        throw new TypeError("Failed to construct 'SecurityPolicyViolationEvent': " +
          "Please use the 'new' operator, this DOM object constructor cannot be called as a function.");
      }
      var dictionary = init === null || init === undefined ? {} : Object(init);
      var eventInit = {
        bubbles: Boolean(dictionary.bubbles),
        cancelable: Boolean(dictionary.cancelable),
        composed: Boolean(dictionary.composed)
      };
      var event = Reflect.construct(Base, [String(type), eventInit], new.target);
      var violated = dictionary.violatedDirective === undefined
        ? '' : String(dictionary.violatedDirective);
      var effective = dictionary.effectiveDirective === undefined
        ? '' : String(dictionary.effectiveDirective);
      var disposition = dictionary.disposition === undefined
        ? 'enforce' : String(dictionary.disposition);
      if (disposition !== 'enforce' && disposition !== 'report') {
        throw new TypeError("Failed to construct 'SecurityPolicyViolationEvent': " +
          "The provided value '" + disposition + "' is not a valid enum value of type SecurityPolicyViolationEventDisposition.");
      }
      var values = {
        documentURI: dictionary.documentURI === undefined ? '' : String(dictionary.documentURI),
        referrer: dictionary.referrer === undefined ? '' : String(dictionary.referrer),
        blockedURI: dictionary.blockedURI === undefined ? '' : String(dictionary.blockedURI),
        effectiveDirective: effective,
        violatedDirective: violated,
        originalPolicy: dictionary.originalPolicy === undefined ? '' : String(dictionary.originalPolicy),
        sourceFile: dictionary.sourceFile === undefined ? '' : String(dictionary.sourceFile),
        sample: dictionary.sample === undefined ? '' : String(dictionary.sample),
        disposition: disposition,
        statusCode: dictionary.statusCode === undefined
          ? 0 : (Number(dictionary.statusCode) & 0xffff),
        lineNumber: dictionary.lineNumber === undefined
          ? 0 : (Number(dictionary.lineNumber) >>> 0),
        columnNumber: dictionary.columnNumber === undefined
          ? 0 : (Number(dictionary.columnNumber) >>> 0)
      };
      VALUES.set(event, values);
      return event;
    }
    var violationPrototype = Object.create(Base.prototype, {
      constructor: {
        value: SecurityPolicyViolationEvent,
        writable: true,
        configurable: true
      }
    });
    Object.defineProperty(SecurityPolicyViolationEvent, 'prototype', {
      value: violationPrototype,
      writable: false,
      enumerable: false,
      configurable: false
    });
    Object.setPrototypeOf(SecurityPolicyViolationEvent, Base);
    Object.defineProperty(violationPrototype, Symbol.toStringTag, {
      value: 'SecurityPolicyViolationEvent', configurable: true
    });
    Object.defineProperty(SecurityPolicyViolationEvent, 'length', {
      value: 1, configurable: true
    });
    function namedAccessor(field: string, reader: (receiver: unknown) => unknown): PropertyDescriptor {
      var getter = function (this: unknown) { return reader(this); };
      Object.defineProperty(getter, 'name', {
        value: 'get ' + field, configurable: true
      });
      return {
        get: getter,
        enumerable: true,
        configurable: true
      };
    }
    for (var index = 0; index < TEXT_FIELDS.length; index++) {
      (function (field: string) {
        Object.defineProperty(SecurityPolicyViolationEvent.prototype, field,
          namedAccessor(field, function (receiver: unknown) {
            return fieldValues(receiver)[field];
          }));
      })(TEXT_FIELDS[index]!);
    }
    for (var numberIndex = 0; numberIndex < NUMBER_FIELDS.length; numberIndex++) {
      (function (field: string) {
        Object.defineProperty(SecurityPolicyViolationEvent.prototype, field,
          namedAccessor(field, function (receiver: unknown) {
            return fieldValues(receiver)[field];
          }));
      })(NUMBER_FIELDS[numberIndex]!);
    }
    Object.defineProperty(SecurityPolicyViolationEvent.prototype, 'disposition',
      namedAccessor('disposition', function (receiver: unknown) {
        return fieldValues(receiver).disposition;
      }));
    try {
      Object.defineProperty(globalThis, 'SecurityPolicyViolationEvent', {
        value: SecurityPolicyViolationEvent,
        writable: true,
        configurable: true,
        enumerable: false
      });
    } catch (error) {
      (globalThis as unknown as { SecurityPolicyViolationEvent?: unknown }).SecurityPolicyViolationEvent = SecurityPolicyViolationEvent;
    }
  };

