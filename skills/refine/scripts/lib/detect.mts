// Autodetects an active CedarLoom CLI installation on PATH without network or model calls.
// Checks PATH first (<1 ms), then runs `cedarloom capabilities --json` with a short timeout.
// Returns parsed capabilities when available, or null for standalone operation.
import { spawnSync } from 'node:child_process';
import { executable } from './git.mts';

interface CedarLoomProviders {
  readonly issues?: string;
  readonly [key: string]: unknown;
}

interface CedarLoomCapabilities {
  readonly version: string;
  /** The names of the feature switches that are on. */
  readonly features: readonly string[];
  readonly providers: CedarLoomProviders;
  readonly skills?: readonly string[];
  readonly [key: string]: unknown;
}

interface DetectOptions {
  readonly pathEnv?: string | undefined;
  readonly cwd?: string | undefined;
  readonly timeoutMs?: number | undefined;
  readonly env?: NodeJS.ProcessEnv | undefined;
}

const DEFAULT_TIMEOUT_MS = 2_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSwitches(value: unknown): value is Record<string, boolean> {
  return isRecord(value) && Object.values(value).every((on) => typeof on === 'boolean');
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

// The major of the CLI's JSON contract (`contract` in `cedarloom capabilities --json`) these skills read. test/detect.test.mjs
// fails when the pinned @cedarloom/cli prints another major, so a CLI release that moves the contract is checked here first.
export const CONTRACT_MAJOR = 7;

type Parsed = { readonly capabilities: CedarLoomCapabilities } | { readonly refused: string };

function parseCapabilities(stdout: string): Parsed {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    return { refused: 'not JSON' };
  }
  if (!isRecord(parsed)) return { refused: 'not a JSON object' };
  const contract = parsed['contract'];
  if (contract !== undefined) {
    const major = isRecord(contract) ? contract['major'] : undefined;
    if (typeof major !== 'number' || !Number.isInteger(major)) return { refused: 'contract has no whole major' };
    if (major !== CONTRACT_MAJOR) return { refused: `contract major ${major} is not ${CONTRACT_MAJOR}, the one these skills read` };
  }
  const version = parsed['version'];
  if (typeof version !== 'string' || version.trim() === '') return { refused: 'version is missing or empty' };
  const rawFeatures = parsed['features'];
  if (rawFeatures !== undefined && !isSwitches(rawFeatures)) return { refused: 'features is not an object of booleans' };
  const rawProviders = parsed['providers'];
  if (rawProviders !== undefined && !isRecord(rawProviders)) return { refused: 'providers is not an object' };
  const rawSkills = parsed['skills'];
  if (rawSkills !== undefined && !isStringArray(rawSkills)) return { refused: 'skills is not a list of strings' };

  const base: Record<string, unknown> = { ...parsed };
  base['version'] = version;
  // The CLI prints each feature switch with its value; the capabilities name the ones that are on.
  base['features'] = Object.entries(rawFeatures ?? {}).flatMap(([name, on]) => (on ? [name] : []));
  base['providers'] = rawProviders ?? {};
  if (rawSkills !== undefined) base['skills'] = rawSkills;
  return { capabilities: base as CedarLoomCapabilities };
}

const TRACKER_CLIS = ['gh', 'glab', 'tea', 'fj', 'az', 'acli'] as const;

interface ModeResult {
  readonly mode: 'standalone' | 'cedarloom';
  readonly cedarloom: CedarLoomCapabilities | null;
  readonly trackers: Record<(typeof TRACKER_CLIS)[number], string | null>;
}

// Whether CedarLoom is active and which standalone tracker CLIs are on PATH.
export function detectMode(options: DetectOptions = {}): ModeResult {
  const pathEnv = options.pathEnv ?? (options.env !== undefined ? (options.env['PATH'] ?? '') : process.env['PATH']);
  const cedarloom = detectCedarLoom({ ...options, pathEnv });
  return {
    mode: cedarloom ? 'cedarloom' : 'standalone',
    cedarloom,
    trackers: Object.fromEntries(TRACKER_CLIS.map((name) => [name, executable(name, pathEnv) ?? null])) as ModeResult['trackers'],
  };
}

// Locate the `cedarloom` executable in absolute directories of PATH.
export function findCedarLoom(pathEnv: string | undefined = process.env['PATH']): string | undefined {
  return executable('cedarloom', pathEnv);
}

// Detect CedarLoom capabilities via `cedarloom capabilities --json`.
// Returns null if `cedarloom` is missing from PATH, exits non-zero or times out, and also for output it refuses, after one
// line on stderr that names the reason.
export function detectCedarLoom(options: DetectOptions = {}): CedarLoomCapabilities | null {
  const pathEnv = options.pathEnv ?? (options.env !== undefined ? options.env['PATH'] : process.env['PATH']);
  const bin = findCedarLoom(pathEnv);
  if (!bin) return null;

  const env = options.env ?? process.env;
  const timeout = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const result = spawnSync(bin, ['capabilities', '--json'], {
    ...(options.cwd !== undefined ? { cwd: options.cwd } : {}),
    env,
    encoding: 'utf8',
    timeout,
    killSignal: 'SIGKILL',
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'ignore'],
  });

  if (result.error || result.status !== 0 || typeof result.stdout !== 'string') return null;
  const parsed = parseCapabilities(result.stdout);
  if ('refused' in parsed) {
    process.stderr.write(`cedarloom capabilities --json: output refused (${parsed.refused}), running without CedarLoom\n`);
    return null;
  }
  return parsed.capabilities;
}

// Whether detected capabilities report a given feature name.
export function hasFeature(capabilities: CedarLoomCapabilities | null, feature: string): boolean {
  return Boolean(capabilities?.features.includes(feature));
}
