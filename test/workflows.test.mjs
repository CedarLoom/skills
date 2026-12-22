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

test('release.yml uses per-commit release concurrency and creates tagged label before editing PR', () => {
  assert.doesNotMatch(release, /^concurrency:/m);
  const job = release.slice(release.indexOf('\n  release:\n'));
  assert.match(job, /^ {4}concurrency:\n {6}group: \$\{\{ github\.workflow \}\}-release-\$\{\{ github\.sha \}\}\n/m);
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
    const tagOut = spawnSync('bash', ['-e', '-c', gitStub + runBlock(release, 'Push the plugin version tag')], {
      cwd: dir,
      env: { ...process.env, SHA: 'abc123', VERSION: '0.1.0' },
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

// Runs the step "The release commit" with a stub gh that answers by its arguments.
function releaseCommit({ tag, ref = 'refs/heads/main', tagged = '', pending = 'c0ffee', compare = 'ahead', manifest = '0.8.0' }) {
  const dir = mkdtempSync(join(tmpdir(), 'skills-release-commit-'));
  try {
    const content = Buffer.from(JSON.stringify({ '.': manifest })).toString('base64');
    const stubs = `gh() { case "$1 $2" in
  'pr list') echo '${pending}' ;;
  'api repos/o/r/git/matching-refs/'*) echo '${tagged}' ;;
  'api repos/o/r/compare/'*) echo ${compare} ;;
  'api repos/o/r/contents/'*) echo ${content} ;;
esac; }
`;
    writeFileSync(join(dir, 'out'), '');
    const out = spawnSync('bash', ['-e', '-c', stubs + runBlock(release, 'The release commit')], {
      env: { ...process.env, REPO: 'o/r', TAG_INPUT: tag, GITHUB_REF: ref, GITHUB_SHA: 'head', GITHUB_OUTPUT: join(dir, 'out') },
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
