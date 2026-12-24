# AGENTS.md

## Commands

- `npm ci --ignore-scripts`: install once. The checks need its TypeScript compiler and `@cedarloom/cli`.
- `node .github/scripts/check.mjs`: run it after your last edit, before every push. Never use `--no-verify`.
- `node --test test/<name>.test.mjs`: one test file.
- `claude plugin validate .` and `node --test .github/scripts/*.test.mjs`: run them after a change to a manifest or the plugin layout. Both need `claude`; without it, rely on CI, which runs both.
- `node --test .github/scripts/release-tree.test.mjs`: the tree a release ships. Install its build tool once: `npm ci --ignore-scripts --prefix .github/tools`.
- `gh pr checks <pr> --watch --interval 30`: wait for CI with this, don't poll.

## Code

- Every skill and script works without `cedarloom` on `PATH`. CedarLoom instructions go into the skill's `references/cedarloom.md`, loaded only when it is detected.
- One runtime dependency, `cross-spawn`: only `lib/start.mts` loads it, and the release bundles it ([docs/releasing.md](docs/releasing.md#shipped-tree)). Never commit code of an external package or a bundle of it.
- Start a CLI that npm may have installed by `lib/start.mts`, any other program by `node:child_process`. Spawn it by absolute path, never with `shell`, with `windowsHide: true`, a `timeout` and `killSignal: 'SIGKILL'`.
- For git, also drop the caller's `GIT_*` repository variables and pass `-c core.fsmonitor=false`.
- Never check a file before you use it (`existsSync`): open or read it and handle `ENOENT`.
- Dependabot waits 7 days here, not the usual 3: keep `.github/dependabot.yml` and `.github/zizmor.yml` in step.
- Fix a red `main` before anything else merges.

## Tests

- Tests need no network and no external binary. Assert what a caller sees, against hardcoded values.

## Public content

- Name no private repository or anything in it.
- No AI attribution in commits, pull requests or tracked text.
