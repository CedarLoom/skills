// Validates Agent Plugins 1.0 plugin.json, Claude Code / Codex / Copilot CLI marketplaces, the root plugin's
// per-host manifests, version parity, real skills/ folders, and optional live host CLI checks.
// Usage: node .github/scripts/manifests.mjs
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, posix, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { executable } from '../../lib/git.mts';
import { isMain } from './main.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const PLUGIN_NAME = 'cedarloom-skills';
const AGENT_PLUGINS_SCHEMA = 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json';
const AGENT_PLUGIN_NAME = /^[a-z0-9](?:[a-z0-9.-]{0,62}[a-z0-9])?$/;
const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const AGENT_PLUGIN_KEYS = new Set(['$schema', 'name', 'version', 'description', 'author', 'homepage', 'repository', 'license', 'keywords', 'extensions']);
const AUTHOR_KEYS = new Set(['name', 'email', 'url']);
const CODEX_ROOT_KEYS = new Set(['name', 'interface', 'plugins']);
const CODEX_INTERFACE_KEYS = new Set(['displayName', 'category']);
const CODEX_PLUGIN_KEYS = new Set(['name', 'source', 'policy', 'category']);
const CODEX_LOCAL_SOURCE_KEYS = new Set(['source', 'path']);
const CODEX_POLICY_KEYS = new Set(['installation', 'authentication']);
const CODEX_INSTALL_VALUES = new Set(['AVAILABLE', 'INSTALLED_BY_DEFAULT', 'NOT_AVAILABLE']);
const CODEX_AUTH_VALUES = new Set(['ON_INSTALL', 'ON_USE']);

const isRecord = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

function readJsonFile(path, rel, errors) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (e) {
    if (e && e.code === 'ENOENT') {
      errors.push(`${rel}: file missing`);
      return null;
    }
    throw e;
  }
  try {
    return JSON.parse(text);
  } catch (e) {
    errors.push(`${rel}: invalid JSON (${e.message})`);
    return null;
  }
}

function unknownKeys(obj, allowed, label, errors) {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) errors.push(`${label}: unrecognized key "${key}"`);
  }
}

function insideRoot(rootReal, targetPath) {
  try {
    const resolved = realpathSync(targetPath);
    return resolved === rootReal || resolved.startsWith(rootReal + sep);
  } catch {
    return false;
  }
}

export function validateAgentPluginManifest(data, rel = 'plugin.json') {
  const errors = [];
  if (!isRecord(data)) return [`${rel}: root must be an object`];
  unknownKeys(data, AGENT_PLUGIN_KEYS, rel, errors);

  if (data.$schema !== AGENT_PLUGINS_SCHEMA) {
    errors.push(`${rel}: $schema must be "${AGENT_PLUGINS_SCHEMA}"`);
  }
  if (typeof data.name !== 'string' || !AGENT_PLUGIN_NAME.test(data.name) || data.name.includes('--') || data.name.includes('..')) {
    errors.push(`${rel}: name must be 1-64 lowercase ASCII letters, digits, hyphens or periods without -- or ..`);
  }
  if (data.version !== undefined && (typeof data.version !== 'string' || !SEMVER.test(data.version))) {
    errors.push(`${rel}: version must be a semver string`);
  }
  for (const field of ['description', 'homepage', 'repository', 'license']) {
    if (data[field] !== undefined && (typeof data[field] !== 'string' || !data[field].trim())) {
      errors.push(`${rel}: ${field} must be a non-empty string`);
    }
  }
  if (data.author !== undefined) {
    if (!isRecord(data.author)) errors.push(`${rel}: author must be an object`);
    else {
      unknownKeys(data.author, AUTHOR_KEYS, `${rel} author`, errors);
      for (const k of Object.keys(data.author)) {
        if (typeof data.author[k] !== 'string') errors.push(`${rel}: author.${k} must be a string`);
      }
    }
  }
  if (data.keywords !== undefined && (!Array.isArray(data.keywords) || !data.keywords.every((k) => typeof k === 'string'))) {
    errors.push(`${rel}: keywords must be an array of strings`);
  }
  if (data.extensions !== undefined) {
    if (!isRecord(data.extensions)) errors.push(`${rel}: extensions must be an object`);
    else {
      for (const [ns, val] of Object.entries(data.extensions)) {
        if (!isRecord(val)) errors.push(`${rel}: extensions["${ns}"] must be an object`);
      }
    }
  }
  return errors;
}

export function validateCodexMarketplace(data, root, rel = '.agents/plugins/marketplace.json') {
  const errors = [];
  if (!isRecord(data)) return [`${rel}: root must be an object`];
  unknownKeys(data, CODEX_ROOT_KEYS, rel, errors);

  if (typeof data.name !== 'string' || !data.name.trim()) errors.push(`${rel}: name is required`);
  if (data.interface !== undefined) {
    if (!isRecord(data.interface)) errors.push(`${rel}: interface must be an object`);
    else {
      unknownKeys(data.interface, CODEX_INTERFACE_KEYS, `${rel} interface`, errors);
      if (data.interface.displayName !== undefined && typeof data.interface.displayName !== 'string') {
        errors.push(`${rel}: interface.displayName must be a string`);
      }
      if (data.interface.category !== undefined && typeof data.interface.category !== 'string') {
        errors.push(`${rel}: interface.category must be a string`);
      }
    }
  }
  if (!Array.isArray(data.plugins) || !data.plugins.length) {
    errors.push(`${rel}: plugins must be a non-empty array`);
    return errors;
  }

  const rootReal = realpathSync(root);
  const names = new Set();
  for (const [i, entry] of data.plugins.entries()) {
    const label = `${rel} plugins[${i}]`;
    if (!isRecord(entry)) { errors.push(`${label}: must be an object`); continue; }
    unknownKeys(entry, CODEX_PLUGIN_KEYS, label, errors);
    if (typeof entry.name !== 'string' || !entry.name.trim()) errors.push(`${label}: name is required`);
    else if (names.has(entry.name)) errors.push(`${label}: duplicate plugin name "${entry.name}"`);
    else names.add(entry.name);

    if (!isRecord(entry.source)) {
      errors.push(`${label}: source must be an object`);
    } else if (entry.source.source === 'local') {
      unknownKeys(entry.source, CODEX_LOCAL_SOURCE_KEYS, `${label}.source`, errors);
      const p = entry.source.path;
      if (typeof p !== 'string' || (p !== '.' && !p.startsWith('./'))) {
        errors.push(`${label}: local source.path must be "." or start with "./"`);
      } else {
        const target = resolve(root, p);
        if (!insideRoot(rootReal, target) || !statSync(target, { throwIfNoEntry: false })?.isDirectory()) {
          errors.push(`${label}: local source.path "${p}" does not exist inside repository root`);
        }
      }
    } else if (entry.source.source !== 'npm') {
      errors.push(`${label}: source.source must be "local" or "npm"`);
    }

    if (entry.policy !== undefined) {
      if (!isRecord(entry.policy)) errors.push(`${label}: policy must be an object`);
      else {
        unknownKeys(entry.policy, CODEX_POLICY_KEYS, `${label}.policy`, errors);
        if (entry.policy.installation !== undefined && !CODEX_INSTALL_VALUES.has(entry.policy.installation)) {
          errors.push(`${label}: invalid policy.installation "${entry.policy.installation}"`);
        }
        if (entry.policy.authentication !== undefined && !CODEX_AUTH_VALUES.has(entry.policy.authentication)) {
          errors.push(`${label}: invalid policy.authentication "${entry.policy.authentication}"`);
        }
      }
    }
    if (entry.category !== undefined && typeof entry.category !== 'string') {
      errors.push(`${label}: category must be a string`);
    }
  }
  return errors;
}

export function validateCopilotMarketplace(data, root, expectedVersion, rel = '.github/plugin/marketplace.json') {
  const errors = [];
  if (!isRecord(data)) return [`${rel}: root must be an object`];
  if (typeof data.name !== 'string' || !data.name.trim()) errors.push(`${rel}: name is required`);
  if (!isRecord(data.owner) || typeof data.owner.name !== 'string' || !data.owner.name.trim()) {
    errors.push(`${rel}: owner.name is required`);
  }
  if (!Array.isArray(data.plugins) || !data.plugins.length) {
    errors.push(`${rel}: plugins must be a non-empty array`);
    return errors;
  }
  const rootReal = realpathSync(root);
  const names = new Set();
  for (const [i, entry] of data.plugins.entries()) {
    const label = `${rel} plugins[${i}]`;
    if (!isRecord(entry)) { errors.push(`${label}: must be an object`); continue; }
    if (typeof entry.name !== 'string' || !entry.name.trim()) errors.push(`${label}: name is required`);
    else if (names.has(entry.name)) errors.push(`${label}: duplicate plugin name "${entry.name}"`);
    else names.add(entry.name);
    if (typeof entry.description !== 'string' || !entry.description.trim()) errors.push(`${label}: description is required`);
    if (typeof entry.version !== 'string' || !SEMVER.test(entry.version)) errors.push(`${label}: version must be semver`);
    else if (expectedVersion && entry.version !== expectedVersion) {
      errors.push(`${label}: version "${entry.version}" differs from expected "${expectedVersion}"`);
    }
    if (typeof entry.source !== 'string' || !entry.source.trim()) {
      errors.push(`${label}: source must be a relative path string`);
    } else {
      const target = resolve(root, entry.source);
      if (!insideRoot(rootReal, target) || !statSync(target, { throwIfNoEntry: false })?.isDirectory()) {
        errors.push(`${label}: source "${entry.source}" does not exist inside repository root`);
      }
    }
  }
  return errors;
}

export function validateClaudeMarketplace(data, root, expectedVersion, rel = '.claude-plugin/marketplace.json') {
  const errors = [];
  if (!isRecord(data)) return [`${rel}: root must be an object`];
  if (typeof data.name !== 'string' || !data.name.trim()) errors.push(`${rel}: name is required`);
  if (!isRecord(data.owner) || typeof data.owner.name !== 'string' || !data.owner.name.trim()) {
    errors.push(`${rel}: owner.name is required`);
  }
  if (!Array.isArray(data.plugins) || !data.plugins.length) {
    errors.push(`${rel}: plugins must be a non-empty array`);
    return errors;
  }

  const rootReal = realpathSync(root);
  const listed = new Map();
  for (const [i, entry] of data.plugins.entries()) {
    const label = `${rel} plugins[${i}]`;
    if (!isRecord(entry)) { errors.push(`${label}: must be an object`); continue; }
    if (typeof entry.name !== 'string' || !entry.name.trim()) { errors.push(`${label}: name is required`); continue; }
    if (listed.has(entry.name)) errors.push(`${label}: duplicate plugin name "${entry.name}"`);
    if (typeof entry.source !== 'string' || !entry.source.startsWith('./')) {
      errors.push(`${label}: source must start with "./"`);
      continue;
    }
    const dir = resolve(root, entry.source);
    if (!insideRoot(rootReal, dir) || !statSync(dir, { throwIfNoEntry: false })?.isDirectory()) {
      errors.push(`${label}: source directory "${entry.source}" does not exist`);
      continue;
    }
    const manifestRel = posix.join(entry.source, '.claude-plugin/plugin.json');
    const manifest = readJsonFile(join(dir, '.claude-plugin/plugin.json'), manifestRel, errors);
    if (!manifest || !isRecord(manifest)) continue;
    if (manifest.name !== entry.name) errors.push(`${manifestRel}: name "${manifest.name}" differs from marketplace entry "${entry.name}"`);
    if (typeof manifest.version !== 'string' || !SEMVER.test(manifest.version)) errors.push(`${manifestRel}: version must be semver`);
    else if (expectedVersion && manifest.version !== expectedVersion) {
      errors.push(`${manifestRel}: version "${manifest.version}" differs from expected "${expectedVersion}"`);
    }
    if (typeof manifest.description !== 'string' || !manifest.description.trim()) errors.push(`${manifestRel}: description is required`);
    if (typeof manifest.license !== 'string' || !manifest.license.trim()) errors.push(`${manifestRel}: license is required`);
    listed.set(entry.name, { dir, manifest, manifestRel });
  }

  for (const { manifest, manifestRel } of listed.values()) {
    if (manifest.dependencies === undefined) continue;
    if (!Array.isArray(manifest.dependencies)) {
      errors.push(`${manifestRel}: dependencies must be an array`);
      continue;
    }
    for (const dep of manifest.dependencies) {
      const depName = typeof dep === 'string' ? dep : isRecord(dep) && typeof dep.name === 'string' ? dep.name : null;
      const external = isRecord(dep) && typeof dep.marketplace === 'string' && dep.marketplace !== data.name;
      if (!depName) errors.push(`${manifestRel}: invalid dependency entry ${JSON.stringify(dep)}`);
      else if (!external && !listed.has(depName)) {
        errors.push(`${manifestRel}: dependency "${depName}" is not listed in ${rel}`);
      }
    }
  }
  return errors;
}

// Every skill is a real folder: Codex skips symlinks when it copies a plugin into its cache.
export function validateSkillDirs(root) {
  const errors = [];
  const skillsDir = join(root, 'skills');
  let entries;
  try {
    entries = readdirSync(skillsDir, { withFileTypes: true });
  } catch (e) {
    if (e && e.code === 'ENOENT') return ['skills/: directory missing'];
    throw e;
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    if (!entry.isDirectory()) {
      errors.push(`skills/${entry.name}: must be a real directory, not a symlink or file`);
      continue;
    }
    if (!statSync(join(skillsDir, entry.name, 'SKILL.md'), { throwIfNoEntry: false })?.isFile()) {
      errors.push(`skills/${entry.name}: lacks SKILL.md`);
    }
  }
  return errors;
}

function runHostCliValidators(root) {
  const errors = [];
  const claudeBin = executable('claude');
  if (claudeBin) {
    // Strict, but for the root CLAUDE.md: the contributor file sits beside the root plugin by design.
    const r = spawnSync(claudeBin, ['plugin', 'validate', '.', '--json'], { cwd: root, encoding: 'utf8', timeout: 30_000, killSignal: 'SIGKILL', windowsHide: true });
    let report = null;
    try { report = JSON.parse(r.stdout); } catch { /* handled below */ }
    if (!isRecord(report) || !Array.isArray(report.contents)) {
      errors.push(`claude plugin validate . failed:\n${(r.stdout + r.stderr).trim()}`);
    } else {
      for (const part of [report.manifest, ...report.contents].filter(isRecord)) {
        const file = typeof part.file === 'string' ? part.file.replace(`${root}${sep}`, '') : '?';
        for (const e of part.errors ?? []) errors.push(`claude plugin validate .: error in ${file}: ${e.message}`);
        for (const w of part.warnings ?? []) {
          if (file === 'CLAUDE.md' && w.path === 'root') continue;
          errors.push(`claude plugin validate .: warning in ${file}: ${w.message}`);
        }
      }
    }
  }

  const agyBin = executable('agy');
  if (agyBin) {
    const r = spawnSync(agyBin, ['plugin', 'validate', '.', '--json'], { cwd: root, encoding: 'utf8', timeout: 30_000, killSignal: 'SIGKILL', windowsHide: true });
    let report = null;
    try { report = JSON.parse(r.stdout); } catch { /* handled below */ }
    if (!report || !Array.isArray(report.findings)) {
      if (r.status !== 0) errors.push(`agy plugin validate . failed:\n${(r.stdout + r.stderr).trim()}`);
    } else {
      for (const f of report.findings) {
        // Repo-root contributor AGENTS.md / CLAUDE.md lives alongside root plugin.json by design.
        if (f.severity === 'warning' && (f.file === 'AGENTS.md' || f.file === 'CLAUDE.md')) continue;
        if (f.severity === 'error' || f.severity === 'warning') {
          errors.push(`agy plugin validate .: ${f.severity} in ${f.file}: ${f.message}`);
        }
      }
    }
  }
  return errors;
}

export function validateRepoManifests(root = ROOT, { runCli = true } = {}) {
  const errors = [];
  const rpManifest = readJsonFile(join(root, '.release-please-manifest.json'), '.release-please-manifest.json', errors);
  const pkg = readJsonFile(join(root, 'package.json'), 'package.json', errors);
  const rootPlugin = readJsonFile(join(root, 'plugin.json'), 'plugin.json', errors);
  const claudeMarket = readJsonFile(join(root, '.claude-plugin/marketplace.json'), '.claude-plugin/marketplace.json', errors);
  const codexMarket = readJsonFile(join(root, '.agents/plugins/marketplace.json'), '.agents/plugins/marketplace.json', errors);
  const copilotMarket = readJsonFile(join(root, '.github/plugin/marketplace.json'), '.github/plugin/marketplace.json', errors);
  const codexPlugin = readJsonFile(join(root, '.codex-plugin/plugin.json'), '.codex-plugin/plugin.json', errors);

  const expectedVersion = isRecord(rpManifest) && typeof rpManifest['.'] === 'string' ? rpManifest['.'] : null;
  if (!expectedVersion || !SEMVER.test(expectedVersion)) {
    errors.push('.release-please-manifest.json: "." must be a semver string');
  }
  if (isRecord(pkg)) {
    if (pkg.name !== '@cedarloom/skills') errors.push('package.json: name must be "@cedarloom/skills"');
    if (expectedVersion && pkg.version !== expectedVersion) {
      errors.push(`package.json: version "${pkg.version}" differs from .release-please-manifest.json "${expectedVersion}"`);
    }
  }
  if (rootPlugin) {
    errors.push(...validateAgentPluginManifest(rootPlugin, 'plugin.json'));
    if (isRecord(rootPlugin) && rootPlugin.name !== PLUGIN_NAME) {
      errors.push(`plugin.json: name must be "${PLUGIN_NAME}"`);
    }
    if (expectedVersion && isRecord(rootPlugin) && rootPlugin.version !== expectedVersion) {
      errors.push(`plugin.json: version "${rootPlugin.version}" differs from .release-please-manifest.json "${expectedVersion}"`);
    }
  }
  if (isRecord(codexPlugin)) {
    if (codexPlugin.name !== PLUGIN_NAME) errors.push(`.codex-plugin/plugin.json: name must be "${PLUGIN_NAME}"`);
    if (expectedVersion && codexPlugin.version !== expectedVersion) {
      errors.push(`.codex-plugin/plugin.json: version "${codexPlugin.version}" differs from .release-please-manifest.json "${expectedVersion}"`);
    }
    if (codexPlugin.skills !== './skills/') errors.push('.codex-plugin/plugin.json: skills must be "./skills/"');
  }
  if (claudeMarket) errors.push(...validateClaudeMarketplace(claudeMarket, root, expectedVersion));
  if (codexMarket) errors.push(...validateCodexMarketplace(codexMarket, root));
  if (copilotMarket) errors.push(...validateCopilotMarketplace(copilotMarket, root, expectedVersion));
  for (const [market, rel] of [
    [claudeMarket, '.claude-plugin/marketplace.json'],
    [codexMarket, '.agents/plugins/marketplace.json'],
    [copilotMarket, '.github/plugin/marketplace.json'],
  ]) {
    if (isRecord(market) && Array.isArray(market.plugins)) {
      const names = market.plugins.map((p) => (isRecord(p) ? p.name : undefined));
      if (names.length !== 1 || names[0] !== PLUGIN_NAME) {
        errors.push(`${rel}: plugins must list only "${PLUGIN_NAME}"`);
      }
    }
  }
  errors.push(...validateSkillDirs(root));
  if (runCli) errors.push(...runHostCliValidators(root));
  return errors;
}

if (isMain(import.meta.url)) {
  const errors = validateRepoManifests(ROOT);
  for (const e of errors) console.log(`::error::${e}`);
  console.log(`manifests validated, ${errors.length} errors`);
  process.exit(errors.length ? 1 : 0);
}
