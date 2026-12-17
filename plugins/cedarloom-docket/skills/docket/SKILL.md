---
name: docket
description: "Asks every open decision at once as one bulk text: a short summary, then numbered questions with context, options and a recommended answer, in a template the user can set. Use when a plan, spec or ticket has open questions to settle."
argument-hint: "[template file, or an inline format with {{placeholders}}]"
metadata:
  writes: "One questions file, and an inline format given, in a temporary folder outside the repository; nothing in the repository."
---

# Docket

Asks the user every open decision in one message they answer in one reply (`1 yes, 2 B, 3 keep`), never one question at a time. `docket` below is `node <skill folder>/scripts/docket.mts` (Claude Code: `<skill folder>` is `${CLAUDE_SKILL_DIR}`).

1. **Gather.** List every decision still open that changes what gets built, checked or written. Drop one that the code, the docs or the conversation already settle, or whose answer changes nothing.
2. **Write** the questions file as JSON in a temporary folder outside the repository:
   - `summary`: where things stand, one to three sentences.
   - `questions`: per decision, `question` ending in `?`; `context`, why it is open, in one or two sentences; `options` when there are any, mapping keys to text (`A`, `B`, `C`, or `yes` and `no` for a yes-or-no question); `recommended`, an option key or else a short answer without commas; `reason`, one sentence.
3. **Render** with `docket <questions file>`. A template given in the command goes in as `--template <file>`: a path as it is, an inline format written to a file in the same temporary folder with the file tool, never through the shell. Without one, the first file that exists applies: `.cedarloom/docket/template.md` at the repository top (refused when it leads outside the repository), `${XDG_CONFIG_HOME:-~/.config}/cedarloom/docket/template.md`, then [assets/template.md](assets/template.md), whose comment lists the placeholders. A template without a `{{#questions}}` section sets the block of each question only. On exit 2, fix what it names and render again.
4. **Send** the output unchanged as one message and wait for the reply. Use the interactive question tool only when the user asks for it.
5. **Take the answers.** `ok` takes every recommendation; a number left out keeps its question open. Record each decision, and ask what the answers opened or contradicted in the next docket.

Nobody to answer (a headless or scheduled run): ask nothing, take each recommendation as a stated assumption, and put the rendered docket in the report so the user can answer later.
