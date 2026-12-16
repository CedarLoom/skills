import assert from 'node:assert/strict';
import { readFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { validateAgentPluginManifest } from '../.github/scripts/manifests.mjs';
import { lintSkill, readFrontMatter } from '../.github/scripts/skill-lint.mjs';
import { detectCedarLoom, packageRoot, referencePath, riskClassesReferencePath, skillPath } from '../lib/index.mts';

test('@cedarloom/skills exports riskClassesReferencePath pointing to the canonical risk-classes reference', () => {
  assert.equal(riskClassesReferencePath, referencePath('spec', 'risk-classes.md'));
  const canonical = join(packageRoot, 'plugins/cedarloom-spec/skills/spec/references/risk-classes.md');
  assert.equal(realpathSync(riskClassesReferencePath), realpathSync(canonical));

  const pkg = JSON.parse(readFileSync(join(packageRoot, 'package.json'), 'utf8'));
  assert.equal(pkg.exports['./references/risk-classes.md'], './skills/spec/references/risk-classes.md');
  assert.equal(realpathSync(resolve(packageRoot, pkg.exports['./references/risk-classes.md'])), realpathSync(riskClassesReferencePath));

  const content = readFileSync(riskClassesReferencePath, 'utf8');
  assert.match(content, /^# Risk classes\b/m);
  assert.match(content, /Risk: <routine\|elevated\|critical> \(<reason>\)/);
  assert.match(content, /\*\*Critical\*\*:/);
  assert.match(content, /\*\*Elevated\*\*:/);
  assert.match(content, /\*\*Routine\*\*:/);
  assert.doesNotMatch(content, /sensitivePaths|cedarloom\.json|\baway\b/i);
});

test('spec skill owns all required references and passes Agent Skills lint', () => {
  const dir = skillPath('spec');
  const lint = lintSkill(dir);
  assert.deepEqual(lint.errors, []);
  assert.deepEqual(lint.warnings, []);

  for (const ref of ['risk-classes.md', 'settle.md', 'acceptance.md', 'cedarloom.md']) {
    const file = referencePath('spec', ref);
    assert.ok(readFileSync(file, 'utf8').trim().length > 0, `expected non-empty ${ref}`);
  }

  const settle = readFileSync(referencePath('spec', 'settle.md'), 'utf8');
  assert.match(settle, /\*\*Goal\*\*:/);
  assert.match(settle, /\*\*Scope\*\*:/);
  assert.match(settle, /\*\*Acceptance criteria\*\*:/);
  assert.match(settle, /\*\*Risks\*\*:/);
  assert.doesNotMatch(settle, /text\.mts/);

  const acceptance = readFileSync(referencePath('spec', 'acceptance.md'), 'utf8');
  assert.match(acceptance, /\| Instrument \|/);
  assert.match(acceptance, /\| Wrong implementation rejected \|/);
  assert.match(acceptance, /\| Where observed \|/);

  const cedarloom = readFileSync(referencePath('spec', 'cedarloom.md'), 'utf8');
  assert.match(cedarloom, /sensitivePaths/);
  assert.match(cedarloom, /cedarloom\.json/);
  assert.match(cedarloom, /away/i);
  assert.match(cedarloom, /cedarloom:verify/);
});

test('spec SKILL.md loads standalone without cedarloom on PATH', () => {
  assert.equal(detectCedarLoom({ pathEnv: '' }), null);

  const skillText = readFileSync(join(skillPath('spec'), 'SKILL.md'), 'utf8');
  const fm = readFrontMatter(skillText);
  assert.equal('error' in fm, false);
  assert.equal(fm.fields.name, 'spec');

  for (const ref of ['references/risk-classes.md', 'references/settle.md', 'references/acceptance.md', 'references/cedarloom.md']) {
    assert.ok(skillText.includes(`(${ref})`), `SKILL.md must link ${ref}`);
  }
  assert.match(skillText, /When CedarLoom is active.*cedarloom\.md/);
  const cedarloomLoad = skillText.indexOf('When CedarLoom is active');
  const initialRisk = skillText.indexOf('initial `Risk:` line');
  const shortcut = skillText.indexOf('needs no spec');
  const firstStep = skillText.indexOf('1. **Questions.**');
  assert.ok(cedarloomLoad >= 0 && cedarloomLoad < initialRisk, 'CedarLoom risk floors load before the initial Risk line');
  assert.ok(initialRisk < shortcut && shortcut < firstStep, 'initial Risk line and routine shortcut precede the steps');
  assert.doesNotMatch(skillText, /\.\.\/workflow\//);
});

test('cedarloom-spec plugin manifests are valid and match release version', () => {
  const rp = JSON.parse(readFileSync(join(packageRoot, '.release-please-manifest.json'), 'utf8'));
  const expectedVersion = rp['.'];

  const portable = JSON.parse(readFileSync(join(packageRoot, 'plugins/cedarloom-spec/plugin.json'), 'utf8'));
  assert.deepEqual(validateAgentPluginManifest(portable, 'plugins/cedarloom-spec/plugin.json'), []);
  assert.equal(portable.name, 'cedarloom-spec');
  assert.equal(portable.version, expectedVersion);

  const claude = JSON.parse(readFileSync(join(packageRoot, 'plugins/cedarloom-spec/.claude-plugin/plugin.json'), 'utf8'));
  assert.equal(claude.name, 'cedarloom-spec');
  assert.equal(claude.version, expectedVersion);
});
