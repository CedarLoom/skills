# @cedarloom/skills

[![Sponsor](https://img.shields.io/badge/Sponsor-eikelandin-db61a2?logo=githubsponsors&logoColor=white)](https://github.com/sponsors/eikelandin)

Portable agent skills for Claude Code, Codex, Antigravity, GitHub Copilot CLI, and OpenCode.

Every skill runs standalone with Node.js built-ins and zero external runtime dependencies. When the `cedarloom` CLI is installed on `PATH`, skills detect its active capabilities and unlock optional CedarLoom integrations.

## Install

- **Claude Code:** `/plugin install cedarloom-skills --marketplace CedarLoom/skills`
- **Codex:** `codex plugin marketplace add CedarLoom/skills@stable && codex plugin add cedarloom-skills@cedarloom-skills`
- **Antigravity:** `agy plugin install https://github.com/CedarLoom/skills/tree/stable`
- **OpenCode / Node.js:** `npm install @cedarloom/skills`

## Packaging

- **Root package (`@cedarloom/skills`):** Ships compiled ESM helpers (`dist/`), dereferenced `skills/`, and the portable Agent Plugins 1.0 manifest (`plugin.json`).
- **Claude Code:** `.claude-plugin/marketplace.json` provides the `cedarloom-skills` dependency-only bundle (`plugins/cedarloom-skills/`) and individual per-skill plugins (`plugins/cedarloom-<skill>/`).
- **Codex:** `.agents/plugins/marketplace.json` catalogs the bundle and individual per-skill plugins.
- **GitHub Copilot CLI:** `.github/plugin/marketplace.json` catalogs the bundle and individual per-skill plugins.
- **Antigravity:** Installs from the root `plugin.json` or any individual plugin subfolder.
- **OpenCode:** Consumes `@cedarloom/skills` via npm package exports.

## Shared helpers

`@cedarloom/skills` exports Node.js helpers built from strict TypeScript sources in `lib/`:

- `lib/git.mts`: safe git invocation (absolute binary lookup, `core.fsmonitor=false`, `GIT_*` hook variable hygiene, `trackedAt`, `repoFiles`, `isIgnored`).
- `lib/help.mts`: standard `--help` usage output from a script's leading comment block.
- `lib/detect.mts`: fast `cedarloom` autodetection via `PATH` lookup and `cedarloom capabilities --json` with a short timeout and standalone `null` fallback.

## Requirements

- Node.js `>=22.18.0 <23` or `>=24.3.0` (native TypeScript type stripping).

## Development

```sh
npm ci --ignore-scripts
node .github/scripts/check.mjs
node --test test/*.test.mjs
npm pack --dry-run
```

## Acknowledgements

- [Agent Skills specification](https://agentskills.io/specification): its open skill directory and front matter specification is the format for skills in this repository.

Full list: [Acknowledgements on the CedarLoom site](https://cedarloom.github.io/#acknowledgements).

## License

MIT. See [LICENSE](LICENSE).
