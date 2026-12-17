import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validateRepoManifests } from '../.github/scripts/manifests.mjs';
import { lintSkill, readFrontMatter, skillNameErrors } from '../.github/scripts/skill-lint.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SKILL_DIR = join(ROOT, 'skills/research');
const SKILL_FILE = join(SKILL_DIR, 'SKILL.md');
const CEDARLOOM_REF = join(SKILL_DIR, 'references/cedarloom.md');

test('research skill passes Agent Skills spec lint with short name and no warnings', () => {
  const result = lintSkill(SKILL_DIR);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(skillNameErrors([SKILL_DIR]), []);

  const fm = readFrontMatter(readFileSync(SKILL_FILE, 'utf8'));
  assert.equal(fm.fields.name, 'research');
});

test('standalone SKILL.md has no unconditional CedarLoom references and links references/cedarloom.md conditionally', () => {
  const skillText = readFileSync(SKILL_FILE, 'utf8');
  const lines = skillText.split(/\r?\n/);

  const conditionalLines = lines.filter(
    (line) => /CedarLoom:\s*active\b/.test(line) && /\[[^\]]*\]\(references\/cedarloom\.md\)/.test(line),
  );
  assert.equal(
    conditionalLines.length,
    1,
    'SKILL.md must contain exactly one conditional pointer line gating references/cedarloom.md on "CedarLoom: active"',
  );

  const withoutConditional = lines
    .filter((line) => !conditionalLines.includes(line))
    .join('\n');

  for (const forbidden of [/\bcedarloom\b/i, /\bworkflow\b/i, /\blight\b/i, /\bverif(?:y|ier)\b/i]) {
    assert.doesNotMatch(
      withoutConditional,
      forbidden,
      `standalone SKILL.md must not reference ${forbidden} outside the conditional pointer`,
    );
  }

  const refText = readFileSync(CEDARLOOM_REF, 'utf8');
  assert.match(refText, /CedarLoom:\s*active/);
  assert.match(refText, /cedarloom:workflow/);
  assert.match(refText, /\blight\b/);
  assert.match(refText, /cedarloom:research/);
  assert.match(refText, /cedarloom:verify/);
});

test('the repository validates as one plugin', () => {
  assert.deepEqual(validateRepoManifests(ROOT, { runCli: false }), []);
});
