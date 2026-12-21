  function isHttpUrl(url: unknown): boolean {
    return /^https?:\/\//i.test(String(url));
  }

  function stripFragment(url: unknown): string {
    var at = String(url).indexOf('#');
    return at === -1 ? String(url) : String(url).slice(0, at);
  }

  function stripQuery(url: unknown): string {
    var text = stripFragment(url);
    var at = text.indexOf('?');
    return at === -1 ? text : text.slice(0, at);
  }

  function headerListValue(list: unknown[][], name: string): string | null {
    var values: unknown[] = [];
    for (var index = 0; index < list.length; index++) {
      if (String(list[index]![0]).toLowerCase() === name) {
        values.push(list[index]![1]);
      }
    }
    return values.length === 0 ? null : values.join(', ');
  }

  function varyNames(list: unknown[][]): string[] {
    var vary = headerListValue(list, 'vary');
    if (vary === null) {
      return [];
    }
    var names: string[] = [];
    var parts = vary.split(',');
    for (var index = 0; index < parts.length; index++) {
      var name = parts[index]!.trim().toLowerCase();
      if (name !== '') {
        names.push(name);
      }
    }
    return names;
  }

  // Reports whether one stored entry matches a query request.
  function entryMatches(entry: { request: SwRequestInfo; response: SwResponseInfo }, request: SwRequestInfo, options: { ignoreSearch?: boolean; ignoreMethod?: boolean; ignoreVary?: boolean }): boolean {
    if (options.ignoreMethod !== true &&
        entry.request.method !== request.method) {
      return false;
    }
    var left = stripFragment(entry.request.url);
    var right = stripFragment(request.url);
    if (options.ignoreSearch === true) {
      left = stripQuery(left);
      right = stripQuery(right);
    }
    if (left !== right) {
      return false;
    }
    if (options.ignoreVary !== true && entry.response.type !== 'opaque') {
      var names = varyNames(entry.response.headers);
      for (var index = 0; index < names.length; index++) {
        var name = names[index]!;
        if (name === '*') {
          return false;
        }
        var stored = headerListValue(entry.request.headers, name);
        var query = headerListValue(request.headers, name);
        if (stored !== query) {
          return false;
        }
      }
    }
    return true;
  }

  function entryRequestInfo(request: unknown): SwRequestInfo {
    var info = bridge.requestInfo(request);
    return {
      url: info.url,
      method: info.method,
      mode: info.mode,
      keepalive: info.keepalive === true,
      redirect: info.redirect,
      referrer: info.referrer,
      referrerPolicy: info.referrerPolicy,
      cache: info.cache,
      credentials: info.credentials,
      duplex: info.duplex,
      integrity: info.integrity,
      destination: info.destination,
      isReloadNavigation: info.isReloadNavigation === true,
      isHistoryNavigation: info.isHistoryNavigation === true,
      nullBody: info.nullBody === true,
      headers: info.headers.map(function (pair: unknown[]): unknown[] { return [pair[0], pair[1]]; })
    };
  }

  function entryResponseInfo(response: unknown, body: unknown): SwResponseInfo {
    var info = bridge.responseInfo(response);
    var headers: unknown[][] = [];
    for (var index = 0; index < info.headers.length; index++) {
      var name = String(info.headers[index]![0]).toLowerCase();
      if (name === 'set-cookie' || name === 'set-cookie2') {
        continue;
      }
      headers.push([info.headers[index]![0], info.headers[index]![1]]);
    }
    return {
      status: info.status,
      statusText: info.statusText,
      type: info.type,
      url: info.url,
      redirected: info.redirected === true,
      nullBody: info.nullBody === true,
      headers: headers,
      body: body
    };
  }

