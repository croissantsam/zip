// The minimal `ReadableStream` that response bodies use.
//
// Installed once per realm by `zip_js::net::install`, before the network
// classes. It covers what a page does with a body: an underlying source with
// `start`, `pull` and `cancel`, the controller with `enqueue`, `close` and
// `error`, a default reader and a BYOB reader, each with `read`, `cancel`,
// `releaseLock` and `closed`. A chunk is a `Uint8Array`; a value of another
// type is passed to the page as it was enqueued, as the standard says.
(function () {
  'use strict';

  if ((globalThis.__zipStreamClasses as unknown) === true) {
    return;
  }
  (globalThis as unknown as { __zipStreamClasses: boolean }).__zipStreamClasses = true;

  var STREAMS = new WeakMap();
  var READERS = new WeakMap();

