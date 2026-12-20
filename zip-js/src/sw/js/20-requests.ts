  function toRequest(input) {
    if (input instanceof Request) {
      return input;
    }
    return new Request(String(input));
  }

  function requireRequest(input) {
    if (input === undefined) {
      return null;
    }
    return toRequest(input);
  }

  function queryOptions(options) {
    if (options === undefined || options === null) {
      return {};
    }
    return {
      ignoreSearch: options.ignoreSearch === true,
      ignoreMethod: options.ignoreMethod === true,
      ignoreVary: options.ignoreVary === true
    };
  }

  function abortReason(signal) {
    if (signal !== undefined && signal !== null &&
        signal.reason !== undefined && signal.reason !== null) {
      return signal.reason;
    }
    return new globalThis.DOMException('The operation was aborted.', 'AbortError');
  }

  function guardAbort(signal, work) {
    return new Promise(function (resolve, reject) {
      if (signal !== undefined && signal !== null && signal.aborted === true) {
        reject(abortReason(signal));
        return;
      }
      var done = false;
      function onAbort() {
        if (done) return;
        done = true;
        reject(abortReason(signal));
      }
      if (signal !== undefined && signal !== null &&
          typeof signal.addEventListener === 'function') {
        signal.addEventListener('abort', onAbort);
      }
      function cleanup() {
        if (signal !== undefined && signal !== null &&
            typeof signal.removeEventListener === 'function') {
          signal.removeEventListener('abort', onAbort);
        }
      }
      Promise.resolve()
        .then(work)
        .then(function (value) {
          if (done) return;
          done = true;
          cleanup();
          resolve(value);
        }, function (error) {
          if (done) return;
          done = true;
          cleanup();
          reject(error);
        });
    });
  }

