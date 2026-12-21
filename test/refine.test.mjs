import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { lintSkill, readFrontMatter } from '../.github/scripts/skill-lint.mjs';
import {
  BadInput,
  detectMode,
  readyCheck,
} from '../skills/refine/scripts/refine.mts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SKILL_DIR = join(ROOT, 'skills/refine');
const skillPath = (skill) => join(ROOT, 'skills', skill);
const referencePath = (skill, file) => join(skillPath(skill), 'references', file);
const REFINE_SCRIPT = join(SKILL_DIR, 'scripts/refine.mts');

const VALID_SPEC = [
  '**Goal:** Add a standalone ready-check validator and tracker adapter for single-ticket refinement.',
  '',
  '**Done when:**',
  '- Ready-check validates goal, checks, size and word count. Check: `node --test test/refine.test.mjs`',
  '- Skill manifests and lint checks pass. Check: `node .github/scripts/check.mjs`',
  '',
  '**Risk:** elevated (adds new plugin and updates host manifests)',
  '',
  '**Size:** M',
  '',
  '**Not in scope:** Multi-issue backlog passes.',
  '',
  '**Links:** Plan CedarLoom/cedarloom#1696.',
].join('\n');

function withTempDir(prefix, fn) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function runRefineCli(scriptPath, args, { cwd = ROOT, pathEnv = '' } = {}) {
  const env = { ...process.env, PATH: pathEnv };
  return spawnSync(process.execPath, [scriptPath, ...args], {
    cwd,
    env,
    encoding: 'utf8',
    timeout: 30_000,
    killSignal: 'SIGKILL',
    windowsHide: true,
  });
}

test('refine.mts --help exits 0 and prints usage without cedarloom on PATH', () => {
  const r = runRefineCli(REFINE_SCRIPT, ['--help']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Usage: node refine\.mts ready-check/);
  assert.match(r.stdout, /node refine\.mts mode/);
});

test('readyCheck accepts valid S and M specs (inline and form headings)', () => {
  const res = readyCheck(VALID_SPEC);
  assert.equal(res.ok, true);
  assert.deepEqual(res.problems, []);
  assert.deepEqual(res.warnings, []);
  assert.equal(res.size, 'M');
  assert.equal(res.doneCount, 2);
  assert.deepEqual(res.checks, ['node --test test/refine.test.mjs', 'node .github/scripts/check.mjs']);
  assert.deepEqual(res.risk, { level: 'elevated', raw: 'elevated (adds new plugin and updates host manifests)' });

  const formSpec = [
    '### Goal',
    'Fix nil check in parser.',
    '',
    '### Done when',
    '1. Empty input returns a clean error. Check: `node --test test/parser.test.mjs`',
    '',
    '### Risk',
    'routine (local parser fix)',
    '',
    '### Size',
    'S',
  ].join('\n');
  const formRes = readyCheck(formSpec);
  assert.equal(formRes.ok, true);
  assert.equal(formRes.size, 'S');
  assert.equal(formRes.risk?.level, 'routine');
  assert.equal(formRes.doneCount, 1);
});

test('readyCheck flags missing Check:, more than 6 Done when items, Size L split requirement, and missing Goal', () => {
  const missingCheck = [
    '**Goal:** Ship parser fix.',
    '**Done when:**',
    '- Parser handles empty input cleanly.',
    '**Risk:** routine (local)',
    '**Size:** S',
  ].join('\n');
  const r1 = readyCheck(missingCheck);
  assert.equal(r1.ok, false);
  assert.ok(r1.problems.some((p) => p.includes('done[0]: no Check:')));

  const tooMany = [
    '**Goal:** Ship seven deliverables at once.',
    '**Done when:**',
    '- Item 1. Check: `npm test`',
    '- Item 2. Check: `npm test`',
    '- Item 3. Check: `npm test`',
    '- Item 4. Check: `npm test`',
    '- Item 5. Check: `npm test`',
    '- Item 6. Check: `npm test`',
    '- Item 7. Check: `npm test`',
    '**Risk:** elevated (broad change)',
    '**Size:** M',
  ].join('\n');
  const r2 = readyCheck(tooMany);
  assert.equal(r2.ok, false);
  assert.ok(r2.problems.some((p) => p.includes('done: 7 items, not 1 to 6')));

  const six = tooMany.replace('- Item 7. Check: `npm test`\n', '');
  assert.equal(readyCheck(six).ok, true);

  const sizeL = VALID_SPEC.replace('**Size:** M', '**Size:** L');
  assert.equal(readyCheck(sizeL).ok, true);

  const item = (n) => `- Item ${n}. Check: \`npm test\``;
  const withItems = (count, size) =>
    ['**Goal:** Ship a change.', '**Done when:**', ...Array.from({ length: count }, (_, n) => item(n + 1)), '**Risk:** routine (local)', `**Size:** ${size}`].join('\n');
  assert.equal(readyCheck(withItems(8, 'L')).ok, true);
  assert.ok(readyCheck(withItems(8, 'M')).problems.includes('done: 8 items, not 1 to 6 (size L takes up to 8)'));
  assert.ok(readyCheck(withItems(9, 'L')).problems.includes('done: 9 items, not 1 to 8 (cut along independent deliverables or risk classes)'));

  const sizeLWithReason = VALID_SPEC.replace('**Size:** M', '**Size:** L (spans three subsystems)');
  assert.equal(readyCheck(sizeLWithReason).ok, false);

  const sizeXL = VALID_SPEC.replace('**Size:** M', '**Size:** XL');
  assert.equal(readyCheck(sizeXL).ok, false);

  const missingGoal = VALID_SPEC.replace(/\*\*Goal:\*\*[^\n]+/, '');
  const r4 = readyCheck(missingGoal);
  assert.equal(r4.ok, false);
  assert.ok(r4.problems.some((p) => p.includes('goal: missing Goal')));
});

test('each part of a split passes readyCheck by its own size, an L part included', () => {
  const part = (size, count) =>
    ['**Goal:** Ship one part.', '**Done when:**', ...Array.from({ length: count }, (_, n) => `- Item ${n + 1}. Check: \`npm test\``), '**Risk:** routine (local)', `**Size:** ${size}`].join('\n');
  for (const [size, count] of [['S', 2], ['L', 8]]) assert.equal(readyCheck(part(size, count)).ok, true, `${size} part`);
});

test('readyCheck enforces word cap, risk class values, hygiene rules and allowed ticket refs', () => {
  const overBudget = `${VALID_SPEC}\n\n${'word '.repeat(210)}`;
  const rBudget = readyCheck(overBudget);
  assert.equal(rBudget.ok, false);
  assert.ok(rBudget.problems.some((p) => /body: \d+ words, over 200/.test(p)));

  const badRisk = VALID_SPEC.replace('**Risk:** elevated (adds new plugin and updates host manifests)', '**Risk:** high (non-standard)');
  const rRisk = readyCheck(badRisk);
  assert.equal(rRisk.ok, false);
  assert.ok(rRisk.problems.some((p) => p.includes('risk: high')));

  const noRisk = VALID_SPEC.replace(/\*\*Risk:\*\*[^\n]+\n\n/, '');
  const rNoRisk = readyCheck(noRisk);
  assert.equal(rNoRisk.ok, true);
  assert.ok(rNoRisk.warnings.some((w) => w.includes('no Risk line')));

  const dirty = [
    '**Goal:** Fix #12 \u2014 should we change the API?',
    '<!-- template guidance -->',
    '**Done when:**',
    '- Works. Check: `npm test`',
    '**Risk:** routine',
    '**Size:** S',
    '**Starts after:** not-a-date',
  ].join('\n');
  const rDirty = readyCheck(dirty);
  assert.equal(rDirty.ok, false);
  assert.ok(rDirty.problems.some((p) => p.includes('open question')));
  assert.ok(rDirty.problems.some((p) => p.includes('HTML comment')));
  assert.ok(rDirty.problems.some((p) => p.includes('em dash')));
  assert.ok(rDirty.problems.some((p) => p.includes('#12 names no repository')));
  assert.ok(rDirty.problems.some((p) => p.includes('starts after: not-a-date')));

  const multiTrackerLinks = [
    '**Goal:** Sync Azure AB#42 and GitLab group/sub/proj#9 with valid Starts after.',
    '**Done when:**',
    '- Passes check. Check: `node --test`',
    '**Risk:** routine',
    '**Size:** S',
    '**Starts after:** 2026-12-16T12:00Z, CedarLoom/skills#8',
  ].join('\n');
  assert.equal(readyCheck(multiTrackerLinks).ok, true);
});

test('isolated copy of refine skill runs standalone without repository lib/ or cedarloom on PATH', () => {
  withTempDir('refine-isolated-', (dir) => {
    const isolated = join(dir, 'refine');
    cpSync(SKILL_DIR, isolated, { recursive: true });
    const script = join(isolated, 'scripts/refine.mts');
    const validFile = join(dir, 'valid.md');
    const badFile = join(dir, 'bad.md');
    writeFileSync(validFile, VALID_SPEC);
    writeFileSync(badFile, VALID_SPEC.replace('**Size:** M', '**Size:** XL'));

    const helpRes = runRefineCli(script, ['--help'], { cwd: dir, pathEnv: '' });
    assert.equal(helpRes.status, 0, helpRes.stderr);
    assert.match(helpRes.stdout, /Usage: node refine\.mts/);

    const okRes = runRefineCli(script, ['ready-check', validFile, '--json'], { cwd: dir, pathEnv: '' });
    assert.equal(okRes.status, 0, okRes.stderr);
    const okJson = JSON.parse(okRes.stdout);
    assert.equal(okJson.ok, true);
    assert.equal(okJson.size, 'M');

    const failRes = runRefineCli(script, ['ready-check', badFile, '--json'], { cwd: dir, pathEnv: '' });
    assert.equal(failRes.status, 1, failRes.stderr);
    const failJson = JSON.parse(failRes.stdout);
    assert.equal(failJson.ok, false);

    const modeRes = runRefineCli(script, ['mode', '--json'], { cwd: dir, pathEnv: '' });
    assert.equal(modeRes.status, 0, modeRes.stderr);
    const modeJson = JSON.parse(modeRes.stdout);
    assert.equal(modeJson.mode, 'standalone');
    assert.equal(modeJson.cedarloom, null);
    assert.equal(modeJson.trackers.gh, null);

    const missingRes = runRefineCli(script, ['ready-check', join(dir, 'missing.md')], { cwd: dir, pathEnv: '' });
    assert.equal(missingRes.status, 2);
    assert.match(missingRes.stderr, /file not found/);
  });
});

test('detectMode activates cedarloom mode with a mock cedarloom binary and falls back on error', { skip: process.platform === 'win32' }, () => {
  withTempDir('refine-mock-cl-', (binDir) => {
    const mock = join(binDir, 'cedarloom');
    writeFileSync(
      mock,
      '#!/bin/sh\necho \'{"version":"0.9.0","features":{"issue":true,"ready-check":true},"providers":{"issues":"github"}}\'\n',
    );
    chmodSync(mock, 0o755);

    const active = detectMode({ pathEnv: binDir });
    assert.equal(active.mode, 'cedarloom');
    assert.equal(active.cedarloom?.version, '0.9.0');
    assert.deepEqual(active.cedarloom?.features, ['issue', 'ready-check']);

    writeFileSync(mock, '#!/bin/sh\nexit 1\n');
    chmodSync(mock, 0o755);
    const fallback = detectMode({ pathEnv: binDir });
    assert.equal(fallback.mode, 'standalone');
    assert.equal(fallback.cedarloom, null);
  });
});

test('refine SKILL.md and references pass validation', () => {
  const dir = skillPath('refine');
  const lint = lintSkill(dir);
  assert.deepEqual(lint.errors, []);
  assert.deepEqual(lint.warnings, []);

  const skillText = readFileSync(join(dir, 'SKILL.md'), 'utf8');
  const fm = readFrontMatter(skillText);
  assert.equal('error' in fm, false);
  assert.equal(fm.fields.name, 'refine');
  assert.ok(skillText.includes('(references/trackers.md)'));
  assert.ok(skillText.includes('(references/cedarloom.md)'));
  assert.match(skillText, /When CedarLoom is active.*references\/cedarloom\.md/);
  assert.match(skillText, /risk-classes\.md/);

  const clRef = readFileSync(referencePath('refine', 'cedarloom.md'), 'utf8');
  assert.match(clRef, /cedarloom issue view/);
  assert.match(clRef, /cedarloom issue edit/);
  assert.match(clRef, /cedarloom issue split/);
  assert.match(clRef, /cedarloom issue block/);
  assert.match(clRef, /cedarloom ready-check/);
  assert.match(clRef, /cedarloom ready/);

  const trackersRef = readFileSync(referencePath('refine', 'trackers.md'), 'utf8');
  for (const cli of ['gh', 'glab', 'tea', 'fj', 'az', 'acli']) {
    assert.ok(trackersRef.includes(`\`${cli}\``), `trackers.md must document ${cli}`);
  }
});
