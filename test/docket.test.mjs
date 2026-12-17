import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validateAgentPluginManifest, validateRepoManifests } from '../.github/scripts/manifests.mjs';
import { lintSkill, readFrontMatter } from '../.github/scripts/skill-lint.mjs';
import { GIT, NO_FSMONITOR, gitEnv, gitOptions } from '../lib/git.mts';
import { referencePath, skillPath } from '../lib/index.mts';
import { BadInput, parseDocket, render } from '../plugins/cedarloom-docket/skills/docket/scripts/docket.mts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SKILL_DIR = join(ROOT, 'plugins/cedarloom-docket/skills/docket');
const SCRIPT = join(SKILL_DIR, 'scripts/docket.mts');
const DEFAULT_TEMPLATE = readFileSync(join(SKILL_DIR, 'assets/template.md'), 'utf8');

const DOCKET = {
  summary: 'The spec for the export command is drafted; three decisions remain before it is ready.',
  questions: [
    {
      question: 'Split the ticket?',
      context: 'It needs five Done when items, one over the size M limit.',
      options: { yes: 'two tickets, the parser first', no: 'one ticket, the docs item dropped' },
      recommended: 'yes',
      reason: 'Each part ships and reverts alone.',
    },
    {
      question: 'Which output format comes first?',
      context: 'Users asked for both; the importer reads only JSON today.',
      options: { A: 'JSON', B: 'CSV', C: 'both at once' },
      recommended: 'A',
      reason: 'The importer reads it, so a round trip test covers it.',
    },
    {
      question: 'Name of the flag?',
      context: 'The other commands use --out for a file path.',
      recommended: 'keep',
      reason: '--out matches the rest of the CLI.',
    },
  ],
};

const DEFAULT_OUTPUT = `The spec for the export command is drafted; three decisions remain before it is ready.

1. **Split the ticket?** It needs five Done when items, one over the size M limit.
   - yes: two tickets, the parser first
   - no: one ticket, the docs item dropped
   - Recommended: yes. Each part ships and reverts alone.

2. **Which output format comes first?** Users asked for both; the importer reads only JSON today.
   - A: JSON
   - B: CSV
   - C: both at once
   - Recommended: A. The importer reads it, so a round trip test covers it.

3. **Name of the flag?** The other commands use --out for a file path.
   - Recommended: keep. --out matches the rest of the CLI.

Answer in one reply, for example \`1 yes, 2 A, 3 keep\`, or \`ok\` to take every recommendation.
`;

const CUSTOM_TEMPLATE = `<!-- Team layout: questions as headings. -->
## Status ({{count}} open)
{{summary}}

{{#questions}}
### Q{{n}} {{question}}
{{context}}
{{#options}}
* [{{key}}] {{text}}
{{/options}}
> Pick {{recommended}}: {{reason}}

{{/questions}}
Reply: {{answer}}
`;

const CUSTOM_OUTPUT = `## Status (3 open)
The spec for the export command is drafted; three decisions remain before it is ready.

### Q1 Split the ticket?
It needs five Done when items, one over the size M limit.
* [yes] two tickets, the parser first
* [no] one ticket, the docs item dropped
> Pick yes: Each part ships and reverts alone.

### Q2 Which output format comes first?
Users asked for both; the importer reads only JSON today.
* [A] JSON
* [B] CSV
* [C] both at once
> Pick A: The importer reads it, so a round trip test covers it.

### Q3 Name of the flag?
The other commands use --out for a file path.
> Pick keep: --out matches the rest of the CLI.

Reply: 1 yes, 2 A, 3 keep
`;

const SHORT = '{{n}} {{question}}{{#options}} {{key}}={{text}}{{/options}} -> {{recommended}}';

const SHORT_LINES = `1 Split the ticket? yes=two tickets, the parser first no=one ticket, the docs item dropped -> yes
2 Which output format comes first? A=JSON B=CSV C=both at once -> A
3 Name of the flag? -> keep
`;

const INLINE_FORMAT = '{{n}}) {{question}} [{{#options}}{{key}}={{text}}; {{/options}}] -> {{recommended}} ({{reason}})';

const INLINE_OUTPUT = `The spec for the export command is drafted; three decisions remain before it is ready.

1) Split the ticket? [yes=two tickets, the parser first; no=one ticket, the docs item dropped; ] -> yes (Each part ships and reverts alone.)
2) Which output format comes first? [A=JSON; B=CSV; C=both at once; ] -> A (The importer reads it, so a round trip test covers it.)
3) Name of the flag? [] -> keep (--out matches the rest of the CLI.)

Answer in one reply, for example \`1 yes, 2 A, 3 keep\`, or \`ok\` to take every recommendation.
`;

function withTemp(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'docket-'));
  try {
    const home = join(dir, 'home');
    const config = join(dir, 'config');
    const work = join(dir, 'work');
    for (const d of [home, config, work]) mkdirSync(d);
    writeFileSync(join(dir, 'q.json'), JSON.stringify(DOCKET));
    return fn({ dir, home, config, work, questions: join(dir, 'q.json') });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function writeAt(file, text) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

function runDocket(args, { cwd, home, config }) {
  // Empty PATH: no cedarloom; docket.mts finds git by absolute path.
  const env = { ...gitEnv(process.env), PATH: '', HOME: home, XDG_CONFIG_HOME: config };
  return spawnSync(process.execPath, [SCRIPT, ...args], { cwd, env, encoding: 'utf8', timeout: 30_000, killSignal: 'SIGKILL', windowsHide: true });
}

test('several open questions give one bulk text in the default template', () => {
  withTemp(({ home, config, work, questions }) => {
    const r = runDocket([questions], { cwd: work, home, config });
    assert.equal(r.stderr, '');
    assert.equal(r.status, 0);
    assert.equal(r.stdout, DEFAULT_OUTPUT);
  });
  assert.equal(render(parseDocket(DOCKET), DEFAULT_TEMPLATE), DEFAULT_OUTPUT);
});

test('a custom template is followed: the project one over the user one, both over the default', () => {
  assert.ok(GIT, 'git binary must be available');
  withTemp(({ home, config, work, questions }) => {
    execFileSync(GIT, [...NO_FSMONITOR, '-C', work, 'init', '-q'], { ...gitOptions(), stdio: 'ignore' });
    const sub = join(work, 'src');
    mkdirSync(sub);

    writeAt(join(config, 'cedarloom/docket/template.md'), CUSTOM_TEMPLATE);
    const user = runDocket([questions], { cwd: sub, home, config });
    assert.equal(user.status, 0, user.stderr);
    assert.equal(user.stdout, CUSTOM_OUTPUT);

    writeAt(join(work, '.cedarloom/docket/template.md'), `{{summary}}\n{{#questions}}\n${SHORT}\n{{/questions}}\n`);
    // A user path that cannot be read is never reached once the project template applies.
    rmSync(join(config, 'cedarloom/docket/template.md'));
    mkdirSync(join(config, 'cedarloom/docket/template.md'));
    const project = runDocket([questions], { cwd: sub, home, config });
    assert.equal(project.status, 0, project.stderr);
    assert.equal(project.stdout, `${DOCKET.summary}\n${SHORT_LINES}`);
  });
});

test('a project template that leads outside the project is refused', () => {
  assert.ok(GIT, 'git binary must be available');
  withTemp(({ dir, home, config, work, questions }) => {
    execFileSync(GIT, [...NO_FSMONITOR, '-C', work, 'init', '-q'], { ...gitOptions(), stdio: 'ignore' });
    writeAt(join(dir, 'outside.md'), CUSTOM_TEMPLATE);
    mkdirSync(join(work, '.cedarloom/docket'), { recursive: true });
    symlinkSync(join(dir, 'outside.md'), join(work, '.cedarloom/docket/template.md'));
    const r = runDocket([questions], { cwd: work, home, config });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /template .*template\.md leads outside the project/);
  });
});

test('an inline format from the command is followed as the block of each question', () => {
  withTemp(({ dir, home, config, work, questions }) => {
    writeAt(join(work, '.cedarloom/docket/template.md'), CUSTOM_TEMPLATE);
    writeAt(join(dir, 'inline.md'), INLINE_FORMAT);
    const r = runDocket([questions, '--template', join(dir, 'inline.md')], { cwd: work, home, config });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, INLINE_OUTPUT);
  });
});

test('bad questions and templates exit 2 with the reason', () => {
  const bad = [
    [{ ...DOCKET, questions: [] }, DEFAULT_TEMPLATE, /questions must be a non-empty array/],
    [{ ...DOCKET, questions: [{ ...DOCKET.questions[0], recommended: 'maybe' }] }, DEFAULT_TEMPLATE, /recommended must be one of its option keys: yes, no/],
    [{ ...DOCKET, questions: [{ ...DOCKET.questions[2], answer: 'x' }] }, DEFAULT_TEMPLATE, /questions\[0\]\.answer is no field/],
    [{ ...DOCKET, questions: [{ ...DOCKET.questions[0], options: { yes: 'only one' } }] }, DEFAULT_TEMPLATE, /at least two keys/],
    [DOCKET, `{{summary}}\n{{#questions}}${SHORT} {{titel}}{{/questions}}`, /\{\{titel\}\} is no placeholder here/],
    [DOCKET, `{{summary}}\n{{#questions}}${SHORT}`, /\{\{#questions\}\} is no placeholder or closed section/],
    [DOCKET, `{{#options}}{{key}}{{/options}}{{#questions}}${SHORT}{{/questions}}`, /\{\{#options\}\} is no section here/],
    [DOCKET, `{{summary}} <!<!---->-- {{#questions}}${SHORT}{{/questions}}`, /a <!-- comment without its -->/],
    [DOCKET, '{{summary}}\n{{#questions}}{{n}}. {{question}}\n{{/questions}}', /must show .*; missing \{\{#options\}\} \{\{key\}\} \{\{text\}\} \{\{\/options\}\} \{\{recommended\}\}$/],
    [DOCKET, '{{n}}. {{question}} -> {{recommended}}', /missing \{\{#options\}\} \{\{key\}\} \{\{text\}\} \{\{\/options\}\}$/],
  ];
  for (const [data, template, message] of bad) {
    assert.throws(() => render(parseDocket(data), template), (e) => e instanceof BadInput && message.test(e.message), String(message));
  }
  withTemp(({ dir, home, config, work }) => {
    writeAt(join(dir, 'bad.json'), '{"summary":');
    const r = runDocket([join(dir, 'bad.json')], { cwd: work, home, config });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /^docket: questions file: /);
    for (const [args, message] of [[[join(dir, 'none.json')], /questions file .*none\.json not found/], [[join(dir, 'bad.json'), '--format', 'x'], /Unknown option '--format'.*; usage: node docket\.mts/]]) {
      const missing = runDocket(args, { cwd: work, home, config });
      assert.equal(missing.status, 2, missing.stderr);
      assert.match(missing.stderr, message);
    }
  });
});

test('values are printed as text, never read as placeholders', () => {
  const data = { summary: 'Keep {{answer}} and $& as is.', questions: [{ ...DOCKET.questions[2], context: 'Two\n lines   here.' }] };
  assert.equal(render(parseDocket(data), `{{summary}}\n{{#questions}}{{context}} ${SHORT}\n{{/questions}}`), 'Keep {{answer}} and $& as is.\nTwo lines here. 1 Name of the flag? -> keep\n');
});

test('an option keyed __proto__ stays an option', () => {
  const json = '{"summary":"S.","questions":[{"question":"Q?","context":"C.","options":{"__proto__":"first","keep":"second"},"recommended":"__proto__","reason":"R."}]}';
  assert.equal(render(parseDocket(JSON.parse(json)), `{{#questions}}${SHORT}{{/questions}}`).split('\n').at(-2), '1 Q? __proto__=first keep=second -> __proto__');
});

test('a comment leaves out its own lines only, never the line break after content', () => {
  const template = `## Status <!-- shown first -->\n{{summary}}\n  <!-- one\n  question per line -->\n{{#questions}}\n${SHORT}\n{{/questions}}`;
  assert.equal(render(parseDocket({ ...DOCKET, questions: [DOCKET.questions[2]] }), template), `## Status\n${DOCKET.summary}\n3 Name of the flag? -> keep\n`.replace('\n3 ', '\n1 '));
});

test('docket skill passes lint, documents its placeholders and is packaged like the other skills', () => {
  const lint = lintSkill(SKILL_DIR);
  assert.deepEqual(lint.errors, []);
  assert.deepEqual(lint.warnings, []);
  const skillText = readFileSync(join(SKILL_DIR, 'SKILL.md'), 'utf8');
  assert.equal(readFrontMatter(skillText).fields.name, 'docket');
  assert.match(skillText, /\(assets\/template\.md\)/);
  assert.match(skillText, /\.cedarloom\/docket\/template\.md/);
  assert.match(skillText, /XDG_CONFIG_HOME:-~\/\.config\}\/cedarloom\/docket\/template\.md/);
  assert.match(skillText, /question tool only when the user asks for it/);
  for (const name of ['summary', 'count', 'answer', '#questions', 'n', 'question', 'context', 'recommended', 'reason', '#options', 'key', 'text']) {
    assert.ok(DEFAULT_TEMPLATE.includes(`{{${name}}}`), `assets/template.md documents {{${name}}}`);
  }

  const version = JSON.parse(readFileSync(join(ROOT, '.release-please-manifest.json'), 'utf8'))['.'];
  const portable = JSON.parse(readFileSync(join(ROOT, 'plugins/cedarloom-docket/plugin.json'), 'utf8'));
  assert.deepEqual(validateAgentPluginManifest(portable, 'plugins/cedarloom-docket/plugin.json'), []);
  assert.equal(portable.version, version);
  assert.deepEqual(validateRepoManifests(ROOT, { runCli: false }), []);
  const bundle = JSON.parse(readFileSync(join(ROOT, 'plugins/cedarloom-skills/.claude-plugin/plugin.json'), 'utf8'));
  assert.ok(bundle.dependencies.includes('cedarloom-docket'));
  for (const user of ['refine', 'spec']) {
    const claude = JSON.parse(readFileSync(join(ROOT, `plugins/cedarloom-${user}/.claude-plugin/plugin.json`), 'utf8'));
    assert.deepEqual(claude.dependencies, ['cedarloom-docket']);
  }
  const link = join(ROOT, 'skills/docket');
  assert.equal(lstatSync(link).isSymbolicLink(), true);
  assert.equal(readlinkSync(link), '../plugins/cedarloom-docket/skills/docket');
  assert.equal(readFileSync(join(skillPath('docket'), 'SKILL.md'), 'utf8'), skillText);
});

test('refine and spec ask open decisions through docket in one bulk text', () => {
  const refine = readFileSync(join(skillPath('refine'), 'SKILL.md'), 'utf8');
  const settle = readFileSync(referencePath('spec', 'settle.md'), 'utf8');
  for (const text of [refine, settle]) {
    assert.match(text, /one bulk text by the `docket` skill/);
    assert.match(text, /question tool only when the user asks for it/);
    assert.match(text, /without it, in one message: a short summary, then each question numbered/);
    assert.doesNotMatch(text, /\(Recommended\)/);
  }
});
