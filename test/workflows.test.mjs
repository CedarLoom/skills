import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const workflow = (name) => readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), 'utf8');
const ci = workflow('ci.yml');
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

test('ci.yml passes the title pattern to the shared gates and rejects em dash and emoji', () => {
  const pattern = new RegExp(ci.match(/^ +pr-title-subject-pattern: (.+)$/m)[1]);
  assert.ok(pattern.test('scaffold CedarLoom/skills manifests'));
  assert.ok(!pattern.test('a \u2014 b'));
  assert.ok(!pattern.test('ship it \u{1F680}'));
  assert.ok(!pattern.test('done \u2705'));
});

test('release.yml serializes runs per release commit and creates tagged label before editing PR', () => {
  assert.doesNotMatch(release, /^concurrency:/m);
  const job = release.slice(release.indexOf('\n  release:\n'));
  assert.match(job, /^ {4}concurrency:\n {6}group: \$\{\{ github\.workflow \}\}-release-\$\{\{ needs\.build\.outputs\.revision \}\}\n/m);
  const block = runBlock(release, 'Mark the release pull request as tagged');
  assert.match(block, /^gh label create 'autorelease: tagged' .*--force\ngh pr edit /m);
});

test('release.yml creates one Release on v<version> and pushes the plugin <plugin>--v<version> tag', () => {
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

    mkdirSync(join(dir, '.claude-plugin'), { recursive: true });
    writeFileSync(join(dir, '.claude-plugin/plugin.json'), '{"name":"cedarloom-skills"}\n');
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
    const tagOut = spawnSync('bash', ['-e', '-c', tools + gitStub + runBlock(release, 'Push the plugin version tag')], {
      cwd: dir,
      env: { ...process.env, NODE: process.execPath, SHA: 'abc123', VERSION: '0.1.0' },
      encoding: 'utf8',
    });
    assert.equal(tagOut.status, 0, tagOut.stdout + tagOut.stderr);
    const gitCalls = readdirSync(join(dir, 'git-calls'))
      .sort((a, b) => Number(a) - Number(b))
      .map((f) => readFileSync(join(dir, 'git-calls', f), 'utf8').split('\0').slice(0, -1));
    assert.deepEqual(gitCalls, [
      ['ls-remote', '--exit-code', '--tags', 'origin', 'refs/tags/cedarloom-skills--v0.1.0'],
      ['tag', 'cedarloom-skills--v0.1.0', 'abc123'],
      ['push', 'origin', 'refs/tags/cedarloom-skills--v0.1.0'],
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// The release steps read JSON and base64 with jq and base64: Node.js stands in for both, its path in the variable NODE.
const tools = `jq() { "$NODE" -e 'const [filter, file = 0] = process.argv.slice(1); const v = JSON.parse(require("fs").readFileSync(file))[filter === ".name" ? "name" : "."]; if (v === undefined) process.exit(1); console.log(v)' "\${@:2}"; }
base64() { "$NODE" -e 'process.stdout.write(Buffer.from(require("fs").readFileSync(0, "utf8"), "base64"))'; }
`;

// Runs the step "The release commit" with a stub gh that answers by its arguments.
function releaseCommit({ tag, ref = 'refs/heads/main', tagged = '', pending = 'c0ffee', compare = 'ahead', manifest = '0.8.0' }) {
  const dir = mkdtempSync(join(tmpdir(), 'skills-release-commit-'));
  try {
    const content = Buffer.from(JSON.stringify({ '.': manifest })).toString('base64');
    const stubs = `gh() { case "$1 $2" in
  'pr list') echo '${pending}' ;;
  'api repos/o/r/git/matching-refs/'*) echo '${tagged && `refs/tags/${tag}`}' ;;
  'api repos/o/r/commits/refs/tags/'*) echo '${tagged}' ;;
  'api repos/o/r/compare/'*) echo ${compare} ;;
  'api repos/o/r/contents/'*) echo ${content} ;;
esac; }
`;
    writeFileSync(join(dir, 'out'), '');
    const out = spawnSync('bash', ['-e', '-c', tools + stubs + runBlock(release, 'The release commit')], {
      env: { ...process.env, NODE: process.execPath, REPO: 'o/r', TAG_INPUT: tag, GITHUB_REF: ref, GITHUB_SHA: 'head', GITHUB_OUTPUT: join(dir, 'out') },
      encoding: 'utf8',
    });
    return { status: out.status, output: readFileSync(join(dir, 'out'), 'utf8') };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('release.yml releases the commit of the run, or the one a manual run names on main, and nothing else', () => {
  assert.deepEqual(releaseCommit({ tag: '' }), { status: 0, output: 'revision=head\n' });
  // No tag yet: the merge commit of the pending release pull request.
  assert.deepEqual(releaseCommit({ tag: 'v0.8.0' }), { status: 0, output: 'revision=c0ffee\n' });
  assert.deepEqual(releaseCommit({ tag: 'v0.8.0', tagged: 'fade' }), { status: 0, output: 'revision=fade\n' });
  const refused = { status: 1, output: '' };
  assert.deepEqual(releaseCommit({ tag: 'main' }), refused);
  assert.deepEqual(releaseCommit({ tag: 'v0.8.0', ref: 'refs/heads/other' }), refused);
  assert.deepEqual(releaseCommit({ tag: 'v0.8.0', pending: '' }), refused);
  assert.deepEqual(releaseCommit({ tag: 'v0.8.0', compare: 'diverged' }), refused);
  assert.deepEqual(releaseCommit({ tag: 'v0.9.0' }), refused);
});

// Runs the step "Version to release" with a stub gh: the manifest at the release commit and the commit of its tag.
function versionToRelease({ pr = '', event = 'workflow_dispatch', tag = '', tagged = 'c0ffee', published = true, stable = 'ahead', lookup = 0 }) {
  const dir = mkdtempSync(join(tmpdir(), 'skills-release-version-'));
  try {
    writeFileSync(join(dir, '.release-please-manifest.json'), '{".":"0.8.0"}\n');
    writeFileSync(join(dir, 'out'), '');
    const content = Buffer.from('{".":"0.8.0"}').toString('base64');
    const stubs = `gh() { case "$1 $2" in
  'release view') return ${published ? 0 : 1} ;;
  'api repos/o/r/contents/'*) echo ${content} ;;
  'api repos/o/r/git/matching-refs/tags/v0.8.0') echo '${tagged && 'refs/tags/v0.8.0'}'; return ${lookup} ;;
  'api repos/o/r/commits/refs/tags/v0.8.0') echo '${tagged}' ;;
  'api repos/o/r/compare/stable...c0ffee') echo ${stable} ;;
esac; }
`;
    const out = spawnSync('bash', ['-e', '-c', tools + stubs + runBlock(release, 'Version to release')], {
      cwd: dir,
      env: { ...process.env, NODE: process.execPath, REPO: 'o/r', SHA: 'c0ffee', PR: pr, TAG_INPUT: tag, GITHUB_EVENT_NAME: event, GITHUB_OUTPUT: join(dir, 'out') },
      encoding: 'utf8',
    });
    return { status: out.status, output: readFileSync(join(dir, 'out'), 'utf8') };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// A publish that stopped after the pull request was labelled tagged is finished by its tag alone.
test('release.yml publishes the version of a pending release pull request or of the tag on the release commit', () => {
  const released = { status: 0, output: 'version=0.8.0\n' };
  const nothing = { status: 0, output: '' };
  assert.deepEqual(versionToRelease({ pr: '73', tag: 'v0.8.0', tagged: '' }), released);
  assert.deepEqual(versionToRelease({ tag: 'v0.8.0' }), released);
  assert.deepEqual(versionToRelease({ event: 'push' }), released);
  assert.deepEqual(versionToRelease({ event: 'push', tagged: 'beef' }), nothing);
  assert.deepEqual(versionToRelease({}), nothing);
  assert.deepEqual(versionToRelease({ tag: 'v0.8.0', tagged: 'beef' }), { status: 1, output: '' });
  // A tag whose GitHub Release is gone publishes nothing.
  assert.deepEqual(versionToRelease({ tag: 'v0.8.0', published: false }), { status: 1, output: '' });
  // A failed tag lookup fails the run instead of publishing nothing.
  assert.deepEqual(versionToRelease({ event: 'push', lookup: 1 }), { status: 1, output: '' });
  // Stable may be at or before the release commit, never past it, with or without a pending pull request.
  assert.deepEqual(versionToRelease({ tag: 'v0.8.0', stable: 'identical' }), released);
  for (const stable of ['behind', 'diverged']) {
    assert.deepEqual(versionToRelease({ tag: 'v0.8.0', stable }), { status: 1, output: '' });
    assert.deepEqual(versionToRelease({ pr: '73', tag: 'v0.8.0', tagged: '', stable }), { status: 1, output: '' });
  }
});
