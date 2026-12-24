import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { GIT, gitEnv } from '../lib/git.mts';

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

test('release.yml creates one Release on v<version>', () => {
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
function versionToRelease({ pr = '', event = 'workflow_dispatch', tag = '', tagged = 'c0ffee', published = true, stable = 'ahead', stableParent = 'beef', lookup = 0 }) {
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
  'api repos/o/r/commits/stable') echo ${stableParent} ;;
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
  // Stable may hold an older release, whose generated commit is not on main, or this one, never a newer one, with or without a
  // pending pull request.
  for (const stable of ['identical', 'diverged']) assert.deepEqual(versionToRelease({ tag: 'v0.8.0', stable }), released);
  assert.deepEqual(versionToRelease({ tag: 'v0.8.0', stable: 'behind', stableParent: 'c0ffee' }), released);
  assert.deepEqual(versionToRelease({ tag: 'v0.8.0', stable: 'behind' }), { status: 1, output: '' });
  assert.deepEqual(versionToRelease({ pr: '73', tag: 'v0.8.0', tagged: '', stable: 'behind' }), { status: 1, output: '' });
});

// Runs the steps of the job plugin-ref in a new clone of `origin`, with the files the job build hands over.
function pluginRef(base, { sha, tag, files }) {
  const dir = mkdtempSync(join(base, 'run-'));
  const [clone, built, temp] = ['clone', 'built', 'temp'].map((name) => join(dir, name));
  git(dir, 'clone', '-q', join(base, 'origin'), clone);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(built, path)), { recursive: true });
    writeFileSync(join(built, path), text);
  }
  mkdirSync(join(temp, 'plugin-files'), { recursive: true });
  assert.equal(spawnSync('tar', ['-C', built, '-cf', join(temp, 'plugin-files/plugin-files.tar'), ...Object.keys(files)]).status, 0);
  const step = (name, commit = '') => {
    const out = spawnSync('bash', ['-e', '-c', runBlock(release, name)], {
      cwd: clone, env: { ...gitVariables, RUNNER_TEMP: temp, GITHUB_OUTPUT: join(dir, 'out'), RELEASE_SHA: sha, TAG: tag, COMMIT: commit }, encoding: 'utf8',
    });
    return { ok: out.status === 0, log: out.stdout + out.stderr };
  };
  const named = step('Check the names of the files');
  if (!named.ok) return { refused: named.log };
  const made = step('Make the generated commit');
  assert.ok(made.ok, made.log);
  const commit = readFileSync(join(dir, 'out'), 'utf8').trim().replace('commit=', '');
  const checked = step('Check the generated commit', commit);
  if (!checked.ok) return { refused: checked.log };
  const pushed = step('Push the tag and move stable', commit);
  assert.ok(pushed.ok, pushed.log);
  return { commit };
}

const gitVariables = {
  ...gitEnv(), GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com',
};
function git(cwd, ...args) {
  const out = spawnSync(GIT, args, { cwd, env: gitVariables, encoding: 'utf8' });
  assert.equal(out.status, 0, `git ${args.join(' ')}\n${out.stderr}`);
  return out.stdout.trim();
}

// The job runs on ubuntu-latest alone, and the tar of Git for Windows takes a drive letter for a host.
test('release.yml commits the built files alone on the release commit and moves the tag and stable forward only', { skip: process.platform === 'win32' && 'the job runs on Linux only' }, () => {
  const base = mkdtempSync(join(tmpdir(), 'skills-plugin-ref-'));
  try {
    const [origin, main, user] = ['origin', 'main', 'user'].map((name) => join(base, name));
    git(base, 'init', '-q', '--bare', '-b', 'main', origin);
    git(base, 'clone', '-q', origin, main);
    git(main, 'checkout', '-q', '-B', 'main');
    const start = 'skills/ask/scripts/lib/start.mts';
    const bundled = 'skills/ask/scripts/lib/cross-spawn.cjs';
    const commit = (text) => {
      mkdirSync(join(main, dirname(start)), { recursive: true });
      writeFileSync(join(main, start), `source ${text}`);
      writeFileSync(join(main, 'README.md'), text);
      git(main, 'add', '-A');
      git(main, 'commit', '-q', '-m', text);
      git(main, 'push', '-q', 'origin', 'main');
      return git(main, 'rev-parse', 'HEAD');
    };
    const files = (text) => ({ [start]: `built ${text}`, [bundled]: `package ${text}` });
    const at = (ref) => git(origin, 'rev-parse', ref);
    const parents = (ref) => git(origin, 'log', '-1', '--format=%P', ref).split(' ');

    // Stable is a release commit of main when the first generated release arrives, and a user has cloned it.
    const plain = commit('v1');
    git(main, 'push', '-q', 'origin', 'main:refs/heads/stable');
    git(base, 'clone', '-q', '-b', 'stable', origin, user);

    const second = commit('v2');
    const refused = pluginRef(base, { sha: second, tag: 'p--v2', files: { ...files('v2'), 'README.md': 'changed by the build' } });
    assert.match(refused.refused, /holds more than the start helpers: README\.md/);
    assert.equal(at('stable'), plain);
    assert.equal(git(origin, 'tag'), '');

    const first = pluginRef(base, { sha: second, tag: 'p--v2', files: files('v2') }).commit;
    assert.deepEqual([at('stable'), at('p--v2')], [first, first]);
    assert.deepEqual(parents('stable'), [second, plain]);
    assert.deepEqual(git(origin, 'diff', '--name-status', second, 'stable').split('\n'), [`A\t${bundled}`, `M\t${start}`]);
    assert.equal(git(origin, 'show', `stable:${start}`), 'built v2');
    git(user, 'pull', '-q', '--ff-only');
    assert.equal(git(user, 'rev-parse', 'HEAD'), first);

    // Two more releases, the later one first: the older one gets its tag, and stable stays.
    const [third, fourth] = [commit('v3'), commit('v4')];
    const later = pluginRef(base, { sha: fourth, tag: 'p--v4', files: files('v4') }).commit;
    assert.deepEqual(parents('stable'), [fourth, first]);
    const late = pluginRef(base, { sha: third, tag: 'p--v3', files: files('v3') }).commit;
    assert.deepEqual([at('p--v3'), parents('p--v3'), at('stable')], [late, [third], later]);
    git(user, 'pull', '-q', '--ff-only');

    // A rerun finds its tag and changes nothing, and refuses other files than the tag holds.
    assert.equal(pluginRef(base, { sha: fourth, tag: 'p--v4', files: files('v4') }).commit, later);
    assert.match(pluginRef(base, { sha: fourth, tag: 'p--v4', files: files('other') }).refused, /is not the built one/);
    assert.equal(at('stable'), later);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
