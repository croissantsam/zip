  function pendingResult(event: NavigateEvent): unknown {
    var resolveCommitted: ((value: unknown) => void) | undefined;
    var rejectCommitted: ((error: unknown) => void) | undefined;
    var resolveFinished: ((value: unknown) => void) | undefined;
    var rejectFinished: ((error: unknown) => void) | undefined;
    var committed = new Promise(function (resolve, reject) {
      resolveCommitted = resolve;
      rejectCommitted = reject;
    });
    var finished = new Promise(function (resolve, reject) {
      resolveFinished = resolve;
      rejectFinished = reject;
    });
    committed.catch(function () {});
    finished.catch(function () {});
    var record = {
      event: event,
      resolve: resolveFinished,
      reject: rejectFinished,
      rejectCommitted: rejectCommitted,
      done: false
    };
    activeIntercept = record;
    return { committed: committed, finished: finished };
  }

  function isCrossDocumentNonIntercept(event: NavigateEvent): boolean {
    return event.__intercepted !== true && event.__destination !== undefined &&
      event.__destination !== null && event.__destination.sameDocument === false;
  }

  function neverResult() {
    var never = function () {};
    return { committed: new Promise(never), finished: new Promise(never) };
  }

  function initialAboutBlankDocument() {
    return (globalThis as unknown as { __zipInitialAboutBlank?: boolean }).__zipInitialAboutBlank === true;
  }

  function rejectedResult(error: unknown): unknown {
    var committed = Promise.reject(error);
    var finished = Promise.reject(error);
    committed.catch(function () {});
    finished.catch(function () {});
    return { committed: committed, finished: finished };
  }
