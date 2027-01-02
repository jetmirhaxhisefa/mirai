import { readBuild } from '../store/attempt.js';
import { withPersonalRun } from '../config/personal-models.js';
import { missingQaCommands } from '../agent/always-wait.js';
import { documentsAt } from '../agent/inputs.js';
import { acEvidence, evidenceCommands } from '../tickets/evidence.js';
import { spawn } from 'node:child_process';
import { stayAwake } from '../platform/awake.js';
import { versionNote } from '../doctor/preflight.js';
import { VERSION } from '../cli/commands/version.js';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gapNote } from '../redteam/move.js';

import { MiraiError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { recordBaseline } from '../baseline/record.js';
import { readBaseline } from '../baseline/store.js';
import { applyHandOver, builtPlanHolds, runBuild, unapplied, withdrawRejected } from '../agent/build.js';
import { fixFrom, CARRIED, MID_BUILD, runFix } from '../agent/fix.js';
import { planApproval, planPath, runPlan } from '../agent/plan.js';
import { proveLogin } from '../setup/login-proof.js';
import { projectInputs } from '../install/render.js';
import { mintLaunchToken } from '../agent/requests.js';
import { reviewsOf, runReview } from '../agent/review.js';
import { qaNext, runQa } from '../agent/qa.js';
import { e2eNext, runE2e, ticketFmAt } from '../agent/e2e.js';
import { runJudge, toJudge } from '../agent/dispute.js';
import { handedCommit, latestQa } from '../agent/qa-records.js';
import { TICKET } from '../status/machines.js';
import { move } from '../status/move.js';
import { launchInRun, takeOver } from '../agent/run.js';
import { checkProofs } from '../proofs/check.js';
import { recordProofs } from '../proofs/record.js';
import { machineReady } from '../sign/signer.js';
import { logReportFailed, writeEndReport as writeRunReport } from '../reports/save.js';
import { protectionRules } from '../trust/protected.js';
import { BREAKER_DEFAULT, recordFault } from '../loop/guard.js';
import { envFault, FAULT_WHAT, faultFix } from './faults.js';
import { wholeRun } from './scope.js';
import { envRecheck } from './recheck.js';
import { batteryStop, batteryWarning, readPower } from '../platform/power.js';
import { readWake, sleptSince, sleptWords, wakeMark } from '../platform/wake.js';
import { usageCheck } from '../loop/ledger.js';
import { shipTicket } from '../ship/ship.js';
import { contentHash } from '../sign/sign.js';
import { branchKeys } from '../sign/keys.js';
import { ticketBranches } from '../store/branches.js';
import { acquireRunLock } from '../store/global.js';
import { commitOf, isAncestor, symbolicBranch, switchBranch, workTreeChanges } from '../store/git.js';
import { atomicWrite, ensurePrivateDir } from '../store/files.js';
import { openStore } from '../store/home.js';
import { readJournal, ticketFacts, withSeq } from '../store/journal.js';
import { deadlineFrom, giveUpRun, newRunId, readRunState, recordProgress, runDeadline, setAsideCommand, setRunDeadline, startRun, writeHeartbeat, writeRunState, takeStop } from '../store/run.js';
import { readRunLog } from '../store/run-log.js';
import { readTicketStatus, ticketsInStore, writeTicketStatus } from '../store/tickets.js';
import { snapshot, trustedConfig, trustedRegistry } from '../trust/snapshot.js';
import { defaultSleep, DEADLINE_WORDS, waitForReset } from './pause.js';
import { fullName } from '../agent/names.js';
import { preflight as doctorPreflight } from '../doctor/preflight.js';
import { prepareCheckout } from './checkout.js';
import { landLoneTicket } from '../store/connectors/lone-land.js';
import { epicFetch, machineKeyMissing, ticketFlow } from '../epic/flow.js';
import { ticketStart } from '../store/branch-record.js';
import { checkoutAt, detachedAt } from '../agent/plan-checkout.js';
import { landSent, landTicket } from './land.js';
import { effectivePresetOf } from './autonomy.js';
import { attemptFailed, attemptStep, baseMoved, clearAttempt, markKai, readAttempt, rebaseTicket } from './rebase.js';
import { againCause, againLeft, takeAgain, withGateTests } from './again.js';
import { listenForAsks } from './step-aside.js';
import { plansCutOff, takeNewPlan } from './new-plan.js';
import { clearOldWork } from './set-aside.js';
import { undoHalfMove } from '../store/moving.js';
import { needsNext, readNeeds } from './needs.js';

// A path as one shell word, for a command you copy (the plan's folder has a space on macOS).
const shellQuote = (p) => `'${String(p).replace(/'/g, "'\\''")}'`;

// `mirai run <ticket>` (unit 28; design/01 §14, D-07's run machine): one ticket from wherever it is
// to its merge request, under one run and one lock, stopping only where you're needed. The next step
// is read from the ticket's state every time, never remembered, so running it again after any stop
// (or a crash) is the same command. Every step is the step's own function, unchanged; this only
// chains them, decides from their outcome words, and stops with one line saying what to do next.

const fail = (message, code, hint, exit = EXIT.BLOCKED) => Object.assign(new MiraiError(message, exit), { code, hint });

// At most this many steps in one run: a step that keeps coming back is a bug, never a loop.
export const MAX_STEPS = 40;
const REFUSED_STATES = Object.freeze({
  draft: 'a draft isn\'t ready to build: approve the ticket first (mirai approve <ticket> --file <path>)',
  dropped: 'it was dropped',
  done: 'it\'s done',
  waiting: 'it waits for another ticket (stacking, unit 53)',
});

// The unpark command, whole (unit 28's session check: "mirai unpark T" alone is refused): a
// disputed park takes your choice of finding; any other, --retry.
// The command that moves a parked ticket on, for every park reason (unit 30c, F23: no dead ends).
// The loop guard's parks need rounds granted, which unit 46 brings; until then, dropping is the
// way on (`mirai unpark` refuses them).
export const LOOP_PARKS = Object.freeze(['cap', 'repeat', 'no-progress']);
export function unparkCommand(ticket, reason) {
  if (reason === 'disputed') return `mirai unpark ${ticket} --retry (or --accept <finding-id>, as mirai show ${ticket} names them)`;
  if (reason === 'deps-review') return `mirai unpark ${ticket} --accept-deps (after reading the package change in mirai show ${ticket})`;
  if (reason === 'adr-conflict') return `mirai unpark ${ticket} --retry (back to ready-for-dev, after you change the ticket or supersede the ADR; then mirai plan ${ticket})`;
  if (reason === 'bad-plan') return `mirai unpark ${ticket} --retry (back to ready-for-dev; then mirai plan ${ticket}, which reads your note)`;
  // Unit 46: a loop-guard park is unparked by a retry that grants rounds (or the interview first).
  if (LOOP_PARKS.includes(reason)) return `mirai unpark ${ticket} --retry (grants the ticket's normal rounds; --rounds <n> for another number, or mirai unpark ${ticket} alone for the park interview)`;
  return `mirai unpark ${ticket} --retry`;
}

// Unit 58i (58i-16, Jet's A): a plan whose QA need has no command isn't built: it waits
// `needs-setup` (a ticket-scope wait; a queue goes on with the others). Null when nothing is missing.
// F270: the ticket's own `Evidence: command <name>` lines (at the run's base) count as QA needs too,
// so a plan that leaves one out doesn't build and park at QA (BKT-61's shape).
function setupStop({ store, trust, ticket, plan, config }) {
  const commands = (config?.testing?.levels ?? []).filter((l) => l.qa_command === true).map((l) => l.name);
  const fromPlan = missingQaCommands(plan.toString('utf8'), commands, acEvidence(ticketTextAt({ store, trust, config, ticket }) ?? ''));
  const missing = [...fromPlan, ...ticketEvidenceCommands({ store, trust, config, ticket }).filter((c) => !commands.includes(c.name) && !fromPlan.some((m) => m.ac === c.ac && m.name === c.name))];
  if (!missing.length) return null;
  const names = [...new Set(missing.map((m) => m.name))];
  return { stop: { kind: 'needs-you', code: 'needs-setup', step: 'build', why: `${ticket} needs QA command${names.length === 1 ? '' : 's'} that don't exist yet (${names.join(', ')}) for ${missing.map((m) => m.ac).join(', ')}: it isn't built until ${names.length === 1 ? 'it exists' : 'they exist'}`, next: `add ${names.join(', ')} to .mirai/config.toml ([[testing.levels]] with qa_command = true, in an existing compose service: no red team needed) and commit it on the integration branch; or ${missing.length > fromPlan.length ? 'change the criterion\'s Evidence line (the ticket then needs your approval again)' : 'answer the plan\'s QA needs row with none'} (mirai unpark is not needed: the run picks it up)` } };
}

// The QA commands the ticket's criteria name as evidence, from its file at the run's base; [] when it
// can't be read (the plan's own QA needs still count).
function ticketEvidenceCommands(o) {
  return evidenceCommands(ticketTextAt(o) ?? '');
}
function ticketTextAt({ store, trust, config, ticket }) {
  try {
    const docs = documentsAt(store.checkout, trust.baseSha, config?.docs?.root ?? 'docs/mirai', store.gitEnv);
    const hits = docs.filter((d) => typeof d.fm?.id === 'string' && d.fm.id.toLowerCase() === String(ticket).toLowerCase() && ['story', 'bug'].includes(d.fm.type));
    return hits.length === 1 ? hits[0].text : null;
  } catch {
    return null;
  }
}

// The step a build record without findings or failures goes on with, or null.
const goesOn = (last) => (CARRIED.includes(last.outcome) || MID_BUILD.includes(last.outcome) ? 'build' : unapplied(last) ? 'hand-over' : null);

// What to do next for `ticket`, from the store and the checkout (the spec's table). Returns
// { step } for a step to run, or { stop: { kind, why, next } } for a stop, or { done: { mr } }, or
// { merged: { mr, mergeSha } } for a ticket merged into the integration branch (unit 51i).
// Unit 58j (S3): `last` is the build record of the ticket's attempt now (readBuild): a retry from
// the start, a new plan, a rejection, a restart and a wake begin a new one, so none of theirs is here.

export function nextStep({ store, ticket, trust, config, keys }) {
  const status = readTicketStatus(store, ticket)?.status ?? null;
  if (!status) throw fail(`${ticket} has no status in MIRAI`, 'unknown-ticket', `approve the ticket first: mirai approve ${ticket} --file <path>`);
  if (REFUSED_STATES[status.state]) throw fail(`${ticket} is ${status.state}: ${REFUSED_STATES[status.state]}`, 'not-runnable');
  // Unit 51i (F81): merged into the integration branch is done, whatever state the ticket's last
  // status line kept (a merge writes `mr_merged`, not a status move).
  const merged = ticketFacts(readJournal(store).events, ticket);
  if (merged.mr === 'merged' && merged.mergedInto === 'integration') return { merged: { mr: merged.url ?? null, mergeSha: merged.mergeSha ?? null } };
  // Unit 58i (58i-19 (7)): an `after-missing` park's Next says what it waits for, not a command.
  if (status.state === 'blocked') return { stop: { kind: 'parked', code: status.park_reason ?? 'no-reason', why: `${ticket} is parked (${status.park_reason ?? 'no reason'})${status.note ? `: ${status.note}` : ''}`, next: status.park_reason === 'after-missing' ? needsNext(ticket, readNeeds(store, ticket)?.needs) : `look at it: mirai show ${ticket}; then ${unparkCommand(ticket, status.park_reason)}` } };
  if (status.state === 'ready-for-dev') return { step: 'plan' };
  const last = readBuild(store, ticket);
  if (status.state === 'in-progress') {
    if (!existsSync(planPath(store, ticket))) return { stop: { kind: 'needs-you', code: 'no-plan', why: `${ticket} is in-progress with no plan`, next: `nothing to build from: mirai drop ${ticket} (or approve it again: mirai approve ${ticket} --file <path>)` } };
    const plan = readFileSync(planPath(store, ticket));
    if (!planApproval(store, ticket, keys).ok) return { stop: { kind: 'gate-plan', code: 'plan-waits', why: `${ticket}'s plan waits for your approval`, next: `read it (less ${shellQuote(planPath(store, ticket))}), then: mirai approve ${ticket} --plan` } };
    // Unit 58i (58i-16, Jet's A): a plan whose QA need has no command isn't built: it waits.
    if (!last || last.plan_sha256 !== contentHash(plan)) return setupStop({ store, trust, ticket, plan, config }) ?? { step: 'build' };
    // Unit 52 (52-8): checks cut by an environment fault are run again on the same tree, not the agent.
    if (recheckable(last)) return { step: 'recheck' };
    if (fixFrom(store, ticket, last)) return { step: 'fix' };
    // Unit 53 (53-33): a restart's clean branch is built next (the plan as approved).
    // F302: a red half confirmed whose green launch never ran (refused: a moved base, a pause) goes on.
    // Unit 58j (S3): so does a crash between a green hand-over's record and the ticket's move (made now).
    const on = goesOn(last);
    if (on) return { step: on };
    const needs = typeof last.handover?.needs_ticket === 'string' ? last.handover.needs_ticket : null;
    return { stop: { kind: 'needs-you', code: `build-${last.outcome}`, step: 'build', why: `${ticket}'s last step ended ${last.outcome}${last.why ? `: ${last.why}` : ''}`, next: `look at it (mirai show ${ticket}), then mirai build ${ticket}, or from a clean branch: mirai restart ${ticket}`, ...(needs ? { needs_ticket: needs } : {}) } };
  }
  if (status.state === 'in-review') {
    // F295: no branch, a plan rejected or changed since the build: reviewGate says what's next.
    const gate = reviewGate({ store, ticket, last, keys });
    if (gate) return gate;
    const branch = last.branch;
    // F382: a finding the developer disputes, decided before anything else looks at the work.
    if (toJudge(store, ticket, last)) return { step: 'judge', branch };
    const head = commitOf(store.checkout, `refs/heads/${branch}`, store.gitEnv);
    const facts = ticketFacts(readJournal(store).events, ticket);
    // Unit 53 (53-14, 53-20): an epic-flow ticket's MR goes on to MIRAI's land (or, when the epic
    // tip moved past its parent, to a rebase first); landed, it is integrated.
    const flow = ticketFlow({ store, trust, config, ticket });
    if (flow.flow === 'epic' && facts.mr === 'merged' && facts.mergedInto === 'epic') return { done: { mr: facts.url ?? null, branch, landed: true } };
    if (facts.mr === 'open' && facts.proofsValidAtHead === true && facts.head === head) {
      if (flow.flow !== 'epic') return { done: { mr: facts.url ?? null, branch } };
      const tip = commitOf(store.checkout, `refs/remotes/origin/${flow.branch}`, store.gitEnv);
      const parent = ticketStart({ root: store.checkout, env: store.gitEnv, ticket, head, keys, repoId: store.repoId, integration: trust.baseSha }).base;
      return tip && parent !== tip && !isAncestor(store.checkout, tip, parent, store.gitEnv) ? { step: 'rebase', branch, onto: tip } : { step: 'land', branch };
    }
    // Proofs valid at the head: ship. (Minting them adds a records-only commit, so the review's
    // own commit is behind the head from then on.)
    const proofs = checkProofs({ root: store.checkout, env: store.gitEnv, ticket, commit: head, integration: trust.baseSha, codePaths: config.gate?.code_paths, keys, repoId: store.repoId, rules: protectionRules(trustedRegistry(trust), config).rules, docsRoot: config.docs?.root });
    if (proofs.outcome === 'pass') return { step: 'ship', branch };
    // Unit 56c (56c-9, F174): the trace sent a missing Kind e2e test to Ivy: her round comes before
    // the passed review's QA and proofs (which would only fail the trace again).
    const e2e = e2eNext({ store, ticket, last, ticketFm: ticketFmAt({ store, trust, config, ticket }) });
    if (e2e.step && e2e.why === 'trace-e2e') return { step: 'e2e', branch, why: e2e.why };
    // A passed, complete review of this branch's code: the proofs (they refuse a review whose code
    // changed since, `review-stale`).
    const latest = reviewsOf(store, ticket).at(-1)?.record ?? null;
    const onBranch = latest?.commit && head && (latest.commit === head || isAncestor(store.checkout, latest.commit, head, store.gitEnv));
    // Unit 43 (P2): a fix round after a failing trace hands over new code on top of a passed review;
    // that review covers the code only when the last handed-over commit is the reviewed one (or before it).
    const handed = handedCommit(last);
    const covers = !handed || handed === latest?.commit || isAncestor(store.checkout, handed, latest?.commit, store.gitEnv);
    if (latest && onBranch && covers && latest.complete === true && latest.outcome === 'pass') {
      // Unit 50 (design/01 §10): QA after the review, every ticket; a QA pass of the reviewed code
      // goes on to the proofs (through the `qa` gate when it's `human`).
      const qa = qaNext({ store, ticket, commit: latest.commit, config, events: readJournal(store).events });
      if (qa.step) return { step: 'qa', branch };
      if (qa.stop) return { stop: qa.stop };
      return { step: 'proofs', branch };
    }
    if (latest && latest.commit === head && latest.outcome === 'needs-you') return { stop: { kind: 'needs-you', code: 'review-protected', why: `${fullName('mirai-reviewer')}'s review of ${ticket} stopped for you: ${latest.why ?? 'a protected path'}`, next: `look at it (mirai show ${ticket}), then: mirai handover ${ticket}, and mirai handback ${ticket} --rex-only --accept-protected <path>` } };
    // Unit 51 (design/01 §8a): on an e2e: true ticket, Ivy's E2E step comes before Rex's review: a
    // first time, after Kai's checks found the E2E level red (J-1), or with Rex's findings on her test.
    // A written run at the handed commit goes on to the review.
    if (e2e.step) return { step: 'e2e', branch, why: e2e.why };
    return { step: 'review', branch };
  }
  return { stop: { kind: 'needs-you', code: `state-${status.state}`, why: `${ticket} is ${status.state}`, next: `mirai review-mr ${ticket} (or, for a ticket you took over, mirai handback ${ticket} --kai)` } };
}

// Whether a review or a QA run found something on the work handed over last, after it was handed over.
function openFindings(store, ticket, last) {
  const from = fixFrom(store, ticket, last);
  if (!from?.findings || from.trace || from.sent_back) return false;
  const found = from.qa ? (from.e2e ? null : latestQa(store, ticket)?.record.at) : reviewsOf(store, ticket).find((r) => r.n === from.review)?.record.at;
  const handed = (last.rebased?.to === handedCommit(last) && last.handed_at) || last.at;
  return Date.parse(found ?? '') > Date.parse(handed ?? '');
}
function applyFindings(store, ticket) {
  const current = readTicketStatus(store, ticket).status;
  move(TICKET, 'in-review', 'in-progress', { by: 'script', item: ticket });
  writeTicketStatus(store, { ticket, state: 'in-progress' }, { expectSeq: current.seq });
  return { ticket, outcome: 'sent-back' };
}

// F295: what an in-review ticket's build record allows before any review, QA, E2E, proofs, ship or
// land (null: go on). No branch: yours to finish. Your latest plan decision a rejection: the review
// step, whose first act is your rejection's (src/agent/build.js withdrawRejected: the old work set
// aside, a re-plan with your note; no launch). A plan changed since the build in any other way:
// yours (approve it again). A record with no plan hash goes on here; the land refuses it
// (src/run/land.js), unless it's your own hand-over.
function reviewGate({ store, ticket, last, keys }) {
  if (typeof last?.branch !== 'string') return { stop: { kind: 'needs-you', code: 'no-branch', why: `${ticket} is in-review with no branch MIRAI built`, next: `finish it yourself: mirai handover ${ticket}` } };
  const holds = builtPlanHolds(store, ticket, keys, last);
  if (holds.code === 'plan-rejected') return { step: 'review', branch: last.branch, why: 'plan-rejected' };
  // Unit 58j (S3): findings on the work handed over last, and the ticket never went back for them (a crash
  // between the record and the move): it goes back now. A second look at the same code would judge
  // only what changed since, which is nothing, and pass it with the findings open.
  if (openFindings(store, ticket, last)) return { step: 'back-to-fix', branch: last.branch };
  if (holds.code === 'plan-not-approved' && existsSync(planPath(store, ticket))) return { stop: { kind: 'needs-you', code: 'plan-not-approved', why: `${holds.why}: no review, QA, proofs or land on it`, next: `look at it (mirai show ${ticket}); the plan changed since its build: approve it again (mirai approve ${ticket} --plan)` } };
  return null;
}

// Keeps the Mac awake for the run (R-M6): src/platform/awake.js (unit 52: outside the run's
// imports, so the red-team command, a cage file, can use it).
export { stayAwake } from '../platform/awake.js';

// Your usage reading is out of date (usageCheck's `probe`): one Haiku launch with no tools and one
// turn reads it (D-18's probe; your decision 1A in unit 20). Readings only come from launches.
export async function probeUsage({ cwd, env, store, runId, launchOptions = {} }) {
  const r = await launchInRun({
    cwd, env, store, runId, launchToken: mintLaunchToken(), role: 'verifier', step: 'report-summary', item: 'run', maxTurns: 1,
    prompt: 'Reply with the single word OK. Use no tools.', ...(launchOptions.claude ? { claude: launchOptions.claude } : {}), ...(launchOptions.status ? { status: launchOptions.status } : {}),
  });
  return { outcome: r.outcome, why: r.why ?? null, line: r.line ?? null };
}

// The step functions, replaceable in tests.
export const STEPS = Object.freeze({ runPlan, runBuild, runFix, runReview, runJudge, runE2e, runQa, recordProofs, shipTicket, landTicket, rebaseTicket, recordBaseline, probeUsage, writeRunReport });

// One step, under the run. Returns its result with `outcome` (and `launch`/`launches` as the step
// gives them). A thrown refusal is left to the caller.
async function runStep(step, { cwd, env, ticket, run, launchOptions, steps }) {
  const common = { cwd, env, ticket, run, launchOptions };
  switch (step) {
    case 'plan': return await steps.runPlan({ ...common, launchTokens: [mintLaunchToken(), mintLaunchToken()], nextToken: mintLaunchToken });
    case 'build': return await steps.runBuild({ ...common, launchToken: mintLaunchToken(), nextToken: mintLaunchToken });
    // Unit 58j (S3): MIRAI's own step, no agent.
    case 'hand-over': return applyHandOver(run.store, ticket);
    case 'back-to-fix': return applyFindings(run.store, ticket);
    // Unit 52 (52-8): MIRAI's checks again on the tree the launch left; no launch, no round.
    case 'recheck': return await steps.runBuild({ ...common, recheck: true });
    case 'fix': return await steps.runFix({ ...common, nextToken: mintLaunchToken });
    case 'review': return await steps.runReview({ ...common, launchToken: mintLaunchToken(), nextToken: mintLaunchToken });
    case 'judge': return await steps.runJudge({ ...common, nextToken: mintLaunchToken });
    case 'qa': return await steps.runQa({ ...common, launchToken: mintLaunchToken(), nextToken: mintLaunchToken });
    case 'e2e': return await steps.runE2e({ ...common, launchToken: mintLaunchToken(), nextToken: mintLaunchToken });
    case 'proofs': return await steps.recordProofs({ cwd, env, ticket, signal: launchOptions.signal ?? null, onCheck: launchOptions.onCheck ?? null });
    case 'ship': return await steps.shipTicket({ cwd, env, ticket, ...(launchOptions.hostOf ? { hostOf: launchOptions.hostOf } : {}) });
    // Unit 53: MIRAI's own land and rebase (no agent; the rebase's one conflict attempt launches Kai).
    case 'land': return await steps.landTicket({ cwd, env, ticket, ...(launchOptions.hostOf ? { hostOf: launchOptions.hostOf } : {}), ...(run.sleep ? { sleep: run.sleep, signal: run.signal } : {}), ...(launchOptions.now ? { now: launchOptions.now } : {}), ...(Number.isFinite(run.deadline) ? { deadline: run.deadline } : {}) });
    case 'rebase': return await steps.rebaseTicket({ cwd, env, ticket, ...(launchOptions.hostOf ? { hostOf: launchOptions.hostOf } : {}) });
    default: throw new TypeError(`no step ${step}`);
  }
}

// Unit 52 (52-8): a build or fix round whose checks an environment fault cut, with the tree kept.
// Unit 58j (T1): or one whose checks MIRAI couldn't judge, once more.
export const recheckable = (last) => ((last?.outcome === 'env-fault' && Boolean(last.fault?.code)) || (last?.outcome === 'again' && last.checks_again === true)) && Boolean(last.fingerprint);

// The launch line a step's result carries last (a usage limit or a fault is decided from it).
const lastLaunch = (r) => r?.launch ?? r?.launches?.at(-1) ?? r?.rounds?.at(-1)?.launch ?? null;

// What a step's outcome means for the run: 'go' (decide again), or a stop.
const kindOf = (r) => r.blocked_kind ?? r.handover?.blocked_kind ?? null;
export function afterStep(step, r, ticket) {
  const o = r.outcome;
  const why = r.why ?? null;
  // Unit 56d (56d-7): each stop carries its code (`<step>-<outcome>`, a park's reason) for the map.
  // Unit 58i (58i-19, F282): the ticket of the same epic a blocked step says it needs (the queue checks it).
  const needs = typeof (r.needs_ticket ?? r.handover?.needs_ticket) === 'string' ? (r.needs_ticket ?? r.handover.needs_ticket) : null;
  const stop = (kind, next, w = why, code = `${step}-${o}`) => ({ stop: { kind, code, step, why: `${step} of ${ticket}: ${o}${w ? `: ${w}` : ''}`, next, ...(needs && kind === 'needs-you' ? { needs_ticket: needs } : {}), ...(typeof r.cause === 'string' ? { cause: r.cause } : {}), ...(kindOf(r) ? { blocked_kind: kindOf(r) } : {}) } });
  if (o === 'usage-limit') return { limit: true };
  // An environment fault runs the step again; the breaker (loop.breaker in a row) stops the run.
  // F295, 58j (S3): after a decision of yours while the step ran, the ticket is read again.
  if (o === 'env-fault' || o === 'plan-withdrawn') return { go: true };
  if (o === 'killed') return stop('interrupted', `continue: mirai resume (or mirai run ${ticket})`, why, 'killed');
  if (o === 'parked' || o === 'bad-plan') return stop('parked', `look at it: mirai show ${ticket}; then ${unparkCommand(ticket, o === 'bad-plan' ? 'bad-plan' : r.park_reason ?? null)}`, why, o === 'bad-plan' ? 'bad-plan' : r.park_reason ?? 'no-reason');
  switch (step) {
    // Unit 55 (55-15): a plan approved automatically under your opt-in goes on to its build.
    case 'plan': {
      if (o === 'auto-approved') return { go: true };
      if (o !== 'waiting') return stop('needs-you', `mirai show ${ticket}`);
      const s = stop('gate-plan', `read the plan${r.path ? ` (less ${shellQuote(r.path)})` : ''}, then: mirai approve ${ticket} --plan; then mirai run ${ticket}`, r.gate?.why?.join('; ') ?? null, 'plan-waits');
      // Unit 55 (55-24): the always-wait codes, for the notification's fixed words.
      s.stop.reasons = (r.gate?.waits ?? []).map((w) => w.code);
      // 55-18: the gate block's first line under your autonomous preset.
      if (r.gate?.autonomous && (r.gate?.why ?? []).length) s.stop.autonomousWhy = r.gate.why;
      return s;
    }
    case 'build':
    case 'hand-over':
    case 'back-to-fix':
    // Unit 56c (56c-2): `replan`, a wrong locked red test sent the ticket back to its plan.
    case 'recheck': return ['handed-over', 'checks-failed', 'replan', 'sent-back'].includes(o) ? { go: true } : stop('needs-you', `look at it (mirai show ${ticket}), then mirai run ${ticket} again`);
    case 'fix': return ['handed-over', 'checks-failed', 'replan'].includes(o) || (o === 'needs-you' && /rounds in one command/.test(why ?? '')) ? { go: true } : stop('needs-you', `look at it (mirai show ${ticket}), then mirai run ${ticket} again`);
    case 'review': return ['pass', 'changes', 'replan'].includes(o) ? { go: true } : stop('needs-you', `look at it (mirai show ${ticket}), then mirai run ${ticket} again`);
    case 'judge': return o === 'judged' ? { go: true } : stop('needs-you', `mirai run ${ticket}`);
    // Unit 50: a QA pass goes on to the proofs; a FAIL to the developer's fix round.
    case 'qa': return ['pass', 'fail'].includes(o) ? { go: true } : stop('needs-you', `look at it (mirai show ${ticket}), then mirai run ${ticket} again`);
    // Unit 51: Ivy's test written goes on to the review; an app bug or a missing selector to Kai's round.
    case 'e2e': return ['written', 'fail'].includes(o) ? { go: true } : stop('needs-you', `look at it (mirai show ${ticket}), then mirai run ${ticket} again`);
    // Unit 43: a failing trace sent the ticket back to the fix loop (or to its re-plan): go on.
    case 'proofs': return o === 'recorded' || o === 'trace-failed' ? { go: true } : withGateTests(stop('needs-you', `look at it (mirai show ${ticket}); the failing tests are above`), r);
    // Unit 53: an epic ticket's MR goes on to the land; landed, the ticket is done for this run (53-18).
    case 'ship': return ['opened', 'updated', 'unchanged'].includes(o) ? (r.epic ? { go: true } : { shipped: true }) : stop('needs-you', `mirai show ${ticket}`);
    case 'land': {
      if (o === 'landed') return { shipped: true };
      if (o === 'moved') return { go: true };
      // Unit 55 (55-24): the land's condition, so a notification takes its fixed words, never the why.
      const s = stop('needs-you', `look at it (mirai show ${ticket}), then mirai run ${ticket} again`, `${r.condition ? `${r.condition}: ` : ''}${why ?? ''}`);
      return { stop: { ...s.stop, land: { condition: r.condition ?? (o === 'refused' ? 'refused' : null), outcome: o } } };
    }
    case 'rebase': return ['rebased', 'attempted'].includes(o) ? { go: true } : stop('needs-you', `look at it (mirai show ${ticket}), then mirai run ${ticket} again`);
    default: return stop('needs-you', `mirai show ${ticket}`);
  }
}

// Where the run may start: the integration branch with a clean tree, or the ticket's own branch
// (its build record's, or one registered to it: a build killed before its record leaves only that).
export function checkStart(store, ticket, trust) {
  const last = readBuild(store, ticket);
  const own = new Set([...(last?.branch ? [last.branch] : []), ...ticketBranches(store, ticket)]);
  if (workTreeChanges(store.checkout, store.gitEnv).length) {
    // A step cut short (a crash, a kill) leaves its work uncommitted: throwing it away is yours.
    const mid = readTicketStatus(store, ticket)?.status?.state === 'in-progress' && own.has(symbolicBranch(store.checkout, 'HEAD', store.gitEnv));
    throw fail('the work tree has uncommitted changes', 'dirty-tree', mid ? `a step of ${ticket} was cut short: throw it away (your typed key): mirai discard ${ticket}; then mirai resume` : 'commit or stash them first');
  }
  const here = symbolicBranch(store.checkout, 'HEAD', store.gitEnv);
  if (here === trust.branch || own.has(here)) return;
  // Unit 53 (F82): MIRAI switches and brings the branch up to date itself (prepareCheckout); this
  // is said only when that couldn't happen.
  throw fail(`the checkout is on ${here ?? 'no branch'}; a run starts on ${trust.branch} or on ${ticket}'s own branch`, 'wrong-branch', `run it again: mirai run ${ticket} switches there itself when the work tree is clean`);
}


// A stopped run of another ticket is open until it's resumed or given up (decision 6).
export function openStoppedRun(store) {
  const s = readRunState(store);
  return s && s.state === 'stopped' && s.ticket && s.abandoned !== true ? s : null;
}

// Unit 51k (pilot F112): the gate a ticket waits at for you ('gate-plan', 'gate-qa'), or null.
export function waitsAtGate(store, ticket, { cwd, env }) {
  try {
    const trust = snapshot({ cwd, env });
    const n = nextStep({ store, ticket, trust, config: trustedConfig(trust), keys: branchKeys(store.checkout, store.branch, store.gitEnv) });
    return ['gate-plan', 'gate-qa'].includes(n.stop?.kind) ? n.stop.kind : null;
  } catch {
    return null;
  }
}

// The stopped run that keeps other tickets from running, or null (unit 51k, F112): a run stopped
// only because its ticket waits for your approval doesn't; the ticket keeps its state, and
// `mirai run <it>` goes on after the approval.
// Unit 52 (F131): a stopped run whose ticket has no status never blocks another ticket. It is given
// up (`abandoned: true`, as `resume --abandon` does); `notes` gets one line saying so.
export function blockingStoppedRun(store, { cwd, env, notes = null }) {
  const open = openStoppedRun(store);
  if (!open) return null;
  if (!knownTicket(store, open.ticket)) {
    if (giveUpRun(store, open.run_id)) notes?.push(`a stopped run of ${open.ticket} (no such ticket) was given up`);
    return null;
  }
  return !waitsAtGate(store, open.ticket, { cwd, env }) ? open : null;
}

// Unit 56c (56c-11): the words for a set-aside run, at the start of the run that set it aside.
export const stillWaitsLine = (a) => `${a.ticket}'s run stopped for you and still waits: ${setAsideCommand(a)} continues it`;

// Unit 53 (F133): the open stopped run as `mirai run` would treat it, read only (nothing is given up
// or written): { ...run, view: 'gives-up' } for a ticket with no status (the next run gives it up),
// { view: 'gate', gate } for a run waiting at your approval (it blocks nothing), else { view:
// 'waits', command }; null when no stopped run is open.
export function stoppedRunView(store, { cwd, env }) {
  const open = openStoppedRun(store);
  if (!open) return null;
  if (!knownTicket(store, open.ticket)) return { ...open, view: 'gives-up' };
  const gate = waitsAtGate(store, open.ticket, { cwd, env });
  // Unit 56c (56c-11): it no longer blocks; it waits for `mirai run <it>` (`command`).
  return gate ? { ...open, view: 'gate', gate } : { ...open, view: 'waits', command: setAsideCommand({ ticket: open.ticket, ...(open.queue?.names ? { names: open.queue.names } : open.queue?.all ? { all: true } : {}) }) };
}

// Whether MIRAI has a status for `ticket` (a read error counts as known: it's a store problem, said
// where it's read, never a reason to give a run up).
export function knownTicket(store, ticket) {
  try {
    return Boolean(readTicketStatus(store, ticket)?.status);
  } catch {
    return true;
  }
}

// Unit 52 (F131): the refusal for a key MIRAI has no status for, before any lock or run state. The
// hint lists up to 5 keys, those in progress first.
export function unknownTicketError(store, ticket) {
  let keys = [];
  try {
    keys = ticketsInStore(store).map((t) => {
      try {
        return { t, state: readTicketStatus(store, t)?.status?.state ?? null };
      } catch {
        return { t, state: null };
      }
    }).filter((k) => k.state);
  } catch {
    keys = [];
  }
  const busy = keys.filter((k) => k.state === 'in-progress' || k.state === 'in-review');
  const pool = busy.length ? busy : keys;
  const shown = pool.slice(0, 5).map((k) => k.t);
  const list = shown.length ? ` (${busy.length ? 'in progress' : 'known'}: ${shown.join(', ')}${pool.length > shown.length ? ', …' : ''})` : ' (none yet: mirai approve <ticket> --file <path> adds one)';
  return fail(`${ticket} isn't a ticket MIRAI knows`, 'unknown-ticket', `check the key: mirai status lists the tickets${list}`);
}

// The run. `via`: 'terminal' or 'session'. `resume`: { runId, move(store) } to continue a stopped
// run: `move` makes your stopped → running move (signed, or request-confirmed). Returns
// { ticket, runId, outcome: 'finished' | 'stopped', stop, steps, mr, branch, notes }.
// `preflight` (unit 47): doctor's 2-second check, before the run lock; null skips it (the tests
// whose stand-in steps aren't about it).
// Unit 52: `recheck`, `power`, `wake`, `random`: the environment's stand-ins (faultContext).
export async function driveTicket({ cwd, env, ticket, via = 'terminal', resume = null, preset = null, launchOptions = {}, steps = STEPS, onEvent = () => {}, now = () => new Date(), sleep, caffeinate = stayAwake, configOverride = null, preflight = doctorPreflight, loginCheck = proveLogin, recheck = envRecheck, power = readPower, wake = readWake, random = Math.random }) {
  const store = openStore({ cwd, env });
  const notes = [];
  const say = (e) => {
    try {
      onEvent(e);
    } catch {
      // a display only
    }
  };
  // Unit 52 (F131): a key MIRAI has no status for is refused first, before any lock or run state,
  // so a mistyped key leaves nothing behind.
  if (!knownTicket(store, ticket)) throw unknownTicketError(store, ticket);
  // Unit 53 (53-16): no machine key, no land: said before anything starts; never your key instead.
  const noMachine = machineKeyMissing({ store, cwd, env, ticket, ready: machineReady });
  if (noMachine) throw fail(noMachine.why, 'needs-machine-key', 'mirai key new --machine, then publish it: mirai key publish (it proposes the key to the integration branch for review)');
  // Another ticket's stopped run is resumed or given up first.
  const open = resume ? openStoppedRun(store) : blockingStoppedRun(store, { cwd, env, notes });
  // Unit 56c (56c-11, F176; Jet's Q-2 = A): another ticket's stopped run no longer refuses this one:
  // it is set aside when this run starts, its ticket keeps its state, and `mirai run <it>` goes on.
  const setAside = !resume && open && open.ticket !== ticket ? open : null;
  if (setAside) {
    const n = stillWaitsLine({ run_id: setAside.run_id, ticket: setAside.ticket, ...(setAside.queue?.names ? { names: setAside.queue.names } : setAside.queue?.all ? { all: true } : {}) });
    notes.push(n);
    say({ type: 'paused', line: `note: ${n}` });
  }
  // Unit 53 (F82): the checkout where the ticket starts, fetched and fast-forwarded by MIRAI.
  for (const n of prepareCheckout({ store, cwd, env, ticket, extra: epicFetch({ store, cwd, env, ticket }), ...(launchOptions.hostOf ? { hostOf: launchOptions.hostOf } : {}) }).notes) {
    notes.push(n);
    say({ type: 'paused', line: `note: ${n}` });
  }
  // Unit 56d (56d-11, F98, F113): an approved lone ticket's docs merge request, published and merged
  // by MIRAI before the plan (no gate: your ticket approval covers it); its refusals stand.
  for (const n of await landLoneTicket({ cwd, env, ticket, resume, ...(launchOptions.hostOf ? { hostOf: launchOptions.hostOf } : {}) })) {
    notes.push(n);
    say({ type: 'paused', line: `note: ${n}` });
  }
  // Unit 47 (Scope 4): the night checks first, before the run lock: a red stops the run with
  // doctor's fix line, instead of at its first launch.
  if (preflight) await preflight({ cwd, env, what: `${resume ? 'mirai resume' : 'mirai run'} ${ticket}`, launchOptions });
  // Unit 51f (F68): before a ticket is planned, the test user logs in once, so a broken login stops
  // the run in minutes, not at QA after the build and the review.
  if (preflight && !resume && loginCheck && readTicketStatus(store, ticket)?.status?.state === 'ready-for-dev') {
    // The cheap refusals first: a wrong branch or a dirty tree is said before the app is started.
    checkStart(store, ticket, snapshot({ cwd, env }));
    const proof = await loginCheck({ cwd, env, root: store.checkout, config: projectInputs(store.checkout).config, say: (line) => say({ type: 'paused', line }) });
    if (!proof.ok) throw fail(`QA couldn't log in, so ${ticket} isn't started: ${proof.why}`, 'qa-login', `fix it, commit, then: mirai run ${ticket}`);
  }
  // Unit 52 (52-21, 52-22): on battery, a warning; under 20% on battery, the run doesn't start.
  const power0 = power();
  const low0 = batteryStop(power0);
  if (low0) throw fail(`${resume ? 'mirai resume' : 'mirai run'} ${ticket} didn't start: ${low0.why}`, 'power', 'plug in, then run it again');
  const warn = batteryWarning(power0);
  if (warn) {
    notes.push(warn);
    say({ type: 'paused', line: `note: ${warn}` });
  }
  // Unit 52 (52-40, F93): the launcher and this project's copy at different versions: one note.
  const vnote = versionNote(env, VERSION);
  if (vnote) {
    notes.push(vnote);
    say({ type: 'paused', line: `note: ${vnote}` });
  }
  const runId = resume?.runId ?? newRunId(now());
  const { release } = acquireRunLock(store, runId, env);
  let awake = { stop: () => {} };
  const done = [];
  let endState = 'stopped';
  let stopped = null;
  let mr = null;
  let branch = null;
  let merged = null;
  let landed = null;
  try {
    const took = await takeOver(store);
    if (took) notes.push(took);
    const trust0 = snapshot({ cwd, env });
    checkStart(store, ticket, trust0);
    const config0 = withPersonalRun(configOverride ?? trustedConfig(trust0), store);
    const last = readRunState(store);
    const cutRun = last?.state === 'stopped' && (resume || last.ticket === ticket) ? last.run_id : null;
    if (resume) {
      // Your move (decision 6): after the takeover above, so a crashed run is stopped first; signed
      // from your terminal, or confirmed by your session's request (`resume.move`).
      const s = readRunState(store);
      if (s?.state !== 'stopped' || s.run_id !== runId) throw fail(`run ${runId} isn't stopped (it's ${s?.run_id === runId ? s.state : 'not the last run'})`, 'not-resumable');
      resume.move(store);
      // A stop you asked for before the run died is older than this resume of yours (58j-S1, seed 5530).
      takeStop(store, runId);
      // Unit 55 (55-37): run.max_hours counts again from the resume.
      setRunDeadline(store, deadlineFrom(now(), config0.run?.max_hours) ?? null);
    } else {
      // A new run, over a stopped one of this same ticket, which it carries on (decision 1).
      // Unit 56c (56c-11): a set-aside run's record goes on with the next runs until its own ticket runs.
      const before = setAside ? null : readRunState(store)?.set_aside ?? null;
      const keepSetAside = before && before.ticket !== ticket && !(before.names ?? []).includes(ticket) ? before : null;
      // Unit 58i (58i-8, F241 A): one ticket runs supervised unless asked autonomous (and licensed).
      startRun(store, { runId, preset: preset === 'autonomous' && effectivePresetOf({ store, env }) === 'autonomous' ? 'autonomous' : 'supervised', deadline: deadlineFrom(now(), config0.run?.max_hours), ...(setAside ? { setAside: setAside.run_id } : {}), ...(keepSetAside ? { keepSetAside } : {}), now });
    }
    recordProgress(store, { ticket });
    awake = caffeinate();
    if (awake.note) notes.push(awake.note);
    // Unit 52 (52-9): mirai resume starts again at the same step with the breaker at 0.
    if (resume) recordFault(store, runId, { fault: false, reset: true });
    // Resumed, or started again by its name: the run before may have died right after a park.
    if (cutRun) notes.push(...plansCutOff({ store, runId: cutRun, now }));
    logLine(store, runId, { item: 'run', event: 'power', source: power0.source, ...(Number.isInteger(power0.percent) ? { percent: power0.percent } : {}) });
  } catch (err) {
    // A refusal before the first step: the run (if it started) ends stopped, nothing else is left.
    awake.stop();
    try {
      const s = readRunState(store);
      if (s?.run_id === runId && s.state === 'running') writeRunState(store, 'stopped', { ticket });
    } finally {
      release();
    }
    throw err;
  }
  try {
    // An out-of-date usage reading is refreshed before the first launch (decision 5's settings:
    // usage.stale_hours). A probe that fails is a note: your terminal warns, as before.
    if (usageCheck({ env, unattended: false }).probe && steps.probeUsage) {
      say({ type: 'step', step: 'usage-check', ticket });
      try {
        const p = await steps.probeUsage({ cwd, env, store, runId, launchOptions });
        if (p.outcome === 'usage-limit') {
          const w = await waitForReset({ store, runId, ticket, step: 'usage-check', line: p.line, config: configOverride ?? trustedConfig(snapshot({ cwd, env })), signal: launchOptions.signal ?? null, now, sleep, say, env, deadline: runDeadline(store) });
          if (w.stop) stopped = w.stop;
        } else if (p.outcome !== 'ok') notes.push(`the usage check launch ended ${p.outcome}${p.why ? `: ${p.why}` : ''}`);
      } catch (err) {
        notes.push(`the usage check launch was refused: ${err.message}`);
      }
    }
    const fx = faultContext({ store, runId, config: withPersonalRun(configOverride ?? trustedConfig(snapshot({ cwd, env })), store), say, now, sleep, signal: launchOptions.signal ?? null, recheck, power, wake, random, cwd, env });
    if (!stopped) {
      const t = await ticketSteps({ cwd, env, store, runId, ticket, via, launchOptions, steps, say, now, sleep, configOverride, done, notes, fx });
      ({ stopped, endState, mr, branch, merged, landed } = { stopped: fx.asks.settled(t.stopped, { ticket }), endState: t.endState, mr: t.mr, branch: t.branch, merged: t.merged, landed: t.landed ?? null });
    }
  } finally {
    try {
      // After the MR, back on the integration branch with a clean tree (design/03). Unit 56c (56c-6,
      // F172): for every end with a clean tree (a park, a stop, a blocked step), so the next ticket
      // never starts on this one's branch; `mirai run <it>` switches back to its branch (53, F82).
      {
        const t = snapshot({ cwd, env });
        if (!workTreeChanges(store.checkout, store.gitEnv).length && symbolicBranch(store.checkout, 'HEAD', store.gitEnv) !== t.branch) switchBranch(store.checkout, t.branch, null, store.gitEnv);
      }
    } catch (err) {
      notes.push(`couldn't switch back to the integration branch: ${err.message}`);
    }
    try {
      const s = readRunState(store);
      if (s?.run_id === runId && ['running', 'paused'].includes(s.state)) writeRunState(store, endState, { ticket });
      // The run's whole measured share (D-57), from its own launch lines.
      let share = 0;
      try {
        share = readRunLog(store, runId).lines.filter((l) => l.event === 'agent_run' && typeof l.limit_share === 'number').reduce((t, l) => t + l.limit_share, 0);
      } catch {
        share = 0;
      }
      withSeq(store, ({ take, runLine }) => runLine(runId, take(), { item: 'run', event: 'run_finished', tickets_done: endState === 'finished' ? 1 : 0, tickets_parked: stopped?.kind === 'parked' ? 1 : 0, limit_share: Math.min(100, Math.round(share * 100) / 100), ...(stopped?.code && /^[a-z][a-z0-9_-]{0,63}$/.test(stopped.code) ? { stop_code: stopped.code } : {}), ...(stopped?.usage ? { usage: usageNumbers(stopped.usage) } : {}), ...(stopped?.fault_code ? { fault_code: stopped.fault_code } : {}), ...errorFields(stopped), ...refusedFields(stopped) }));
    } finally {
      awake.stop();
      release();
    }
    // Unit 29a, 56 (56-5): the run's report, saved once it has ended (a failure is a note and a
    // `report_failed` line, never the run's). A one-ticket run notifies nothing (K4).
    if (steps.writeRunReport) {
      try {
        await steps.writeRunReport({ cwd, env, runId, extra: { notes: [...notes] }, ...(launchOptions.hostOf ? { hostOf: launchOptions.hostOf } : {}) });
      } catch (err) {
        if (!err?.reportFailedLogged) logReportFailed(store, runId, err);
        notes.push(`the run's report wasn't saved: ${err.message}; mirai report ${runId} builds it`);
      }
    }
  }
  // Unit 18h: what's waiting to move, on the run's last lines.
  try {
    const g = gapNote(store, { now });
    if (g) notes.push(`${g.line} (next: ${g.next ?? 'mirai redteam run'})`);
  } catch {
    // a note only
  }
  const here = symbolicBranch(store.checkout, 'HEAD', store.gitEnv);
  return { ticket, runId, outcome: endState, stop: stopped, steps: done, mr, branch: branch ?? here, here, notes, ...(merged ? { merged } : {}), ...(landed ? { landed } : {}) };
}

// Unit 52 (Scope 2–5): what a run does around its steps when the environment fails, all of it
// replaceable in tests: `recheck` (Docker answers, its disk isn't red, the images exist), `power`
// (pmset), `wake` (sysctl), `random` (the backoff's jitter), `breaker` (loop.breaker).
export const FAULT_WAIT_MS = 60_000;
export const WAKE_WAIT_MS = 180_000;
export const WAKE_POLL_MS = 10_000;
export const API_BACKOFF_S = Object.freeze([60, 240, 900]);
const BEAT_MS = 30_000;

export function faultContext({ store, runId, config, say, now, sleep = defaultSleep, signal = null, recheck = envRecheck, power = readPower, wake = readWake, random = Math.random, cwd, env }) {
  // Unit 55 (55-37): the run's deadline (run.max_hours from its start), read from the run state.
  // Unit 58j (T5): every wait and safe point of the run also listens for `mirai stop` and a new run.
  const asks = listenForAsks({ store, runId, signal, sleep });
  return { store, runId, limit: config?.loop?.breaker ?? BREAKER_DEFAULT, deadline: runDeadline(store), maxHours: config?.run?.max_hours ?? null, say, now, sleep: asks.sleep, signal: asks.signal, asks, recheck: () => recheck({ cwd, env, store }), power, wake, random };
}

// A wait in short sleeps with the heartbeat fresh. Returns 'done', 'interrupted' or 'stop-by'.
async function waitInRun(fx, ms, { ticket, step, progress }) {
  const until = fx.now().getTime() + ms;
  while (fx.now().getTime() < until) {
    if (fx.signal?.aborted) return 'interrupted';
    try {
      writeHeartbeat(fx.store, { runId: fx.runId, ticket, step, progress: progress.slice(0, 300) });
    } catch {
      // a status detail
    }
    await fx.sleep(Math.min(BEAT_MS, Math.max(0, until - fx.now().getTime())), fx.signal);
  }
  return fx.signal?.aborted ? 'interrupted' : 'done';
}

// The words of one fault in a row, for the breaker's stop.
const whereWords = (f) => ({
  preflight: `before ${f.ticket}`, recheck: 'again 60 s later', wake: `after a sleep, at ${f.step ?? 'a step'} of ${f.ticket}`,
  'test-run': `in the tests of ${f.ticket}'s ${f.step ?? 'step'}`, step: `during ${f.step ?? 'a step'} of ${f.ticket}`,
}[f.where] ?? `at ${f.ticket}`);

// The breaker's stop, in words (52-9): "2 environment faults in a row: Docker doesn't answer (before
// SAMPLE-91, and again 60 s later)", the last fault's fix, and Next: mirai resume.
export function breakerStop(faults, last) {
  const list = faults.length ? faults : [{ code: last.code, where: 'step', ticket: '?' }];
  const same = list.every((f) => f.code === list[0].code);
  const what = same ? `${FAULT_WHAT[list[0].code]} (${list.map(whereWords).join(', and ')})` : list.map((f) => `${FAULT_WHAT[f.code]} ${whereWords(f)}`).join(', then ');
  // Unit 58i (A.1): where the first fault in the row was seen: `stack-down` at a preflight is the
  // run's, inside a ticket's step it is that ticket's.
  return { kind: 'breaker', fault_code: last.code, why: `${list.length} environment faults in a row: ${what}`, next: last.fix ?? faultFix(last.code, last), fix: last.fix ?? faultFix(last.code, last), ...(typeof list[0]?.where === 'string' ? { where: list[0].where } : {}) };
}

export const logLine = (store, runId, line) => {
  try {
    withSeq(store, ({ take, runLine }) => runLine(runId, take(), line));
  } catch {
    // a record only, never the run's
  }
};

// One environment fault (52-5, 52-6): counted; at the breaker the run stops; else MIRAI waits 60 s
// and checks again (a check that fails is the next fault). Returns { stop } or { retry: true }.
export async function onFault(fx, fault, { where, ticket, step = null, launchId = null }) {
  let f = fault;
  let at = where;
  for (;;) {
    const b = recordFault(fx.store, fx.runId, { fault: true, limit: fx.limit, detail: { code: f.code, where: at, ticket, ...(step ? { step } : {}) } });
    logLine(fx.store, fx.runId, { item: ticket, event: 'env_fault', ticket, ...(step ? { step } : {}), code: f.code, count: b.count, why: String(f.why ?? FAULT_WHAT[f.code]).replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 300) || FAULT_WHAT[f.code], where: at, ...(launchId ? { launch_id: launchId } : {}) });
    if (b.trip) return { stop: { ...breakerStop(b.faults, f), ...(f.code === 'offline' ? { fault_why: f.why } : {}) } };
    fx.say({ type: 'paused', line: `environment fault: ${FAULT_WHAT[f.code]}${f.why ? ` (${String(f.why).slice(0, 160)})` : ''}; waiting 60 s, then checking again. Ctrl-C stops; mirai resume continues later` });
    const w = await waitInRun(fx, FAULT_WAIT_MS, { ticket, step: step ?? undefined, progress: `waiting 60 s after a fault: ${FAULT_WHAT[f.code]}` });
    if (w === 'interrupted') return { stop: { kind: 'interrupted', why: 'stopped by you while waiting after an environment fault', next: 'continue: mirai resume' } };
    const rc = await fx.recheck();
    if (rc.ok) {
      fx.say({ type: 'resumed', line: `checked again: ${rc.line ?? 'Docker answers'}; ${step ?? 'the next step'} again` });
      return { retry: true };
    }
    [f, at] = [rc.fault, 'recheck'];
  }
}

// The API's state in words (52-13).
const apiWords = (status) => (status === 529 ? `overloaded (529)` : status === 429 ? 'rate-limited (429)' : status ? `failing (${status})` : 'failing');
const statusOf = (r, fault) => {
  const l = lastLaunch(r);
  if (Number.isInteger(l?.api_status)) return l.api_status;
  const m = /\b(429|500|502|503|504|529)\b/.exec(`${fault?.why ?? ''} ${l?.why ?? ''}`);
  return m ? Number(m[1]) : null;
};

// Unit 52 (52-23): after a step the Mac slept through, the check: Docker back within 3 minutes.
async function afterSleep(fx, { ticket, step, sleptMs }) {
  const minutes = sleptWords(sleptMs);
  fx.say({ type: 'paused', line: `the Mac slept ${minutes} during ${step} (lid closed?): checking Docker, its disk and the images` });
  const until = fx.now().getTime() + WAKE_WAIT_MS;
  let rc = await fx.recheck();
  while (!rc.ok && fx.now().getTime() < until) {
    if ((await waitInRun(fx, WAKE_POLL_MS, { ticket, step, progress: `the Mac slept ${minutes}: waiting for Docker` })) === 'interrupted') break;
    rc = await fx.recheck();
  }
  logLine(fx.store, fx.runId, { item: ticket, event: 'wake_gap', step, slept_s: Math.round(sleptMs / 1000), recheck: rc.ok ? 'ok' : 'failed' });
  if (rc.ok) return { note: `the Mac slept ${minutes} during ${step} (lid closed?); Docker came back` };
  logLine(fx.store, fx.runId, { item: ticket, event: 'env_fault', ticket, step, code: 'sleep', count: 1, why: `the Mac slept ${minutes} during ${step}`, where: 'wake' });
  return { stop: { kind: 'fault', fault_code: 'sleep', why: `the Mac slept ${minutes} during ${step} (lid closed?), and Docker didn't come back in 3 minutes`, next: faultFix('sleep'), fix: faultFix('sleep') } };
}

// The baseline of the integration branch, whose commit is checked out (decision 4a): reused when this
// commit has one, never allowed to grow without you. The stop when it can't be used, or null.
async function baselineStop({ cwd, env, steps, say, branch, commit = null, start = {} }) {
  let b;
  try {
    b = await steps.recordBaseline({ cwd, env, ...(commit ? { commit } : {}), ...start, refuseGrowth: true, onEvent: (e) => say({ type: 'baseline', event: e }) });
  } catch (err) {
    return { kind: 'baseline', why: `the baseline of ${branch}: ${err.message}`, next: err.hint ?? `look at it, then: mirai baseline` };
  }
  return b.baseline?.complete === false ? { kind: 'baseline', why: `the baseline of ${branch} is incomplete`, next: 'mirai baseline show, then mirai baseline' } : null;
}
// Unit 58j: the baseline an unattended run starts from, recorded before its first launch: MIRAI's own docs
// merge makes a new commit of the integration branch every time. From whichever branch you are on, with a
// clean tree (it comes back to it). The stop when it can't be used ({ why, next }): the run doesn't start; or null.
export async function startBaseline({ cwd, env, store, steps = STEPS, say = () => {}, signal = null }) {
  const { branch, baseSha } = snapshot({ cwd, env });
  if (readBaseline(store, baseSha)?.complete) return null;
  const here = symbolicBranch(store.checkout, 'HEAD', store.gitEnv);
  say({ type: 'step', step: 'baseline' });
  // On the branch itself, as `mirai baseline`: nothing to switch.
  const back = here === branch ? null : detachedAt({ store, sha: baseSha });
  let bad;
  try {
    bad = await baselineStop({ cwd, env, steps, say, branch, commit: back ? baseSha : null, start: { cleanFirst: true, ...(signal ? { signal } : {}) } });
  } finally {
    back?.();
  }
  if (signal?.aborted) return { why: 'you stopped it while it recorded the baseline; nothing was started', next: 'run it again when you want it' };
  return bad && back ? { ...bad, next: `${bad.next} (on ${branch}: git switch ${branch} first)` } : bad;
}

// Unit 58j (T1, F291): a step found no baseline for the integration branch's commit (it moved while a
// ticket was under way): recorded there, and the checkout is back on the step's branch for its next try.
// `commit`: the older commit of it a ticket's branch starts from, checked out for that alone. `alone`: nobody looks on (startBaseline's rule).
async function freshBaseline({ cwd, env, store, steps, say, ticket, commit = null, alone = false }) {
  const start = { cleanFirst: alone };
  let branch;
  let was;
  try {
    const trust = snapshot({ cwd, env });
    branch = trust.branch;
    if (commit && commit !== trust.baseSha) {
      say({ type: 'step', step: 'baseline', ticket });
      const at = checkoutAt({ store, sha: commit, name: ticket });
      try {
        const bad = await baselineStop({ cwd, env, steps, say, branch, commit, start });
        // `mirai baseline` is for the branch's latest commit: here a new start from that one is the way out.
        return bad && { ...bad, why: `${bad.why} (at ${commit.slice(0, 12)}, the older commit ${ticket} starts from)`, next: `mirai restart ${ticket}` };
      } finally {
        at.back();
      }
    }
    was = symbolicBranch(store.checkout, 'HEAD', store.gitEnv);
    if (was !== branch) switchBranch(store.checkout, branch, null, store.gitEnv);
  } catch (err) {
    return errorStop(err, 'branch-switch', ticket, say, store);
  }
  say({ type: 'step', step: 'baseline', ticket });
  const bad = await baselineStop({ cwd, env, steps, say, branch, start });
  try {
    if (was && was !== branch) switchBranch(store.checkout, was, null, store.gitEnv);
  } catch (err) {
    return bad ?? errorStop(err, 'branch-switch', ticket, say, store);
  }
  return bad;
}

// The steps of one ticket, under a run that has started (driveTicket, driveQueue). Returns
// { stopped, endState, mr, branch, merged }.
export async function ticketSteps({ cwd, env, store, runId, ticket, via, launchOptions, steps, say, now, sleep, configOverride, done, notes, fx }) {
  const refusedAt = (step, err) => ({ stopped: unexpected(err) ? errorStop(err, 'step', ticket, say, store) : { kind: 'refused', why: `${step} of ${ticket}: ${err.message}`, next: err.hint ?? `mirai show ${ticket}`, code: err.code ?? null, ...(wholeRun(err) ? { whole_run: true } : {}) }, endState: 'stopped', mr: null, branch: null, merged: null });
  // Unit 53 (53-22, F79): a ticket picked up again on a base that moved is rebased onto the latest
  // one before its next step, so commits made meanwhile (test data, other tickets) reach it.
  // F372: a land whose merge was sent and never answered goes first: it asks the host. If that merge
  // happened, it moved the epic branch itself, and a rebase would do the landed work again.
  if (landSent(store, ticket)) {
    say({ type: 'step', step: 'land', ticket });
    try {
      const l = await runStep('land', { cwd, env, ticket, run: { store, runId, deadline: fx.deadline, sleep: fx.sleep, signal: fx.signal }, launchOptions, steps });
      done.push({ step: 'land', outcome: l.outcome, why: l.why ?? null });
      if (l.outcome === 'landed') clearAttempt(store, ticket);
      // Merged by somebody else: yours, and never a rebase of it.
      if (l.condition === 'merged-elsewhere') return { stopped: afterStep('land', l, ticket).stop, endState: 'stopped', mr: null, branch: null, merged: null };
    } catch (err) {
      return refusedAt('land', err);
    }
  } else if (baseMoved({ cwd, env, store, ticket, ...(launchOptions.hostOf ? { hostOf: launchOptions.hostOf } : {}) })) {
    say({ type: 'step', step: 'rebase', ticket });
    try {
      const rb = await runStep('rebase', { cwd, env, ticket, run: { store, runId }, launchOptions, steps });
      done.push({ step: 'rebase', outcome: rb.outcome, why: rb.why ?? null });
      notes.push(rb.outcome === 'rebased' ? `${ticket} was on an old base: rebased onto ${String(rb.onto).slice(0, 7)}${rb.patchSame ? ' (the same change: the review stands; QA and the checks run again)' : ''}` : rb.outcome === 'attempted' ? `${ticket} doesn't apply cleanly on the latest base: one attempt to resolve it (${(rb.files ?? []).slice(0, 5).join(', ')})` : `${ticket}'s base: ${rb.outcome}`);
    } catch (err) {
      return refusedAt('rebase', err);
    }
  }
  // A queue, or a run whose plans MIRAI approves itself.
  const alone = fx.queued === true || readRunState(store)?.preset === 'autonomous';
  let stopped = null;
  let endState = 'stopped';
  let mr = null;
  let branch = null;
  let merged = null;
  let landed = null;
  let api = { key: null, tries: 0 };
  let gateTests = null;
  // Unit 58j (T1): a stop whose cause passes is tried once more by MIRAI (src/run/again.js).
  for (;;) {
    for (let i = 0; i < MAX_STEPS && !stopped; i++) {
      if (fx.asks.stopAsked()) {
        stopped = { kind: 'interrupted', why: 'stopped by you', next: 'continue: mirai resume' };
        break;
      }
      // Unit 56b (56-4): the trust snapshot, the config, the keys and the next step's read: a throw
      // here is an `error` stop, never a run left `finished` with no report.
      let trust;
      let config;
      let n;
      try {
        // Unit 58j (S3): what an earlier attempt left (its branch, its records) goes first; a tree with
        // changes is said by the step's own check.
        clearOldWork(store, ticket);
        const undone = undoHalfMove(store, ticket);
        if (undone) notes.push(`${ticket}: a step a crash had cut is taken back and runs again (its commit is kept as ${undone})`);
        trust = snapshot({ cwd, env });
        config = configOverride ?? trustedConfig(trust);
        const keys = branchKeys(store.checkout, store.branch, store.gitEnv);
        if (readTicketStatus(store, ticket)?.status?.state === 'in-progress') withdrawRejected(store, ticket, keys);
        n = nextStep({ store, ticket, trust, config, keys });
      } catch (err) {
        // Dropped, or put back to a draft, while the run worked: that ticket's end, never the run's.
        stopped = err?.code === 'not-runnable' ? { kind: 'refused', code: err.code, why: err.message, next: err.hint ?? `mirai show ${ticket}` } : errorStop(err, 'next-step', ticket, say, store);
        break;
      }
      if (n.merged) {
        merged = n.merged;
        mr = n.merged.mr;
        endState = 'finished';
        notes.push(`${ticket} is done: merged${n.merged.mergeSha ? ` as ${String(n.merged.mergeSha).slice(0, 7)}` : ''}; nothing to run`);
        break;
      }
      if (n.done) {
        mr = n.done.mr;
        branch = n.done.branch;
        if (n.done.landed) landed = { epic: flowEpic({ store, cwd, env, ticket }), branch: n.done.epicBranch ?? null };
        endState = 'finished';
        break;
      }
      if (n.stop) {
        stopped = n.stop;
        break;
      }
      // Unit 55 (55-5, 55-37): past the run's deadline (run.max_hours), the run ends at this step
      // boundary, never inside a launch; the ticket keeps its state and resumes from here.
      if (Number.isFinite(fx.deadline) && fx.now().getTime() >= fx.deadline) {
        stopped = maxHoursStop(fx, ticket);
        break;
      }
      // The session stops before your key signs (decision 2).
      // Unit 29b: unless the machine key signs MIRAI's records here.
      if (n.step === 'proofs' && via === 'session' && !machineReady(env, store)) {
        stopped = { kind: 'gate-proofs', why: `${ticket}'s review passed; its proofs are signed with your key, in your terminal only, until the machine key is set up (mirai key new --machine)`, next: `in your terminal: mirai gate record ${ticket}; then /mirai run ${ticket}` };
        break;
      }
      // Unit 52 (52-22): on battery under 20%, a clean stop before the next step (never a fault).
      const p = fx.power();
      const low = batteryStop(p, { before: n.step });
      if (low) {
        logLine(store, runId, { item: ticket, event: 'power', source: p.source, ...(Number.isInteger(p.percent) ? { percent: p.percent } : {}) });
        stopped = low;
        break;
      }
      // The ticket's branch, for the steps that work on it.
      // Unit 56b (56-4): a switch that fails (an untracked file in the way) is the `error` stop too.
      try {
        if (n.branch && symbolicBranch(store.checkout, 'HEAD', store.gitEnv) !== n.branch) switchBranch(store.checkout, n.branch, null, store.gitEnv);
      } catch (err) {
        stopped = errorStop(err, 'branch-switch', ticket, say, store);
        break;
      }
      // The baseline before a build from the integration branch (decision 4a): reused when this
      // commit has one; never allowed to grow without you.
      if (n.step === 'build' && symbolicBranch(store.checkout, 'HEAD', store.gitEnv) === trust.branch) {
        const bad = await freshBaseline({ cwd, env, store, steps, say, ticket, alone });
        if (bad) {
          stopped = bad;
          break;
        }
      }
      // Unit 53 (53-21): inside the conflict attempt Kai gets one launch, never a second.
      const attempt = readAttempt(store, ticket);
      if (attempt && n.step === 'fix' && attempt.kai) {
        const note = attemptFailed(store, ticket, 'kai', 'a second fix round: the attempt gives the developer one launch');
        stopped = { kind: 'parked', step: n.step, why: `${ticket} is parked (rebase-conflict): ${note}`, next: `look at it: mirai show ${ticket}; then ${unparkCommand(ticket, 'rebase-conflict')}` };
        break;
      }
      say({ type: 'step', step: n.step, ticket });
      recordProgress(store, { ticket, step: n.step });
      writeHeartbeat(store, { runId, ticket, step: n.step });
      const mark = wakeMark({ now: () => fx.now().getTime() });
      let r;
      try {
        r = await runStep(n.step, { cwd, env, ticket, run: { store, runId, deadline: fx.deadline, sleep: fx.sleep, signal: fx.signal }, launchOptions, steps });
      } catch (err) {
        // Unit 52: a store write that hit a full disk is an environment fault, not a refusal.
        const full = envFault(err);
        if (full) r = { outcome: 'env-fault', why: err.message, fault: full };
        else if (err?.code === 'taken-back') r = { outcome: 'plan-withdrawn', why: err.message };
        // Unit 54 (54-66, F140): Ctrl-C during a step stops git's child too; that is your stop, not a
        // fault or a refusal (the words of 'killed' in afterStep).
        else if (err?.code === 'git-interrupted' || launchOptions.signal?.aborted) {
          stopped = { kind: 'interrupted', why: `${n.step} of ${ticket}: stopped by you`, next: 'continue: mirai resume' };
          break;
        } else if (unexpected(err)) {
          stopped = { ...errorStop(err, 'step', ticket, say, store), step: n.step };
          break;
        } else {
          stopped = { kind: err?.code?.startsWith?.('usage-') ? 'limit' : 'refused', step: n.step, why: `${n.step} of ${ticket}: ${err.message}`, next: err.hint ?? `mirai show ${ticket}`, code: err.code ?? null, exit: err.exitCode ?? null, ...(err.usage ? { usage: err.usage } : {}), ...(err.baseline_for ? { baseline_for: err.baseline_for } : {}), ...(typeof err.next === 'string' ? { command: err.next } : {}), ...(wholeRun(err) ? { whole_run: true } : {}) };
          break;
        }
      }
      done.push({ step: n.step, outcome: r.outcome, why: r.why ?? null });
      if (n.step === 'judge') notes.push(...r.notes ?? []);
      say({ type: 'step-done', step: n.step, ticket, outcome: r.outcome, why: r.why ?? null, result: r });
      if (gateTests && r.outcome === 'recorded') {
        logLine(store, runId, { item: ticket, event: 'gate_flaky', ticket, tests: gateTests });
        notes.push(`${ticket}: its final gate failed (${gateTests.join(', ')}) and passed at the second try, on the same code: a flaky test`);
      }
      // The second try alone: any later gate is of other code (one a fault cut runs again, 52-8).
      if (!r.fault) gateTests = null;
      // Unit 52 (52-23): a sleep during the step: said, and Docker checked before anything goes on.
      const slept = sleptSince(mark, wakeMark({ now: () => fx.now().getTime() }), fx.wake());
      if (slept.slept) {
        const a = await afterSleep(fx, { ticket, step: n.step, sleptMs: slept.ms });
        if (a.stop) {
          stopped = a.stop;
          break;
        }
        notes.push(a.note);
      }
      // Unit 52 (52-4): an environment fault, from the step's result, its launch or its test runs.
      const fault = r.outcome === 'env-fault' || r.fault ? envFault(r) : null;
      if (fault) {
        const launch = lastLaunch(r);
        // Claude's API (52-13): up to 3 retries after 1, 4 and 15 minutes (±20%); the 4th is one fault.
        // F372: no connection waits the same way in a lone run; a queue run pauses at the second one and
        // checks the network itself (src/run/queue.js), so it goes on minutes after the connection is back.
        if (fault.code === 'api' || (fault.code === 'offline' && !fx.queued)) {
          const key = `${ticket}:${n.step}`;
          api = { key, tries: api.key === key ? api.tries + 1 : 1 };
          if (api.tries <= API_BACKOFF_S.length) {
            const waitS = Math.round(API_BACKOFF_S[api.tries - 1] * (0.8 + 0.4 * fx.random()));
            const status = statusOf(r, fault);
            const [state, fix] = [fault.code === 'offline' ? 'not reachable (no internet)' : apiWords(status), faultFix(fault.code)];
            if (Number.isFinite(fx.deadline) && fx.now().getTime() + waitS * 1000 > fx.deadline) {
              stopped = { kind: 'fault', fault_code: fault.code, code: 'max-hours', why: `Claude's API is ${state}; the next try (in ${Math.max(1, Math.round(waitS / 60))} min) would be after ${DEADLINE_WORDS} (${fx.maxHours ?? '?'} h)`, next: fix, fix };
              break;
            }
            logLine(store, runId, { item: ticket, event: 'api_retry', ticket, step: n.step, attempt: api.tries, wait_s: waitS, ...(status ? { status } : {}), ...(launch?.id ? { launch_id: launch.id } : {}) });
            const line = `waiting ${Math.max(1, Math.round(waitS / 60))} min: Claude's API is ${state}; retry ${api.tries} of ${API_BACKOFF_S.length}. Ctrl-C stops; mirai resume continues later`;
            say({ type: 'paused', line });
            if ((await waitInRun(fx, waitS * 1000, { ticket, step: n.step, progress: line })) === 'interrupted') {
              stopped = { kind: 'interrupted', why: 'stopped by you while waiting for Claude\'s API', next: 'continue: mirai resume' };
              break;
            }
            continue;
          }
          api = { key: null, tries: 0 };
        }
        const h = await onFault(fx, fault, { where: r.fault?.level ? 'test-run' : 'step', ticket, step: n.step, launchId: launch?.id ?? null });
        if (h.stop) {
          stopped = h.stop;
          break;
        }
        continue;
      }
      // A step that ended without an environment fault resets the breaker (52-5).
      if (!['usage-limit', 'killed'].includes(r.outcome)) {
        recordFault(store, runId, { fault: false, limit: fx.limit });
        api = { key: null, tries: 0 };
      }
      // Unit 53 (53-21): a failed step of the conflict attempt parks the ticket, naming the step.
      if (attempt && !['usage-limit', 'killed', 'env-fault', 'plan-withdrawn'].includes(r.outcome)) {
        // A passing cause gets its one more try here too (T1): until then neither Kai's launch nor the attempt
        // counts as used.
        const passes = againCause(afterStep(n.step, r, ticket).stop);
        const once = Boolean(passes) && againLeft(store, ticket, n.step, passes.cause);
        if (n.step === 'fix' && !once) markKai(store, ticket);
        const failedAt = once ? null : attemptStep(n.step, r);
        if (failedAt) {
          const note = attemptFailed(store, ticket, failedAt, r.why ?? r.outcome);
          stopped = { kind: 'parked', step: n.step, why: `${ticket} is parked (rebase-conflict): ${note}`, next: `look at it: mirai show ${ticket}; then ${unparkCommand(ticket, 'rebase-conflict')}` };
          break;
        }
        if (n.step === 'land' && r.outcome === 'landed') clearAttempt(store, ticket);
      }
      // Unit 56b (56-4): the config read after a step is the next step's read: a throw is the error stop.
      let config1;
      try {
        config1 = configOverride ?? trustedConfig(snapshot({ cwd, env }));
      } catch (err) {
        stopped = errorStop(err, 'next-step', ticket, say, store);
        break;
      }
      const a = afterStep(n.step, r, ticket);
      if (a.limit) {
        const line = lastLaunch(r)?.line ?? null;
        const w = await waitForReset({ store, runId, ticket, step: n.step, line, config: config1, signal: fx.signal, now, sleep: fx.sleep, say, env, probe: steps.probeUsage ? () => steps.probeUsage({ cwd, env, store, runId, launchOptions }) : null, deadline: fx.deadline });
        if (w.stop) {
          stopped = w.stop;
          break;
        }
        continue;
      }
      if (a.shipped) {
        mr = r.mr?.url ?? null;
        branch = r.branch ?? null;
        if (n.step === 'land') landed = { epic: flowEpic({ store, cwd, env, ticket }), branch: r.epic ?? null, mergeSha: r.mergeSha ?? null };
        endState = 'finished';
        break;
      }
      if (a.stop) {
        stopped = a.stop;
        break;
      }
    }
    if (!stopped && endState !== 'finished') stopped = { kind: 'needs-you', code: 'max-steps', why: `${MAX_STEPS} steps in one run`, next: `mirai run ${ticket}` };
    if (!stopped) break;
    // A stop that names the ticket it needs is the queue's (58i-19): a second try can't make it land.
    const baselineFor = stopped.baseline_for ?? null;
    const again = stopped.needs_ticket ? null : takeAgain({ store, ticket, stop: stopped, queued: fx.queued === true });
    if (!again) {
      // Unit 58j (T4): a plan that turned out wrong is written again, twice at most (src/run/new-plan.js).
      const plan = takeNewPlan({ store, ticket, stop: stopped, now });
      if (!plan) break;
      const line = `${ticket}: MIRAI plans it again (${plan.cause}; ${plan.n} of ${plan.of})${plan.kept_as ? `; the work before it is kept here as ${plan.kept_as}` : ''}`;
      notes.push(line);
      say({ type: 'paused', line: `note: ${line}` });
      stopped = null;
      continue;
    }
    logLine(store, runId, { item: ticket, event: 'step_again', ticket, step: again.step, cause: again.cause, ...(stopped.tests ? { tests: stopped.tests } : {}) });
    gateTests = stopped.tests ?? null;
    const line = `${ticket}: ${again.step} stopped for a passing reason (${again.cause}): MIRAI tries it once more`;
    notes.push(line);
    say({ type: 'paused', line: `note: ${line}` });
    stopped = null;
    if (again.baseline) stopped = await freshBaseline({ cwd, env, store, steps, say, ticket, commit: baselineFor, alone });
    else if (again.wait && (await waitInRun(fx, FAULT_WAIT_MS, { ticket, step: again.step, progress: `waiting 60 s: ${again.cause}` })) === 'interrupted') stopped = { kind: 'interrupted', why: `stopped by you while waiting for ${ticket}'s next try`, next: 'continue: mirai resume' };
    if (stopped) break;
  }
  return { stopped, endState, mr, branch, merged, landed };
}

// Unit 56b (B2): the stop of an unexpected throw. In a queue run it parks its ticket and the others go
// on (src/run/queue.js); a `whole_run` one, and any in a one-ticket run, ends the run `stopped`, stop
// reason `error`, never `finished`. Only the error's code, when it is a plain word, and where it
// happened (a fixed list) go to the run log. Its message is said in the run's terminal (`say`) and
// kept with its stack in the store (`tickets/<T>/crash.txt`, the last one), never logged, reported or notified.
export const ERROR_WHERE = Object.freeze(['next-step', 'step', 'branch-switch', 'queue']);
export const ERROR_WORDS = 'run stopped: an unexpected error';
const PLAIN_CODE = /^[a-z][a-z0-9_-]{0,63}$/;
// Not a refusal of MIRAI's: no class and no plain code of its own (a TypeError, a system error).
const unexpected = (err) => !(err instanceof MiraiError) && !PLAIN_CODE.test(err?.code ?? '');
export const crashRef = (ticket) => `tickets/${ticket}/crash.txt`;
function keepCrash(store, ticket, where, err) {
  try {
    ensurePrivateDir(join(store.dir, 'tickets', ticket));
    atomicWrite(join(store.dir, crashRef(ticket)), `${new Date().toISOString()} ${where}${err?.code ? ` (${err.code})` : ''}\n${String(err?.stack ?? err).slice(0, 65_536)}\n`);
    return crashRef(ticket);
  } catch {
    // the stop says the rest
    return null;
  }
}
// The error's kind and the line that threw it (a file's name and line, no path): the same bug again, or another.
const thrownAt = (err) => `${err?.name ?? typeof err} ${/([^/\\(\s]+:\d+):\d+\)?$/m.exec(String(err?.stack ?? ''))?.[1] ?? ''}`.trim();
export function errorStop(err, where, ticket = null, say = null, store = null) {
  const w = ERROR_WHERE.includes(where) ? where : 'queue';
  const code = typeof err?.code === 'string' && PLAIN_CODE.test(err.code) ? err.code : null;
  if (say) {
    try {
      const msg = String(err?.message ?? err).replace(/[\u0000-\u001f\u007f]+/g, ' ').slice(0, 300);
      say({ type: 'paused', line: `an unexpected error (${w}${ticket ? `, ${ticket}` : ''}): ${msg}${err?.hint ? ` (${String(err.hint).replace(/[\u0000-\u001f\u007f]+/g, ' ').slice(0, 200)})` : ''}` });
    } catch {
      // a display only
    }
  }
  const crash = store && ticket ? keepCrash(store, ticket, w, err) : null;
  return { kind: 'error', code: 'unexpected-error', why: ERROR_WORDS, next: ticket ? `mirai show ${ticket}, then mirai resume` : 'mirai resume', error_where: w, error_at: thrownAt(err), ...(code ? { error_code: code } : {}), ...(ticket ? { ticket } : {}), ...(crash ? { crash } : {}), ...(wholeRun(err) ? { whole_run: true } : {}) };
}
// Unit 58h (58h-4; F242): the run_finished fields of a refused stop: its why and its way forward, one
// line each (the refusing rule's code is stop_code), or {}. The report and the session's run end say
// them; before 58h a refused run said only "a step was refused".
const oneLine = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
export const refusedFields = (stop) => {
  if (stop?.kind !== 'refused') return {};
  const why = oneLine(stop.why, 500);
  const next = oneLine(stop.next, 300);
  return { ...(why ? { stop_why: why } : {}), ...(next ? { stop_next: next } : {}) };
};
// The run_finished fields of an error stop: { error_code?, error_where }, or {}.
export const errorFields = (stop) => (stop?.kind === 'error' ? { error_where: ERROR_WHERE.includes(stop.error_where) ? stop.error_where : 'queue', ...(typeof stop.error_code === 'string' && PLAIN_CODE.test(stop.error_code) ? { error_code: stop.error_code } : {}) } : {});

// Unit 55 (55-37): the stop at the run's deadline.
export const maxHoursStop = (fx, ticket) => ({ kind: 'max-hours', code: 'max-hours', why: `the run reached run.max_hours (${fx.maxHours ?? '?'} h from its start)${ticket ? ` before ${ticket}'s next step` : ''}`, next: 'continue: mirai resume' });

// Unit 51o (F127): a usage stop's numbers as the run log keeps them (numbers only).
const USAGE_KEYS = ['used', 'night', 'week', 'next', 'night_max', 'week_max', 'reserve'];
export const usageNumbers = (u) => Object.fromEntries(USAGE_KEYS.filter((k) => Number.isFinite(u?.[k])).map((k) => [k, u[k]]));

// Unit 51o (F127): the last run_finished line of a run, or null: how the run stopped.
export function lastRunEnd(store, runId) {
  try {
    return readRunLog(store, runId).lines.filter((l) => l.event === 'run_finished').at(-1) ?? null;
  } catch {
    return null;
  }
}

// The epic a landed ticket went into (the run's end words), or null.
function flowEpic({ store, cwd, env, ticket }) {
  try {
    const trust = snapshot({ cwd, env });
    return ticketFlow({ store, trust, config: trustedConfig(trust), ticket }).epic ?? null;
  } catch {
    return null;
  }
}
