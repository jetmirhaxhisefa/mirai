import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { push } from '../store/push.js';
import { readBuild } from '../store/attempt.js';
import { MiraiError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { keepBuild } from '../agent/build.js';
import { commitStep, identity } from '../agent/commit.js';
import { reviewPath, reviewsOf } from '../agent/review.js';
import { moveConfirmedRed } from '../agent/unlock.js';
import { epicHost } from '../epic/branch.js';
import { ticketFlow } from '../epic/flow.js';
import { grantRebaseRound } from '../loop/guard.js';
import { parkTicket } from '../loop/park.js';
import { sentBackStart, writeSentBack, sentBacksOf } from '../sendback/record.js';
import { hostFor } from '../ship/host.js';
import { loadRecordSigner } from '../sign/signer.js';
import { branchKeys } from '../sign/keys.js';
import { branchRecordText, recordPath, signBranchRecord, ticketStart, verifyBranchAt } from '../store/branch-record.js';
import { atomicWrite, ensurePrivateDir } from '../store/files.js';
import { applyThreeWay, remoteHeads, changedNames, cherryPick, codePatch, commitOf, fetchBranch, isAncestor, miraiRefsUnder, patchIdOf, resetTo, revList, setRef, switchBranch, symbolicBranch, workTreeChanges } from '../store/git.js';
import { endMove, startMove } from '../store/moving.js';
import { handedCommit, isHanded } from '../agent/qa-records.js';
import { openStore } from '../store/home.js';
import { appendEvent, readJournal, ticketFacts } from '../store/journal.js';
import { readTicketStatus, writeTicketStatus } from '../store/tickets.js';
import { snapshot, trustedConfig } from '../trust/snapshot.js';
import { mkdirSync, writeFileSync } from 'node:fs';

// Unit 53 (53-19 to 53-22; F79): a ticket whose base moved (the epic tip, after a land, a sync or a
// fix round; the integration branch for a direct ticket) is replayed onto the latest base by MIRAI,
// never by an agent: the signed branch record made again on the new tip with the new parent (its
// first `created_at` kept), then the ticket's own commits cherry-picked (MIRAI's records left
// behind: the proofs no longer hold). This is `git rebase --onto <new> <parent> <branch>` done one
// commit at a time, so the record stays the branch's first commit (a deviation, in test-results).
// - Clean, the same patch (git's patch id): the review stands, copied to the new commit; QA runs
//   again (the app under the ticket changed); the checks run again with the proofs.
// - Clean, another patch: Rex reviews again, then QA, then the proofs.
// - A conflict: one attempt (Jet). The ticket's patch applied with a three-way merge on the new
//   tip, committed with its conflict markers (locally only, never pushed: 56b, F160), and Kai gets
//   ONE launch to resolve it, granted its
//   own round (`rebase_grant`). Then the checks, Rex's full review, Ivy's QA. Any failure on the way
//   parks the ticket `rebase-conflict`, naming the step (attemptFailed, called by the run).
// The head before is kept locally as refs/mirai/pre-rebase/<ticket>/<n>.

const refuse = (message, code, hint) => Object.assign(new MiraiError(message, EXIT.BLOCKED), { code, ...(hint ? { hint } : {}) });
const ATTEMPT = 'rebase-attempt.json';
export const attemptPath = (store, ticket) => join(store.dir, 'tickets', ticket, ATTEMPT);

export function readAttempt(store, ticket) {
  try {
    return JSON.parse(readFileSync(attemptPath(store, ticket), 'utf8'));
  } catch {
    return null;
  }
}
export function clearAttempt(store, ticket) {
  rmSync(attemptPath(store, ticket), { force: true });
}

// The ticket's own commits after its record: those that change more than MIRAI's records.
function ownCommits(root, creationSha, head, env) {
  const all = revList(root, `${creationSha}..${head}`, env, { reverse: true, firstParent: true }) ?? [];
  return all.filter((c) => {
    const parent = commitOf(root, `${c}^1`, env);
    const names = parent ? changedNames(root, parent, c, env) ?? [] : [];
    return !(names.length && names.every((n) => n.startsWith('.mirai/records/')));
  });
}

// The pre-rebase refs kept for the ticket so far.
// F302: counted from git (loose or packed refs), not from .git's files: once git packed them, the
// next rebase asked for a number that existed and failed (git-failed).
function preRebaseCount(store, ticket) {
  return miraiRefsUnder(store.checkout, `refs/mirai/pre-rebase/${ticket}/`, store.gitEnv).length;
}

// The latest base a ticket should sit on: the host's epic tip, or the integration commit.
export function latestBase({ store, env, trust, config, ticket, hostOf = hostFor, flowOf = ticketFlow }) {
  const flow = flowOf({ store, trust, config, ticket });
  if (flow.flow !== 'epic') return { flow, onto: trust.baseSha };
  const host = epicHost({ store, env, config, hostOf });
  if (host) {
    try {
      fetchBranch(store.checkout, host.pushUrl, flow.branch, store.gitEnv, { helper: host.helper ?? null, ca: host.ca ?? null });
    } catch {
      // the local copy below
    }
  }
  return { flow, onto: commitOf(store.checkout, `refs/remotes/origin/${flow.branch}`, store.gitEnv) ?? commitOf(store.checkout, `refs/heads/${flow.branch}`, store.gitEnv) };
}

// Returns { ticket, outcome: 'unchanged' | 'rebased' | 'attempted', patchSame?, files?, head }.
export async function rebaseTicket({ cwd, env, ticket, hostOf = hostFor, now = () => new Date(), flowOf = ticketFlow }) {
  const store = openStore({ cwd, env });
  const root = store.checkout;
  const genv = store.gitEnv;
  const trust = snapshot({ cwd, env });
  const config = trustedConfig(trust);
  const keys = branchKeys(root, store.branch, genv);
  const last = readBuild(store, ticket);
  const branch = last?.branch;
  if (typeof branch !== 'string') throw refuse(`${ticket} has no branch MIRAI built`, 'no-branch');
  const head = commitOf(root, `refs/heads/${branch}`, genv);
  if (!head) throw refuse(`${branch} isn't here`, 'no-branch');
  const { flow, onto } = latestBase({ store, env, trust, config, ticket, hostOf, flowOf });
  if (!onto) throw refuse(`${ticket}'s base can't be found`, 'no-base');
  const start = ticketStart({ root, env: genv, ticket, head, keys, repoId: store.repoId, integration: trust.baseSha });
  const oldParent = start.base;
  if (oldParent === onto || isAncestor(root, onto, oldParent, genv)) return { ticket, outcome: 'unchanged', head };
  const v = verifyBranchAt({ root, env: genv, branch, keys, repoId: store.repoId });
  if (!v.ok || v.record.ticket !== ticket) throw refuse(`${branch} isn't ${ticket}'s MIRAI branch: ${v.ok ? v.record.ticket : v.reason}`, 'branch-not-mirai');
  const changes = workTreeChanges(root, genv);
  if (changes.length) throw refuse(`the work tree has ${changes.length} uncommitted change(s); MIRAI rebases only a clean tree`, 'dirty-tree', 'commit or stash them, then run it again');
  const signer = loadRecordSigner(env, store);
  const commits = ownCommits(root, v.creationSha, head, genv);
  const oldCode = commits.length ? commits.at(-1) : v.creationSha;
  const n = preRebaseCount(store, ticket) + 1;
  setRef(root, `refs/mirai/pre-rebase/${ticket}/${n}`, head, genv, { create: true });
  if (symbolicBranch(root, 'HEAD', genv) !== branch) switchBranch(root, branch, null, genv);
  startMove(store, ticket, { branch, from: head, kind: 'rebase' });
  resetTo(root, onto, genv);
  // The record again, at the new tip, with the new parent; its first time kept as `created_at`,
  // the signature dated now (54-62).
  const parent = flow.flow === 'epic' ? { kind: 'epic', branch: flow.branch, sha: onto } : null;
  const round = v.record.round ?? null;
  const record = signBranchRecord({ ticket, branch, baseSha: flow.flow === 'epic' ? trust.baseSha : onto, parent, round, signer, repoId: store.repoId, now, createdAt: v.record.created_at });
  mkdirSync(join(root, '.mirai', 'records', ticket, ...(round ? [round] : [])), { recursive: true });
  writeFileSync(join(root, recordPath(ticket, round)), branchRecordText(record));
  const creation = commitStep({ store, env, config, ticket, what: 'branch record' });
  const committer = identity(env, config).committer;
  let clean = true;
  for (const c of commits) {
    if (!cherryPick(root, c, genv, { committer }).ok) {
      clean = false;
      break;
    }
  }
  // Before the build record, so a crash in between loses nothing (an old head counts nowhere).
  const movedTo = (to) => moveConfirmedRed(store, ticket, { onBranch: (c) => isAncestor(root, c, head, genv), to });
  if (clean) {
    const newHead = commitOf(root, 'HEAD', genv);
    movedTo(newHead);
    const before = patchIdOf(root, oldParent, oldCode, genv);
    const patchSame = before !== null && before === patchIdOf(root, onto, newHead, genv);
    if (patchSame) copyReview(store, ticket, last, newHead, now);
    // A shipped ticket is worked on again: until its new head is shipped it isn't `built`, or a QA
    // finding on it could move nothing (58j-S1, seed 106).
    const st = readTicketStatus(store, ticket)?.status ?? null;
    if (st?.state === 'in-review' && ticketFacts(readJournal(store).events, ticket).mr === 'open') {
      writeTicketStatus(store, { ticket, state: 'in-progress' }, { expectSeq: st.seq, move: { choice: 'base-moved' } });
      writeTicketStatus(store, { ticket, state: 'in-review' }, { expectSeq: readTicketStatus(store, ticket).status.seq });
    }
    keepBuild(store, ticket, { ...last, head: newHead, commit: newHead, step_base: newHead, creation_sha: creation, ...(flow.flow === 'epic' ? { code_base: onto } : { base: onto }), rebased: { from: head, onto, n, to: newHead, patch_same: patchSame }, handed_at: last.handed_at ?? last.at, moved_from: [...(last.moved_from ?? []), handedCommit(last) ?? head].slice(-20), ...keptOutcome(last, now), ...startsAt(last, head, newHead) });
    endMove(store, ticket);
    // F308: the push first, so the line says whether it pushed (ship and handover count only a push).
    const lease = pushRebased({ store, env, config, ticket, branch, oldHead: head, newHead, hostOf });
    appendEvent(store, { type: 'rebased', by: 'script', ticket, from_parent: oldParent, to_parent: onto, old_head: head, new_head: newHead, clean: true, patch_same: patchSame, pushed: lease !== null });
    return { ticket, outcome: 'rebased', patchSame, head: newHead, from: head, onto, lease };
  }
  // The conflict attempt (53-21): the ticket's whole patch, three-way, on the record's commit.
  resetTo(root, creation, genv);
  const applied = applyThreeWay(root, codePatch(root, oldParent, oldCode, genv), genv);
  const files = applied.conflicted.length ? applied.conflicted : (changedNames(root, oldParent, oldCode, genv) ?? []).slice(0, 30);
  const conflictHead = commitStep({ store, env, config, ticket, what: `the change on the latest ${flow.flow === 'epic' ? flow.branch : store.branch}, with conflicts to resolve`, body: `Conflicts in: ${files.join(', ')}` }) ?? creation;
  movedTo(conflictHead);
  const status = readTicketStatus(store, ticket)?.status ?? null;
  if (status && status.state !== 'in-progress') writeTicketStatus(store, { ticket, state: 'in-progress' }, { expectSeq: status.seq, move: { choice: 'base-moved' } });
  const grant = appendEvent(store, { type: 'rebase_grant', by: 'script', ticket, round: n });
  grantRebaseRound(store, ticket, { seq: grant, now });
  const where = flow.flow === 'epic' ? flow.branch : store.branch;
  const k = (sentBacksOf(store, ticket).at(-1)?.n ?? 0) + 1;
  writeSentBack(store, ticket, k, {
    ticket, round: k, at: now().toISOString(), branch, commit: conflictHead, launch: last.launch ?? null, conflict: true, onto: where, note: `doesn't apply cleanly on the latest ${where}`,
    findings: files.map((f, i) => ({ id: `C-${i + 1}`, source: 'reviewer', category: 'rebase-conflict', file: f, claim: `your change doesn't apply cleanly here on the latest ${where}: resolve the conflict markers so the plan's intent holds; the other side's change is in the tip` })),
  });
  // A round that was cut short, or whose checks failed, starts with the conflict now, not where it was.
  const conflict = sentBackStart(store, ticket, { ...last, outcome: 'handed-over', head: conflictHead, commit: conflictHead });
  keepBuild(store, ticket, { ...last, head: conflictHead, commit: conflictHead, step_base: conflictHead, creation_sha: creation, ...(flow.flow === 'epic' ? { code_base: onto } : { base: onto }), rebased: { from: head, onto, n, to: conflictHead, conflict: true }, ...keptOutcome(last, now), ...(FINISHED_BUILD.includes(last.outcome) ? {} : { review_from: conflict, fix_from: null, fix_from_prev: null, ...(last.outcome === 'checks-failed' ? { outcome: 'again' } : {}) }) });
  endMove(store, ticket);
  ensurePrivateDir(join(store.dir, 'tickets', ticket));
  atomicWrite(attemptPath(store, ticket), `${JSON.stringify({ ticket, n, from: head, onto, files, pre_rebase: `refs/mirai/pre-rebase/${ticket}/${n}`, at: now().toISOString(), kai: false }, null, 2)}\n`);
  appendEvent(store, { type: 'rebased', by: 'script', ticket, from_parent: oldParent, to_parent: onto, old_head: head, new_head: conflictHead, clean: false, patch_same: false });
  // Unit 56b (F160): the attempt's commit, with its conflict markers, stays local: no push. The host
  // keeps MIRAI's push from before the rebase; when the attempt passes, ship (or a handover) pushes
  // the resolved head under the lease rule it already has (the host at MIRAI's last push). A failed
  // attempt parks with the host unchanged.
  return { ticket, outcome: 'attempted', files, head: conflictHead, from: head, onto, lease: null };
}

// A clean rebase of the same patch: Rex's last pass stands, copied to the new commit (no launch).
function copyReview(store, ticket, last, newHead, now) {
  const latest = reviewsOf(store, ticket).at(-1);
  if (!latest || latest.record.outcome !== 'pass' || latest.record.complete !== true) return;
  // A pass from before a fix round says nothing about the fix: it goes to review.
  if (!isHanded(last, latest.record.commit)) return;
  const n = latest.n + 1;
  atomicWrite(reviewPath(store, ticket, n), `${JSON.stringify({ ...latest.record, commit: newHead, rebased_from: { review: latest.n, commit: latest.record.commit }, at: now().toISOString() }, null, 2)}\n`);
}

// 53-21: a step of the conflict attempt failed (Kai's handover not green, a red check, a blocking
// finding, a QA FAIL): the ticket parks `rebase-conflict`, naming the step and the files; no further
// fix rounds inside the attempt. Returns the park's note.
export function attemptFailed(store, ticket, step, why = null) {
  const a = readAttempt(store, ticket);
  if (!a) return null;
  const note = `the conflict attempt on the latest base failed at ${step}${why ? ` (${String(why).slice(0, 160)})` : ''}; files: ${a.files.slice(0, 8).join(', ')}; the head before is ${a.pre_rebase}`;
  parkTicket(store, ticket, { reason: 'rebase-conflict', why: note, evidence: [`tickets/${ticket}/${ATTEMPT}`] });
  clearAttempt(store, ticket);
  return note;
}

export const attemptOpen = (store, ticket) => existsSync(attemptPath(store, ticket));

// The rebased branch on the host (53-20): only over MIRAI's own last push (a commit in the old
// head's history), with --force-with-lease naming it; a branch someone else moved is left alone,
// and ship says so. Returns the lease, or null when nothing was pushed.
function pushRebased({ store, env, config, ticket, branch, oldHead, newHead, hostOf }) {
  const host = epicHost({ store, env, config, hostOf });
  if (!host) return null;
  let there = null;
  try {
    there = remoteHeads(store.checkout, host.pushUrl, store.gitEnv, { helper: host.helper ?? null, ca: host.ca ?? null }).get(branch) ?? null;
  } catch {
    return null;
  }
  if (!there || !commitOf(store.checkout, there, store.gitEnv) || !isAncestor(store.checkout, there, oldHead, store.gitEnv)) return null;
  const p = push({ store, host, branch, sha: newHead, what: 'rebase', ticket, lease: there });
  return p.ok ? there : null;
}

// 53-21: what a step's outcome means inside the conflict attempt: the step name that failed, or null.
// Kai's launch is one: a second fix round in the attempt fails it before it starts.
export function attemptStep(step, r) {
  const o = r?.outcome;
  if (step === 'fix') return o === 'handed-over' ? null : o === 'checks-failed' ? 'checks' : 'kai';
  if (step === 'review') return o === 'pass' ? null : 'review';
  if (step === 'qa') return o === 'pass' ? null : 'qa';
  if (step === 'e2e') return o === 'written' ? null : 'e2e';
  if (step === 'proofs') return o === 'recorded' ? null : 'checks';
  return null;
}
export function markKai(store, ticket) {
  const a = readAttempt(store, ticket);
  if (a) atomicWrite(attemptPath(store, ticket), `${JSON.stringify({ ...a, kai: true }, null, 2)}\n`);
}

// Where a cut-short fix round starts (`review_from`, `fix_from`) moves with the branch: at the old commit
// every later round was refused as build-moved (58j-S1, seed 402).
function startsAt(last, head, newHead) {
  const out = {};
  for (const k of ['review_from', 'fix_from', 'fix_from_prev']) if (last[k]?.commit && [head, last.commit, last.head].includes(last[k].commit)) out[k] = { ...last[k], commit: newHead };
  return out;
}

// F286, F302: a rebase moves a build's commits, never its outcome. A finished build (handed over) is
// handed over again with the rebased commits, dated now; every other outcome (blocked, red-confirmed,
// one added later) keeps its outcome, why and time as they are, so unfinished work never reads as
// finished (a hand-over goes on to review and land). Only an outcome named here counts as finished.
export const FINISHED_BUILD = Object.freeze(['handed-over']);
export const keptOutcome = (last, now) => (FINISHED_BUILD.includes(last?.outcome) ? { outcome: last.outcome, why: null, at: now().toISOString() } : { outcome: last?.outcome ?? null, why: last?.why ?? null, at: last?.at ?? null });

// 53-22 (F79): whether a ticket picked up again (a resume, a new run, an unpark) sits on an old
// base: it has a branch MIRAI built, it isn't merged, and the latest base isn't in its history.
export function baseMoved({ cwd, env, store, ticket, hostOf = hostFor, flowOf = ticketFlow }) {
  try {
    const state = readTicketStatus(store, ticket)?.status?.state ?? null;
    if (!['in-progress', 'in-review'].includes(state)) return false;
    const last = readBuild(store, ticket);
    const head = typeof last?.branch === 'string' ? commitOf(store.checkout, `refs/heads/${last.branch}`, store.gitEnv) : null;
    if (!head) return false;
    const trust = snapshot({ cwd, env });
    const config = trustedConfig(trust);
    const keys = branchKeys(store.checkout, store.branch, store.gitEnv);
    const { onto } = latestBase({ store, env, trust, config, ticket, hostOf, flowOf });
    if (!onto) return false;
    const parent = ticketStart({ root: store.checkout, env: store.gitEnv, ticket, head, keys, repoId: store.repoId, integration: trust.baseSha }).base;
    if (parent === onto || isAncestor(store.checkout, onto, parent, store.gitEnv)) return false;
    // Only MIRAI's own files or documents moved (a key committed, a ticket file): nothing the
    // ticket's code or checks read, so no rebase (and no new baseline needed for it).
    const docsRoot = config.docs?.root ?? 'docs/mirai';
    const moved = changedNames(store.checkout, parent, onto, store.gitEnv);
    return !Array.isArray(moved) || moved.some((n) => !n.startsWith('.mirai/') && n !== docsRoot && !n.startsWith(`${docsRoot}/`));
  } catch {
    return false;
  }
}
