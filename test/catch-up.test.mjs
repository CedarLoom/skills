import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { lintSkill, skillNameErrors } from '../.github/scripts/skill-lint.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SKILL_DIR = join(ROOT, 'skills/catch-up');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');

test('catch-up passes the skill lint, only the user starts it, and README and docs list it', () => {
  assert.deepEqual(lintSkill(SKILL_DIR), { errors: [], warnings: [] });
  assert.deepEqual(skillNameErrors([SKILL_DIR]), []);
  assert.match(read('skills/catch-up/agents/openai.yaml'), /^ {2}allow_implicit_invocation: false$/m);
  assert.match(read('README.md'), /\bcatch-up\b/);
  assert.match(read('docs/skills.md'), /^\| `catch-up` \|/m);
});
