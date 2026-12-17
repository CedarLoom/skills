// Renders open decisions as one bulk text the user answers in one reply: a short summary, then each question numbered with
// its context, options and recommended answer, in the layout of a template.
// Usage: node docket.mts <questions file> [--template <file>]
//   <questions file>: JSON { "summary": "...", "questions": [{ "question": "...?", "context": "...",
//   "options": { "<key>": "<text>" } (optional), "recommended": "<key or answer>", "reason": "..." }] }
//   The template: --template <file>, else .cedarloom/docket/template.md at the top of the current git repository (else of the
//   current folder), else ${XDG_CONFIG_HOME:-~/.config}/cedarloom/docket/template.md, else the skill's assets/template.md.
// Exit 0 printed, 1 any other failure, 2 a bad questions file or template.
import { readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { isAbsolute, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { GIT, gitArgs, gitOptions } from './lib/git.mts';
import { help } from './lib/help.mts';

export class BadInput extends Error {}

export type Question = { question: string; context: string; options?: Record<string, string>; recommended: string; reason: string };
export type Docket = { summary: string; questions: Question[] };
type Scope = { [name: string]: string | Scope[] };

export const DEFAULT_TEMPLATE = fileURLToPath(new URL('../assets/template.md', import.meta.url));
const TEMPLATE = join('docket', 'template.md');
const QUESTION_KEYS = new Set(['question', 'context', 'options', 'recommended', 'reason']);
// A section with its body, or a placeholder, in one pass: values put in are never read as tags.
const TOKEN = /\{\{#([a-z]+)\}\}([\s\S]*?)\{\{\/\1\}\}|\{\{([a-z]+)\}\}/g;
const QUESTIONS = /\{\{#questions\}\}[\s\S]*?\{\{\/questions\}\}/;
// What each question must show, so a reply (1 B, ok) means what the user saw.
const SHOWN = ['{{n}}', '{{question}}', '{{#options}}', '{{key}}', '{{text}}', '{{/options}}', '{{recommended}}'];

const readOrNull = (file: string) => {
  try { return readFileSync(file, 'utf8'); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null; throw e; }
};
const line = (value: unknown, what: string) => {
  if (typeof value !== 'string' || !value.trim()) throw new BadInput(`${what} must be a non-empty string`);
  return value.trim().replace(/\s+/g, ' ');
};

export function parseDocket(data: unknown): Docket {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) throw new BadInput('the questions file must hold a JSON object');
  const { summary, questions } = data as Record<string, unknown>;
  if (!Array.isArray(questions) || !questions.length) throw new BadInput('questions must be a non-empty array');
  return {
    summary: line(summary, 'summary'),
    questions: questions.map((q: unknown, i) => {
      const at = `questions[${i}]`;
      if (typeof q !== 'object' || q === null || Array.isArray(q)) throw new BadInput(`${at} must be an object`);
      const fields = q as Record<string, unknown>;
      const extra = Object.keys(fields).find((k) => !QUESTION_KEYS.has(k));
      if (extra) throw new BadInput(`${at}.${extra} is no field; fields: ${[...QUESTION_KEYS].join(', ')}`);
      const out: Question = {
        question: line(fields['question'], `${at}.question`),
        context: line(fields['context'], `${at}.context`),
        recommended: line(fields['recommended'], `${at}.recommended`),
        reason: line(fields['reason'], `${at}.reason`),
      };
      if (fields['options'] !== undefined) {
        const options = fields['options'];
        if (typeof options !== 'object' || options === null || Array.isArray(options) || Object.keys(options).length < 2) {
          throw new BadInput(`${at}.options must map at least two keys to their text`);
        }
        // No prototype: a key such as __proto__ stays an option.
        out.options = Object.create(null) as Record<string, string>;
        for (const [key, text] of Object.entries(options)) {
          if (!/^\S+$/.test(key)) throw new BadInput(`${at}.options key "${key}" must be one word`);
          out.options[key] = line(text, `${at}.options.${key}`);
        }
        if (!Object.hasOwn(out.options, out.recommended)) throw new BadInput(`${at}.recommended must be one of its option keys: ${Object.keys(out.options).join(', ')}`);
      }
      return out;
    }),
  };
}

function fill(text: string, scopes: Scope[]): string {
  const look = (name: string) => scopes.find((s) => Object.hasOwn(s, name))?.[name];
  const stray = /\{\{[^}]*\}\}/.exec(text.replace(TOKEN, ''));
  if (stray) throw new BadInput(`template: ${stray[0]} is no placeholder or closed section`);
  return text.replace(TOKEN, (_, section: string | undefined, body: string | undefined, name: string | undefined) => {
    const value = look(section ?? name ?? '');
    if (section !== undefined) {
      if (!Array.isArray(value)) throw new BadInput(`template: {{#${section}}} is no section here`);
      return value.map((item) => fill(body ?? '', [item, ...scopes])).join('');
    }
    if (typeof value !== 'string') throw new BadInput(`template: {{${name}}} is no placeholder here`);
    return value;
  });
}

// The template's text: comments and the lines of standalone section tags left out; one without a questions section is the
// block of each question inside the default template.
function layout(template: string): string {
  const uncomment = (text: string) => {
    // Until none is left: removing one comment can join the parts of another (<!<!---->--).
    let out = text;
    for (let last = ''; out !== last;) {
      last = out;
      out = out.replace(/^[ \t]*<!--(?:(?!-->)[\s\S])*-->[ \t]*(?:\n|$)/gm, '').replace(/<!--[\s\S]*?-->/g, '');
    }
    if (out.includes('<!--')) throw new BadInput('template: a <!-- comment without its -->');
    return out;
  };
  const clean = (text: string) => uncomment(text.replace(/\r\n?/g, '\n')).replace(/^[ \t]*(\{\{[#/][a-z]+\}\})[ \t]*\n/gm, '$1');
  const own = clean(template);
  const block = own.trim();
  if (!block) throw new BadInput('template: empty');
  const text = QUESTIONS.test(own) ? own : clean(readFileSync(DEFAULT_TEMPLATE, 'utf8')).replace(QUESTIONS, () => `{{#questions}}${block}\n{{/questions}}`);
  const missing = SHOWN.filter((tag) => !QUESTIONS.exec(text)?.[0].includes(tag));
  if (missing.length) throw new BadInput(`template: each question must show ${SHOWN.join(' ')}; missing ${missing.join(' ')}`);
  return text;
}

export function render(docket: Docket, template: string): string {
  const scope: Scope = {
    summary: docket.summary,
    count: String(docket.questions.length),
    answer: docket.questions.map((q, i) => `${i + 1} ${q.recommended}`).join(', '),
    questions: docket.questions.map((q, i) => ({
      n: String(i + 1),
      question: q.question,
      context: q.context,
      recommended: q.recommended,
      reason: q.reason,
      options: Object.entries(q.options ?? {}).map(([key, text]) => ({ key, text })),
    })),
  };
  return `${fill(layout(template), [scope]).replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim()}\n`;
}

// The top of the git repository holding `cwd`, else `cwd`.
function projectTop(cwd: string, env: NodeJS.ProcessEnv): string {
  if (!GIT) return cwd;
  const r = spawnSync(...gitArgs(cwd, ['rev-parse', '--show-toplevel']), { ...gitOptions(env, 10_000), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (r.error) throw r.error;
  return r.status === 0 && r.stdout.trim() ? r.stdout.trim() : cwd;
}

// The first template that exists: the project's, the user's, the default. The project's must stay inside the project, so a
// link in a checkout cannot put another file of the user's into the conversation.
export function pickTemplate(cwd: string, env: NodeJS.ProcessEnv = process.env): string {
  const top = projectTop(cwd, env);
  const project = join(top, '.cedarloom', TEMPLATE);
  let real: string | null = null;
  try { real = realpathSync(project); } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
  if (real !== null) {
    if (!real.startsWith(realpathSync(top) + sep)) throw new BadInput(`template ${project} leads outside the project`);
    return readFileSync(real, 'utf8');
  }
  const xdg = env['XDG_CONFIG_HOME'];
  const config = xdg && isAbsolute(xdg) ? xdg : join(env['HOME'] || homedir(), '.config');
  return readOrNull(join(config, 'cedarloom', TEMPLATE)) ?? readFileSync(DEFAULT_TEMPLATE, 'utf8');
}

function main(args: string[]): void {
  const usage = 'usage: node docket.mts <questions file> [--template <file>]';
  let parsed;
  try {
    parsed = parseArgs({ args, options: { template: { type: 'string' } }, allowPositionals: true });
  } catch (e) {
    if (String((e as NodeJS.ErrnoException).code).startsWith('ERR_PARSE_ARGS_')) throw new BadInput(`${(e as Error).message}; ${usage}`);
    throw e;
  }
  const { values, positionals } = parsed;
  if (positionals.length !== 1) throw new BadInput(usage);
  const text = readOrNull(resolve(positionals[0] ?? ''));
  if (text === null) throw new BadInput(`questions file ${positionals[0]} not found`);
  let data: unknown;
  try { data = JSON.parse(text); } catch (e) {
    if (e instanceof SyntaxError) throw new BadInput(`questions file: ${e.message}`);
    throw e;
  }
  const docket = parseDocket(data);
  const given = values.template === undefined ? undefined : readOrNull(resolve(values.template));
  if (given === null) throw new BadInput(`template ${values.template} not found`);
  process.stdout.write(render(docket, given ?? pickTemplate(process.cwd())));
}

function isMain(): boolean {
  try {
    return realpathSync(process.argv[1] ?? '') === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMain() && !help(import.meta.url, process.argv.slice(2))) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error(`docket: ${(e as Error).message.split('\n')[0]}`);
    process.exitCode = e instanceof BadInput ? 2 : 1;
  }
}
