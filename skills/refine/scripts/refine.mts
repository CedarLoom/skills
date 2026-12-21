// Standalone single-ticket refinement helper: ready-check validator and CedarLoom mode detector.
// Usage: node refine.mts ready-check <file> [--json] [--max-words <n>]
//        node refine.mts mode [--json]
//        node refine.mts --help
// Exit 0 ok, 1 validation failed, 2 usage or input error.
import { closeSync, constants, fstatSync, openSync, readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { detectCedarLoom } from './lib/detect.mts';
import type { CedarLoomCapabilities } from './lib/detect.mts';
import { executable } from './lib/git.mts';
import { help } from './lib/help.mts';
import { BadInput, readyCheck } from './lib/ready-check.mts';

export {
  BadInput,
  DEFAULT_MAX_WORDS,
  RISK_LEVELS,
  VALID_SIZES,
  doneItems,
  extractGoal,
  extractRisk,
  extractSize,
  prose,
  readyCheck,
  uncommented,
  wordCount,
} from './lib/ready-check.mts';
export type { ReadyCheckOptions, ReadyCheckResult, RiskLevel } from './lib/ready-check.mts';

export interface ModeResult {
  readonly mode: 'standalone' | 'cedarloom';
  readonly cedarloom: CedarLoomCapabilities | null;
  readonly trackers: Record<'gh' | 'glab' | 'tea' | 'fj' | 'az' | 'acli', string | null>;
}

// Sanitize a short snippet for error output so untrusted text cannot rewrite a terminal.
const shown = (value: string): string =>
  (value.trim().split('\n')[0] ?? '').replace(/[\p{Cc}\p{Cf}]/gu, '?');

// Detect whether CedarLoom is active and which standalone tracker CLIs are available on PATH.
export function detectMode(options: { readonly pathEnv?: string | undefined; readonly cwd?: string | undefined; readonly env?: NodeJS.ProcessEnv | undefined } = {}): ModeResult {
  const pathEnv = options.pathEnv ?? (options.env !== undefined ? options.env['PATH'] : process.env['PATH']);
  const cedarloom = detectCedarLoom({
    pathEnv,
    ...(options.cwd !== undefined ? { cwd: options.cwd } : {}),
    ...(options.env !== undefined ? { env: options.env } : {}),
  });
  return {
    mode: cedarloom ? 'cedarloom' : 'standalone',
    cedarloom,
    trackers: {
      gh: executable('gh', pathEnv) ?? null,
      glab: executable('glab', pathEnv) ?? null,
      tea: executable('tea', pathEnv) ?? null,
      fj: executable('fj', pathEnv) ?? null,
      az: executable('az', pathEnv) ?? null,
      acli: executable('acli', pathEnv) ?? null,
    },
  };
}

function readRegularFile(path: string): string {
  if (path === '-') {
    return readFileSync(0, 'utf8');
  }
  let fd: number;
  try {
    fd = openSync(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') throw new BadInput(`file not found: ${path}`);
    throw e;
  }
  try {
    if (!fstatSync(fd).isFile()) throw new BadInput(`${path}: not a regular file`);
    return readFileSync(fd, 'utf8');
  } finally {
    closeSync(fd);
  }
}

function runCli(argv: readonly string[]): number {
  const [sub, ...rest] = argv;
  if (!sub) {
    console.error('usage: node refine.mts <ready-check|mode> ... (run with --help for details)');
    return 2;
  }

  if (sub === 'ready-check') {
    const parsed = parseArgs({
      args: [...rest],
      options: {
        json: { type: 'boolean', default: false },
        'max-words': { type: 'string' },
      },
      allowPositionals: true,
    });
    const file = parsed.positionals[0];
    if (!file || parsed.positionals.length > 1) {
      throw new BadInput('usage: node refine.mts ready-check <file> [--json] [--max-words <n>]');
    }
    let maxWords: number | undefined;
    if (parsed.values['max-words'] !== undefined) {
      const raw = parsed.values['max-words'];
      if (!/^[1-9]\d*$/.test(raw)) throw new BadInput(`--max-words must be a positive integer, got ${shown(raw)}`);
      maxWords = Number(raw);
    }
    const body = readRegularFile(file);
    const result = readyCheck(body, { maxWords });
    if (parsed.values.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      for (const line of result.problems) console.error(line);
      for (const line of result.warnings) console.error(`warning: ${line}`);
      if (result.ok) {
        console.log(`ready-check passed (${result.wordCount}/${result.maxWords} words, ${result.doneCount} done items, size ${result.size ?? '?'})`);
      }
    }
    return result.ok ? 0 : 1;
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
      console.log(`mode: ${result.mode}${result.cedarloom ? ` (v${result.cedarloom.version})` : ''}`);
      console.log(`trackers: ${available.length > 0 ? available.join(', ') : 'none'}`);
    }
    return 0;
  }

  throw new BadInput(`unknown subcommand ${shown(sub)}: expected ready-check or mode`);
}

function isMain(): boolean {
  try {
    return realpathSync(process.argv[1] ?? '') === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMain() && !help(import.meta.url, process.argv.slice(2))) {
  try {
    process.exitCode = runCli(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
  }
}
