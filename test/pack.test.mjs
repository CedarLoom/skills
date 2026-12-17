import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { packageRoot, referencePath, skillPath, skillsDir } from '../lib/index.mts';

test('lib/index.mts resolves packageRoot, skillsDir, skillPath, and referencePath safely', () => {
  assert.equal(skillsDir, join(packageRoot, 'skills'));
  assert.equal(skillPath('spec'), join(skillsDir, 'spec'));
  assert.equal(referencePath('spec', 'risk-classes.md'), join(skillsDir, 'spec', 'references', 'risk-classes.md'));
  assert.throws(() => skillPath('../escape'), /Invalid skill name/);
  assert.throws(() => referencePath('spec', '../SKILL.md'), /Invalid reference path/);
});
