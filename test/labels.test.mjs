import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, test } from 'node:test';
import { labelCall } from '../lib/labels.mts';
import { parsePlan } from '../skills/backlog/scripts/backlog.mts';

const ROOT = resolve(import.meta.dirname, '..');
const REFINE = join(ROOT, 'skills/refine/scripts/refine.mts');
const BACKLOG = join(ROOT, 'skills/backlog/scripts/backlog.mts');
const REPO_LABELS = [{ name: 'bug' }, { name: 'cl:risk:routine' }, { name: 'cl:risk:elevated' }, { name: 'cl:risk:critical' }];
// A fake CLI is a .cmd file on Windows, which the scripts cannot start yet (`startable` in lib/git.mts).
const fakeCli = { skip: process.platform === 'win32' && 'the scripts start no .cmd file yet' };
const REFUSED = 'Run them in this order. If one is refused, stop there, give the user that exact command and each one after it, and go on with the other work. Write the label no other way.';

const dir = mkdtempSync(join(tmpdir(), 'skills-labels-'));
after(() => rmSync(dir, { recursive: true, force: true }));
let files = 0;
const file = (text) => {
  const path = join(dir, `${++files}.txt`);
  writeFileSync(path, typeof text === 'string' ? text : JSON.stringify(text));
  return path;
};
const body = (risk) => file(`**Goal:** Ship it.\n\n**Done when:**\n- It works. Check: \`npm test\`\n\n**Risk:** ${risk} (a reason)\n\n**Size:** S\n`);
const run = (args, { script = REFINE, pathEnv = '', active = '' } = {}) => {
  const r = spawnSync(process.execPath, [script, ...args], { cwd: dir, env: { ...process.env, CEDARLOOM_ACTIVE: active, PATH: pathEnv }, encoding: 'utf8', timeout: 30_000, killSignal: 'SIGKILL', windowsHide: true });
  return { status: r.status, lines: r.stdout.trimEnd().split('\n'), stderr: r.stderr };
};
// The risk label of an issue that carries `labels`, as standalone refine prints it.
const label = (risk, labels, { repo = REPO_LABELS, issue = 'o/r#7', more = [], ...options } = {}) =>
  run(['risk-label', body(risk), '--ticket', file({ labels }), '--repo-labels', file(repo), '--issue', issue, '--tracker', 'gh', ...more], options);

test('each class sets its own label', () => {
  for (const risk of ['routine', 'elevated', 'critical']) {
    for (const script of [REFINE, BACKLOG]) {
      assert.deepEqual(label(risk, [{ name: 'bug' }], { script }), {
        status: 0,
        lines: [`risk label: cl:risk:${risk}`, `run: gh issue edit 7 -R o/r --add-label cl:risk:${risk}`, REFUSED],
        stderr: '',
      });
    }
  }
  assert.deepEqual(label('critical', [{ name: 'CL:Risk:Critical' }]).lines, ['risk label: CL:Risk:Critical (already set)']);
  assert.deepEqual(run(['risk-label', body('elevated'), '--repo-labels', file(REPO_LABELS)]).lines, ['risk label: cl:risk:elevated'], 'a ticket not created yet');
});

test('a higher class replaces every lower label: added first, removed in a command of its own, so a refused write is reported alone', () => {
  assert.deepEqual(label('critical', [{ name: 'cl:risk:routine' }, { name: 'cl:risk:elevated' }]).lines, [
    'risk label: cl:risk:critical, replaces cl:risk:routine, cl:risk:elevated',
    'run: gh issue edit 7 -R o/r --add-label cl:risk:critical',
    'run: gh issue edit 7 -R o/r --remove-label cl:risk:routine --remove-label cl:risk:elevated',
    REFUSED,
  ]);
});

test('a lower class is proposed to the user and never set', () => {
  assert.deepEqual(label('routine', [{ name: 'cl:risk:critical' }]).lines, [
    'risk label: cl:risk:critical (already set)',
    'propose only: the Risk line says routine, below the label. Only the user lowers it to cl:risk:routine.',
    'user: gh issue edit 7 -R o/r --add-label cl:risk:routine',
    'user: gh issue edit 7 -R o/r --remove-label cl:risk:critical',
  ]);
  const only = label('routine', [{ name: 'cl:risk:critical' }], { repo: [{ name: 'cl:risk:critical' }] }).lines;
  assert.deepEqual(only.slice(1), ['propose only: the Risk line says routine, below the label. Only the user lowers it, and the repository has no label cl:risk:routine.']);
  const azure = run(['risk-label', body('routine'), '--ticket', file({ rev: 4, fields: { 'System.Tags': 'cl:risk:critical; cl:risk:elevated; ops' } }), '--repo-labels', file(REPO_LABELS), '--issue', 'org/proj#7', '--tracker', 'az']).lines;
  assert.equal(azure.at(-1), '  with [{"op":"test","path":"/rev","value":4},{"op":"replace","path":"/fields/System.Tags","value":"ops; cl:risk:routine"}]');
  const unread = run(['risk-label', body('routine'), '--ticket', file({ labels: ['cl:risk:critical'] })]).lines;
  assert.match(unread[1], /and the labels of the repository were not read/);
  const both = label('routine', [{ name: 'cl:risk:elevated' }, { name: 'cl:risk:routine' }]).lines;
  assert.equal(both[0], 'risk label: cl:risk:elevated (already set), replaces cl:risk:routine');
  assert.equal(both[1], 'run: gh issue edit 7 -R o/r --remove-label cl:risk:routine');
});

test('without CedarLoom, a repository without the label, or one not read, keeps the Risk line alone', () => {
  const none = label('critical', [{ name: 'cl:risk:routine' }], { repo: [{ name: 'bug' }, { name: 'cl:risk:routine' }] });
  assert.deepEqual(none, { status: 0, lines: ['risk label: none set, the issue keeps cl:risk:routine: the repository has no label cl:risk:critical'], stderr: '' });
  assert.deepEqual(run(['risk-label', body('routine')]).lines, ['risk label: none set, the Risk line stands alone: the labels of the repository were not read (--repo-labels)']);
});

test('a ticket whose labels cannot be read is refused, not taken as one without labels', () => {
  const noLabels = run(['risk-label', body('routine'), '--ticket', file({ key: 'P-1', fields: { summary: 'x' } }), '--issue', 'P-1', '--tracker', 'acli']);
  assert.equal(noLabels.status, 2);
  assert.match(noLabels.stderr, /holds no labels field/);
  const unread = run(['risk-label', body('routine'), '--issue', 'o/r#7']);
  assert.equal(unread.status, 2);
  assert.match(unread.stderr, /--issue needs --ticket/);
  for (const list of [[{ number: 7 }], [], { issues: [] }]) assert.equal(run(['ready-check', body('routine'), '--ticket', file(list)]).status, 2);
  const untold = run(['risk-label', body('routine'), '--ticket', file({ labels: [] }), '--issue', 'group/project#7']);
  assert.equal(untold.status, 2);
  assert.match(untold.stderr, /needs --tracker/, 'no guess at the host');
  assert.equal(label('routine', [], { issue: 'o/r#7;id' }).status, 2);
  const nameless = run(['risk-label', body('routine'), '--ticket', file({ labels: [] }), '--repo-labels', file(REPO_LABELS), '--issue', 'g/p#7', '--tracker', 'glab']);
  assert.deepEqual([nameless.status, /holds no id of the label/.test(nameless.stderr)], [2, true], 'a GitLab label is attached by id, since a name creates one that is gone');
});

test('each tracker gets its own command, with the full list where a write replaces it', () => {
  const lines = (issue, tracker, ticket) =>
    run(['risk-label', body('critical'), '--ticket', file(ticket), '--repo-labels', file(REPO_LABELS.map((entry, i) => ({ id: 40 + i, ...entry }))), '--issue', issue, ...(tracker ? ['--tracker', tracker] : [])]).lines.filter((l) => l.startsWith('run: '));
  const names = ['cl:risk:routine', "it's"];
  assert.deepEqual(lines('g/s/p#7', 'glab', { labels: names }), [
    `run: glab api graphql -f 'query=mutation { updateIssue(input: { projectPath: "g/s/p", iid: "7", addLabelIds: ["43"] }) { errors issue { labels { nodes { title } } } } }'`,
    'run: glab issue update 7 --repo g/s/p --unlabel cl:risk:routine',
  ]);
  assert.deepEqual(lines('o/r#7', 'tea', { labels: names }), [
    'run: tea issues edit 7 --repo o/r --add-labels cl:risk:critical',
    'run: tea issues edit 7 --repo o/r --remove-labels cl:risk:routine',
  ]);
  assert.deepEqual(lines('o/r#7', 'fj', { labels: names }), [
    "run: fj issue edit 'o/r#7' labels --add cl:risk:critical",
    "run: fj issue edit 'o/r#7' labels --rm cl:risk:routine",
  ]);
  for (const [fields, op, value] of [[{ 'System.Tags': "cl:risk:routine; it's" }, 'replace', "it's; cl:risk:critical"], [{ 'System.Title': 'no tags' }, 'add', 'cl:risk:critical']]) {
    const [line, ...more] = lines('org/proj#7', 'az', { rev: 4, fields });
    assert.equal(more.length, 0);
    const [, path] = /^run: az devops invoke --area wit --resource workItems --route-parameters project=proj id=7 --org https:\/\/dev\.azure\.com\/org --http-method PATCH --media-type application\/json-patch\+json --api-version 7\.1 --in-file '?(.+?\.run\.json)'? --output json$/.exec(line);
    assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), [{ op: 'test', path: '/rev', value: 4 }, { op, path: '/fields/System.Tags', value }], 'refused at any other revision');
  }
  assert.deepEqual(lines('org/proj#7', 'az', { fields: { 'System.Title': 'read without rev' } }), []);
  assert.deepEqual(lines('PROJ-7', 'acli', { fields: { labels: ['ops', 'cl:risk:routine'] } }), [
    "run: acli jira workitem edit --key PROJ-7 --labels 'ops,cl:risk:critical'",
    'run: acli jira workitem edit --key PROJ-7 --remove-labels cl:risk:routine',
  ]);
  assert.deepEqual(labelCall('acli', 'PROJ', '7', ['a'], []).args.slice(-2), ['--labels', '<merged with live labels: +a>']);
});

test('with CedarLoom active the prefix and the command are its own', fakeCli, () => {
  const mock = join(dir, 'cedarloom');
  writeFileSync(mock, `#!/bin/sh\nif [ "$1" = config ]; then echo '{"labels":{"risk":"acme:class"}}'; else echo '{"version":"1.0.0","features":{}}'; fi\n`);
  chmodSync(mock, 0o755);
  const args = ['risk-label', body('critical'), '--ticket', file({ labels: ['acme:class:elevated'] }), '--issue'];
  const listed = ['--repo-labels', file([{ name: 'acme:class:critical' }])];
  assert.deepEqual(run([...args, 'o/r#7', ...listed], { pathEnv: dir }).lines.slice(0, 3), [
    'risk label: acme:class:critical, replaces acme:class:elevated',
    "run: cedarloom issue edit 'o/r#7' --add-label acme:class:critical",
    "run: cedarloom issue edit 'o/r#7' --remove-label acme:class:elevated",
  ]);
  assert.match(run([...args, 'PROJ-7', '--tracker', 'acli'], { pathEnv: dir }).stderr, /leave out --tracker/);
  assert.equal(run([...args, 'PROJ-7'], { pathEnv: dir }).lines[1], 'run: cedarloom issue edit PROJ-7 --add-label acme:class:critical');
  assert.match(run([...args, 'o/r#7'], { pathEnv: dir }).lines[0], /not read/, 'only Jira and Linear go without the list');
  assert.equal(run([...args, 'o/r#7', '--repo-labels', file(REPO_LABELS)], { pathEnv: dir }).lines[0], 'risk label: none set, the issue keeps acme:class:elevated: the repository has no label acme:class:critical');
});

test('where the CedarLoom config cannot be read, the text is still checked and no label command is printed', fakeCli, () => {
  const bin = join(dir, 'broken');
  mkdirSync(bin);
  writeFileSync(join(bin, 'cedarloom'), `#!/bin/sh\nif [ "$1" = config ]; then exit 1; fi\necho '{"version":"1.0.0","features":{}}'\n`);
  chmodSync(join(bin, 'cedarloom'), 0o755);
  const ticket = file({ labels: [] });
  const check = run(['ready-check', body('elevated'), '--ticket', ticket], { pathEnv: bin });
  assert.equal(check.status, 0);
  assert.match(check.stderr, /^warning: risk label: not checked, cedarloom config show --json failed/);
  const write = run(['risk-label', body('elevated'), '--ticket', ticket, '--issue', 'PROJ-7'], { pathEnv: bin });
  assert.deepEqual([write.status, write.lines], [2, ['']]);
  const args = ['risk-label', body('elevated'), '--ticket', ticket, '--repo-labels', file(REPO_LABELS), '--issue', 'PROJ-7'];
  assert.match(run([...args, '--tracker', 'acli'], { active: '1' }).stderr, /CedarLoom is active, but cedarloom capabilities --json failed/);
  assert.match(run(args).stderr, /needs --tracker/, 'KEY-n may be Jira or Linear');
});

test('ready-check with the ticket warns of a missing or lower risk label and stays a check of the text', () => {
  const check = (labels) => run(['ready-check', body('elevated'), '--ticket', file({ labels })]);
  assert.deepEqual([check([]).status, check([]).stderr], [0, 'warning: risk label: none, the Risk line asks for cl:risk:elevated\n']);
  assert.equal(check(['cl:risk:routine']).stderr, 'warning: risk label: cl:risk:routine is lower than the Risk line (elevated)\n');
  for (const carried of ['cl:risk:elevated', 'cl:risk:critical']) assert.equal(check([carried]).stderr, '');
});

test('a backlog plan refuses a risk label, which the session writes itself', () => {
  const plan = (action) => ({ id: 'p1', repo: 'o/r', actions: [{ id: 'a1', issue: 7, updatedAt: '2026-12-01T09:00:00Z', ...action }] });
  for (const action of [{ kind: 'labels', add: ['cl:risk:critical'] }, { kind: 'labels', remove: ['CL:risk:routine'] }, { kind: 'defer', label: 'cl:risk:routine' }, { kind: 'labels', add: ['cl:risk:routine '] }, { kind: 'labels', add: ['"cl:risk:routine"'] }, { kind: 'labels', add: ['x; cl:risk:routine'] }, { kind: 'labels', add: ['bug'], remove: ['cl:risk:critical\nx'] }]) {
    assert.throws(() => parsePlan(plan(action)), /a plan carries no risk label/);
  }
  assert.throws(() => parsePlan(plan({ kind: 'labels', add: ['acme:routine'] }), undefined, 'acme:'), /a plan carries no risk label/);
  for (const name of ['acme;risk:critical', '"acme;risk:critical"']) {
    assert.throws(() => parsePlan(plan({ kind: 'defer', label: name }), undefined, 'acme;risk:'), /a plan carries no risk label/);
  }
  assert.equal(parsePlan(plan({ kind: 'labels', add: ['bug'] })).actions.length, 1);
});
