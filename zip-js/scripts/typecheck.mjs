// Typechecks the TypeScript bundles of zip-js.
//
// Each bundle is one complete TypeScript file listed in `scripts/bundles.json`
// and is valid on its own for editors and language servers. This script writes
// the bundles and the browser declarations to a temporary project and runs
// tsrs (the Rust port of TypeScript 7) over that project.
//
// Browser declarations come from the pinned WebIDL in `tests/wpt/interfaces`,
// not from TypeScript's DOM library. The `any` keyword is rejected with
// `oxc-parser` on the same source.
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
import { ensureEditorTypes } from './editor-types.mjs';
import { generateWebIDLDeclarations } from './webidl-dts.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifestPath = join(root, 'scripts', 'bundles.json');
const configPath = join(root, 'tsconfig.json');
const filter = process.argv[2] ?? '';

const sources = JSON.parse(readFileSync(manifestPath, 'utf8'))
  .filter((bundle) => bundle.out.includes(filter))
  .map((bundle, index) => {
    const text = readFileSync(join(root, bundle.entry), 'utf8');
    return {
      out: bundle.out,
      entry: bundle.entry,
      file: `bundle-${index}.ts`,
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
ensureEditorTypes();
const webidlDeclarations = generateWebIDLDeclarations();

const tempDir = mkdtempSync(join(tmpdir(), 'zip-js-typecheck-'));
let total = 0;

try {
  for (const item of sources) {
    // Make each bundle a module without moving any original line: the marker
    // goes after the code, so diagnostics keep their own line numbers.
    writeFileSync(join(tempDir, item.file), `${item.text}\nexport {};\n`, 'utf8');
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
    total += 1;
    if (diagnostic.file === undefined) {
      console.error(`typecheck: ${diagnostic.message}`);
      continue;
    }
    const name = basename(diagnostic.file);
    const item = byFile.get(name);
    if (item === undefined) {
      console.error(`${name}:${diagnostic.line}:${diagnostic.column} ${diagnostic.message}`);
      continue;
    }
    console.error(`${item.entry}:${diagnostic.line}:${diagnostic.column} ${diagnostic.message}`);
  }

  // `any` is forbidden in the binding sources: report every TSAnyKeyword node.
  for (const item of sources) {
    const parsed = parseSync(item.entry, item.text, { lang: 'ts' });
    const visit = (node) => {
      if (Array.isArray(node)) {
        for (const child of node) visit(child);
        return;
      }
      if (node === null || typeof node !== 'object') return;
      if (node.type === 'TSAnyKeyword') {
        total += 1;
        const at = positionAt(item, node.start);
        console.error(`${item.entry}:${at.line}:${at.column} 'any' is forbidden`);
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

function positionAt(item, offset) {
  let low = 0;
  let high = item.lineStarts.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (item.lineStarts[middle] <= offset) low = middle;
    else high = middle - 1;
  }
  return { line: low + 1, column: offset - item.lineStarts[low] + 1 };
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
