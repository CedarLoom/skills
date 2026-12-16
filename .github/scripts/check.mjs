// Repository check orchestrator for local runs and CI.
// Usage: node .github/scripts/check.mjs [--imports] [--only core|manifests|imports|tests]
import { spawnSync } from 'node:child_process';
import { closeSync, fstatSync, mkdtempSync, openSync, readdirSync, readSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { GIT, NO_FSMONITOR, gitEnv } from '../../lib/git.mts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const CI = Boolean(process.env.CI);
const node = (...args) => [process.execPath, ...args];
const tmp = mkdtempSync(join(tmpdir(), 'skills-check-'));
process.on('exit', () => rmSync(tmp, { recursive: true, force: true }));

if (!GIT) {
  console.error('check: git binary not found');
  process.exit(1);
}

// git grep: exit 0 match (fail), exit 1 no match (pass), anything else an error.
const noMatch = (pattern, pathspecs) => ({
  argv: [GIT, ...NO_FSMONITOR, 'grep', '-nIP', pattern, '--', '.', ...pathspecs],
  pass: 1,
  env: { LC_ALL: 'C.UTF-8' },
});

function unitTestArgs() {
  const dir = join(ROOT, 'test');
  let files;
  try {
    files = readdirSync(dir).filter((f) => f.endsWith('.test.mjs')).sort().map((f) => `test/${f}`);
  } catch (e) {
    if (e && e.code === 'ENOENT') return { error: 'no test directory found' };
    throw e;
  }
  if (!files.length) return { error: 'no test/*.test.mjs files found' };
  return node('--test', '--test-reporter=spec', ...files);
}

const GROUPS = {
  core: [
    ['Forbidden characters', [
      noMatch('\\x{2014}|[\\x{1F000}-\\x{1FAFF}\\x{2300}-\\x{23FF}\\x{2600}-\\x{27BF}\\x{2B00}-\\x{2BFF}]|\\x{FE0F}', [
        ':!*package-lock.json', ':!*pnpm-lock.yaml', ':!*.png', ':!*CHANGELOG.md',
      ]),
    ]],
    ['No AI attribution', [
      noMatch('(?:Co-Authored-By:.*(?:Claude|Anthropic|OpenAI|Codex|Gemini|Copilot)|Generated with \\[?(?:Claude|Codex|Gemini))', [
        ':!.github/scripts/check.mjs', ':!*CHANGELOG.md',
      ]),
    ]],
    ['TypeScript check', [
      node('node_modules/typescript/bin/tsc', '-p', 'tsconfig.json'),
      node('.github/scripts/tsconfig-check.mjs'),
    ]],
    ['Skill lint', [node('.github/scripts/skill-lint.mjs')]],
  ],
  imports: [
    ['Imports check', [node('.github/scripts/imports-check.mjs')]],
  ],
  manifests: [
    ['Manifests & schemas', [node('.github/scripts/manifests.mjs')]],
  ],
  tests: [
    ['Unit tests', [unitTestArgs()]],
  ],
};

function run(commands, outPath) {
  let text = '';
  for (const command of commands) {
    if ('error' in command) return { ok: false, text: command.error };
    const { argv: [program, ...args], pass = 0, env = {} } = Array.isArray(command) ? { argv: command } : command;
    const fd = openSync(outPath, 'w+');
    const r = spawnSync(program, args, {
      cwd: ROOT,
      env: { ...gitEnv(process.env), ...env },
      stdio: ['ignore', fd, fd],
      windowsHide: true,
      timeout: 120_000,
      killSignal: 'SIGKILL',
    });
    const buf = Buffer.alloc(fstatSync(fd).size);
    readSync(fd, buf, 0, buf.length, 0);
    closeSync(fd);
    text += buf.toString('utf8');
    if (r.status !== pass) return { ok: false, text: r.error?.message ?? (text || `exit ${r.status ?? r.signal}`) };
  }
  return { ok: true, text };
}

const { values } = parseArgs({
  options: {
    imports: { type: 'boolean', default: false },
    only: { type: 'string' },
  },
});

if (values.only !== undefined && !Object.hasOwn(GROUPS, values.only)) {
  console.error(`check: --only takes one of ${Object.keys(GROUPS).join(', ')}`);
  process.exit(1);
}

const selected = values.imports
  ? ['imports']
  : values.only !== undefined
    ? [values.only]
    : ['core', 'imports', 'manifests', 'tests'];

let failed = false;
for (const group of selected) {
  if (group === 'core' && !CI) console.log('SKIP  actionlint, REUSE, zizmor: they run in checks.yml');
  for (const [name, commands] of GROUPS[group]) {
    const start = Date.now();
    const { ok, text } = run(commands, join(tmp, 'out'));
    failed ||= !ok;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} (${((Date.now() - start) / 1000).toFixed(1)}s)`);
    if (CI) {
      if (text.trim()) console.log(text.trimEnd());
      if (!ok) console.log(`::error::${name} failed`);
    } else if (!ok) {
      for (const line of text.trimEnd().split('\n').slice(-40)) console.log(`      ${line}`);
    }
  }
}

process.exit(failed ? 1 : 0);
