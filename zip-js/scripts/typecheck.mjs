// Typechecks the TypeScript fragments of zip-js as complete scripts.
//
// A fragment is not a module or a full script: several fragments form one
// bundle listed in `scripts/bundles.json`. This script builds each bundle in
// memory, typechecks it as one module against the ES library of TypeScript and
// the WebIDL declarations generated from `tests/wpt/interfaces`, and rejects
// the `any` type.
//
// The `__zip*` host bridges are installed by Rust at runtime. Their
// declarations are a callable boundary with `unknown` arguments and result,
// so a fragment must narrow or cast a bridge result before it uses it.
//
// Usage (in zip-js):
//   npm run typecheck                 all bundles
//   npm run typecheck -- <substring>  only bundles whose output path matches

import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { generateWebIDLDeclarations } from './webidl-dts.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifestPath = join(root, 'scripts/bundles.json');
const configPath = join(root, 'tsconfig.json');
const filter = process.argv[2] ?? '';

// The bundle runs as a script, but typechecking it as a module keeps the
// fragment's own class declarations separate from the DOM types of the
// standard library. The prefix is never emitted and never affects offsets
// outside `locate`.
const MODULE_PREFIX = 'export {};\n';

const bundles = JSON.parse(readFileSync(manifestPath, 'utf8'));

const sources = bundles
  .filter((bundle) => bundle.out.includes(filter))
  .map((bundle) => {
    const parts = bundle.parts.map((rel) => ({
      rel,
      text: readFileSync(join(root, rel), 'utf8'),
    }));
    const offsets = [];
    let position = MODULE_PREFIX.length;
    for (const part of parts) {
      offsets.push({ start: position, end: position + part.text.length, rel: part.rel });
      position += part.text.length + 1;
    }
    return {
      out: bundle.out,
      file: bundle.out.replace(/\.js$/, '.ts'),
      parts,
      offsets,
      text: MODULE_PREFIX + parts.map((part) => part.text).join('\n'),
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
const virtualGlobals = join(root, 'scripts/__host_globals__.d.ts');
// The DOM types come from the pinned WPT WebIDL, not from lib.dom.d.ts.
const webidlDeclarations = generateWebIDLDeclarations();
const virtualWebIDL = join(root, 'scripts/__webidl__.d.ts');

const configFile = ts.readConfigFile(configPath, ts.sys.readFile);
if (configFile.error !== undefined) {
  const message = ts.flattenDiagnosticMessageText(configFile.error.messageText, '\n');
  console.error(`tsconfig.json: ${message}`);
  process.exit(1);
}
const parsedConfig = ts.parseJsonConfigFileContent(configFile.config, ts.sys, root);
const options = {
  ...parsedConfig.options,
  target: ts.ScriptTarget.ESNext,
  module: ts.ModuleKind.ESNext,
  lib: ['lib.esnext.d.ts'],
  allowJs: false,
  noEmit: true,
  skipLibCheck: true,
  incremental: false,
};

// Check the generated declarations once, so an error in them is reported with
// the WebIDL source instead of once per bundle.
{
  const host = ts.createCompilerHost(options);
  const baseGetSourceFile = host.getSourceFile;
  host.getSourceFile = (name, version, ...rest) => {
    if (name === virtualWebIDL) {
      return ts.createSourceFile(name, webidlDeclarations, version, true);
    }
    return baseGetSourceFile.call(host, name, version, ...rest);
  };
  const baseFileExists = host.fileExists;
  host.fileExists = (name) =>
    name === virtualWebIDL || baseFileExists.call(host, name);
  const baseReadFile = host.readFile;
  host.readFile = (name) => {
    if (name === virtualWebIDL) return webidlDeclarations;
    return baseReadFile.call(host, name);
  };
  const program = ts.createProgram([virtualWebIDL], options, host);
  const errors = ts.getPreEmitDiagnostics(program);
  if (errors.length > 0) {
    for (const d of errors) {
      const message = ts.flattenDiagnosticMessageText(d.messageText, '\n');
      const where = d.file && d.start !== undefined
        ? `${d.file.fileName}:${d.file.getLineAndCharacterOfPosition(d.start).line + 1}`
        : 'webidl';
      console.error(`${where} ${message}`);
    }
    console.error(
      `webidl declarations failed: ${errors.length} errors in ${virtualWebIDL}`,
    );
    process.exit(1);
  }
}

/** Maps a bundle offset back to its fragment and one-based line and column. */
function locate(item, offset) {
  const part =
    item.offsets.find((o) => offset >= o.start && offset < o.end) ??
    item.offsets[item.offsets.length - 1];
  const before = item.text.slice(part.start, offset);
  const lines = before.split('\n');
  return {
    rel: part.rel,
    line: lines.length,
    column: lines[lines.length - 1].length + 1,
  };
}

let total = 0;
for (const item of sources) {
  const host = ts.createCompilerHost(options);
  const baseGetSourceFile = host.getSourceFile;
  host.getSourceFile = (name, languageVersion, ...rest) => {
    if (name === item.file) {
      return ts.createSourceFile(name, item.text, languageVersion, true);
    }
    if (name === virtualGlobals) {
      return ts.createSourceFile(name, allGlobals, languageVersion, true);
    }
    if (name === virtualWebIDL) {
      return ts.createSourceFile(name, webidlDeclarations, languageVersion, true);
    }
    return baseGetSourceFile.call(host, name, languageVersion, ...rest);
  };
  const baseFileExists = host.fileExists;
  host.fileExists = (name) =>
    name === item.file ||
    name === virtualGlobals ||
    name === virtualWebIDL ||
    baseFileExists.call(host, name);
  const baseReadFile = host.readFile;
  host.readFile = (name) => {
    if (name === item.file) return item.text;
    if (name === virtualGlobals) return allGlobals;
    if (name === virtualWebIDL) return webidlDeclarations;
    return baseReadFile.call(host, name);
  };

  const program = ts.createProgram([item.file, virtualGlobals, virtualWebIDL], options, host);
  const diagnostics = ts
    .getPreEmitDiagnostics(program)
    .filter(
      (d) =>
        !d.file ||
        (d.file.fileName !== virtualGlobals && d.file.fileName !== virtualWebIDL),
    );
  for (const d of diagnostics) {
    total += 1;
    const message = ts.flattenDiagnosticMessageText(d.messageText, '\n');
    if (d.file && d.start !== undefined) {
      const at = locate(item, d.start);
      console.error(`${at.rel}:${at.line}:${at.column} ${message}`);
    } else {
      console.error(`${item.out}: ${message}`);
    }
  }

  // `any` is forbidden in the binding sources: report every AnyKeyword node.
  const sourceFile = program.getSourceFile(item.file);
  if (sourceFile !== undefined) {
    const visit = (node) => {
      if (node.kind === ts.SyntaxKind.AnyKeyword) {
        total += 1;
        const at = locate(item, node.getStart(sourceFile));
        console.error(`${at.rel}:${at.line}:${at.column} 'any' is forbidden`);
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
  }
}

if (total > 0) {
  console.error(`typecheck failed: ${total} errors in ${sources.length} bundles`);
  process.exit(1);
}
console.log(`typecheck passed: ${sources.length} bundles, no any`);
