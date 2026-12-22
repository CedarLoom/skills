# AGENTS.md

## Commands

Install the TypeScript compiler the check needs once: `npm ci --ignore-scripts`.

Run the repository check before pushing: `node .github/scripts/check.mjs`. CI also runs `claude plugin validate .`, the plugin validation and install tests (`.github/scripts/plugin-validate.test.mjs`, `.github/scripts/plugin-install.test.mjs`), which need `claude` and skip without it, and the pack smoke test.

Run only the skill and library import boundary check: `node .github/scripts/check.mjs --only imports`.

Run unit tests (Node.js alone, no `cedarloom` on `PATH`; after `npm ci --ignore-scripts`, as the contract test reads the pinned `@cedarloom/cli` in `node_modules`): `node --test test/*.test.mjs`.

Verify the tree a release ships (once before: `npm ci --ignore-scripts --prefix .github/tools`): `node --test .github/scripts/release-tree.test.mjs`.

Verify npm packaging (`skills/` and the `.mjs` the prepack build compiles beside each skill script): `npm pack --dry-run`.

## Before you push

- Run `node .github/scripts/check.mjs` after your last edit, right before every push. Never use `--no-verify`.
- Wait on CI with `gh pr checks <pr> --watch --interval 30` instead of polling in a loop.
- `main` stays releasable. Fix a red `main` before merging other work.

## Rules

- **One plugin:** The repository root is the `cedarloom-skills` plugin for every host. Each skill is a real folder in `skills/<name>/`, never a symlink: Codex skips symlinks when it copies a plugin.
- **Strict TypeScript:** Every `.mts` source passes `tsc -p tsconfig.json` with `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, and `noFallthroughCasesInSwitch`.
- **One runtime dependency:** only `lib/start.mts` loads a package, `cross-spawn`, which the release bundles ([docs/releasing.md](docs/releasing.md#shipped-tree)). Otherwise `lib/` and skill scripts import only `node:*` built-ins and relative modules within `lib/` or the same skill folder, and hook scripts within `hooks/`, `skills/` or `lib/`; each skill's `scripts/lib/` holds byte-identical copies of the `lib/` helpers it needs. Never commit external package code or a bundle of it.
- **Standalone first:** Every skill and script works without `cedarloom` on `PATH`. CedarLoom-specific instructions live in `references/cedarloom.md`, loaded only when detected.
- **Git and child processes:** Spawn executables by absolute path, never with `shell`: git, `gh` and system programs by `node:child_process`, a CLI that npm may have installed by `lib/start.mts`. Set `windowsHide: true`, `timeout`, and `killSignal: 'SIGKILL'`, drop caller `GIT_*` repo variables, and pass `-c core.fsmonitor=false`. Avoid check-then-use file races (`existsSync` before read or write): open or read directly and handle `ENOENT`.
- **Public text:** Name no private repository or its items, add no AI attribution, and use no em dashes or emojis.
- **Tests:** Keep tests deterministic, fast, and independent of external binaries or network access. Assert caller-visible behavior against hardcoded expectations.

## CI deviations

- Dependabot waits 7 days before it proposes an update (`cooldown` in `.github/dependabot.yml`), not the 3 days of the CI checklist in LandinHaus/workflows [`docs/ci-conventions.md`](https://github.com/LandinHaus/workflows/blob/main/docs/ci-conventions.md): zizmor's `dependabot-cooldown` audit, which CI runs, asks for 7, so `.github/zizmor.yml` sets 7 days.
