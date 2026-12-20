  function EventTarget() {}

  EventTarget.prototype.addEventListener = addEventListener;
  EventTarget.prototype.removeEventListener = removeEventListener;
  EventTarget.prototype.dispatchEvent = dispatchEvent;
  Object.defineProperty(EventTarget.prototype, 'constructor', {
    value: EventTarget, writable: true, configurable: true
  });

  // A FileReader with the state constants of the interface and the basic
  // Blob read methods.
  function FileReader() {
    if (!(this instanceof FileReader)) {
      throw new TypeError("Failed to construct 'FileReader': constructor requires 'new'.");
    }
    this.readyState = 0;
    this.result = null;
    this.error = null;
    this.onload = null;
    this.onerror = null;
    this.onloadend = null;
  }
  FileReader.prototype = Object.create(EventTarget.prototype);
  Object.defineProperty(FileReader.prototype, 'constructor', {
    value: FileReader, writable: true, configurable: true
  });
  FileReader.EMPTY = 0;
  FileReader.LOADING = 1;
  FileReader.DONE = 2;
  FileReader.prototype.EMPTY = 0;
  FileReader.prototype.LOADING = 1;
  FileReader.prototype.DONE = 2;
  function fileReaderBytes(value): Uint8Array {
    if (value && typeof globalThis.Blob === 'function' &&
        typeof (globalThis.Blob as unknown as { __bytes?: unknown }).__bytes === 'function') {
      try {
        return (globalThis.Blob as unknown as { __bytes: (value: unknown) => Uint8Array }).__bytes(value);
      } catch (error) {}
    }
    if (typeof ArrayBuffer !== 'undefined' && value instanceof ArrayBuffer) {
      return new Uint8Array(value);
    }
    if (ArrayBuffer.isView(value)) {
      return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    }
    return new Uint8Array(0);
  }
  function fileReaderFinish(reader, result) {
    reader.result = result;
    reader.readyState = FileReader.DONE;
    var event = { type: 'load', target: reader, currentTarget: reader };
    if (typeof reader.onload === 'function') {
      reader.onload(event);
    }
    if (typeof reader.onloadend === 'function') {
      reader.onloadend({ type: 'loadend', target: reader, currentTarget: reader });
    }
  }
  FileReader.prototype.readAsText = function readAsText(blob, label) {
    var bytes = fileReaderBytes(blob);
    var text;
    if (typeof globalThis.TextDecoder === 'function') {
      text = new globalThis.TextDecoder('utf-8').decode(bytes);
    } else {
      text = '';
      for (var index = 0; index < bytes.length; index++) {
        text += String.fromCharCode(bytes[index]);
      }
    }
    fileReaderFinish(this, text);
  };
  FileReader.prototype.readAsArrayBuffer = function readAsArrayBuffer(blob) {
    var bytes = fileReaderBytes(blob);
    fileReaderFinish(this, bytes.buffer.slice(bytes.byteOffset,
                                               bytes.byteOffset + bytes.byteLength));
  };
  FileReader.prototype.readAsBinaryString = function readAsBinaryString(blob) {
    var bytes = fileReaderBytes(blob);
    var text = '';
    for (var index = 0; index < bytes.length; index++) {
      text += String.fromCharCode(bytes[index]);
    }
    fileReaderFinish(this, text);
  };
  FileReader.prototype.readAsDataURL = function readAsDataURL(blob) {
    var bytes = fileReaderBytes(blob);
    var binary = '';
    for (var index = 0; index < bytes.length; index++) {
      binary += String.fromCharCode(bytes[index]);
    }
    var type = blob && typeof blob.type === 'string' ? blob.type : '';
    fileReaderFinish(this, 'data:' + type + ';base64,' + globalThis.btoa(binary));
  };
  FileReader.prototype.abort = function abort() {
    this.readyState = FileReader.DONE;
    this.result = null;
  };
  (globalThis as unknown as { FileReader: unknown }).FileReader = FileReader;

