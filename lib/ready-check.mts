// Standalone issue-body ready-check validator shared by backlog and refine.

export class BadInput extends Error {}

export const VALID_SIZES = ['S', 'M'] as const;
export const RISK_LEVELS = ['routine', 'elevated', 'critical'] as const;
export const DEFAULT_MAX_WORDS = 200;
export const MAX_DONE_ITEMS = 6;

export type RiskLevel = (typeof RISK_LEVELS)[number];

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

// Sanitize control and bidi format chars so untrusted issue text cannot rewrite a terminal.
const shown = (value: string): string =>
  (value.trim().split('\n')[0] ?? '').replace(/[\p{Cc}\p{Cf}]/gu, '?');

const brief = (sentence: string): string =>
  `"${sentence.split(/\s+/).slice(0, 8).join(' ')}..."`;

const token = (kind: string, value: string): string =>
  `${kind}_${value.replace(/[^\p{L}\p{N}]+/gu, '_')}`;

// Iterate until stable so nested HTML comment forms (`<!-<!-- -->- x -->`) are stripped too.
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

// Collapse each inline code span and URL to one token so each counts as one word without triggering prose checks.
export function prose(value: string): string {
  return uncommented(value)
    .replace(/```[\s\S]*?```|~~~[\s\S]*?~~~/g, ' ')
    .replace(/`([^`\n]*)`/g, (_, code: string) => token('code', code))
    .replace(/https?:\/\/\S+?(?=[.,;:!?)\]]*(?:\s|$))/g, (url) => token('url', url));
}

export function wordCount(value: string): number {
  return prose(value).split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
}

// Ignore GitHub issue-form placeholder lines so unfilled sections count as missing.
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

export function extractGoal(body: string): string | null {
  const clean = uncommented(outsideCode(body));
  const inline = /^[*_ \t]*Goal[*_]*:[*_]*[ \t]*(\S.*?)[ \t]*$/im.exec(clean)?.[1];
  if (inline) return inline;
  const headingLines = formFields(clean, 'Goal').find((lines) => lines.length > 0);
  return headingLines ? headingLines.join(' ') : null;
}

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

export function extractSize(body: string): string | null {
  const clean = uncommented(outsideCode(body));
  return (
    /^[*_ \t]*Size[*_]*:[*_]*[ \t]*(\S.*?)[ \t]*$/im.exec(clean)?.[1] ??
    formFields(clean, 'Size').find((lines) => lines.length > 0)?.[0] ??
    null
  );
}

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

// Walk backward from each `#number` match instead of a leading quantifier regex to keep runtime linear on untrusted text.
function bareNumbers(value: string): string[] {
  const text = prose(value);
  const found: string[] = [];
  let prevEnd = 0;
  for (const match of text.matchAll(/#(\d+)\b(?!\]\()/g)) {
    const hashAt = match.index;
    if (hashAt > 0 && text[hashAt - 1] === '&') continue;
    let start = hashAt;
    while (start > prevEnd && /[\w./-]/.test(text[start - 1] ?? '')) start--;
    prevEnd = hashAt + match[0].length;
    const prefix = text.slice(start, hashAt);
    if (!/^[\w.-]+(?:\/[\w.-]+)+$/.test(prefix) && prefix !== 'AB') {
      found.push(`${prefix}${match[0]}`);
    }
  }
  return found;
}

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
  if (done.length < 1 || done.length > MAX_DONE_ITEMS) {
    problems.push(
      done.length > MAX_DONE_ITEMS
        ? `done: ${done.length} items, not 1 to ${MAX_DONE_ITEMS} (report the ticket as L with a proposed split; the split runs in split mode, /refine split <ticket>)`
        : `done: ${done.length} items, not 1 to ${MAX_DONE_ITEMS}`,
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
  let needsSplit = done.length > MAX_DONE_ITEMS;
  if (givenSize === null) {
    problems.push('size: no Size line, expected S or M');
  } else if (/^X?L(?=$|[\s(:,-])/i.test(givenSize)) {
    needsSplit = true;
    problems.push(`size: ${shown(givenSize)} is too large for one ready ticket: propose a split and run it in split mode, /refine split <ticket>`);
  } else if (!(VALID_SIZES as readonly string[]).includes(givenSize)) {
    problems.push(`size: ${shown(givenSize)}, not ${VALID_SIZES.join(' or ')} (report larger work as L with a proposed split)`);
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
