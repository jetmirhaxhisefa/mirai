import { parseToml } from '../config/toml.js';
import { identity } from '../agent/commit.js';
import { lockText, renderedHash, sha256 } from '../install/lock.js';
import { hostFor, hostError } from '../ship/host.js';
import { wordsOfHost } from '../ship/words.js';
import { openStore } from '../store/home.js';
import { blobAt, commitOf, filesCommit, isAncestor, pushBranch, remotes } from '../store/git.js';
import { snapshot } from '../trust/snapshot.js';
import { trustedAt } from './base.js';
import { ciRecordPath, makeCiRecord, recordText } from './records.js';
import { ciFilesFor, renderGitlabJob, renderLauncher, renderTestsWorkflow, withGitlabInclude } from './render.js';
import { GITLAB_JOB_FILE, GITLAB_ROOT, LAUNCHER, TESTS_WORKFLOW } from './verify.js';

// Unit 54 (54-19, 54-35, 54-54, 54-56, 54-58): `mirai ci setup [--tests]`. From the integration
// branch's commit as the host has it: renders the launcher (GitHub) or the job file and the
// `.gitlab-ci.yml` include (GitLab), the test job with `tests`, their lock entries (mark
// `rendered`), `[ci] host_checks = true` (and `tests`) in the project config, MIRAI's CI paths in an
// existing Renovate config, and your signed `ci-config` record; commits them as your commit on
// `mirai/ci-setup-<digest>`, pushes that branch and opens an MR into the integration branch.
// Never a direct push to the integration branch. Prints where else the launcher must be (GitHub:
// the default branch, when it isn't the integration branch; C1, Q-3).

const RENOVATE = ['renovate.json', '.github/renovate.json', '.renovaterc', '.renovaterc.json'];
const RENOVATE_JSON5 = ['renovate.json5', '.github/renovate.json5', '.renovaterc.json5'];

const fail = (message, code, hint) => hostError(message, code, hint);

// `[ci] host_checks = true` (and `tests = true|false`) in the config's text, the rest unchanged.
export function withCiTable(text, { tests }) {
  const want = { host_checks: 'true', ...(tests === null ? {} : { tests: tests ? 'true' : 'false' }) };
  let parsed;
  try {
    parsed = parseToml(text, { source: '.mirai/config.toml' });
  } catch {
    throw fail('the integration branch\'s .mirai/config.toml can\'t be read', 'bad-config');
  }
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const header = lines.findIndex((l) => /^\s*\[ci\]\s*(#.*)?$/.test(l));
  if (header === -1) {
    if (parsed.ci !== undefined) throw fail('the project config has a [ci] table MIRAI doesn\'t edit (an inline table)', 'ci-table', 'write it as a [ci] table, then run it again');
    const body = Object.entries(want).map(([k, v]) => `${k} = ${v}`).join('\n');
    return `${lines.join('\n').replace(/\n*$/, '\n')}\n# Unit 54: the CI check is set up (mirai ci setup).\n[ci]\n${body}\n`;
  }
  let end = lines.findIndex((l, i) => i > header && /^\s*\[/.test(l));
  if (end === -1) end = lines.length;
  for (const [k, v] of Object.entries(want)) {
    const at = lines.findIndex((l, i) => i > header && i < end && new RegExp(`^\\s*${k}\\s*=`).test(l));
    if (at === -1) {
      lines.splice(header + 1, 0, `${k} = ${v}`);
      end += 1;
    } else lines[at] = `${k} = ${v}`;
  }
  return lines.join('\n');
}

// An existing Renovate config with MIRAI's CI files in its ignorePaths (54-56): { text } or null
// (no change), { note } when it can't be edited safely (JSON5).
export function withRenovateIgnore(text, paths) {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return { note: 'it isn\'t plain JSON' };
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { note: 'it isn\'t a JSON object' };
  const have = Array.isArray(value.ignorePaths) ? value.ignorePaths : [];
  const add = paths.filter((p) => !have.includes(p));
  if (!add.length) return null;
  value.ignorePaths = [...have, ...add];
  return { text: `${JSON.stringify(value, null, 2)}\n` };
}

// The CI files for a host, rendered: [{ path, bytes }] of the files MIRAI owns.
// ciFilesFor lives in render.js (init's refresh imports it there: setup.js is outside the cage).
export { ciFilesFor };

// Everything setup commits, from the integration commit `base` (pure apart from git reads).
// { files: [{ path, bytes }], owned, lockTextNew, digest, notes, removed }.
export function setupPlan({ root, env, base, trusted, host, tests }) {
  const config = trusted.config;
  const integration = config.git.integration_branch;
  const epicPattern = config.git?.epic_branch_pattern ?? 'epic/{epic}';
  const timeoutMinutes = config.ci?.timeout_minutes ?? 5;
  const wantTests = tests === null ? config.ci?.tests === true : tests;
  const owned = ciFilesFor({ host, integration, epicPattern, timeoutMinutes, tests: wantTests });
  const notes = [];
  const files = [...owned];
  // The lock: the base's, with the CI entries for this host (the test workflow's dropped when off).
  const entries = new Map(trusted.lock.files);
  const removed = [];
  if (host !== 'gitlab' && !wantTests && entries.has(TESTS_WORKFLOW)) {
    entries.delete(TESTS_WORKFLOW);
    removed.push(TESTS_WORKFLOW);
  }
  for (const f of owned) entries.set(f.path, { path: f.path, mark: 'rendered', sha256: renderedHash(f.bytes) });
  // GitLab: .gitlab-ci.yml includes the job (54-58).
  if (host === 'gitlab') {
    const existing = blobAt(root, base, GITLAB_ROOT, env, { maxBytes: 1024 * 1024 });
    const r = withGitlabInclude(existing ? existing.toString('utf8') : null);
    if (r.stop) throw fail(`.gitlab-ci.yml can't take MIRAI's include: ${r.stop}`, 'gitlab-ci-include', `add this line to its include: list yourself, commit it, then run it again: ${r.line}`);
    if (!existing || r.text !== existing.toString('utf8')) files.push({ path: GITLAB_ROOT, bytes: Buffer.from(r.text) });
  }
  // [ci] in the project config.
  const cfg = blobAt(root, base, '.mirai/config.toml', env, { maxBytes: 1024 * 1024 }).toString('utf8');
  const newCfg = withCiTable(cfg, { tests: tests === null ? null : wantTests });
  if (newCfg !== cfg) files.push({ path: '.mirai/config.toml', bytes: Buffer.from(newCfg) });
  // Renovate (54-56): an existing config only; never one made.
  const ciPaths = owned.map((f) => f.path);
  for (const p of RENOVATE) {
    const b = blobAt(root, base, p, env, { maxBytes: 256 * 1024 });
    if (!b) continue;
    const r = withRenovateIgnore(b.toString('utf8'), ciPaths);
    if (r?.text) files.push({ path: p, bytes: Buffer.from(r.text) });
    if (r?.note) notes.push(`${p}: ${r.note}, so MIRAI didn't add its CI files to ignorePaths; add them yourself: ${ciPaths.join(', ')}`);
  }
  for (const p of RENOVATE_JSON5) if (blobAt(root, base, p, env, { maxBytes: 256 * 1024 })) notes.push(`${p} is JSON5, which MIRAI doesn't edit: add ${ciPaths.join(', ')} to its ignorePaths yourself`);
  if (host !== 'gitlab' && blobAt(root, base, '.github/dependabot.yml', env, { maxBytes: 256 * 1024 })) notes.push('Dependabot is set up: if it proposes bumps to MIRAI\'s launcher, close those PRs (MIRAI\'s pins move with mirai init --refresh)');
  const lock = lockText({ miraiVersion: trusted.lock.miraiVersion, source: trusted.lock.source, bundles: trusted.lock.bundles, files: [...entries.values()] });
  files.push({ path: '.mirai/mirai.lock', bytes: Buffer.from(lock) });
  return { files, owned, lockTextNew: lock, digest: sha256(Buffer.from(lock)), notes, removed, integration, tests: wantTests };
}

// GitHub refuses a push that adds a workflow file unless gh's login has the `workflow` scope (unit 54
// rehearsal, F141): the hint names the one command that adds it.
export function pushRefusedHint(hostName, why) {
  if (hostName !== 'gitlab' && /workflow.{0,4}scope/i.test(String(why))) return 'your gh login can\'t push workflow files: run `gh auth refresh -h github.com -s workflow` in your terminal (it opens the browser), then run mirai ci setup again';
  return 'look at the branch on the host, then run it again';
}

// Unit 55 (55-51): the refusal when `origin` is an https://github.com/ URL and gh's token lacks the
// `workflow` scope, or null (an SSH remote, GitLab, scopes that can't be read: no stop here).
export function workflowScopeProblem(host, remoteUrl) {
  if (host?.name === 'gitlab' || !/^https:\/\/github\.com\//i.test(String(remoteUrl ?? ''))) return null;
  if (typeof host.tokenScopes !== 'function') return null;
  const scopes = host.tokenScopes();
  if (!Array.isArray(scopes) || scopes.includes('workflow')) return null;
  return `your gh login has no \`workflow\` scope (it has: ${scopes.join(', ') || 'none'}), so GitHub would refuse the push of the launcher; nothing was committed or pushed`;
}

export async function ciSetup({ cwd, env, tests = false, signer, say = () => {}, hostOf = hostFor, now = () => new Date(), originOf = (root, genv) => remotes(root, genv).get('origin') ?? null }) {
  const store = openStore({ cwd, env });
  const root = store.checkout;
  const genv = store.gitEnv;
  const trust = snapshot({ cwd, env });
  const base = trust.baseSha;
  const trusted = trustedAt({ root, env: genv, base });
  const config = trusted.config;
  const integration = config.git.integration_branch;
  const remoteUrl = originOf(root, genv);
  const host = hostOf({ config, remoteUrl, store, env, root });
  host.checkAuth();
  // Unit 55 (55-51, F141): over an HTTPS GitHub remote the push of the launcher needs gh's `workflow`
  // scope; said before anything is signed, committed or pushed (an SSH remote doesn't need it).
  const scope = workflowScopeProblem(host, remoteUrl);
  if (scope) throw fail(scope, 'gh-workflow-scope', pushRefusedHint('github', 'workflow scope'));
  const W = wordsOfHost(host).short;
  const tip = host.branchTip(integration);
  if (!tip) throw fail(`the host has no ${integration} branch`, 'base-not-pushed', `push ${integration} first`);
  if (tip !== base) {
    if (!commitOf(root, tip, genv)) throw fail(`the host's ${integration} has commits this clone doesn't`, 'fetch-first', `git pull on ${integration}, then run it again`);
    if (isAncestor(root, base, tip, genv)) throw fail(`your ${integration} is behind the host's`, 'fetch-first', `git pull on ${integration}, then run it again`);
    throw fail(`your ${integration} has commits the host doesn't`, 'base-not-pushed', `push ${integration} first (or open its ${W}), then run it again`);
  }
  const plan = setupPlan({ root, env: genv, base, trusted, host: host.name, tests: tests ? true : null });
  const s = await signer();
  const ciFiles = Object.fromEntries(plan.owned.map((f) => [f.path, sha256(f.bytes)]));
  const record = makeCiRecord({ lockDigest: plan.digest, files: ciFiles, tests: plan.tests, repoId: store.repoId, signer: s, now: now() });
  const recPath = ciRecordPath(plan.digest);
  const who = identity(env, config);
  // Your commit: you are its author and its committer (a protected path; a MIRAI committer would
  // make it read as MIRAI's ticket commit).
  const commit = filesCommit(root, genv, {
    parent: base,
    files: [...plan.files, { path: recPath, bytes: Buffer.from(recordText(record)) }],
    message: `MIRAI CI check: ${host.name === 'gitlab' ? 'the merge-request job' : 'the launcher'}${plan.tests ? ' and the test job' : ''} (mirai ci setup)\n`,
    author: who.author,
    committer: who.author,
  });
  if (commit.same) return { outcome: 'same', lines: ['nothing to change: the CI files are already MIRAI\'s'] };
  const branch = `mirai/ci-setup-${plan.digest.slice(0, 12)}`;
  const p = pushBranch(root, host.pushUrl, branch, commit.sha, genv, { helper: host.helper, ca: host.ca ?? null });
  if (!p.ok) {
    throw Object.assign(fail(`the push of ${branch} was refused: ${p.why}`, 'push-refused', pushRefusedHint(host.name, p.why)), { branch, sha: commit.sha });
  }
  const existing = host.findMr(branch);
  const mr = existing && existing.state === 'open' ? existing : host.openMr({ base: integration, head: branch, title: 'MIRAI CI check (mirai ci setup)', body: `MIRAI's CI check, set up by \`mirai ci setup\`: ${plan.owned.map((f) => `\`${f.path}\``).join(', ')}, its lock entries and your signed CI record (\`${recPath}\`).\n\nReview and merge it with \`mirai review-mr --ci ${'<number>'}\` (it checks the record and the files).\n` });
  const lines = [`pushed ${branch} and opened ${mr.url ?? `MR ${mr.number}`} into ${integration}`, `merge it with: mirai review-mr --ci ${mr.number}`];
  if (host.name !== 'gitlab') {
    let def = null;
    try {
      def = host.defaultBranch();
    } catch {
      def = null;
    }
    if (def && def !== integration) {
      lines.push(`GitHub runs the launcher from the default branch (${def}), not ${integration}: after the ${W} is merged, put the same file there:`);
      lines.push(`  git fetch origin ${integration} && git checkout ${def} && git checkout origin/${integration} -- ${LAUNCHER} && git commit -m "MIRAI launcher" -- ${LAUNCHER} && git push origin ${def}`);
      lines.push(`  (until then the check doesn't run: doctor shows "waiting for the default branch")`);
    } else if (!def) lines.push(`GitHub runs the launcher from the default branch: if that isn't ${integration}, put ${LAUNCHER} there too after the merge`);
  }
  for (const n of plan.notes) lines.push(n);
  say(`ci setup: ${branch}`);
  return { outcome: 'opened', branch, sha: commit.sha, mr, record: recPath, lines };
}
