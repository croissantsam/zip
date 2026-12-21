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

  interface StreamView {
    buffer: ArrayBufferLike;
    byteOffset: number;
    byteLength: number;
  }
  interface StreamWaiter {
    resolve: (value: unknown) => void;
    reject: (reason: unknown) => void;
    view?: StreamView | undefined;
  }
  interface CloseWatcher {
    resolve: (value: undefined) => void;
    reject: (reason: unknown) => void;
  }
  interface StreamController {
    enqueue(chunk: unknown): void;
    close(): void;
    error(reason?: unknown): void;
    readonly desiredSize: number;
  }
  interface UnderlyingSource {
    start?: (controller: StreamController) => unknown;
    pull?: (controller: StreamController) => unknown;
    cancel?: (reason: unknown) => unknown;
  }
  interface ReadableState {
    source: UnderlyingSource;
    queue: unknown[];
    waiters: StreamWaiter[];
    closed: boolean;
    errored: boolean;
    error: unknown;
    closeWaiters: CloseWatcher[];
    pulling: boolean;
    reader: object | null;
    controller: StreamController;
    disturbed: boolean;
  }
  interface ReaderEntry {
    stream: object;
    state: ReadableState;
    closed: Promise<unknown>;
    reader: object;
  }
  interface ReaderLike {
    read(view?: StreamView): Promise<{ done: boolean; value?: unknown }>;
    cancel(reason?: unknown): Promise<unknown>;
    releaseLock(): void;
    closed: Promise<unknown>;
  }
  interface ReadableStreamLike {
    getReader(options?: unknown): ReaderLike;
    cancel(reason?: unknown): Promise<unknown>;
    tee(): ReadableStreamLike[];
    pipeTo(destination: unknown, options?: unknown): Promise<void>;
    pipeThrough(transform: unknown, options?: unknown): unknown;
  }
  interface WritableOperation {
    type: string;
    chunk?: unknown;
    reason?: unknown;
    resolve: (value?: unknown) => void;
    reject: (reason?: unknown) => void;
  }
  interface WritableSink {
    start?: (source: unknown) => unknown;
    write?: (chunk: unknown) => unknown;
    close?: () => unknown;
    abort?: (reason: unknown) => unknown;
  }
  interface WritableState {
    sink: WritableSink;
    state: string;
    storedError: unknown;
    queue: WritableOperation[];
    active: boolean;
    writer: object | null;
    closePromise: Promise<unknown> | null;
    closeResolve: ((value?: unknown) => void) | null;
    closeReject: ((reason?: unknown) => void) | null;
    closedResolved: boolean;
    closedRejected: boolean;
  }
  interface WritableEntry {
    stream: object;
    state: WritableState;
    released: boolean;
  }
  interface TextDecoderStreamInstance {
    readable: unknown;
    writable: unknown;
    encoding: string;
  }

  var STREAMS = new WeakMap<object, ReadableState>();
  var READERS = new WeakMap<object, ReaderEntry>();

