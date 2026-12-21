  // Cloning a host whose shadow root is clonable gives the copy a shadow root
  // with a deep copy of the tree, as `clone a node` of the standard says.
  function cloneShadows(original: unknown, copy: unknown): void {
    var record = hostRecord(original);
    var copyEl = copy as ShadowElement;
    if (record !== undefined && record.clonable === true && hostRecord(copy) === undefined) {
      var root = copyEl.attachShadow({
        mode: record.mode,
        clonable: true,
        delegatesFocus: record.delegatesFocus === true,
        serializable: record.serializable === true,
        slotAssignment: record.slotAssignment === 'manual' ? 'manual' : 'named'
      });
      var children = record.root!.childNodes;
      for (var index = 0; index < children.length; index++) {
        root.appendChild(children[index]!.cloneNode(true));
      }
    }
    if (original === null || typeof original !== 'object' ||
        copy === null || typeof copy !== 'object') {
      return;
    }
    var originalEl = original as ShadowElement;
    if (originalEl.nodeType === 1 && originalEl.localName === 'template' &&
        originalEl.namespaceURI === 'http://www.w3.org/1999/xhtml') {
      if (originalEl.content && copyEl.content) {
        cloneShadows(originalEl.content, copyEl.content);
      }
      return;
    }
    var originalChildren = originalEl.childNodes;
    var copyChildren = copyEl.childNodes;
    if (originalChildren === undefined || copyChildren === undefined) {
      return;
    }
    var count = Math.min(originalChildren.length, copyChildren.length);
    for (var child = 0; child < count; child++) {
      cloneShadows(originalChildren[child], copyChildren[child]);
    }
  }

  (globalThis as unknown as { __zipCloneShadow: unknown }).__zipCloneShadow = function (original: unknown, copy: unknown) {
    cloneShadows(original, copy);
  };

