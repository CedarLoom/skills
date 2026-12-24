# Releasing

`release.yml` keeps one release pull request open on `main`. Merging it releases the version:

1. The job `build` packs the npm package and builds the shipped tree, without a token that can write.
2. The job `release` creates the GitHub Release with the tag `v<x.y.z>` on the release commit. That tag holds the source.
3. The job `plugin-ref` commits the shipped tree, tags it `cedarloom-skills--v<x.y.z>` and moves the branch `stable` to it.
4. The job `npm` publishes `@cedarloom/skills`, and the job `pin` asks CedarLoom/cedarloom to move its pin to the release.

To finish a release that stopped, run the workflow from `main` with its tag. Each step skips what an earlier run did. The tag must name a release whose commit holds `.github/scripts/release-tree.mjs`.

## Shipped tree

Codex, Antigravity and Copilot CLI install a plain copy of the repository and no npm package. So the tree on `stable` holds [cross-spawn](https://github.com/moxystudio/node-cross-spawn), which starts the other CLIs, npm's `.cmd` files on Windows included. `node .github/scripts/release-tree.mjs --out <folder>` builds it:

- Every tracked file of the release commit, unchanged but for the start helper.
- Beside each copy of the start helper `lib/start.mts`, one `cross-spawn.cjs`: the package and what it needs, at the versions of `package-lock.json`, bundled by the esbuild of `.github/tools/package-lock.json`, with every license text.
- In the start helper, the name `./cross-spawn.cjs` in place of `cross-spawn`.

Nobody commits these files to `main` or a pull request. CI builds the tree on Linux and Windows and runs the unit tests inside it, outside the repository.

`plugin-ref` takes the files of `build` only when their digest matches. It pushes only a commit that changes those files alone and holds their bytes. The commit's first parent is the release commit and its second the previous `stable`, so `stable` moves forward only and a clone of it fast-forwards.

## Which copy has the package

| Copy | cross-spawn |
| --- | --- |
| `stable` and the tags `cedarloom-skills--v<x.y.z>` | Bundled |
| npm package `@cedarloom/skills` | Its dependency, which npm installs |
| Checkout of `main` or a tag `v<x.y.z>` | After `npm ci --ignore-scripts` |

Without the package, a script says so once and still does everything that needs no other CLI.
