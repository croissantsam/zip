// Compiles the TypeScript fragments of zip-js into the JavaScript files that
// the Rust modules embed with `include_str!`.
//
// The page-facing classes live in TypeScript fragments. A fragment is not a
// module: several fragments form one script (a bundle listed in
// `scripts/bundles.json`), so each bundle is transpiled as one unit with tsrs,
// the Rust port of TypeScript 7. The output is written beside the first
// fragment of the bundle as `.js`, which keeps every `include_str!("...js")`
// in the Rust code unchanged.
//
// Modes (in zip-js):
//   npm run build   transpile every bundle and write the `.js` files
//   npm run dev     rebuild on every change under `src/` (Ctrl+C stops)
//   npm run check   fail if any `.js` file is missing or out of date
//
// The fragments are transpiled, not typechecked as modules. Syntax errors in
// a bundle stop the build.

import { readFileSync, watch, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { API, DiagnosticCategory, ModuleKind, NewLineKind, ScriptTarget } from 'tsrs/sync';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifestPath = join(root, 'scripts', 'bundles.json');
const api = new API({ cwd: root });

// tsrs follows TypeScript 7, which adds `"use strict";` to a script module.
// The bundles are strict only inside their own function scope; strip the
// compiler prologue so the emitted JavaScript keeps its previous form.
function stripPrologue(text) {
  return text.startsWith('"use strict";\n') ? text.slice('"use strict";\n'.length) : text;
}

/** Transpiles every bundle in memory and returns the results. */
function transpileAll() {
  const bundles = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const results = [];
  for (const bundle of bundles) {
    const source = bundle.parts
      .map((rel) => readFileSync(join(root, rel), 'utf8'))
      .join('\n');

    const result = api.transpileModule(source, {
      fileName: bundle.out.replace(/\.js$/, '.ts'),
      reportDiagnostics: true,
      compilerOptions: {
        target: ScriptTarget.ESNext,
        module: ModuleKind.None,
        removeComments: false,
        newLine: NewLineKind.LF,
        sourceMap: false,
      },
    });

    const errors = (result.diagnostics ?? []).filter(
      (d) => d.category === DiagnosticCategory.Error,
    );
    results.push({
      out: bundle.out,
      text: stripPrologue(result.outputText),
      errors: errors.map((d) => d.text),
    });
  }
  return results;
}

/** Runs one pass in the given mode; returns true when the pass passed. */
function run(mode) {
  const results = transpileAll();
  let ok = true;
  let changed = 0;
  for (const item of results) {
    if (item.errors.length > 0) {
      ok = false;
      for (const message of item.errors) {
        console.error(`${item.out}: ${message}`);
      }
      continue;
    }
    const path = join(root, item.out);
    if (mode === 'check') {
      let current = null;
      try {
        current = readFileSync(path, 'utf8');
      } catch {
        // A missing output is reported as stale below.
      }
      if (current !== item.text) {
        ok = false;
        console.error(`${item.out}: out of date, run "npm run build"`);
      }
      continue;
    }
    let previous = null;
    try {
      previous = readFileSync(path, 'utf8');
    } catch {
      // The first build writes every file.
    }
    if (previous !== item.text) {
      writeFileSync(path, item.text, 'utf8');
      changed += 1;
    }
  }
  if (mode === 'check') {
    if (ok) console.log(`checked ${results.length} bundles, all up to date`);
  } else if (mode === 'watch') {
    console.log(ok ? `rebuilt, ${changed} files changed` : 'build failed');
  } else {
    if (ok) {
      console.log(`transpiled ${results.length} bundles, wrote ${changed} .js files`);
    }
  }
  return ok;
}

const mode = process.argv.includes('--watch')
  ? 'watch'
  : process.argv.includes('--check')
    ? 'check'
    : 'build';

if (mode === 'watch') {
  process.on('SIGINT', () => {
    api.close();
    process.exit(0);
  });
  run('watch');
  let timer = null;
  const trigger = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      try {
        run('watch');
      } catch (error) {
        console.error(String(error));
      }
    }, 100);
  };
  watch(join(root, 'src'), { recursive: true }, trigger);
  watch(manifestPath, trigger);
  console.log('watching src/ for changes (Ctrl+C stops)');
} else {
  let ok = false;
  try {
    ok = run(mode);
  } finally {
    api.close();
  }
  if (!ok) {
    process.exit(1);
  }
}
