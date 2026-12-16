import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validateAgentPluginManifest } from '../.github/scripts/manifests.mjs';
import { lintSkill, readFrontMatter } from '../.github/scripts/skill-lint.mjs';
import { packageRoot, referencePath, skillPath } from '../lib/index.mts';
import {
  BadInput,
  buildTrackerCommands,
  detectMode,
  parseTicketRef,
  readyCheck,
} from '../plugins/cedarloom-refine/skills/refine/scripts/refine.mts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SKILL_DIR = join(ROOT, 'plugins/cedarloom-refine/skills/refine');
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
  assert.match(r.stdout, /node refine\.mts tracker/);
  assert.match(r.stdout, /node refine\.mts mode/);
});

test('readyCheck accepts valid S and M specs (inline and form headings)', () => {
  const res = readyCheck(VALID_SPEC);
  assert.equal(res.ok, true);
  assert.deepEqual(res.problems, []);
  assert.deepEqual(res.warnings, []);
  assert.equal(res.size, 'M');
  assert.equal(res.needsSplit, false);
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

test('readyCheck flags missing Check:, >4 Done when items, Size L split requirement, and missing Goal', () => {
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
    '**Goal:** Ship five deliverables at once.',
    '**Done when:**',
    '- Item 1. Check: `npm test`',
    '- Item 2. Check: `npm test`',
    '- Item 3. Check: `npm test`',
    '- Item 4. Check: `npm test`',
    '- Item 5. Check: `npm test`',
    '**Risk:** elevated (broad change)',
    '**Size:** M',
  ].join('\n');
  const r2 = readyCheck(tooMany);
  assert.equal(r2.ok, false);
  assert.ok(r2.problems.some((p) => p.includes('done: 5 items, not 1 to 4')));

  const sizeL = VALID_SPEC.replace('**Size:** M', '**Size:** L');
  const r3 = readyCheck(sizeL);
  assert.equal(r3.ok, false);
  assert.equal(r3.needsSplit, true);
  assert.ok(r3.problems.some((p) => p.includes('size: L must be split into S or M tickets with explicit blocked-by edges')));

  const sizeLWithReason = VALID_SPEC.replace('**Size:** M', '**Size:** L (spans three subsystems)');
  const r3b = readyCheck(sizeLWithReason);
  assert.equal(r3b.ok, false);
  assert.equal(r3b.needsSplit, true);
  assert.ok(r3b.problems.some((p) => p.includes('must be split into S or M tickets with explicit blocked-by edges')));

  const sizeXL = VALID_SPEC.replace('**Size:** M', '**Size:** XL');
  const r3c = readyCheck(sizeXL);
  assert.equal(r3c.ok, false);
  assert.equal(r3c.needsSplit, true);

  const missingGoal = VALID_SPEC.replace(/\*\*Goal:\*\*[^\n]+/, '');
  const r4 = readyCheck(missingGoal);
  assert.equal(r4.ok, false);
  assert.ok(r4.problems.some((p) => p.includes('goal: missing Goal')));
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

test('parseTicketRef and buildTrackerCommands cover gh, glab, tea, fj, az, acli, Linear and pasted text', () => {
  // GitHub
  const ghRef = parseTicketRef('https://github.com/CedarLoom/skills/issues/8');
  assert.equal(ghRef.tracker, 'gh');
  assert.equal(ghRef.repo, 'CedarLoom/skills');
  assert.equal(ghRef.number, 8);
  const ghPlan = buildTrackerCommands(ghRef, { bodyFile: '/tmp/body.md', title: 'Refine', blocker: '7' });
  assert.equal(ghPlan.commands.length, 4);
  assert.deepEqual(ghPlan.commands[0].args, ['issue', 'view', '8', '--repo', 'CedarLoom/skills', '--json', 'number,title,body,state,labels,comments,url']);
  assert.deepEqual(ghPlan.commands[1].args, ['issue', 'edit', '8', '--repo', 'CedarLoom/skills', '--body-file', '/tmp/body.md', '--title', 'Refine']);
  assert.deepEqual(ghPlan.commands[2].args, ['issue', 'create', '--repo', 'CedarLoom/skills', '--title', 'Refine', '--body-file', '/tmp/body.md']);
  assert.deepEqual(ghPlan.commands[3].args, ['api', '-X', 'POST', 'repos/CedarLoom/skills/issues/8/dependencies/blocked_by', '-F', 'issue_id=<blocker-issue-id>']);
  assert.match(ghPlan.commands[3].note ?? '', /repos\/CedarLoom\/skills\/issues\/7/);

  // Self-hosted GitHub Enterprise
  const gheRef = parseTicketRef('https://github.corp.example/org/app/issues/3');
  const gheBlock = buildTrackerCommands(gheRef, { action: 'block', blocker: '2' });
  assert.ok(gheBlock.commands[0].args.includes('--hostname'));
  assert.ok(gheBlock.commands[0].args.includes('github.corp.example'));

  // GitLab (nested group)
  const glRef = parseTicketRef('https://gitlab.com/acme/platform/api/-/issues/19');
  assert.equal(glRef.tracker, 'glab');
  assert.equal(glRef.repo, 'acme/platform/api');
  const glEdit = buildTrackerCommands(glRef, { action: 'edit', bodyFile: '/tmp/gl.md' });
  assert.deepEqual(glEdit.commands[0].args, ['issue', 'update', '19', '--repo', 'acme/platform/api', '--description-file', '/tmp/gl.md']);
  const glCreate = buildTrackerCommands(glRef, { action: 'create', title: 'Split', bodyFile: '/tmp/gl.md' });
  assert.deepEqual(glCreate.commands[0].args, ['issue', 'create', '--repo', 'acme/platform/api', '--title', 'Split', '--description-file', '/tmp/gl.md']);
  const glBlock = buildTrackerCommands(glRef, { action: 'block', blocker: '18' });
  assert.equal(glBlock.commands[0].program, 'glab');
  assert.ok(glBlock.commands[0].args.includes('projects/acme%2Fplatform%2Fapi/issues/19/links'));
  assert.ok(glBlock.commands[0].args.includes('link_type=is_blocked_by'));

  // Gitea (tea) and Forgejo (fj)
  const teaRef = parseTicketRef('https://gitea.com/org/repo/issues/5');
  assert.equal(teaRef.tracker, 'tea');
  assert.equal(buildTrackerCommands(teaRef, { action: 'view' }).commands[0].program, 'tea');

  const fjRef = parseTicketRef('https://codeberg.org/org/repo/issues/11');
  assert.equal(fjRef.tracker, 'fj');
  const fjEdit = buildTrackerCommands(fjRef, { action: 'edit', bodyFile: '/tmp/b.md' });
  assert.deepEqual(fjEdit.commands[0].args, ['issue', 'edit', '11', '--repo', 'org/repo', '--body-file', '/tmp/b.md']);

  // Azure DevOps (az)
  const azRef = parseTicketRef('https://dev.azure.com/contoso/core/_workitems/edit/77');
  assert.equal(azRef.tracker, 'az');
  assert.equal(azRef.orgUrl, 'https://dev.azure.com/contoso');
  assert.equal(azRef.project, 'core');
  const azBlock = buildTrackerCommands(azRef, { action: 'block', blocker: '70' });
  assert.equal(azBlock.commands[0].program, 'az');
  assert.ok(azBlock.commands[0].args.includes('Predecessor'));
  assert.ok(azBlock.commands[0].args.includes('70'));

  const abRef = parseTicketRef('AB#88');
  assert.equal(abRef.tracker, 'az');
  assert.equal(abRef.number, 88);

  // Jira (acli)
  const jiraRef = parseTicketRef('https://acme.atlassian.net/browse/ENG-101');
  assert.equal(jiraRef.tracker, 'acli');
  assert.equal(jiraRef.key, 'ENG-101');
  const jiraBlock = buildTrackerCommands(jiraRef, { action: 'block', blocker: 'ENG-99' });
  assert.deepEqual(jiraBlock.commands[0].args, ['jira', 'workitem', 'link', 'create', '--out', 'ENG-99', '--in', 'ENG-101', '--type', 'Blocks']);
  const jiraBlockUrl = buildTrackerCommands(jiraRef, { action: 'block', blocker: 'https://acme.atlassian.net/browse/ENG-98' });
  assert.deepEqual(jiraBlockUrl.commands[0].args, ['jira', 'workitem', 'link', 'create', '--out', 'ENG-98', '--in', 'ENG-101', '--type', 'Blocks']);
  const jiraBlockInt = buildTrackerCommands(jiraRef, { action: 'block', blocker: '97' });
  assert.deepEqual(jiraBlockInt.commands[0].args, ['jira', 'workitem', 'link', 'create', '--out', 'ENG-97', '--in', 'ENG-101', '--type', 'Blocks']);

  // Linear URL and pasted text
  const linearRef = parseTicketRef('https://linear.app/acme/issue/ENG-55/add-refine');
  assert.equal(linearRef.tracker, 'pasted');
  assert.equal(linearRef.platform, 'linear');
  assert.deepEqual(buildTrackerCommands(linearRef).commands, []);

  const pastedRef = parseTicketRef('Raw ticket:\nFix login redirect bug');
  assert.equal(pastedRef.tracker, 'pasted');
  assert.deepEqual(buildTrackerCommands(pastedRef).commands, []);
});

test('parseTicketRef rejects unsafe URLs, traversal, flag injection and mismatched hints', () => {
  for (const bad of [
    'http://github.com/a/b/issues/1',
    'https://user:secret@github.com/a/b/issues/1',
    'https://github.com/owner/repo/issues/1%ZZ',
    '../evil/repo#1',
    'a/..#1',
    '--flag#1',
    'owner/repo#0',
    'not-a-ticket',
  ]) {
    assert.throws(() => parseTicketRef(bad), BadInput, bad);
  }
  assert.throws(() => parseTicketRef('https://github.com/a/b/issues/1', 'acli'), BadInput);
  assert.throws(() => parseTicketRef('PROJ-12', 'gh'), BadInput);
  assert.throws(() => parseTicketRef('hello world', 'gh'), BadInput);
  assert.throws(() => parseTicketRef('pasted', 'gh'), BadInput);
  assert.throws(() => parseTicketRef('', 'gh'), BadInput);
  assert.throws(() => buildTrackerCommands(parseTicketRef('owner/repo#8'), { action: 'block', blocker: 'not a ref' }), BadInput);
  assert.throws(() => buildTrackerCommands(parseTicketRef('owner/repo#8'), { action: 'block', blocker: 'pasted' }), BadInput);
});

test('isolated copy of refine skill runs standalone without repository lib/ or cedarloom on PATH', () => {
  withTempDir('refine-isolated-', (dir) => {
    const isolated = join(dir, 'refine');
    cpSync(SKILL_DIR, isolated, { recursive: true });
    const script = join(isolated, 'scripts/refine.mts');
    const validFile = join(dir, 'valid.md');
    const badFile = join(dir, 'bad.md');
    writeFileSync(validFile, VALID_SPEC);
    writeFileSync(badFile, VALID_SPEC.replace('**Size:** M', '**Size:** L'));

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
    assert.equal(failJson.needsSplit, true);

    const trackerRes = runRefineCli(script, ['tracker', 'CedarLoom/skills#8', '--action', 'view', '--json'], { cwd: dir, pathEnv: '' });
    assert.equal(trackerRes.status, 0, trackerRes.stderr);
    const trackerJson = JSON.parse(trackerRes.stdout);
    assert.equal(trackerJson.ref.tracker, 'gh');
    assert.equal(trackerJson.commands[0].program, 'gh');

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
      '#!/bin/sh\necho \'{"version":"0.9.0","features":["issue","ready-check"],"providers":{"issues":"github"}}\'\n',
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

test('cedarloom-refine plugin manifests, SKILL.md and references pass validation', () => {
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

  const rp = JSON.parse(readFileSync(join(packageRoot, '.release-please-manifest.json'), 'utf8'));
  const expectedVersion = rp['.'];
  const portable = JSON.parse(readFileSync(join(packageRoot, 'plugins/cedarloom-refine/plugin.json'), 'utf8'));
  assert.deepEqual(validateAgentPluginManifest(portable, 'plugins/cedarloom-refine/plugin.json'), []);
  assert.equal(portable.name, 'cedarloom-refine');
  assert.equal(portable.version, expectedVersion);

  const claude = JSON.parse(readFileSync(join(packageRoot, 'plugins/cedarloom-refine/.claude-plugin/plugin.json'), 'utf8'));
  assert.equal(claude.name, 'cedarloom-refine');
  assert.equal(claude.version, expectedVersion);
});
