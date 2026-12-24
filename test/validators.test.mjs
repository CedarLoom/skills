import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { unusedExports } from '../.github/scripts/exports-check.mjs';
import { importErrors, scanImports } from '../.github/scripts/imports-check.mjs';
import { validateAgentPluginManifest, validateCodexMarketplace, validateRepoManifests } from '../.github/scripts/manifests.mjs';
import { lintSkill, skillNameErrors } from '../.github/scripts/skill-lint.mjs';
import { tsconfigErrors } from '../.github/scripts/tsconfig-check.mjs';

test('validateAgentPluginManifest enforces Agent Plugins 1.0 closed schema', () => {
  const valid = {
    $schema: 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json',
    name: 'cedarloom-skills',
    version: '0.1.0',
    description: 'Portable skills.',
    author: { name: 'CedarLoom', url: 'https://github.com/CedarLoom' },
    license: 'MIT',
  };
  assert.deepEqual(validateAgentPluginManifest(valid), []);

  const bad = { ...valid, unknownKey: true, name: 'Bad--Name' };
  const errs = validateAgentPluginManifest(bad);
  assert.ok(errs.some((e) => e.includes('unrecognized key "unknownKey"')));
  assert.ok(errs.some((e) => e.includes('name must be')));
});

test('validateCodexMarketplace enforces strict keys and existing local path', () => {
  const dir = mkdtempSync(join(tmpdir(), 'skills-codex-market-'));
  try {
    const valid = {
      name: 'cedarloom-skills',
      interface: { displayName: 'CedarLoom Skills' },
      plugins: [{
        name: 'cedarloom-skills',
        source: { source: 'local', path: '.' },
        policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' },
        category: 'Development',
      }],
    };
    assert.deepEqual(validateCodexMarketplace(valid, dir), []);

    const bad = {
      ...valid,
      extraTop: 1,
      plugins: [{
        name: 'cedarloom-skills',
        description: 'not allowed in strict codex entry',
        source: { source: 'local', path: './plugins/missing' },
        policy: { installation: 'INVALID' },
      }],
    };
    const errs = validateCodexMarketplace(bad, dir);
    assert.ok(errs.some((e) => e.includes('unrecognized key "extraTop"')));
    assert.ok(errs.some((e) => e.includes('unrecognized key "description"')));
    assert.ok(errs.some((e) => e.includes('does not exist')));
    assert.ok(errs.some((e) => e.includes('invalid policy.installation')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('validateRepoManifests enforces the cedarloom-skills plugin name across root manifests and marketplaces', () => {
  const dir = mkdtempSync(join(tmpdir(), 'skills-repo-manifests-'));
  try {
    mkdirSync(join(dir, '.claude-plugin'), { recursive: true });
    mkdirSync(join(dir, '.codex-plugin'), { recursive: true });
    mkdirSync(join(dir, '.agents/plugins'), { recursive: true });
    mkdirSync(join(dir, '.github/plugin'), { recursive: true });
    mkdirSync(join(dir, 'skills/demo'), { recursive: true });
    writeFileSync(join(dir, '.release-please-manifest.json'), '{"." : "0.2.0"}\n');
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: '@cedarloom/skills', version: '0.2.0' }));
    writeFileSync(join(dir, 'plugin.json'), JSON.stringify({
      $schema: 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json',
      name: 'cl',
      version: '0.2.0',
      description: 'Demo.',
      license: 'MIT',
    }));
    writeFileSync(join(dir, '.claude-plugin/plugin.json'), JSON.stringify({
      name: 'cedarloom-skills',
      version: '0.2.0',
      description: 'Demo.',
      license: 'MIT',
    }));
    writeFileSync(join(dir, '.codex-plugin/plugin.json'), JSON.stringify({
      name: 'skills',
      version: '0.2.0',
      skills: './skills/',
    }));
    writeFileSync(join(dir, '.claude-plugin/marketplace.json'), JSON.stringify({
      name: 'cedarloom-skills',
      owner: { name: 'CedarLoom' },
      plugins: [{ name: 'cedarloom-skills', source: './' }, { name: 'extra', source: './' }],
    }));
    writeFileSync(join(dir, '.agents/plugins/marketplace.json'), JSON.stringify({
      name: 'cedarloom-skills',
      plugins: [{ name: 'cedarloom-skills', source: { source: 'local', path: '.' } }],
    }));
    writeFileSync(join(dir, '.github/plugin/marketplace.json'), JSON.stringify({
      name: 'cedarloom-skills',
      owner: { name: 'CedarLoom' },
      plugins: [{ name: 'cedarloom-skills', description: 'Demo.', version: '0.2.0', source: '.' }],
    }));
    writeFileSync(join(dir, 'skills/demo/SKILL.md'), '---\nname: demo\ndescription: "Demo."\n---\n');

    const errs = validateRepoManifests(dir, { runCli: false });
    assert.ok(errs.some((e) => e.includes('plugin.json: name must be "cedarloom-skills"')));
    assert.ok(errs.some((e) => e.includes('.codex-plugin/plugin.json: name must be "cedarloom-skills"')));
    assert.ok(errs.some((e) => e.includes('.claude-plugin/marketplace.json: plugins must list only "cedarloom-skills"')));

    writeFileSync(join(dir, 'plugin.json'), JSON.stringify({
      $schema: 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json',
      name: 'cedarloom-skills',
      version: '0.2.0',
      description: 'Demo.',
      license: 'MIT',
    }));
    writeFileSync(join(dir, '.codex-plugin/plugin.json'), JSON.stringify({
      name: 'cedarloom-skills',
      version: '0.2.0',
      skills: './skills/',
    }));
    writeFileSync(join(dir, '.claude-plugin/marketplace.json'), JSON.stringify({
      name: 'cedarloom-skills',
      owner: { name: 'CedarLoom' },
      plugins: [{ name: 'cedarloom-skills', source: './' }],
    }));
    assert.deepEqual(validateRepoManifests(dir, { runCli: false }), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('importErrors allows node:* and same-skill relative imports, rejects external, cross-skill, and root lib/ imports from skill scripts', () => {
  assert.deepEqual(
    importErrors('skills/audit/scripts/token-budget.mts', `
      import { readFileSync } from 'node:fs';
      import { repoFiles } from './lib/git.mts';
      import { help } from './lib/help.mts';
      import { localHelper } from './local.mts';
    `),
    [],
  );

  const bad = importErrors('skills/audit/scripts/token-budget.mts', `
    import yaml from 'yaml';
    import { GIT } from '../../../lib/git.mts';
    import { x } from '../../scout/scripts/scout.mts';
  `);
  assert.equal(bad.length, 3);
  assert.ok(bad[0].includes('disallowed external import "yaml"'));
  assert.ok(bad[1].includes('crosses skill boundary to "lib/git.mts"'));
  assert.ok(bad[2].includes('must stay in skills/audit/'));

  const badLib = importErrors('lib/git.mts', `import { x } from '../skills/a.mts';`);
  assert.equal(badLib.length, 1);
  assert.ok(badLib[0].includes('lib/ module imports outside lib/'));

  const load = "createRequire(import.meta.url)('cross-spawn');";
  for (const helper of ['lib/start.mts', 'skills/audit/scripts/lib/start.mts']) assert.deepEqual(importErrors(helper, load), []);
  for (const other of ['lib/git.mts', 'skills/audit/scripts/start.mts', 'hooks/start.mts']) assert.equal(importErrors(other, load).length, 1, other);
});

test('scanImports enforces byte-for-byte parity between scripts/lib/ copies and canonical root lib/', () => {
  const dir = mkdtempSync(join(tmpdir(), 'skills-synced-lib-'));
  try {
    mkdirSync(join(dir, 'lib'), { recursive: true });
    mkdirSync(join(dir, 'skills/demo/scripts/lib'), { recursive: true });
    writeFileSync(join(dir, 'lib/help.mts'), 'export const help = () => true;\n');
    writeFileSync(join(dir, 'skills/demo/scripts/lib/help.mts'), 'export const help = () => true;\n');
    writeFileSync(join(dir, 'skills/demo/scripts/tool.mts'), "import { help } from './lib/help.mts';\nhelp();\n");

    assert.deepEqual(scanImports(dir).errors, []);

    // Drift from canonical lib/help.mts fails.
    writeFileSync(join(dir, 'skills/demo/scripts/lib/help.mts'), 'export const help = () => false;\n');
    const drifted = scanImports(dir).errors;
    assert.ok(drifted.some((e) => e.includes('differs from canonical lib/help.mts')));

    // Extra file with no canonical owner in root lib/ fails.
    writeFileSync(join(dir, 'skills/demo/scripts/lib/help.mts'), 'export const help = () => true;\n');
    writeFileSync(join(dir, 'skills/demo/scripts/lib/extra.mts'), 'export const extra = 1;\n');
    const orphan = scanImports(dir).errors;
    assert.ok(orphan.some((e) => e.includes('no canonical helper at lib/extra.mts')));

    // Dangling symlink in scripts/lib/ reports a clean error instead of throwing ENOENT.
    rmSync(join(dir, 'skills/demo/scripts/lib/extra.mts'));
    rmSync(join(dir, 'skills/demo/scripts/lib/help.mts'));
    symlinkSync(join(dir, 'does-not-exist.mts'), join(dir, 'skills/demo/scripts/lib/help.mts'));
    const dangling = scanImports(dir).errors;
    assert.ok(dangling.some((e) => e.includes('must be a regular synced copy of lib/help.mts, not a symlink')));

    // Symlinked scripts/lib directory is rejected rather than skipped.
    rmSync(join(dir, 'skills/demo/scripts/lib'), { recursive: true, force: true });
    symlinkSync(join(dir, 'lib'), join(dir, 'skills/demo/scripts/lib'));
    const linkedDir = scanImports(dir).errors;
    assert.ok(linkedDir.some((e) => e.includes('must be a directory of regular synced copies, not a symlink')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('lintSkill validates Agent Skills layout, front matter, references, openai.yaml and --help', () => {
  const dir = mkdtempSync(join(tmpdir(), 'skills-lint-test-'));
  try {
    const skillDir = join(dir, 'demo-skill');
    mkdirSync(join(skillDir, 'agents'), { recursive: true });
    mkdirSync(join(skillDir, 'references'), { recursive: true });
    mkdirSync(join(skillDir, 'scripts'), { recursive: true });

    writeFileSync(
      join(skillDir, 'SKILL.md'),
      '---\nname: demo-skill\ndescription: "Runs a demo check. Use when testing skill validation."\n---\n# Demo\n\nSee [guide](references/guide.md).\n',
    );
    writeFileSync(join(skillDir, 'references/guide.md'), '# Guide\n\nBack to [SKILL.md](../SKILL.md).\n');
    writeFileSync(
      join(skillDir, 'agents/openai.yaml'),
      'interface:\n  display_name: "Demo Skill"\n  short_description: "Runs a demo check."\npolicy:\n  allow_implicit_invocation: true\n',
    );
    writeFileSync(
      join(skillDir, 'scripts/tool.mts'),
      '// Usage: node tool.mts\nif (process.argv[2] === "--help") { console.log("Usage: node tool.mts"); process.exit(0); }\n',
    );

    const ok = lintSkill(skillDir);
    assert.deepEqual(ok.errors, []);

    // A user-only skill needs no trigger sentence, as no model reads its description to pick it.
    writeFileSync(join(skillDir, 'SKILL.md'), '---\nname: demo-skill\ndescription: "Runs a demo check."\ndisable-model-invocation: true\n---\n# Demo\n\nSee [guide](references/guide.md).\n');
    assert.deepEqual(lintSkill(skillDir).errors, [`${join(skillDir, 'agents/openai.yaml')}: needs policy.allow_implicit_invocation: false`]);

    // Add a disallowed file and break description to confirm errors trigger.
    writeFileSync(join(skillDir, 'extra.txt'), 'nope');
    writeFileSync(join(skillDir, 'SKILL.md'), '---\nname: wrong\ndescription: "Helps you do things."\n---\n# Demo\n');
    const bad = lintSkill(skillDir);
    assert.ok(bad.errors.some((e) => e.includes('name "wrong" differs from the folder "demo-skill"')));
    assert.ok(bad.errors.some((e) => e.includes('Use when')));
    assert.ok(bad.errors.some((e) => e.includes('third person')));
    assert.ok(bad.errors.some((e) => e.includes('a skill folder holds only')));

    assert.ok(skillNameErrors(['plugins/a/skills/review']).some((e) => e.includes('built-in command')));
    assert.ok(skillNameErrors(['plugins/a/skills/foo', 'plugins/b/skills/foo']).some((e) => e.includes('used by')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('tsconfigErrors enforces strict and required extra flags', () => {
  const dir = mkdtempSync(join(tmpdir(), 'skills-tsconfig-test-'));
  try {
    const good = join(dir, 'tsconfig.json');
    writeFileSync(good, JSON.stringify({
      compilerOptions: {
        strict: true,
        noUncheckedIndexedAccess: true,
        exactOptionalPropertyTypes: true,
        noImplicitOverride: true,
        noFallthroughCasesInSwitch: true,
      },
    }));
    assert.deepEqual(tsconfigErrors(good, dir), []);

    const bad = join(dir, 'tsconfig.bad.json');
    writeFileSync(bad, JSON.stringify({ compilerOptions: { strict: true, noImplicitAny: false } }));
    const errs = tsconfigErrors(bad, dir);
    assert.ok(errs.some((e) => e.includes('noImplicitAny')));
    assert.ok(errs.some((e) => e.includes('noUncheckedIndexedAccess')));
    assert.ok(errs.some((e) => e.includes('exactOptionalPropertyTypes')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('unusedExports counts an import of a synced copy for its lib/ original and reports an export nobody imports', () => {
  const files = new Map([
    ['lib/a.mts', 'export const used = 1;\nexport function unused() {}\n'],
    ['skills/x/scripts/lib/a.mts', 'export const used = 1;\nexport function unused() {}\n'],
    ['skills/x/scripts/run.mts', "import {\n  used,\n} from './lib/a.mts';\n// import { unused } from './lib/a.mts';\n"],
  ]);
  assert.deepEqual(unusedExports(files), ['lib/a.mts: unused']);
});
