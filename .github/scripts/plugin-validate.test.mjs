// Verifies that `claude plugin validate <plugin> --strict` fails on broken manifests and broken skill front matter.
// Needs the `claude` binary: CI always has it, elsewhere the tests skip when absent.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { executable } from '../../lib/git.mts';

const MANIFEST = { name: 'demo', version: '1.0.0', description: 'A demo.', author: { name: 'demo' }, license: 'MIT' };
const SKILL = '---\nname: demo\ndescription: "A demo."\n---\n# Demo\n';
const claudeBin = executable('claude');
const skip = !claudeBin && !process.env.CI;

function validate({ manifest = JSON.stringify(MANIFEST), skill = SKILL }) {
  assert.ok(claudeBin, 'claude binary must be on PATH in CI');
  const dir = mkdtempSync(join(tmpdir(), 'plugin-validate-'));
  try {
    mkdirSync(join(dir, 'plugin/.claude-plugin'), { recursive: true });
    mkdirSync(join(dir, 'plugin/skills/demo'), { recursive: true });
    writeFileSync(join(dir, 'plugin/.claude-plugin/plugin.json'), manifest);
    writeFileSync(join(dir, 'plugin/skills/demo/SKILL.md'), skill);
    return spawnSync(claudeBin, ['plugin', 'validate', join(dir, 'plugin'), '--strict'], {
      env: { ...process.env, HOME: dir },
      encoding: 'utf8',
      timeout: 30_000,
      killSignal: 'SIGKILL',
      windowsHide: true,
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('a valid plugin passes', { skip }, () => {
  assert.equal(validate({}).status, 0);
});

test('an invalid manifest fails', { skip }, () => {
  assert.equal(validate({ manifest: '{"name": "demo",' }).status, 1);
});

test('a broken skill front matter fails', { skip }, () => {
  assert.equal(validate({ skill: '---\nname: demo\ndescription: "A demo\n---\n# Demo\n' }).status, 1);
});

test('a skill without front matter fails in strict mode', { skip }, () => {
  assert.equal(validate({ skill: '# Demo\n' }).status, 1);
});
