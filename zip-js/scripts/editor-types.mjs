// Writes the declarations an editor or language server needs for the
// TypeScript bundles: the WebIDL browser types from the pinned WPT interfaces
// and the `__zip*` host bridges. The output lives in `generated-types/`, which
// is ignored by Git and listed in `tsconfig.json`.

import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  defaultInterfacesDir,
  generateWebIDLDeclarations,
  webidlParserPath,
} from './webidl-dts.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifestPath = join(root, 'scripts', 'bundles.json');
const outputDir = join(root, 'generated-types');
const outputFiles = [join(outputDir, 'webidl.d.ts'), join(outputDir, 'host-globals.d.ts')];

/** Returns true when the generated declarations are already on disk. */
export function editorTypesPresent() {
  return outputFiles.every((path) => existsSync(path));
}

/** Returns true when an input is newer than the generated declarations. */
export function editorTypesStale() {
  if (!editorTypesPresent()) return true;
  const newestInput = newestMtime(inputFiles());
  const oldestOutput = Math.min(...outputFiles.map((path) => statSync(path).mtimeMs));
  return newestInput > oldestOutput;
}

/** Regenerates the editor declarations from the manifest and WebIDL files. */
export function writeEditorTypes() {
  const bundles = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const hostNames = new Set();
  for (const bundle of bundles) {
    const text = readFileSync(join(root, bundle.entry), 'utf8');
    for (const match of text.matchAll(/\b__zip[A-Za-z0-9_]*/g)) {
      hostNames.add(match[0]);
    }
  }
  const allGlobals = [...hostNames]
    .sort()
    .map((name) => `declare var ${name}: (...args: unknown[]) => unknown;`)
    .join('\n');
  mkdirSync(outputDir, { recursive: true });
  writeFileSync(outputFiles[0], generateWebIDLDeclarations(), 'utf8');
  writeFileSync(outputFiles[1], allGlobals, 'utf8');
}

/** Writes the editor declarations only when they are missing or stale. */
export function ensureEditorTypes() {
  if (editorTypesStale()) writeEditorTypes();
}

function inputFiles() {
  const files = [
    join(root, 'scripts', 'editor-types.mjs'),
    join(root, 'scripts', 'webidl-dts.mjs'),
    join(root, 'scripts', 'webidl-supplement.d.ts'),
    webidlParserPath,
  ];
  for (const bundle of JSON.parse(readFileSync(manifestPath, 'utf8'))) {
    files.push(join(root, bundle.entry));
  }
  try {
    for (const name of readdirSync(defaultInterfacesDir)) {
      if (name.endsWith('.idl')) files.push(join(defaultInterfacesDir, name));
    }
  } catch {
    // A missing WPT checkout makes writeEditorTypes fail with the real error.
  }
  return files;
}

function newestMtime(files) {
  let newest = 0;
  for (const path of files) {
    try {
      const time = statSync(path).mtimeMs;
      if (time > newest) newest = time;
    } catch {
      // Ignore optional inputs that are absent.
    }
  }
  return newest;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  writeEditorTypes();
  console.log('wrote generated-types/webidl.d.ts and generated-types/host-globals.d.ts');
}
