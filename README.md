# @cedarloom/skills

[![Sponsor](https://img.shields.io/badge/Sponsor-eikelandin-db61a2?logo=githubsponsors&logoColor=white)](https://github.com/sponsors/eikelandin)

Portable agent skills for Claude Code, Codex, Antigravity, Copilot CLI and OpenCode: research, scout, kaizen, refine, spec, shape, backlog, audit, maintain, restructure, revive, second-opinion and catch-up.

## Install

One plugin, `cedarloom-skills`, carries every skill and the kaizen mishap hook. It needs Node.js `>=22.18.0 <23` or `>=24.3.0`.

**Windows:** the scripts and the hook work and are tested there, but cannot yet start a CLI that comes as a `.cmd` file, such as `az` or an npm-installed `cedarloom`; they say so when they meet one.

- **Claude Code:** `claude plugin marketplace add CedarLoom/skills#stable && claude plugin install cedarloom-skills@cedarloom-skills`
- **Codex:** `codex plugin marketplace add CedarLoom/skills@stable && codex plugin add cedarloom-skills@cedarloom-skills`
- **Antigravity:** `agy plugin install https://github.com/CedarLoom/skills/tree/stable`
- **GitHub Copilot CLI:** `copilot plugin marketplace add CedarLoom/skills && copilot plugin install cedarloom-skills@cedarloom-skills`
- **OpenCode:** `npm install @cedarloom/skills`, then add its `skills` folder to `skills` in `opencode.json` ([OpenCode skills](https://opencode.ai/docs/skills)); with CedarLoom, the `cedarloom` plugin registers them.

## Quick start

Ask for a skill's work by its command: `/refine` in Claude Code and Antigravity, `$cedarloom-skills:refine` in Codex. Except in Antigravity, no skill starts by itself from plain words: each waits for its command or a CedarLoom flow step ([who starts a skill](docs/skills.md#who-starts-a-skill)).

## Docs

- [Skills](docs/skills.md): every skill, how each host lists it, and the skill format.
- [Packaging and helpers](docs/packaging.md): the plugin layout per host, the shared helpers, and development commands.

## License

MIT. See [LICENSE](LICENSE).
