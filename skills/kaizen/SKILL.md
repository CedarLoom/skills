---
name: kaizen
description: "Summarizes recent local session history, ranks mishap log causes and proposes improvements for the user to decide. Use when asked, about once a week, or before and after changing workflows, rules or tooling."
disable-model-invocation: true
metadata:
  writes: "After the user decides: updates the Status line of each decided mishap cause file in the mishap folder. Proposals stay in the conversation unless CedarLoom Improve is active. When active, it writes scratch files and local improvement logs, and files or updates a plan issue only after approval (references/cedarloom.md). No change to rules, skills, settings, memory or code."
---

# Kaizen

`<skill-folder>` is this skill's folder (Claude Code: `${CLAUDE_SKILL_DIR}`). Change nothing for a proposal: each accepted change becomes its own task started by the user.

## 1. Detect mode

Run `node <skill-folder>/scripts/mishap.mts mode --json`.

- If `mode` is `"cedarloom"` (or a SessionStart context line reports `CedarLoom: active`), load [references/cedarloom.md](references/cedarloom.md) and run CedarLoom Measures, then [Mishaps](#3-mishaps), then CedarLoom Improve when `improve` is `true`.
- Otherwise (standalone mode), run [Session History](#2-session-history), then [Mishaps](#3-mishaps).

## 2. Session History

1. Run `node <skill-folder>/scripts/mishap.mts history --since 7d --json` for the current week. Run `node <skill-folder>/scripts/mishap.mts history --since 14d --until 7d --json` for the previous week. On a nonzero exit or empty window, report the message and continue with [Mishaps](#3-mishaps).
2. Show both weeks side by side: total tokens, sessions, tool calls, tool errors, error rate, per-agent totals, and top tools by calls and errors.
3. Propose at most three changes, each one line: the change and where it goes, the metric it should improve, how many sessions or tool calls show the pattern, and confidence. When fewer than 5 sessions exist in the window, state the small sample instead of proposing changes from history alone.
4. Ask the user to decide each proposal.

## 3. Mishaps

1. Run `node <skill-folder>/scripts/mishap.mts top 5 --status new,proposed`. It prints the mishap folder, then the five most seen undecided causes with Seen count, slug and status. If none exist, say so and skip to step 5.
2. Read each cause file (`<slug>.md` in that folder). For each cause, present: title, Seen count, kind, cost, and one proposal (the smallest change that removes the cause, naming the rule, skill, script, setting or habit and where it lives, with confidence).
   - For a repeated miss of an existing written rule, propose an automated check (hook, lint rule, test or CI gate) and name where it runs. Propose more prose only when no check can catch the miss.
3. Ask the user to decide each proposal: accept, decline, or later.
4. Record each decision with `node <skill-folder>/scripts/mishap.mts status <slug> <status>`, which sets only the Status line with today's UTC date: `accepted` or `declined` for a decision, `proposed` for later, and `done` once shipped (keeping its accepted date).
5. Run `node <skill-folder>/scripts/mishap.mts top 5 --status accepted` and ask which accepted changes have shipped. Record shipped ones with `node <skill-folder>/scripts/mishap.mts status <slug> done`.
