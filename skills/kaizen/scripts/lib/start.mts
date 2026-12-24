// Starts another CLI the same way on every system, by the cross-spawn package. A program starts directly; a batch file, which is
// what npm installs for a CLI on Windows, runs in cmd.exe with every argument escaped, and an argument that cannot be escaped
// (one with a line break) fails with an error.
import type { spawn, spawnSync, SpawnOptions } from 'node:child_process';
import { createRequire } from 'node:module';

interface Start {
  readonly spawn: typeof spawn;
  readonly spawnSync: typeof spawnSync;
}

// Loaded at the first start, so that a copy without the package still does everything else. The release puts the package beside
// this file (.github/scripts/release-tree.mjs); a source checkout and the npm package have it in node_modules.
export function crossSpawn(): Start {
  let start: Start;
  try {
    start = createRequire(import.meta.url)('cross-spawn') as Start;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'MODULE_NOT_FOUND') throw e;
    throw new Error('this copy of the skills lacks the cross-spawn package and starts no other CLI: update the cedarloom command, install the plugin from the branch stable, or run npm ci in a checkout');
  }
  return {
    spawn: (file: string, args: readonly string[], options: SpawnOptions) => start.spawn(file, args, inPathOnly(options)),
    spawnSync: (file: string, args: readonly string[], options: SpawnOptions) => start.spawnSync(file, args, inPathOnly(options)),
  } as Start;
}

// npm's batch file starts `node` by its name, which cmd.exe would look for in the current folder, a project's, before PATH.
const inPathOnly = (options: SpawnOptions): SpawnOptions => ({ ...options, env: { ...(options.env ?? process.env), NoDefaultCurrentDirectoryInExePath: '1' } });
