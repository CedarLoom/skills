import assert from 'node:assert/strict';
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { dereferenceSkills, restoreSkills } from '../.github/scripts/pack.mjs';
import { packageRoot, referencePath, skillPath, skillsDir } from '../lib/index.mts';

test('dereferenceSkills copies symlinked skills into real directories and restoreSkills puts symlinks back', () => {
  const dir = mkdtempSync(join(tmpdir(), 'skills-pack-test-'));
  try {
    const targetSkill = join(dir, 'plugins/cedarloom-demo/skills/demo');
    mkdirSync(join(targetSkill, 'references'), { recursive: true });
    writeFileSync(join(targetSkill, 'SKILL.md'), '---\nname: demo\ndescription: "Demo skill. Use when testing."\n---\n# Demo\n');
    writeFileSync(join(targetSkill, 'references/guide.md'), '# Guide\n');

    mkdirSync(join(dir, 'skills'), { recursive: true });
    const linkPath = join(dir, 'skills/demo');
    symlinkSync('../plugins/cedarloom-demo/skills/demo', linkPath);

    const record = dereferenceSkills(dir);
    assert.deepEqual(record, { demo: '../plugins/cedarloom-demo/skills/demo' });
    assert.equal(lstatSync(linkPath).isSymbolicLink(), false);
    assert.equal(lstatSync(linkPath).isDirectory(), true);
    assert.equal(readFileSync(join(linkPath, 'references/guide.md'), 'utf8'), '# Guide\n');

    const restored = restoreSkills(dir);
    assert.deepEqual(restored, { demo: '../plugins/cedarloom-demo/skills/demo' });
    assert.equal(lstatSync(linkPath).isSymbolicLink(), true);
    assert.equal(readlinkSync(linkPath), '../plugins/cedarloom-demo/skills/demo');
    assert.equal(lstatSync(join(dir, '.pack-symlinks.json'), { throwIfNoEntry: false }), undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('dereferenceSkills rejects a symlink pointing outside the repository root and rolls back', () => {
  const dir = mkdtempSync(join(tmpdir(), 'skills-pack-escape-'));
  const outside = mkdtempSync(join(tmpdir(), 'skills-pack-outside-'));
  try {
    const goodSkill = join(dir, 'plugins/cedarloom-good/skills/good');
    mkdirSync(goodSkill, { recursive: true });
    writeFileSync(join(goodSkill, 'SKILL.md'), '# good\n');

    mkdirSync(join(dir, 'skills'), { recursive: true });
    symlinkSync('../plugins/cedarloom-good/skills/good', join(dir, 'skills/good'));
    symlinkSync(outside, join(dir, 'skills/bad'));

    assert.throws(() => dereferenceSkills(dir), /outside repository root/);
    assert.equal(lstatSync(join(dir, 'skills/good')).isSymbolicLink(), true);
    assert.equal(lstatSync(join(dir, '.pack-symlinks.json'), { throwIfNoEntry: false }), undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});

test('lib/index.mts resolves packageRoot, skillsDir, skillPath, and referencePath safely', () => {
  assert.equal(skillsDir, join(packageRoot, 'skills'));
  assert.equal(skillPath('spec'), join(skillsDir, 'spec'));
  assert.equal(referencePath('spec', 'risk-classes.md'), join(skillsDir, 'spec', 'references', 'risk-classes.md'));
  assert.throws(() => skillPath('../escape'), /Invalid skill name/);
  assert.throws(() => referencePath('spec', '../SKILL.md'), /Invalid reference path/);
});
