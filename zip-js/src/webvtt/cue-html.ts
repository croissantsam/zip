// The WebVTT cue text parser behind `VTTCue.getCueAsHTML`. It turns cue text
// into a `DocumentFragment`: cue tags become XHTML elements, timestamp tags
// become `ProcessingInstruction` nodes, and entities are decoded.

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00A0',
  lrm: '\u200E',
  rlm: '\u200F',
};

function decodeEntities(text: string): string {
  return text.replace(
    /&(#[xX][0-9A-Fa-f]+|#[0-9]+|[A-Za-z][A-Za-z0-9]*);?/g,
    function (whole, body) {
      const match = String(body);
      if (match.charAt(0) === '#') {
        const hex = match.charAt(1) === 'x' || match.charAt(1) === 'X';
        const digits = hex ? match.slice(2) : match.slice(1);
        const code = Number.parseInt(digits, hex ? 16 : 10);
        if (!isFinite(code) || code <= 0 || code > 0x10ffff) {
          return whole;
        }
        try {
          return String.fromCodePoint(code);
        } catch (error) {
          return whole;
        }
      }
      const named = NAMED_ENTITIES[match];
      return named === undefined ? whole : named;
    },
  );
}

interface CueTimestamp {
  ms: number;
}

function parseTagTimestamp(text: string): CueTimestamp | null {
  const match = /^(?:(\d+):)?(\d{2}):(\d{2})\.(\d{3})$/.exec(text);
  if (match === null) {
    return null;
  }
  const hours = match[1] === undefined ? 0 : Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const millis = Number(match[4]);
  if (minutes > 59 || seconds > 59) {
    return null;
  }
  return { ms: hours * 3600000 + minutes * 60000 + seconds * 1000 + millis };
}

function formatTimestamp(timestamp: CueTimestamp): string {
  const total = Math.max(0, Math.floor(timestamp.ms));
  const hours = Math.floor(total / 3600000);
  const minutes = Math.floor((total % 3600000) / 60000);
  const seconds = Math.floor((total % 60000) / 1000);
  const millis = total % 1000;
  return (
    String(hours).padStart(2, '0') +
    ':' +
    String(minutes).padStart(2, '0') +
    ':' +
    String(seconds).padStart(2, '0') +
    '.' +
    String(millis).padStart(3, '0')
  );
}

function appendText(parent: Node, text: string): void {
  if (text === '') {
    return;
  }
  parent.appendChild(globalThis.document.createTextNode(text));
}

interface CueTag {
  name: string;
  classes: string[];
  annotation: string;
}

function parseCueTag(inner: string): CueTag | null {
  let index = 0;
  while (index < inner.length) {
    const code = inner.charCodeAt(index);
    if (code === 0x2e || code === 0x20 || code === 0x09 || code === 0x0a) {
      break;
    }
    index += 1;
  }
  const name = inner.slice(0, index);
  if (name === '') {
    return null;
  }
  const classes: string[] = [];
  while (index < inner.length && inner.charAt(index) === '.') {
    index += 1;
    let start = index;
    while (index < inner.length) {
      const ch = inner.charAt(index);
      if (ch === '.' || ch === ' ' || ch === '\t' || ch === '\n') break;
      index += 1;
    }
    if (index > start) {
      classes.push(decodeEntities(inner.slice(start, index)));
    }
    start = index;
  }
  while (index < inner.length && (inner.charAt(index) === ' ' || inner.charAt(index) === '\t')) {
    index += 1;
  }
  const annotation = decodeEntities(inner.slice(index).trim());
  return { name, classes, annotation };
}

function createCueElement(tag: CueTag): HTMLElement | null {
  const doc = globalThis.document;
  const name = tag.name;
  if (name === 'c') {
    const span = doc.createElement('span');
    if (tag.classes.length > 0) {
      span.setAttribute('class', tag.classes.join(' '));
    }
    return span;
  }
  if (name === 'v') {
    const span = doc.createElement('span');
    span.setAttribute('title', tag.annotation);
    return span;
  }
  if (name === 'lang') {
    const span = doc.createElement('span');
    span.setAttribute('lang', tag.annotation);
    return span;
  }
  if (name === 'i' || name === 'b' || name === 'u' || name === 'ruby' || name === 'rt') {
    return doc.createElement(name);
  }
  return null;
}

export function cueTextToFragment(text: string): DocumentFragment {
  const doc = globalThis.document;
  const fragment = doc.createDocumentFragment();
  if (text === '') {
    return fragment;
  }
  const stack: { node: Node; name: string }[] = [{ node: fragment, name: '' }];
  const current = (): Node => stack[stack.length - 1]?.node ?? fragment;
  let index = 0;
  let pending = '';
  const flush = (): void => {
    if (pending !== '') {
      appendText(current(), pending);
      pending = '';
    }
  };
  while (index < text.length) {
    const ch = text.charAt(index);
    if (ch === '<') {
      const close = text.indexOf('>', index + 1);
      if (close < 0) {
        pending += '<';
        index += 1;
        continue;
      }
      const inner = text.slice(index + 1, close);
      if (inner.startsWith('/')) {
        flush();
        const name = inner.slice(1).trim();
        for (let depth = stack.length - 1; depth >= 1; depth -= 1) {
          if (stack[depth]?.name === name) {
            stack.length = depth;
            break;
          }
        }
        index = close + 1;
        continue;
      }
      const timestamp = parseTagTimestamp(inner);
      if (timestamp !== null) {
        flush();
        const instruction = doc.createProcessingInstruction(
          'timestamp',
          formatTimestamp(timestamp),
        );
        current().appendChild(instruction);
        index = close + 1;
        continue;
      }
      const tag = parseCueTag(inner);
      if (tag !== null) {
        const element = createCueElement(tag);
        if (element !== null) {
          flush();
          current().appendChild(element);
          stack.push({ node: element, name: tag.name });
          index = close + 1;
          continue;
        }
      }
      pending += text.slice(index, close + 1);
      index = close + 1;
      continue;
    }
    if (ch === '&') {
      const match = /^&(#[xX][0-9A-Fa-f]+|#[0-9]+|[A-Za-z][A-Za-z0-9]*);?/.exec(text.slice(index));
      if (match !== null) {
        pending += decodeEntities(match[0]);
        index += match[0].length;
        continue;
      }
      pending += '&';
      index += 1;
      continue;
    }
    pending += ch;
    index += 1;
  }
  flush();
  return fragment;
}
