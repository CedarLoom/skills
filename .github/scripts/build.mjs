// npm prepack script for @cedarloom/skills: compiles each skill's scripts/*.mts to a .mjs beside it, which the package ships, so a
// package under node_modules runs in place (Node does not strip types there). The compiled files stay out of git (.gitignore).
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const result = spawnSync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc'), '-p', join(root, 'tsconfig.build.json')], {
  cwd: root,
  stdio: 'inherit',
  windowsHide: true,
  timeout: 300_000,
  killSignal: 'SIGKILL',
});
if (result.status !== 0) {
  console.error(`tsc build failed with exit ${result.status ?? result.signal}${result.error ? `: ${result.error.message}` : ''}`);
  process.exit(1);
}
