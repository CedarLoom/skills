#!/usr/bin/env node
// The forge is where your code is hosted and its rules live (GitHub, GitLab, Gitea, Forgejo or Azure DevOps). This script reads how a GitHub repository or owner is set up there and compares it with the recommended setup (forge.md).
// It only reads: every call is a GET through `gh api` with your gh login.
// Usage: node forge.mts <owner/repo | owner> [--json]
// An owner audits its organization settings (none for a user account), then each of its repositories that is neither archived nor a fork, by name.
// Each check prints ok, change (a suggestion, with its reason), note (worth a look, nothing required) or unread (the login cannot read it: never counted as ok).
// Exit 0 when the read ran, whatever it found; 1 when gh is missing or the target cannot be read; 2 on a usage error.
import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { executable } from './lib/git.mts';
import { help } from './lib/help.mts';

export type Status = 'ok' | 'change' | 'note' | 'unread';
export interface Finding { readonly target: string; readonly check: string; readonly status: Status; readonly text: string }
export interface Reply { readonly status: number; readonly body: unknown }
export type Read = (path: string) => Reply;

type Json = Record<string, unknown>;
const isJson = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const field = (value: unknown, ...keys: string[]): unknown => keys.reduce<unknown>((at, key) => (isJson(at) ? at[key] : undefined), value);

// The default branch rules the recommended setup asks for, by GitHub's rule type, with why each one helps.
const BRANCH_RULES: readonly (readonly [string, string])[] = [
  ['deletion', 'the default branch cannot be deleted'],
  ['non_fast_forward', 'nobody can force-push over history others built on'],
  ['pull_request', 'every change arrives through a pull request'],
  ['required_status_checks', 'a change merges only once CI is green'],
  ['code_scanning', 'CodeQL results gate the merge'],
  ['required_linear_history', 'history stays one line, easy to read and to revert'],
  ['required_signatures', 'every commit shows who made it'],
];
const DEPENDENCY_FILES = ['.github/dependabot.yml', '.github/dependabot.yaml', 'renovate.json', 'renovate.json5', '.github/renovate.json', '.github/renovate.json5', '.renovaterc', '.renovaterc.json'];
const RELEASE_FILES = ['release-please-config.json', '.changeset/config.json'];

export function auditRepo(repo: string, read: Read): Finding[] {
  const out: Finding[] = [];
  const add = (check: string, status: Status, text: string) => { out.push({ target: repo, check, status, text }); };
  const unread = (check: string, reply: Reply) => { add(check, 'unread', `HTTP ${reply.status}: this login cannot read it, so it is not counted as set up`); };

  const meta = read(`repos/${repo}`);
  if (meta.status !== 200) throw new Error(`cannot read ${repo} (HTTP ${meta.status})`);
  const branch = field(meta.body, 'default_branch');
  if (typeof branch !== 'string' || !branch) throw new Error(`${repo} has no default branch to audit`);
  const ref = branch.split('/').map(encodeURIComponent).join('/');
  const isPublic = field(meta.body, 'private') === false;
  const admin = field(meta.body, 'permissions', 'admin') === true;

  const rules = read(`repos/${repo}/rules/branches/${ref}`);
  if (rules.status !== 200 || !Array.isArray(rules.body)) unread('ruleset', rules);
  else {
    const all = rules.body.filter(isJson);
    const types = new Set(all.map((rule) => String(rule['type'])));
    for (const [type, why] of BRANCH_RULES) {
      add(`ruleset.${type}`, types.has(type) ? 'ok' : 'change', types.has(type) ? `${branch}: ${type} is on` : `${branch}: add the rule ${type} to a ruleset, so ${why}`);
    }
    // Several rulesets can each hold a pull_request rule; GitHub enforces all of them, so one that requires resolved threads is enough.
    if (types.has('pull_request') && !all.some((rule) => rule['type'] === 'pull_request' && field(rule, 'parameters', 'required_review_thread_resolution') === true)) {
      add('ruleset.pull_request.threads', 'change', `${branch}: require resolved conversations, so no review comment is left behind at merge`);
    }
  }

  const merges = { squash: field(meta.body, 'allow_squash_merge'), merge: field(meta.body, 'allow_merge_commit'), rebase: field(meta.body, 'allow_rebase_merge') };
  if (merges.squash === undefined) add('merge.methods', 'unread', 'merge methods are not visible to this login');
  else if (merges.squash === true && merges.merge === false && merges.rebase === false) add('merge.methods', 'ok', 'squash merge only');
  else add('merge.methods', 'change', 'allow squash merge only, so each pull request lands as one commit with its title');
  const deleteBranch = field(meta.body, 'delete_branch_on_merge');
  if (deleteBranch === undefined) add('merge.delete-branch', 'unread', 'not visible to this login, so not counted as set up');
  else if (deleteBranch === true) add('merge.delete-branch', 'ok', 'merged branches are deleted');
  else add('merge.delete-branch', 'change', 'turn on deleting the head branch after a merge, so finished branches clean themselves up');

  const security = field(meta.body, 'security_and_analysis');
  for (const [key, text] of [
    ['secret_scanning', 'secret scanning finds credentials committed by mistake'],
    ['secret_scanning_push_protection', 'push protection stops a secret before it lands'],
    ['dependabot_security_updates', 'security updates open a pull request for a vulnerable dependency'],
  ] as const) {
    const status = field(security, key, 'status');
    if (status === undefined) add(`security.${key}`, 'unread', 'shown to repository admins only, so not counted as set up');
    else add(`security.${key}`, status === 'enabled' ? 'ok' : 'change', status === 'enabled' ? `${key} is on` : `turn on ${key}: ${text}`);
  }
  if (admin) {
    const alerts = read(`repos/${repo}/vulnerability-alerts`);
    if (alerts.status === 204) add('security.alerts', 'ok', 'Dependabot alerts are on');
    else if (alerts.status === 404) add('security.alerts', 'change', 'turn on Dependabot alerts, so you hear about a vulnerable dependency');
    else unread('security.alerts', alerts);
  } else add('security.alerts', 'unread', 'shown to repository admins only, so not counted as set up');
  if (isPublic) {
    const reporting = read(`repos/${repo}/private-vulnerability-reporting`);
    if (reporting.status !== 200) unread('security.reporting', reporting);
    else add('security.reporting', field(reporting.body, 'enabled') === true ? 'ok' : 'change', field(reporting.body, 'enabled') === true ? 'private vulnerability reporting is on' : 'turn on private vulnerability reporting, so people can tell you about a hole without making it public');
  }

  const token = read(`repos/${repo}/actions/permissions/workflow`);
  if (token.status !== 200) unread('actions.token', token);
  else add('actions.token', field(token.body, 'default_workflow_permissions') === 'read' ? 'ok' : 'change', field(token.body, 'default_workflow_permissions') === 'read' ? 'the workflow token is read-only by default' : 'make the workflow token read-only by default; each job asks for what it needs');
  if (isPublic) {
    const forks = read(`repos/${repo}/actions/permissions/fork-pr-contributor-approval`);
    if (forks.status !== 200) unread('actions.fork-approval', forks);
    else add('actions.fork-approval', field(forks.body, 'approval_policy') === 'all_external_contributors' ? 'ok' : 'change', field(forks.body, 'approval_policy') === 'all_external_contributors' ? 'every outside contributor\'s fork pull request waits for approval before workflows run' : 'require approval for workflows on every fork pull request from an outside contributor');
  }

  const environments = read(`repos/${repo}/environments`);
  if (environments.status !== 200) unread('environments', environments);
  else {
    const list = field(environments.body, 'environments');
    const envs = (Array.isArray(list) ? list.filter(isJson) : []).sort((a, b) => (String(a['name']) < String(b['name']) ? -1 : 1));
    for (const env of envs) {
      const limited = field(env, 'deployment_branch_policy', 'protected_branches') === true || field(env, 'deployment_branch_policy', 'custom_branch_policies') === true;
      add(`environments.${String(env['name'])}`, limited ? 'ok' : 'change', limited ? 'deploys from chosen branches only' : 'limit the branches that deploy here, so its secrets reach no pull request branch');
    }
  }

  const codeql = read(`repos/${repo}/code-scanning/analyses?per_page=1&tool_name=CodeQL`);
  if (codeql.status === 200 && Array.isArray(codeql.body) && codeql.body.length > 0) add('codeql', 'ok', 'CodeQL has run on this repository');
  else if (codeql.status === 200 || codeql.status === 404) add('codeql', 'change', 'run CodeQL on every pull request and on the default branch');
  else unread('codeql', codeql);

  // The first file found, or the first status other than 404 (a read the login cannot make), or none.
  const firstFile = (paths: readonly string[]): { file?: string; failed?: Reply } => {
    for (const path of paths) {
      const reply = read(`repos/${repo}/contents/${path}?ref=${encodeURIComponent(branch)}`);
      if (reply.status === 200) return { file: path };
      if (reply.status !== 404) return { failed: reply };
    }
    return {};
  };
  const deps = firstFile(DEPENDENCY_FILES);
  if (deps.failed) unread('dependencies', deps.failed);
  else add('dependencies', deps.file ? 'ok' : 'change', deps.file ? `${deps.file} keeps dependencies current` : 'add Dependabot or Renovate, so dependency updates come to you as pull requests');
  const release = firstFile(RELEASE_FILES);
  if (release.failed) unread('release', release.failed);
  else add('release', release.file ? 'ok' : 'note', release.file ? `${release.file} automates releases` : 'no release automation found; if this repository ships releases, release-please or changesets can open the release pull request for you');
  return out;
}

export function auditOwner(owner: string, read: Read): Finding[] {
  const user = read(`users/${owner}`);
  if (user.status !== 200) throw new Error(`cannot read ${owner} (HTTP ${user.status})`);
  const out: Finding[] = [];
  const isOrg = field(user.body, 'type') === 'Organization';
  if (isOrg) {
    const add = (check: string, status: Status, text: string) => { out.push({ target: owner, check, status, text }); };
    const org = read(`orgs/${owner}`);
    if (org.status !== 200) throw new Error(`cannot read the organization ${owner} (HTTP ${org.status})`);
    const twoFactor = field(org.body, 'two_factor_requirement_enabled');
    if (typeof twoFactor !== 'boolean') add('org.2fa', 'unread', 'shown to organization owners only, so not counted as set up');
    else add('org.2fa', twoFactor ? 'ok' : 'change', twoFactor ? 'two-factor authentication is required' : 'require two-factor authentication for every member');
    const base = field(org.body, 'default_repository_permission');
    if (typeof base !== 'string') add('org.base-permission', 'unread', 'shown to organization owners only, so not counted as set up');
    else add('org.base-permission', base === 'read' || base === 'none' ? 'ok' : 'change', base === 'read' || base === 'none' ? `members get ${base} by default` : `members get ${base} on every repository by default; read or none keeps write access a choice per team`);
    const token = read(`orgs/${owner}/actions/permissions/workflow`);
    if (token.status !== 200) add('org.actions.token', 'unread', `HTTP ${token.status}: this login cannot read it, so it is not counted as set up`);
    else add('org.actions.token', field(token.body, 'default_workflow_permissions') === 'read' ? 'ok' : 'change', field(token.body, 'default_workflow_permissions') === 'read' ? 'the workflow token is read-only by default' : 'make the workflow token read-only by default for every repository');
  }
  const names: string[] = [];
  for (let page = 1; ; page++) {
    const repos = read(isOrg ? `orgs/${owner}/repos?per_page=100&type=sources&page=${page}` : `users/${owner}/repos?per_page=100&type=owner&page=${page}`);
    if (repos.status !== 200 || !Array.isArray(repos.body)) throw new Error(`cannot list the repositories of ${owner} (HTTP ${repos.status})`);
    for (const repo of repos.body.filter(isJson)) {
      if (repo['archived'] !== true && repo['fork'] !== true) names.push(String(repo['full_name']));
    }
    if (repos.body.length < 100) break;
  }
  for (const name of names.sort()) out.push(...auditRepo(name, read));
  return out;
}

export function format(findings: readonly Finding[]): string {
  const lines: string[] = [];
  let target = '';
  for (const f of findings) {
    if (f.target !== target) { target = f.target; lines.push(`${lines.length ? '\n' : ''}${target}`); }
    lines.push(`  ${f.status.padEnd(7)}${f.check}: ${f.text}`);
  }
  const count = (status: Status) => findings.filter((f) => f.status === status).length;
  lines.push('', `${count('ok')} ok, ${count('change')} suggested changes, ${count('note')} notes, ${count('unread')} not readable with this login.`);
  return `${lines.join('\n')}\n`;
}

// gh api exits 1 on an HTTP error and names its status on stderr as "(HTTP 404)".
function ghReader(gh: string): Read {
  return (path) => {
    const run = spawnSync(gh, ['api', '--method', 'GET', path], { encoding: 'utf8', windowsHide: true, timeout: 60_000, killSignal: 'SIGKILL', maxBuffer: 16 * 1024 * 1024 });
    if (run.error) throw run.error;
    if (run.status === 0) return { status: run.stdout.trim() ? 200 : 204, body: run.stdout.trim() ? JSON.parse(run.stdout) : null };
    const status = /\(HTTP (\d{3})\)/.exec(run.stderr)?.[1];
    if (!status) throw new Error(`gh api ${path} failed: ${run.stderr.trim()}`);
    return { status: Number(status), body: null };
  };
}

const isMain = (): boolean => {
  try { return Boolean(process.argv[1]) && realpathSync(process.argv[1] ?? '') === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};

if (isMain()) {
  const args = process.argv.slice(2);
  if (help(import.meta.url, args)) process.exit(0);
  const json = args.includes('--json');
  const targets = args.filter((a) => a !== '--json');
  const target = targets[0];
  if (targets.length !== 1 || !target || !/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\/(?!\.\.?$)[\w.-]+)?$/.test(target)) {
    process.stderr.write('forge: name one owner/repo or owner, optionally with --json (--help for usage)\n');
    process.exit(2);
  }
  const gh = executable('gh');
  if (!gh) {
    process.stderr.write('forge: gh is not on PATH; install the GitHub CLI and run gh auth login\n');
    process.exit(1);
  }
  try {
    const findings = target.includes('/') ? auditRepo(target, ghReader(gh)) : auditOwner(target, ghReader(gh));
    process.stdout.write(json ? `${JSON.stringify(findings, null, 2)}\n` : format(findings));
  } catch (error) {
    process.stderr.write(`forge: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  }
}
