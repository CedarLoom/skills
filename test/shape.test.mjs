import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  cpSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validateAgentPluginManifest, validateRepoManifests } from '../.github/scripts/manifests.mjs';
import { lintSkill, readFrontMatter } from '../.github/scripts/skill-lint.mjs';
import { GIT, NO_FSMONITOR, gitEnv, gitOptions } from '../lib/git.mts';
import { referencePath, skillPath } from '../lib/index.mts';
import {
  BadInput,
  layout,
  parseShapeInput,
  render,
  resolveConfig,
} from '../plugins/cedarloom-shape/skills/shape/scripts/shape.mts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SKILL_DIR = join(ROOT, 'plugins/cedarloom-shape/skills/shape');
const SCRIPT = join(SKILL_DIR, 'scripts/shape.mts');
const DEFAULT_FORMAT = readFileSync(join(SKILL_DIR, 'assets/format.md'), 'utf8');

const FULL_INPUT = {
  summary: 'Two goals shaped for the export command; one decision settled by repo rules and two need your call.',
  decisions: [
    {
      topic: 'architecture',
      title: 'Zero runtime dependencies',
      decision: 'Use Node.js built-ins only for template rendering.',
      reason: 'Repository rules forbid external runtime dependencies in skill scripts.',
      pros: ['Runs standalone with Node.js', 'No supply chain risk'],
      cons: ['Template parser is maintained locally'],
      confidence: 'high',
    },
  ],
  questions: [
    {
      topic: 'tickets',
      question: 'Split the ticket?',
      context: 'It needs five Done when items, one over the size M limit.',
      options: {
        yes: {
          text: 'Two tickets, parser first',
          pros: ['Each part ships and reverts alone'],
          cons: ['Two review cycles'],
        },
        no: {
          text: 'One ticket, drop docs item',
          pros: ['Single PR'],
          cons: ['Docs follow up needed'],
        },
      },
      recommended: 'yes',
      reason: 'Each part ships and reverts alone.',
      confidence: 'high',
    },
    {
      topic: 'general',
      question: 'Which output format comes first?',
      context: 'Users asked for both; the importer reads only JSON today.',
      options: { A: 'JSON', B: 'CSV' },
      recommended: 'A',
      reason: 'The importer reads JSON so a round trip test covers it.',
      confidence: 'medium',
    },
  ],
};

const FULL_OUTPUT = `Two goals shaped for the export command; one decision settled by repo rules and two need your call.

## Decisions made (1)

- **D1 [architecture] Zero runtime dependencies:** Use Node.js built-ins only for template rendering. (confidence: high)
  - Why: Repository rules forbid external runtime dependencies in skill scripts.
  - Pros:
    - Runs standalone with Node.js
    - No supply chain risk
  - Cons:
    - Template parser is maintained locally

## Needs your decision (2)

1. [tickets] **Split the ticket?** It needs five Done when items, one over the size M limit.
   - yes: Two tickets, parser first
     - Pros:
       - Each part ships and reverts alone
     - Cons:
       - Two review cycles
   - no: One ticket, drop docs item
     - Pros:
       - Single PR
     - Cons:
       - Docs follow up needed
   - Recommended: yes (confidence: high). Each part ships and reverts alone.

2. [general] **Which output format comes first?** Users asked for both; the importer reads only JSON today.
   - A: JSON
   - B: CSV
   - Recommended: A (confidence: medium). The importer reads JSON so a round trip test covers it.

Answer in one reply, for example \`1 yes, 2 A\` or \`override D1: ...\`, or \`ok\` to accept all decisions and recommendations.
`;

const RENDER_ONLY_INPUT = {
  summary: 'Spec drafted; two questions remain.',
  decisions: [],
  questions: [
    {
      question: 'Keep --out flag name?',
      context: 'Other commands use --out for output files.',
      options: { yes: 'Keep --out', no: 'Rename to --output' },
      recommended: 'yes',
      reason: 'Matches existing CLI conventions.',
      confidence: 'high',
    },
    {
      question: 'Default timeout seconds?',
      context: 'Network calls have no default timeout today.',
      recommended: '30',
      reason: 'Fast enough to catch hangs without false positives.',
      confidence: 'low',
    },
  ],
};

const RENDER_ONLY_OUTPUT = `Spec drafted; two questions remain.

## Needs your decision (2)

1. **Keep --out flag name?** Other commands use --out for output files.
   - yes: Keep --out
   - no: Rename to --output
   - Recommended: yes (confidence: high). Matches existing CLI conventions.

2. **Default timeout seconds?** Network calls have no default timeout today.
   - Recommended: 30 (confidence: low). Fast enough to catch hangs without false positives.

Answer in one reply, for example \`1 yes, 2 30\`, or \`ok\` to accept all recommendations.
`;

const DECISIONS_ONLY_INPUT = {
  summary: 'All points are settled by existing code; review before starting.',
  decisions: [
    {
      id: 'D1',
      topic: 'general',
      title: 'Reuse existing parser',
      decision: 'Extend parseArgs helper instead of adding a new module.',
      reason: 'Keeps one source of truth.',
      confidence: 'high',
    },
  ],
  questions: [],
};

const DECISIONS_ONLY_OUTPUT = `All points are settled by existing code; review before starting.

## Decisions made (1)

- **D1 [general] Reuse existing parser:** Extend parseArgs helper instead of adding a new module. (confidence: high)
  - Why: Keeps one source of truth.

Reply \`ok\` to accept all decisions, or \`override D1: ...\` to change any decision.
`;

const SHORT_Q = '{{n}} {{question}}{{#options}} {{key}}={{text}}{{/options}} -> {{recommended}} ({{confidence}})';

const CUSTOM_FORMAT = `<!-- Team layout: compact headings. -->
## Summary ({{decisionCount}} settled, {{questionCount}} open)
{{summary}}

{{#hasDecisions}}
### Settled
{{#decisions}}
* {{id}} {{title}}: {{decision}} [{{confidence}}]
{{/decisions}}
{{/hasDecisions}}

{{#hasQuestions}}
### Open
{{#questions}}
Q{{n}} {{question}} | {{#options}}{{key}}={{text}}; {{/options}}-> {{recommended}} [{{confidence}}]
{{/questions}}
{{/hasQuestions}}
Reply: {{answer}}
`;

function withTemp(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'shape-'));
  try {
    const home = join(dir, 'home');
    const config = join(dir, 'config');
    const work = join(dir, 'work');
    for (const d of [home, config, work]) mkdirSync(d);
    writeFileSync(join(dir, 'full.json'), JSON.stringify(FULL_INPUT));
    writeFileSync(join(dir, 'only-q.json'), JSON.stringify(RENDER_ONLY_INPUT));
    return fn({
      dir,
      home,
      config,
      work,
      fullInput: join(dir, 'full.json'),
      onlyQInput: join(dir, 'only-q.json'),
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function writeAt(file, text) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

function initGit(work) {
  assert.ok(GIT, 'git binary must be available');
  execFileSync(GIT, [...NO_FSMONITOR, '-C', work, 'init', '-q'], { ...gitOptions(), stdio: 'ignore' });
}

function runShape(args, { cwd, home, config, script = SCRIPT }) {
  // Empty PATH: no cedarloom; shape.mts finds git by absolute path.
  const env = { ...gitEnv(process.env), PATH: '', HOME: home, XDG_CONFIG_HOME: config };
  return spawnSync(process.execPath, [script, ...args], {
    cwd,
    env,
    encoding: 'utf8',
    timeout: 30_000,
    killSignal: 'SIGKILL',
    windowsHide: true,
  });
}

test('shape.mts --help prints usage and exits 0 without cedarloom on PATH', () => {
  withTemp(({ home, config, work }) => {
    const r = runShape(['--help'], { cwd: work, home, config });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Usage: node shape\.mts resolve/);
    assert.match(r.stdout, /node shape\.mts render/);
  });
});

test('render produces exact bulk output for decisions + questions, render-only, and decisions-only', () => {
  assert.equal(render(parseShapeInput(FULL_INPUT), DEFAULT_FORMAT), FULL_OUTPUT);
  assert.equal(render(parseShapeInput(RENDER_ONLY_INPUT), DEFAULT_FORMAT), RENDER_ONLY_OUTPUT);
  // Omitting `decisions` behaves identically to `decisions: []`.
  const { decisions: _omitted, ...noDecisionsKey } = RENDER_ONLY_INPUT;
  assert.equal(render(parseShapeInput(noDecisionsKey), DEFAULT_FORMAT), RENDER_ONLY_OUTPUT);
  assert.equal(render(parseShapeInput(DECISIONS_ONLY_INPUT), DEFAULT_FORMAT), DECISIONS_ONLY_OUTPUT);

  withTemp(({ home, config, work, fullInput, onlyQInput }) => {
    const rFull = runShape(['render', fullInput], { cwd: work, home, config });
    assert.equal(rFull.status, 0, rFull.stderr);
    assert.equal(rFull.stdout, FULL_OUTPUT);

    const rOnly = runShape(['render', onlyQInput], { cwd: work, home, config });
    assert.equal(rOnly.status, 0, rOnly.stderr);
    assert.equal(rOnly.stdout, RENDER_ONLY_OUTPUT);
  });
});

test('resolve defaults to shipped templates, presets, and format', () => {
  withTemp(({ home, config, work }) => {
    const r = runShape(['resolve', '--json'], { cwd: work, home, config });
    assert.equal(r.status, 0, r.stderr);
    const data = JSON.parse(r.stdout);
    assert.equal(data.preset, null);
    assert.deepEqual(data.presets, {
      full: ['general', 'architecture', 'tickets'],
      quick: ['general'],
    });
    assert.equal(data.format.source, 'shipped');
    assert.deepEqual(
      data.templates.map((t) => [t.name, t.source]),
      [['general', 'shipped'], ['architecture', 'shipped'], ['tickets', 'shipped']],
    );

    const textRes = runShape(['resolve'], { cwd: work, home, config });
    assert.equal(textRes.status, 0, textRes.stderr);
    assert.match(textRes.stdout, /Templates \(3\): general \[shipped\], architecture \[shipped\], tickets \[shipped\]/);
    assert.match(textRes.stdout, /# General checklist/);
    assert.match(textRes.stdout, /# Architecture checklist/);
    assert.match(textRes.stdout, /# Tickets checklist/);
  });
});

test('precedence: CLI > project config/files > user config/files > shipped defaults', () => {
  withTemp(({ dir, home, config, work, fullInput }) => {
    initGit(work);
    const sub = join(work, 'src/nested');
    mkdirSync(sub, { recursive: true });

    // User layer overrides default templates, adds a preset, overrides one shipped template, and sets format.
    writeAt(join(config, 'cedarloom/shape/templates/architecture.md'), '# User Architecture\n');
    writeAt(join(config, 'cedarloom/shape/templates/security.md'), '# User Security\n');
    writeAt(join(config, 'cedarloom/shape/custom-user-format.md'), CUSTOM_FORMAT);
    writeAt(
      join(config, 'cedarloom/shape/config.json'),
      JSON.stringify({
        templates: ['general', 'architecture'],
        presets: {
          quick: ['general', 'security'],
          sec: ['general', 'security'],
        },
        format: './custom-user-format.md',
      }),
    );

    const userRes = runShape(['resolve', '--json'], { cwd: sub, home, config });
    assert.equal(userRes.status, 0, userRes.stderr);
    const userJson = JSON.parse(userRes.stdout);
    assert.deepEqual(
      userJson.templates.map((t) => [t.name, t.source]),
      [['general', 'shipped'], ['architecture', 'user']],
    );
    assert.equal(userJson.format.source, 'user');
    assert.deepEqual(userJson.presets, {
      full: ['general', 'architecture', 'tickets'],
      quick: ['general', 'security'],
      sec: ['general', 'security'],
    });

    // Project layer overrides user templates, merges presets, overrides architecture, and project format.md beats user config format.
    writeAt(join(work, '.cedarloom/shape/templates/architecture.md'), '# Project Architecture\n');
    writeAt(join(work, '.cedarloom/shape/templates/perf.md'), '# Project Perf\n');
    writeAt(join(work, '.cedarloom/shape/format.md'), `{{summary}}\n{{#questions}}\n${SHORT_Q}\n{{/questions}}\n`);
    writeAt(
      join(work, '.cedarloom/shape/config.json'),
      JSON.stringify({
        templates: ['general', 'architecture', 'perf'],
        presets: {
          quick: ['general'],
          deep: ['general', 'architecture', 'security', 'perf', 'tickets'],
        },
      }),
    );
    // User format path replaced with an unreadable directory: never reached once project format.md applies.
    rmSync(join(config, 'cedarloom/shape/custom-user-format.md'));
    mkdirSync(join(config, 'cedarloom/shape/custom-user-format.md'));

    const projRes = runShape(['resolve', '--json'], { cwd: sub, home, config });
    assert.equal(projRes.status, 0, projRes.stderr);
    const projJson = JSON.parse(projRes.stdout);
    assert.deepEqual(
      projJson.templates.map((t) => [t.name, t.source]),
      [['general', 'shipped'], ['architecture', 'project'], ['perf', 'project']],
    );
    assert.equal(projJson.format.source, 'project');
    assert.equal(projJson.templates[1].content, '# Project Architecture\n');
    // Merged presets preserve user's `sec`, override `quick`, keep shipped `full`, add `deep`.
    assert.deepEqual(projJson.presets, {
      deep: ['general', 'architecture', 'security', 'perf', 'tickets'],
      full: ['general', 'architecture', 'tickets'],
      quick: ['general'],
      sec: ['general', 'security'],
    });

    // Project config.json `format` beats project `format.md`, including a relative path elsewhere inside the repo.
    writeAt(join(work, 'docs/team-format.md'), CUSTOM_FORMAT);
    writeAt(
      join(work, '.cedarloom/shape/config.json'),
      JSON.stringify({
        templates: ['general', 'architecture', 'perf'],
        format: '../../docs/team-format.md',
        presets: {
          deep: ['general', 'architecture', 'security', 'perf', 'tickets'],
        },
      }),
    );
    const projCfgFmt = runShape(['resolve', '--json'], { cwd: sub, home, config });
    assert.equal(projCfgFmt.status, 0, projCfgFmt.stderr);
    const projCfgJson = JSON.parse(projCfgFmt.stdout);
    assert.equal(projCfgJson.format.source, 'project');
    assert.equal(projCfgJson.format.path, realpathSync(join(work, 'docs/team-format.md')));

    // CLI --format overrides project config format (and supports shorthand fragment).
    const inlineFile = join(dir, 'inline.md');
    writeAt(inlineFile, SHORT_Q);
    const cliRender = runShape(['render', fullInput, '--format', inlineFile], { cwd: sub, home, config });
    assert.equal(cliRender.status, 0, cliRender.stderr);
    assert.match(cliRender.stdout, /1 Split the ticket\? yes=Two tickets, parser first no=One ticket, drop docs item -> yes \(high\)/);
    assert.match(cliRender.stdout, /## Decisions made \(1\)/);
  });
});

test('presets, --templates, --add-template, and --omit-template compose deterministically', () => {
  withTemp(({ dir, home, config, work }) => {
    const extraPath = join(dir, 'custom-extra.md');
    writeAt(extraPath, '# Custom Extra\n');

    const rPreset = runShape(['resolve', '--preset', 'quick', '--json'], { cwd: work, home, config });
    assert.equal(rPreset.status, 0, rPreset.stderr);
    const jPreset = JSON.parse(rPreset.stdout);
    assert.equal(jPreset.preset, 'quick');
    assert.deepEqual(jPreset.templates.map((t) => t.name), ['general']);

    const rComposed = runShape(
      ['resolve', '--preset', 'full', '--omit-template', 'tickets', '--add-template', extraPath, '--add-template', 'general', '--json'],
      { cwd: work, home, config },
    );
    assert.equal(rComposed.status, 0, rComposed.stderr);
    const jComposed = JSON.parse(rComposed.stdout);
    // `general` is not duplicated; `tickets` is omitted; `custom-extra` is appended from CLI.
    assert.deepEqual(
      jComposed.templates.map((t) => [t.name, t.source]),
      [['general', 'shipped'], ['architecture', 'shipped'], ['custom-extra', 'cli']],
    );

    const rExplicit = runShape(['resolve', '--templates', `tickets,${extraPath}`, '--json'], { cwd: work, home, config });
    assert.equal(rExplicit.status, 0, rExplicit.stderr);
    assert.deepEqual(
      JSON.parse(rExplicit.stdout).templates.map((t) => t.name),
      ['tickets', 'custom-extra'],
    );

    // Distinct files sharing basename `general` both stay active; consecutive spaces in paths are preserved.
    const spacedPath = join(dir, 'my  docs/general.md');
    writeAt(spacedPath, '# Custom General\n');
    const rSameBase = runShape(
      ['resolve', '--templates', spacedPath, '--add-template', 'general', '--json'],
      { cwd: work, home, config },
    );
    assert.equal(rSameBase.status, 0, rSameBase.stderr);
    const jSameBase = JSON.parse(rSameBase.stdout);
    assert.deepEqual(
      jSameBase.templates.map((t) => [t.name, t.source]),
      [['general', 'cli'], ['general', 'shipped']],
    );

    // Invalid combinations exit 2.
    for (const [args, pattern] of [
      [['resolve', '--preset', 'quick', '--templates', 'general'], /either --preset or --templates/],
      [['resolve', '--preset', 'nonexistent'], /preset "nonexistent" not found/],
      [['resolve', '--preset', 'toString'], /preset "toString" not found/],
      [['resolve', '--preset', 'quick', '--omit-template', 'general'], /at least one template is required/],
      [['resolve', '--templates', 'missing-name'], /template "missing-name" not found/],
      [['resolve', '--templates', 'general,,tickets'], /comma-separated list of non-empty/],
    ]) {
      const bad = runShape(args, { cwd: work, home, config });
      assert.equal(bad.status, 2, `expected exit 2 for ${args.join(' ')}, got ${bad.status}: ${bad.stderr}`);
      assert.match(bad.stderr, pattern);
    }
  });
});

test('project boundary security refuses symlinks and .. paths escaping the repository root', () => {
  withTemp(({ dir, home, config, work, fullInput }) => {
    initGit(work);
    const outsideFormat = join(dir, 'outside-format.md');
    const outsideTemplate = join(dir, 'outside-template.md');
    const outsideConfig = join(dir, 'outside-config.json');
    writeAt(outsideFormat, CUSTOM_FORMAT);
    writeAt(outsideTemplate, '# Outside\n');
    writeAt(outsideConfig, JSON.stringify({ templates: ['general'] }));

    // 1. Symlink at .cedarloom/shape/format.md escaping repo.
    mkdirSync(join(work, '.cedarloom/shape'), { recursive: true });
    symlinkSync(outsideFormat, join(work, '.cedarloom/shape/format.md'));
    const rFmtLink = runShape(['render', fullInput], { cwd: work, home, config });
    assert.equal(rFmtLink.status, 2);
    assert.match(rFmtLink.stderr, /leads outside the project/);
    rmSync(join(work, '.cedarloom/shape/format.md'));

    // 2. Dangling symlink at .cedarloom/shape/format.md pointing outside repo.
    symlinkSync(join(dir, 'missing-outside.md'), join(work, '.cedarloom/shape/format.md'));
    const rDangling = runShape(['render', fullInput], { cwd: work, home, config });
    assert.equal(rDangling.status, 2);
    assert.match(rDangling.stderr, /leads outside the project/);
    rmSync(join(work, '.cedarloom/shape/format.md'));

    // 3. Symlink at .cedarloom/shape/config.json escaping repo.
    symlinkSync(outsideConfig, join(work, '.cedarloom/shape/config.json'));
    const rCfgLink = runShape(['resolve'], { cwd: work, home, config });
    assert.equal(rCfgLink.status, 2);
    assert.match(rCfgLink.stderr, /leads outside the project/);
    rmSync(join(work, '.cedarloom/shape/config.json'));

    // 4. Symlink at .cedarloom/shape/templates/general.md escaping repo.
    mkdirSync(join(work, '.cedarloom/shape/templates'), { recursive: true });
    symlinkSync(outsideTemplate, join(work, '.cedarloom/shape/templates/general.md'));
    const rTplLink = runShape(['resolve'], { cwd: work, home, config });
    assert.equal(rTplLink.status, 2);
    assert.match(rTplLink.stderr, /leads outside the project/);
    rmSync(join(work, '.cedarloom/shape/templates/general.md'));

    // 5. `..` escape in project config.json format, templates, and presets, plus absolute path outside repo.
    for (const cfg of [
      { format: '../../../outside-format.md' },
      { format: outsideFormat },
      { templates: ['../../../outside-template.md'] },
      { presets: { evil: ['../../../outside-template.md'] } },
    ]) {
      writeAt(join(work, '.cedarloom/shape/config.json'), JSON.stringify(cfg));
      const r = runShape(['resolve'], { cwd: work, home, config });
      assert.equal(r.status, 2, `expected exit 2 for ${JSON.stringify(cfg)}`);
      assert.match(r.stderr, /leads outside the project/);
    }
    rmSync(join(work, '.cedarloom/shape'), { recursive: true, force: true });

    // 6. Symlinked .cedarloom/shape directory escaping repo.
    const outsideDir = join(dir, 'outside-shape-dir');
    mkdirSync(outsideDir);
    symlinkSync(outsideDir, join(work, '.cedarloom/shape'));
    const rDirLink = runShape(['resolve'], { cwd: work, home, config });
    assert.equal(rDirLink.status, 2);
    assert.match(rDirLink.stderr, /leads outside the project/);
    rmSync(join(work, '.cedarloom/shape'));

    // 7. Dangling ancestor symlink at .cedarloom/shape pointing outside repo.
    symlinkSync(join(dir, 'does-not-exist-outside'), join(work, '.cedarloom/shape'));
    const rDanglingDir = runShape(['resolve'], { cwd: work, home, config });
    assert.equal(rDanglingDir.status, 2);
    assert.match(rDanglingDir.stderr, /leads outside the project/);
    rmSync(join(work, '.cedarloom/shape'));

    // 8. Circular symlink and non-directory parent exit 2 (never exit 1).
    mkdirSync(join(work, '.cedarloom/shape'), { recursive: true });
    symlinkSync(join(work, '.cedarloom/shape/format.md'), join(work, '.cedarloom/shape/format.md'));
    const rLoop = runShape(['render', fullInput], { cwd: work, home, config });
    assert.equal(rLoop.status, 2);
    assert.match(rLoop.stderr, /circular symlink/);
    rmSync(join(work, '.cedarloom/shape'), { recursive: true, force: true });

    writeAt(join(work, '.cedarloom/shape'), 'not a directory');
    const rNotDir = runShape(['resolve'], { cwd: work, home, config });
    assert.equal(rNotDir.status, 2);
    assert.match(rNotDir.stderr, /non-directory component/);
  });
});

test('bad inputs, invalid confidence, and broken format templates fail deterministically with exit 2', () => {
  const badInputs = [
    [{ summary: 'S', decisions: [], questions: [] }, /at least one decision or question/],
    [{ ...FULL_INPUT, extra: 1 }, /top-level extra is no field/],
    [{ ...FULL_INPUT, decisions: [{ ...FULL_INPUT.decisions[0], confidence: 'sure' }] }, /decisions\[0\]\.confidence must be high, medium, or low/],
    [{ ...FULL_INPUT, questions: [{ ...FULL_INPUT.questions[0], confidence: 'certain' }] }, /questions\[0\]\.confidence must be high, medium, or low/],
    [{ ...FULL_INPUT, questions: [{ ...FULL_INPUT.questions[0], recommended: 'maybe' }] }, /recommended must be one of its option keys: yes, no/],
    [{ ...FULL_INPUT, questions: [{ ...FULL_INPUT.questions[0], options: { yes: 'only one' } }] }, /at least two keys/],
    [{ ...FULL_INPUT, questions: [{ ...FULL_INPUT.questions[0], answer: 'x' }] }, /questions\[0\]\.answer is no field/],
    [
      {
        ...FULL_INPUT,
        decisions: [
          { ...FULL_INPUT.decisions[0], id: 'D1' },
          { ...FULL_INPUT.decisions[0], id: 'D1' },
        ],
      },
      /duplicates an earlier decision id/,
    ],
  ];
  for (const [data, pattern] of badInputs) {
    assert.throws(
      () => parseShapeInput(data),
      (e) => e instanceof BadInput && pattern.test(e.message),
      String(pattern),
    );
  }

  const badTemplates = [
    [`{{summary}}\n{{#questions}}${SHORT_Q} {{titel}}{{/questions}}`, /\{\{titel\}\} is no placeholder here/],
    // Unknown placeholder inside {{#decisions}} is caught even when decisions is empty!
    [`{{summary}}\n{{#decisions}}{{titel}}{{/decisions}}\n{{#questions}}${SHORT_Q}{{/questions}}`, /\{\{titel\}\} is no placeholder here/],
    [`{{summary}}\n{{#questions}}${SHORT_Q}`, /\{\{#questions\}\} is no placeholder or closed section/],
    [`{{#options}}{{key}}{{/options}}{{#questions}}${SHORT_Q}{{/questions}}`, /\{\{#options\}\} is no section here/],
    [`{{summary}} <!<!---->-- {{#questions}}${SHORT_Q}{{/questions}}`, /a <!-- comment without its -->/],
    ['{{summary}}\n{{#questions}}{{n}}. {{question}} {{#options}}{{key}}={{text}}{{/options}} -> {{recommended}}\n{{/questions}}', /missing \{\{confidence\}\}/],
    ['{{n}}. {{question}} -> {{recommended}} ({{confidence}})', /missing \{\{#options\}\} \{\{key\}\} \{\{text\}\} \{\{\/options\}\}/],
    ['{{summary}}\n{{#questions}}{{n}} {{question}} {{key}} {{text}} {{#options}}x{{/options}} {{recommended}} {{confidence}}{{/questions}}', /\{\{key\}\} is no placeholder here/],
    // Nesting bypasses rejected: option {{text}} hidden inside {{#pros}}, or {{recommended}}/{{confidence}} hidden inside {{#options}}.
    ['{{summary}}\n{{#questions}}{{n}}. {{question}} {{#options}}- {{key}}{{#pros}} {{text}}{{/pros}}{{/options}} -> {{recommended}} ({{confidence}}){{/questions}}', /missing \{\{text\}\}/],
    ['{{summary}}\n{{#questions}}{{n}}. {{question}} {{#options}}- {{key}}: {{text}} -> {{recommended}} ({{confidence}}){{/options}}{{/questions}}', /missing \{\{recommended\}\} \{\{confidence\}\}/],
    ['<!-- only comment -->', /template: empty/],
  ];
  for (const [tpl, pattern] of badTemplates) {
    assert.throws(
      () => layout(tpl),
      (e) => e instanceof BadInput && pattern.test(e.message),
      String(pattern),
    );
  }

  // CLI exit 2 checks.
  withTemp(({ dir, home, config, work }) => {
    writeAt(join(dir, 'bad.json'), '{"summary":');
    for (const [args, pattern] of [
      [[], /usage: node shape\.mts/],
      [['unknown'], /unknown subcommand "unknown"/],
      [['render', join(dir, 'bad.json')], /^shape: input file: /],
      [['render', join(dir, 'none.json')], /input file .*none\.json not found/],
      [['render', join(dir, 'bad.json'), '--bogus', '1'], /Unknown option '--bogus'/],
      [['resolve', 'extra-pos'], /unexpected argument "extra-pos"/],
    ]) {
      const r = runShape(args, { cwd: work, home, config });
      assert.equal(r.status, 2, `expected exit 2 for ${args.join(' ')}: ${r.stderr}`);
      assert.match(r.stderr, pattern);
    }
  });
});

test('values are literal (no recursive tag expansion), comments preserve content newlines, and __proto__ is safe', () => {
  const literalData = {
    summary: 'Keep {{answer}} and $& as is.',
    decisions: [],
    questions: [
      {
        question: 'Use literal {{n}}?',
        context: 'Two\n  lines   here.',
        recommended: 'yes',
        reason: 'Literal $1 stays literal.',
        confidence: 'high',
      },
    ],
  };
  assert.equal(
    render(parseShapeInput(literalData), `{{summary}}\n{{#questions}}{{context}} ${SHORT_Q}\n{{/questions}}`),
    'Keep {{answer}} and $& as is.\nTwo lines here. 1 Use literal {{n}}? -> yes (high)\n',
  );

  // __proto__ as option key stays an ordinary option.
  const protoJson = '{"summary":"S.","questions":[{"question":"Q?","context":"C.","options":{"__proto__":"first","keep":"second"},"recommended":"__proto__","reason":"R.","confidence":"high"}]}';
  assert.equal(
    render(parseShapeInput(JSON.parse(protoJson)), `{{#questions}}${SHORT_Q}{{/questions}}`).trim(),
    '1 Q? __proto__=first keep=second -> __proto__ (high)',
  );

  // Inline HTML comment keeps the trailing newline of content lines.
  const commented = `## Status <!-- shown first -->\n{{summary}}\n  <!-- one\n  line -->\n{{#questions}}\n${SHORT_Q}\n{{/questions}}`;
  assert.equal(
    render(parseShapeInput(RENDER_ONLY_INPUT), commented),
    `## Status\n${RENDER_ONLY_INPUT.summary}\n1 Keep --out flag name? yes=Keep --out no=Rename to --output -> yes (high)\n2 Default timeout seconds? -> 30 (low)\n`,
  );
});

test('isolated copy of shape skill runs standalone without repository lib/ or cedarloom on PATH', () => {
  withTemp(({ dir, home, config, fullInput }) => {
    const isolated = join(dir, 'shape-copy');
    cpSync(SKILL_DIR, isolated, { recursive: true });
    const script = join(isolated, 'scripts/shape.mts');

    const res = runShape(['resolve', '--json'], { cwd: dir, home, config, script });
    assert.equal(res.status, 0, res.stderr);
    assert.equal(JSON.parse(res.stdout).templates.length, 3);

    const rendered = runShape(['render', fullInput], { cwd: dir, home, config, script });
    assert.equal(rendered.status, 0, rendered.stderr);
    assert.equal(rendered.stdout, FULL_OUTPUT);
  });
});

test('shape skill passes lint, documents placeholders and assets, and is packaged like the other skills', () => {
  const lint = lintSkill(SKILL_DIR);
  assert.deepEqual(lint.errors, []);
  assert.deepEqual(lint.warnings, []);

  const skillText = readFileSync(join(SKILL_DIR, 'SKILL.md'), 'utf8');
  assert.equal(readFrontMatter(skillText).fields.name, 'shape');
  for (const link of [
    '(assets/config.json)',
    '(assets/format.md)',
    '(assets/templates/general.md)',
    '(assets/templates/architecture.md)',
    '(assets/templates/tickets.md)',
  ]) {
    assert.ok(skillText.includes(link), `SKILL.md must link ${link}`);
  }
  assert.match(skillText, /\.cedarloom\/shape\//);
  assert.match(skillText, /XDG_CONFIG_HOME:-~\/\.config\}\/cedarloom\/shape\//);
  assert.match(skillText, /question tool only when the user asks for it/);
  assert.match(skillText, /Render-only/);

  for (const tag of [
    'summary',
    'decisionCount',
    'questionCount',
    'answer',
    '#decisions',
    'id',
    'topic',
    'title',
    'decision',
    'reason',
    '#pros',
    '#cons',
    'text',
    'confidence',
    '#questions',
    'n',
    'question',
    'context',
    '#options',
    'key',
    'recommended',
  ]) {
    assert.ok(DEFAULT_FORMAT.includes(`{{${tag}}}`), `assets/format.md documents {{${tag}}}`);
  }

  const version = JSON.parse(readFileSync(join(ROOT, '.release-please-manifest.json'), 'utf8'))['.'];
  const portable = JSON.parse(readFileSync(join(ROOT, 'plugins/cedarloom-shape/plugin.json'), 'utf8'));
  assert.deepEqual(validateAgentPluginManifest(portable, 'plugins/cedarloom-shape/plugin.json'), []);
  assert.equal(portable.version, version);
  assert.deepEqual(validateRepoManifests(ROOT, { runCli: false }), []);

  const bundle = JSON.parse(readFileSync(join(ROOT, 'plugins/cedarloom-skills/.claude-plugin/plugin.json'), 'utf8'));
  assert.ok(bundle.dependencies.includes('cedarloom-shape'));
  assert.ok(!bundle.dependencies.includes('cedarloom-docket'));
  for (const user of ['refine', 'spec']) {
    const claude = JSON.parse(readFileSync(join(ROOT, `plugins/cedarloom-${user}/.claude-plugin/plugin.json`), 'utf8'));
    assert.deepEqual(claude.dependencies, ['cedarloom-shape']);
  }

  const link = join(ROOT, 'skills/shape');
  assert.equal(lstatSync(link).isSymbolicLink(), true);
  assert.equal(readlinkSync(link), '../plugins/cedarloom-shape/skills/shape');
  assert.equal(readFileSync(join(skillPath('shape'), 'SKILL.md'), 'utf8'), skillText);
});

test('refine and spec delegate bulk open decisions to shape in render-only mode', () => {
  const refine = readFileSync(join(skillPath('refine'), 'SKILL.md'), 'utf8');
  const settle = readFileSync(referencePath('spec', 'settle.md'), 'utf8');
  for (const text of [refine, settle]) {
    assert.match(text, /one bulk text by the `shape` skill in render-only mode/);
    assert.match(text, /question tool only when the user asks for it/);
    assert.match(text, /without it, in one message: a short summary, then each question numbered/);
    assert.doesNotMatch(text, /\bdocket\b/i);
    assert.doesNotMatch(text, /\(Recommended\)/);
  }

  // Also test resolveConfig programmatic API directly in an isolated temp directory.
  withTemp(({ work, home, config }) => {
    const resolved = resolveConfig({ cwd: work, env: { ...process.env, HOME: home, XDG_CONFIG_HOME: config } });
    assert.equal(resolved.templates.length, 3);
  });
});
