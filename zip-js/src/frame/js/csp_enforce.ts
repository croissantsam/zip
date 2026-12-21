  function sourceListSubsumes(listA: string[], listB: string[], directive: string): boolean {
    var onlyNoneA = listA.length === 1 && listA[0]!.toLowerCase() === "'none'";
    var onlyNoneB = listB.length === 1 && listB[0]!.toLowerCase() === "'none'";
    if (onlyNoneB) return true;
    if (onlyNoneA) return false;
    var containsNonceA = false;
    var containsHashA = false;
    var containsStrictA = false;
    var containsUnsafeInlineA = false;
    var containsNonceB = false;
    var containsHashB = false;
    var containsStrictB = false;
    var containsUnsafeInlineB = false;
    var index;
    for (index = 0; index < listA.length; index++) {
      var lowerA = listA[index]!.toLowerCase();
      if (isNonceToken(lowerA)) containsNonceA = true;
      if (isHashToken(lowerA)) containsHashA = true;
      if (lowerA === "'strict-dynamic'") containsStrictA = true;
      if (lowerA === "'unsafe-inline'") containsUnsafeInlineA = true;
    }
    for (index = 0; index < listB.length; index++) {
      var lowerB = listB[index]!.toLowerCase();
      if (isNonceToken(lowerB)) containsNonceB = true;
      if (isHashToken(lowerB)) containsHashB = true;
      if (lowerB === "'strict-dynamic'") containsStrictB = true;
      if (lowerB === "'unsafe-inline'") containsUnsafeInlineB = true;
    }
    var scriptLike = directive === 'script-src' ||
      directive === 'script-src-elem' || directive === 'script-src-attr';
    var styleLike = directive === 'style-src' ||
      directive === 'style-src-elem' || directive === 'style-src-attr';
    var scriptOrStyle = scriptLike || styleLike;
    if (scriptOrStyle) {
      if (scriptLike && containsStrictB && !containsStrictA) return false;
      var allowsAllInlineA = containsUnsafeInlineA && !containsNonceA && !containsHashA &&
        !(scriptLike && containsStrictA);
      var allowsAllInlineB = containsUnsafeInlineB && !containsNonceB && !containsHashB &&
        !(scriptLike && containsStrictB);
      if (allowsAllInlineB && !allowsAllInlineA) return false;
    }
    var bIndex;
    for (bIndex = 0; bIndex < listB.length; bIndex++) {
      var expressionB = listB[bIndex]!;
      var lowerExpressionB = expressionB.toLowerCase();
      if (scriptOrStyle && containsHashB && containsUnsafeInlineB) {
        // Unsafe-inline is ineffective and already removed from the effective list.
      }
      var found = false;
      for (var aIndex = 0; aIndex < listA.length; aIndex++) {
        if (sourceExpressionSubsumes(listA[aIndex]!, expressionB)) {
          found = true;
          break;
        }
      }
      if (!found) return false;
    }
    return true;
  }

  var STANDARD_SOURCE_DIRECTIVES: string[] = [
    'script-src', 'script-src-elem', 'script-src-attr',
    'style-src', 'style-src-elem', 'style-src-attr',
    'img-src', 'font-src', 'connect-src', 'media-src', 'object-src',
    'frame-src', 'child-src', 'worker-src', 'manifest-src', 'prefetch-src',
    'base-uri', 'form-action', 'frame-ancestors', 'navigate-to'
  ];
  var DEFAULT_FALLBACK_DIRECTIVES: string[] = [
    'script-src', 'script-src-elem', 'script-src-attr',
    'style-src', 'style-src-elem', 'style-src-attr',
    'img-src', 'font-src', 'connect-src', 'media-src', 'object-src',
    'frame-src', 'child-src', 'worker-src', 'manifest-src', 'prefetch-src'
  ];
  var KNOWN_SOURCE_DIRECTIVE_SET: Record<string, boolean> = {};
  for (var knownIndex = 0; knownIndex < STANDARD_SOURCE_DIRECTIVES.length; knownIndex++) {
    KNOWN_SOURCE_DIRECTIVE_SET[STANDARD_SOURCE_DIRECTIVES[knownIndex]!] = true;
  }
  function effectiveDirectiveValue(policy: CspPolicy, name: string): string[] | null {
    if (hasOwn(policy.dirs, name)) return policy.dirs[name]!;
    var fallback = null;
    if (name === 'script-src-elem' || name === 'script-src-attr') {
      if (hasOwn(policy.dirs, 'script-src')) return policy.dirs['script-src']!;
      fallback = 'default-src';
    } else if (name === 'style-src-elem' || name === 'style-src-attr') {
      if (hasOwn(policy.dirs, 'style-src')) return policy.dirs['style-src']!;
      fallback = 'default-src';
    } else if (name === 'frame-src') {
      if (hasOwn(policy.dirs, 'child-src')) return policy.dirs['child-src']!;
      fallback = 'default-src';
    } else if (name === 'worker-src') {
      if (hasOwn(policy.dirs, 'child-src')) return policy.dirs['child-src']!;
      if (hasOwn(policy.dirs, 'script-src')) return policy.dirs['script-src']!;
      fallback = 'default-src';
    } else if (name === 'child-src' || name === 'connect-src' || name === 'font-src' ||
               name === 'img-src' || name === 'manifest-src' || name === 'media-src' ||
               name === 'object-src' || name === 'script-src' || name === 'style-src' ||
               name === 'prefetch-src') {
      fallback = 'default-src';
    }
    if (fallback !== null && hasOwn(policy.dirs, fallback)) return policy.dirs[fallback]!;
    return null;
  }
  function parseTrustedTypesDirective(value: string[]): { wildcard: boolean; names: string[]; allowDuplicates: boolean } {
    var names: string[] = [];
    var wildcard = false;
    var allowDuplicates = false;
    for (var index = 0; index < value.length; index++) {
      var token = String(value[index]);
      var lower = token.toLowerCase();
      if (lower === "'allow-duplicates'") {
        allowDuplicates = true;
        continue;
      }
      if (lower === "'none'") continue;
      if (token === '*') {
        wildcard = true;
        continue;
      }
      if (names.indexOf(token) < 0) names.push(token);
    }
    if (wildcard) return { wildcard: true, names: [], allowDuplicates: allowDuplicates };
    return { wildcard: false, names: names, allowDuplicates: allowDuplicates };
  }
  function intersectTrustedTypesDomain(a: TrustedTypesDomain, b: TrustedTypesDomain): TrustedTypesDomain {
    if (a.wildcard) return { wildcard: b.wildcard, names: b.names.slice() };
    if (b.wildcard) return { wildcard: false, names: a.names.slice() };
    var names: string[] = [];
    for (var index = 0; index < a.names.length; index++) {
      if (b.names.indexOf(a.names[index]!) >= 0) names.push(a.names[index]!);
    }
    return { wildcard: false, names: names };
  }
  function policySubsumesResponse(requiredText: unknown, responseTexts: unknown[], origin: string | undefined): boolean {
    var requiredPolicy = parsePolicyText(requiredText);
    var responsePolicies: CspPolicy[] = [];
    for (var policyIndex = 0; policyIndex < responseTexts.length; policyIndex++) {
      if (typeof responseTexts[policyIndex] === 'string' && responseTexts[policyIndex] !== '') {
        responsePolicies.push(parsePolicyText(responseTexts[policyIndex]));
      }
    }
    if (hasOwn(requiredPolicy.dirs, 'require-trusted-types-for')) {
      var requiredValue = requiredPolicy.dirs['require-trusted-types-for']!.map(function (token: string) {
        return token.toLowerCase();
      }).join(' ');
      var foundTrustedTypesFor = false;
      for (var rttIndex = 0; rttIndex < responsePolicies.length; rttIndex++) {
        var responsePolicy = responsePolicies[rttIndex]!;
        if (!hasOwn(responsePolicy.dirs, 'require-trusted-types-for')) continue;
        var value = responsePolicy.dirs['require-trusted-types-for']!.map(function (token: string) {
          return token.toLowerCase();
        }).join(' ');
        if (value === requiredValue) {
          foundTrustedTypesFor = true;
          break;
        }
      }
      if (!foundTrustedTypesFor) return false;
    }
    if (hasOwn(requiredPolicy.dirs, 'trusted-types')) {
      var requiredTrusted = parseTrustedTypesDirective(requiredPolicy.dirs['trusted-types']!);
      var intersected: TrustedTypesDomain | null = null;
      var allAllowDuplicates = true;
      var foundTrusted = false;
      for (var ttIndex = 0; ttIndex < responsePolicies.length; ttIndex++) {
        var ttPolicy = responsePolicies[ttIndex]!;
        if (!hasOwn(ttPolicy.dirs, 'trusted-types')) continue;
        foundTrusted = true;
        var parsed = parseTrustedTypesDirective(ttPolicy.dirs['trusted-types']!);
        if (!parsed.allowDuplicates) allAllowDuplicates = false;
        if (intersected === null) {
          intersected = { wildcard: parsed.wildcard, names: parsed.names.slice() };
        } else {
          intersected = intersectTrustedTypesDomain(intersected, parsed);
        }
      }
      if (!foundTrusted || intersected === null) return false;
      var requiredEmpty = !requiredTrusted.wildcard && requiredTrusted.names.length === 0;
      var returnedEmpty = !intersected.wildcard && intersected.names.length === 0;
      var requiredDup = requiredEmpty ? false : requiredTrusted.allowDuplicates;
      var returnedDup = returnedEmpty ? false : allAllowDuplicates;
      if (requiredDup !== returnedDup) return false;
      if (requiredTrusted.wildcard !== intersected.wildcard) return false;
      if (!requiredTrusted.wildcard) {
        if (requiredTrusted.names.length !== intersected.names.length) return false;
        for (var nameIndex = 0; nameIndex < requiredTrusted.names.length; nameIndex++) {
          if (intersected.names.indexOf(requiredTrusted.names[nameIndex]!) < 0) return false;
        }
      }
    }
    var checkNames: string[] = [];
    var checkSeen: Record<string, boolean> = {};
    var addCheckName = function (directiveName: string) {
      if (checkSeen[directiveName]) return;
      checkSeen[directiveName] = true;
      checkNames.push(directiveName);
    };
    for (var requiredName in requiredPolicy.dirs) {
      if (!hasOwn(requiredPolicy.dirs, requiredName)) continue;
      if (requiredName === 'default-src' || requiredName === 'report-uri' ||
          requiredName === 'report-to' || requiredName === 'plugin-types' ||
          requiredName === 'require-trusted-types-for' || requiredName === 'trusted-types') {
        continue;
      }
      if (KNOWN_SOURCE_DIRECTIVE_SET[requiredName] === true) addCheckName(requiredName);
    }
    if (hasOwn(requiredPolicy.dirs, 'default-src')) {
      for (var fallbackIndex = 0; fallbackIndex < DEFAULT_FALLBACK_DIRECTIVES.length; fallbackIndex++) {
        addCheckName(DEFAULT_FALLBACK_DIRECTIVES[fallbackIndex]!);
      }
    }
    for (var directiveIndex = 0; directiveIndex < checkNames.length; directiveIndex++) {
      var directiveName = checkNames[directiveIndex]!;
      var requiredRaw = effectiveDirectiveValue(requiredPolicy, directiveName);
      if (requiredRaw === null) continue;
      var effectiveA = effectiveSourceList(requiredRaw, directiveName, origin);
      var responseLists: string[][] = [];
      for (var responseIndex = 0; responseIndex < responsePolicies.length; responseIndex++) {
        var raw = effectiveDirectiveValue(responsePolicies[responseIndex]!, directiveName);
        if (raw === null) continue;
        responseLists.push(effectiveSourceList(raw, directiveName, origin));
      }
      if (responseLists.length === 0) return false;
      var effectiveB = responseLists[0]!;
      for (var listIndex = 1; listIndex < responseLists.length; listIndex++) {
        effectiveB = sourceListIntersection(effectiveB, responseLists[listIndex]!, directiveName, origin);
      }
      if (!sourceListSubsumes(effectiveA, effectiveB, directiveName)) return false;
    }
    return true;
  }
  function responseAllowsBlanketCsp(url: unknown, allowHeader: unknown): boolean {
    if (/^(blob:|data:|about:)/i.test((url as string) || '')) return true;
    if (typeof allowHeader !== 'string') return false;
    var value = allowHeader.trim();
    if (value === '*') return true;
    var parentOrigin = '';
    try {
      parentOrigin = (globalThis.location && globalThis.location.origin) as string;
    } catch (error) {}
    return value !== '' && parentOrigin !== '' && value === parentOrigin;
  }
  function requiredCspEnforced(requiredText: unknown, responseTexts: unknown[], origin: string | undefined, finalUrl: unknown, allowHeader: unknown): { allowed: boolean; applyRequired: boolean } {
    if (!requiredText) return { allowed: true, applyRequired: false };
    if (responseAllowsBlanketCsp(finalUrl, allowHeader)) {
      return { allowed: true, applyRequired: true };
    }
    if (policySubsumesResponse(requiredText, responseTexts, origin)) {
      return { allowed: true, applyRequired: false };
    }
    return { allowed: false, applyRequired: false };
  }

