// Shared helpers for the TypeScript bundles of zip-js.
//
// Each entry in `scripts/bundles.json` is a module graph whose root is `entry`
// (`src/<area>/index.ts` after the migration, one legacy fragment before it).
// Rolldown bundles the graph into one IIFE script written to `out`, which a
// Rust module embeds with `include_str!`.

import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'rolldown';

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const manifestPath = join(root, 'scripts', 'bundles.json');

/** Reads the bundle manifest: one `{ out, entry }` per bundle. */
export function loadBundles() {
  return JSON.parse(readFileSync(manifestPath, 'utf8'));
}

/** Lists every `.ts` file under `dir`, relative to the project root. */
export function listTypeScriptFiles(dir) {
  const files = [];
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) {
        files.push(relative(root, path));
      }
    }
  };
  walk(join(root, dir));
  return files.sort();
}

/**
 * Bundles one entry into one IIFE script in memory.
 * Returns `{ out, code }`.
 */
export async function bundleOne(bundle) {
  const result = await build({
    input: bundle.entry,
    platform: 'neutral',
    treeshake: false,
    write: false,
    logLevel: 'silent',
    output: {
      format: 'iife',
      minify: false,
      sourcemap: false,
    },
  });
  const chunk = result.output.find((item) => item.type === 'chunk');
  if (chunk === undefined) {
    throw new Error(`${bundle.entry}: the bundle produced no chunk`);
  }
  return { out: bundle.out, code: chunk.code };
}

/** Bundles every entry of the manifest in memory, in manifest order. */
export async function bundleAll() {
  const results = [];
  for (const bundle of loadBundles()) {
    results.push(await bundleOne(bundle));
  }
  return results;
}
