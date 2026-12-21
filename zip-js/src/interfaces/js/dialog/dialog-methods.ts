  define(Element.prototype, 'show', function show() {
    if (!isDialog(this)) throw new TypeError('Illegal invocation');
    showDialog(this, false);
  });
  define(Element.prototype, 'showModal', function showModal(options: unknown) {
    if (!isDialog(this)) throw new TypeError('Illegal invocation');
    var source = options !== null && typeof options === 'object' ? (options as { source?: unknown }).source : undefined;
    showDialog(this, true, source === undefined ? null : source);
  });
  define(Element.prototype, 'close', function close(result: unknown) {
    if (!isDialog(this)) throw new TypeError('Illegal invocation');
    closeDialog(this, result, arguments.length > 0 && result !== undefined);
  });
  define(Element.prototype, 'requestClose', function requestClose(result: unknown) {
    if (!isDialog(this)) throw new TypeError('Illegal invocation');
    requestDialogClose(this, result, arguments.length > 0 && result !== undefined, false);
  });

  getter(Element.prototype, 'popover', function () {
    if (this === null || typeof this !== 'object' || this.nodeType !== 1) return undefined;
    var value = plainGet(this, 'popover');
    if (value === null) return null;
    var lowered = asciiLower(String(value));
    return lowered === '' || lowered === 'auto' ? 'auto' : 'manual';
  });
  setter(Element.prototype, 'popover', function (value) {
    if (this === null || typeof this !== 'object' || this.nodeType !== 1) return;
    if (value === null || value === undefined) {
      this.removeAttribute('popover');
      return;
    }
    var lowered = asciiLower(String(value));
    if (lowered === 'auto') this.setAttribute('popover', 'auto');
    else if (lowered === 'manual') this.setAttribute('popover', 'manual');
    else this.setAttribute('popover', String(value));
  });
  define(Element.prototype, 'showPopover', function showPopover() {
    showPopoverFor(this);
  });
  define(Element.prototype, 'hidePopover', function hidePopover() {
    if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
      throw new TypeError('Illegal invocation');
    }
    hidePopoverFor(this);
  });
  define(Element.prototype, 'togglePopover', function togglePopover(force: unknown) {
    if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
      throw new TypeError('Illegal invocation');
    }
    if (force === true) showPopoverFor(this);
    else if (force === false) hidePopoverFor(this);
    else if (POPOVER_OPEN.has(this)) hidePopoverFor(this);
    else showPopoverFor(this);
  });

