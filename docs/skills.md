# Skills

Every skill runs standalone with Node.js alone; only starting another CLI needs the package that a release bundles ([Releasing](releasing.md#which-copy-has-the-package)). When the `cedarloom` CLI is installed on `PATH`, skills detect its active capabilities and unlock optional CedarLoom integrations.

| Skill | What it does |
| --- | --- |
| `research` | Researches a question or items, citing a source and a confidence per claim. |
| `scout` | Reports upstream changes in a repository's tools and dependencies. |
| `kaizen` | Summarizes recent local session history, ranks mishap log causes and proposes improvements for the user to decide. On Claude Code, Codex and Antigravity, a SessionStart hook tells each session how to record mishaps. |
| `refine` | Refines one ticket into a ready spec with Goal, Done when checks, risk class with its label, and size S, M or L across gh, glab, tea, fj, az, acli or pasted text; `refine split` splits an L ticket on request. |
| `spec` | Settles a task with the user and writes its spec: goal, scope, risk, steps, acceptance. |
| `shape` | Plans and refines one or more goals using composable checklist templates, then renders settled decisions and open questions in one bulk text. |
| `backlog` | Cleans up an issue backlog on evidence across gh, glab, tea, fj, az, acli or pasted exports: verifies issues against code and releases, maps duplicates and dependencies, refines specs and applies approved changes. |
| `audit` | Audits instructions, docs, code or doc drift with file and line evidence; fix applies findings on approval. |
| `maintain` | Runs a full, incremental, targeted, recurring or audit-only optimization and hardening pass over a repository, from dead code and dependencies to tests, security, CI, forge settings and docs, or a review of every file and feature. The forge is where your code is hosted and its rules live (GitHub, GitLab, Gitea, Forgejo or Azure DevOps). It starts on a clean working tree. |
| `restructure` | Restructures a codebase to a layered target: maps modules and import cycles, writes the target layout, files the work as refined issues in build order and builds them as reviewable pull requests, moves before behavior changes. |
| `revive` | Checks whether an old pull request or branch is still needed and gives one verdict with evidence: update, rework or close. An update brings in the default branch in a separate worktree and pushes to that branch alone; rework and close change nothing. Only you start it, and it never merges or closes. |
| `second-opinion` | Asks models of several vendors the same question through their agent CLIs (Claude Code, Codex, Antigravity, OpenCode), read-only and side by side, and compares the answers: verdict, agreement, differences and what stays open. It sends the question and copies of the files you name to those vendors. Only you start it. |
| `catch-up` | Says in a few lines what the current chat or worker is for, where it stands and whether it is still needed, after checking the branch, pull requests and issues. Only you start it, and it changes none of your work. |

## Use

Claude Code and Codex list a plugin's skills under the plugin's name. Claude Code also takes the short name wherever no other skill has it; Codex takes only the listed form.

| Host | Type | Listed as |
| --- | --- | --- |
| Claude Code | `/refine` or `/cedarloom-skills:refine` | `/cedarloom-skills:refine` |
| Codex | `$cedarloom-skills:refine` | `$cedarloom-skills:refine` |
| Antigravity | `/refine` | `/refine` |

## Who starts a skill

You start every skill by its command, or a CedarLoom flow step names it. Except in Antigravity, none starts by itself from plain words.

- **The switch:** each skill sets `disable-model-invocation: true` in `SKILL.md` and `allow_implicit_invocation: false` in `agents/openai.yaml`. [Claude Code](https://code.claude.com/docs/en/skills), [Codex](https://developers.openai.com/codex/skills) and [OpenCode](https://opencode.ai/docs/skills) then keep it out of the agent's list, so it costs no context. [Antigravity](https://antigravity.google/docs/skills) documents no such switch, so its agent can still pick one.
- **A flow step** names the skill, and the worker's brief sends the worker to its `SKILL.md`. The switch does not affect that.
- **Another skill** reads `../<name>/SKILL.md`, beside its own folder, and follows it: `refine` and `spec` use `shape`, `maintain` uses `audit`. Some read only a part of one, such as the risk classes of `spec`.
- **A scheduled task in a Claude Code session** does not run a skill given as its prompt. Let the prompt name the skill's file instead.

## Format

The skills follow the [Agent Skills specification](https://agentskills.io/specification), its open skill directory and front matter format. Every skill adds the Claude Code front matter key `disable-model-invocation`, and some add `argument-hint`, which the specification does not define and its reference validator rejects.

Full list of acknowledgements: [Acknowledgements on the CedarLoom site](https://cedarloom.github.io/#acknowledgements).
