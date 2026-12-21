// Shared helpers for the TypeScript bundles of zip-js.
//
// Each entry in `scripts/bundles.json` is one entry module of a single module
// graph (`entry`). The registry build writes a private per-realm module
// registry to `src/generated/js_modules.js`, which `src/js_modules.rs` embeds
// with `include_str!`; `out` is the module id that `js_modules::run` takes.

import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'rolldown';

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const manifestPath = join(root, 'scripts', 'bundles.json');

/** Embeds the Shift_JIS index data in the XMLHttpRequest module. */
function xhrIndexPlugin() {
  const index = JSON.stringify(readFileSync(join(root, 'src', 'xhr', 'xhr_jis0208.txt'), 'utf8'));
  return {
    name: 'zip-xhr-index',
    transform(code, id) {
      if (!id.replace(/\\/g, '/').endsWith('/xhr/js/helpers/decode.ts')) return null;
      return { code: code.replace("'__SHIFT_JIS_INDEX__'", index), map: null };
    },
  };
}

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

/** Resolves a relative module specifier against the directory of `from`. */
function resolveRelative(from, specifier) {
  const parts = `${from.slice(0, from.lastIndexOf('/') + 1)}${specifier}`.split('/');
  const out = [];
  for (const part of parts) {
    if (part === '' || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return out.join('/');
}

/**
 * Builds every entry as one CommonJS module graph and assembles a private
 * per-realm module registry. Shared modules are emitted once and required by
 * each entry that imports them, so the realm keeps one copy of each module.
 * Returns `{ out, code }` for the generated registry script.
 */
export async function bundleRegistry() {
  const bundles = loadBundles();
  const input = {};
  for (const bundle of bundles) {
    if (!bundle.out.endsWith('.js')) {
      throw new Error(`${bundle.out}: bundle output must end with .js`);
    }
    input[bundle.out.slice(0, -3)] = bundle.entry;
  }
  const result = await build({
    input,
    platform: 'neutral',
    treeshake: false,
    write: false,
    logLevel: 'silent',
    external: ['zip:host'],
    plugins: [xhrIndexPlugin()],
    output: {
      format: 'cjs',
      entryFileNames: '[name].js',
      chunkFileNames: 'chunks/chunk-[hash].js',
      minify: false,
      sourcemap: false,
    },
  });
  const chunks = result.output.filter((item) => item.type === 'chunk');
  const known = new Set(chunks.map((item) => item.fileName));
  const factories = [];
  for (const chunk of chunks) {
    if (/\bimport\s*\(/.test(chunk.code)) {
      throw new Error(`${chunk.fileName}: dynamic import is not supported in engine modules`);
    }
    const code = chunk.code.replace(/\brequire\((['"])([^'"]+)\1\)/g, (match, quote, spec) => {
      if (spec === 'zip:host') return match;
      const id = resolveRelative(chunk.fileName, spec);
      if (!known.has(id)) {
        throw new Error(`${chunk.fileName}: unresolved module ${spec}`);
      }
      return `require(${quote}${id}${quote})`;
    });
    factories.push(
      `${JSON.stringify(chunk.fileName)}: function (module, exports, require) {\n${code}\n}`,
    );
  }
  const registry = `(function () {
  'use strict';
  var factories = {
${factories.join(',\n')}
  };
  var cache = Object.create(null);
  var host = Object.create(null);
  var hostModule = { host: host };
  function load(id) {
    if (id === 'zip:host') return hostModule;
    var record = cache[id];
    if (record !== undefined) return record.exports;
    var factory = factories[id];
    if (factory === undefined) throw new Error('unknown engine module ' + id);
    record = { exports: {} };
    cache[id] = record;
    try {
      factory(record, record.exports, load);
    } catch (error) {
      delete cache[id];
      throw error;
    }
    return record.exports;
  }
  return { run: function (id) { load(id); }, host: function () { return host; } };
})()
`;
  return { out: 'src/generated/js_modules.js', code: registry };
}

/** Builds the module registry script of the crate. */
export async function bundleAll() {
  return [await bundleRegistry()];
}
