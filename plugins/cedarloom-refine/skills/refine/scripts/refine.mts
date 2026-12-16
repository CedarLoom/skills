// Standalone single-ticket refinement helper: ready-check validator, tracker command adapter and CedarLoom mode detector.
// Usage: node refine.mts ready-check <file> [--json] [--max-words <n>]
//        node refine.mts tracker <ref-or-url> [--tracker gh|glab|tea|fj|az|acli|pasted] [--action view|edit|create|block] [--body-file <file>] [--title <text>] [--blocker <ref>] [--json]
//        node refine.mts mode [--json]
//        node refine.mts --help
// Exit 0 ok, 1 validation failed, 2 usage or input error.
import { closeSync, constants, fstatSync, openSync, readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { detectCedarLoom } from './lib/detect.mts';
import type { CedarLoomCapabilities } from './lib/detect.mts';
import { executable } from './lib/git.mts';
import { help } from './lib/help.mts';

export class BadInput extends Error {}

export const VALID_SIZES = ['S', 'M'] as const;
export const RISK_LEVELS = ['routine', 'elevated', 'critical'] as const;
export const TRACKERS = ['gh', 'glab', 'tea', 'fj', 'az', 'acli', 'pasted'] as const;
export const ACTIONS = ['view', 'edit', 'create', 'block'] as const;
export const DEFAULT_MAX_WORDS = 200;

export type RiskLevel = (typeof RISK_LEVELS)[number];
export type TrackerKind = (typeof TRACKERS)[number];
export type TrackerAction = (typeof ACTIONS)[number];

export interface ReadyCheckOptions {
  readonly maxWords?: number | undefined;
}

export interface ReadyCheckResult {
  readonly ok: boolean;
  readonly wordCount: number;
  readonly maxWords: number;
  readonly goal: string | null;
  readonly doneCount: number;
  readonly checks: readonly string[];
  readonly size: string | null;
  readonly needsSplit: boolean;
  readonly risk: { readonly level: RiskLevel; readonly raw: string } | null;
  readonly problems: readonly string[];
  readonly warnings: readonly string[];
}

export interface ParsedTicketRef {
  readonly tracker: TrackerKind;
  readonly platform: 'github' | 'gitlab' | 'gitea' | 'forgejo' | 'azure' | 'jira' | 'linear' | 'pasted';
  readonly raw: string;
  readonly host?: string | undefined;
  readonly repo?: string | undefined;
  readonly project?: string | undefined;
  readonly key?: string | undefined;
  readonly number?: number | undefined;
  readonly orgUrl?: string | undefined;
  readonly note?: string | undefined;
}

export interface TrackerCommand {
  readonly action: TrackerAction;
  readonly program: string;
  readonly args: readonly string[];
  readonly display: string;
  readonly note?: string | undefined;
}

export interface TrackerPlan {
  readonly ref: ParsedTicketRef;
  readonly commands: readonly TrackerCommand[];
  readonly note?: string | undefined;
}

export interface TrackerCommandOptions {
  readonly action?: TrackerAction | undefined;
  readonly bodyFile?: string | undefined;
  readonly title?: string | undefined;
  readonly blocker?: string | undefined;
}

export interface ModeResult {
  readonly mode: 'standalone' | 'cedarloom';
  readonly cedarloom: CedarLoomCapabilities | null;
  readonly trackers: Record<Exclude<TrackerKind, 'pasted'>, string | null>;
}

const NO_RESPONSE = '_No response_';
const CHECK = /\bCheck: `([^`\n]*[^`\s][^`\n]*)`/;
const EM_DASH = /\u2014/u;
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2300}-\u{23FF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}]|\u{FE0F}/u;
const EMOTICON = /(^|\s)(?:[:;=]-?[()DPp]|<3|\^_\^)(?=\s|[.,!?]?$)/;
const ATTRIBUTION = [
  /co-authored-by:.*\b(claude|anthropic|codex|openai|chatgpt|gpt|copilot|gemini|cursor|devin)\b/i,
  /\bgenerated (with|by) \[?(claude|codex|chatgpt|copilot|gemini|ai)\b/i,
  /\b(claude\.ai\/(code|chat|share)|chatgpt\.com\/(codex|c|share))\//i,
];
const SAFE_SEGMENT = /^(?!\.{1,2}$)[A-Za-z0-9_][A-Za-z0-9._-]*$/;
const POSITIVE_INT = /^[1-9]\d{0,9}$/;
const ISSUE_KEY = /^([A-Za-z][A-Za-z0-9_]{0,31})-([1-9]\d{0,9})$/;
const CONTROL_CHARS = /[\p{Cc}\p{Cf}]/u;

// Sanitize a short snippet for error output so untrusted text cannot rewrite a terminal.
const shown = (value: string): string =>
  (value.trim().split('\n')[0] ?? '').replace(/[\p{Cc}\p{Cf}]/gu, '?');

const brief = (sentence: string): string =>
  `"${sentence.split(/\s+/).slice(0, 8).join(' ')}..."`;

const token = (kind: string, value: string): string =>
  `${kind}_${value.replace(/[^\p{L}\p{N}]+/gu, '_')}`;

// Remove HTML comments iteratively so nested forms (`<!-<!-- -->- x -->`) are stripped too.
export function uncommented(value: string): string {
  let current = value;
  for (;;) {
    const next = current.replace(/<!--[\s\S]*?-->/g, ' ');
    if (next === current) return current;
    current = next;
  }
}

const outsideCode = (body: string): string =>
  body.replace(/\r\n?/g, '\n').replace(/```[\s\S]*?```|~~~[\s\S]*?~~~/g, ' ');

// Prose without fenced code, HTML comments, inline code and URLs (each code span or URL counts as one word).
export function prose(value: string): string {
  return uncommented(value)
    .replace(/```[\s\S]*?```|~~~[\s\S]*?~~~/g, ' ')
    .replace(/`([^`\n]*)`/g, (_, code: string) => token('code', code))
    .replace(/https?:\/\/\S+?(?=[.,;:!?)\]]*(?:\s|$))/g, (url) => token('url', url));
}

export function wordCount(value: string): number {
  return prose(value).split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
}

// Extract lines under `### <name>` headings outside code, ignoring empty GitHub form placeholders.
function formFields(code: string, name: string): string[][] {
  const pattern = new RegExp(
    String.raw`^#{1,6}[ \t]+${name}[ \t]*\n([\s\S]*?)(?=^#{1,6}[ \t]|(?![\s\S]))`,
    'gim',
  );
  return [...code.matchAll(pattern)]
    .map((m) =>
      (m[1] ?? '')
        .split('\n')
        .map((line) => line.trim().replace(/^(?:[-*+>]|\d+[.)])[ \t]*/, ''))
        .filter(Boolean),
    )
    .filter((lines) => !(lines.length === 1 && lines[0] === NO_RESPONSE));
}

// Extract Goal text from `**Goal:** ...` or a `## Goal` / `### Goal` section outside code and HTML comments.
export function extractGoal(body: string): string | null {
  const clean = uncommented(outsideCode(body));
  const inline = /^[*_ \t]*Goal[*_]*:[*_]*[ \t]*(\S.*?)[ \t]*$/im.exec(clean)?.[1];
  if (inline) return inline;
  const headingLines = formFields(clean, 'Goal').find((lines) => lines.length > 0);
  return headingLines ? headingLines.join(' ') : null;
}

// Extract top-level items from the `Done when` label or heading outside code and HTML comments.
export function doneItems(body: string): string[] {
  const clean = uncommented(outsideCode(body));
  const part =
    /^[#*_ \t]*Done when\b[^\n]*\n([\s\S]*?)(?=^(?![ \t]|[-*+][ \t]|\d+[.)][ \t]|$)|(?![\s\S]))/im.exec(clean)?.[1] ?? '';
  const bullet = /^([ \t]*)(?:[-*+]|\d+[.)])[ \t]/;
  const indents = part.split('\n').map((line) => bullet.exec(line)?.[1]?.length ?? Infinity);
  const top = Math.min(...indents);
  if (!Number.isFinite(top)) return [];
  return part.split('\n').reduce<string[]>((items, line) => {
    if (bullet.exec(line)?.[1]?.length === top) items.push(line);
    else if (items.length > 0) items[items.length - 1] += `\n${line}`;
    return items;
  }, []);
}

// Extract Size from `**Size:** M` or `### Size` outside code and HTML comments.
export function extractSize(body: string): string | null {
  const clean = uncommented(outsideCode(body));
  return (
    /^[*_ \t]*Size[*_]*:[*_]*[ \t]*(\S.*?)[ \t]*$/im.exec(clean)?.[1] ??
    formFields(clean, 'Size').find((lines) => lines.length > 0)?.[0] ??
    null
  );
}

// Extract Risk from `**Risk:** elevated (...)` or `### Risk` outside code and HTML comments.
export function extractRisk(body: string): { readonly level: RiskLevel | null; readonly raw: string } | null {
  const clean = uncommented(outsideCode(body));
  const raw =
    /^[*_ \t]*Risk[*_]*:[*_]*[ \t]*(\S.*?)[ \t]*$/im.exec(clean)?.[1] ??
    formFields(clean, 'Risk').find((lines) => lines.length > 0)?.[0] ??
    null;
  if (raw === null) return null;
  const match = /^[*_`]*?(routine|elevated|critical)(?=$|[\s(:,-]|[*_`])/i.exec(raw);
  const level = match?.[1] ? (match[1].toLowerCase() as RiskLevel) : null;
  return { level, raw };
}

function startsAfter(body: string): { readonly bad: string[]; readonly empty: number } {
  const clean = uncommented(outsideCode(body));
  const labels = [...clean.matchAll(/^(?:[-*_> \t]|\d+[.)])*Starts after[*_]*:[*_ \t]*(.*?)[*_ \t]*$/gim)].map(
    (m) => m[1] ?? '',
  );
  const fields = formFields(clean, 'Starts after')
    .filter((lines) => !lines.some((line) => /Starts after[*_]*:/i.test(line)))
    .map((lines) => lines.join(','));
  const lines = [...labels, ...fields].map((value) =>
    value
      .split(',')
      .map((s) => s.trim().replace(/^`(.*)`$/, '$1').trim())
      .filter(Boolean),
  );
  const items = lines.flat();
  const empty = lines.filter((l) => l.length === 0).length;
  const bad: string[] = [];
  for (const item of items) {
    const at = /^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d)?Z$/.test(item) ? Date.parse(item) : NaN;
    const validTime = !Number.isNaN(at) && new Date(at).toISOString().startsWith(item.slice(0, -1));
    const validPr = /^[A-Za-z0-9][A-Za-z0-9-]*(?:\/[A-Za-z0-9._-]+)+#[1-9]\d{0,9}$/.test(item);
    if (!validTime && !validPr) bad.push(item);
  }
  return { bad, empty };
}

function bareNumbers(value: string): string[] {
  return [...prose(value).matchAll(/([\w./-]*)(?<!&)#(\d+)\b(?!\]\()/g)]
    .filter(([, before]) => {
      const prefix = before ?? '';
      return !/^[\w.-]+(?:\/[\w.-]+)+$/.test(prefix) && prefix !== 'AB';
    })
    .map(([found]) => found);
}

// Validate a refined ticket body against the standalone ready-spec rules.
export function readyCheck(body: string, options: ReadyCheckOptions = {}): ReadyCheckResult {
  const maxWords = options.maxWords ?? DEFAULT_MAX_WORDS;
  if (!Number.isInteger(maxWords) || maxWords < 1) {
    throw new BadInput(`maxWords must be a positive integer, got ${String(maxWords)}`);
  }

  const problems: string[] = [];
  const warnings: string[] = [];
  const text = body.replace(/\r\n?/g, '\n');
  const code = outsideCode(text);
  const clean = uncommented(code);

  const goal = extractGoal(text);
  if (goal === null) {
    problems.push('goal: missing Goal line (`**Goal:** ...`) or `## Goal` section');
  }

  const done = doneItems(text);
  const checks: string[] = [];
  if (done.length < 1 || done.length > 4) {
    problems.push(
      done.length > 4
        ? `done: ${done.length} items, not 1 to 4 (split larger work into smaller tickets)`
        : `done: ${done.length} items, not 1 to 4`,
    );
  }
  done.forEach((item, i) => {
    const match = CHECK.exec(item);
    if (!match?.[1]) {
      problems.push(`done[${i}]: no Check: with the command in a code span`);
    } else {
      checks.push(match[1]);
    }
  });

  const givenSize = extractSize(text);
  let needsSplit = false;
  if (givenSize === null) {
    problems.push('size: no Size line, expected S or M');
  } else if (/^X?L(?=$|[\s(:,-])/i.test(givenSize)) {
    needsSplit = true;
    problems.push(`size: ${shown(givenSize)} must be split into S or M tickets with explicit blocked-by edges`);
  } else if (!(VALID_SIZES as readonly string[]).includes(givenSize)) {
    problems.push(`size: ${shown(givenSize)}, not ${VALID_SIZES.join(' or ')} (split larger work into several tickets)`);
  }

  const givenRisk = extractRisk(text);
  let risk: { readonly level: RiskLevel; readonly raw: string } | null = null;
  if (givenRisk === null) {
    warnings.push('risk: no Risk line (recommended: routine, elevated or critical with reason)');
  } else if (givenRisk.level === null) {
    problems.push(`risk: ${shown(givenRisk.raw)}, expected routine, elevated or critical (with reason)`);
  } else {
    risk = { level: givenRisk.level, raw: givenRisk.raw };
  }

  const after = startsAfter(text);
  for (const item of after.bad) {
    problems.push(`starts after: ${shown(item)}, not a UTC time as 2026-12-13T18:16Z or a pull request as owner/repo#12`);
  }
  if (after.empty > 0) {
    problems.push('starts after: a line with no item (write its items on the line itself, separated by commas)');
  }

  const count = wordCount(text);
  if (count > maxWords) {
    problems.push(`body: ${count} words, over ${maxWords}`);
  }

  for (const line of clean.split('\n')) {
    if (/^\s*(\||#{1,6}(\s|$))/.test(line)) continue;
    if (/\?[\s*_]*$/.test(prose(line))) {
      problems.push(`open question (decide it before ready): ${shown(brief(line.trim()))}`);
    }
  }

  if (code.replace(/`[^`\n]*`/g, ' ').includes('<!--')) {
    problems.push('an HTML comment (<!--) left outside code: fill or delete the template guidance');
  }

  const plain = prose(text);
  if (ATTRIBUTION.some((pattern) => pattern.test(clean))) {
    problems.push('body: AI attribution is not allowed in public issue text');
  }
  if (EM_DASH.test(plain)) {
    problems.push('body: an em dash (use a comma, colon, parentheses or two sentences)');
  }
  if (EMOJI.test(plain) || EMOTICON.test(plain)) {
    problems.push('body: an emoji or emoticon is not allowed in public issue text');
  }
  for (const found of bareNumbers(text)) {
    problems.push(`body: ${found} names no repository (write owner/repo#number or a URL)`);
  }

  return {
    ok: problems.length === 0,
    wordCount: count,
    maxWords,
    goal,
    doneCount: done.length,
    checks,
    size: givenSize,
    needsSplit,
    risk,
    problems,
    warnings,
  };
}

function assertValidSegments(segments: readonly string[], label: string): void {
  if (segments.length < 2 || segments.some((seg) => !SAFE_SEGMENT.test(seg))) {
    throw new BadInput(`invalid ${label}: ${shown(segments.join('/'))}`);
  }
}

function parseIssueNumber(raw: string, label: string): number {
  if (!POSITIVE_INT.test(raw)) throw new BadInput(`invalid ${label}: ${shown(raw)}`);
  return Number(raw);
}

function platformFor(tracker: TrackerKind): ParsedTicketRef['platform'] {
  switch (tracker) {
    case 'gh': return 'github';
    case 'glab': return 'gitlab';
    case 'tea': return 'gitea';
    case 'fj': return 'forgejo';
    case 'az': return 'azure';
    case 'acli': return 'jira';
    case 'pasted': return 'pasted';
  }
}

function parseUrlRef(raw: string, hint?: TrackerKind): ParsedTicketRef {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new BadInput(`invalid ticket URL: ${shown(raw)}`);
  }
  if (url.protocol !== 'https:') {
    throw new BadInput(`ticket URL must use https: ${shown(raw)}`);
  }
  if (url.username || url.password) {
    throw new BadInput('ticket URL must not contain credentials');
  }
  const host = url.hostname.toLowerCase();
  if (!/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(host) || host.includes('..')) {
    throw new BadInput(`invalid host in ticket URL: ${shown(raw)}`);
  }
  let segments: string[];
  try {
    segments = url.pathname.split('/').filter(Boolean).map((s) => decodeURIComponent(s));
  } catch {
    throw new BadInput(`invalid percent-encoding in ticket URL: ${shown(raw)}`);
  }

  // GitLab: /<group...>/<project>/-/issues/<n>
  const dashIdx = segments.indexOf('-');
  if (dashIdx >= 2 && segments[dashIdx + 1] === 'issues' && segments[dashIdx + 2] !== undefined) {
    const repoParts = segments.slice(0, dashIdx);
    assertValidSegments(repoParts, 'GitLab project path');
    const num = parseIssueNumber(segments[dashIdx + 2] ?? '', 'issue number');
    const tracker = hint && hint !== 'glab' ? hint : 'glab';
    if (tracker !== 'glab') throw new BadInput(`GitLab URL does not match --tracker ${tracker}`);
    return {
      tracker: 'glab',
      platform: 'gitlab',
      raw,
      host,
      repo: repoParts.join('/'),
      number: num,
    };
  }

  // Azure DevOps: https://dev.azure.com/<org>/<project>/_workitems/edit/<n>
  // or https://<org>.visualstudio.com/<project>/_workitems/edit/<n>
  const wiIdx = segments.indexOf('_workitems');
  if (wiIdx >= 1 && segments[wiIdx + 1] === 'edit' && segments[wiIdx + 2] !== undefined) {
    const num = parseIssueNumber(segments[wiIdx + 2] ?? '', 'work item id');
    if (host === 'dev.azure.com' && wiIdx >= 2) {
      const org = segments[0] ?? '';
      const project = segments[1] ?? '';
      if (!SAFE_SEGMENT.test(org) || !SAFE_SEGMENT.test(project)) {
        throw new BadInput(`invalid Azure DevOps org/project: ${shown(raw)}`);
      }
      if (hint && hint !== 'az') throw new BadInput(`Azure DevOps URL does not match --tracker ${hint}`);
      return {
        tracker: 'az',
        platform: 'azure',
        raw,
        host,
        orgUrl: `https://dev.azure.com/${org}`,
        project,
        repo: `${org}/${project}`,
        number: num,
      };
    }
    if (host.endsWith('.visualstudio.com') && wiIdx >= 1) {
      const project = segments[0] ?? '';
      if (!SAFE_SEGMENT.test(project)) {
        throw new BadInput(`invalid Azure DevOps project: ${shown(raw)}`);
      }
      if (hint && hint !== 'az') throw new BadInput(`Azure DevOps URL does not match --tracker ${hint}`);
      return {
        tracker: 'az',
        platform: 'azure',
        raw,
        host,
        orgUrl: `https://${host}`,
        project,
        number: num,
      };
    }
  }

  // Jira: https://<site>.atlassian.net/browse/<KEY>-<n> (or self-hosted /browse/<KEY>-<n> with --tracker acli)
  if (segments[0] === 'browse' && segments[1] !== undefined) {
    const keyMatch = ISSUE_KEY.exec(segments[1]);
    if (keyMatch && (host.endsWith('.atlassian.net') || hint === 'acli')) {
      if (hint && hint !== 'acli') throw new BadInput(`Jira URL does not match --tracker ${hint}`);
      return {
        tracker: 'acli',
        platform: 'jira',
        raw,
        host,
        project: keyMatch[1],
        key: `${keyMatch[1]}-${keyMatch[2]}`,
        number: Number(keyMatch[2]),
      };
    }
  }

  // Linear: https://linear.app/<workspace>/issue/<KEY>-<n>(/<slug>)?
  if (host === 'linear.app' && segments[1] === 'issue' && segments[2] !== undefined) {
    const keyMatch = ISSUE_KEY.exec(segments[2]);
    if (!keyMatch) throw new BadInput(`invalid Linear issue key in URL: ${shown(raw)}`);
    return {
      tracker: 'pasted',
      platform: 'linear',
      raw,
      host,
      project: keyMatch[1],
      key: `${keyMatch[1]}-${keyMatch[2]}`,
      number: Number(keyMatch[2]),
      note: 'Linear has no standalone CLI; paste the ticket text or use `cedarloom issue` when CedarLoom is active.',
    };
  }

  // GitHub / Forgejo / Gitea: /<owner>/<repo>/issues/<n>
  if (segments.length >= 4 && segments[2] === 'issues' && segments[3] !== undefined) {
    const owner = segments[0] ?? '';
    const repoName = segments[1] ?? '';
    assertValidSegments([owner, repoName], 'repository');
    const num = parseIssueNumber(segments[3], 'issue number');
    let tracker: TrackerKind;
    if (hint) {
      if (hint === 'az' || hint === 'acli') {
        throw new BadInput(`issue URL ${shown(raw)} does not match --tracker ${hint}`);
      }
      tracker = hint;
    } else if (host === 'github.com' || host.includes('github')) {
      tracker = 'gh';
    } else if (host === 'codeberg.org' || host.includes('forgejo')) {
      tracker = 'fj';
    } else if (host === 'gitea.com' || host.includes('gitea')) {
      tracker = 'tea';
    } else if (host.includes('gitlab')) {
      tracker = 'glab';
    } else {
      tracker = 'tea';
    }
    return {
      tracker,
      platform: platformFor(tracker),
      raw,
      host,
      repo: `${owner}/${repoName}`,
      number: num,
    };
  }

  throw new BadInput(`unsupported ticket URL format: ${shown(raw)}`);
}

// Parse a ticket URL, shorthand reference (`owner/repo#n`, `group/sub/project#n`, `AB#n`, `KEY-n`) or pasted text.
export function parseTicketRef(raw: string, trackerHint?: TrackerKind): ParsedTicketRef {
  const trimmed = raw.trim();
  const allowPasted = trackerHint === undefined || trackerHint === 'pasted';
  if (trackerHint === 'pasted') {
    return {
      tracker: 'pasted',
      platform: 'pasted',
      raw: trimmed,
      note: 'Pasted text mode: refine the text directly and output the verified spec without running tracker write commands.',
    };
  }
  if (trimmed === '' || trimmed === '-' || trimmed.toLowerCase() === 'pasted') {
    if (!allowPasted) {
      throw new BadInput(`ticket reference ${shown(trimmed || '(empty)')} does not match --tracker ${trackerHint}`);
    }
    return {
      tracker: 'pasted',
      platform: 'pasted',
      raw: trimmed,
      note: 'Pasted text mode: refine the text directly and output the verified spec without running tracker write commands.',
    };
  }
  if (trimmed.includes('\n') || /\s/.test(trimmed)) {
    if (!allowPasted) {
      throw new BadInput(`ticket reference with whitespace does not match --tracker ${trackerHint}: ${shown(trimmed)}`);
    }
    return {
      tracker: 'pasted',
      platform: 'pasted',
      raw: trimmed,
      note: 'Multi-word or multi-line input treated as pasted text; refine directly and output the verified spec.',
    };
  }
  if (CONTROL_CHARS.test(trimmed)) {
    throw new BadInput('ticket reference contains control characters');
  }
  if (trimmed.startsWith('-')) {
    throw new BadInput(`ticket reference must not start with "-": ${shown(trimmed)}`);
  }

  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)) {
    return parseUrlRef(trimmed, trackerHint);
  }

  // Azure Boards shorthand: AB#123
  const abMatch = /^AB#([1-9]\d{0,9})$/.exec(trimmed);
  if (abMatch?.[1]) {
    if (trackerHint && trackerHint !== 'az') {
      throw new BadInput(`AB# reference does not match --tracker ${trackerHint}`);
    }
    return {
      tracker: 'az',
      platform: 'azure',
      raw: trimmed,
      number: Number(abMatch[1]),
    };
  }

  // Repo#number shorthand: owner/repo#123 or group/sub/project#123
  const hashIdx = trimmed.indexOf('#');
  if (hashIdx > 0) {
    const repoPart = trimmed.slice(0, hashIdx);
    const numPart = trimmed.slice(hashIdx + 1);
    const segments = repoPart.split('/');
    assertValidSegments(segments, 'repository');
    const num = parseIssueNumber(numPart, 'issue number');
    if (trackerHint === 'acli') {
      throw new BadInput(`repo#number reference does not match --tracker acli`);
    }
    const tracker: TrackerKind = trackerHint ?? (segments.length > 2 ? 'glab' : 'gh');
    if (tracker === 'az') {
      if (segments.length !== 2) {
        throw new BadInput('Azure DevOps shorthand must be <org>/<project>#<id> or AB#<id>');
      }
      return {
        tracker: 'az',
        platform: 'azure',
        raw: trimmed,
        orgUrl: `https://dev.azure.com/${segments[0]}`,
        project: segments[1],
        repo: repoPart,
        number: num,
      };
    }
    return {
      tracker,
      platform: platformFor(tracker),
      raw: trimmed,
      repo: repoPart,
      number: num,
    };
  }

  // Issue key shorthand: PROJ-123 (Jira default; Linear keys use --tracker pasted or CedarLoom)
  const keyMatch = ISSUE_KEY.exec(trimmed);
  if (keyMatch?.[1] && keyMatch[2]) {
    if (trackerHint && trackerHint !== 'acli') {
      throw new BadInput(`issue key ${shown(trimmed)} does not match --tracker ${trackerHint}`);
    }
    return {
      tracker: 'acli',
      platform: 'jira',
      raw: trimmed,
      project: keyMatch[1],
      key: `${keyMatch[1]}-${keyMatch[2]}`,
      number: Number(keyMatch[2]),
      note: 'Assumed Jira (`acli`). For a Linear key, pass `--tracker pasted` or use `cedarloom issue` when CedarLoom is active.',
    };
  }

  throw new BadInput(`unrecognized ticket reference: ${shown(trimmed)}`);
}

function shellQuote(arg: string): string {
  if (/^[A-Za-z0-9_./:@=+-]+$/.test(arg)) return arg;
  return `'${arg.replaceAll("'", "'\\''")}'`;
}

function formatDisplay(program: string, args: readonly string[]): string {
  return [program, ...args].map(shellQuote).join(' ');
}

function sanitizeOption(value: string, label: string, allowLeadingDash = false): string {
  if (value.trim() === '' || CONTROL_CHARS.test(value)) {
    throw new BadInput(`invalid ${label}: must be non-empty single-line text without control characters`);
  }
  if (!allowLeadingDash && value.startsWith('-')) {
    throw new BadInput(`invalid ${label}: must not start with "-"`);
  }
  return value;
}

function parseBlockerArg(
  raw: string,
  fallbackRepo: string | undefined,
  tracker: TrackerKind,
  fallbackProject?: string,
): { readonly repo?: string | undefined; readonly key?: string | undefined; readonly number?: number | undefined } {
  const clean = sanitizeOption(raw.trim(), 'blocker');
  if (tracker === 'acli') {
    if (POSITIVE_INT.test(clean)) {
      if (!fallbackProject) throw new BadInput(`invalid Jira blocker key: ${shown(clean)} (use KEY-123)`);
      return { key: `${fallbackProject}-${clean}`, number: Number(clean) };
    }
    const parsed = parseTicketRef(clean, 'acli');
    if (!parsed.key) throw new BadInput(`invalid Jira blocker reference: ${shown(clean)}`);
    return { key: parsed.key, ...(parsed.number !== undefined ? { number: parsed.number } : {}) };
  }
  if (POSITIVE_INT.test(clean)) {
    return { ...(fallbackRepo !== undefined ? { repo: fallbackRepo } : {}), number: Number(clean) };
  }
  const parsed = parseTicketRef(clean, tracker);
  if (parsed.number === undefined) {
    throw new BadInput(`invalid ${tracker} blocker reference: ${shown(clean)}`);
  }
  return {
    ...(parsed.repo !== undefined ? { repo: parsed.repo } : {}),
    ...(parsed.key !== undefined ? { key: parsed.key } : {}),
    number: parsed.number,
  };
}

function buildOneCommand(
  ref: ParsedTicketRef,
  action: TrackerAction,
  opts: { readonly bodyFile: string; readonly title: string; readonly blockerRaw: string },
): TrackerCommand {
  const n = ref.number !== undefined ? String(ref.number) : '<number>';
  const repo = ref.repo ?? '<owner/repo>';

  switch (ref.tracker) {
    case 'gh': {
      const ghHost = ref.host && ref.host !== 'github.com' ? ref.host : undefined;
      const ghRepo = ghHost ? `${ghHost}/${repo}` : repo;
      if (action === 'view') {
        const args = ['issue', 'view', n, '--repo', ghRepo, '--json', 'number,title,body,state,labels,comments,url'];
        return { action, program: 'gh', args, display: formatDisplay('gh', args) };
      }
      if (action === 'edit') {
        const args = ['issue', 'edit', n, '--repo', ghRepo, '--body-file', opts.bodyFile, ...(opts.title !== '<title>' ? ['--title', opts.title] : [])];
        return { action, program: 'gh', args, display: formatDisplay('gh', args) };
      }
      if (action === 'create') {
        const args = ['issue', 'create', '--repo', ghRepo, '--title', opts.title, '--body-file', opts.bodyFile];
        return { action, program: 'gh', args, display: formatDisplay('gh', args) };
      }
      const blocker = opts.blockerRaw ? parseBlockerArg(opts.blockerRaw, ref.repo, 'gh') : undefined;
      const blockerRepo = blocker?.repo ?? repo;
      const blockerNum = blocker?.number !== undefined ? String(blocker.number) : '<blocker-number>';
      const hostArgs = ghHost ? ['--hostname', ghHost] : [];
      const args = ['api', ...hostArgs, '-X', 'POST', `repos/${repo}/issues/${n}/dependencies/blocked_by`, '-F', 'issue_id=<blocker-issue-id>'];
      return {
        action,
        program: 'gh',
        args,
        display: formatDisplay('gh', args),
        note: `Resolve <blocker-issue-id> first with: ${formatDisplay('gh', ['api', ...hostArgs, `repos/${blockerRepo}/issues/${blockerNum}`, '--jq', '.id'])}`,
      };
    }

    case 'glab': {
      const glHost = ref.host && ref.host !== 'gitlab.com' ? ref.host : undefined;
      const glRepo = glHost ? `${glHost}/${repo}` : repo;
      if (action === 'view') {
        const args = ['issue', 'view', n, '--repo', glRepo, '--comments', '--output', 'json'];
        return { action, program: 'glab', args, display: formatDisplay('glab', args) };
      }
      if (action === 'edit') {
        const args = ['issue', 'update', n, '--repo', glRepo, ...(opts.title !== '<title>' ? ['--title', opts.title] : []), '--description-file', opts.bodyFile];
        return { action, program: 'glab', args, display: formatDisplay('glab', args) };
      }
      if (action === 'create') {
        const args = ['issue', 'create', '--repo', glRepo, '--title', opts.title, '--description-file', opts.bodyFile];
        return { action, program: 'glab', args, display: formatDisplay('glab', args) };
      }
      const blocker = opts.blockerRaw ? parseBlockerArg(opts.blockerRaw, ref.repo, 'glab') : undefined;
      const blockerRepo = blocker?.repo ?? repo;
      const blockerNum = blocker?.number !== undefined ? String(blocker.number) : '<blocker-iid>';
      const encoded = encodeURIComponent(repo);
      const hostArgs = glHost ? ['--hostname', glHost] : [];
      const args = [
        'api',
        ...hostArgs,
        '-X',
        'POST',
        `projects/${encoded}/issues/${n}/links`,
        '-f',
        `target_project_id=${blockerRepo}`,
        '-f',
        `target_issue_iid=${blockerNum}`,
        '-f',
        'link_type=is_blocked_by',
      ];
      return { action, program: 'glab', args, display: formatDisplay('glab', args) };
    }

    case 'tea': {
      if (action === 'view') {
        const args = ['issues', n, '--repo', repo, '--comments', '--output', 'json'];
        return { action, program: 'tea', args, display: formatDisplay('tea', args) };
      }
      if (action === 'edit') {
        const args = ['issues', 'edit', n, '--repo', repo, ...(opts.title !== '<title>' ? ['--title', opts.title] : []), '--description', `<contents of ${opts.bodyFile}>`];
        return {
          action,
          program: 'tea',
          args,
          display: formatDisplay('tea', args),
          note: 'Pass file contents via argv (not shell expansion) when running tea issues edit.',
        };
      }
      if (action === 'create') {
        const args = ['issues', 'create', '--repo', repo, '--title', opts.title, '--description', `<contents of ${opts.bodyFile}>`];
        return {
          action,
          program: 'tea',
          args,
          display: formatDisplay('tea', args),
          note: 'Pass file contents via argv when running tea issues create.',
        };
      }
      const blocker = opts.blockerRaw ? parseBlockerArg(opts.blockerRaw, ref.repo, 'tea') : undefined;
      const blockerNum = blocker?.number !== undefined ? String(blocker.number) : '<blocker-number>';
      const args = ['issues', n, '--repo', repo];
      return {
        action,
        program: 'tea',
        args,
        display: formatDisplay('tea', args),
        note: `tea CLI has no native dependency flag; add blocker #${blockerNum} via Gitea REST API POST /api/v1/repos/${repo}/issues/${n}/dependencies or the web UI.`,
      };
    }

    case 'fj': {
      if (action === 'view') {
        const args = ['issue', 'view', n, '--repo', repo];
        return { action, program: 'fj', args, display: formatDisplay('fj', args) };
      }
      if (action === 'edit') {
        const args = ['issue', 'edit', n, '--repo', repo, ...(opts.title !== '<title>' ? ['--title', opts.title] : []), '--body-file', opts.bodyFile];
        return { action, program: 'fj', args, display: formatDisplay('fj', args) };
      }
      if (action === 'create') {
        const args = ['issue', 'create', '--repo', repo, '--title', opts.title, '--body-file', opts.bodyFile];
        return { action, program: 'fj', args, display: formatDisplay('fj', args) };
      }
      const blocker = opts.blockerRaw ? parseBlockerArg(opts.blockerRaw, ref.repo, 'fj') : undefined;
      const blockerNum = blocker?.number !== undefined ? String(blocker.number) : '<blocker-number>';
      const args = ['issue', 'view', n, '--repo', repo];
      return {
        action,
        program: 'fj',
        args,
        display: formatDisplay('fj', args),
        note: `fj CLI has no native dependency flag; add blocker #${blockerNum} via Forgejo REST API POST /api/v1/repos/${repo}/issues/${n}/dependencies or the web UI.`,
      };
    }

    case 'az': {
      const orgArgs = ref.orgUrl ? ['--org', ref.orgUrl] : [];
      const projectArgs = ref.project ? ['--project', ref.project] : [];
      if (action === 'view') {
        const args = ['boards', 'work-item', 'show', '--id', n, ...orgArgs, '--expand', 'relations', '--output', 'json'];
        return { action, program: 'az', args, display: formatDisplay('az', args) };
      }
      if (action === 'edit') {
        const args = [
          'boards',
          'work-item',
          'update',
          '--id',
          n,
          ...orgArgs,
          ...(opts.title !== '<title>' ? ['--title', opts.title] : []),
          '--description',
          `<contents of ${opts.bodyFile}>`,
          '--output',
          'json',
        ];
        return {
          action,
          program: 'az',
          args,
          display: formatDisplay('az', args),
          note: 'Pass the verified body file text as the --description argv value without shell interpolation.',
        };
      }
      if (action === 'create') {
        const args = [
          'boards',
          'work-item',
          'create',
          '--type',
          'Issue',
          ...orgArgs,
          ...projectArgs,
          '--title',
          opts.title,
          '--description',
          `<contents of ${opts.bodyFile}>`,
          '--output',
          'json',
        ];
        return {
          action,
          program: 'az',
          args,
          display: formatDisplay('az', args),
          note: 'Adjust --type to match the Azure Boards process template (Issue, User Story, or Product Backlog Item).',
        };
      }
      const blocker = opts.blockerRaw ? parseBlockerArg(opts.blockerRaw, ref.repo, 'az') : undefined;
      const blockerNum = blocker?.number !== undefined ? String(blocker.number) : '<blocker-id>';
      const args = [
        'boards',
        'work-item',
        'relation',
        'add',
        '--id',
        n,
        '--relation-type',
        'Predecessor',
        '--target-id',
        blockerNum,
        ...orgArgs,
        '--output',
        'json',
      ];
      return { action, program: 'az', args, display: formatDisplay('az', args) };
    }

    case 'acli': {
      const key = ref.key ?? '<KEY-123>';
      const project = ref.project ?? '<KEY>';
      if (action === 'view') {
        const args = ['jira', 'workitem', 'view', key, '--json'];
        return { action, program: 'acli', args, display: formatDisplay('acli', args) };
      }
      if (action === 'edit') {
        const args = [
          'jira',
          'workitem',
          'edit',
          '--key',
          key,
          ...(opts.title !== '<title>' ? ['--summary', opts.title] : []),
          '--description-file',
          opts.bodyFile,
        ];
        return { action, program: 'acli', args, display: formatDisplay('acli', args) };
      }
      if (action === 'create') {
        const args = [
          'jira',
          'workitem',
          'create',
          '--project',
          project,
          '--type',
          'Task',
          '--summary',
          opts.title,
          '--description-file',
          opts.bodyFile,
        ];
        return { action, program: 'acli', args, display: formatDisplay('acli', args) };
      }
      const blocker = opts.blockerRaw ? parseBlockerArg(opts.blockerRaw, undefined, 'acli', ref.project) : undefined;
      const blockerKey = blocker?.key ?? '<BLOCKER-KEY>';
      const args = ['jira', 'workitem', 'link', 'create', '--out', blockerKey, '--in', key, '--type', 'Blocks'];
      return { action, program: 'acli', args, display: formatDisplay('acli', args) };
    }

    case 'pasted':
      throw new BadInput('pasted mode produces no external CLI commands');
  }
}

// Build structured, shell-free tracker CLI commands for viewing, editing, creating or linking a ticket.
export function buildTrackerCommands(ref: ParsedTicketRef, options: TrackerCommandOptions = {}): TrackerPlan {
  if (ref.tracker === 'pasted') {
    return {
      ref,
      commands: [],
      note: ref.note ?? 'Pasted text mode: output the verified spec directly without running tracker commands.',
    };
  }
  const bodyFile = options.bodyFile !== undefined ? sanitizeOption(options.bodyFile, 'body-file') : '<body-file>';
  const title = options.title !== undefined ? sanitizeOption(options.title, 'title', true) : '<title>';
  const blockerRaw = options.blocker !== undefined ? sanitizeOption(options.blocker, 'blocker') : '';
  const actions: readonly TrackerAction[] = options.action !== undefined ? [options.action] : ACTIONS;
  const commands = actions.map((action) => buildOneCommand(ref, action, { bodyFile, title, blockerRaw }));
  return {
    ref,
    commands,
    ...(ref.note !== undefined ? { note: ref.note } : {}),
  };
}

// Detect whether CedarLoom is active and which standalone tracker CLIs are available on PATH.
export function detectMode(options: { readonly pathEnv?: string | undefined; readonly cwd?: string | undefined; readonly env?: NodeJS.ProcessEnv | undefined } = {}): ModeResult {
  const pathEnv = options.pathEnv ?? (options.env !== undefined ? options.env['PATH'] : process.env['PATH']);
  const cedarloom = detectCedarLoom({
    pathEnv,
    ...(options.cwd !== undefined ? { cwd: options.cwd } : {}),
    ...(options.env !== undefined ? { env: options.env } : {}),
  });
  return {
    mode: cedarloom ? 'cedarloom' : 'standalone',
    cedarloom,
    trackers: {
      gh: executable('gh', pathEnv) ?? null,
      glab: executable('glab', pathEnv) ?? null,
      tea: executable('tea', pathEnv) ?? null,
      fj: executable('fj', pathEnv) ?? null,
      az: executable('az', pathEnv) ?? null,
      acli: executable('acli', pathEnv) ?? null,
    },
  };
}

function readRegularFile(path: string): string {
  if (path === '-') {
    return readFileSync(0, 'utf8');
  }
  let fd: number;
  try {
    fd = openSync(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') throw new BadInput(`file not found: ${path}`);
    throw e;
  }
  try {
    if (!fstatSync(fd).isFile()) throw new BadInput(`${path}: not a regular file`);
    return readFileSync(fd, 'utf8');
  } finally {
    closeSync(fd);
  }
}

function runCli(argv: readonly string[]): number {
  const [sub, ...rest] = argv;
  if (!sub) {
    console.error('usage: node refine.mts <ready-check|tracker|mode> ... (run with --help for details)');
    return 2;
  }

  if (sub === 'ready-check') {
    const parsed = parseArgs({
      args: [...rest],
      options: {
        json: { type: 'boolean', default: false },
        'max-words': { type: 'string' },
      },
      allowPositionals: true,
    });
    const file = parsed.positionals[0];
    if (!file || parsed.positionals.length > 1) {
      throw new BadInput('usage: node refine.mts ready-check <file> [--json] [--max-words <n>]');
    }
    let maxWords: number | undefined;
    if (parsed.values['max-words'] !== undefined) {
      const raw = parsed.values['max-words'];
      if (!/^[1-9]\d*$/.test(raw)) throw new BadInput(`--max-words must be a positive integer, got ${shown(raw)}`);
      maxWords = Number(raw);
    }
    const body = readRegularFile(file);
    const result = readyCheck(body, { maxWords });
    if (parsed.values.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      for (const line of result.problems) console.error(line);
      for (const line of result.warnings) console.error(`warning: ${line}`);
      if (result.ok) {
        console.log(`ready-check passed (${result.wordCount}/${result.maxWords} words, ${result.doneCount} done items, size ${result.size ?? '?'})`);
      }
    }
    return result.ok ? 0 : 1;
  }

  if (sub === 'tracker') {
    const parsed = parseArgs({
      args: [...rest],
      options: {
        tracker: { type: 'string' },
        action: { type: 'string' },
        'body-file': { type: 'string' },
        title: { type: 'string' },
        blocker: { type: 'string' },
        json: { type: 'boolean', default: false },
      },
      allowPositionals: true,
    });
    const hint = parsed.values.tracker;
    if (hint !== undefined && !(TRACKERS as readonly string[]).includes(hint)) {
      throw new BadInput(`unknown --tracker ${shown(hint)}: expected one of ${TRACKERS.join(', ')}`);
    }
    const rawRef = parsed.positionals[0] ?? (hint === 'pasted' ? '' : undefined);
    if (rawRef === undefined || parsed.positionals.length > 1) {
      throw new BadInput('usage: node refine.mts tracker <ref-or-url> [--tracker gh|glab|tea|fj|az|acli|pasted] [--action view|edit|create|block] [--body-file <file>] [--title <text>] [--blocker <ref>] [--json]');
    }
    const action = parsed.values.action;
    if (action !== undefined && !(ACTIONS as readonly string[]).includes(action)) {
      throw new BadInput(`unknown --action ${shown(action)}: expected one of ${ACTIONS.join(', ')}`);
    }
    const ref = parseTicketRef(rawRef, hint as TrackerKind | undefined);
    const plan = buildTrackerCommands(ref, {
      action: action as TrackerAction | undefined,
      bodyFile: parsed.values['body-file'],
      title: parsed.values.title,
      blocker: parsed.values.blocker,
    });
    if (parsed.values.json) {
      console.log(JSON.stringify(plan, null, 2));
    } else {
      console.log(`tracker: ${plan.ref.tracker} (${plan.ref.platform})`);
      if (plan.note) console.log(`note: ${plan.note}`);
      for (const cmd of plan.commands) {
        console.log(`${cmd.action}: ${cmd.display}`);
        if (cmd.note) console.log(`  note: ${cmd.note}`);
      }
    }
    return 0;
  }

  if (sub === 'mode') {
    const parsed = parseArgs({
      args: [...rest],
      options: {
        json: { type: 'boolean', default: false },
      },
      allowPositionals: false,
    });
    const result = detectMode();
    if (parsed.values.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      const available = Object.entries(result.trackers)
        .filter(([, path]) => path !== null)
        .map(([name]) => name);
      console.log(`mode: ${result.mode}${result.cedarloom ? ` (v${result.cedarloom.version})` : ''}`);
      console.log(`trackers: ${available.length > 0 ? available.join(', ') : 'none'}`);
    }
    return 0;
  }

  throw new BadInput(`unknown subcommand ${shown(sub)}: expected ready-check, tracker or mode`);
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
    process.exitCode = runCli(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
  }
}
