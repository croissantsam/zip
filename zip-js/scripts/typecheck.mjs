// Typechecks the TypeScript fragments of zip-js as complete scripts.
//
// A fragment is not a module or a full script: several fragments form one
// bundle listed in `scripts/bundles.json`. This script builds each bundle in
// memory, writes the bundles and the browser declarations to a temporary
// project, and runs tsrs (the Rust port of TypeScript 7) over that project.
//
// Browser declarations come from the pinned WebIDL in `tests/wpt/interfaces`,
// not from TypeScript's DOM library. The `any` keyword is rejected with
// `oxc-parser` on the same bundle text.
//
// Usage (in zip-js):
//   npm run typecheck                 all bundles
//   npm run typecheck -- <substring>  only bundles whose output path matches

import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSync } from 'oxc-parser';
import { generateWebIDLDeclarations } from './webidl-dts.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifestPath = join(root, 'scripts', 'bundles.json');
const configPath = join(root, 'tsconfig.json');
const filter = process.argv[2] ?? '';

// The bundle runs as a script, but typechecking it as a module keeps the
// fragment's own class declarations separate from the WebIDL declarations.
const MODULE_PREFIX = 'export {};\n';

const bundles = JSON.parse(readFileSync(manifestPath, 'utf8'));

const sources = bundles
  .filter((bundle) => bundle.out.includes(filter))
  .map((bundle, index) => {
    const parts = bundle.parts.map((rel) => ({
      rel,
      text: readFileSync(join(root, rel), 'utf8'),
    }));
    const offsets = [];
    let position = MODULE_PREFIX.length;
    for (const part of parts) {
      offsets.push({ start: position, end: position + part.text.length, part });
      position += part.text.length + 1;
    }
    const text = MODULE_PREFIX + parts.map((part) => part.text).join('\n');
    return {
      out: bundle.out,
      file: `bundle-${index}.ts`,
      parts,
      offsets,
      text,
      lineStarts: lineStarts(text),
    };
  });

// Every `__zip*` identifier is a host bridge or a marker the Rust side
// installs. The boundary is a function with `unknown` values: no `any`.
const hostNames = new Set();
for (const item of sources) {
  for (const match of item.text.matchAll(/\b__zip[A-Za-z0-9_]*/g)) {
    hostNames.add(match[0]);
  }
}
const allGlobals = [...hostNames]
  .sort()
  .map((name) => `declare var ${name}: (...args: unknown[]) => unknown;`)
  .join('\n');
const webidlDeclarations = generateWebIDLDeclarations();

const tempDir = mkdtempSync(join(tmpdir(), 'zip-js-typecheck-'));
let total = 0;

try {
  for (const item of sources) {
    writeFileSync(join(tempDir, item.file), item.text, 'utf8');
  }
  const globalsFile = '__host_globals__.d.ts';
  const webidlFile = '__webidl__.d.ts';
  writeFileSync(join(tempDir, globalsFile), allGlobals, 'utf8');
  writeFileSync(join(tempDir, webidlFile), webidlDeclarations, 'utf8');

  const options = {
    ...readCompilerOptions(),
    target: 'ESNext',
    module: 'ESNext',
    lib: ['ESNext'],
    allowJs: false,
    noEmit: true,
    skipLibCheck: true,
    incremental: false,
    types: [],
  };
  writeFileSync(
    join(tempDir, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: options,
      files: [...sources.map((item) => item.file), globalsFile, webidlFile],
    }),
  );

  const binary = join(
    root,
    'node_modules',
    '.bin',
    process.platform === 'win32' ? 'tsrs.cmd' : 'tsrs',
  );
  const result = spawnSync(
    binary,
    ['--noEmit', '--fast', '-p', join(tempDir, 'tsconfig.json'), '--pretty', 'false'],
    { cwd: tempDir, encoding: 'utf8' },
  );
  if (result.error) {
    console.error(`tsrs: ${result.error.message}`);
    process.exit(1);
  }

  const byFile = new Map(sources.map((item) => [item.file, item]));
  const diagnostics = parseDiagnostics(`${result.stdout}${result.stderr}`);
  for (const diagnostic of diagnostics) {
    if (diagnostic.file === undefined) {
      total += 1;
      console.error(`typecheck: ${diagnostic.message}`);
      continue;
    }
    const name = basename(diagnostic.file);
    const item = byFile.get(name);
    if (item === undefined) {
      total += 1;
      console.error(`${name}:${diagnostic.line}:${diagnostic.column} ${diagnostic.message}`);
      continue;
    }
    total += 1;
    const at = locate(item, offsetAt(item, diagnostic.line, diagnostic.column));
    console.error(`${at.rel}:${at.line}:${at.column} ${diagnostic.message}`);
  }

  // `any` is forbidden in the binding sources: report every TSAnyKeyword node.
  for (const item of sources) {
    const parsed = parseSync(item.file, item.text, { lang: 'ts' });
    const visit = (node) => {
      if (Array.isArray(node)) {
        for (const child of node) visit(child);
        return;
      }
      if (node === null || typeof node !== 'object') return;
      if (node.type === 'TSAnyKeyword') {
        total += 1;
        const at = locate(item, node.start);
        console.error(`${at.rel}:${at.line}:${at.column} 'any' is forbidden`);
      }
      for (const [key, value] of Object.entries(node)) {
        if (key === 'parent') continue;
        visit(value);
      }
    };
    visit(parsed.program);
  }
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}

if (total > 0) {
  console.error(`typecheck failed: ${total} errors in ${sources.length} bundles`);
  process.exit(1);
}
console.log(`typecheck passed: ${sources.length} bundles, no any`);

function readCompilerOptions() {
  const text = readFileSync(configPath, 'utf8');
  const stripped = stripJsonComments(text).replace(/,\s*([}\]])/g, '$1');
  return JSON.parse(stripped).compilerOptions ?? {};
}

function stripJsonComments(text) {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      out += char;
      if (escaped) {
        escaped = false;
      } else if (char === '\\') {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }
    if (char === '"') {
      inString = true;
      out += char;
      continue;
    }
    if (char === '/' && text[index + 1] === '/') {
      while (index < text.length && text[index] !== '\n') index += 1;
      out += '\n';
      continue;
    }
    if (char === '/' && text[index + 1] === '*') {
      index += 2;
      while (index < text.length && !(text[index] === '*' && text[index + 1] === '/')) {
        index += 1;
      }
      index += 1;
      continue;
    }
    out += char;
  }
  return out;
}

function lineStarts(text) {
  const starts = [0];
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === '\n') starts.push(index + 1);
  }
  return starts;
}

function offsetAt(item, line, column) {
  const lineStart = item.lineStarts[line - 1] ?? 0;
  return lineStart + Math.max(column - 1, 0);
}

function parseDiagnostics(output) {
  const diagnostics = [];
  let current = null;
  const location = /^(.*)\((\d+),(\d+)\): (?:error|warning|message|suggestion) TS\d+: (.*)$/;
  const global = /^(?:error|warning|message|suggestion) TS\d+: (.*)$/;
  for (const line of output.split('\n')) {
    const match = location.exec(line);
    if (match !== null) {
      current = {
        file: match[1],
        line: Number(match[2]),
        column: Number(match[3]),
        message: match[4],
      };
      diagnostics.push(current);
      continue;
    }
    if (current === null) {
      const globalMatch = global.exec(line);
      if (globalMatch !== null) {
        current = { file: undefined, line: 0, column: 0, message: globalMatch[1] };
        diagnostics.push(current);
      }
      continue;
    }
    if (line.trim() !== '') {
      current.message += `\n${line}`;
    }
  }
  return diagnostics;
}

// Maps a bundle offset back to its fragment and one-based line and column.
function locate(item, offset) {
  const part =
    item.offsets.find((o) => offset >= o.start && offset < o.end) ?? item.offsets[item.offsets.length - 1];
  if (part === undefined) return { rel: item.out, line: 1, column: 1 };
  const before = item.text.slice(part.start, offset);
  const lines = before.split('\n');
  return { rel: part.part.rel, line: lines.length, column: lines[lines.length - 1].length + 1 };
}
