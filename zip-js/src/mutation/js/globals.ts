          nextSibling: state.nextSibling,
          attributeName: state.attributeName,
          attributeNamespace: state.attributeNamespace,
          oldValue: oldValue
        };
        enqueue(observer, Object.create(MutationRecord.prototype, {
          __state: { value: copy, writable: true, configurable: true }
        }));
      }
    }
  }

  (globalThis as unknown as { __zipMutationRecord: unknown }).__zipMutationRecord = function (
    type: string, target: Node, added: Node[], removed: Node[],
    previous: Node | null, next: Node | null, name: string | undefined,
    namespace: string | undefined, oldValue: string | null | undefined
  ) {
    record(type, target, added, removed, previous, next, name, namespace, oldValue);
  };
  // A batch queues one notification after every record is in place, so the
  // observer receives the records of one parser step together. V8 runs a
  // microtask checkpoint when each call from Rust returns, so a batch keeps
  // the notification promise from being queued until the last record.
  (globalThis as unknown as { __zipBeginMutationBatch: unknown }).__zipBeginMutationBatch = function () {
    batching = true;
  };
  (globalThis as unknown as { __zipEndMutationBatch: unknown }).__zipEndMutationBatch = function () {
    batching = false;
    if (pendingNotifications) {
      pendingNotifications = false;
      queueNotification();
    }
  };

  (globalThis as unknown as { MutationObserver: unknown }).MutationObserver = MutationObserver;
  (globalThis as unknown as { MutationRecord: unknown }).MutationRecord = MutationRecord;
  (globalThis as unknown as { __zipHasObservers: unknown }).__zipHasObservers = false;
})();
