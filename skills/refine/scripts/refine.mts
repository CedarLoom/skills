// Standalone single-ticket refinement helper: ready-check validator and CedarLoom mode detector.
// Usage: node refine.mts ready-check <file> [--json]
//        node refine.mts mode [--json]
//        node refine.mts --help
// Exit 0 ok, 1 validation failed, 2 usage or input error.
import { parseArgs } from 'node:util';
import { detectMode } from './lib/detect.mts';
import { help, isMain } from './lib/help.mts';
import { BadInput, readyCommand, shown } from './lib/ready-check.mts';

function runCli(argv: readonly string[]): number {
  const [sub, ...rest] = argv;
  if (!sub) {
    console.error('usage: node refine.mts <ready-check|mode> ... (run with --help for details)');
    return 2;
  }

  if (sub === 'ready-check') {
    const parsed = parseArgs({
      args: [...rest],
      options: { json: { type: 'boolean', default: false } },
      allowPositionals: true,
    });
    const file = parsed.positionals[0];
    if (!file || parsed.positionals.length > 1) {
      throw new BadInput('usage: node refine.mts ready-check <file> [--json]');
    }
    return readyCommand(file, parsed.values.json, console.log);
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
      console.log(`mode: ${result.mode}${result.cedarloom ? ` (${result.cedarloom.version === undefined ? 'version unknown' : `v${result.cedarloom.version}`})` : ''}`);
      console.log(`trackers: ${available.length > 0 ? available.join(', ') : 'none'}`);
    }
    return 0;
  }

  throw new BadInput(`unknown subcommand ${shown(sub)}: expected ready-check or mode`);
}

if (isMain(import.meta.url) && !help(import.meta.url, process.argv.slice(2))) {
  try {
    process.exitCode = runCli(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
  }
}
