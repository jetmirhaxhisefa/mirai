import { push } from '../store/push.js';
import { MiraiError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { commitFormat, identity, subjectFor } from '../agent/commit.js';
import { epicRecordPath, signEpicRecord, verifyEpicAt } from '../store/branch-record.js';
import { lookupBranch, registerBranch, ticketBranches } from '../store/branches.js';
import { commitOf, docsCommit, fetchBranch, ticketCommitOn, fetchHostIntegration, isAncestor, moveBranchRef, remoteHeads, remotes, symbolicBranch } from '../store/git.js';
import { appendEvent, miraiPushes, readJournal, ticketFacts } from '../store/journal.js';
import { readTicketStatus } from '../store/tickets.js';
import { hostFor } from '../ship/host.js';
import { epicTickets, ticketFlow } from './flow.js';
import { epicBlocked, syncEpic } from './sync.js';
import { epicChain, provenWith } from './chain.js';

// Unit 53 (53-6, 53-7; Jet's decision 2): the epic's branch. Made when the epic's first ticket
// starts (MIRAI 53's first ticket of it: tickets merged into the integration branch before 53 stay
// done, and the branch starts from the integration commit that holds them), from the trust root's
// integration commit, with a signed epic branch record as its first commit; registered in the store
// (kind epic) and pushed at once, so ticket MRs can target it. The commit is made on a private index
// (as the docs MR's), so your work tree and current branch are never touched. An existing epic
// branch is used only when it is registered, its record verifies, and its chain checks (53-25).
// The host's copy wins when it is ahead (MIRAI's lands move it there): the local branch is
// fast-forwarded to it; one that went another way is refused.

const refuse = (message, code, hint) => Object.assign(new MiraiError(message, EXIT.BLOCKED), { code, ...(hint ? { hint } : {}) });

// Returns { branch, tip, created, notes }. `host`: the host (pushUrl, helper, ca), or null (no
// push: refused for a new branch). `signer()`: as prepareBranch's.
// `proven`: the chain's proof check (provenWith by default; a stand-in in rehearsals).
// F290: what to do about a commit on an epic branch MIRAI can't account for. Only MIRAI's lands and
// syncs, a sync you accepted and the epic's records may be on it (src/epic/chain.js), so a revert
// can't take a commit out (it adds one more). Changes come in through the integration branch.
export const foreignHint = (branch, epic, integration) => `only MIRAI's lands and syncs, a sync you accepted (a merge of ${integration} you made: mirai epic sync ${epic} --accept) and the epic's records may be on ${branch}, so a revert won't help. To bring a change in: commit it to ${integration}, then mirai baseline, mirai epic sync ${epic}, mirai run ${epic}. A commit already on ${branch} has to leave it: reset ${branch} on the host to the last commit MIRAI accounts for (git log ${branch})`;

// The chain's refusal, for a build (ensureEpicBranch) and a plan (epicTipFor) alike: nothing when every
// commit up to `tip` is accounted for. The epic waits for your merge of the integration branch, and it
// is there: only your accept is missing (58j-S1: the accept died, and the run called your merge
// someone else's commit).
export function refuseForeign({ store, epic, branch, integration, tip, chain }) {
  if (chain.ok) return;
  const [first] = chain.foreign;
  if (chain.foreign.length === 1 && first.sync && first.sha === tip && epicBlocked(readJournal(store).events, epic)) {
    throw refuse(`${epic} waits for you: your merge of ${integration} (${tip.slice(0, 12)}) is on ${branch}, and you haven't accepted it yet`, 'epic-blocked', `mirai epic sync ${epic} --accept`);
  }
  throw refuse(`${branch} has a commit MIRAI can't account for (${first.sha.slice(0, 12)}: ${first.why})`, 'epic-branch-not-mirai', foreignHint(branch, epic, integration));
}

export function ensureEpicBranch({ store, env, trust, config, keys, signer, epic, branch, flow = 'epic', host = null, unattended = false, now = () => new Date(), proven = null }) {
  const root = store.checkout;
  const genv = store.gitEnv;
  const notes = [];
  if (host) {
    try {
      fetchBranch(root, host.pushUrl, branch, genv, { helper: host.helper ?? null, ca: host.ca ?? null });
    } catch {
      // not on the host yet (a new epic), or out of reach: the local refs decide below
    }
  }
  let local = commitOf(root, `refs/heads/${branch}`, genv);
  const remote = commitOf(root, `refs/remotes/origin/${branch}`, genv);
  if (local || remote) {
    if (remote && local !== remote) {
      if (!local || isAncestor(root, local, remote, genv)) {
        if (symbolicBranch(root, 'HEAD', genv) === branch) throw refuse(`the checkout is on ${branch}, which MIRAI must bring up to date`, 'on-epic-branch', `switch to ${trust.branch} first: mirai run switches by itself when the tree is clean`);
        moveBranchRef(root, branch, remote, local, genv);
        local = remote;
      } else if (!isAncestor(root, remote, local, genv)) throw refuse(`your ${branch} and the host's have both moved on`, 'epic-diverged', `look at both (git log ${branch} origin/${branch}); MIRAI never overwrites the host's epic branch`);
    }
    const registered = lookupBranch(store, branch).filter((e) => e.kind === 'epic' && e.ticket === epic && isAncestor(root, e.creation_sha, local, genv));
    const v = verifyEpicAt({ root, env: genv, branch, epic, keys, repoId: store.repoId });
    if (!v.ok) throw refuse(`${branch} isn't ${epic}'s MIRAI epic branch: ${v.reason}`, 'epic-branch-not-mirai', `look at it; rename or delete it yourself: git branch -m ${branch} <other>`);
    if (!registered.length) registerBranch(store, { branch, creation_sha: v.creationSha, ticket: epic, base_sha: v.record.base_sha, kind: 'epic', flow: v.record.flow });
    else if (registered.at(-1).creation_sha !== v.creationSha) throw refuse(`${branch}'s record isn't the one registered for it`, 'epic-branch-not-mirai');
    fetchHostIntegration(root, host, trust.branch, genv);
    const chain = epicChain({ store, epic, branch, keys, ref: local, integration: trust.baseSha, proven: proven ?? provenWith({ store, trust, config, keys }) });
    refuseForeign({ store, epic, branch, integration: trust.branch, tip: local, chain });
    // Made here, never pushed (a push that failed): pushed now.
    if (host && local && (!remote || (remote !== local && isAncestor(root, remote, local, genv)))) {
      const p = push({ store, host, branch, sha: local, what: 'epic-branch', item: epic });
      if (!p.ok) throw refuse(`the push of ${branch} was refused: ${p.why}`, 'epic-not-pushed', 'look at the branch on the host, then run it again');
    }
    return { branch, tip: local, created: false, flow: v.record.flow, notes };
  }
  if (!host) throw refuse(`${epic}'s epic branch ${branch} is made and pushed at its first ticket's start, and the host isn't set up here`, 'epic-not-pushed', 'check the remote and the host login (mirai doctor), then run it again');
  const key = signer();
  if (unattended && key.kind !== 'machine') throw refuse(`making ${branch} needs a key MIRAI may sign with unattended: the machine key isn't set up`, 'needs-terminal', 'mirai key new --machine, then publish it: mirai key publish (it proposes the key to the integration branch for review)');
  const who = identity(env, config);
  const record = signEpicRecord({ epic, branch, baseSha: trust.baseSha, flow, signer: key, repoId: store.repoId, now });
  const path = epicRecordPath(epic);
  const trailer = 'Mirai-Epic';
  const message = `${subjectFor({ ticket: epic, what: 'epic branch record', format: commitFormat({ config, store }) })}\n\n${trailer}: ${epic}\n`;
  const { sha } = docsCommit(root, genv, { parent: trust.baseSha, folder: `.mirai/records/${epic}`, files: [{ path, bytes: Buffer.from(`${JSON.stringify(record, null, 2)}\n`) }], message, ...who, keep: true });
  moveBranchRef(root, branch, sha, null, genv);
  registerBranch(store, { branch, creation_sha: sha, ticket: epic, base_sha: trust.baseSha, kind: 'epic', flow });
  appendEvent(store, { type: 'epic_branch_made', by: 'script', epic, branch, base_sha: trust.baseSha, flow });
  const p = push({ store, host, branch, sha, what: 'epic-branch', item: epic });
  if (!p.ok) throw refuse(`the push of ${branch} was refused: ${p.why}`, 'epic-not-pushed', 'look at the branch on the host, then run it again');
  notes.push(`made ${branch} from ${trust.branch} (${trust.baseSha.slice(0, 7)}) and pushed it`);
  return { branch, tip: sha, created: true, flow, notes };
}

// The host as MIRAI's pushes reach it (ship's), or null when it can't be set up here.
export function epicHost({ store, env, config, hostOf = hostFor }) {
  try {
    const remoteUrl = remotes(store.checkout, store.gitEnv).get('origin') ?? null;
    return hostOf({ config, remoteUrl, store, env, root: store.checkout });
  } catch {
    return null;
  }
}

// Before an epic-flow ticket's branch is made or used (53-6, 53-11): its epic branch, made or
// checked, at the host's latest tip. Returns null for a direct ticket, else { flow, epic, branch,
// release, tip, notes }.
export function epicFor({ store, env, trust, config, keys, signer, ticket, unattended = false, hostOf = hostFor, now = () => new Date(), proven = null }) {
  const f = ticketFlow({ store, trust, config, ticket });
  if (f.flow !== 'epic') return null;
  const host = epicHost({ store, env, config, hostOf });
  // 53-41: a ticket about to start waits while a sibling is in flight on another machine.
  if (host && !ticketBranches(store, ticket).length) {
    const busy = busyElsewhere({ store, trust, config, ticket, epic: f.epic, epicBranch: f.branch, host });
    if (busy) throw refuse(`${busy.ticket} is in progress on another machine (${busy.branch} is on the host, not landed in ${f.branch}): ${ticket} waits`, 'epic-busy', `${ticket} starts once ${busy.ticket} lands; run it again then (if ${busy.ticket} was given up, delete its branch on the host: git push origin --delete ${busy.branch})`);
  }
  const e = ensureEpicBranch({ store, env, trust, config, keys, signer, epic: f.epic, branch: f.branch, flow: 'epic', host, unattended, now, proven });
  let tip = e.tip;
  // 53-23: a ticket starts from an epic branch that holds the integration branch's latest commits.
  if (host && !ticketBranches(store, ticket).length) {
    const sync = syncEpic({ store, env, trust, config, epic: f.epic, branch: f.branch, host, proven });
    if (sync.outcome === 'foreign') throw refuse(`${f.branch} has a commit MIRAI can't account for (${sync.foreign[0].sha.slice(0, 12)}: ${sync.foreign[0].why})`, 'epic-branch-not-mirai', foreignHint(f.branch, f.epic, trust.branch));
    if (sync.outcome === 'blocked') throw refuse(`${f.epic} is blocked: ${trust.branch}'s new commits don't merge cleanly into ${f.branch}${sync.files?.length ? ` (${sync.files.slice(0, 5).join(', ')})` : ''}: ${ticket} waits`, 'epic-blocked', `merge ${trust.branch} into ${f.branch} yourself, resolve, push, then: mirai epic sync ${f.epic} --accept`);
    if (sync.outcome === 'synced') {
      tip = sync.mergeSha;
      e.notes.push(`merged ${trust.branch}'s new commits into ${f.branch} (${sync.mergeSha.slice(0, 7)})`);
    }
  }
  return { ...f, tip, notes: e.notes, host };
}

const IN_FLIGHT = new Set(['in-progress', 'in-review', 'blocked', 'taken-over']);

// Whether `name` is a branch the ticket pattern gives `ticket` (any slug).
export function ticketBranchOf(pattern, ticket, name) {
  const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = String(pattern).split(/(\{ticket\}|\{slug\})/).map((p) => (p === '{ticket}' ? esc(ticket) : p === '{slug}' ? '[a-z0-9-]+' : esc(p))).join('');
  return new RegExp(`^${re}$`).test(name);
}

// 53-41 (Jet: the MVP is team-ready): two laptops never work one epic at once. The host is the only
// place both see: a sibling's ticket branch there (every epic ticket's branch is pushed right after
// its record, at its start) that isn't landed in the epic branch is in flight elsewhere. A sibling
// this machine has in flight is left to 53-10's own rule. One `ls-remote --heads`, no paid plan.
// Returns { ticket, branch } or null.
export function busyElsewhere({ store, trust, config, ticket, epic, epicBranch, host }) {
  let heads;
  try {
    heads = remoteHeads(store.checkout, host.pushUrl, store.gitEnv, { helper: host.helper ?? null, ca: host.ca ?? null });
  } catch {
    return null; // out of reach: the start's own fetch says so
  }
  const tip = heads.get(epicBranch) ?? null;
  const pattern = config.git?.branch_pattern ?? 'feature/{ticket}-{slug}';
  const events = readJournal(store).events;
  for (const s of epicTickets({ store, trust, config, epic }).map((t) => t.key).filter((k) => k !== ticket)) {
    const local = readTicketStatus(store, s)?.status?.state ?? '';
    // In flight here (not another machine's), or given up or finished here: its branch left on the
    // host holds nothing (rehearsal: a dropped sibling's branch held the epic).
    if (IN_FLIGHT.has(local) || local === 'dropped' || local === 'done') continue;
    const facts = ticketFacts(events, s);
    if (facts.mr === 'merged') continue;
    for (const [name, sha] of heads) {
      if (!ticketBranchOf(pattern, s, name)) continue;
      // Pushed from here: a ticket of this laptop that started over (58j, S4), not another machine's.
      if (miraiPushes(events, s, name).has(sha)) continue;
      if (tip && commitOf(store.checkout, sha, store.gitEnv) && isAncestor(store.checkout, sha, tip, store.gitEnv)) continue;
      return { ticket: s, branch: name };
    }
  }
  return null;
}

// Unit 55 (55-35, C12): a lone or direct ticket is claimed on the host too. Before its branch is
// made here, a branch of that ticket on the host that this laptop didn't push (no branch of it in
// this store's registry) is another machine's: { ticket, branch } or null. One `ls-remote --heads`.
export function ticketBusyElsewhere({ store, config, ticket, host }) {
  if (!host || ticketBranches(store, ticket).length) return null;
  let heads;
  try {
    heads = remoteHeads(store.checkout, host.pushUrl, store.gitEnv, { helper: host.helper ?? null, ca: host.ca ?? null });
  } catch {
    return null;
  }
  const pattern = config.git?.branch_pattern ?? 'feature/{ticket}-{slug}';
  // Its start, pushed from here before a new attempt put the branch away, is this laptop's own (S4).
  const { events } = readJournal(store);
  for (const [name, sha] of heads) if (ticketBranchOf(pattern, ticket, name) && !miraiPushes(events, ticket, name).has(sha)) return { ticket, branch: name };
  return null;
}

// Unit 55 (R4, 2026-12-13): a ticket another machine already built and landed. Before its branch is
// made here (no branch of it in this store), a MIRAI commit of that ticket (its `Mirai-Ticket:`
// trailer) on the epic branch's tip or on the integration branch means it was built elsewhere:
// { ticket, ref, sha } or null. Building it again would only repeat the work (its red tests now pass).
export function landedElsewhere({ store, ticket, refs }) {
  if (ticketBranches(store, ticket).length) return null;
  for (const { ref, name } of refs) {
    if (!ref) continue;
    const sha = ticketCommitOn(store.checkout, ref, ticket, store.gitEnv);
    if (sha) return { ticket, ref: name, sha };
  }
  return null;
}

export const landedElsewhereRefusal = (l) => refuse(`${l.ticket} was already built on another machine (its commit ${l.sha.slice(0, 7)} is on ${l.ref}): skipped`, 'landed-elsewhere', `on this laptop it isn't needed any more: mirai drop ${l.ticket}`);

export const ticketBusyRefusal = (busy) => refuse(`${busy.ticket} is in progress on another machine (${busy.branch}): skipped`, 'ticket-busy', `if it was given up there, delete its branch on the host: git push origin --delete ${busy.branch}; then mirai run ${busy.ticket}`);

// 53-41: an epic ticket's branch is on the host from its start (its record commit), so other
// machines see it in flight. A plain push: never forced.
export function pushStart({ store, host, branch, sha, ticket }) {
  if (!host) return false;
  return push({ store, host, branch, sha, what: 'start', ticket }).ok;
}
