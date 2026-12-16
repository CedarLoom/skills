// Structural checks for skills under plugins/*/skills/*/: Agent Skills spec layout,
// front matter keys and values, description rules, openai.yaml metadata, one-level-deep
// references, dead relative links, script --help support, word budgets, and name collisions.
// Usage: node .github/scripts/skill-lint.mjs
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from './main.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const FRONT_MATTER = /^---\n(?:([\s\S]*?)\n)?---(?:\n|$)/;
const SKILL_KEYS = new Set([
  'name', 'description', 'when_to_use', 'argument-hint', 'arguments', 'disable-model-invocation',
  'user-invocable', 'allowed-tools', 'disallowed-tools', 'model', 'effort', 'context', 'agent',
  'background', 'hooks', 'paths', 'shell', 'metadata', 'license', 'compatibility',
]);
const METADATA_KEYS = new Set(['writes']);
const LAYOUT = {
  'SKILL.md': null,
  agents: [/^openai\.yaml$/, 'only openai.yaml'],
  scripts: [/\.mts$/, 'only .mts scripts'],
  references: [/\.md$/, 'only Markdown'],
  assets: [/./, ''],
};
const BUILT_IN = new Set([
  'access', 'add-dir', 'advisor', 'agents', 'allowed-tools', 'android', 'app', 'artifact-capabilities',
  'artifact-diagramming', 'artifacts', 'auto-mode-setup', 'autocompact', 'autofix-pr', 'background',
  'bashes', 'batch', 'bg', 'branch', 'btw', 'bug', 'cd', 'checkpoint', 'checkup', 'chrome', 'claude-api',
  'claude-approvals', 'claude-in-chrome', 'clear', 'code-review', 'color', 'compact', 'config', 'context',
  'continue', 'copy', 'cost', 'dataviz', 'debug', 'deep-research', 'design', 'design-login', 'design-sync',
  'desktop', 'diff', 'doctor', 'effort', 'exit', 'export', 'fast', 'feedback', 'fewer-permission-prompts',
  'focus', 'fork', 'goal', 'heapdump', 'help', 'hooks', 'ide', 'import', 'init', 'insights',
  'install-github-app', 'install-slack-app', 'ios', 'keybindings', 'list-agents', 'login', 'logout',
  'loop', 'mcp', 'memory', 'mobile', 'model', 'motion', 'new', 'output-style', 'passes', 'peers',
  'permissions', 'plan', 'plugin', 'plugin-authoring', 'powerup', 'privacy-settings', 'proactive', 'quit',
  'radio', 'rate-limit-options', 'rc', 'recap', 'release-notes', 'reload-plugins', 'reload-skills',
  'remote-control', 'remote-env', 'rename', 'reset', 'restart', 'resume', 'review', 'rewind', 'routines',
  'run', 'run-skill-generator', 'sandbox', 'schedule', 'scroll-speed', 'security-review', 'settings',
  'setup-bedrock', 'setup-vertex', 'share', 'ship', 'simplify', 'skill-doctor', 'skills', 'slides',
  'stats', 'status', 'statusline', 'steward', 'stickers', 'stop', 'subtask', 'tasks', 'team-onboarding',
  'teleport', 'terminal-setup', 'theme', 'tp', 'tui', 'ultrareview', 'undo', 'update', 'update-config',
  'upgrade', 'usage', 'usage-credits', 'verify', 'voice', 'web-setup', 'whiteboard', 'workflow-authoring',
  'workflows',
]);
const PERSON = /(?:^|\s)I(?=[\s']|$)|\b(?:[Mm]y|[Yy]ou|[Yy]our\w*)\b/;
const USE_TRIGGER = /(?:^|[.!?]\s+)Use (?:when|before|for)\b/;
const HELP_MS = 20_000;

const linesOf = (text) => (text === '' ? [] : text.replace(/\r?\n$/, '').split(/\r?\n/));
const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wordsOf = (text) => text.replace(FRONT_MATTER, '').split(/\s+/).filter(Boolean).length;

function readIfExists(file) {
  try {
    return readFileSync(file, 'utf8');
  } catch (e) {
    if (e && e.code === 'ENOENT') return null;
    throw e;
  }
}

export function scalar(raw) {
  if (typeof raw !== 'string') return undefined;
  const quoted = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*')(?:[ \t]+#.*)?$/.exec(raw)?.[1];
  if (quoted?.startsWith('"')) {
    try { return JSON.parse(quoted); } catch { return undefined; }
  }
  if (quoted) return quoted.slice(1, -1).replaceAll("''", "'");
  const plain = raw.replace(/[ \t]+#.*$/, '');
  return /^[[\]{}#&*!|>%@`'"]|: |:$/.test(plain) ? undefined : plain;
}

export function readFrontMatter(text) {
  const match = FRONT_MATTER.exec(text.replace(/\r\n/g, '\n'));
  if (!match) return { error: 'front matter missing' };
  const fields = Object.create(null);
  const lines = Object.create(null);
  const blocks = Object.create(null);
  let key;
  for (const [i, line] of (match[1] ?? '').split('\n').entries()) {
    if (key && /^[|>]/.test(fields[key]) && /^(?:[ \t]|$)/.test(line)) {
      (blocks[key] ??= []).push(line);
      continue;
    }
    if (/^\s*(#|$)/.test(line)) continue;
    if (key && /^(?:\s|-(?:\s|$))/.test(line)) {
      (blocks[key] ??= []).push(line);
      continue;
    }
    const kv = /^([A-Za-z][\w-]*):(.*)$/.exec(line);
    if (!kv) return { error: `front matter line "${line}" is not "key: value"` };
    key = kv[1];
    fields[key] = kv[2].trim();
    lines[key] = i + 2;
  }
  for (const [k, block] of Object.entries(blocks)) {
    const raw = fields[k];
    if (raw && !/^[[{|>]/.test(raw)) fields[k] = [raw, ...block.map((l) => l.trim())].join(' ');
  }
  const meta = blocks.metadata?.map((l) => /^[ \t]+([\w./-]+):[ \t]+(\S.*)$/.exec(l));
  if (fields.metadata === '' && meta?.every(Boolean)) {
    fields.metadata = Object.fromEntries(meta.map((m) => [m[1], m[2].trimEnd()]));
  }
  return { fields, lines, blocks };
}

export function yamlChild(text, map, key) {
  let inMap = false;
  let indent;
  for (const line of linesOf(text)) {
    if (/^\s*(#|$)/.test(line)) continue;
    const lead = /^ */.exec(line)[0].length;
    if (!lead) { inMap = line.replace(/\s*(#.*)?$/, '') === `${map}:`; indent = undefined; continue; }
    if (!inMap || lead !== (indent ??= lead)) continue;
    const kv = /^([\w-]+):[ \t]*(.*)$/.exec(line.slice(lead));
    if (kv?.[1] !== key) continue;
    const raw = kv[2].trimEnd();
    const quoted = /^"(?:[^"\\]|\\.)*"/.exec(raw);
    if (quoted) return quoted[0];
    const commentAt = raw.search(/[ \t]+#/);
    return (commentAt < 0 ? raw : raw.slice(0, commentAt)).trimEnd();
  }
  return undefined;
}

function filesIn(dir) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    if (e && e.code === 'ENOENT') return [];
    throw e;
  }
  return entries.flatMap((entry) => {
    const p = join(dir, entry.name);
    return entry.isDirectory() ? filesIn(p) : [p];
  });
}

function stripInlineCode(line) {
  let out = '';
  for (let i = 0; i < line.length;) {
    if (line[i] !== '`') { out += line[i++]; continue; }
    let ticks = 0;
    while (line[i + ticks] === '`') ticks++;
    const close = line.indexOf('`'.repeat(ticks), i + ticks);
    if (close < 0) { out += line.slice(i, i + ticks); i += ticks; }
    else i = close + ticks;
  }
  return out;
}

// Extract Markdown link targets outside fenced code blocks.
function markdownLinks(text) {
  const out = [];
  let fence = null;
  for (const [idx, line] of linesOf(text).entries()) {
    const f = /^[ \t]{0,3}(`{3,}|~{3,})/.exec(line);
    if (f) {
      if (!fence) fence = f[1][0];
      else if (f[1][0] === fence) fence = null;
      continue;
    }
    if (fence) continue;
    const stripped = stripInlineCode(line);
    for (const m of stripped.matchAll(/!?\[[^\]]*\]\(([^)\s]+)(?:\s[^)]*)?\)/g)) {
      out.push([idx + 1, m[1]]);
    }
  }
  return out;
}

function decoded(target) {
  try { return decodeURIComponent(target); } catch { return target; }
}

function relativeTargets(file) {
  return markdownLinks(readFileSync(file, 'utf8'))
    .map(([line, raw]) => [line, decoded(raw.replace(/[#?].*$/, ''))])
    .filter(([, target]) => target && !/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(target));
}

export function layoutErrors(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => !entry.name.startsWith('.'))
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) => {
      const p = join(dir, entry.name);
      if (!Object.hasOwn(LAYOUT, entry.name)) {
        return [`${p}: a skill folder holds only SKILL.md, agents/, scripts/, references/ and assets/`];
      }
      const rule = LAYOUT[entry.name];
      if (rule === null) return entry.isFile() ? [] : [`${p}: must be a file`];
      if (!entry.isDirectory()) return [`${p}: must be a folder`];
      return filesIn(p)
        .filter((f) => !basename(f).startsWith('.') && !rule[0].test(basename(f)))
        .map((f) => `${f}: ${entry.name}/ holds ${rule[1]}`);
    });
}

export function helpErrors(dir) {
  const folder = join(dir, 'scripts');
  let entries;
  try {
    entries = readdirSync(folder, { withFileTypes: true });
  } catch (e) {
    if (e && e.code === 'ENOENT') return [];
    throw e;
  }
  const scripts = entries
    .filter((e) => e.isFile() && e.name.endsWith('.mts') && /process\.argv|parseArgs\(/.test(readFileSync(join(folder, e.name), 'utf8')))
    .map((e) => e.name)
    .sort();
  if (!scripts.length) return [];
  const cwd = mkdtempSync(join(tmpdir(), 'skill-help-'));
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));
  try {
    return scripts.flatMap((name) => {
      const r = spawnSync(process.execPath, [resolve(folder, name), '--help'], { cwd, env, encoding: 'utf8', timeout: HELP_MS, killSignal: 'SIGKILL', windowsHide: true });
      const usage = new RegExp(`\\bUsage\\b[^\\n]*\\bnode (?:\\S*/)?${escaped(name)}(?![\\w.-])`, 'i');
      return r.status === 0 && usage.test(r.stdout) ? [] : [`${join(folder, name)}: --help must print a usage line naming node ${name} and exit 0 (exit ${r.status ?? r.signal})`];
    });
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

export function lintSkill(dir) {
  const skillFile = join(dir, 'SKILL.md');
  const text = readIfExists(skillFile);
  if (text === null) return { errors: [`${dir}: no SKILL.md`], warnings: [] };

  const errors = [];
  const warnings = [];
  const folder = basename(dir);
  const fm = readFrontMatter(text);
  if ('error' in fm) return { errors: [`${skillFile}: ${fm.error}`], warnings };

  for (const [key, raw] of Object.entries(fm.fields)) {
    const line = fm.lines[key] ?? 1;
    if (!SKILL_KEYS.has(key)) errors.push(`${skillFile}:${line}: ${key} is no skill front matter key`);
    if (key !== 'metadata' && fm.blocks[key]) errors.push(`${skillFile}:${line}: front matter ${key}: nested, list and multi-line values are not supported`);
    if (typeof raw === 'string' && /^[[{|>]/.test(raw)) errors.push(`${skillFile}:${line}: front matter ${key}: nested, list and multi-line values are not supported`);
    if (typeof raw === 'string' && raw !== '' && !/^[[{|>]/.test(raw) && scalar(raw) === undefined) {
      errors.push(`${skillFile}:${line}: front matter ${key}: not a plain or complete quoted value`);
    }
  }

  if (fm.fields.name !== folder) errors.push(`${skillFile}: name must be ${folder} as written, the folder name`);
  if (typeof fm.fields.name === 'string' && (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(fm.fields.name) || fm.fields.name.length > 64)) {
    errors.push(`${skillFile}: name must be at most 64 lowercase letters, digits and hyphens`);
  }

  const rawDesc = fm.fields.description;
  if (typeof rawDesc !== 'string' || !/^".*"$/.test(rawDesc)) {
    errors.push(`${skillFile}: description must be in double quotes`);
  } else {
    const desc = scalar(rawDesc) ?? '';
    if (!desc.trim()) errors.push(`${skillFile}: description missing`);
    if (desc.length > 1024) errors.push(`${skillFile}: description longer than 1024 characters`);
    else if (desc.length > 300) warnings.push(`${skillFile}: description of ${desc.length} characters, over the 300-character budget`);
    if (!USE_TRIGGER.test(desc)) errors.push(`${skillFile}: description needs a sentence starting with "Use when", "Use before" or "Use for"`);
    if (PERSON.test(desc)) errors.push(`${skillFile}: description must be in the third person, without I, my, you or your`);
  }

  for (const key of ['disable-model-invocation', 'user-invocable']) {
    const v = fm.fields[key];
    if (v !== undefined && v !== 'true' && v !== 'false') {
      errors.push(`${skillFile}: ${key} must be a bare true or false`);
    }
  }
  if (fm.fields['user-invocable'] === 'false' && fm.fields['disable-model-invocation'] === 'true') {
    errors.push(`${skillFile}: user-invocable: false with disable-model-invocation: true leaves no way to start the skill`);
  }

  if (fm.fields.metadata !== undefined) {
    if (typeof fm.fields.metadata !== 'object' || Array.isArray(fm.fields.metadata)) {
      errors.push(`${skillFile}: metadata must be a map of "key: value" lines`);
    } else {
      for (const [k, v] of Object.entries(fm.fields.metadata)) {
        if (!METADATA_KEYS.has(k)) errors.push(`${skillFile}: metadata.${k} is not supported`);
        if (!/^".*"$/.test(v) || scalar(v) === undefined) errors.push(`${skillFile}: metadata.${k} must be one complete double-quoted string`);
      }
    }
  }

  const lineCount = linesOf(text).length;
  if (lineCount > 500) errors.push(`${skillFile}: more than 500 lines (${lineCount})`);
  const skillWords = wordsOf(text);
  if (skillWords > 3000) errors.push(`${skillFile}: ${skillWords} words, over the 3000-word cap`);
  else if (skillWords > 1200) warnings.push(`${skillFile}: ${skillWords} words, over the 1200-word soft budget`);

  errors.push(...layoutErrors(dir), ...helpErrors(dir));

  const mdFiles = filesIn(dir).filter((f) => f.endsWith('.md'));
  for (const file of mdFiles) {
    for (const [line, target] of relativeTargets(file)) {
      const resolved = resolve(dirname(file), target);
      if (!statSync(resolved, { throwIfNoEntry: false })) {
        errors.push(`${file}:${line}: link target ${target} not found`);
      }
    }
  }

  const own = ['references', 'assets']
    .flatMap((sub) => filesIn(join(dir, sub)))
    .filter((f) => !basename(f).startsWith('.'));
  const linkedFromSkill = new Set(relativeTargets(skillFile).map(([, target]) => resolve(dir, target)));
  for (const file of own) {
    if (!linkedFromSkill.has(resolve(file))) {
      errors.push(`${file}: SKILL.md links no ${relative(dir, file)}`);
    }
    if (file.endsWith('.md')) {
      for (const [line, target] of relativeTargets(file)) {
        const dest = resolve(dirname(file), target);
        if (target.endsWith('.md') && dest !== resolve(skillFile) && dest !== resolve(file)) {
          errors.push(`${file}:${line}: links ${target}; a reference links only SKILL.md`);
        }
      }
      const refText = readFileSync(file, 'utf8');
      const refWords = wordsOf(refText);
      if (refWords > 3000) errors.push(`${file}: ${refWords} words, over the 3000-word cap`);
      else if (refWords > 1500) warnings.push(`${file}: ${refWords} words, over the 1500-word soft budget`);
      if (relative(dir, file).startsWith(`references${sep}`) && refWords > 1000 && !linesOf(refText).slice(0, 5).some((l) => /^Contents: \[/.test(l))) {
        errors.push(`${file}: ${refWords} words without a "Contents: [...](#...)" line in its first 5 lines`);
      }
    }
  }

  const yamlPath = join(dir, 'agents/openai.yaml');
  const yamlText = readIfExists(yamlPath);
  if (yamlText === null) {
    errors.push(`${dir}: agents/openai.yaml missing`);
  } else {
    for (const key of ['display_name', 'short_description']) {
      if (!/^"(?:[^"\\]|\\.)+"$/.test(yamlChild(yamlText, 'interface', key) ?? '')) {
        errors.push(`${yamlPath}: needs interface.${key} as a double-quoted string`);
      }
    }
    const userOnly = fm.fields['disable-model-invocation'] === 'true';
    if (yamlChild(yamlText, 'policy', 'allow_implicit_invocation') !== String(!userOnly)) {
      errors.push(`${yamlPath}: needs policy.allow_implicit_invocation: ${!userOnly}`);
    }
  }

  return { errors, warnings };
}

export function skillNameErrors(dirs) {
  const byName = new Map();
  for (const dir of dirs) {
    const name = basename(dir);
    (byName.get(name) ?? byName.set(name, []).get(name)).push(dir);
  }
  const errors = [];
  for (const [name, same] of byName) {
    if (same.length > 1) errors.push(`skill name "${name}" is used by ${same.join(' and ')}`);
  }
  for (const dir of dirs) {
    const name = basename(dir);
    if (BUILT_IN.has(name)) errors.push(`${dir}: "${name}" clashes with a built-in command`);
  }
  return errors;
}

export function ownSkills(root = ROOT) {
  let plugins;
  try {
    plugins = readdirSync(join(root, 'plugins'), { withFileTypes: true });
  } catch (e) {
    if (e && e.code === 'ENOENT') return [];
    throw e;
  }
  const dirs = [];
  for (const plugin of plugins) {
    if (!plugin.isDirectory()) continue;
    const skillsDir = join(root, 'plugins', plugin.name, 'skills');
    let entries;
    try {
      entries = readdirSync(skillsDir, { withFileTypes: true });
    } catch (e) {
      if (e && e.code === 'ENOENT') continue;
      throw e;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) dirs.push(join(skillsDir, entry.name));
    }
  }
  return dirs.sort();
}

if (isMain(import.meta.url)) {
  const dirs = ownSkills(ROOT);
  const errors = [...skillNameErrors(dirs)];
  const warnings = [];
  for (const dir of dirs) {
    const res = lintSkill(dir);
    errors.push(...res.errors);
    warnings.push(...res.warnings);
  }
  for (const e of errors) console.log(`::error::${e.replace(`${ROOT}/`, '')}`);
  for (const w of warnings) console.log(`::warning::${w.replace(`${ROOT}/`, '')}`);
  console.log(`${dirs.length} skills checked, ${errors.length} errors, ${warnings.length} warnings`);
  process.exit(errors.length ? 1 : 0);
}
