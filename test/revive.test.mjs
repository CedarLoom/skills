import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { lintSkill, skillNameErrors } from '../.github/scripts/skill-lint.mjs';
import { readFrontMatter } from '../skills/audit/scripts/lint.mts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SKILL_DIR = join(ROOT, 'skills/revive');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');

test('revive passes the skill lint and only the user starts it, on every host', () => {
  assert.deepEqual(lintSkill(SKILL_DIR), { errors: [], warnings: [] });
  assert.deepEqual(skillNameErrors([SKILL_DIR]), []);
  assert.equal(readFrontMatter(read('skills/revive/SKILL.md')).fields['disable-model-invocation'], 'true');
  assert.match(read('skills/revive/agents/openai.yaml'), /^ {2}allow_implicit_invocation: false$/m);
});

test('README and docs/skills.md list revive', () => {
  assert.match(read('README.md'), /\brevive\b/);
  assert.match(read('docs/skills.md'), /^\| `revive` \|/m);
});

test('the push revive names expects the head it read', () => {
  const pushes = read('skills/revive/SKILL.md').split('\n').map((line) => line.trim()).filter((line) => line.startsWith('git push'));
  assert.deepEqual(pushes, ['git push --force-with-lease=refs/heads/<branch>:<head> <remote> HEAD:refs/heads/<branch>']);
});
