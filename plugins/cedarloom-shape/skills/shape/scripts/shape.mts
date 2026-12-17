// Plans and refines one or multiple goals using composable checklist templates and renders settled decisions and open
// questions in one uniform bulk text from a configurable format template.
// Usage: node shape.mts resolve [--preset <name>] [--templates <a,b>] [--add-template <name|file>]... [--omit-template <name>]... [--format <file>] [--json]
//        node shape.mts render <input.json> [--format <file>]
//
// Precedence: CLI flags > project (.cedarloom/shape/) > user (${XDG_CONFIG_HOME:-~/.config}/cedarloom/shape/) > shipped (assets/).
// Project config, template and format paths must resolve strictly inside the repository root.
// Exit 0 on success, 1 on unexpected failure, 2 on bad input, config, template, or project boundary violation.
import { spawnSync } from 'node:child_process';
import { readFileSync, readlinkSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { GIT, gitArgs, gitOptions } from './lib/git.mts';
import { help } from './lib/help.mts';

export class BadInput extends Error {}

export type Confidence = 'high' | 'medium' | 'low';
export type SourceLayer = 'cli' | 'project' | 'user' | 'shipped';

export type Decision = {
  id: string;
  topic: string;
  title: string;
  decision: string;
  reason: string;
  pros: string[];
  cons: string[];
  confidence: Confidence;
};

export type QuestionOption = {
  text: string;
  pros: string[];
  cons: string[];
};

export type Question = {
  topic: string;
  question: string;
  context: string;
  options?: Record<string, QuestionOption>;
  recommended: string;
  reason: string;
  confidence: Confidence;
};

export type ShapeInput = {
  summary: string;
  decisions: Decision[];
  questions: Question[];
};

export type ResolvedFile = {
  source: SourceLayer;
  path: string;
  content: string;
};

export type ResolvedTemplate = ResolvedFile & {
  name: string;
};

export type ResolvedShape = {
  preset: string | null;
  presets: Record<string, string[]>;
  configs: {
    project: string | null;
    user: string | null;
    shipped: string;
  };
  format: ResolvedFile;
  templates: ResolvedTemplate[];
};

export type ResolveOptions = {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  preset?: string;
  templates?: string[];
  addTemplates?: string[];
  omitTemplates?: string[];
  format?: string;
};

type ParsedConfig = {
  templates?: string[];
  presets?: Record<string, string[]>;
  format?: string;
};

type PresetEntry = {
  origin: Exclude<SourceLayer, 'cli'>;
  templates: string[];
};

type TemplateRef = {
  spec: string;
  origin: SourceLayer;
};

type Scope = { [name: string]: string | Scope[] };

const ASSETS_DIR = fileURLToPath(new URL('../assets', import.meta.url));
export const DEFAULT_CONFIG_PATH = join(ASSETS_DIR, 'config.json');
export const DEFAULT_FORMAT_PATH = join(ASSETS_DIR, 'format.md');
export const DEFAULT_TEMPLATES_DIR = join(ASSETS_DIR, 'templates');
export const CONFIDENCE_LEVELS = new Set<Confidence>(['high', 'medium', 'low']);

const SHAPE_DIR = 'shape';
const CONFIG_NAME = 'config.json';
const FORMAT_NAME = 'format.md';
const TEMPLATES_DIR = 'templates';

const TEMPLATE_NAME = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;
const TOP_KEYS = new Set(['summary', 'decisions', 'questions']);
const DECISION_KEYS = new Set(['id', 'topic', 'title', 'decision', 'reason', 'pros', 'cons', 'confidence']);
const QUESTION_KEYS = new Set(['topic', 'question', 'context', 'options', 'recommended', 'reason', 'confidence']);
const OPTION_KEYS = new Set(['text', 'pros', 'cons']);
const CONFIG_KEYS = new Set(['templates', 'presets', 'format']);

// A section with its body, or a placeholder, in one pass: values substituted are never re-parsed as tags.
const TOKEN = /\{\{#([a-zA-Z]+)\}\}([\s\S]*?)\{\{\/\1\}\}|\{\{([a-zA-Z]+)\}\}/g;
const QUESTIONS_SECTION = /\{\{#questions\}\}([\s\S]*?)\{\{\/questions\}\}/;
const OPTIONS_SECTION = /\{\{#options\}\}([\s\S]*?)\{\{\/options\}\}/;
const SECTION_BLOCK = /\{\{#([a-zA-Z]+)\}\}[\s\S]*?\{\{\/\1\}\}/g;
const FULL_SECTION_OPEN = /\{\{#(?:questions|decisions)\}\}/;
const REQUIRED_QUESTION_TAGS = [
  '{{n}}',
  '{{question}}',
  '{{#options}}',
  '{{key}}',
  '{{text}}',
  '{{/options}}',
  '{{recommended}}',
  '{{confidence}}',
] as const;

const ITEM_SCHEMA: Scope = { text: '' };
const OPTION_SCHEMA: Scope = {
  key: '',
  text: '',
  pros: [ITEM_SCHEMA],
  cons: [ITEM_SCHEMA],
  hasPros: [{}],
  hasCons: [{}],
};
const DECISION_SCHEMA: Scope = {
  id: '',
  topic: '',
  hasTopic: [{}],
  title: '',
  decision: '',
  reason: '',
  confidence: '',
  pros: [ITEM_SCHEMA],
  cons: [ITEM_SCHEMA],
  hasPros: [{}],
  hasCons: [{}],
};
const QUESTION_SCHEMA: Scope = {
  n: '',
  topic: '',
  hasTopic: [{}],
  question: '',
  context: '',
  recommended: '',
  reason: '',
  confidence: '',
  options: [OPTION_SCHEMA],
  hasOptions: [{}],
};
const ROOT_SCHEMA: Scope = {
  summary: '',
  decisionCount: '',
  questionCount: '',
  answer: '',
  hasDecisions: [{}],
  hasQuestions: [{}],
  noQuestions: [{}],
  decisions: [DECISION_SCHEMA],
  questions: [QUESTION_SCHEMA],
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readTextFile(file: string, label: string, optional: boolean): string | null {
  try {
    return readFileSync(file, 'utf8');
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') {
      if (optional) return null;
      throw new BadInput(`${label} not found`);
    }
    if (code === 'EISDIR') throw new BadInput(`${label} is a directory, not a file`);
    if (code === 'ENOTDIR') throw new BadInput(`${label} path has a non-directory component`);
    if (code === 'ELOOP') throw new BadInput(`${label} has a circular symlink`);
    throw e;
  }
}

function line(value: unknown, what: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new BadInput(`${what} must be a non-empty string`);
  return value.trim().replace(/\s+/g, ' ');
}

function pathValue(value: unknown, what: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new BadInput(`${what} must be a non-empty string`);
  if (/[\r\n]/.test(value)) throw new BadInput(`${what} must not contain line breaks`);
  return value.trim();
}

function parseConfidence(value: unknown, what: string): Confidence {
  if (typeof value !== 'string' || !CONFIDENCE_LEVELS.has(value as Confidence)) {
    throw new BadInput(`${what} must be high, medium, or low`);
  }
  return value as Confidence;
}

function parseStringList(value: unknown, what: string): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new BadInput(`${what} must be an array of strings`);
  return value.map((item, i) => line(item, `${what}[${i}]`));
}

function parseNonEmptyPathList(value: unknown, what: string): string[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new BadInput(`${what} must be a non-empty array of strings`);
  }
  return value.map((item, i) => pathValue(item, `${what}[${i}]`));
}

function parseOptionValue(value: unknown, what: string): QuestionOption {
  if (typeof value === 'string') {
    return { text: line(value, what), pros: [], cons: [] };
  }
  if (!isRecord(value)) {
    throw new BadInput(`${what} must be a string or an object with text, optional pros and cons`);
  }
  const extra = Object.keys(value).find((k) => !OPTION_KEYS.has(k));
  if (extra) throw new BadInput(`${what}.${extra} is no field; fields: ${[...OPTION_KEYS].join(', ')}`);
  return {
    text: line(value['text'], `${what}.text`),
    pros: parseStringList(value['pros'], `${what}.pros`),
    cons: parseStringList(value['cons'], `${what}.cons`),
  };
}

export function parseShapeInput(data: unknown): ShapeInput {
  if (!isRecord(data)) throw new BadInput('the input file must hold a JSON object');
  const extraTop = Object.keys(data).find((k) => !TOP_KEYS.has(k));
  if (extraTop) throw new BadInput(`top-level ${extraTop} is no field; fields: ${[...TOP_KEYS].join(', ')}`);

  const summary = line(data['summary'], 'summary');
  const rawDecisions = data['decisions'];
  const rawQuestions = data['questions'];

  if (rawDecisions !== undefined && !Array.isArray(rawDecisions)) {
    throw new BadInput('decisions must be an array');
  }
  if (rawQuestions !== undefined && !Array.isArray(rawQuestions)) {
    throw new BadInput('questions must be an array');
  }

  const seenIds = new Set<string>();
  const decisions: Decision[] = (rawDecisions ?? []).map((item: unknown, i) => {
    const at = `decisions[${i}]`;
    if (!isRecord(item)) throw new BadInput(`${at} must be an object`);
    const extra = Object.keys(item).find((k) => !DECISION_KEYS.has(k));
    if (extra) throw new BadInput(`${at}.${extra} is no field; fields: ${[...DECISION_KEYS].join(', ')}`);
    const id = item['id'] === undefined ? `D${i + 1}` : line(item['id'], `${at}.id`);
    if (!/^\S+$/.test(id)) throw new BadInput(`${at}.id "${id}" must be one word`);
    if (seenIds.has(id)) throw new BadInput(`${at}.id "${id}" duplicates an earlier decision id`);
    seenIds.add(id);
    return {
      id,
      topic: item['topic'] === undefined ? '' : line(item['topic'], `${at}.topic`),
      title: line(item['title'], `${at}.title`),
      decision: line(item['decision'], `${at}.decision`),
      reason: line(item['reason'], `${at}.reason`),
      pros: parseStringList(item['pros'], `${at}.pros`),
      cons: parseStringList(item['cons'], `${at}.cons`),
      confidence: parseConfidence(item['confidence'], `${at}.confidence`),
    };
  });

  const questions: Question[] = (rawQuestions ?? []).map((item: unknown, i) => {
    const at = `questions[${i}]`;
    if (!isRecord(item)) throw new BadInput(`${at} must be an object`);
    const extra = Object.keys(item).find((k) => !QUESTION_KEYS.has(k));
    if (extra) throw new BadInput(`${at}.${extra} is no field; fields: ${[...QUESTION_KEYS].join(', ')}`);
    const out: Question = {
      topic: item['topic'] === undefined ? '' : line(item['topic'], `${at}.topic`),
      question: line(item['question'], `${at}.question`),
      context: line(item['context'], `${at}.context`),
      recommended: line(item['recommended'], `${at}.recommended`),
      reason: line(item['reason'], `${at}.reason`),
      confidence: parseConfidence(item['confidence'], `${at}.confidence`),
    };
    if (item['options'] !== undefined) {
      const rawOptions = item['options'];
      if (!isRecord(rawOptions) || Object.keys(rawOptions).length < 2) {
        throw new BadInput(`${at}.options must map at least two keys to their text`);
      }
      // Null-prototype map keeps keys such as __proto__ as ordinary options.
      const options = Object.create(null) as Record<string, QuestionOption>;
      for (const [key, val] of Object.entries(rawOptions)) {
        if (!/^\S+$/.test(key)) throw new BadInput(`${at}.options key "${key}" must be one word`);
        options[key] = parseOptionValue(val, `${at}.options.${key}`);
      }
      if (!Object.hasOwn(options, out.recommended)) {
        throw new BadInput(`${at}.recommended must be one of its option keys: ${Object.keys(options).join(', ')}`);
      }
      out.options = options;
    }
    return out;
  });

  if (decisions.length === 0 && questions.length === 0) {
    throw new BadInput('input must contain at least one decision or question');
  }

  return { summary, decisions, questions };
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

function stripComments(text: string): string {
  // Repeat until fixed point: removing one comment can join parts of another (<!<!---->--).
  let out = text;
  for (let last = ''; out !== last;) {
    last = out;
    out = out
      .replace(/^[ \t]*<!--(?:(?!-->)[\s\S])*-->[ \t]*(?:\n|$)/gm, '')
      .replace(/<!--[\s\S]*?-->/g, '');
  }
  if (out.includes('<!--')) throw new BadInput('template: a <!-- comment without its -->');
  return out;
}

function cleanTemplate(text: string): string {
  return stripComments(text.replace(/\r\n?/g, '\n'))
    .replace(/^[ \t]*(\{\{[#/][a-zA-Z]+\}\})[ \t]*\n/gm, '$1')
    .replace(/^[ \t]*(\{\{[#/][a-zA-Z]+\}\})[ \t]*$/gm, '$1');
}

function stripNestedSections(body: string): string {
  let out = body;
  for (let last = ''; out !== last;) {
    last = out;
    out = out.replace(SECTION_BLOCK, '');
  }
  return out;
}

// Strips comments and standalone section-tag lines; a fragment without {{#questions}} or {{#decisions}}
// overrides only the question block inside the shipped default format template.
export function layout(template: string): string {
  const own = cleanTemplate(template);
  const block = own.trim();
  if (!block) throw new BadInput('template: empty');
  const isFull = FULL_SECTION_OPEN.test(own);
  const text = isFull
    ? own
    : cleanTemplate(readFileSync(DEFAULT_FORMAT_PATH, 'utf8')).replace(
        QUESTIONS_SECTION,
        () => `{{#questions}}${block}\n{{/questions}}`,
      );

  // Static validation catches stray tags, unclosed sections, and unknown placeholders in every branch.
  fill(text, [ROOT_SCHEMA]);

  const qMatch = QUESTIONS_SECTION.exec(text);
  const qBody = qMatch?.[1] ?? '';
  const qTopLevel = stripNestedSections(qBody);
  const qWithOptions = qBody.replace(/\{\{#hasOptions\}\}([\s\S]*?)\{\{\/hasOptions\}\}/g, '$1');
  const optMatch = OPTIONS_SECTION.exec(
    qWithOptions.replace(/\{\{#(?!options\}\})([a-zA-Z]+)\}\}[\s\S]*?\{\{\/\1\}\}/g, ''),
  );
  const optTopLevel = optMatch ? stripNestedSections(optMatch[1] ?? '') : '';

  const missing: string[] = [];
  for (const tag of ['{{n}}', '{{question}}'] as const) {
    if (!qTopLevel.includes(tag)) missing.push(tag);
  }
  if (!optMatch) {
    missing.push('{{#options}}', '{{key}}', '{{text}}', '{{/options}}');
  } else {
    for (const tag of ['{{key}}', '{{text}}'] as const) {
      if (!optTopLevel.includes(tag)) missing.push(tag);
    }
  }
  for (const tag of ['{{recommended}}', '{{confidence}}'] as const) {
    if (!qTopLevel.includes(tag)) missing.push(tag);
  }
  if (missing.length) {
    throw new BadInput(`template: each question must show ${REQUIRED_QUESTION_TAGS.join(' ')}; missing ${missing.join(' ')}`);
  }
  return text;
}

export function render(input: ShapeInput, template: string): string {
  const answer = input.questions.length
    ? input.questions.map((q, i) => `${i + 1} ${q.recommended}`).join(', ')
    : 'ok';
  const scope: Scope = {
    summary: input.summary,
    decisionCount: String(input.decisions.length),
    questionCount: String(input.questions.length),
    answer,
    hasDecisions: input.decisions.length ? [{}] : [],
    hasQuestions: input.questions.length ? [{}] : [],
    noQuestions: input.questions.length === 0 ? [{}] : [],
    decisions: input.decisions.map((d) => ({
      id: d.id,
      topic: d.topic,
      hasTopic: d.topic ? [{}] : [],
      title: d.title,
      decision: d.decision,
      reason: d.reason,
      confidence: d.confidence,
      pros: d.pros.map((text) => ({ text })),
      cons: d.cons.map((text) => ({ text })),
      hasPros: d.pros.length ? [{}] : [],
      hasCons: d.cons.length ? [{}] : [],
    })),
    questions: input.questions.map((q, i) => {
      const options = Object.entries(q.options ?? {}).map(([key, opt]) => ({
        key,
        text: opt.text,
        pros: opt.pros.map((text) => ({ text })),
        cons: opt.cons.map((text) => ({ text })),
        hasPros: opt.pros.length ? [{}] : [],
        hasCons: opt.cons.length ? [{}] : [],
      }));
      return {
        n: String(i + 1),
        topic: q.topic,
        hasTopic: q.topic ? [{}] : [],
        question: q.question,
        context: q.context,
        recommended: q.recommended,
        reason: q.reason,
        confidence: q.confidence,
        options,
        hasOptions: options.length ? [{}] : [],
      };
    }),
  };
  return `${fill(layout(template), [scope]).replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim()}\n`;
}

// Top of the git repository holding `cwd`, else `cwd`.
function projectTop(cwd: string, env: NodeJS.ProcessEnv): string {
  if (!GIT) return cwd;
  const r = spawnSync(...gitArgs(cwd, ['rev-parse', '--show-toplevel']), {
    ...gitOptions(env, 10_000),
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (r.error) throw r.error;
  return r.status === 0 && r.stdout.trim() ? r.stdout.trim() : cwd;
}

function userShapeDir(env: NodeJS.ProcessEnv): string {
  const xdg = env['XDG_CONFIG_HOME'];
  const base = xdg && isAbsolute(xdg) ? xdg : join(env['HOME'] || homedir(), '.config');
  return join(base, 'cedarloom', SHAPE_DIR);
}

function isInside(rootReal: string, candidate: string): boolean {
  const prefix = rootReal.endsWith(sep) ? rootReal : rootReal + sep;
  return candidate === rootReal || candidate.startsWith(prefix);
}

function checkDanglingLink(targetPath: string, label: string, topReal: string): void {
  let linkTarget: string | null = null;
  try {
    linkTarget = readlinkSync(targetPath);
  } catch {
    linkTarget = null;
  }
  if (linkTarget === null) return;
  const targetResolved = resolve(dirname(targetPath), linkTarget);
  if (!isInside(topReal, targetResolved) || targetResolved === topReal) {
    throw new BadInput(`${label} leads outside the project`);
  }
  throw new BadInput(`${label} is a broken symlink`);
}

// Ensures every project file path (including symlinks and parent directories) resolves strictly inside the repo root.
function resolveProjectPath(
  candidate: string,
  label: string,
  topReal: string,
  optional: boolean,
): string | null {
  const resolved = resolve(candidate);
  if (!isInside(topReal, resolved) || resolved === topReal) {
    throw new BadInput(`${label} leads outside the project`);
  }
  try {
    const real = realpathSync(resolved);
    if (!isInside(topReal, real) || real === topReal) {
      throw new BadInput(`${label} leads outside the project`);
    }
    return real;
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === 'ELOOP') throw new BadInput(`${label} has a circular symlink`);
    if (code === 'ENOTDIR') throw new BadInput(`${label} path has a non-directory component`);
    if (code !== 'ENOENT') throw e;
    checkDanglingLink(resolved, label, topReal);
    // Verify no existing ancestor between `resolved` and `topReal` is a symlink escaping `topReal`.
    let parent = dirname(resolved);
    while (parent !== topReal && isInside(topReal, parent)) {
      try {
        const parentReal = realpathSync(parent);
        if (!isInside(topReal, parentReal)) {
          throw new BadInput(`${label} leads outside the project`);
        }
        break;
      } catch (pe) {
        const pcode = (pe as NodeJS.ErrnoException).code;
        if (pcode === 'ELOOP') throw new BadInput(`${label} has a circular symlink`);
        if (pcode === 'ENOTDIR') throw new BadInput(`${label} path has a non-directory component`);
        if (pcode !== 'ENOENT') throw pe;
        checkDanglingLink(parent, label, topReal);
        const next = dirname(parent);
        if (next === parent) break;
        parent = next;
      }
    }
    if (!optional) throw new BadInput(`${label} not found`);
    return null;
  }
}

function parseConfigObject(raw: unknown, label: string, projectCheck?: { projectDir: string; topReal: string }): ParsedConfig {
  if (!isRecord(raw)) throw new BadInput(`${label} must hold a JSON object`);
  const extra = Object.keys(raw).find((k) => !CONFIG_KEYS.has(k));
  if (extra) throw new BadInput(`${label}: ${extra} is no field; fields: ${[...CONFIG_KEYS].join(', ')}`);

  const out: ParsedConfig = {};
  const checkEntryPath = (entry: string, where: string) => {
    if (!projectCheck || TEMPLATE_NAME.test(entry)) return;
    const candidate = resolve(projectCheck.projectDir, entry);
    if (!isInside(projectCheck.topReal, candidate) || candidate === projectCheck.topReal) {
      throw new BadInput(`${label} ${where} "${entry}" leads outside the project`);
    }
  };

  if (raw['templates'] !== undefined) {
    out.templates = parseNonEmptyPathList(raw['templates'], `${label} templates`);
    for (const entry of out.templates) checkEntryPath(entry, 'templates');
  }
  if (raw['presets'] !== undefined) {
    const rawPresets = raw['presets'];
    if (!isRecord(rawPresets)) throw new BadInput(`${label} presets must be an object`);
    const presets = Object.create(null) as Record<string, string[]>;
    for (const [name, list] of Object.entries(rawPresets)) {
      if (!TEMPLATE_NAME.test(name)) throw new BadInput(`${label} preset name "${name}" must match ${TEMPLATE_NAME}`);
      const parsedList = parseNonEmptyPathList(list, `${label} presets.${name}`);
      for (const entry of parsedList) checkEntryPath(entry, `presets.${name}`);
      presets[name] = parsedList;
    }
    out.presets = presets;
  }
  if (raw['format'] !== undefined) {
    out.format = pathValue(raw['format'], `${label} format`);
    if (projectCheck) {
      const candidate = resolve(projectCheck.projectDir, out.format);
      if (!isInside(projectCheck.topReal, candidate) || candidate === projectCheck.topReal) {
        throw new BadInput(`${label} format "${out.format}" leads outside the project`);
      }
    }
  }
  return out;
}

function loadConfigFile(
  file: string,
  label: string,
  optional: boolean,
  projectCheck?: { projectDir: string; topReal: string },
): ParsedConfig | null {
  const text = readTextFile(file, label, optional);
  if (text === null) return null;
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (e) {
    if (e instanceof SyntaxError) throw new BadInput(`${label}: ${e.message}`);
    throw e;
  }
  return parseConfigObject(data, label, projectCheck);
}

function canonicalTemplateName(spec: string): string {
  if (TEMPLATE_NAME.test(spec)) return spec;
  const base = basename(spec, '.md');
  return base || basename(spec);
}

function resolveFormatFile(
  cliFormat: string | undefined,
  cwd: string,
  topReal: string,
  projectDir: string,
  userDir: string,
  projectConfig: ParsedConfig | null,
  getUserConfig: () => ParsedConfig | null,
): ResolvedFile {
  if (cliFormat !== undefined) {
    const abs = resolve(cwd, cliFormat);
    const content = readTextFile(abs, `format ${cliFormat}`, false);
    return { source: 'cli', path: abs, content: content ?? '' };
  }
  if (projectConfig?.format !== undefined) {
    const candidate = resolve(projectDir, projectConfig.format);
    const real = resolveProjectPath(candidate, `format ${projectConfig.format}`, topReal, false);
    const content = readTextFile(real ?? '', `format ${projectConfig.format}`, false);
    return { source: 'project', path: real ?? '', content: content ?? '' };
  }
  const projectDefault = resolveProjectPath(join(projectDir, FORMAT_NAME), `format ${join(projectDir, FORMAT_NAME)}`, topReal, true);
  if (projectDefault !== null) {
    const content = readTextFile(projectDefault, `format ${projectDefault}`, false);
    return { source: 'project', path: projectDefault, content: content ?? '' };
  }
  const userConfig = getUserConfig();
  if (userConfig?.format !== undefined) {
    const abs = resolve(userDir, userConfig.format);
    const content = readTextFile(abs, `format ${userConfig.format}`, false);
    return { source: 'user', path: abs, content: content ?? '' };
  }
  const userDefaultPath = join(userDir, FORMAT_NAME);
  const userDefault = readTextFile(userDefaultPath, `format ${userDefaultPath}`, true);
  if (userDefault !== null) {
    return { source: 'user', path: userDefaultPath, content: userDefault };
  }
  return {
    source: 'shipped',
    path: DEFAULT_FORMAT_PATH,
    content: readFileSync(DEFAULT_FORMAT_PATH, 'utf8'),
  };
}

function resolveOneTemplate(
  ref: TemplateRef,
  cwd: string,
  topReal: string,
  projectDir: string,
  userDir: string,
): ResolvedTemplate {
  const { spec, origin } = ref;
  if (TEMPLATE_NAME.test(spec)) {
    const fileName = `${spec}.md`;
    const projectCandidate = join(projectDir, TEMPLATES_DIR, fileName);
    const projectReal = resolveProjectPath(projectCandidate, `template ${spec}`, topReal, true);
    if (projectReal !== null) {
      const content = readTextFile(projectReal, `template ${spec}`, false);
      return { name: spec, source: 'project', path: projectReal, content: content ?? '' };
    }
    const userPath = join(userDir, TEMPLATES_DIR, fileName);
    const userText = readTextFile(userPath, `template ${spec}`, true);
    if (userText !== null) {
      return { name: spec, source: 'user', path: userPath, content: userText };
    }
    const shippedPath = join(DEFAULT_TEMPLATES_DIR, fileName);
    const shippedText = readTextFile(shippedPath, `template ${spec}`, true);
    if (shippedText !== null) {
      return { name: spec, source: 'shipped', path: shippedPath, content: shippedText };
    }
    throw new BadInput(`template "${spec}" not found in project, user, or shipped templates`);
  }

  const name = canonicalTemplateName(spec);
  if (origin === 'cli') {
    const abs = resolve(cwd, spec);
    const content = readTextFile(abs, `template ${spec}`, false);
    return { name, source: 'cli', path: abs, content: content ?? '' };
  }
  if (origin === 'project') {
    const candidate = isAbsolute(spec) ? spec : resolve(projectDir, spec);
    const real = resolveProjectPath(candidate, `template ${spec}`, topReal, false);
    const content = readTextFile(real ?? '', `template ${spec}`, false);
    return { name, source: 'project', path: real ?? '', content: content ?? '' };
  }
  if (origin === 'user') {
    const abs = resolve(userDir, spec);
    const content = readTextFile(abs, `template ${spec}`, false);
    return { name, source: 'user', path: abs, content: content ?? '' };
  }
  const abs = resolve(ASSETS_DIR, spec);
  const content = readTextFile(abs, `template ${spec}`, false);
  return { name, source: 'shipped', path: abs, content: content ?? '' };
}

export function resolveConfig(options: ResolveOptions = {}): ResolvedShape {
  const cwd = options.cwd ?? process.cwd();
  const env = options.env ?? process.env;

  if (options.preset !== undefined && options.templates !== undefined) {
    throw new BadInput('pass either --preset or --templates, not both');
  }

  const topReal = realpathSync(projectTop(cwd, env));
  const projectDir = join(topReal, '.cedarloom', SHAPE_DIR);
  const userDir = userShapeDir(env);

  const shippedConfig = loadConfigFile(DEFAULT_CONFIG_PATH, 'shipped config', false);
  if (!shippedConfig?.templates) throw new BadInput('shipped config is missing templates');

  const userConfigPath = join(userDir, CONFIG_NAME);
  const userConfig = loadConfigFile(userConfigPath, `user config ${userConfigPath}`, true);

  const projectConfigCandidate = join(projectDir, CONFIG_NAME);
  const projectConfigReal = resolveProjectPath(projectConfigCandidate, `project config ${projectConfigCandidate}`, topReal, true);
  const projectConfig = projectConfigReal === null
    ? null
    : loadConfigFile(projectConfigReal, `project config ${projectConfigCandidate}`, false, { projectDir, topReal });

  // Merge presets by name: shipped < user < project.
  const mergedPresets = Object.create(null) as Record<string, PresetEntry>;
  const addPresets = (presets: Record<string, string[]> | undefined, origin: Exclude<SourceLayer, 'cli'>) => {
    if (!presets) return;
    for (const [name, list] of Object.entries(presets)) {
      mergedPresets[name] = { origin, templates: list };
    }
  };
  addPresets(shippedConfig.presets, 'shipped');
  addPresets(userConfig?.presets, 'user');
  addPresets(projectConfig?.presets, 'project');

  let baseRefs: TemplateRef[];
  let activePreset: string | null = null;
  if (options.templates !== undefined) {
    if (options.templates.length === 0) throw new BadInput('--templates must list at least one template');
    baseRefs = options.templates.map((spec) => ({ spec: pathValue(spec, '--templates entry'), origin: 'cli' }));
  } else if (options.preset !== undefined) {
    const presetName = line(options.preset, '--preset');
    if (!Object.hasOwn(mergedPresets, presetName)) {
      const available = Object.keys(mergedPresets).sort().join(', ');
      throw new BadInput(`preset "${presetName}" not found; available: ${available || 'none'}`);
    }
    const entry = mergedPresets[presetName];
    if (!entry) throw new BadInput(`preset "${presetName}" not found`);
    activePreset = presetName;
    baseRefs = entry.templates.map((spec) => ({ spec, origin: entry.origin }));
  } else if (projectConfig?.templates !== undefined) {
    baseRefs = projectConfig.templates.map((spec) => ({ spec, origin: 'project' }));
  } else if (userConfig?.templates !== undefined) {
    baseRefs = userConfig.templates.map((spec) => ({ spec, origin: 'user' }));
  } else {
    baseRefs = shippedConfig.templates.map((spec) => ({ spec, origin: 'shipped' }));
  }

  const omits = new Set(
    (options.omitTemplates ?? []).map((raw) => {
      const cleaned = pathValue(raw, '--omit-template');
      return canonicalTemplateName(cleaned);
    }),
  );
  const filtered = baseRefs.filter((ref) => {
    const name = canonicalTemplateName(ref.spec);
    return !omits.has(name) && !omits.has(ref.spec);
  });

  const added: TemplateRef[] = (options.addTemplates ?? []).map((spec) => ({
    spec: pathValue(spec, '--add-template'),
    origin: 'cli',
  }));

  const resolvedTemplates: ResolvedTemplate[] = [];
  const seenPaths = new Set<string>();
  for (const ref of [...filtered, ...added]) {
    const item = resolveOneTemplate(ref, cwd, topReal, projectDir, userDir);
    const keyPath = realpathSync(item.path);
    if (seenPaths.has(keyPath)) continue;
    seenPaths.add(keyPath);
    resolvedTemplates.push(item);
  }

  if (resolvedTemplates.length === 0) {
    throw new BadInput('at least one template is required after applying overrides');
  }

  const format = resolveFormatFile(options.format, cwd, topReal, projectDir, userDir, projectConfig, () => userConfig);
  // Fail fast if the active format template is invalid.
  layout(format.content);

  const presetsOut: Record<string, string[]> = {};
  for (const name of Object.keys(mergedPresets).sort()) {
    const entry = mergedPresets[name];
    if (entry) presetsOut[name] = [...entry.templates];
  }

  return {
    preset: activePreset,
    presets: presetsOut,
    configs: {
      project: projectConfigReal,
      user: userConfig === null ? null : userConfigPath,
      shipped: DEFAULT_CONFIG_PATH,
    },
    format,
    templates: resolvedTemplates,
  };
}

export function resolveFormatOnly(
  cliFormat: string | undefined,
  cwd: string = process.cwd(),
  env: NodeJS.ProcessEnv = process.env,
): ResolvedFile {
  if (cliFormat !== undefined) {
    const abs = resolve(cwd, cliFormat);
    const content = readTextFile(abs, `format ${cliFormat}`, false);
    return { source: 'cli', path: abs, content: content ?? '' };
  }
  const topReal = realpathSync(projectTop(cwd, env));
  const projectDir = join(topReal, '.cedarloom', SHAPE_DIR);
  const userDir = userShapeDir(env);

  const projectConfigCandidate = join(projectDir, CONFIG_NAME);
  const projectConfigReal = resolveProjectPath(projectConfigCandidate, `project config ${projectConfigCandidate}`, topReal, true);
  const projectConfig = projectConfigReal === null
    ? null
    : loadConfigFile(projectConfigReal, `project config ${projectConfigCandidate}`, false, { projectDir, topReal });

  const userConfigPath = join(userDir, CONFIG_NAME);
  return resolveFormatFile(
    undefined,
    cwd,
    topReal,
    projectDir,
    userDir,
    projectConfig,
    () => loadConfigFile(userConfigPath, `user config ${userConfigPath}`, true),
  );
}

export function formatResolveText(resolved: ResolvedShape): string {
  const lines: string[] = [
    `Format: ${resolved.format.source} (${resolved.format.path})`,
    `Templates (${resolved.templates.length}): ${resolved.templates.map((t) => `${t.name} [${t.source}]`).join(', ')}`,
    '',
  ];
  for (const t of resolved.templates) {
    lines.push(`--- template: ${t.name} (${t.source}: ${t.path}) ---`);
    lines.push(t.content.trimEnd());
    lines.push('');
  }
  return `${lines.join('\n').trimEnd()}\n`;
}

function parseTemplateCsv(raw: string): string[] {
  const parts = raw.split(',').map((p) => p.trim());
  if (parts.length === 0 || parts.some((p) => !p)) {
    throw new BadInput('--templates must be a comma-separated list of non-empty template names or paths');
  }
  return parts;
}

function runResolve(args: string[]): void {
  const usage = 'usage: node shape.mts resolve [--preset <name>] [--templates <a,b>] [--add-template <name|file>]... [--omit-template <name>]... [--format <file>] [--json]';
  let parsed;
  try {
    parsed = parseArgs({
      args,
      options: {
        preset: { type: 'string' },
        templates: { type: 'string' },
        'add-template': { type: 'string', multiple: true },
        'omit-template': { type: 'string', multiple: true },
        format: { type: 'string' },
        json: { type: 'boolean', default: false },
      },
      allowPositionals: true,
    });
  } catch (e) {
    if (String((e as NodeJS.ErrnoException).code).startsWith('ERR_PARSE_ARGS_')) {
      throw new BadInput(`${(e as Error).message}; ${usage}`);
    }
    throw e;
  }
  if (parsed.positionals.length > 0) throw new BadInput(`unexpected argument "${parsed.positionals[0]}"; ${usage}`);

  const opts: ResolveOptions = {};
  if (parsed.values.preset !== undefined) opts.preset = parsed.values.preset;
  if (parsed.values.templates !== undefined) opts.templates = parseTemplateCsv(parsed.values.templates);
  if (parsed.values['add-template'] !== undefined) opts.addTemplates = parsed.values['add-template'];
  if (parsed.values['omit-template'] !== undefined) opts.omitTemplates = parsed.values['omit-template'];
  if (parsed.values.format !== undefined) opts.format = parsed.values.format;

  const resolved = resolveConfig(opts);
  if (parsed.values.json) {
    process.stdout.write(`${JSON.stringify(resolved, null, 2)}\n`);
  } else {
    process.stdout.write(formatResolveText(resolved));
  }
}

function runRender(args: string[]): void {
  const usage = 'usage: node shape.mts render <input.json> [--format <file>]';
  let parsed;
  try {
    parsed = parseArgs({
      args,
      options: {
        format: { type: 'string' },
      },
      allowPositionals: true,
    });
  } catch (e) {
    if (String((e as NodeJS.ErrnoException).code).startsWith('ERR_PARSE_ARGS_')) {
      throw new BadInput(`${(e as Error).message}; ${usage}`);
    }
    throw e;
  }
  if (parsed.positionals.length !== 1) throw new BadInput(usage);
  const inputPath = parsed.positionals[0] ?? '';
  const text = readTextFile(resolve(inputPath), `input file ${inputPath}`, false);
  let data: unknown;
  try {
    data = JSON.parse(text ?? '');
  } catch (e) {
    if (e instanceof SyntaxError) throw new BadInput(`input file: ${e.message}`);
    throw e;
  }
  const input = parseShapeInput(data);
  const format = resolveFormatOnly(parsed.values.format);
  process.stdout.write(render(input, format.content));
}

function main(args: string[]): void {
  const usage = 'usage: node shape.mts <resolve|render> [options]';
  const [sub, ...rest] = args;
  if (!sub) throw new BadInput(usage);
  if (sub === 'resolve') {
    runResolve(rest);
    return;
  }
  if (sub === 'render') {
    runRender(rest);
    return;
  }
  throw new BadInput(`unknown subcommand "${sub}"; ${usage}`);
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
    console.error(`shape: ${(e as Error).message.split('\n')[0]}`);
    process.exitCode = e instanceof BadInput ? 2 : 1;
  }
}
