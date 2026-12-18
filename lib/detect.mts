// Autodetects an active CedarLoom CLI installation on PATH without network or model calls.
// Checks PATH first (<1 ms), then runs `cedarloom capabilities --json` with a short timeout.
// Returns parsed capabilities when available, or null for standalone operation.
import { spawnSync } from 'node:child_process';
import { executable } from './git.mts';

export interface CedarLoomProviders {
  readonly issues?: string;
  readonly [key: string]: unknown;
}

export interface CedarLoomCapabilities {
  readonly version: string;
  /** The names of the feature switches that are on. */
  readonly features: readonly string[];
  readonly providers: CedarLoomProviders;
  readonly skills?: readonly string[];
  readonly [key: string]: unknown;
}

export interface DetectOptions {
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

function parseCapabilities(stdout: string): CedarLoomCapabilities | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  const version = parsed['version'];
  if (typeof version !== 'string' || version.trim() === '') return null;
  const rawFeatures = parsed['features'];
  if (rawFeatures !== undefined && !isSwitches(rawFeatures)) return null;
  const rawProviders = parsed['providers'];
  if (rawProviders !== undefined && !isRecord(rawProviders)) return null;
  const rawSkills = parsed['skills'];
  if (rawSkills !== undefined && !isStringArray(rawSkills)) return null;

  const base: Record<string, unknown> = { ...parsed };
  base['version'] = version;
  // The CLI prints each feature switch with its value; the capabilities name the ones that are on.
  base['features'] = Object.entries(rawFeatures ?? {}).flatMap(([name, on]) => (on ? [name] : []));
  base['providers'] = rawProviders ?? {};
  if (rawSkills !== undefined) base['skills'] = rawSkills;
  return base as CedarLoomCapabilities;
}

// Locate the `cedarloom` executable in absolute directories of PATH.
export function findCedarLoom(pathEnv: string | undefined = process.env['PATH']): string | undefined {
  return executable('cedarloom', pathEnv);
}

// Detect CedarLoom capabilities via `cedarloom capabilities --json`.
// Returns null if `cedarloom` is missing from PATH, exits non-zero, times out, or emits invalid JSON.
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
  return parseCapabilities(result.stdout);
}

// Whether detected capabilities report a given feature name.
export function hasFeature(capabilities: CedarLoomCapabilities | null, feature: string): boolean {
  return Boolean(capabilities?.features.includes(feature));
}
