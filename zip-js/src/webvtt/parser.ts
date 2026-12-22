// The WebVTT file parser. A track's `.vtt` resource goes through this parser to
// a list of cue records and regions. The rules follow the WebVTT parsing
// section: signature, blocks, cue timings and settings, and cue text.

export interface ParsedCue {
  id: string;
  startTime: number;
  endTime: number;
  text: string;
  region: string | null;
  vertical: string;
  snapToLines: boolean;
  line: number | 'auto';
  lineAlign: string;
  position: number | 'auto';
  positionAlign: string;
  size: number;
  align: string;
  pauseOnExit: boolean;
}

export interface ParsedRegion {
  id: string;
  width: number;
  lines: number;
  regionAnchorX: number;
  regionAnchorY: number;
  viewportAnchorX: number;
  viewportAnchorY: number;
  scroll: string;
}

export interface ParsedFile {
  cues: ParsedCue[];
  regions: ParsedRegion[];
}

const ALIGN_VALUES = new Set(['start', 'center', 'end', 'left', 'right']);
const LINE_ALIGN_VALUES = new Set(['start', 'center', 'end']);
const POSITION_ALIGN_VALUES = new Set(['line-left', 'center', 'line-right', 'auto']);
const DIRECTION_VALUES = new Set(['', 'rl', 'lr']);
const SCROLL_VALUES = new Set(['', 'up']);

// Normalizes the line endings, strips the byte order mark and replaces NUL.
export function normalizeVtt(text: string): string {
  let result = text;
  if (result.charCodeAt(0) === 0xfeff) {
    result = result.slice(1);
  }
  result = result.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  return result.replace(/\0/g, '\uFFFD');
}

function parseTimestamp(value: string): number | null {
  const match = /^(?:(\d{2,}):)?(\d{2}):(\d{2})\.(\d{3})$/.exec(value);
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
  return hours * 3600 + minutes * 60 + seconds + millis / 1000;
}

function parseNumberOrPercent(value: string): { number: number; percent: boolean } | null {
  const percent = value.endsWith('%');
  const text = percent ? value.slice(0, -1) : value;
  if (text === '' || !/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(text)) {
    return null;
  }
  const number = Number(text);
  if (!isFinite(number)) {
    return null;
  }
  return { number, percent };
}

function defaultCue(id: string, startTime: number, endTime: number, text: string): ParsedCue {
  return {
    id: id,
    startTime: startTime,
    endTime: endTime,
    text: text,
    region: null,
    vertical: '',
    snapToLines: true,
    line: 'auto',
    lineAlign: 'start',
    position: 'auto',
    positionAlign: 'auto',
    size: 100,
    align: 'center',
    pauseOnExit: false,
  };
}

function applySetting(cue: ParsedCue, name: string, value: string): void {
  if (value === '') {
    return;
  }
  switch (name) {
    case 'align':
      if (ALIGN_VALUES.has(value)) cue.align = value;
      break;
    case 'line': {
      const parsed = parseNumberOrPercent(value);
      if (parsed !== null) {
        cue.line = parsed.number;
        cue.snapToLines = !parsed.percent;
      }
      break;
    }
    case 'lineAlign':
      if (LINE_ALIGN_VALUES.has(value)) cue.lineAlign = value;
      break;
    case 'position': {
      if (value === 'auto') {
        cue.position = 'auto';
      } else {
        const parsed = parseNumberOrPercent(value);
        if (parsed !== null && parsed.number >= 0 && parsed.number <= 100) {
          cue.position = parsed.number;
        }
      }
      break;
    }
    case 'positionAlign':
      if (POSITION_ALIGN_VALUES.has(value)) cue.positionAlign = value;
      break;
    case 'size': {
      const parsed = parseNumberOrPercent(value);
      if (parsed !== null && parsed.number >= 0 && parsed.number <= 100) {
        cue.size = parsed.number;
      }
      break;
    }
    case 'vertical':
      if (DIRECTION_VALUES.has(value)) cue.vertical = value;
      break;
    case 'region':
      cue.region = value;
      break;
    default:
      break;
  }
}

function parseTimingLine(line: string): { start: number; end: number; settings: string } | null {
  const arrow = line.indexOf('-->');
  if (arrow < 0) {
    return null;
  }
  const left = line.slice(0, arrow).trim();
  const right = line.slice(arrow + 3).trim();
  if (left === '' || right === '') {
    return null;
  }
  const start = parseTimestamp(left);
  if (start === null) {
    return null;
  }
  const space = right.search(/[ \t]/);
  const endText = space < 0 ? right : right.slice(0, space);
  const settings = space < 0 ? '' : right.slice(space + 1).trim();
  const end = parseTimestamp(endText);
  if (end === null) {
    return null;
  }
  return { start, end, settings };
}

function parseSettings(cue: ParsedCue, settings: string): void {
  if (settings === '') {
    return;
  }
  const tokens = settings.split(/[ \t]+/);
  for (const token of tokens) {
    if (token === '') continue;
    const colon = token.indexOf(':');
    if (colon < 0) continue;
    const name = token.slice(0, colon);
    const value = token.slice(colon + 1);
    applySetting(cue, name, value);
  }
}

function applyRegionSetting(region: ParsedRegion, name: string, value: string): void {
  if (value === '') {
    return;
  }
  switch (name) {
    case 'id':
      region.id = value;
      break;
    case 'width': {
      const parsed = parseNumberOrPercent(value);
      if (parsed !== null && parsed.number >= 0 && parsed.number <= 100) {
        region.width = parsed.number;
      }
      break;
    }
    case 'lines': {
      if (/^\d+$/.test(value)) {
        region.lines = Number(value) >>> 0;
      }
      break;
    }
    case 'regionanchor': {
      const parts = value.split(',');
      if (parts.length === 2) {
        const x = parseNumberOrPercent(parts[0] ?? '');
        const y = parseNumberOrPercent(parts[1] ?? '');
        if (x !== null && y !== null) {
          region.regionAnchorX = x.number;
          region.regionAnchorY = y.number;
        }
      }
      break;
    }
    case 'viewportanchor': {
      const parts = value.split(',');
      if (parts.length === 2) {
        const x = parseNumberOrPercent(parts[0] ?? '');
        const y = parseNumberOrPercent(parts[1] ?? '');
        if (x !== null && y !== null) {
          region.viewportAnchorX = x.number;
          region.viewportAnchorY = y.number;
        }
      }
      break;
    }
    case 'scroll':
      if (SCROLL_VALUES.has(value)) region.scroll = value;
      break;
    default:
      break;
  }
}

function parseRegionBlock(lines: string[]): ParsedRegion {
  const region: ParsedRegion = {
    id: '',
    width: 100,
    lines: 3,
    regionAnchorX: 0,
    regionAnchorY: 100,
    viewportAnchorX: 0,
    viewportAnchorY: 100,
    scroll: '',
  };
  for (const line of lines) {
    const tokens = line.trim().split(/[ \t]+/);
    for (const token of tokens) {
      const colon = token.indexOf(':');
      if (colon < 0) continue;
      applyRegionSetting(region, token.slice(0, colon), token.slice(colon + 1));
    }
  }
  return region;
}

export function parseWebVTT(text: string): ParsedFile {
  const lines = normalizeVtt(text).split('\n');
  const cues: ParsedCue[] = [];
  const regions: ParsedRegion[] = [];
  let index = 0;
  if (lines.length === 0) {
    return { cues, regions };
  }
  const signature = lines[0] ?? '';
  const first = signature.length >= 6 ? signature.slice(0, 6) : signature;
  const after = signature.length > 6 ? signature.charAt(6) : '';
  if (first !== 'WEBVTT' || (after !== '' && after !== ' ' && after !== '\t')) {
    return { cues, regions };
  }
  index = 1;
  while (index < lines.length) {
    const line = lines[index] ?? '';
    if (line === '') {
      index += 1;
      continue;
    }
    if (line === 'STYLE' || line.startsWith('STYLE ') || line.startsWith('STYLE\t')) {
      index += 1;
      while (index < lines.length && (lines[index] ?? '') !== '') {
        index += 1;
      }
      continue;
    }
    if (line === 'REGION' || line.startsWith('REGION ') || line.startsWith('REGION\t')) {
      index += 1;
      const block: string[] = [];
      while (index < lines.length && (lines[index] ?? '') !== '') {
        block.push(lines[index] ?? '');
        index += 1;
      }
      regions.push(parseRegionBlock(block));
      continue;
    }
    if (line === 'NOTE' || line.startsWith('NOTE ') || line.startsWith('NOTE\t')) {
      index += 1;
      while (index < lines.length && (lines[index] ?? '') !== '') {
        index += 1;
      }
      continue;
    }
    let id = '';
    let timingIndex = index;
    if (!line.includes('-->')) {
      id = line;
      timingIndex = index + 1;
      if (timingIndex >= lines.length) {
        break;
      }
    }
    const timing = parseTimingLine(lines[timingIndex] ?? '');
    if (timing === null) {
      index += 1;
      while (index < lines.length && (lines[index] ?? '') !== '') {
        index += 1;
      }
      continue;
    }
    const textLines: string[] = [];
    let cursor = timingIndex + 1;
    while (cursor < lines.length && (lines[cursor] ?? '') !== '') {
      textLines.push(lines[cursor] ?? '');
      cursor += 1;
    }
    const cue = defaultCue(id, timing.start, timing.end, textLines.join('\n'));
    parseSettings(cue, timing.settings);
    cues.push(cue);
    index = cursor;
  }
  return { cues, regions };
}
