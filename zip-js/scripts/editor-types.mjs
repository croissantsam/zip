// Writes the declarations an editor or language server needs for the
// TypeScript bundles: the WebIDL browser types from the pinned WPT interfaces
// and the `__zip*` host bridges. The output lives in `generated-types/`, which
// is ignored by Git and listed in `tsconfig.json`.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { generateWebIDLDeclarations } from './webidl-dts.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifestPath = join(root, 'scripts', 'bundles.json');
const outputDir = join(root, 'generated-types');

/** Returns true when the generated declarations are already on disk. */
export function editorTypesPresent() {
  return (
    existsSync(join(outputDir, 'webidl.d.ts')) &&
    existsSync(join(outputDir, 'host-globals.d.ts'))
  );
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
  writeFileSync(join(outputDir, 'webidl.d.ts'), generateWebIDLDeclarations(), 'utf8');
  writeFileSync(join(outputDir, 'host-globals.d.ts'), allGlobals, 'utf8');
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  writeEditorTypes();
  console.log('wrote generated-types/webidl.d.ts and generated-types/host-globals.d.ts');
}
