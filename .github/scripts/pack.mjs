// npm prepack script for @cedarloom/skills: compiles lib/*.mts to dist/*.mjs + *.d.mts.
import { spawnSync } from 'node:child_process';
import { realpathSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

function isMain(url) {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(url));
  } catch {
    return false;
  }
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
  if (process.argv[2] !== 'prepack') {
    console.error('Usage: node .github/scripts/pack.mjs prepack');
    process.exit(2);
  }
  buildDist(ROOT);
}
