---
name: restructure
description: "Restructures a codebase to a layered target: maps modules and import cycles with file and line evidence, writes the target layout, files the work as refined issues in build order and builds them as reviewable pull requests, moves before behavior changes. Use when asked to reorganize or modularize a repository."
disable-model-invocation: true
argument-hint: "[map | plan | file | build] [<path or package>]"
metadata:
  writes: "Map and plan: one plan file outside the repository. File: issues in the project's tracker after approval. Build: one branch and pull request per issue."
---

# Restructuring a codebase

Turns a tangled tree into layers that import only downward. Every claim carries a file and line from this session's reads. A restructure moves code first and changes behavior separately, so each pull request reviews as a rename or as a change, never both.

When the session reports `CedarLoom: active` (or `CEDARLOOM_ACTIVE=1`, a CedarLoom SessionStart line, or `cedarloom` on `PATH`), also read [cedarloom.md](references/cedarloom.md).

## Settings

From $ARGUMENTS (Codex: the text after the skill name): the phase (`map`, `plan`, `file`, `build`; none means all four, stopping for approval after `plan`) and an optional scope (a folder or package). Run on a clean working tree at the default branch's newest commit; note `git rev-parse HEAD`.

## Map

1. Components: packages, top folders by the build and import graph, entry points (hooks, scripts run by path, binaries), public contracts (exports, CLI, config and file formats, plugin manifests), generated and vendored content (listed, left out).
2. Import graph between components with `dependency-cruiser` at the version the `maintain` skill's tools reference pins, when installed, else its newest release at least 3 days old; other stacks: the language's module listing. List every cycle with its path and the imports that make it (file and line).
3. Seams: files over a size limit (800 lines unless the project sets one), one fact kept in several places (lists, constants, enums), `if` chains on a vendor or kind name across modules, modules a higher layer imports only for a leaf helper.
4. Constraints: the project's instruction files, decision records and CI checks that pin the layout; open pull requests that touch the files (a move rebases them).
5. Known findings handed in: verify each on the current commit and give it a verdict (holds, changed, gone) with its evidence.

## Plan

Write one plan file outside the repository, opening with a summary to accept or reject:

- **Layers**, lowest first, each with what it may import. A lower layer never imports a higher one. A leaf helper moves down to the lowest layer that uses it.
- **Target** per file: the package or folder it moves to. One owner per fact: a registry for kinds and vendors replaces name comparisons.
- **Reuse:** each piece of own code a pinned, widely used package or the standard library already does, with its license. Never copy package code into the repository.
- **Check:** the rule that enforces the layers in CI (a `dependency-cruiser` forbidden rule per layer pair, or the stack's equivalent), and a size limit check.
- **Decisions** the owner makes (a new build step, a changed install path, a public interface), each with a recommendation and confidence.

Stop for approval of the plan before filing.

## File

One issue per coherent change, in build order, with Goal, Why (file and line), Done when items with a check command each, risk class and size (S, M or L; L when the parts cannot ship alone). No tiny tickets. Fold into an existing open issue where one fits; link related ones instead of duplicating them. Order:

1. The safety net: type checking and tests over every file the moves touch.
2. Leaf moves that break cycles, together with the layer check that proves them.
3. Merges of a concept split across folders, behind one contract.
4. Package or build changes.
5. Registries that replace scattered name checks.
6. File splits along seams.
7. Behavior changes and new capabilities last.

## Build

- One branch and pull request per issue. Parallel only where the issues touch no common file.
- A move is `git mv` plus import updates and nothing else, so review sees renames. A split keeps each function's body. Behavior changes, renamed public names and new checks go in their own pull request.
- Tests pass without changed expectations through every move; a test that must change shows a behavior change, which belongs in its own pull request.
- After the last edit run the project's full check, then the layer check. Rebase onto the default branch before review: a moved file conflicts with every open pull request that edits it, so announce large moves and land them when few pull requests are open.

## Report

Per issue: its number, pull request, checks (passed, failed, not run) and what is left. Name the cycles and oversized files left, with counts before and after.
