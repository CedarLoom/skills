# Packaging and helpers

## Packaging

The repository root is the plugin: each skill is a real folder in `skills/<name>/` (the [Agent Skills](https://agentskills.io/specification) layout), since Codex skips symlinks when it copies a plugin.

- **Root package (`@cedarloom/skills`):** Ships `skills/`, with each skill script compiled to a `.mjs` beside its `.mts` at prepack (`.github/scripts/build.mjs`), so a package under `node_modules` runs in place, and the portable Agent Plugins 1.0 manifest (`plugin.json`).
- **Claude Code:** `.claude-plugin/marketplace.json` lists the root plugin (`.claude-plugin/plugin.json`, hooks in `hooks/claude-code.json`).
- **Codex:** `.agents/plugins/marketplace.json` lists the root plugin (`.codex-plugin/plugin.json`, hooks in `hooks/codex.json`).
- **GitHub Copilot CLI:** `.github/plugin/marketplace.json` lists the root plugin.
- **Antigravity:** Installs the root `plugin.json`, with hooks in `hooks.json`.
- **OpenCode:** Reads the `skills` folder of the npm package (`@cedarloom/skills/skills/*`).

## Shared helpers

`lib/` holds strict TypeScript helpers, which each skill's `scripts/lib/` copies byte for byte; the package exports no JavaScript from `lib/`:

- `lib/git.mts`: safe git invocation (absolute binary lookup, `core.fsmonitor=false`, `GIT_*` hook variable hygiene, `trackedAt`, `repoFiles`, `isIgnored`), `executable`, which finds a program in `PATH`, and `openNoFollow`, which refuses a link on every system.
- `lib/start.mts`: starts another CLI by `cross-spawn`, the same way on every system, loaded at the first start ([Releasing](releasing.md#shipped-tree)).
- `lib/help.mts`: standard `--help` usage output from a script's leading comment block.
- `lib/detect.mts`: fast `cedarloom` autodetection via `PATH` lookup and `cedarloom capabilities --json` with a short timeout and standalone `null` fallback; it reads any contract version and checks each field the skills read by itself, so a missing one turns off only what needs it.

`@cedarloom/skills/skills/*` exposes each skill's files, and a consumer resolves a script by that path, the `.mjs` where the package sits under `node_modules` (Node does not strip types there), else the `.mts`.

## Development

```sh
npm ci --ignore-scripts
node .github/scripts/check.mjs
node --test test/*.test.mjs
npm pack --dry-run
npm ci --ignore-scripts --prefix .github/tools
node --test .github/scripts/release-tree.test.mjs
```
