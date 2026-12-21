  function queryOf(data: FormDataLike, encoding: unknown): string {
    var parts: string[] = [];
    var list = data.entries();
    for (var step = list.next(); step.done !== true; step = list.next()) {
      parts.push(encodeComponent(step.value[0], encoding) + '=' +
        encodeComponent(entryText(step.value[1]), encoding));
    }
    return parts.join('&');
  }

  function normalizeEntryText(value: unknown): string {
    if (value !== null && typeof value === 'object' &&
        typeof (value as { name?: unknown }).name === 'string' && typeof (value as { size?: unknown }).size === 'number') {
      return normalizeLineEndings(String((value as { name?: unknown }).name));
    }
    return normalizeLineEndings(String(value));
  }

  function escapeMultipartName(text: unknown, normalize: boolean): string {
    var value = normalize ? normalizeLineEndings(String(text)) : String(text);
    return value.replace(/\r/g, '%0D').replace(/\n/g, '%0A').replace(/"/g, '%22');
  }

  function multipartBody(data: FormDataLike, encoding: unknown): { contentType: string; body: string } {
    var boundary = '----ZipFormBoundary7MA4YWxkTrZu0gW';
    var bytes: number[] = [];
    function pushText(text: unknown): void {
      var encoded = charsetBytes(String(text), encoding);
      for (var at = 0; at < encoded.length; at++) bytes.push(encoded[at]!);
    }
    var list = data.entries();
    for (var step = list.next(); step.done !== true; step = list.next()) {
      var name = step.value[0];
      var value = step.value[1];
      pushText('--' + boundary + '\r\n');
      if (typeof Blob === 'function' && value instanceof Blob) {
        var isFile = typeof File !== 'undefined' && value instanceof File;
        var filename = isFile
          ? String((value as unknown as { name?: unknown }).name === undefined || (value as unknown as { name?: unknown }).name === null ? '' : (value as unknown as { name?: unknown }).name)
          : 'blob';
        var type = typeof value.type === 'string' && value.type !== ''
          ? value.type : 'application/octet-stream';
        pushText('Content-Disposition: form-data; name="' +
          escapeMultipartName(name, true) + '"; filename="' +
          escapeMultipartName(filename, false) + '"\r\nContent-Type: ' + type + '\r\n\r\n');
        if (typeof (Blob as unknown as { __bytes?: (blob: unknown) => ArrayLike<unknown> }).__bytes === 'function') {
          var fileBytes = (Blob as unknown as { __bytes: (blob: unknown) => ArrayLike<unknown> }).__bytes(value);
          for (var at = 0; at < fileBytes.length; at++) bytes.push(Number(fileBytes[at]) & 0xFF);
        }
        pushText('\r\n');
      } else {
        pushText('Content-Disposition: form-data; name="' +
          escapeMultipartName(name, true) + '"\r\n\r\n');
        pushText(normalizeLineEndings(String(value)));
        pushText('\r\n');
      }
    }
    pushText('--' + boundary + '--\r\n');
    return {
      contentType: 'multipart/form-data; boundary=' + boundary,
      body: binaryString(bytes)
    };
  }

  function submissionPayload(form: FormControlLike, data: FormDataLike, encoding: unknown): { contentType: string; body: string } {
    var enctype = String(enctypeOf(form)).toLowerCase();
    if (enctype === 'multipart/form-data') return multipartBody(data, encoding);
    if (enctype === 'text/plain') {
      var lines: string[] = [];
      var list = data.entries();
      for (var step = list.next(); step.done !== true; step = list.next()) {
        var name = normalizeEntryText(step.value[0]);
        var value = normalizeEntryText(entryText(step.value[1]));
        lines.push(name + '=' + value);
      }
      var text = lines.length === 0 ? '' : lines.join('\r\n') + '\r\n';
      return { contentType: 'text/plain', body: binaryString(charsetBytes(text, encoding)) };
    }
    return {
      contentType: 'application/x-www-form-urlencoded',
      body: queryOf(data, encoding)
    };
  }

