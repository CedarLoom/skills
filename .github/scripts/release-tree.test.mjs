// The shipped tree differs from its source by the bundled package alone. Needs `npm ci --ignore-scripts --prefix .github/tools`.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gitArgs, gitOptions } from '../../lib/git.mts';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const FOLDERS = ['lib', 'skills/backlog/scripts/lib', 'skills/kaizen/scripts/lib', 'skills/refine/scripts/lib', 'skills/second-opinion/scripts/lib'];
const GENERATED = FOLDERS.flatMap((folder) => [`${folder}/cross-spawn.cjs`, `${folder}/start.mts`]);

const tree = mkdtempSync(join(tmpdir(), 'skills-tree-'));
after(() => rmSync(tree, { recursive: true, force: true }));
const build = () => spawnSync(process.execPath, [join(ROOT, '.github/scripts/release-tree.mjs'), '--out', tree], { encoding: 'utf8', timeout: 60_000, killSignal: 'SIGKILL', windowsHide: true });
const built = build();

test('the shipped tree holds the tracked files and one bundled package beside each start helper', () => {
  assert.equal(built.status, 0, built.stderr);
  assert.deepEqual(built.stdout.trimEnd().split('\n'), GENERATED);
  const files = readdirSync(tree, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => relative(tree, join(e.parentPath, e.name)).replaceAll('\\', '/'));
  const source = execFileSync(...gitArgs(ROOT, ['ls-files', '-z']), { ...gitOptions(), encoding: 'utf8' }).split('\0').filter(Boolean);
  assert.deepEqual(files.sort(), [...source, ...FOLDERS.map((folder) => `${folder}/cross-spawn.cjs`)].sort());
  for (const file of source.filter((f) => !GENERATED.includes(f))) assert.ok(readFileSync(join(tree, file)).equals(readFileSync(join(ROOT, file))), file);
  for (const folder of FOLDERS) {
    const [shipped, start] = [tree, ROOT].map((root) => readFileSync(join(root, folder, 'start.mts'), 'utf8'));
    assert.equal(shipped.replace("'./cross-spawn.cjs'", "'cross-spawn'"), start);
    assert.notEqual(shipped, start);
  }
});

test('the bundle holds the license text of every package in it', () => {
  const code = readFileSync(join(tree, 'lib/cross-spawn.cjs'), 'utf8');
  for (const name of ['cross-spawn', 'path-key', 'shebang-command', 'shebang-regex']) {
    assert.match(code, new RegExp(`^${name}@\\d+\\.\\d+\\.\\d+\\n\\n(?:The )?MIT License[^@]*?Copyright \\(c\\)`, 'm'), name);
  }
});

test('a folder that holds files is not written to', () => {
  const again = build();
  assert.equal(again.status, 1);
  assert.match(again.stderr, /is not empty/);
});
