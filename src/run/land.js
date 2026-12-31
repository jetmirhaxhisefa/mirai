import { defaultSleep } from './pause.js';
import { readBuild } from '../store/attempt.js';
import { localVerify } from '../ci/gate.js';

import { MiraiError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { builtPlanHolds } from '../agent/build.js';
import { epicHost } from '../epic/branch.js';
import { epicChain, provenWith } from '../epic/chain.js';
import { ticketFlow } from '../epic/flow.js';
import { ensureEpicMr } from '../epic/mr.js';
import { checkProofs } from '../proofs/check.js';
import { mergeSettingsProblem } from '../review/merge.js';
import { hostFor } from '../ship/host.js';
import { loadRecordSigner, machineReady } from '../sign/signer.js';
import { branchKeys } from '../sign/keys.js';
import { ticketStart } from '../store/branch-record.js';
import { changedNames, commitOf, fetchBranch, fetchHostIntegration, isAncestor, moveBranchRef, resetTo, symbolicBranch, treeId } from '../store/git.js';
import { openStore } from '../store/home.js';
import { appendEvent, readJournal, ticketFacts } from '../store/journal.js';
import { readTicketStatus } from '../store/tickets.js';
import { protectionRules } from '../trust/protected.js';
import { snapshot, trustedConfig, trustedRegistry } from '../trust/snapshot.js';
import { wordsOfHost } from '../ship/words.js';
import { matches } from '../util/glob.js';

// Unit 53 (53-14 to 53-19; Jet's decision 2, the safety rule): MIRAI lands a proven ticket into
// its epic branch. It merges only when every condition holds at one head H, MIRAI's last push,
// which is also the MR's head on the host and the local branch's head:
//   1. checkProofs passes at H, with the parent equal to the host's epic tip;
//   2. the gate proof's head is H's code commit and its base the parent (the checks ran on that
//      exact code and base);
//   3. the review and QA proofs pass, bound to the same code hash;
//   4. the host says the MR is open and mergeable, and CI on H isn't failed or pending;
//   5. the ticket's diff from its parent leaves MIRAI's own files alone (53-9);
//   6. the machine key is on this Mac, committed on the integration branch and not revoked.
// Then a `landed` line signed with the machine key (MIRAI's act, never yours), the host's merge
// pinned to H with a merge commit (never squash), `mr_merged` into the epic, the ticket's branch
// deleted on the host, and the local epic branch fast-forwarded. No clock or night window is read
// to decide anything (53-40): `now` and `sleep` only pace the CI wait.

// Unit 54 (C10, 54-12): MIRAI's CI files too (the launcher, the test workflow, .mirai/ci/**).
export const OWN_FILES = Object.freeze(['.mirai/keys/**', '.mirai/framework/**', '.mirai/mirai.lock', '.mirai/ci/**', '.github/workflows/mirai-verify.yml', '.github/workflows/mirai-tests.yml']);
export const CI_POLL_MS = 60_000;
export const CI_WAIT_DEFAULT = 20;

const refuse = (message, code, hint) => Object.assign(new MiraiError(message, EXIT.BLOCKED), { code, ...(hint ? { hint } : {}) });

// The commit holding H's code: H itself, or its parent when H only adds MIRAI's records (the
// proofs' commit).
export function codeCommitOf(root, head, env) {
  const parent = commitOf(root, `${head}^1`, env);
  if (!parent) return head;
  const names = changedNames(root, parent, head, env) ?? [];
  return names.length && names.every((n) => n.startsWith('.mirai/records/')) ? parent : head;
}

// 53-9: the paths in the ticket's diff from its parent that MIRAI never lands.
export function ownFilesIn(names, rules) {
  const autoRun = rules.rules.filter((r) => r.class === 'auto-run').flatMap((r) => r.paths);
  // 54-12, 54-59 (d): any workflow file too: never part of a MIRAI ticket.
  return names.filter((n) => OWN_FILES.some((p) => matches(p, n)) || n.startsWith('.github/workflows/') || autoRun.some((p) => matches(p, n)));
}

// The conditions at H. Returns { ok, failed: { condition, why } | null, ... } and never writes.
// `check` and `start`: checkProofs and ticketStart (stand-ins in the condition tests).
// Unit 54 (54-28, C9): `branch` and `epicBranch`: the ticket's branch and the epic branch, for the
// local mirai-verify (the epic branch as target); `verify`: localVerify (a stand-in in tests).
export function landConditions({ store, trust, config, keys, ticket, head, epicTip, mrState, machine, check = checkProofs, start: startOf = ticketStart, branch = null, epicBranch = null, verify = localVerify }) {
  const root = store.checkout;
  const env = store.gitEnv;
  const no = (condition, why) => ({ ok: false, failed: { condition, why } });
  const start = startOf({ root, env, ticket, head, keys, repoId: store.repoId, integration: trust.baseSha });
  if (start.base !== epicTip) return { ...no('base-moved', `${ticket} starts at ${String(start.base).slice(0, 7)}, and the host's epic tip is ${epicTip.slice(0, 7)}`), moved: true, parent: start.base };
  const rules = protectionRules(trustedRegistry(trust), config);
  const proofs = check({ root, env, ticket, commit: head, integration: trust.baseSha, codePaths: config.gate?.code_paths, keys, repoId: store.repoId, rules: rules.rules, docsRoot: config.docs?.root });
  if (proofs.outcome !== 'pass') return no('proofs', `the gate check at ${head.slice(0, 7)} is ${proofs.outcome}${proofs.missing?.length ? ` (missing: ${proofs.missing.join(', ')})` : ''}`);
  if (proofs.base !== epicTip) return no('proofs', 'the proofs were checked against another base');
  const gate = proofs.matched.gate;
  const code = codeCommitOf(root, head, env);
  if (gate.headSha !== code || gate.baseSha !== epicTip) return no('gate-head', `the gate proof ran on ${String(gate.headSha).slice(0, 7)} from ${String(gate.baseSha).slice(0, 7)}, not on ${code.slice(0, 7)} from ${epicTip.slice(0, 7)}`);
  for (const kind of ['review', 'qa']) if (!proofs.matched[kind] || proofs.matched[kind].codeHash !== gate.codeHash) return no(kind, `the ${kind} proof isn't a pass of this code`);
  const own = ownFilesIn(changedNames(root, epicTip, head, env) ?? [], rules);
  if (own.length) return no('own-files', `${ticket} changes MIRAI's own files (${own.slice(0, 5).join(', ')}): MIRAI never lands them${own.some((n) => n.startsWith('.github/workflows/') && n !== '.github/workflows/mirai-verify.yml') ? '; do this as a plain PR' : ''}`);
  if (!machine) return no('machine-key', 'the machine key isn\'t set up on this Mac and on the integration branch');
  if (!mrState || mrState.state !== 'open') return no('mr-open', `it is ${mrState?.state ?? 'not found'} on the host`);
  if (mrState.head !== head) return no('mr-head', `its head on the host is ${String(mrState.head).slice(0, 7)}, not MIRAI's last push ${head.slice(0, 7)}`);
  if (mrState.mergeable === false) return { ...no('mergeable', `the host can't merge it${mrState.why ? `: ${mrState.why}` : ''}`), moved: /conflict|behind/.test(mrState.why ?? '') };
  if (mrState.mergeable !== true) return no('mergeable', 'the host hasn\'t worked out whether it can merge it');
  // Unit 54 (54-28): the host's mirai-verify (its own red; a host error is decided locally), then the
  // same check here, with the epic branch as target.
  if (mrState.verify?.state === 'red') return no('mirai-verify', `mirai-verify is red on ${head.slice(0, 7)}: ${mrState.verify.rule ?? 'a finding'}${mrState.verify.reason ? `: ${mrState.verify.reason}` : ''}`);
  if (mrState.verify?.state === 'pending') return no('ci-pending', `mirai-verify is still running on ${head.slice(0, 7)}`);
  if (epicBranch) {
    const local = verify({ root, env, repoId: store.repoId, base: trust.baseSha, target: { branch: epicBranch, sha: epicTip }, head, headBranch: branch });
    if (!local.ok) return no('mirai-verify', `mirai-verify is red here on ${head.slice(0, 7)}: ${local.findings[0].rule}: ${local.findings[0].why}`);
  }
  if (mrState.ci?.state === 'failed') return no('ci-failed', `CI failed on ${head.slice(0, 7)}: ${mrState.ci.checks.filter((c) => c.state === 'failed').map((c) => c.name).slice(0, 5).join(', ')}`);
  if (mrState.ci?.state === 'pending') return no('ci-pending', `CI is still running on ${head.slice(0, 7)}: ${mrState.ci.checks.filter((c) => c.state === 'pending').map((c) => c.name).slice(0, 5).join(', ')}`);
  return { ok: true, failed: null, proofs, code, ci: mrState.ci?.state ?? 'none' };
}

// Whether MIRAI asked the host to merge the ticket's branch as it is now, and never recorded an answer (F372).
export function landSent(store, ticket) {
  try {
    if (readTicketStatus(store, ticket)?.status?.state !== 'in-review') return false;
    const head = commitOf(store.checkout, `refs/heads/${readBuild(store, ticket).branch}`, store.gitEnv);
    const { events } = readJournal(store);
    return Boolean(head) && ticketFacts(events, ticket).mr === 'open' && events.some((e) => e.type === 'landed' && e.ticket === ticket && e.head === head);
  } catch {
    return false;
  }
}

// The land step. `hostOf`: the host (stand-ins in tests); `sleep`/`now`: the CI wait's pace only.
// Returns { ticket, outcome: 'landed' | 'refused' | 'moved' | 'needs-you', condition?, why?,
// mergeSha?, epic }.
// `flowOf`, `conditions`, `chainOf`: the flow, the conditions and the chain (stand-ins in tests).
export async function landTicket({ cwd, env, ticket, hostOf = hostFor, sleep = defaultSleep, now = () => new Date(), onWait = () => {}, flowOf = ticketFlow, conditions = landConditions, chainOf = epicChain, deadline = null, signal = null }) {
  const store = openStore({ cwd, env });
  const root = store.checkout;
  const genv = store.gitEnv;
  const status = readTicketStatus(store, ticket)?.status ?? null;
  if (status?.state !== 'in-review') throw refuse(`${ticket} is ${status?.state ?? 'unknown'}: MIRAI lands a ticket once it's shipped with valid proofs`, 'not-reviewed');
  const trust = snapshot({ cwd, env });
  const config = trustedConfig(trust);
  const keys = branchKeys(root, store.branch, genv);
  const flow = flowOf({ store, trust, config, ticket });
  if (flow.flow !== 'epic') throw refuse(`${ticket} isn't in an epic-flow epic: you merge it yourself`, 'not-epic', `mirai review-mr ${ticket}`);
  const last = readBuild(store, ticket);
  // F295: the last and hardest gate, before anything else about the branch: your latest plan
  // decision a rejection, record or no record, never lands; nor a build from a plan that isn't the
  // approved one now; nor a record that names no plan (the one legitimate record without a plan
  // hash is your own hand-over, `by_owner`: src/agent/build.js builtPlanHolds).
  const holds = builtPlanHolds(store, ticket, keys, last);
  if (!holds.ok) throw refuse(`${holds.why}: MIRAI never lands it`, holds.code === 'no-build-record' && !last ? 'no-branch' : holds.code, `mirai show ${ticket}`);
  const branch = last.branch;
  if (typeof branch !== 'string') throw refuse(`${ticket} has no branch MIRAI built`, 'no-branch');
  const facts = ticketFacts(readJournal(store, { keys }).events, ticket);
  if (facts.mr === 'merged' && facts.mergedInto === 'epic') return { ticket, outcome: 'landed', mergeSha: facts.mergeSha ?? null, epic: flow.branch, already: true };
  if (facts.mr !== 'open' || !facts.number) throw refuse(`${ticket} isn't shipped: MIRAI opened nothing for it on the host`, 'no-mr', `mirai ship ${ticket}`);
  const head = commitOf(root, `refs/heads/${branch}`, genv);
  if (!head || head !== facts.head || facts.proofsValidAtHead !== true) return { ticket, outcome: 'refused', condition: 'last-push', why: `${branch}'s head isn't MIRAI's last push with valid proofs`, epic: flow.branch };
  const host = epicHost({ store, env, config, hostOf });
  if (!host) return { ticket, outcome: 'refused', condition: 'host', why: 'the host can\'t be reached from here', epic: flow.branch };
  // What follows the host's merge.
  const afterMerge = ({ mergeSha, ci, waited }) => {
    appendEvent(store, { type: 'mr_merged', by: 'script', ticket, target: 'epic', epic: flow.epic, head, ...(mergeSha ? { merge_sha: mergeSha } : {}) });
    try {
      // Commits pushed since the merge are nobody's to delete.
      if (!host.branchTip || host.branchTip(branch) === head) host.deleteBranch(branch);
    } catch {
      // the branch on the host is left; the land stands
    }
    // The local epic branch follows the host's.
    try {
      fetchBranch(root, host.pushUrl, flow.branch, genv, { helper: host.helper ?? null, ca: host.ca ?? null });
      const tip = commitOf(root, `refs/remotes/origin/${flow.branch}`, genv);
      const local = commitOf(root, `refs/heads/${flow.branch}`, genv);
      if (tip && (!local || isAncestor(root, local, tip, genv))) {
        if (symbolicBranch(root, 'HEAD', genv) === flow.branch) resetTo(root, tip, genv);
        else if (local !== tip) moveBranchRef(root, flow.branch, tip, local, genv);
      }
    } catch {
      // brought up to date at the next ticket's start (53-1)
    }
    // 53-18: the epic MR opened or updated after each land (a host hiccup here never undoes the land).
    let epicMr = null;
    try {
      epicMr = ensureEpicMr({ store, trust, config, keys, epic: flow.epic, branch: flow.branch, host, events: readJournal(store, { keys }).events });
    } catch (err) {
      epicMr = { outcome: 'failed', why: String(err.message ?? err).slice(0, 200) };
    }
    return { ticket, outcome: 'landed', mergeSha, epic: flow.branch, ci, waited, epicMr };
  };
  fetchBranch(root, host.pushUrl, flow.branch, genv, { helper: host.helper ?? null, ca: host.ca ?? null });
  // F372: the host merged it and its answer was lost (the connection went): recorded now, never merged
  // or rebased again. Only the merge MIRAI asked for: of this head, onto the epic tip its signed line
  // names. A squash, or a merge onto a tip that had moved, is somebody else's: nobody tested that code.
  if (landSent(store, ticket)) {
    const live = host.mrState(facts.number);
    if (live.state === 'merged') {
      const [onto, merged] = [1, 2].map((n) => (live.mergeSha ? commitOf(root, `${live.mergeSha}^${n}`, genv) : null));
      // The host names no merge commit yet, or it came after the fetch above: asked again, never judged.
      if (!onto) throw refuse(`${ticket}'s merge on the host can't be read yet`, 'host-transient', 'run it again in a minute');
      const asked = readJournal(store, { keys }).events.filter((e) => e.type === 'landed' && e.ticket === ticket && e.head === head).map((e) => e.parent);
      if (live.base === flow.branch && merged === head && asked.includes(onto)) return afterMerge({ mergeSha: live.mergeSha, ci: live.ci?.state ?? 'none', waited: 0 });
      return { ticket, outcome: 'refused', condition: 'merged-elsewhere', why: `its ${wordsOfHost(host).long} was merged by somebody else, not by MIRAI${live.mergeSha ? ` (${live.mergeSha.slice(0, 7)}: ${!merged ? 'squashed or rebased' : 'another code or base than MIRAI tested'})` : ''}. Undo it on the host: put ${flow.branch} back to the commit before it. Then drop ${ticket} (mirai drop ${ticket}) and write a new ticket for the work`, epic: flow.branch };
    }
  }
  const epicTip = commitOf(root, `refs/remotes/origin/${flow.branch}`, genv);
  if (!epicTip) return { ticket, outcome: 'refused', condition: 'epic-branch', why: `the host has no ${flow.branch}`, epic: flow.branch };
  // The epic chain first: a commit nobody accounts for stops every land (53-25).
  fetchHostIntegration(root, host, trust.branch, genv);
  const chain = chainOf({ store, epic: flow.epic, branch: flow.branch, keys, ref: epicTip, integration: trust.baseSha, proven: provenWith({ store, trust, config, keys }) });
  if (!chain.ok) return { ticket, outcome: 'refused', condition: 'epic-chain', why: `${flow.branch} has a commit MIRAI can't account for (${chain.foreign[0].sha.slice(0, 12)}: ${chain.foreign[0].why})`, epic: flow.branch };
  // Unit 54 (54-53): merge commits only, read before any merge call; a person changes the setting.
  const mm = mergeSettingsProblem(host);
  if (mm) return { ticket, outcome: 'needs-you', condition: 'merge-method', why: mm.why, epic: flow.branch };
  const machine = machineReady(env, store);
  const waitMs = Math.max(0, Number(config.land?.ci_wait_minutes ?? CI_WAIT_DEFAULT)) * 60_000;
  const started = now().getTime();
  let c;
  for (;;) {
    const mrState = host.mrState(facts.number);
    c = conditions({ store, trust, config, keys, ticket, head, epicTip, mrState, machine, branch, epicBranch: flow.branch });
    if (c.ok || c.failed.condition !== 'ci-pending') break;
    if (now().getTime() - started >= waitMs) break;
    // Unit 55 (55-48): the wait ends at the run's deadline (run.max_hours) too.
    if (Number.isFinite(deadline) && now().getTime() >= deadline) break;
    onWait({ ticket, why: c.failed.why });
    await sleep(Number.isFinite(deadline) ? Math.max(0, Math.min(CI_POLL_MS, deadline - now().getTime())) : CI_POLL_MS, signal);
    // Your stop (Ctrl-C, mirai stop) ends the wait; the ticket lands when the run goes on.
    if (signal?.aborted) return { ticket, outcome: 'killed', why: 'stopped by you while its CI ran', epic: flow.branch };
  }
  const waited = Math.round((now().getTime() - started) / 1000);
  if (!c.ok) {
    if (c.moved) return { ticket, outcome: 'moved', condition: c.failed.condition, why: c.failed.why, epic: flow.branch, epicTip, parent: c.parent ?? null, waited };
    const yours = ['ci-failed', 'ci-pending', 'mirai-verify'].includes(c.failed.condition);
    return { ticket, outcome: yours ? 'needs-you' : 'refused', condition: c.failed.condition, why: c.failed.why, epic: flow.branch, waited };
  }
  const signer = loadRecordSigner(env, store);
  if (signer.kind !== 'machine') return { ticket, outcome: 'refused', condition: 'machine-key', why: 'the machine key isn\'t set up', epic: flow.branch };
  // 53-41: another machine may have landed since: the host's epic tip read again, last thing before
  // the merge; moved, it is 53-19's moved base (a rebase), never a merge onto an unproven tip.
  const nowTip = host.branchTip ? host.branchTip(flow.branch) : epicTip;
  if (nowTip && nowTip !== epicTip) return { ticket, outcome: 'moved', condition: 'base-moved', why: `${flow.branch} moved on the host (to ${nowTip.slice(0, 7)}) while ${ticket} was checked`, epic: flow.branch, epicTip: nowTip, waited };
  // The signed line first: what MIRAI decided, before the host is asked.
  const proofs = c.proofs.matched;
  appendEvent(store, { type: 'landed', by: 'machine', ticket, epic: flow.epic, mr: facts.number, head, parent: epicTip, code_hash: proofs.gate.codeHash, proofs: { review: blobOf(root, head, proofs.review.path, genv), gate: blobOf(root, head, proofs.gate.path, genv), qa: blobOf(root, head, proofs.qa.path, genv) } }, { signer });
  const { mergeSha } = host.mergeMr(facts.number, { head, base: flow.branch });
  return afterMerge({ mergeSha, ci: c.ci, waited });
}

// The git blob id of a proof file at `head` (the landed line names the three proofs by it).
const blobOf = (root, head, path, env) => treeId(root, head, path, env) ?? head;
