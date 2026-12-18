  // Cloning a host whose shadow root is clonable gives the copy a shadow root
  // with a deep copy of the tree, as `clone a node` of the standard says.
  function cloneShadows(original, copy) {
    var record = hostRecord(original);
    if (record !== undefined && record.clonable === true && hostRecord(copy) === undefined) {
      var root = copy.attachShadow({
        mode: record.mode,
        clonable: true,
        delegatesFocus: record.delegatesFocus === true,
        serializable: record.serializable === true,
        slotAssignment: record.slotAssignment === 'manual' ? 'manual' : 'named'
      });
      var children = record.root.childNodes;
      for (var index = 0; index < children.length; index++) {
        root.appendChild(children[index].cloneNode(true));
      }
    }
    if (original === null || typeof original !== 'object' ||
        copy === null || typeof copy !== 'object') {
      return;
    }
    if (original.nodeType === 1 && original.localName === 'template' &&
        original.namespaceURI === 'http://www.w3.org/1999/xhtml') {
      if (original.content && copy.content) {
        cloneShadows(original.content, copy.content);
      }
      return;
    }
    var originalChildren = original.childNodes;
    var copyChildren = copy.childNodes;
    if (originalChildren === undefined || copyChildren === undefined) {
      return;
    }
    var count = Math.min(originalChildren.length, copyChildren.length);
    for (var child = 0; child < count; child++) {
      cloneShadows(originalChildren[child], copyChildren[child]);
    }
  }

  globalThis.__zipCloneShadow = function (original, copy) {
    cloneShadows(original, copy);
  };

