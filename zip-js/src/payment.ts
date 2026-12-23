// The `PaymentRequest` interface. The payment method identifier check lives in
// Rust (`zip-js/src/payment.rs`) and uses the URL parser of `zip-net`; this
// module owns the WebIDL argument conversion and the interface object. The
// rest of the Payment Request API is not implemented yet (see
// `docs/conformance/gaps.md`).
import { host as zipHost } from 'zip:host';

(function () {
  'use strict';

  interface PaymentHost {
    __zipPaymentMethodValid?: (method: string) => boolean;
  }

  var host = zipHost as unknown as PaymentHost;

  function methodValid(value: string): boolean {
    if (typeof host.__zipPaymentMethodValid !== 'function') return false;
    return host.__zipPaymentMethodValid(value) === true;
  }

  function isObject(value: unknown): value is Record<string, unknown> {
    return value !== null && (typeof value === 'object' || typeof value === 'function');
  }

  function dictionary(value: unknown, name: string): Record<string, unknown> {
    if (!isObject(value)) {
      throw new TypeError(`Failed to construct 'PaymentRequest': ${name} is not an object.`);
    }
    return value;
  }

  function requiredMember(record: Record<string, unknown>, key: string, name: string): unknown {
    var value = record[key];
    if (value === undefined) {
      throw new TypeError(`Failed to construct 'PaymentRequest': ${name}.${key} is required.`);
    }
    return value;
  }

  function domString(value: unknown): string {
    if (typeof value === 'symbol') {
      throw new TypeError(
        "Failed to construct 'PaymentRequest': cannot convert a symbol to a string.",
      );
    }
    return String(value);
  }

  function convertMethodData(methodData: unknown): string[] {
    if (methodData === null || methodData === undefined) {
      throw new TypeError("Failed to construct 'PaymentRequest': methodData is not an iterable.");
    }
    var iterable = methodData as { [Symbol.iterator]?: unknown };
    if (typeof iterable[Symbol.iterator] !== 'function') {
      throw new TypeError("Failed to construct 'PaymentRequest': methodData is not an iterable.");
    }
    var methods: string[] = [];
    var index = 0;
    for (var item of methodData as Iterable<unknown>) {
      var record = dictionary(item, `methodData[${index}]`);
      var supported = requiredMember(record, 'supportedMethods', `methodData[${index}]`);
      methods.push(domString(supported));
      var data = record['data'];
      if (data !== undefined && (data === null || typeof data !== 'object')) {
        throw new TypeError(
          `Failed to construct 'PaymentRequest': methodData[${index}].data is not an object.`,
        );
      }
      index += 1;
    }
    return methods;
  }

  function convertDetails(details: unknown): void {
    var record = dictionary(details, 'details');
    var total = dictionary(requiredMember(record, 'total', 'details'), 'details.total');
    domString(requiredMember(total, 'label', 'details.total'));
    var amount = dictionary(
      requiredMember(total, 'amount', 'details.total'),
      'details.total.amount',
    );
    domString(requiredMember(amount, 'currency', 'details.total.amount'));
    domString(requiredMember(amount, 'value', 'details.total.amount'));
  }

  function PaymentRequest(this: object, methodData: unknown, details: unknown, options?: unknown) {
    if (!new.target) {
      throw new TypeError("Failed to construct 'PaymentRequest': Please use the 'new' operator.");
    }
    if (arguments.length < 2) {
      throw new TypeError(
        "Failed to construct 'PaymentRequest': 2 arguments required, but only " +
          arguments.length +
          ' present.',
      );
    }
    var methods = convertMethodData(methodData);
    convertDetails(details);
    if (options !== undefined) {
      dictionary(options, 'options');
    }
    for (var index = 0; index < methods.length; index += 1) {
      var method = methods[index]!;
      if (!methodValid(method)) {
        throw new RangeError(
          `Failed to construct 'PaymentRequest': The payment method identifier '${method}' is invalid.`,
        );
      }
    }
  }

  Object.defineProperty(PaymentRequest.prototype, Symbol.toStringTag, {
    value: 'PaymentRequest',
    configurable: true,
  });
  if (typeof globalThis.EventTarget === 'function') {
    Object.setPrototypeOf(PaymentRequest.prototype, globalThis.EventTarget.prototype);
    Object.setPrototypeOf(PaymentRequest, globalThis.EventTarget);
  }

  // `[SecureContext, Exposed=Window]`: the interface is absent outside a secure
  // context, and it is never installed in a worker realm.
  var record = globalThis as unknown as { isSecureContext?: unknown };
  if (record.isSecureContext === true) {
    Object.defineProperty(globalThis, 'PaymentRequest', {
      value: PaymentRequest,
      writable: true,
      enumerable: false,
      configurable: true,
    });
  }
})();
