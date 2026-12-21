// Lints the TypeScript fragments of zip-js with Oxc (oxlint).
//
// A fragment is not a valid file on its own: it can start or end inside a
// block. This script therefore concatenates the fragments of each bundle into
// one temporary `.ts` file, runs `oxlint` over those files, and maps every
// diagnostic back to the fragment, line and column the caller edits.
//
// Usage (in zip-js):
//   npm run lint                 all bundles
//   npm run lint -- <substring>  only bundles whose output path matches

import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifestPath = join(root, 'scripts', 'bundles.json');
const configPath = join(root, '.oxlintrc.json');
const filter = process.argv[2] ?? '';

const bundles = JSON.parse(readFileSync(manifestPath, 'utf8')).filter((bundle) =>
  bundle.out.includes(filter),
);
const tempDir = mkdtempSync(join(tmpdir(), 'zip-js-oxlint-'));

const files = [];
const bundlesByFile = new Map();

try {
  for (const [index, bundle] of bundles.entries()) {
    const parts = bundle.parts.map((rel) => ({
      rel,
      text: readFileSync(join(root, rel), 'utf8'),
    }));
    const offsets = [];
    let position = 0;
    for (const part of parts) {
      offsets.push({ start: position, end: position + part.text.length, part });
      position += part.text.length + 1;
    }
    const file = join(tempDir, `bundle-${index}.ts`);
    writeFileSync(file, parts.map((part) => part.text).join('\n'));
    files.push(file);
    bundlesByFile.set(file, offsets);
  }

  const binary = join(
    root,
    'node_modules',
    '.bin',
    process.platform === 'win32' ? 'oxlint.cmd' : 'oxlint',
  );
  const result = spawnSync(
    binary,
    ['--config', configPath, '--format', 'json', '--deny-warnings', ...files],
    { encoding: 'utf8' },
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
    const where = locate(diagnostic);
    const label = diagnostic.labels?.[0]?.label;
    console.error(`${where} ${diagnostic.severity} ${diagnostic.code}: ${diagnostic.message}`);
    if (label) console.error(`  ${label}`);
  }

  if (diagnostics.length > 0) {
    console.error(`lint failed: ${diagnostics.length} diagnostics in ${bundles.length} bundles`);
    process.exit(1);
  }
  console.log(`lint passed: ${bundles.length} bundles, no warnings or errors`);
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}

function locate(diagnostic) {
  const offsets = bundlesByFile.get(diagnostic.filename);
  const span = diagnostic.labels?.[0]?.span;
  if (offsets === undefined || span === undefined) {
    return `${diagnostic.filename}:${span?.line ?? 1}:${span?.column ?? 1}`;
  }
  const offset = Math.min(Math.max(span.offset, 0), Math.max(offsets[offsets.length - 1].end - 1, 0));
  const entry = offsets.find((item) => offset >= item.start && offset < item.end) ?? offsets[offsets.length - 1];
  const before = entry.part.text.slice(0, Math.max(offset - entry.start, 0));
  const lines = before.split('\n');
  return `${entry.part.rel}:${lines.length}:${lines[lines.length - 1].length + 1}`;
}
