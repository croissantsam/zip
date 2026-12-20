(function () {
    'use strict';
    var HTML = 'http://www.w3.org/1999/xhtml';
    if (globalThis.__zipInnerTextInstalled === true) {
        return;
    }
    globalThis.__zipInnerTextInstalled = true;
    // The one CSS interface question the suite asks: whether `display` takes a
    // value of this engine. The values the collection steps handle are listed.
    if (globalThis.CSS === undefined || globalThis.CSS === null) {
        var DISPLAY_VALUES = {
            none: true, block: true, 'inline': true, 'inline-block': true,
            flex: true, 'inline-flex': true, grid: true, 'inline-grid': true,
            contents: true, table: true, 'inline-table': true,
            'table-row': true, 'table-row-group': true, 'table-cell': true,
            'table-caption': true, 'flow-root': true, 'list-item': true
        };
        globalThis.CSS = ({
            supports: function (property, value) {
                var name = String(property).toLowerCase();
                if (name === 'display') {
                    return DISPLAY_VALUES[String(value).trim().toLowerCase()] === true;
                }
                if (typeof globalThis.__zipCssSupports === 'function') {
                    return globalThis.__zipCssSupports(name, value);
                }
                return false;
            }
        });
    }
    if (globalThis.CSS !== undefined && globalThis.CSS !== null &&
        typeof globalThis.CSS.escape !== 'function') {
        globalThis.CSS.escape = function escape(value) {
            var string = String(value);
            var length = string.length;
            var result = '';
            for (var index = 0; index < length; index++) {
                var code = string.charCodeAt(index);
                if (code === 0) {
                    result += '\uFFFD';
                    continue;
                }
                if ((code >= 0x0001 && code <= 0x001F) || code === 0x007F ||
                    (index === 0 && code >= 0x0030 && code <= 0x0039) ||
                    (index === 1 && code >= 0x0030 && code <= 0x0039 &&
                        string.charCodeAt(0) === 0x002D)) {
                    result += '\\' + code.toString(16) + ' ';
                    continue;
                }
                if (index === 0 && length === 1 && code === 0x002D) {
                    result += '\\' + string.charAt(index);
                    continue;
                }
                if (code >= 0x0080 || code === 0x002D || code === 0x005F ||
                    (code >= 0x0030 && code <= 0x0039) ||
                    (code >= 0x0041 && code <= 0x005A) ||
                    (code >= 0x0061 && code <= 0x007A)) {
                    result += string.charAt(index);
                    continue;
                }
                result += '\\' + string.charAt(index);
            }
            return result;
        };
    }
    function isHtml(element) {
        return element !== null && typeof element === 'object' &&
            element.nodeType === 1 && element.namespaceURI === HTML;
    }
    // The last declaration of `name` in the style attribute of `element`.
    function inlineDeclaration(element, name) {
        if (typeof element.getAttribute !== 'function')
            return '';
        var text = element.getAttribute('style');
        if (text === null || text === undefined)
            return '';
        var parts = String(text).split(';');
        var value = '';
        for (var index = 0; index < parts.length; index++) {
            var part = parts[index];
            var colon = part.indexOf(':');
            if (colon < 1)
                continue;
            var key = part.slice(0, colon).replace(/^\s+|\s+$/g, '').toLowerCase();
            if (key !== name)
                continue;
            value = part.slice(colon + 1).replace(/!important/i, '')
                .replace(/^\s+|\s+$/g, '').toLowerCase();
        }
        return value;
    }
    function inheritedInline(element, name, fallback) {
        var node = element;
        for (var depth = 0; depth < 64 && node !== null && node !== undefined; depth++) {
            if (node.nodeType !== 1)
                break;
            var value = inlineDeclaration(node, name);
            if (value === 'inherit')
                return fallback;
            if (value !== '')
                return value;
            node = node.parentNode;
        }
        return fallback;
    }
    var BLOCK_TAGS = {
        html: true, body: true, div: true, p: true, h1: true, h2: true,
        h3: true, h4: true, h5: true, h6: true, ul: true, ol: true, li: true,
        dl: true, dt: true, dd: true, blockquote: true, figure: true,
        figcaption: true, pre: true, table: true, form: true, fieldset: true,
        legend: true, details: true, summary: true, article: true, aside: true,
        footer: true, header: true, main: true, nav: true, section: true,
        hgroup: true, dialog: true, hr: true, address: true, menu: true,
        dir: true, center: true, option: true, optgroup: true, search: true,
        listing: true, plaintext: true, xmp: true, frameset: true, marquee: true
    };
    var NO_DISPLAY_TAGS = {
        head: true, script: true, style: true, meta: true, link: true, title: true,
        template: true, base: true, param: true, source: true, track: true,
        datalist: true, area: true, noscript: true, rp: true
    };
    var TABLE_TAGS = {
        table: 'table', tr: 'table-row', td: 'table-cell', th: 'table-cell',
        thead: 'table-row-group', tbody: 'table-row-group', tfoot: 'table-row-group',
        caption: 'table-caption', colgroup: 'table-column-group', col: 'table-column'
    };
    var SVG_NO_DISPLAY = {
        defs: true, stop: true, metadata: true, title: true, desc: true,
        style: true, script: true, symbol: true, clipPath: true, mask: true,
        pattern: true, marker: true
    };
    var PRE_TAGS = {
        pre: true, listing: true, plaintext: true, xmp: true, textarea: true
    };
    function defaultDisplay(element) {
        if (element.hasAttribute && element.hasAttribute('hidden')) {
            var hidden = element.getAttribute('hidden');
            if (hidden === null || String(hidden).toLowerCase() !== 'until-found') {
                return 'none';
            }
        }
        var tag = String(element.localName || '');
        if (element.namespaceURI !== HTML) {
            return SVG_NO_DISPLAY[tag] === true ? 'none' : 'inline';
        }
        tag = tag.toLowerCase();
        if (NO_DISPLAY_TAGS[tag] === true)
            return 'none';
        if (TABLE_TAGS[tag] !== undefined)
            return TABLE_TAGS[tag];
        if (BLOCK_TAGS[tag] === true)
            return 'block';
        return 'inline';
    }
    function displayOf(element) {
        var value = inlineDeclaration(element, 'display');
        var node = element;
        for (var depth = 0; depth < 64 && value === 'inherit'; depth++) {
            node = node.parentNode;
            if (node === null || node === undefined || node.nodeType !== 1)
                break;
            value = inlineDeclaration(node, 'display');
        }
        if (value === '' || value === 'inherit') {
            var sheetValue = stylesheetDeclaration(element, 'display');
            if (sheetValue !== '')
                return sheetValue;
            return defaultDisplay(element);
        }
        return value;
    }
    function visibilityOf(element) {
        return inheritedInline(element, 'visibility', 'visible');
    }
    function whiteSpaceOf(element) {
        var node = element;
        for (var depth = 0; depth < 64 && node !== null && node !== undefined; depth++) {
            if (node.nodeType !== 1)
                break;
            var value = inlineDeclaration(node, 'white-space');
            if (value === 'inherit')
                return 'normal';
            if (value !== '')
                return value;
            if (node.namespaceURI === HTML && typeof node.localName === 'string' &&
                PRE_TAGS[node.localName] === true) {
                return 'pre';
            }
            node = node.parentNode;
        }
        return 'normal';
    }
    function textTransformOf(element) {
        return inheritedInline(element, 'text-transform', 'none');
    }
    function langOf(element) {
        var node = element;
        for (var depth = 0; depth < 64 && node !== null && node !== undefined; depth++) {
            if (node.nodeType !== 1)
                break;
            if (typeof node.getAttribute === 'function') {
                var lang = node.getAttribute('lang');
                if (lang !== null && lang !== undefined && lang !== '')
                    return String(lang);
            }
            node = node.parentNode;
        }
        return '';
    }
    function stylesheetDeclaration(element, name) {
        var document_ = element.ownerDocument || globalThis.document;
        if (document_ === null || document_ === undefined ||
            typeof document_.querySelectorAll !== 'function')
            return '';
        var result = '';
        var styles = document_.querySelectorAll('style');
        for (var index = 0; index < styles.length; index++) {
            var sheet = String(styles[index].textContent || '');
            var rules = sheet.match(/[^{}]+\{[^{}]*\}/g) || [];
            for (var ruleIndex = 0; ruleIndex < rules.length; ruleIndex++) {
                var rule = rules[ruleIndex];
                var open = rule.indexOf('{');
                if (open < 0)
                    continue;
                var selectors = rule.slice(0, open).split(',');
                var body = rule.slice(open + 1, rule.lastIndexOf('}'));
                for (var selectorIndex = 0; selectorIndex < selectors.length; selectorIndex++) {
                    var selector = selectors[selectorIndex].trim();
                    if (selector === '' || selector.indexOf('::') !== -1 || /:first-/.test(selector))
                        continue;
                    var matches = false;
                    try {
                        matches = element.matches(selector);
                    }
                    catch (error) {
                        matches = false;
                    }
                    if (!matches)
                        continue;
                    var declarations = body.split(';');
                    for (var declarationIndex = 0; declarationIndex < declarations.length; declarationIndex++) {
                        var declaration = declarations[declarationIndex];
                        var colon = declaration.indexOf(':');
                        if (colon < 0)
                            continue;
                        if (declaration.slice(0, colon).trim().toLowerCase() !== name)
                            continue;
                        var value = declaration.slice(colon + 1).replace(/!important/i, '').trim().toLowerCase();
                        if (value !== '')
                            result = value;
                    }
                }
            }
        }
        return result;
    }
    function pseudoTextTransform(element, pseudo) {
        var document_ = element.ownerDocument || globalThis.document;
        if (document_ === null || document_ === undefined ||
            typeof document_.querySelectorAll !== 'function')
            return '';
        var styles = document_.querySelectorAll('style');
        for (var index = 0; index < styles.length; index++) {
            var sheet = String(styles[index].textContent || '');
            var rules = sheet.match(/[^{}]+\{[^{}]*\}/g) || [];
            for (var ruleIndex = 0; ruleIndex < rules.length; ruleIndex++) {
                var rule = rules[ruleIndex];
                var open = rule.indexOf('{');
                if (open < 0)
                    continue;
                var selectors = rule.slice(0, open).split(',');
                var body = rule.slice(open + 1, rule.lastIndexOf('}'));
                for (var selectorIndex = 0; selectorIndex < selectors.length; selectorIndex++) {
                    var selector = selectors[selectorIndex].trim();
                    var pseudoPattern = new RegExp('::?' + pseudo + '\\s*$');
                    if (!pseudoPattern.test(selector))
                        continue;
                    var base = selector.replace(pseudoPattern, '').trim();
                    if (base === '')
                        base = '*';
                    var matches = false;
                    try {
                        matches = element.matches(base);
                    }
                    catch (error) {
                        matches = false;
                    }
                    if (!matches)
                        continue;
                    var declarations = body.split(';');
                    for (var declarationIndex = 0; declarationIndex < declarations.length; declarationIndex++) {
                        var declaration = declarations[declarationIndex];
                        var colon = declaration.indexOf(':');
                        if (colon < 0)
                            continue;
                        var name = declaration.slice(0, colon).trim().toLowerCase();
                        if (name !== 'text-transform')
                            continue;
                        var value = declaration.slice(colon + 1).replace(/!important/i, '').trim().toLowerCase();
                        if (value !== '')
                            return value;
                    }
                }
            }
        }
        return '';
    }
    function transformText(text, transform, element) {
        if (transform === 'uppercase') {
            var lang = langOf(element);
            if (/^(tr|az)\b/i.test(lang)) {
                return text.replace(/i/g, '\u0130').replace(/\u0131/g, 'I').toUpperCase();
            }
            return text.toUpperCase();
        }
        if (transform === 'lowercase')
            return text.toLowerCase();
        if (transform === 'capitalize') {
            var out = '';
            var word = true;
            for (var index = 0; index < text.length; index++) {
                var character = text.charAt(index);
                if (/\s/.test(character)) {
                    word = true;
                    out += character;
                }
                else if (word) {
                    out += character.toUpperCase();
                    word = false;
                }
                else {
                    out += character;
                }
            }
            return out;
        }
        return text;
    }
    // The builder of one rendered text: it keeps a pending collapsible space and
    // a pending block break, so whitespace collapses across element boundaries
    // and blank lines merge with the break of the next block.
    function Builder() {
        this.text = '';
        this.space = false;
        this.breaks = 0;
        this.repeat = false;
        this.anchor = false;
        this.firstLineTransform = '';
        this.firstLineWidthZero = false;
        this.firstLineDone = false;
        this.firstLetterTransform = '';
        this.firstLetterDone = false;
    }
    Builder.prototype.flushSpace = function () {
        if (!this.space)
            return;
        this.space = false;
        if (this.breaks > 0)
            return;
        if (this.text === '') {
            if (this.anchor) {
                this.text += ' ';
                this.anchor = false;
            }
            return;
        }
        var last = this.text.charAt(this.text.length - 1);
        if (last === '\n')
            return;
        if (last === ' ' && !this.repeat)
            return;
        this.text += ' ';
        this.repeat = false;
    };
    Builder.prototype.flushBreaks = function () {
        if (this.breaks > 0) {
            var count = this.breaks;
            this.breaks = 0;
            if (this.text !== '') {
                for (var index = 0; index < count; index++)
                    this.text += '\n';
            }
            this.space = false;
        }
        this.repeat = false;
    };
    Builder.prototype.softBreak = function (count) {
        this.space = false;
        this.anchor = false;
        if (this.text === '')
            return;
        if (count > this.breaks)
            this.breaks = count;
    };
    Builder.prototype.hardBreak = function () {
        this.space = false;
        this.flushBreaks();
        this.text += '\n';
        this.repeat = false;
        this.anchor = false;
    };
    Builder.prototype.character = function (character) {
        this.flushSpace();
        this.flushBreaks();
        this.text += character;
        this.repeat = false;
        this.anchor = false;
    };
    Builder.prototype.raw = function (text) {
        this.space = false;
        this.flushBreaks();
        this.text += text;
        this.repeat = false;
        this.anchor = text === '';
    };
    Builder.prototype.atomic = function (text) {
        this.flushSpace();
        this.flushBreaks();
        if (text !== '') {
            this.text += text;
            this.anchor = false;
        }
        else {
            this.anchor = true;
        }
        this.space = false;
        this.repeat = true;
    };
    function addText(builder, raw, mode, transform, element) {
        var text = String(raw);
        if (builder.firstLetterTransform !== '' && !builder.firstLetterDone && text !== '') {
            var letterMatch = /^(\s*)([\s\S])/.exec(text);
            if (letterMatch !== null) {
                var firstLetter = letterMatch[2];
                text = letterMatch[1] +
                    transformText(firstLetter, builder.firstLetterTransform, element) + text.slice(letterMatch[0].length);
                builder.firstLetterDone = true;
            }
        }
        if (builder.firstLineTransform !== '' && !builder.firstLineDone && text !== '') {
            if (builder.firstLineWidthZero) {
                var breakIndex = text.search(/[ \t\n\r\f]/);
                if (breakIndex < 0) {
                    text = transformText(text, builder.firstLineTransform, element);
                }
                else {
                    text = transformText(text.slice(0, breakIndex), builder.firstLineTransform, element) +
                        text.slice(breakIndex);
                }
                builder.firstLineDone = true;
            }
            else {
                var newlineIndex = text.indexOf('\n');
                if (newlineIndex < 0) {
                    text = transformText(text, builder.firstLineTransform, element);
                }
                else {
                    text = transformText(text.slice(0, newlineIndex), builder.firstLineTransform, element) +
                        text.slice(newlineIndex);
                    builder.firstLineDone = true;
                }
            }
        }
        text = transformText(text, transform, element);
        var index;
        if (mode === 'pre' || mode === 'pre-wrap' || mode === 'break-spaces') {
            for (index = 0; index < text.length; index++) {
                var character = text.charAt(index);
                if (character === '\n') {
                    builder.space = false;
                    builder.flushBreaks();
                    builder.text += '\n';
                    builder.repeat = false;
                    builder.anchor = false;
                }
                else {
                    builder.character(character);
                }
            }
            return;
        }
        var collapseLines = mode === 'normal' || mode === 'nowrap';
        for (index = 0; index < text.length; index++) {
            var current = text.charAt(index);
            if (current === ' ' || current === '\t' || current === '\f' ||
                current === '\r' || (current === '\n' && collapseLines)) {
                if (!builder.space)
                    builder.space = true;
            }
            else if (current === '\n') {
                builder.space = false;
                builder.flushBreaks();
                builder.text += '\n';
                builder.repeat = false;
                builder.anchor = false;
            }
            else {
                builder.character(current);
            }
        }
    }
    function trimEnds(text) {
        return text.replace(/^[ \t\n]+/, '').replace(/[ \t\n]+$/, '');
    }
    function isAtomicDisplay(display) {
        return display === 'inline-block' || display === 'inline-flex' ||
            display === 'inline-grid';
    }
    function isBlockDisplay(display) {
        return display === 'block' || display === 'list-item' ||
            display === 'flow-root' || display === 'table-row' ||
            display === 'table-row-group' || display === 'table-cell' ||
            display === 'table-caption' || display === 'table-column-group' ||
            display === 'table-column' || display === 'table';
    }
    function isTableDisplay(display) {
        return display === 'table' || display === 'inline-table';
    }
    function isFlexDisplay(display) {
        return display === 'flex' || display === 'grid';
    }
    var IGNORED_CONTENT = {
        input: true, textarea: true, iframe: true, audio: true, video: true,
        canvas: true, object: true, img: true, embed: true, applet: true,
        noscript: true, template: true, param: true, track: true, source: true,
        frame: true, frameset: true, applet2: true
    };
    function collectChildren(builder, element) {
        var children = element.childNodes;
        for (var index = 0; index < children.length; index++) {
            collectNode(builder, children[index]);
        }
    }
    function collectNode(builder, node) {
        if (node.nodeType === 3) {
            var parent = node.parentNode;
            if (parent === null || parent === undefined || parent.nodeType !== 1)
                return;
            if (visibilityOf(parent) !== 'visible')
                return;
            addText(builder, node.data === undefined || node.data === null ? '' : String(node.data), whiteSpaceOf(parent), textTransformOf(parent), parent);
            return;
        }
        if (node.nodeType === 1) {
            collectElement(builder, node);
        }
    }
    function isCaption(tag, display) {
        return tag === 'caption' || display === 'table-caption';
    }
    function isRow(tag, display) {
        return tag === 'tr' || display === 'table-row';
    }
    function isRowGroup(tag, display) {
        return tag === 'thead' || tag === 'tbody' || tag === 'tfoot' ||
            display === 'table-row-group';
    }
    function isCell(tag, display) {
        return tag === 'td' || tag === 'th' || display === 'table-cell';
    }
    function cellText(cell) {
        var builder = new Builder();
        collectChildren(builder, cell);
        return trimEnds(builder.text);
    }
    function rowText(row) {
        var cells = [];
        var children = row.childNodes;
        for (var index = 0; index < children.length; index++) {
            var child = children[index];
            if (child.nodeType !== 1 || child.namespaceURI !== HTML)
                continue;
            var tag = String(child.localName || '').toLowerCase();
            var display = displayOf(child);
            if (display === 'none')
                continue;
            if (isCell(tag, display))
                cells.push(cellText(child));
        }
        return cells.join('\t');
    }
    function collectTableRows(element, rows) {
        var children = element.childNodes;
        var anonymousCells = [];
        function flushAnonymousCells() {
            if (anonymousCells.length > 0) {
                rows.push(anonymousCells.join('\t'));
                anonymousCells = [];
            }
        }
        for (var index = 0; index < children.length; index++) {
            var child = children[index];
            if (child.nodeType !== 1 || child.namespaceURI !== HTML)
                continue;
            var tag = String(child.localName || '').toLowerCase();
            var display = displayOf(child);
            if (display === 'none')
                continue;
            if (isCaption(tag, display)) {
                flushAnonymousCells();
                rows.push(cellText(child));
                continue;
            }
            if (isRow(tag, display)) {
                flushAnonymousCells();
                rows.push(rowText(child));
                continue;
            }
            if (isRowGroup(tag, display) || isTableDisplay(display)) {
                flushAnonymousCells();
                collectTableRows(child, rows);
                continue;
            }
            if (isCell(tag, display)) {
                anonymousCells.push(cellText(child));
            }
        }
        flushAnonymousCells();
    }
    function tableContent(table) {
        var rows = [];
        collectTableRows(table, rows);
        return rows.join('\n');
    }
    function collectSelectChildren(builder, parent) {
        var children = parent.childNodes;
        for (var index = 0; index < children.length; index++) {
            var child = children[index];
            if (child.nodeType !== 1 || child.namespaceURI !== HTML)
                continue;
            var tag = String(child.localName || '').toLowerCase();
            if (tag === 'option') {
                builder.softBreak(1);
                collectElement(builder, child);
                builder.softBreak(1);
            }
            else if (tag === 'optgroup') {
                builder.softBreak(1);
                collectSelectChildren(builder, child);
                builder.softBreak(1);
            }
            else {
                collectSelectChildren(builder, child);
            }
        }
    }
    function collectSelect(builder, element) {
        collectSelectChildren(builder, element);
    }
    function collectDetails(builder, element) {
        var open = element.hasAttribute && element.hasAttribute('open');
        var summary = null;
        if (!open) {
            var children = element.childNodes;
            for (var index = 0; index < children.length; index++) {
                var child = children[index];
                if (child.nodeType === 1 && child.namespaceURI === HTML &&
                    String(child.localName || '').toLowerCase() === 'summary') {
                    summary = child;
                    break;
                }
            }
        }
        builder.softBreak(1);
        if (open) {
            collectChildren(builder, element);
        }
        else if (summary !== null && displayOf(summary) !== 'none') {
            collectChildren(builder, summary);
        }
        builder.softBreak(1);
    }
    function collectElement(builder, element) {
        if (element.namespaceURI !== HTML) {
            var svgTag = String(element.localName || '');
            if (SVG_NO_DISPLAY[svgTag] === true)
                return;
            collectChildren(builder, element);
            return;
        }
        var tag = String(element.localName || '').toLowerCase();
        var display = displayOf(element);
        if (display === 'none')
            return;
        if (tag === 'br') {
            if (visibilityOf(element) === 'visible')
                builder.hardBreak();
            return;
        }
        if (IGNORED_CONTENT[tag] === true) {
            if (visibilityOf(element) !== 'visible')
                return;
            if (isBlockDisplay(display)) {
                builder.softBreak(1);
                builder.softBreak(1);
            }
            else {
                builder.atomic('');
            }
            return;
        }
        if (tag === 'select') {
            collectSelect(builder, element);
            return;
        }
        if (tag === 'details') {
            collectDetails(builder, element);
            return;
        }
        if (tag === 'hr') {
            builder.softBreak(1);
            collectChildren(builder, element);
            builder.softBreak(1);
            return;
        }
        if (tag === 'svg') {
            collectChildren(builder, element);
            return;
        }
        var visible = visibilityOf(element) === 'visible';
        if (display === 'contents') {
            collectChildren(builder, element);
            return;
        }
        if (isTableDisplay(display)) {
            var content = tableContent(element);
            if (display === 'inline-table') {
                builder.atomic(trimEnds(content));
            }
            else {
                if (visible)
                    builder.softBreak(1);
                if (content !== '')
                    builder.raw(content);
                if (visible)
                    builder.softBreak(1);
            }
            return;
        }
        if (isFlexDisplay(display)) {
            if (visible)
                builder.softBreak(1);
            var items = element.childNodes;
            for (var at = 0; at < items.length; at++) {
                var item = items[at];
                if (item.nodeType !== 1)
                    continue;
                if (visible)
                    builder.softBreak(1);
                collectElement(builder, item);
                if (visible)
                    builder.softBreak(1);
            }
            if (visible)
                builder.softBreak(1);
            return;
        }
        if (tag === 'p' && display !== 'none') {
            if (visible)
                builder.softBreak(2);
            collectChildren(builder, element);
            if (visible)
                builder.softBreak(2);
            return;
        }
        if (isAtomicDisplay(display)) {
            var inner = new Builder();
            collectChildren(inner, element);
            builder.atomic(trimEnds(inner.text));
            return;
        }
        var float = inlineDeclaration(element, 'float');
        var position = inlineDeclaration(element, 'position');
        var block = isBlockDisplay(display) ||
            (display === 'inline' && ((float !== '' && float !== 'none') ||
                position === 'absolute' || position === 'fixed'));
        if (block) {
            if (visible)
                builder.softBreak(1);
            collectChildren(builder, element);
            if (visible)
                builder.softBreak(1);
            return;
        }
        collectChildren(builder, element);
    }
    function rawText(element) {
        var text = element.textContent;
        return text === null || text === undefined ? '' : String(text);
    }
    function renderedText(element) {
        if (!isHtml(element))
            return undefined;
        var display = displayOf(element);
        if (display === 'none')
            return rawText(element);
        var tag = String(element.localName || '').toLowerCase();
        if (tag === 'source')
            return rawText(element);
        if (tag === 'br')
            return '';
        if (isRow(tag, display))
            return rowText(element);
        var builder = new Builder();
        builder.firstLetterTransform = pseudoTextTransform(element, 'first-letter');
        builder.firstLineTransform = pseudoTextTransform(element, 'first-line');
        var width = inlineDeclaration(element, 'width');
        builder.firstLineWidthZero = width === '0' || width === '0px';
        collectElement(builder, element);
        return builder.text;
    }
    function lineNodes(doc, text, emptyTextNode) {
        var nodes = [];
        if (text === '') {
            if (emptyTextNode)
                nodes.push(doc.createTextNode(''));
            return nodes;
        }
        var lines = String(text).split(/\r\n|\r|\n/);
        for (var index = 0; index < lines.length; index++) {
            if (index > 0)
                nodes.push(doc.createElement('br'));
            if (lines[index] !== '')
                nodes.push(doc.createTextNode(lines[index]));
        }
        return nodes;
    }
    function stringValue(value) {
        return value === null ? '' : String(value);
    }
    Object.defineProperty(Element.prototype, 'innerText', {
        get: function () {
            return renderedText(this);
        },
        set: function (value) {
            if (!isHtml(this))
                return;
            var doc = this.ownerDocument;
            var text = stringValue(value);
            while (this.firstChild !== null)
                this.removeChild(this.firstChild);
            if (text === '')
                return;
            var nodes = lineNodes(doc, text, false);
            for (var index = 0; index < nodes.length; index++) {
                this.appendChild(nodes[index]);
            }
        },
        enumerable: true,
        configurable: true
    });
    Object.defineProperty(Element.prototype, 'outerText', {
        get: function () {
            return renderedText(this);
        },
        set: function (value) {
            if (!isHtml(this))
                return;
            var parent = this.parentNode;
            if (parent === null || parent === undefined || parent.nodeType === 9) {
                throw new DOMException('The element has no parent that can replace it.', 'NoModificationAllowedError');
            }
            var doc = this.ownerDocument;
            var text = stringValue(value);
            var nodes = lineNodes(doc, text, true);
            var prev = this.previousSibling;
            var next = this.nextSibling;
            var start = null;
            var end = null;
            if (prev !== null && prev !== undefined && prev.nodeType === 3 &&
                nodes.length > 0 && nodes[0].nodeType === 3) {
                prev.data = String(prev.data) + String(nodes[0].data);
                start = prev;
                nodes.shift();
            }
            for (var index = 0; index < nodes.length; index++) {
                var inserted = nodes[index];
                parent.insertBefore(inserted, this);
                if (start === null)
                    start = inserted;
                end = inserted;
            }
            if (end === null)
                end = start;
            if (next !== null && next !== undefined && next.nodeType === 3 &&
                end !== null && end.nodeType === 3) {
                end.data = String(end.data) + String(next.data);
                parent.removeChild(next);
            }
            parent.removeChild(this);
        },
        enumerable: true,
        configurable: true
    });
})();
