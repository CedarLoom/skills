import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { CONTRACT_MAJOR, detectCedarLoom, findCedarLoom, hasFeature } from '../lib/detect.mts';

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

test('detectCedarLoom parses valid cedarloom capabilities --json output', () => {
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

test('detectCedarLoom ignores non-executable cedarloom and handles timeouts cleanly', () => {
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
function detectInChild(body) {
  const dir = mkdtempSync(join(tmpdir(), 'skills-detect-child-'));
  try {
    const { binDir } = writeMockBinary(dir, body);
    const detect = pathToFileURL(join(import.meta.dirname, '..', 'lib', 'detect.mts')).href;
    const script = `const { detectCedarLoom } = await import(${JSON.stringify(detect)}); console.log(JSON.stringify(detectCedarLoom({ env: { PATH: ${JSON.stringify(binDir)} } })));`;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' });
    return { status: result.status, stdout: result.stdout, stderr: result.stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const refused = (reason) => `cedarloom capabilities --json: output refused (${reason}), running without CedarLoom\n`;

test('a refused capabilities output prints one stderr line with the reason and runs standalone', () => {
  const cases = [
    ['exit 1', ''],
    ["printf '{broken'", refused('not JSON')],
    ["printf '[]'", refused('not a JSON object')],
    [`printf '{"version":"0.1.0","contract":{"major":"1"}}'`, refused('contract has no whole major')],
    [`printf '{"features":{"workflow":true}}'`, refused('version is missing or empty')],
    [`printf '{"version":"   ","features":{}}'`, refused('version is missing or empty')],
    [`printf '{"version":"0.1.0","features":["workflow"]}'`, refused('features is not an object of booleans')],
    [`printf '{"version":"0.1.0","features":{"workflow":"on"}}'`, refused('features is not an object of booleans')],
    [`printf '{"version":"0.1.0","providers":[]}'`, refused('providers is not an object')],
    [`printf '{"version":"0.1.0","skills":[1]}'`, refused('skills is not a list of strings')],
  ];
  for (const [body, stderr] of cases) assert.deepEqual(detectInChild(body), { status: 0, stdout: 'null\n', stderr }, body);
});

test('an output of contract major 7 is read', () => {
  for (const major of [7]) {
    const body = `printf '{"active":true,"version":"0.50.0","features":{"rules":true,"bench":false},"providers":{"issues":"github"},"skills":["workflow"],"githubHost":"github.com","contract":{"major":${major},"minor":0}}'`;
    assert.deepEqual(detectInChild(body), {
      status: 0,
      stdout: `{"active":true,"version":"0.50.0","features":["rules"],"providers":{"issues":"github"},"skills":["workflow"],"githubHost":"github.com","contract":{"major":${major},"minor":0}}\n`,
      stderr: '',
    }, `major ${major}`);
  }
});

test('an output of a lower contract major is refused with that reason', () => {
  assert.deepEqual(detectInChild(`printf '{"version":"0.50.0","contract":{"major":6,"minor":0},"features":{}}'`), {
    status: 0,
    stdout: 'null\n',
    stderr: refused('contract major 6 is not 7, the one these skills read'),
  });
});

test('an output of another contract major is refused with that reason', () => {
  assert.deepEqual(detectInChild(`printf '{"version":"9.0.0","contract":{"major":8,"minor":0},"features":{}}'`), {
    status: 0,
    stdout: 'null\n',
    stderr: refused('contract major 8 is not 7, the one these skills read'),
  });
});

test('the contract major these skills read is the one the pinned @cedarloom/cli prints', () => {
  const file = new URL('../node_modules/@cedarloom/cli/contract/contract.json', import.meta.url);
  assert.equal(CONTRACT_MAJOR, JSON.parse(readFileSync(file, 'utf8')).major, 'update the skills to the new contract (cli/contract/ in CedarLoom/cedarloom), then CONTRACT_MAJOR in lib/detect.mts');
});
