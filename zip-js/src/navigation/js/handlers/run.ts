  function runHandlers(handlers: Array<() => unknown>): Promise<unknown> {
    if (handlers.length === 0) return Promise.resolve();
    var index = 0;
    function next(): Promise<unknown> {
      while (index < handlers.length) {
        var handler = handlers[index++]!;
        var detached = detachedRealmError(handler);
        if (detached !== null) {
          return Promise.reject(detached);
        }
        var result;
        try {
          result = (handler.call as unknown as (thisArg: undefined) => unknown)(undefined);
        } catch (error) {
          return Promise.reject(error);
        }
        if (result !== undefined && result !== null &&
            (typeof result === 'object' || typeof result === 'function') &&
            typeof (result as { then?: unknown }).then === "function") {
          return Promise.resolve(result).then(next);
        }
      }
      return Promise.resolve();
    }
    return next();
  }

