// Verifies that lib/ and plugins/ runtime TypeScript/JavaScript files import only Node.js built-ins
// (`node:*`) and relative modules within lib/ or their own plugin folder (zero external runtime deps).
// Usage: node .github/scripts/imports-check.mjs
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from './main.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const CODE = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const STATIC = /(?:^|;)[ \t]*(?:import|export)\b[^'";]*\bfrom\s*(['"])([^'"\n]+)\1/gmd;
const DYNAMIC = /\b(?:import\s*(?:\(\s*)?|require\(\s*)(['"])([^'"\n]+)\1/gd;
const REQUIRER = /(?<![\w$.])([\w$]+)\s*=\s*(?:[\w$]+\.)?createRequire\b/g;
const CREATE = /\bcreateRequire\s*\(/g;
const LOAD = /\s*\(\s*(['"])([^'"\n]+)\1/dy;
const LITERALS = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\[\s\S]|[^`\\])*`/g;

function argumentRanges(code, open) {
  const ranges = [];
  let depth = 0;
  let start = open + 1;
  for (let i = open; i < code.length; i++) {
    if ('([{'.includes(code[i])) depth++;
    else if (')]}'.includes(code[i]) && --depth === 0) return [...ranges, [start, i]];
    else if (code[i] === ',' && depth === 1) {
      ranges.push([start, i]);
      start = i + 1;
    }
  }
  return ranges;
}

function blanked(text) {
  return text.replace(LITERALS, (token) => (
    /^['"`]/.test(token) ? token[0] + token.slice(1, -1).replace(/[^\n]/g, '_') + token.at(-1) : token.replace(/[^\n]/g, ' ')
  ));
}

export function extractSpecifiers(text) {
  const code = blanked(text);
  const requirers = [...code.matchAll(REQUIRER)].map(([, name]) => name.replaceAll('$', '\\$'));
  const loads = requirers.length
    ? [...code.matchAll(new RegExp(`(?<![\\w$.])(?:${requirers.join('|')})\\s*\\(\\s*(['"])([^'"\\n]+)\\1`, 'gd'))]
    : [];
  const created = [...code.matchAll(CREATE)].flatMap((call) => {
    const close = argumentRanges(code, call.index + call[0].length - 1).at(-1)?.[1];
    if (close === undefined) return [];
    LOAD.lastIndex = close + 1;
    const load = code[close] === ')' && LOAD.exec(code);
    return load ? [load] : [];
  });
  const specs = [];
  for (const { indices } of [...code.matchAll(STATIC), ...code.matchAll(DYNAMIC), ...created, ...loads]) {
    specs.push(text.slice(...indices[2]));
  }
  return specs;
}

// Check one source file (POSIX path relative to repo root) and return error messages.
export function importErrors(relPath, text) {
  const errors = [];
  const inLib = relPath.startsWith('lib/');
  const pluginMatch = /^(plugins\/[^/]+)\//.exec(relPath);
  const pluginDir = pluginMatch ? pluginMatch[1] : null;

  for (const spec of extractSpecifiers(text)) {
    if (spec.startsWith('node:')) continue;
    if (!spec.startsWith('.')) {
      errors.push(`${relPath}: disallowed external import "${spec}" (only node:* built-ins and lib/ or same-plugin relative imports are allowed)`);
      continue;
    }
    const target = posix.normalize(posix.join(posix.dirname(relPath), spec));
    if (target === '..' || target.startsWith('../')) {
      errors.push(`${relPath}: relative import "${spec}" escapes repository root`);
      continue;
    }
    if (inLib) {
      if (!target.startsWith('lib/')) {
        errors.push(`${relPath}: lib/ module imports outside lib/: "${spec}" (${target})`);
      }
      continue;
    }
    if (pluginDir) {
      const samePlugin = target === pluginDir || target.startsWith(`${pluginDir}/`);
      const sharedLib = target.startsWith('lib/');
      if (!samePlugin && !sharedLib) {
        errors.push(`${relPath}: plugin import "${spec}" resolves to "${target}" (must stay in ${pluginDir}/ or lib/)`);
      }
    }
  }
  return errors;
}

function walkCode(root, relDir) {
  let entries;
  try {
    entries = readdirSync(join(root, relDir), { withFileTypes: true });
  } catch (e) {
    if (e && e.code === 'ENOENT') return [];
    throw e;
  }
  const files = [];
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === 'test') continue;
    const rel = `${relDir}/${entry.name}`;
    if (entry.isDirectory()) files.push(...walkCode(root, rel));
    else if (entry.isFile() && CODE.test(entry.name)) files.push(rel);
  }
  return files;
}

export function scanImports(root = ROOT) {
  const files = [...walkCode(root, 'lib'), ...walkCode(root, 'plugins')].sort();
  const errors = files.flatMap((rel) => importErrors(rel, readFileSync(join(root, rel), 'utf8')));
  return { files, errors };
}

if (isMain(import.meta.url)) {
  const { files, errors } = scanImports(ROOT);
  for (const err of errors) console.log(`::error::${err}`);
  console.log(`${files.length} source files checked for imports, ${errors.length} errors`);
  process.exit(errors.length ? 1 : 0);
}
