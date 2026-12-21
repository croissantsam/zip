  function toRequest(input: unknown): Request {
    if (input instanceof Request) {
      return input;
    }
    return new Request(String(input));
  }

  interface SwSignalLike {
    aborted?: boolean;
    reason?: unknown;
    addEventListener?: (type: string, listener: () => void) => void;
    removeEventListener?: (type: string, listener: () => void) => void;
  }

  function requireRequest(input: unknown): Request | null {
    if (input === undefined) {
      return null;
    }
    return toRequest(input);
  }

  function queryOptions(options: unknown): { ignoreSearch?: boolean; ignoreMethod?: boolean; ignoreVary?: boolean } {
    if (options === undefined || options === null) {
      return {};
    }
    return {
      ignoreSearch: (options as { ignoreSearch?: unknown }).ignoreSearch === true,
      ignoreMethod: (options as { ignoreMethod?: unknown }).ignoreMethod === true,
      ignoreVary: (options as { ignoreVary?: unknown }).ignoreVary === true
    };
  }

  function abortReason(signal: SwSignalLike | null | undefined): unknown {
    if (signal !== undefined && signal !== null &&
        signal.reason !== undefined && signal.reason !== null) {
      return signal.reason;
    }
    return new globalThis.DOMException('The operation was aborted.', 'AbortError');
  }

  function guardAbort(signal: SwSignalLike | null | undefined, work: () => unknown): Promise<unknown> {
    return new Promise(function (resolve, reject) {
      if (signal !== undefined && signal !== null && signal.aborted === true) {
        reject(abortReason(signal));
        return;
      }
      var done = false;
      function onAbort(): void {
        if (done) return;
        done = true;
        reject(abortReason(signal));
      }
      if (signal !== undefined && signal !== null &&
          typeof signal.addEventListener === 'function') {
        signal.addEventListener('abort', onAbort);
      }
      function cleanup(): void {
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

