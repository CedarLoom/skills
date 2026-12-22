import assert from 'node:assert/strict';
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readFrontMatter } from '../skills/audit/scripts/lint.mts';

const SKILLS = fileURLToPath(new URL('../skills', import.meta.url));
const names = readdirSync(SKILLS, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);

test('no skill starts by itself', () => {
  assert.ok(names.length > 0);
  for (const name of names) assert.equal(readFrontMatter(readFileSync(join(SKILLS, name, 'SKILL.md'), 'utf8')).fields['disable-model-invocation'], 'true', name);
});

test('a skill names the file of another skill, and that file exists', () => {
  const used = names.flatMap((name) =>
    readdirSync(join(SKILLS, name), { recursive: true })
      .filter((file) => file.endsWith('.md'))
      .flatMap((file) => [...readFileSync(join(SKILLS, name, file), 'utf8').matchAll(/`<[^>]+>\/\.\.\/([a-z-]+\/[\w./-]+\.md)`/g)].map((m) => `${name}: ${m[1]}`)));
  for (const use of used) assert.ok(lstatSync(join(SKILLS, use.split(': ')[1])).isFile(), use);
  for (const use of ['refine: shape/SKILL.md', 'spec: shape/SKILL.md', 'maintain: audit/SKILL.md', 'restructure: maintain/references/tools.md', 'restructure: refine/SKILL.md', 'refine: spec/references/risk-classes.md', 'shape: refine/SKILL.md', 'spec: refine/SKILL.md', 'scout: refine/references/trackers.md'])
    assert.ok(used.includes(use), use);
});
