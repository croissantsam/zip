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
    if (!this.space) return;
    this.space = false;
    if (this.breaks > 0) return;
    if (this.text === '') {
      if (this.anchor) {
        this.text += ' ';
        this.anchor = false;
      }
      return;
    }
    var last = this.text.charAt(this.text.length - 1);
    if (last === '\n') return;
    if (last === ' ' && !this.repeat) return;
    this.text += ' ';
    this.repeat = false;
  };

  Builder.prototype.flushBreaks = function () {
    if (this.breaks > 0) {
      var count = this.breaks;
      this.breaks = 0;
      if (this.text !== '') {
        for (var index = 0; index < count; index++) this.text += '\n';
      }
      this.space = false;
    }
    this.repeat = false;
  };

  Builder.prototype.softBreak = function (count) {
    this.space = false;
    this.anchor = false;
    if (this.text === '') return;
    if (count > this.breaks) this.breaks = count;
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
    } else {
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
        } else {
          text = transformText(text.slice(0, breakIndex), builder.firstLineTransform, element) +
            text.slice(breakIndex);
        }
        builder.firstLineDone = true;
      } else {
        var newlineIndex = text.indexOf('\n');
        if (newlineIndex < 0) {
          text = transformText(text, builder.firstLineTransform, element);
        } else {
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
        } else {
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
        if (!builder.space) builder.space = true;
      } else if (current === '\n') {
        builder.space = false;
        builder.flushBreaks();
        builder.text += '\n';
        builder.repeat = false;
        builder.anchor = false;
      } else {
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

