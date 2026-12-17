// Each plugin of the marketplace installs into an empty Claude Code config with its dependencies and every skill folder.
// Needs the `claude` binary: CI always has it, elsewhere the tests skip when absent.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { executable } from '../../lib/git.mts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const marketplace = JSON.parse(readFileSync(join(root, '.claude-plugin/marketplace.json'), 'utf8'));
assert.deepEqual(marketplace.plugins.map((p) => p.name), ['cedarloom-skills']);
const claudeBin = executable('claude');
const skip = !claudeBin && !process.env.CI;

for (const { name, source } of marketplace.plugins) {
  test(`${name} installs into an empty config with its dependencies and skills, all enabled`, { skip }, () => {
    assert.ok(claudeBin, 'claude binary must be on PATH in CI');
    const manifest = JSON.parse(readFileSync(join(root, source, '.claude-plugin/plugin.json'), 'utf8'));
    const deps = (manifest.dependencies ?? []).map((d) => (typeof d === 'string' ? d : d.name));
    const expected = [...new Set([name, ...deps])].map((n) => `${n}@${marketplace.name}`).sort();

    const home = mkdtempSync(join(tmpdir(), 'plugin-install-'));
    const env = { ...process.env, HOME: home, CLAUDE_CONFIG_DIR: join(home, '.claude'), DISABLE_AUTOUPDATER: '1' };
    const claude = (...args) => {
      const out = spawnSync(claudeBin, ['plugin', ...args], {
        cwd: home,
        env,
        encoding: 'utf8',
        timeout: 120_000,
        killSignal: 'SIGKILL',
        windowsHide: true,
      });
      assert.equal(out.status, 0, `claude plugin ${args.join(' ')}\n${out.stdout}${out.stderr}`);
      return out.stdout;
    };
    try {
      claude('marketplace', 'add', root);
      claude('install', `${name}@${marketplace.name}`);
      const out = claude('list', '--json');
      const list = JSON.parse(out.slice(out.search(/^\[/m))).filter((p) => p.id.endsWith(`@${marketplace.name}`));
      assert.deepEqual(list.map((p) => p.id).sort(), expected);
      for (const p of list) assert.equal(p.enabled, true, p.id);
      const installed = list.find((p) => p.id === `${name}@${marketplace.name}`);
      const skills = readdirSync(join(root, source, 'skills'), { withFileTypes: true }).filter((e) => !e.name.startsWith('.')).map((e) => e.name);
      assert.ok(skills.length, `${source}/skills holds no skill`);
      for (const skill of skills) {
        assert.ok(statSync(join(installed.installPath, 'skills', skill, 'SKILL.md'), { throwIfNoEntry: false })?.isFile(), `${name} installs skills/${skill}/SKILL.md`);
      }
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
}
