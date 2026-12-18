# @cedarloom/skills

[![Sponsor](https://img.shields.io/badge/Sponsor-eikelandin-db61a2?logo=githubsponsors&logoColor=white)](https://github.com/sponsors/eikelandin)

Portable agent skills for Claude Code, Codex, Antigravity, Copilot CLI and OpenCode: research, scout, kaizen, refine, spec, shape, backlog, audit and maintain.

Every skill runs standalone with Node.js built-ins and zero external runtime dependencies. When the `cedarloom` CLI is installed on `PATH`, skills detect its active capabilities and unlock optional CedarLoom integrations.

## Install

One plugin, `cedarloom-skills`, carries every skill and the kaizen mishap hook.

- **Claude Code:** `claude plugin marketplace add CedarLoom/skills#stable && claude plugin install cedarloom-skills@cedarloom-skills`
- **Codex:** `codex plugin marketplace add CedarLoom/skills@stable && codex plugin add cedarloom-skills@cedarloom-skills`
- **Antigravity:** `agy plugin install https://github.com/CedarLoom/skills/tree/stable`
- **GitHub Copilot CLI:** `copilot plugin marketplace add CedarLoom/skills && copilot plugin install cedarloom-skills@cedarloom-skills`
- **OpenCode / Node.js:** `npm install @cedarloom/skills`, then add its `skills` folder to `skills` in `opencode.json` ([OpenCode skills](https://opencode.ai/docs/skills)); with CedarLoom, the `cedarloom` plugin registers them.

## Skills

| Skill | What it does |
| --- | --- |
| `research` | Researches a question or items, citing a source and a confidence per claim. |
| `scout` | Reports upstream changes in a repository's tools and dependencies. |
| `kaizen` | Summarizes recent local session history, ranks mishap log causes and proposes improvements for the user to decide. On Claude Code, Codex and Antigravity, a SessionStart hook tells each session how to record mishaps. |
| `refine` | Refines one ticket into a ready spec with Goal, Done when checks, risk class, size S or M, and split blocked-by edges across gh, glab, tea, fj, az, acli or pasted text. |
| `spec` | Settles a task with the user and writes its spec: goal, scope, risk, steps, acceptance. |
| `shape` | Plans and refines one or more goals using composable checklist templates, then renders settled decisions and open questions in one bulk text. |
| `backlog` | Cleans up an issue backlog on evidence across gh, glab, tea, fj, az, acli or pasted exports: verifies issues against code and releases, maps duplicates and dependencies, refines specs and applies approved changes. |
| `audit` | Audits instructions, docs, code or doc drift with file and line evidence; fix applies findings on approval. |
| `maintain` | Runs a full, incremental, targeted, recurring or audit-only optimization and hardening pass over a repository, from dead code and dependencies to tests, security, CI and docs drift, resuming from a coverage ledger. It starts on a clean working tree. |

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
- `lib/detect.mts`: fast `cedarloom` autodetection via `PATH` lookup and `cedarloom capabilities --json` with a short timeout and standalone `null` fallback; output it refuses, such as a newer contract major, prints the reason on stderr.

The root entry also exports `packageRoot` and `skillsDir`, the installed package's folder and its `skills` folder, and `skillPath`, `referencePath` and `riskClassesReferencePath`, which resolve a skill folder or reference file in it. `@cedarloom/skills/skills/*` exposes each skill's files, and `@cedarloom/skills/references/risk-classes.md` is the risk classes reference of `spec`.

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

- [Agent Skills specification](https://agentskills.io/specification): its open skill directory and front matter specification is the format for skills in this repository. Some skills add Claude Code front matter keys (`argument-hint`, `disable-model-invocation`) that the specification does not define and its reference validator rejects.

Full list: [Acknowledgements on the CedarLoom site](https://cedarloom.github.io/#acknowledgements).

## License

MIT. See [LICENSE](LICENSE).
