import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { BadInput as LibBadInput, readyCheck as libReadyCheck } from '../lib/ready-check.mts';
import { BadInput as BacklogBadInput, readyCheck as backlogReadyCheck } from '../skills/backlog/scripts/backlog.mts';
import { BadInput as RefineBadInput, readyCheck as refineReadyCheck } from '../skills/refine/scripts/refine.mts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BACKLOG_SCRIPT = join(ROOT, 'skills/backlog/scripts/backlog.mts');
const REFINE_SCRIPT = join(ROOT, 'skills/refine/scripts/refine.mts');

const VALID_SPEC = [
  '**Goal:** Unify ready-check across backlog and refine.',
  '',
  '**Done when:**',
  '- Shared helper passes import checks. Check: `node .github/scripts/check.mjs --imports`',
  '- Both commands pass unit tests. Check: `node --test test/*.test.mjs`',
  '',
  '**Risk:** elevated (shared validator)',
  '',
  '**Size:** M',
  '',
  '**Links:** Issue CedarLoom/skills#39.',
].join('\n');

const FORM_SPEC = [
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

const ADJACENT_HASH_SPEC = [
  '**Goal:** Fix a/b#12/34#56 without dropping bare numbers.',
  '**Done when:**',
  '- Passes check. Check: `node --test`',
  '**Risk:** routine',
  '**Size:** S',
].join('\n');

const DOUBLE_BARE_HASH_SPEC = [
  '**Goal:** Fix #1#2 in parser.',
  '**Done when:**',
  '- Passes check. Check: `node --test`',
  '**Risk:** routine',
  '**Size:** S',
].join('\n');

function runCli(scriptPath, args, cwd) {
  return spawnSync(process.execPath, [scriptPath, ...args], {
    cwd,
    env: { ...process.env, PATH: '' },
    encoding: 'utf8',
    timeout: 30_000,
    killSignal: 'SIGKILL',
    windowsHide: true,
  });
}

test('lib, backlog and refine readyCheck return the same verdict across valid, invalid and drifted bare-number cases', () => {
  const cases = [
    {
      name: 'valid inline M spec',
      body: VALID_SPEC,
      ok: true,
      size: 'M',
      needsSplit: false,
      doneCount: 2,
      problems: [],
      warnings: [],
    },
    {
      name: 'valid form S spec',
      body: FORM_SPEC,
      ok: true,
      size: 'S',
      needsSplit: false,
      doneCount: 1,
      problems: [],
      warnings: [],
    },
    {
      name: 'missing Goal',
      body: VALID_SPEC.replace(/\*\*Goal:\*\*[^\n]+/, ''),
      ok: false,
      size: 'M',
      needsSplit: false,
      doneCount: 2,
      problems: ['goal: missing Goal line (`**Goal:** ...`) or `## Goal` section'],
      warnings: [],
    },
    {
      name: 'missing Check: code span',
      body: [
        '**Goal:** Ship parser fix.',
        '**Done when:**',
        '- Parser handles empty input cleanly.',
        '**Risk:** routine (local)',
        '**Size:** S',
      ].join('\n'),
      ok: false,
      size: 'S',
      needsSplit: false,
      doneCount: 1,
      problems: ['done[0]: no Check: with the command in a code span'],
      warnings: [],
    },
    {
      name: 'Size L requires split',
      body: VALID_SPEC.replace('**Size:** M', '**Size:** L'),
      ok: false,
      size: 'L',
      needsSplit: true,
      doneCount: 2,
      problems: ['size: L must be split into S or M tickets with explicit blocked-by edges'],
      warnings: [],
    },
    {
      name: 'missing Risk warns without failing',
      body: VALID_SPEC.replace(/\*\*Risk:\*\*[^\n]+\n\n/, ''),
      ok: true,
      size: 'M',
      needsSplit: false,
      doneCount: 2,
      problems: [],
      warnings: ['risk: no Risk line (recommended: routine, elevated or critical with reason)'],
    },
    {
      name: 'multi-tracker links, entities and Starts after pass',
      body: [
        '**Goal:** Sync Azure AB#42, GitLab group/sub/proj#9 and entity &#123;.',
        '**Done when:**',
        '- Passes check. Check: `node --test`',
        '**Risk:** routine',
        '**Size:** S',
        '**Starts after:** 2026-12-16T12:00Z, CedarLoom/skills#8',
      ].join('\n'),
      ok: true,
      size: 'S',
      needsSplit: false,
      doneCount: 1,
      problems: [],
      warnings: [],
    },
    {
      name: 'dirty hygiene and bare issue number fail',
      body: [
        '**Goal:** Fix #12 \u2014 should we change the API?',
        '<!-- leftover -->',
        '**Done when:**',
        '- Works. Check: `npm test`',
        '**Risk:** routine',
        '**Size:** S',
        '**Starts after:** not-a-date',
      ].join('\n'),
      ok: false,
      size: 'S',
      needsSplit: false,
      doneCount: 1,
      problems: [
        'starts after: not-a-date, not a UTC time as 2026-12-13T18:16Z or a pull request as owner/repo#12',
        'open question (decide it before ready): "**Goal:** Fix #12 \u2014 should we change the..."',
        'an HTML comment (<!--) left outside code: fill or delete the template guidance',
        'body: an em dash (use a comma, colon, parentheses or two sentences)',
        'body: #12 names no repository (write owner/repo#number or a URL)',
      ],
      warnings: [],
    },
    {
      name: 'adjacent hash after valid ref rejects bare second ref',
      body: ADJACENT_HASH_SPEC,
      ok: false,
      size: 'S',
      needsSplit: false,
      doneCount: 1,
      problems: ['body: /34#56 names no repository (write owner/repo#number or a URL)'],
      warnings: [],
    },
    {
      name: 'adjacent bare hashes do not bleed digits across matches',
      body: DOUBLE_BARE_HASH_SPEC,
      ok: false,
      size: 'S',
      needsSplit: false,
      doneCount: 1,
      problems: [
        'body: #1 names no repository (write owner/repo#number or a URL)',
        'body: #2 names no repository (write owner/repo#number or a URL)',
      ],
      warnings: [],
    },
    {
      name: 'long identifier token without hash stays linear and passes',
      body: [
        `**Goal:** Handle ${'a'.repeat(20_000)} cleanly.`,
        '**Done when:**',
        '- Passes check. Check: `node --test`',
        '**Risk:** routine',
        '**Size:** S',
      ].join('\n'),
      ok: true,
      size: 'S',
      needsSplit: false,
      doneCount: 1,
      problems: [],
      warnings: [],
    },
  ];

  const runners = [
    ['lib', libReadyCheck, LibBadInput],
    ['backlog', backlogReadyCheck, BacklogBadInput],
    ['refine', refineReadyCheck, RefineBadInput],
  ];

  for (const [label, check, BadInputClass] of runners) {
    for (const c of cases) {
      const res = check(c.body);
      assert.equal(res.ok, c.ok, `${label}: ${c.name} ok`);
      assert.equal(res.size, c.size, `${label}: ${c.name} size`);
      assert.equal(res.needsSplit, c.needsSplit, `${label}: ${c.name} needsSplit`);
      assert.equal(res.doneCount, c.doneCount, `${label}: ${c.name} doneCount`);
      assert.deepEqual(res.problems, c.problems, `${label}: ${c.name} problems`);
      assert.deepEqual(res.warnings, c.warnings, `${label}: ${c.name} warnings`);
    }
    assert.throws(() => check(VALID_SPEC, { maxWords: 0 }), BadInputClass, `${label}: maxWords 0`);
  }
});

test('backlog and refine ready-check CLI commands give identical verdicts and exit codes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'skills-ready-check-cli-'));
  try {
    const validFile = join(dir, 'valid.md');
    const sizeLFile = join(dir, 'size-l.md');
    const adjacentFile = join(dir, 'adjacent.md');
    writeFileSync(validFile, VALID_SPEC);
    writeFileSync(sizeLFile, VALID_SPEC.replace('**Size:** M', '**Size:** L'));
    writeFileSync(adjacentFile, ADJACENT_HASH_SPEC);

    for (const [name, script] of [['backlog', BACKLOG_SCRIPT], ['refine', REFINE_SCRIPT]]) {
      const okJson = runCli(script, ['ready-check', validFile, '--json'], dir);
      assert.equal(okJson.status, 0, `${name} valid --json: ${okJson.stderr}`);
      const parsedOk = JSON.parse(okJson.stdout);
      assert.equal(parsedOk.ok, true, `${name} valid ok`);
      assert.equal(parsedOk.size, 'M', `${name} valid size`);
      assert.deepEqual(parsedOk.problems, [], `${name} valid problems`);

      const okPlain = runCli(script, ['ready-check', validFile], dir);
      assert.equal(okPlain.status, 0, `${name} valid plain: ${okPlain.stderr}`);
      assert.equal(okPlain.stdout.trim(), 'ready-check passed (32/200 words, 2 done items, size M)', `${name} valid summary`);

      const failSizeL = runCli(script, ['ready-check', sizeLFile, '--json'], dir);
      assert.equal(failSizeL.status, 1, `${name} size L exit`);
      const parsedL = JSON.parse(failSizeL.stdout);
      assert.equal(parsedL.ok, false, `${name} size L ok`);
      assert.equal(parsedL.needsSplit, true, `${name} size L needsSplit`);
      assert.deepEqual(parsedL.problems, ['size: L must be split into S or M tickets with explicit blocked-by edges']);

      const failAdjacent = runCli(script, ['ready-check', adjacentFile, '--json'], dir);
      assert.equal(failAdjacent.status, 1, `${name} adjacent hash exit`);
      const parsedAdj = JSON.parse(failAdjacent.stdout);
      assert.equal(parsedAdj.ok, false, `${name} adjacent hash ok`);
      assert.deepEqual(parsedAdj.problems, ['body: /34#56 names no repository (write owner/repo#number or a URL)']);

      const overflowMax = runCli(script, ['ready-check', validFile, '--max-words', '9'.repeat(400)], dir);
      assert.equal(overflowMax.status, 2, `${name} overflow --max-words exit`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
