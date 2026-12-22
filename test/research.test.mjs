import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validateRepoManifests } from '../.github/scripts/manifests.mjs';
import { lintSkill, skillNameErrors } from '../.github/scripts/skill-lint.mjs';
import { readFrontMatter } from '../skills/audit/scripts/lint.mts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SKILL_DIR = join(ROOT, 'skills/research');
const SKILL_FILE = join(SKILL_DIR, 'SKILL.md');

test('research skill passes Agent Skills spec lint with short name and no warnings', () => {
  const result = lintSkill(SKILL_DIR);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(skillNameErrors([SKILL_DIR]), []);

  const fm = readFrontMatter(readFileSync(SKILL_FILE, 'utf8'));
  assert.equal(fm.fields.name, 'research');
});

test('the repository validates as one plugin', () => {
  assert.deepEqual(validateRepoManifests(ROOT, { runCli: false }), []);
});
