# Standalone Tracker Reference

Return to [SKILL.md](../SKILL.md) for the refinement workflow. Use `node <skill folder>/scripts/refine.mts tracker <ref> [--tracker <name>] [--action view|edit|create|block] [--body-file <file>] [--title <text>] [--blocker <ref>] [--json]` to generate structured, shell-free argv commands for a specific ticket.

Always write drafted bodies to a temporary file outside the repository, validate with `refine.mts ready-check <file>`, and run write commands only after explicit user approval.

## GitHub (`gh`)

- **Formats:** `owner/repo#123`, `https://github.com/owner/repo/issues/123`
- **View:** `gh issue view 123 --repo owner/repo --json number,title,body,state,labels,comments,url`
- **Edit:** `gh issue edit 123 --repo owner/repo --body-file <file>`
- **Split create:** `gh issue create --repo owner/repo --title "<title>" --body-file <file>`
- **Blocked-by edge:** resolve the blocker's numeric ID with `gh api repos/<blocker-repo>/issues/<blocker-n> --jq .id`, then link it with `gh api -X POST repos/owner/repo/issues/123/dependencies/blocked_by -F issue_id=<blocker-id>`.

## GitLab (`glab`)

- **Formats:** `group/project#123`, `group/subgroup/project#123`, `https://gitlab.com/group/project/-/issues/123`
- **View:** `glab issue view 123 --repo group/project --comments --output json`
- **Edit:** `glab issue update 123 --repo group/project --description - < <file>`
- **Split create:** `glab issue create --repo group/project --title "<title>" --description - < <file>`
- **Blocked-by edge:** `glab api -X POST projects/<url-encoded-repo>/issues/123/links -f target_project_id=<blocker-repo> -f target_issue_iid=<blocker-n> -f link_type=is_blocked_by`

## Gitea (`tea`) and Forgejo (`fj`)

- **Formats:** `https://gitea.com/owner/repo/issues/123`, `https://codeberg.org/owner/repo/issues/123`, or `owner/repo#123` with `--tracker tea` or `--tracker fj`
- **Gitea (`tea`):**
  - View: `tea issues 123 --repo owner/repo --comments --output json`
  - Edit / create: `tea issues edit 123 --repo owner/repo --description <text>` / `tea issues create --repo owner/repo --title <title> --description <text>` (pass body text via argv, never shell expansion)
- **Forgejo (`fj`):**
  - View: `fj issue view 123 --repo owner/repo`
  - Edit / create: `fj issue edit 123 --repo owner/repo --body-file <file>` / `fj issue create --repo owner/repo --title <title> --body-file <file>`
- **Blocked-by edge:** neither `tea` nor `fj` exposes a native dependency subcommand; add dependencies through `POST /api/v1/repos/<owner>/<repo>/issues/<n>/dependencies` or the repository web UI.

## Azure DevOps (`az`)

- **Formats:** `AB#123`, `https://dev.azure.com/<org>/<project>/_workitems/edit/123`, or `<org>/<project>#123` with `--tracker az`
- **View:** `az boards work-item show --id 123 --org https://dev.azure.com/<org> --expand relations --output json`
- **Edit:** `az boards work-item update --id 123 --org https://dev.azure.com/<org> --description <text> --output json`
- **Split create:** `az boards work-item create --type Issue --org https://dev.azure.com/<org> --project <project> --title <title> --description <text> --output json` (match the project's work item type)
- **Blocked-by edge:** `az boards work-item relation add --id 123 --relation-type System.LinkTypes.Dependency-Reverse --target-id <blocker-id> --org https://dev.azure.com/<org> --output json`

## Jira (`acli`)

- **Formats:** `PROJ-123`, `https://<site>.atlassian.net/browse/PROJ-123`
- **View:** `acli jira workitem view PROJ-123 --json`
- **Edit:** `acli jira workitem edit --key PROJ-123 --description-file <file>`
- **Split create:** `acli jira workitem create --project PROJ --type Task --summary <title> --description-file <file>`
- **Blocked-by edge:** `acli jira workitem link create --out <BLOCKER-KEY> --in PROJ-123 --type Blocks`

## Linear and Pasted Text

- **Formats:** `https://linear.app/<workspace>/issue/KEY-123`, `--tracker pasted`, or raw pasted text.
- Linear has no standard standalone CLI. Read the pasted ticket text directly, run `refine.mts ready-check <file>` on the drafted spec (and split drafts when `L`), and output the verified spec and `blocked-by` edges for the user to paste into Linear (or use CedarLoom's `cedarloom issue` bridge when CedarLoom is active).
