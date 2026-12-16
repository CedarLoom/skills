import assert from 'node:assert/strict';
import { lstatSync, readFileSync, readlinkSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validateAgentPluginManifest, validateRepoManifests } from '../.github/scripts/manifests.mjs';
import { lintSkill, readFrontMatter, skillNameErrors } from '../.github/scripts/skill-lint.mjs';
import { referencePath, skillPath } from '../lib/index.mts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PLUGIN_DIR = join(ROOT, 'plugins/cedarloom-research');
const SKILL_DIR = join(PLUGIN_DIR, 'skills/research');
const SKILL_FILE = join(SKILL_DIR, 'SKILL.md');
const CEDARLOOM_REF = join(SKILL_DIR, 'references/cedarloom.md');

const readJson = (rel) => JSON.parse(readFileSync(join(ROOT, rel), 'utf8'));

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
  assert.match(refText, /cedarloom:gather/);
  assert.match(refText, /cedarloom:verify/);
});

test('cedarloom-research plugin manifests, marketplaces, and symlink validate without cedarloom on PATH', () => {
  const expectedVersion = readJson('.release-please-manifest.json')['.'];

  const agentManifest = readJson('plugins/cedarloom-research/plugin.json');
  assert.deepEqual(validateAgentPluginManifest(agentManifest, 'plugins/cedarloom-research/plugin.json'), []);
  assert.equal(agentManifest.name, 'cedarloom-research');
  assert.equal(agentManifest.version, expectedVersion);
  assert.equal(agentManifest.license, 'MIT');

  const claudeManifest = readJson('plugins/cedarloom-research/.claude-plugin/plugin.json');
  assert.equal(claudeManifest.name, 'cedarloom-research');
  assert.equal(claudeManifest.version, expectedVersion);
  assert.equal(claudeManifest.license, 'MIT');
  assert.equal(typeof claudeManifest.description, 'string');
  assert.ok(claudeManifest.description.length > 0);

  assert.deepEqual(validateRepoManifests(ROOT, { runCli: false }), []);

  const claudeMarket = readJson('.claude-plugin/marketplace.json');
  assert.ok(
    claudeMarket.plugins.some((p) => p.name === 'cedarloom-research' && p.source === './plugins/cedarloom-research'),
  );

  const bundleManifest = readJson('plugins/cedarloom-skills/.claude-plugin/plugin.json');
  assert.ok(bundleManifest.dependencies.includes('cedarloom-research'));

  const codexMarket = readJson('.agents/plugins/marketplace.json');
  assert.ok(
    codexMarket.plugins.some(
      (p) => p.name === 'cedarloom-research' && p.source?.source === 'local' && p.source?.path === './plugins/cedarloom-research',
    ),
  );

  const copilotMarket = readJson('.github/plugin/marketplace.json');
  assert.ok(
    copilotMarket.plugins.some(
      (p) => p.name === 'cedarloom-research' && p.version === expectedVersion && p.source === './plugins/cedarloom-research',
    ),
  );

  const releaseConfig = readJson('release-please-config.json');
  const extraPaths = releaseConfig.packages['.']['extra-files'].map((f) => f.path);
  assert.ok(extraPaths.includes('plugins/*/plugin.json'));
  assert.ok(extraPaths.includes('plugins/*/.claude-plugin/plugin.json'));

  const symlink = join(ROOT, 'skills/research');
  assert.equal(lstatSync(symlink).isSymbolicLink(), true);
  assert.equal(readlinkSync(symlink), '../plugins/cedarloom-research/skills/research');
  assert.equal(readFileSync(join(skillPath('research'), 'SKILL.md'), 'utf8'), readFileSync(SKILL_FILE, 'utf8'));
  assert.equal(readFileSync(referencePath('research', 'cedarloom.md'), 'utf8'), readFileSync(CEDARLOOM_REF, 'utf8'));
});
