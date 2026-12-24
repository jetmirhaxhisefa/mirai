import { MiraiError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { codeMapPaths, isTestPath } from '../lint/checks.js';
import { hostFor } from '../ship/host.js';
import { verifyEpicAt } from '../store/branch-record.js';
import { lookupBranch } from '../store/branches.js';
import { catBlobs, changedNames, commitOf, deleteBranchRef, fetchBranch, fetchHostIntegration, HOST_INTEGRATION_REF, isAncestor, lsTree, switchBranch, symbolicBranch, ticketCommitOn, workTreeChanges } from '../store/git.js';
import { readTicketStatus } from '../store/tickets.js';
import { epicHost, foreignHint } from './branch.js';
import { epicChain, provenWith } from './chain.js';
import { epicTickets, ticketFlow } from './flow.js';

// Unit 58j (58j-P3, F296): the epic's landed code for the plan step, read only. The build's epicFor
// makes, moves, syncs and pushes the epic branch; this changes none of that: no branch, no push, no
// journal line, no register entry (its fetch goes to a private ref). What it gives is code: the
// checkout, the file list, the test names. Config, rules, keys, template, documents and the ticket
// stay the integration commit's (53-8).

const refuse = (message, code, hint) => Object.assign(new MiraiError(message, EXIT.BLOCKED), { code, ...(hint ? { hint } : {}) });

// The epic branch's tip for `ticket`, every commit of it accounted for: { epic, branch, tip }; tip
// null when the epic has no branch yet; null for a ticket outside the epic flow.
export function epicTipFor({ store, env, trust, config, keys, ticket, hostOf = hostFor, proven = null }) {
  const f = ticketFlow({ store, trust, config, ticket });
  if (f.flow !== 'epic') return null;
  const root = store.checkout;
  const genv = store.gitEnv;
  const { epic, branch } = f;
  const host = epicHost({ store, env, config, hostOf });
  let remote = null;
  try {
    if (host) remote = fetchBranch(root, host.pushUrl, branch, genv, { helper: host.helper ?? null, ca: host.ca ?? null, into: HOST_INTEGRATION_REF(branch) });
  } catch {
    // not on the host yet, or out of reach: the refs here decide
  }
  remote ??= commitOf(root, `refs/remotes/origin/${branch}`, genv);
  const local = commitOf(root, `refs/heads/${branch}`, genv);
  if (local && remote && !isAncestor(root, local, remote, genv) && !isAncestor(root, remote, local, genv)) throw refuse(`your ${branch} and the host's have both moved on`, 'epic-diverged', `look at both (git log ${branch}); MIRAI never overwrites the host's epic branch`);
  const tip = local && remote ? (isAncestor(root, local, remote, genv) ? remote : local) : remote ?? local;
  const known = lookupBranch(store, branch).filter((e) => e.kind === 'epic' && e.ticket === epic);
  if (!tip) {
    if (known.length) throw refuse(`${branch} can't be read here or on the host`, 'fetch-failed', 'check the host login (mirai doctor), then run it again');
    return { epic, branch, tip: null };
  }
  const v = verifyEpicAt({ root, env: genv, branch, epic, keys, repoId: store.repoId, ref: tip });
  if (!v.ok) throw refuse(`${branch} isn't ${epic}'s MIRAI epic branch: ${v.reason}`, 'epic-branch-not-mirai', 'look at it; rename or delete it yourself');
  if (known.length && known.at(-1).creation_sha !== v.creationSha) throw refuse(`${branch}'s record isn't the one registered for it`, 'epic-branch-not-mirai');
  fetchHostIntegration(root, host, trust.branch, genv);
  const chain = epicChain({ store, epic, branch, keys, ref: tip, integration: trust.baseSha, proven: proven ?? provenWith({ store, trust, config, keys }) });
  if (!chain.ok) throw refuse(`${branch} has a commit MIRAI can't account for (${chain.foreign[0].sha.slice(0, 12)}: ${chain.foreign[0].why})`, 'epic-branch-not-mirai', foreignHint(branch, epic, trust.branch));
  return { epic, branch, tip };
}

// The checkout at exactly `sha` for a read-only launch, on a private branch that goes again:
// { check, back }. `check()`, before and after a launch: HEAD is still that commit and the tree has
// no change, else `base-moved`. `back()`: the checkout as it was.
export function checkoutAt({ store, sha, name }) {
  const root = store.checkout;
  const genv = store.gitEnv;
  const work = `mirai/${name}`;
  const here = symbolicBranch(root, 'HEAD', genv);
  const changes = workTreeChanges(root, genv);
  if (changes.length) throw refuse(`the work tree has ${changes.length} uncommitted change(s), which switching to the epic's code would carry over`, 'dirty-tree', 'commit or stash them first');
  switchBranch(root, work, sha, genv);
  return {
    check() {
      if (commitOf(root, 'HEAD', genv) !== sha || workTreeChanges(root, genv).length) throw refuse(`the checkout isn't at the epic's commit ${sha.slice(0, 12)} any more, so what this step read isn't what it was given`, 'base-moved', 'look at git status, then run it again');
    },
    back() {
      switchBranch(root, here && here !== work ? here : store.branch, null, genv);
      const w = commitOf(root, `refs/heads/${work}`, genv);
      if (w) deleteBranchRef(root, work, w, genv);
    },
  };
}

// The tests at `commit` that name one of `files` (its name without the extension, as a whole word):
// [{ test, names }], at most `max`. A name every project has says nothing and isn't looked for.
const COMMON = new Set(['index', 'main', 'app', 'mod', 'init', '__init__', 'readme', 'package', 'config', 'routes', 'web', 'api']);
export function testsNaming({ store, commit, files, max = 50 }) {
  const names = [...new Set(files.map((f) => f.split('/').at(-1).replace(/\..*$/, '')).filter((n) => /^\w{3,}$/.test(n) && !COMMON.has(n.toLowerCase())))];
  if (!names.length) return [];
  const root = store.checkout;
  const entries = (lsTree(root, commit, '.', store.gitEnv, { recursive: true, sizes: true }) ?? []).filter((e) => e.type === 'blob' && e.mode !== '120000' && e.size !== null && e.size <= 256 * 1024 && isTestPath(e.path)).slice(0, 5000);
  const blobs = catBlobs(root, entries.map((e) => e.sha), store.gitEnv, { maxBytes: 256 * 1024, maxTotal: entries.reduce((n, e) => n + e.size, 0) + 1024 });
  const out = [];
  for (const e of entries) {
    const text = blobs.get(e.sha)?.toString('utf8') ?? '';
    const hit = names.filter((n) => new RegExp(`(?<!\\w)${n}(?!\\w)`).test(text));
    if (hit.length) out.push({ test: e.path, names: hit });
    if (out.length === max) break;
  }
  return out;
}

// What the planner gets beside the checkout: the epic's other tickets (state, after, files; `plan`:
// a ticket's approved plan text, or null) and the tests that name this ticket's likely files.
export function epicNow({ store, trust, config, ticket, epic, branch, tip, plan = () => null }) {
  const all = epicTickets({ store, trust, config, epic });
  const state = (key) => {
    const s = readTicketStatus(store, key)?.status?.state ?? 'not started';
    return ['integrated', 'done'].includes(s) || (tip && ticketCommitOn(store.checkout, tip, key, store.gitEnv)) ? 'landed' : s;
  };
  const same = (t) => t.key.toLowerCase() === ticket.toLowerCase();
  const tickets = all.filter((t) => !same(t)).map((t) => {
    const p = plan(t.key);
    return { ticket: t.key, title: t.title, state: state(t.key), after: t.after, files_likely: t.files, ...(p ? { planned_files: codeMapPaths(p, ['add', 'change', 'remove']) } : {}) };
  });
  return { epic, branch, commit: tip, tickets, tests_naming: tip ? testsNaming({ store, commit: tip, files: all.find(same)?.files ?? [] }) : [] };
}

// F297: whether the epic moved under an approved plan: { files } (its Code map's files that changed
// between the commit it was planned on and `start`; null when that commit is gone), or null.
export function overtakenBy({ store, plan, plannedOn, start }) {
  if (!plannedOn || !start || plannedOn === start) return null;
  const changed = commitOf(store.checkout, plannedOn, store.gitEnv) ? changedNames(store.checkout, plannedOn, start, store.gitEnv) : null;
  if (!changed) return { files: null };
  const mine = new Set(codeMapPaths(plan));
  const files = changed.filter((f) => mine.has(f));
  return files.length ? { files } : null;
}
