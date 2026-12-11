import { wordsOfHost } from '../ship/words.js';
import { readFileSync } from 'node:fs';

import { MiraiError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { buildRecordPath, keepBuild } from '../agent/build.js';
import { prepareBranch } from '../agent/branch.js';
import { epicHost } from '../epic/branch.js';
import { registeredEpics, ticketFlow } from '../epic/flow.js';
import { grantRounds, ROUND_DEFAULTS } from '../loop/guard.js';
import { branchKeys } from '../sign/keys.js';
import { deriveTicketState } from '../status/derive.js';
import { clearBranch, lookupBranch } from '../store/branches.js';
import { commitOf, deleteBranchRef, fetchBranch, moveBranchRef, symbolicBranch, switchBranch, workTreeChanges } from '../store/git.js';
import { openStore } from '../store/home.js';
import { appendEvent, readJournal, ticketFacts } from '../store/journal.js';
import { readTicketStatus, signHumanMove } from '../store/tickets.js';
import { snapshot, trustedConfig } from '../trust/snapshot.js';

// Unit 53 (53-33): `mirai restart <T> [--replan]`, yours (a real terminal, your typed key). For a
// ticket in-progress, blocked, or built with its MR open (not landed): the old branch renamed
// locally to `<branch>-restart-<n>` (kept, never pushed); an open MR closed with a comment; a new
// branch from the latest base (the epic tip, or the integration branch); the approved plan stands,
// or --replan sends it back to ready-for-dev (the one re-plan); one fresh round budget granted.
// Your signed `ticket_restarted` line, and the move where the state changes.

const fail = (message, code, hint) => Object.assign(new MiraiError(message, EXIT.BLOCKED), { code, ...(hint ? { hint } : {}) });
export const RESTART_FROM = Object.freeze(['in-progress', 'blocked', 'built']);

export function restartCheck({ cwd, env, ticket, replan = false }) {
  const store = openStore({ cwd, env });
  const keys = branchKeys(store.checkout, store.branch, store.gitEnv);
  const { events } = readJournal(store, { keys });
  const current = readTicketStatus(store, ticket, { events });
  const facts = ticketFacts(events, ticket);
  const { state } = deriveTicketState(current?.status ?? null, facts);
  if (state === 'integrated') throw fail(`${ticket} is landed in its epic branch: a restart would rewrite what landed`, 'landed', `send it back instead: mirai review-mr ${ticket}, then s`);
  if (state === 'done') throw fail(`${ticket} is done: a change now is a new ticket`, 'done');
  if (!RESTART_FROM.includes(state)) throw fail(`${ticket} is ${state}: a restart is for a ticket in-progress, blocked or built`, 'not-restartable', `mirai show ${ticket}`);
  if (replan && (current?.status?.replans ?? 0) >= 1) throw fail(`${ticket} has had its one re-plan`, 'replan-used', `mirai restart ${ticket} (the plan stands), or mirai drop ${ticket}`);
  let last = null;
  try {
    last = JSON.parse(readFileSync(buildRecordPath(store, ticket), 'utf8'));
  } catch {
    last = null;
  }
  const branch = last?.branch;
  if (typeof branch !== 'string' || !commitOf(store.checkout, `refs/heads/${branch}`, store.gitEnv)) throw fail(`${ticket} has no branch MIRAI built here`, 'no-branch', `mirai show ${ticket}`);
  if (workTreeChanges(store.checkout, store.gitEnv).length) throw fail('the work tree has uncommitted changes', 'dirty-tree', 'commit or stash them first');
  return { store, keys, current, facts, state, last, branch };
}

export function restartTicket({ cwd, env, ticket, replan = false, note, signer, now = () => new Date(), hostOf = undefined }) {
  if (!signer) throw new TypeError('a restart is signed with your key');
  const c = restartCheck({ cwd, env, ticket, replan });
  const { store, current, facts, state, last, branch } = c;
  const root = store.checkout;
  const genv = store.gitEnv;
  const trust = snapshot({ cwd, env });
  const config = trustedConfig(trust);
  const text = note ?? `restarted from a clean branch${replan ? ', with a new plan' : ''}`;
  // The old branch, renamed locally and kept.
  let n = 1;
  while (commitOf(root, `refs/heads/${branch}-restart-${n}`, genv)) n++;
  const kept = `${branch}-restart-${n}`;
  const oldHead = commitOf(root, `refs/heads/${branch}`, genv);
  moveBranchRef(root, kept, oldHead, null, genv);
  if (symbolicBranch(root, 'HEAD', genv) === branch) switchBranch(root, kept, null, genv);
  deleteBranchRef(root, branch, oldHead, genv);
  for (const e of lookupBranch(store, branch).filter((x) => x.ticket === ticket)) clearBranch(store, { branch, creation_sha: e.creation_sha });
  // The open MR, closed with a comment.
  const notes = [];
  const host = epicHost({ store, env, config, ...(hostOf ? { hostOf } : {}) });
  if (facts.mr === 'open' && facts.number) {
    try {
      if (!host) throw new Error('the host can\'t be reached from here');
      host.comment(facts.number, `restarted from a clean branch; the next ${wordsOfHost(host).long} replaces this one`);
      host.closeMr(facts.number);
      appendEvent(store, { type: 'mr_closed', by: 'script', ticket });
    } catch (err) {
      notes.push(`${host ? wordsOfHost(host).long : 'it'} ${host ? wordsOfHost(host).ref(facts.number) : facts.number} wasn't closed (${String(err.message).slice(0, 160)}): close it on the host`);
    }
  }
  // The move, signed, where the state changes; the restart line; the rounds.
  const replans = (current?.status?.replans ?? 0) + (replan ? 1 : 0);
  const to = replan ? 'ready-for-dev' : 'in-progress';
  let seq = null;
  if (state !== to) {
    const move = state === 'blocked' ? { choice: replan ? 're-plan' : 'retry', note: text } : state === 'in-progress' ? { reason: 'plan-rejected' } : { note: text };
    seq = signHumanMove(store, signer, { ticket, state: to, note: text, ...(replans || current?.status?.replans !== undefined ? { replans } : {}) }, { expectSeq: current?.status?.seq ?? null, move });
  }
  const line = appendEvent(store, { type: 'ticket_restarted', by: 'human', ticket, old_branch: branch, new_branch: branch, replan }, { signer });
  const rounds = config.loop?.rounds ?? ROUND_DEFAULTS.rounds;
  grantRounds(store, ticket, { rounds, note: text, proof: line, now });
  // The new branch from the latest base, unless the plan is written again first.
  let made = null;
  if (!replan) {
    const f = ticketFlow({ store, trust, config, ticket });
    let epic = null;
    if (f.flow === 'epic' && f.epic) {
      const reg = registeredEpics(store).get(f.epic);
      if (reg) {
        if (host) {
          try {
            fetchBranch(root, host.pushUrl, reg.branch, genv, { helper: host.helper ?? null, ca: host.ca ?? null });
          } catch {
            // the local copy
          }
        }
        const tip = commitOf(root, `refs/remotes/origin/${reg.branch}`, genv) ?? commitOf(root, `refs/heads/${reg.branch}`, genv);
        if (tip) epic = { branch: reg.branch, tip };
      }
    }
    made = prepareBranch({ store, env, trust, config, keys: c.keys, signer: () => signer, ticket, ticketText: '', epic, now, branchOverride: branch });
    // A fresh build record: the new branch only (the old one's heads and fixes stay with the kept branch).
    keepBuild(store, ticket, { branch: made.branch, head: made.head, commit: made.head, step_base: made.head, base: made.base, code_base: made.codeBase, creation_sha: made.creationSha, plan_sha256: last.plan_sha256 ?? null, launch: null, outcome: 'restarted', why: null, restarted_from: kept, at: now().toISOString() });
  }
  return { ticket, kept, branch, state: to, seq, restartSeq: line, made, notes };
}
