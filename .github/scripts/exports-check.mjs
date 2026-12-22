// Fails on an unused export: a name a module of lib/, hooks/, skills/ or .github/scripts/ exports that no other file imports
// from it. An import of a synced copy under skills/*/scripts/lib/ counts for its lib/ original. A tool such as knip reads each
// copy as its own module, so it cannot.
// Usage: node .github/scripts/exports-check.mjs
import { globSync, readFileSync } from 'node:fs';
import { dirname, posix, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from './main.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const COPY = /^skills\/[^/]+\/scripts\/lib\//;
const DECLARED = /^export (?:async )?(?:function\*?|const|let|class|interface|type|enum) ([\w$]+)/gm;
const LISTED = /^export (?:type )?\{([^}]*)\}/gm;
// Static imports and re-exports, `await import(...)` destructured, and an import written into a test's child script, whose
// specifier is a `${...}` around the relative path.
const IMPORTED = /\b(?:import|export) (?:type )?(?:\* as [\w$]+|\{([^}]*)\}) from [^'\n]*'(\.[^']+)'/g;
const AWAITED = /\{([^{}]*)\} = await import\('(\.[^']+)'\)/g;

const namesIn = (list, pick) => list.split(',').map((part) => part.trim().replace(/^type /, '')).filter(Boolean).map((part) => part.split(/\s+as\s+/).at(pick));

// files: POSIX paths relative to the root, each with its text. Returns `path: name` per unused export.
export function unusedExports(files) {
  const canonical = (path) => path.replace(COPY, 'lib/');
  const used = new Map();
  for (const [path, text] of files) {
    // A commented-out import uses nothing.
    const code = text.replace(/^\s*\/\/.*$/gm, '');
    for (const [, list, spec] of [...code.matchAll(IMPORTED), ...code.matchAll(AWAITED)]) {
      const target = canonical(posix.join(posix.dirname(path), spec));
      const names = used.get(target) ?? new Set();
      used.set(target, names);
      for (const name of list === undefined ? ['*'] : namesIn(list, 0)) names.add(name);
    }
  }
  return [...files]
    .filter(([path]) => !COPY.test(path) && !path.startsWith('test/') && !path.endsWith('.test.mjs'))
    .flatMap(([path, text]) => {
      const names = used.get(path);
      if (names?.has('*')) return [];
      const exported = [...[...text.matchAll(DECLARED)].map((m) => m[1]), ...[...text.matchAll(LISTED)].flatMap((m) => namesIn(m[1], -1))];
      return exported.filter((name) => !names?.has(name)).map((name) => `${path}: ${name}`);
    })
    .sort();
}

if (isMain(import.meta.url)) {
  const paths = globSync('{lib,hooks,skills,test,.github/scripts}/**/*.{mts,mjs}', { cwd: ROOT }).map((path) => path.split(sep).join('/'));
  const unused = unusedExports(new Map(paths.map((path) => [path, readFileSync(resolve(ROOT, path), 'utf8')])));
  for (const found of unused) console.log(`::error::unused export ${found}`);
  console.log(`${paths.length} files checked for unused exports, ${unused.length} unused`);
  process.exit(unused.length ? 1 : 0);
}
