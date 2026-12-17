// npm prepack script for @cedarloom/skills: compiles lib/*.mts to dist/*.mjs + *.d.mts.
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from './main.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

export function buildDist(root = ROOT) {
  rmSync(join(root, 'dist'), { recursive: true, force: true });
  const tsc = join(root, 'node_modules/typescript/bin/tsc');
  const result = spawnSync(process.execPath, [tsc, '-p', join(root, 'tsconfig.build.json')], {
    cwd: root,
    stdio: 'inherit',
    windowsHide: true,
    timeout: 300_000,
    killSignal: 'SIGKILL',
  });
  if (result.status !== 0) {
    throw new Error(`tsc build failed with exit ${result.status ?? result.signal}${result.error ? `: ${result.error.message}` : ''}`);
  }
}

if (isMain(import.meta.url)) {
  if (process.argv[2] !== 'prepack') {
    console.error('Usage: node .github/scripts/pack.mjs prepack');
    process.exit(2);
  }
  buildDist(ROOT);
}
