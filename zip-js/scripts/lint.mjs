// Lints the TypeScript bundles of zip-js with Oxc (oxlint) and its type-aware
// backend tsrs-lint.
//
// Each bundle is one complete TypeScript file listed in `scripts/bundles.json`,
// so oxlint can read the files directly. Diagnostics point at the file, line
// and column the caller edits. `--type-aware` lets type-aware lint rules run,
// and `--type-check` reports TypeScript errors from the same tsrs-lint pass.
//
// Usage (in zip-js):
//   npm run lint                 all bundles
//   npm run lint -- <substring>  only bundles whose output path matches

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureEditorTypes } from './editor-types.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifestPath = join(root, 'scripts', 'bundles.json');
const configPath = join(root, '.oxlintrc.json');
const filter = process.argv[2] ?? '';

const bundles = JSON.parse(readFileSync(manifestPath, 'utf8')).filter((bundle) =>
  bundle.out.includes(filter),
);
const files = bundles.map((bundle) => join(root, bundle.entry));
ensureEditorTypes();

const binary = join(
  root,
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'oxlint.cmd' : 'oxlint',
);
const result = spawnSync(
  binary,
  [
    '--config',
    configPath,
    '--format',
    'json',
    '--deny-warnings',
    '--type-aware',
    '--type-check',
    ...files,
  ],
  { cwd: root, encoding: 'utf8' },
);
if (result.error) {
  console.error(`oxlint: ${result.error.message}`);
  process.exit(1);
}

let diagnostics = [];
if (result.stdout.trim() !== '') {
  try {
    diagnostics = JSON.parse(result.stdout).diagnostics ?? [];
  } catch {
    process.stderr.write(result.stdout);
    process.stderr.write(result.stderr);
    process.exit(result.status ?? 1);
  }
}

for (const diagnostic of diagnostics) {
  const label = diagnostic.labels?.[0];
  const span = label?.span;
  const where = diagnostic.filename
    ? `${relative(root, diagnostic.filename)}:${span?.line ?? 1}:${span?.column ?? 1}`
    : 'oxlint';
  console.error(`${where} ${diagnostic.severity} ${diagnostic.code}: ${diagnostic.message}`);
  if (label?.label) console.error(`  ${label.label}`);
}

if (diagnostics.length > 0) {
  console.error(`lint failed: ${diagnostics.length} diagnostics in ${bundles.length} bundles`);
  process.exit(1);
}
console.log(`lint passed: ${bundles.length} bundles, no warnings or errors`);
