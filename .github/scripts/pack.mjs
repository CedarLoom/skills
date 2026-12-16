// npm prepack / postpack script for @cedarloom/skills:
// - prepack: compiles lib/*.mts to dist/*.mjs + *.d.mts and dereferences skills/ symlinks into real directories.
// - postpack: restores the original relative symlinks under skills/ and removes the temporary backup manifest.
import { spawnSync } from 'node:child_process';
import { cpSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const BACKUP_FILE = '.pack-symlinks.json';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

function isMain(url) {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(url));
  } catch {
    return false;
  }
}

export function dereferenceSkills(root = ROOT) {
  const skillsDir = join(root, 'skills');
  const backupPath = join(root, BACKUP_FILE);
  let entries;
  try {
    entries = readdirSync(skillsDir, { withFileTypes: true });
  } catch (e) {
    if (e && e.code === 'ENOENT') return {};
    throw e;
  }

  const rootReal = realpathSync(root);
  const symlinks = entries.filter((entry) => entry.isSymbolicLink());
  if (!symlinks.length) return {};

  const record = {};
  const replaced = [];
  try {
    for (const entry of symlinks) {
      const entryPath = join(skillsDir, entry.name);
      const linkTarget = readlinkSync(entryPath);
      const resolvedTarget = realpathSync(entryPath);
      if (resolvedTarget !== rootReal && !resolvedTarget.startsWith(rootReal + sep)) {
        throw new Error(`skills/${entry.name} points outside repository root: ${linkTarget}`);
      }
      record[entry.name] = linkTarget;
      writeFileSync(backupPath, `${JSON.stringify(record, null, 2)}\n`);
      unlinkSync(entryPath);
      cpSync(resolvedTarget, entryPath, { recursive: true, dereference: true });
      replaced.push([entry.name, linkTarget]);
    }
  } catch (error) {
    for (const [name, target] of replaced.reverse()) {
      const entryPath = join(skillsDir, name);
      rmSync(entryPath, { recursive: true, force: true });
      symlinkSync(target, entryPath);
    }
    rmSync(backupPath, { force: true });
    throw error;
  }
  return record;
}

export function restoreSkills(root = ROOT) {
  const skillsDir = join(root, 'skills');
  const backupPath = join(root, BACKUP_FILE);
  let raw;
  try {
    raw = readFileSync(backupPath, 'utf8');
  } catch (e) {
    if (e && e.code === 'ENOENT') return {};
    throw e;
  }

  const record = JSON.parse(raw);
  for (const [name, target] of Object.entries(record)) {
    const entryPath = join(skillsDir, name);
    rmSync(entryPath, { recursive: true, force: true });
    symlinkSync(target, entryPath);
  }
  rmSync(backupPath, { force: true });
  return record;
}

export function buildDist(root = ROOT) {
  rmSync(join(root, 'dist'), { recursive: true, force: true });
  const tsc = join(root, 'node_modules/typescript/bin/tsc');
  const result = spawnSync(process.execPath, [tsc, '-p', join(root, 'tsconfig.build.json')], {
    cwd: root,
    stdio: 'inherit',
    windowsHide: true,
  });
  if (result.status !== 0) {
    throw new Error(`tsc build failed with exit ${result.status ?? result.signal}`);
  }
}

if (isMain(import.meta.url)) {
  const mode = process.argv[2];
  if (mode === 'prepack') {
    buildDist(ROOT);
    dereferenceSkills(ROOT);
  } else if (mode === 'postpack') {
    restoreSkills(ROOT);
  } else {
    console.error('Usage: node .github/scripts/pack.mjs <prepack|postpack>');
    process.exit(2);
  }
}
