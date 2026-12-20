  function pendingResult(event) {
    var resolveCommitted;
    var rejectCommitted;
    var resolveFinished;
    var rejectFinished;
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

  function isCrossDocumentNonIntercept(event) {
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

  function rejectedResult(error) {
    var committed = Promise.reject(error);
    var finished = Promise.reject(error);
    committed.catch(function () {});
    finished.catch(function () {});
    return { committed: committed, finished: finished };
  }
