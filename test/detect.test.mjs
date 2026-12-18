import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { detectCedarLoom, findCedarLoom, hasFeature } from '../lib/detect.mts';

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
      'if [ "$1" = "capabilities" ] && [ "$2" = "--json" ]; then printf \'{"version":"0.42.0","contract":{"major":1,"minor":4},"features":{"workflow":true,"measures":true,"bench":false},"providers":{"issues":"github"},"skills":["workflow","away"]}\'; else exit 2; fi',
    );
    assert.equal(findCedarLoom(binDir), bin);
    const caps = detectCedarLoom({ pathEnv: binDir, env: { PATH: binDir } });
    assert.deepEqual(caps, {
      version: '0.42.0',
      contract: { major: 1, minor: 4 },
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

test('detectCedarLoom returns null on non-zero exit, invalid JSON, or invalid schema', () => {
  const cases = [
    ['non-zero exit', 'exit 1'],
    ['invalid json', 'printf "{broken"'],
    ['missing version', 'printf \'{"features":{"workflow":true}}\''],
    ['empty version', 'printf \'{"version":"   ","features":{}}\''],
    ['features as a list', 'printf \'{"version":"0.1.0","features":["workflow"]}\''],
    ['a feature switch that is no boolean', 'printf \'{"version":"0.1.0","features":{"workflow":"on"}}\''],
    ['non-object providers', 'printf \'{"version":"0.1.0","providers":[]}\''],
  ];
  for (const [label, script] of cases) {
    const dir = mkdtempSync(join(tmpdir(), 'skills-detect-bad-'));
    try {
      const { binDir } = writeMockBinary(dir, script);
      const caps = detectCedarLoom({ pathEnv: binDir, env: { PATH: binDir } });
      assert.equal(caps, null, `expected null for ${label}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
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

// Runs the detector in a child process against a mock CLI that prints output, and returns what the child printed.
function detectInChild(output) {
  const dir = mkdtempSync(join(tmpdir(), 'skills-detect-child-'));
  try {
    const { binDir } = writeMockBinary(dir, `printf '%s' '${output}'`);
    const detect = pathToFileURL(join(import.meta.dirname, '..', 'lib', 'detect.mts')).href;
    const script = `const { detectCedarLoom } = await import(${JSON.stringify(detect)}); console.log(JSON.stringify(detectCedarLoom({ env: { PATH: ${JSON.stringify(binDir)} } })));`;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' });
    return { status: result.status, stdout: result.stdout, stderr: result.stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('a refused capabilities output prints one stderr line with the reason and runs standalone', () => {
  const result = detectInChild('{"version":"0.1.0","features":["workflow"]}');
  assert.equal(result.status, 0);
  assert.equal(result.stdout, 'null\n');
  assert.equal(result.stderr, 'cedarloom capabilities --json refused (features is not an object of booleans): running without CedarLoom\n');
});

test('an output of a newer contract major is refused with that reason', () => {
  const result = detectInChild('{"version":"9.0.0","contract":{"major":2,"minor":0},"features":{}}');
  assert.equal(result.stdout, 'null\n');
  assert.equal(result.stderr, 'cedarloom capabilities --json refused (contract major 2 is newer than 1, the one these skills read): running without CedarLoom\n');
});
