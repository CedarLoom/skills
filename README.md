# @cedarloom/skills

[![Sponsor](https://img.shields.io/badge/Sponsor-eikelandin-db61a2?logo=githubsponsors&logoColor=white)](https://github.com/sponsors/eikelandin)

Portable agent skills for Claude Code, Codex, Antigravity, GitHub Copilot CLI, and OpenCode.

Every skill runs standalone with Node.js built-ins and zero external runtime dependencies. When the `cedarloom` CLI is installed on `PATH`, skills detect its active capabilities and unlock optional CedarLoom integrations.

## Install

One plugin, `cedarloom-skills`, carries every skill and the kaizen mishap hook.

- **Claude Code:** `claude plugin marketplace add CedarLoom/skills#stable && claude plugin install cedarloom-skills@cedarloom-skills`
- **Codex:** `codex plugin marketplace add CedarLoom/skills@stable && codex plugin add cedarloom-skills@cedarloom-skills`
- **Antigravity:** `agy plugin install https://github.com/CedarLoom/skills/tree/stable`
- **GitHub Copilot CLI:** `copilot plugin marketplace add CedarLoom/skills && copilot plugin install cedarloom-skills@cedarloom-skills`
- **OpenCode / Node.js:** `npm install @cedarloom/skills`, then add its `skills` folder to `skills` in `opencode.json` ([OpenCode skills](https://opencode.ai/docs/skills)); with CedarLoom, the `cedarloom` plugin registers them.

## Use

Claude Code and Codex list a plugin's skills under the plugin's name. Claude Code also takes the short name wherever no other skill has it; Codex takes only the listed form.

| Host | Type | Listed as |
| --- | --- | --- |
| Claude Code | `/refine` or `/cedarloom-skills:refine` | `/cedarloom-skills:refine` |
| Codex | `$cedarloom-skills:refine` | `$cedarloom-skills:refine` |
| Antigravity | `/refine` | `/refine` |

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

- [Agent Skills specification](https://agentskills.io/specification): its open skill directory and front matter specification is the format for skills in this repository. Some skills add Claude Code front matter keys (`argument-hint`, `disable-model-invocation`, `disallowed-tools`) that the specification does not define and its reference validator rejects.

Full list: [Acknowledgements on the CedarLoom site](https://cedarloom.github.io/#acknowledgements).

## License

MIT. See [LICENSE](LICENSE).
