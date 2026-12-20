  function runHandlers(handlers) {
    if (handlers.length === 0) return Promise.resolve();
    var index = 0;
    function next() {
      while (index < handlers.length) {
        var handler = handlers[index++];
        var detached = detachedRealmError(handler);
        if (detached !== null) {
          return Promise.reject(detached);
        }
        var result;
        try {
          result = handler.call(undefined);
        } catch (error) {
          return Promise.reject(error);
        }
        if (result !== undefined && result !== null &&
            (typeof result === 'object' || typeof result === 'function') &&
            typeof result.then === 'function') {
          return Promise.resolve(result).then(next);
        }
      }
      return Promise.resolve();
    }
    return next();
  }

