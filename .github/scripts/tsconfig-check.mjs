// Fails on a tracked tsconfig that is not strict: strict on and none of its flags turned off,
// plus noUncheckedIndexedAccess, exactOptionalPropertyTypes, noImplicitOverride and noFallthroughCasesInSwitch on.
// Usage: node .github/scripts/tsconfig-check.mjs
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GIT, NO_FSMONITOR, gitOptions } from '../../lib/git.mts';
import { isMain } from './main.mjs';

const STRICT = [
  'noImplicitAny', 'noImplicitThis', 'alwaysStrict', 'strictBindCallApply',
  'strictBuiltinIteratorReturn', 'strictFunctionTypes', 'strictNullChecks',
  'strictPropertyInitialization', 'useUnknownInCatchVariables',
];
const EXTRA = ['noUncheckedIndexedAccess', 'exactOptionalPropertyTypes', 'noImplicitOverride', 'noFallthroughCasesInSwitch'];

const keep = (m) => (m.startsWith('"') ? m : '');
const jsonc = (text) => JSON.parse(
  text
    .replace(/"(?:[^"\\]|\\.)*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, keep)
    .replace(/"(?:[^"\\]|\\.)*"|,(?=\s*[}\]])/g, keep),
);

function chain(file) {
  const config = jsonc(readFileSync(file, 'utf8'));
  let options = {};
  const packages = [];
  for (const base of [config.extends ?? []].flat()) {
    if (!base.startsWith('.')) { packages.push(base); options = {}; continue; }
    const read = chain(resolve(dirname(file), base.endsWith('.json') ? base : `${base}.json`));
    Object.assign(options, read.options);
    packages.push(...read.packages);
  }
  return { config, options: { ...options, ...config.compilerOptions }, packages };
}

export function tsconfigErrors(file, root, seen = new Set()) {
  if (seen.has(file)) return [];
  seen.add(file);
  const { config, options, packages } = chain(file);
  if (Array.isArray(config.files) && !config.files.length && config.include === undefined && config.references) {
    return config.references.flatMap((r) => {
      const to = resolve(dirname(file), r.path);
      return tsconfigErrors(to.endsWith('.json') ? to : join(to, 'tsconfig.json'), root, seen);
    });
  }
  const at = relative(root, file);
  return [
    ...(options.strict === true ? [] : [`${at}: strict must be true`]),
    ...STRICT.flatMap((flag) => {
      if (options[flag] === false) return [`${at}: ${flag} turns a strict check off`];
      return packages.length && options[flag] !== true ? [`${at}: set ${flag} to true, as ${packages.join(', ')} may turn it off`] : [];
    }),
    ...EXTRA.filter((flag) => options[flag] !== true).map((flag) => `${at}: ${flag} must be true`),
  ];
}

if (isMain(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
  if (!GIT) throw new Error('git binary not found');
  const files = execFileSync(GIT, [...NO_FSMONITOR, 'ls-files', '-z', '--', '*tsconfig*.json'], { ...gitOptions(), cwd: root, encoding: 'utf8' })
    .split('\0')
    .filter(Boolean);
  const errors = [...new Set(files.flatMap((path) => tsconfigErrors(resolve(root, path), root)))];
  for (const e of errors) console.log(`::error::${e}`);
  console.log(`${files.length} tsconfig files checked, ${errors.length} errors`);
  process.exit(errors.length ? 1 : 0);
}
