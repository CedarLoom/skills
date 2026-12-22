import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { detectCedarLoom, findCedarLoom, hasFeature } from '../lib/detect.mts';

// A fake CLI is a .cmd file on Windows, which the scripts cannot start yet (`startable` in lib/git.mts).
const fakeCli = { skip: process.platform === 'win32' && 'the scripts start no .cmd file yet' };

function writeMockBinary(dir, body, mode = 0o755) {
  const binDir = join(dir, 'bin');
  mkdirSync(binDir, { recursive: true });
  const bin = join(binDir, 'cedarloom');
  writeFileSync(bin, `#!/bin/sh\n${body}\n`);
  chmodSync(bin, mode);
  return { binDir, bin };
}

test('detectCedarLoom returns null quickly when cedarloom is not on PATH', () => {
  const dir = mkdtempSync(join(tmpdir(), 'skills-detect-empty-'));
  try {
    const start = Date.now();
    assert.equal(findCedarLoom(dir), undefined);
    const caps = detectCedarLoom({ pathEnv: dir });
    const elapsed = Date.now() - start;
    assert.equal(caps, null);
    assert.equal(detectCedarLoom({ env: {} }), null);
    assert.equal(hasFeature(caps, 'workflow'), false);
    assert.ok(elapsed < 200, `missing binary check took ${elapsed}ms`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('detectCedarLoom parses valid cedarloom capabilities --json output', fakeCli, () => {
  const dir = mkdtempSync(join(tmpdir(), 'skills-detect-ok-'));
  try {
    const { binDir, bin } = writeMockBinary(
      dir,
      'if [ "$1" = "capabilities" ] && [ "$2" = "--json" ]; then printf \'{"version":"0.42.0","contract":{"major":7,"minor":0},"features":{"workflow":true,"measures":true,"bench":false},"providers":{"issues":"github"},"skills":["workflow","away"]}\'; else exit 2; fi',
    );
    assert.equal(findCedarLoom(binDir), bin);
    const caps = detectCedarLoom({ pathEnv: binDir, env: { PATH: binDir } });
    assert.deepEqual(caps, {
      version: '0.42.0',
      contract: { major: 7, minor: 0 },
      features: ['workflow', 'measures'],
      providers: { issues: 'github' },
      skills: ['workflow', 'away'],
    });
    assert.equal(hasFeature(caps, 'measures'), true);
    assert.equal(hasFeature(caps, 'bench'), false, 'a switch that is off is no capability');
    assert.equal(hasFeature(caps, 'unknown'), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('detectCedarLoom ignores non-executable cedarloom and handles timeouts cleanly', fakeCli, () => {
  const dir = mkdtempSync(join(tmpdir(), 'skills-detect-edge-'));
  try {
    const nonExecDir = join(dir, 'nonexec');
    writeMockBinary(nonExecDir, 'printf \'{"version":"0.1.0"}\'', 0o644);
    assert.equal(detectCedarLoom({ pathEnv: join(nonExecDir, 'bin') }), null);

    const slowDir = join(dir, 'slow');
    const { binDir } = writeMockBinary(slowDir, 'sleep 5');
    const caps = detectCedarLoom({ pathEnv: binDir, env: { PATH: `/bin:/usr/bin:${binDir}` }, timeoutMs: 100 });
    assert.equal(caps, null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Runs the detector in a child process against a mock CLI with body, and returns what the child printed.
function detectInChild(body, reads = []) {
  const dir = mkdtempSync(join(tmpdir(), 'skills-detect-child-'));
  try {
    const { binDir } = writeMockBinary(dir, body);
    const detect = pathToFileURL(join(import.meta.dirname, '..', 'lib', 'detect.mts')).href;
    const script = `const { detectCedarLoom } = await import(${JSON.stringify(detect)}); console.log(JSON.stringify(detectCedarLoom({ env: { PATH: ${JSON.stringify(binDir)} }, reads: ${JSON.stringify(reads)} })));`;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' });
    return { status: result.status, stdout: result.stdout, stderr: result.stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('a cedarloom that is a batch file prints why it is not started and runs standalone', () => {
  const dir = mkdtempSync(join(tmpdir(), 'skills-detect-batch-'));
  try {
    writeFileSync(join(dir, 'cedarloom.CMD'), '@echo {}\r\n', { mode: 0o755 });
    const detect = pathToFileURL(join(import.meta.dirname, '..', 'lib', 'detect.mts')).href;
    const script = `const { detectCedarLoom } = await import(${JSON.stringify(detect)}); console.log(JSON.stringify(detectCedarLoom()));`;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', env: { ...process.env, PATH: dir, PATHEXT: '.CMD' } });
    assert.deepEqual([r.status, r.stdout], [0, 'null\n']);
    assert.match(r.stderr, /cedarloom\.CMD is a batch file, which these scripts cannot start yet.*; running without CedarLoom\n$/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const refused = (reason) => `cedarloom capabilities --json: output refused (${reason}), running without CedarLoom\n`;

test('output that is no JSON object prints one stderr line and runs standalone', fakeCli, () => {
  const cases = [
    ['exit 1', ''],
    ["printf '{broken'", refused('not a JSON object')],
    ["printf '[]'", refused('not a JSON object')],
  ];
  for (const [body, stderr] of cases) assert.deepEqual(detectInChild(body), { status: 0, stdout: 'null\n', stderr }, body);
});

// `cedarloom capabilities --json` of CedarLoom 0.60.0, JSON contract 8, with no user configuration.
const CONTRACT_8 = {
  active: true,
  version: '0.60.0',
  features: { rules: true, guard: true, away: true, scores: true, judge: false, bench: false, kaizen: false },
  providers: { repository: 'github', issues: 'github' },
  skills: ['assistant', 'away', 'flows', 'setup', 'triggers', 'workflow'],
  githubHost: 'github.com',
  contract: { major: 8, minor: 0 },
};
const printing = (output) => `printf '${JSON.stringify(output)}'`;
const read = (capabilities) => `${JSON.stringify(capabilities)}\n`;

test('the output of contract 8 is read whole, and so is that of a later contract', fakeCli, () => {
  for (const major of [8, 9]) {
    const output = { ...CONTRACT_8, contract: { major, minor: 0 } };
    assert.deepEqual(detectInChild(printing(output), ['kaizen']), {
      status: 0,
      stdout: read({ ...output, features: ['rules', 'guard', 'away', 'scores'] }),
      stderr: '',
    }, `major ${major}`);
  }
});

test('a changed field turns off only what needs it: a switch that is no boolean is off, a blank version is none', fakeCli, () => {
  const output = { ...CONTRACT_8, version: ' ', features: { rules: true, kaizen: 'on' } };
  const { version, ...unversioned } = output;
  assert.deepEqual(detectInChild(printing(output), ['kaizen']), {
    status: 0,
    stdout: read({ ...unversioned, features: ['rules'] }),
    stderr: 'cedarloom capabilities --json: features.kaizen is not true or false, so the CedarLoom kaizen feature is off\n',
  });
});

test('a missing field turns off only what needs it: a switch the caller reads says so in one line', fakeCli, () => {
  const { kaizen, ...switches } = CONTRACT_8.features;
  const output = { ...CONTRACT_8, features: switches };
  const stdout = read({ ...output, features: ['rules', 'guard', 'away', 'scores'] });
  assert.deepEqual(detectInChild(printing(output), ['kaizen']), {
    status: 0,
    stdout,
    stderr: 'cedarloom capabilities --json: features.kaizen is not true or false, so the CedarLoom kaizen feature is off\n',
  });
  assert.deepEqual(detectInChild(printing(output)), { status: 0, stdout, stderr: '' });
  const { version, ...unversioned } = CONTRACT_8;
  assert.deepEqual(detectInChild(printing(unversioned)), {
    status: 0,
    stdout: read({ ...unversioned, features: ['rules', 'guard', 'away', 'scores'] }),
    stderr: '',
  });
});

test('the pinned @cedarloom/cli declares the capabilities fields these skills read', () => {
  const file = new URL('../node_modules/@cedarloom/cli/contract/capabilities.schema.json', import.meta.url);
  const fields = Object.assign({}, ...JSON.parse(readFileSync(file, 'utf8')).allOf.map((part) => part.properties));
  assert.deepEqual(
    { version: fields.version?.type, switches: fields.features?.additionalProperties?.type },
    { version: 'string', switches: 'boolean' },
    'read the changed field another way in lib/detect.mts (cli/contract/ in CedarLoom/cedarloom)',
  );
});
