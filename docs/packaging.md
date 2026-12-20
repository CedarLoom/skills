# Packaging and helpers

## Packaging

The repository root is the plugin: each skill is a real folder in `skills/<name>/` (the [Agent Skills](https://agentskills.io/specification) layout), since Codex skips symlinks when it copies a plugin.

- **Root package (`@cedarloom/skills`):** Ships compiled ESM helpers (`dist/`), `skills/`, and the portable Agent Plugins 1.0 manifest (`plugin.json`).
- **Claude Code:** `.claude-plugin/marketplace.json` lists the root plugin (`.claude-plugin/plugin.json`, hooks in `hooks/claude-code.json`).
- **Codex:** `.agents/plugins/marketplace.json` lists the root plugin (`.codex-plugin/plugin.json`, hooks in `hooks/codex.json`).
- **GitHub Copilot CLI:** `.github/plugin/marketplace.json` lists the root plugin.
- **Antigravity:** Installs the root `plugin.json`, with hooks in `hooks.json`.
- **OpenCode:** Consumes `@cedarloom/skills` via npm package exports.

## Shared helpers

`@cedarloom/skills` exports Node.js helpers built from strict TypeScript sources in `lib/`:

- `lib/git.mts`: safe git invocation (absolute binary lookup, `core.fsmonitor=false`, `GIT_*` hook variable hygiene, `trackedAt`, `repoFiles`, `isIgnored`).
- `lib/help.mts`: standard `--help` usage output from a script's leading comment block.
- `lib/detect.mts`: fast `cedarloom` autodetection via `PATH` lookup and `cedarloom capabilities --json` with a short timeout and standalone `null` fallback; output it refuses, such as another contract major than `CONTRACT_MAJOR`, prints the reason on stderr.

The root entry also exports `packageRoot` and `skillsDir`, the installed package's folder and its `skills` folder, and `skillPath`, `referencePath` and `riskClassesReferencePath`, which resolve a skill folder or reference file in it. `@cedarloom/skills/skills/*` exposes each skill's files, and `@cedarloom/skills/references/risk-classes.md` is the risk classes reference of `spec`.

## Development

```sh
npm ci --ignore-scripts
node .github/scripts/check.mjs
node --test test/*.test.mjs
npm pack --dry-run
```
