import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const workflow = (name) => readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), 'utf8');
const prTitle = workflow('pr-title.yml');
const release = workflow('release.yml');

function runBlock(text, name) {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l.trim().replace(/^- /, '') === `name: ${name}`);
  assert.ok(start >= 0, `step ${name}`);
  const run = lines.findIndex((l, i) => i > start && /^ +run: \|$/.test(l));
  const indent = lines[run + 1].match(/^ */)[0].length;
  const body = [];
  for (const line of lines.slice(run + 1)) {
    if (line.trim() && line.match(/^ */)[0].length < indent) break;
    body.push(line.slice(indent));
  }
  return body.join('\n');
}

test('pr-title.yml defines exact job name `conventional / pr-title` and rejects em dash and emoji', () => {
  assert.match(prTitle, /^ {4}name: conventional \/ pr-title$/m);
  const pattern = new RegExp(prTitle.match(/^ +subjectPattern: (.+)$/m)[1]);
  assert.ok(pattern.test('scaffold CedarLoom/skills manifests'));
  assert.ok(!pattern.test('a \u2014 b'));
  assert.ok(!pattern.test('ship it \u{1F680}'));
  assert.ok(!pattern.test('done \u2705'));
});

test('release.yml uses per-commit release concurrency and creates tagged label before editing PR', () => {
  assert.doesNotMatch(release, /^concurrency:/m);
  const job = release.slice(release.indexOf('\n  release:\n'));
  assert.match(job, /^ {4}concurrency:\n {6}group: \$\{\{ github\.workflow \}\}-release-\$\{\{ github\.sha \}\}\n/m);
  const block = runBlock(release, 'Mark the release pull request as tagged');
  assert.match(block, /^gh label create 'autorelease: tagged' .*--force\ngh pr edit /m);
});

test('release.yml creates one Release on v<version> and pushes per-plugin <plugin>--v<version> tags', () => {
  const dir = mkdtempSync(join(tmpdir(), 'skills-release-test-'));
  try {
    writeFileSync(join(dir, 'CHANGELOG.md'), '# Changelog\n\n## [0.1.0](x) (2026-12-16)\n\n### Features\n\n* scaffold\n\n## [0.0.0](x)\n\n* init\n');
    mkdirSync(join(dir, 'calls'));
    const ghStub = 'n=0\ngh() { n=$((n + 1)); printf "%s\\0" "$@" > "calls/$n"; case "$1 $2" in "release view") return 1 ;; esac; }\n';
    const out = spawnSync('bash', ['-e', '-c', ghStub + runBlock(release, 'Tag and create the GitHub Release')], {
      cwd: dir,
      env: { ...process.env, REPO: 'CedarLoom/skills', SHA: 'abc123', VERSION: '0.1.0' },
      encoding: 'utf8',
    });
    assert.equal(out.status, 0, out.stdout + out.stderr);
    const calls = readdirSync(join(dir, 'calls'))
      .sort((a, b) => Number(a) - Number(b))
      .map((f) => readFileSync(join(dir, 'calls', f), 'utf8').split('\0').slice(0, -1));
    assert.deepEqual(calls, [
      ['release', 'view', 'v0.1.0', '--repo', 'CedarLoom/skills'],
      ['release', 'create', 'v0.1.0', '--repo', 'CedarLoom/skills', '--target', 'abc123', '--notes', '\n### Features\n\n* scaffold', '--latest'],
    ]);

    // Also supports unbracketed first-release heading (`## 0.1.0 (YYYY-MM-DD)`).
    writeFileSync(join(dir, 'CHANGELOG.md'), '# Changelog\n\n## 0.1.0 (2026-12-16)\n\n### Features\n\n* initial\n');
    rmSync(join(dir, 'calls'), { recursive: true, force: true });
    mkdirSync(join(dir, 'calls'));
    const unbracketed = spawnSync('bash', ['-e', '-c', ghStub + runBlock(release, 'Tag and create the GitHub Release')], {
      cwd: dir,
      env: { ...process.env, REPO: 'CedarLoom/skills', SHA: 'abc123', VERSION: '0.1.0' },
      encoding: 'utf8',
    });
    assert.equal(unbracketed.status, 0, unbracketed.stdout + unbracketed.stderr);
    const unbracketedCalls = readdirSync(join(dir, 'calls'))
      .sort((a, b) => Number(a) - Number(b))
      .map((f) => readFileSync(join(dir, 'calls', f), 'utf8').split('\0').slice(0, -1));
    assert.deepEqual(unbracketedCalls, [
      ['release', 'view', 'v0.1.0', '--repo', 'CedarLoom/skills'],
      ['release', 'create', 'v0.1.0', '--repo', 'CedarLoom/skills', '--target', 'abc123', '--notes', '\n### Features\n\n* initial', '--latest'],
    ]);

    mkdirSync(join(dir, 'plugins/cedarloom-skills/.claude-plugin'), { recursive: true });
    mkdirSync(join(dir, 'plugins/cedarloom-research/.claude-plugin'), { recursive: true });
    writeFileSync(join(dir, 'plugins/cedarloom-skills/.claude-plugin/plugin.json'), '{"name":"cedarloom-skills"}\n');
    writeFileSync(join(dir, 'plugins/cedarloom-research/.claude-plugin/plugin.json'), '{"name":"cedarloom-research"}\n');
    mkdirSync(join(dir, 'git-calls'));
    const gitStub = [
      'n=0',
      'git() {',
      '  n=$((n + 1))',
      '  printf "%s\\0" "$@" > "git-calls/$n"',
      '  if [ "$1" = "ls-remote" ]; then return 1; fi',
      '}',
      '',
    ].join('\n');
    const tagOut = spawnSync('bash', ['-e', '-c', gitStub + runBlock(release, 'Push per-plugin version tags')], {
      cwd: dir,
      env: { ...process.env, SHA: 'abc123', VERSION: '0.1.0' },
      encoding: 'utf8',
    });
    assert.equal(tagOut.status, 0, tagOut.stdout + tagOut.stderr);
    const gitCalls = readdirSync(join(dir, 'git-calls'))
      .sort((a, b) => Number(a) - Number(b))
      .map((f) => readFileSync(join(dir, 'git-calls', f), 'utf8').split('\0').slice(0, -1));
    assert.deepEqual(gitCalls, [
      ['ls-remote', '--exit-code', '--tags', 'origin', 'refs/tags/cedarloom-research--v0.1.0'],
      ['tag', 'cedarloom-research--v0.1.0', 'abc123'],
      ['push', 'origin', 'refs/tags/cedarloom-research--v0.1.0'],
      ['ls-remote', '--exit-code', '--tags', 'origin', 'refs/tags/cedarloom-skills--v0.1.0'],
      ['tag', 'cedarloom-skills--v0.1.0', 'abc123'],
      ['push', 'origin', 'refs/tags/cedarloom-skills--v0.1.0'],
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
