
(function () {
  'use strict';

  interface MutationObservation {
    target: Node;
    childList: boolean;
    attributes: boolean;
    characterData: boolean;
    subtree: boolean;
    attributeOldValue: boolean;
    characterDataOldValue: boolean;
    attributeFilter: string[] | null;
    transient?: boolean | undefined;
    source?: MutationObservation | undefined;
  }
  interface MutationRecordState {
    type: string;
    target: Node;
    addedNodes: Node[];
    removedNodes: Node[];
    previousSibling: Node | null;
    nextSibling: Node | null;
    attributeName: string | null;
    attributeNamespace: string | null;
    oldValue: string | null;
  }
  interface MutationRecordHost { __state: MutationRecordState }
  interface MutationObserverLike {
    __callback: (...args: unknown[]) => unknown;
    __records: MutationRecordState[];
    __observations: MutationObservation[];
  }
  interface MutationObserverOptions {
    childList?: unknown;
    attributes?: unknown;
    attributeOldValue?: unknown;
    attributeFilter?: unknown;
    characterData?: unknown;
    characterDataOldValue?: unknown;
    subtree?: unknown;
  }

  var observers: MutationObserverLike[] = [];
  var records = new WeakMap();

  function MutationRecord(this: MutationRecordHost, state: MutationRecordState) {
    this.__state = state;
  }
  function report(name: keyof MutationRecordState) {
    return {
      get: function (this: MutationRecordHost) { return this.__state[name]; },
      configurable: true
    };
  }
  MutationRecord.prototype = Object.create(Object.prototype);
  Object.defineProperty(MutationRecord.prototype, 'constructor', {
    value: MutationRecord, writable: true, configurable: true
  });
  ['type', 'target', 'addedNodes', 'removedNodes', 'previousSibling',
   'nextSibling', 'attributeName', 'attributeNamespace', 'oldValue'
  ].forEach(function (name) {
    Object.defineProperty(MutationRecord.prototype, name, report(name as keyof MutationRecordState));
  });

  function invalid(message: string) {
    return new TypeError(message);
  }

  function isNode(value: unknown) {
    return value instanceof Node;
  }

  function updateFlag() {
    var active = false;
    for (var index = 0; index < observers.length; index++) {
      if (observers[index]!.__observations.length > 0) {
        active = true;
      }
    }
    (globalThis as unknown as { __zipHasObservers: unknown }).__zipHasObservers = active;
  }

  function observe(this: MutationObserverLike, target: Node, options?: MutationObserverOptions | null) {
    if (!(this instanceof MutationObserver)) {
      throw invalid("Failed to execute 'observe': Illegal invocation.");
    }
    if (!isNode(target)) {
      throw invalid("Failed to execute 'observe': The target must be a node.");
    }
    var settings = options === null || options === undefined ? {} : options;
    var childList = Boolean(settings.childList);
    var attributes = settings.attributes === undefined
      ? (settings.attributeOldValue !== undefined || settings.attributeFilter !== undefined)
      : Boolean(settings.attributes);
    var characterData = settings.characterData === undefined
      ? settings.characterDataOldValue !== undefined
      : Boolean(settings.characterData);
    if (!childList && !attributes && !characterData) {
      throw invalid(
        "Failed to execute 'observe': At least one of childList, attributes, " +
        'or characterData is required.'
      );
    }
    var attributeOldValue = Boolean(settings.attributeOldValue);
    var characterDataOldValue = Boolean(settings.characterDataOldValue);
    if (attributeOldValue && !attributes) {
      throw invalid("Failed to execute 'observe': attributeOldValue requires attributes.");
    }
    if (characterDataOldValue && !characterData) {
      throw invalid(
        "Failed to execute 'observe': characterDataOldValue requires characterData."
      );
    }
    var attributeFilter: string[] | null = null;
    if (settings.attributeFilter !== undefined) {
      if (!attributes) {
        throw invalid("Failed to execute 'observe': attributeFilter requires attributes.");
      }
      attributeFilter = Array.prototype.map.call(settings.attributeFilter, String) as string[];
    }
    var observation: MutationObservation = {
      target: target,
      childList: childList,
      attributes: attributes,
      characterData: characterData,
      subtree: Boolean(settings.subtree),
      attributeOldValue: attributeOldValue,
      characterDataOldValue: characterDataOldValue,
      attributeFilter: attributeFilter
    };
    for (var index = 0; index < this.__observations.length; index++) {
      if (this.__observations[index]!.transient === true) continue;
      if (this.__observations[index]!.target === target) {
        var replaced = this.__observations[index]!;
        this.__observations[index] = observation;
        // A transient registration of a removed subtree lives only as long as
        // the registration that made it. Observing the same target again ends
        // the registrations of that node, so a write inside it queues no more.
        this.__observations = dropTransients(this.__observations, replaced);
        return;
      }
    }
    this.__observations.push(observation);
    updateFlag();
  }

  function disconnect(this: MutationObserverLike) {
    if (!(this instanceof MutationObserver)) {
      throw invalid("Failed to execute 'disconnect': Illegal invocation.");
    }
    this.__observations = [];
    this.__records = [];
    updateFlag();
  }

  function takeRecords(this: MutationObserverLike) {
    if (!(this instanceof MutationObserver)) {
      throw invalid("Failed to execute 'takeRecords': Illegal invocation.");
    }
    var queued = this.__records;
    this.__records = [];
    return queued;
  }

  function MutationObserver(this: MutationObserverLike, callback: (...args: unknown[]) => unknown) {
    if (!new.target) {
      throw invalid("Failed to construct 'MutationObserver': Please use the 'new' operator.");
    }
    if (typeof callback !== 'function') {
      throw invalid(
        "Failed to construct 'MutationObserver': The callback provided as " +
        'parameter 1 is not a function.'
      );
    }
    this.__callback = callback;
    this.__records = [];
    this.__observations = [];
    observers.push(this);
  }
  MutationObserver.prototype.observe = observe;
  MutationObserver.prototype.disconnect = disconnect;
  MutationObserver.prototype.takeRecords = takeRecords;

  function nodeList(nodes: Node[]) {
    return nodes;
  }

  // A transient registration of a removed subtree ends with the registration
  // that made it, and so does a transient that such a registration made in
  // turn, at any depth.
  function dropTransients(observations: MutationObservation[], source: MutationObservation) {
    var gone: MutationObservation[] = [source];
    var changed = true;
    while (changed) {
      changed = false;
      var kept: MutationObservation[] = [];
      for (var index = 0; index < observations.length; index++) {
        var entry = observations[index]!;
        if (entry.transient === true && gone.indexOf(entry.source!) !== -1) {
          gone.push(entry);
          changed = true;
          continue;
        }
        kept.push(entry);
      }
      observations = kept;
    }
    return observations;
