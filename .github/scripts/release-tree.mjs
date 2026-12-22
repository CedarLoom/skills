// The tree a release ships on stable (docs/releasing.md#shipped-tree): the tracked files of this repository, and beside each copy of
// the start helper the cross-spawn package that package-lock.json pins, bundled with esbuild into one cross-spawn.cjs that holds the
// license text of every package in it. A host that installs a plain copy of the tree then needs no npm install. The start helper
// names that file in place of the package; no other file differs from the source.
// Usage: node .github/scripts/release-tree.mjs --out <empty or missing folder>; prints the paths that differ, one per line.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { gitArgs, gitOptions } from '../../lib/git.mts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const PACKAGE = 'cross-spawn';
const HELPER = /^(?:|skills\/[^/]+\/scripts\/)lib\/start\.mts$/;
const LICENSE_FILE = /^licen[cs]e(?:\.\w+)?$/i;

function loadEsbuild() {
  try {
    return createRequire(new URL('../tools/package.json', import.meta.url))('esbuild');
  } catch (e) {
    throw new Error(`esbuild is not installed: run npm ci --ignore-scripts --prefix .github/tools (${e.message})`);
  }
}

// Name, version and license text of the package folder, whose installed version must be the one package-lock.json pins.
function licenseOf(folder, lock) {
  const { name, version } = JSON.parse(readFileSync(join(ROOT, folder, 'package.json'), 'utf8'));
  if (lock.packages[folder]?.version !== version) throw new Error(`${folder}: ${version} is installed, not the version of package-lock.json: run npm ci`);
  const file = readdirSync(join(ROOT, folder)).find((f) => LICENSE_FILE.test(f));
  if (!file) throw new Error(`${folder} has no license text, which the bundle must hold`);
  return `${name}@${version}\n\n${readFileSync(join(ROOT, folder, file), 'utf8').trim()}`;
}

async function bundle() {
  const result = await loadEsbuild().build({
    entryPoints: [createRequire(join(ROOT, 'package.json')).resolve(PACKAGE)],
    absWorkingDir: ROOT, bundle: true, platform: 'node', format: 'cjs', target: 'node22', legalComments: 'none', metafile: true, write: false, logLevel: 'silent',
  });
  const lock = JSON.parse(readFileSync(join(ROOT, 'package-lock.json'), 'utf8'));
  const folders = Object.keys(result.metafile.inputs).map((input) => /^.*node_modules\/(?:@[^/]+\/)?[^/]+/.exec(input)?.[0] ?? input);
  const licenses = [...new Set(folders)].sort().map((folder) => licenseOf(folder, lock)).join('\n\n');
  if (licenses.includes('*/')) throw new Error('a license text ends the comment that holds it');
  return `/*\n${PACKAGE} and what it needs, bundled by .github/scripts/release-tree.mjs in CedarLoom/skills.\n\n${licenses}\n*/\n${result.outputFiles[0].text}`;
}

const { values } = parseArgs({ options: { out: { type: 'string' } } });
if (!values.out) throw new Error('--out <folder> is missing');
const out = resolve(values.out);
mkdirSync(out, { recursive: true });
if (readdirSync(out).length) throw new Error(`${out} is not empty`);

const code = await bundle();
const generated = [];
for (const path of execFileSync(...gitArgs(ROOT, ['ls-files', '-z']), { ...gitOptions(), encoding: 'utf8' }).split('\0').filter(Boolean)) {
  mkdirSync(dirname(join(out, path)), { recursive: true });
  if (!HELPER.test(path)) {
    copyFileSync(join(ROOT, path), join(out, path));
    continue;
  }
  const parts = readFileSync(join(ROOT, path), 'utf8').split(`'${PACKAGE}'`);
  if (parts.length !== 2) throw new Error(`${path} must name '${PACKAGE}' once`);
  const bundled = path.replace(/start\.mts$/, `${PACKAGE}.cjs`);
  writeFileSync(join(out, path), parts.join(`'./${PACKAGE}.cjs'`));
  writeFileSync(join(out, bundled), code);
  generated.push(bundled, path);
}
if (!generated.length) throw new Error('the repository has no start helper');
console.log(generated.sort().join('\n'));
