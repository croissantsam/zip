// Typechecks the TypeScript bundles of zip-js.
//
// Each bundle is one complete TypeScript file listed in `scripts/bundles.json`
// and is valid on its own for editors and language servers. This script writes
// the bundles and the browser declarations to a temporary project and runs
// tsrs (the Rust port of TypeScript 7) over that project.
//
// Browser declarations come from the pinned WebIDL in `tests/wpt/interfaces`,
// not from TypeScript's DOM library. `npm run lint` rejects the `any` keyword.
//
// Usage (in zip-js):
//   npm run typecheck                 all bundles
//   npm run typecheck -- <substring>  only bundles whose output path matches

import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureEditorTypes } from './editor-types.mjs';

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
    };
  });

ensureEditorTypes();
const hostGlobals = readFileSync(join(root, 'generated-types', 'host-globals.d.ts'), 'utf8');
const webidlDeclarations = readFileSync(join(root, 'generated-types', 'webidl.d.ts'), 'utf8');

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
  writeFileSync(join(tempDir, globalsFile), hostGlobals, 'utf8');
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
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}

if (total > 0) {
  console.error(`typecheck failed: ${total} errors in ${sources.length} bundles`);
  process.exit(1);
}
console.log(`typecheck passed: ${sources.length} bundles`);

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
