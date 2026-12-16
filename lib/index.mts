// Root entry point for @cedarloom/skills: package path resolution and shared helpers.
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export { detectCedarLoom, findCedarLoom, hasFeature } from './detect.mts';
export type { CedarLoomCapabilities, CedarLoomProviders, DetectOptions } from './detect.mts';
export { GIT, NO_FSMONITOR, executable, gitArgs, gitAtOrAbove, gitEnv, gitOptions, isIgnored, repoFiles, trackedAt } from './git.mts';
export type { GitOptions } from './git.mts';
export { help } from './help.mts';

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const REL_FILE = /^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/;

// Resolves identically from lib/index.mts (development) and dist/index.mjs (packed package).
export const packageRoot: string = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const skillsDir: string = join(packageRoot, 'skills');

export function skillPath(skill: string): string {
  if (!SLUG.test(skill)) throw new Error(`Invalid skill name: ${skill}`);
  return join(skillsDir, skill);
}

export function referencePath(skill: string, file: string): string {
  if (!SLUG.test(skill)) throw new Error(`Invalid skill name: ${skill}`);
  if (!REL_FILE.test(file) || file.split('/').includes('..')) throw new Error(`Invalid reference path: ${file}`);
  return join(skillsDir, skill, 'references', file);
}

export const riskClassesReferencePath: string = referencePath('spec', 'risk-classes.md');
