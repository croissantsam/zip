  function encodeActionUrl(address: unknown, encoding: unknown): string {
    if (encodingKey(encoding) === 'utf-8') return String(address);
    // Percent-encoded UTF-8 bytes of the action URL decode to characters and
    // encode again in the submission encoding.
    var source = String(address).replace(/(?:%[89A-Fa-f][0-9A-Fa-f])+/g,
      function (sequence) {
        try {
          return decodeURIComponent(sequence);
        } catch (error) {
          return sequence;
        }
      });
    var text = usvString(source);
    var out = '';
    for (var index = 0; index < text.length; index++) {
      var code = text.codePointAt(index)!;
      if (code > 0xFFFF) index += 1;
      if (code < 0x80) {
        out += String.fromCharCode(code);
      } else {
        var bytes = charsetBytes(String.fromCodePoint(code), encoding);
        for (var at = 0; at < bytes.length; at++) {
          var byte = bytes[at]!;
          out += '%' + (byte < 16 ? '0' : '') + byte.toString(16).toUpperCase();
        }
      }
    }
    return out;
  }

  // The query goes before the fragment, and joins the query of the action.
  // A GET submission replaces the query of the action URL with the entry list,
  // even when the action URL already carries a query.
  function withQuery(address: string, query: string): string {
    var hash = address.indexOf('#');
    var fragment = hash < 0 ? '' : address.slice(hash);
    var base = hash < 0 ? address : address.slice(0, hash);
    var question = base.indexOf('?');
    if (question >= 0) base = base.slice(0, question);
    return base + '?' + query + fragment;
  }

  // The encoding a submission declares. A form with no attribute answers
  // `application/x-www-form-urlencoded`, which is also the default of the IDL
  // attribute, so the entry list below is always urlencoded.
  function enctypeOf(form: FormControlLike): string {
    var value = form.enctype;
    return typeof value === 'string' && value !== ''
      ? value : 'application/x-www-form-urlencoded';
  }

  // A submission the realm cannot perform alone reaches the host through this
  // hook. A host with no navigation refuses, and the realm keeps the fallbacks.
  function submitToHost(form: FormControlLike, data: FormDataLike, method: string, target: string, url: string, encoding: unknown): boolean {
    if (typeof globalThis.__zipFormSubmitRequest !== 'function') return false;
    return globalThis.__zipFormSubmitRequest(
      url, method, target, enctypeOf(form), queryOf(data, encoding)) === true;
  }

  function formNavigationWindow(target: string): unknown {
    if (target === '' || target === '_self' || target === '_top' ||
        target === '_parent' || target === '_blank') {
      return globalThis;
    }
    var document_ = globalThis.document;
    if (document_ === null || document_ === undefined ||
        typeof document_.querySelectorAll !== 'function') {
      return null;
    }
    var frames = document_.querySelectorAll('iframe,frame');
    for (var index = 0; index < frames.length; index++) {
      var frame = frames[index] as unknown as {
        getAttribute?: (name: string) => string | null;
        contentWindow?: unknown;
      };
      var name = typeof frame.getAttribute === 'function'
        ? frame.getAttribute('name') : null;
      if (name !== null && String(name) === target &&
          frame.contentWindow !== null && frame.contentWindow !== undefined) {
        return frame.contentWindow;
      }
    }
    return null;
  }

  // The referrer that a form submission sends, as the policy of the form's
  // document gives it.
  function submissionReferrer(form: FormControlLike, address: string): string {
    var document_ = form.ownerDocument;
    var page = '';
    if (document_ && typeof document_.URL === 'string' &&
        document_.URL !== '' && document_.URL !== 'about:blank' &&
        document_.URL !== 'about:srcdoc') {
      page = document_.URL;
    }
    if (page === '' && typeof globalThis.location === 'object' &&
        globalThis.location !== null &&
        typeof globalThis.location.href === 'string' &&
        globalThis.location.href !== 'about:blank' &&
        globalThis.location.href !== 'about:srcdoc') {
      page = globalThis.location.href;
    }
    var policy = '';
    if (typeof globalThis.__zipReferrerPolicyOf === 'function') {
      try { policy = String(globalThis.__zipReferrerPolicyOf(form) || ''); } catch (error) {}
    }
    if (page !== '' && typeof globalThis.__zipReferrerFor === 'function') {
      return String(globalThis.__zipReferrerFor(
        page, policy === '' ? 'strict-origin-when-cross-origin' : policy, address) || '');
    }
    return '';
  }

  // A submission whose target names no frame opens a new top-level window of
  // that name, as a browser does, with the referrer of the form's document.
  function openNamedTarget(form: FormControlLike, target: string, address: string): boolean {
    if (target === '' || target === '_self' || target === '_parent' ||
        target === '_top' || target === '_blank') {
      return false;
    }
    var topWindow = (globalThis.top || globalThis) as unknown as {
      __zipNavigateFrame?: (target: unknown, address: unknown) => unknown;
      __zipOpenFormTarget?: (target: unknown, address: unknown, referrer: unknown, policy: unknown) => unknown;
    };
    if (topWindow !== globalThis &&
        typeof topWindow.__zipNavigateFrame === 'function' &&
        topWindow.__zipNavigateFrame(target, address) === true) {
      return true;
    }
    if (typeof topWindow.__zipOpenFormTarget !== 'function') {
      return false;
    }
    var policy = '';
    if (typeof globalThis.__zipReferrerPolicyOf === 'function') {
      try { policy = String(globalThis.__zipReferrerPolicyOf(form) || ''); } catch (error) {}
    }
    var referrer = submissionReferrer(form, address);
    return topWindow.__zipOpenFormTarget(
      target, address, referrer, policy) !== null;
  }

