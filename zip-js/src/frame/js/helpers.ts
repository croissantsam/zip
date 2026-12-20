(function () {
  'use strict';
  // HTML attributes of the reflection list are the null-namespace ones;
  // a namespaced attribute of the same name is not the HTML attribute.
  function plainGet(element, name) {
    if (globalThis.__zipGetAttributeNS !== undefined) {
      return globalThis.__zipGetAttributeNS(element, '', name);
    }
    return element.getAttribute(name);
  }
  function plainHas(element, name) {
    return plainGet(element, name) !== null;
  }

  if ((globalThis.__zipFrameClasses as unknown) === true) {
    return;
  }
  (globalThis as unknown as Record<string, unknown>).__zipFrameClasses = true;

  var ELEMENT = (globalThis.__zipPrototypes as unknown as { element: object }).element;
  var NODE = (globalThis.__zipPrototypes as unknown as { node: object }).node;
  var FRAGMENT = (globalThis.__zipPrototypes as unknown as { fragment: object }).fragment;
  var TREE = NODE;

  var DOCUMENTS = new WeakMap();
  var WINDOWS = new WeakMap();
  // The root of the document of a frame, so a script runs in its own realm.
  var ROOTS = new WeakMap();
  // The frame that built a document, so `document.defaultView` reaches the
  // window of the frame before anything else reads `contentWindow`.
  var FRAMES_OF = new WeakMap();
  var SOURCES = new WeakMap();
  var FIRED = new WeakMap();
  var PENDING = new WeakMap();
  var SCRIPTED_SCRIPTS = new WeakSet();
  // Frames whose DOM insertion is done but whose insertion steps have not
  // run yet. A batch insertion of several iframes marks all of them first.
  var INSERTING = new WeakSet();
  // Frames that were connected before a tree write moved them, so the write
  // reloads them as a browser does.
  var MOVED = new WeakSet();
  // Frames that a `location` write is navigating, whose load is a task.
  var NAVIGATING = new WeakSet();
  var SRCDOC_BLOCKED = new WeakSet();
  var SUBMISSIONS = new WeakMap();
  var FRAME_HISTORY = new WeakMap();
  var BLOCKED_WINDOWS = new WeakMap();

  // The page helpers a frame document may call. A frame realm is separate, so
  // the timers of the page are copied into it, and they run on its queue.
  var TIMERS = ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval',
                'queueMicrotask'];

  // The source of a frame decides its content: a `srcdoc` is parsed, and a
  // `src` asks the host for the text. A source the host does not have gives an
  // empty document.
