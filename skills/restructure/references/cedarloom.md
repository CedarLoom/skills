# CedarLoom integration

Load this reference only when the session reports `CedarLoom: active` (or `CEDARLOOM_ACTIVE=1`, a CedarLoom SessionStart line, or `cedarloom` on `PATH`). Standalone runs follow [SKILL.md](../SKILL.md) alone.

- **Issues:** write each with the `refine` skill's fields and the workflow's `text.mts` issue kind; check it with `text.mts ready`. File after the plan is approved.
- **Risk class:** a move across modules is at least `elevated`; a move of authentication, permission, secret or input validation code is `critical` and runs on its own branch.
- **Build:** run each issue under `cedarloom:workflow` with its class's review, fix rounds and recheck. Open each pull request ready for review, with `cl:hold` while fixes or rechecks are pending.
- **Subagents:** read-only mapping of independent components runs on the `light` model role from the SessionStart model line.
- **Away:** while away mode is active, run `map` and `plan` only and leave filing and building for the owner's approval.
