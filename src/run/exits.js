import { existsSync, readFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';

import { buildRecordPath, keepBuild } from '../agent/build.js';
import { planPath } from '../agent/plan.js';
import { replanUsed } from '../agent/replace-tests.js';
import { agentSessionDir, forgetSession } from '../agent/session.js';
import { markReplan } from '../loop/guard.js';
import { parkTicket } from '../loop/park.js';
import { contentHash } from '../sign/sign.js';
import { PARK_REASONS, TICKET } from '../status/machines.js';
import { move } from '../status/move.js';
import { commitOf, switchBranch, symbolicBranch, workTreeChanges } from '../store/git.js';
import { readJournal } from '../store/journal.js';
import { readTicketStatus, writeTicketStatus } from '../store/tickets.js';
import { phaseOf, readPhase, writePhase } from './phases.js';
import { setAsideBranch, setAsideConfirmedRed } from './set-aside.js';
import { routeOf } from './scope.js';

// Unit 56d (56d-7..56d-9): the recovery map. One table names, for every way a run can stop, who
// clears it (`you` or `mirai`), the commands that change state, and for MIRAI's own stops the
// escalation ladder. A stop line prints "yours: <command>" or "MIRAI's: it tries <level>". The fix
// rule (56d-13): a new stop is a row here plus a test, never a new branch in drive.js.
//
// A row: { match: { kind, code }, owner, commands, ladder }. `code` is exact, a step prefix ending
// in `-*` (a step's stop with any outcome), or absent (any stop of that kind). `<T>` is the ticket.
// Borrowed from bmad-loop (~/Projects/mirai-sources/bmad-loop, f580868): a re-drive that doesn't
// converge escalates instead of quietly deferring (escalation.py:756-772); no retry into the same
// wall (escalation.py:605); `resolve` = fix, re-arm, resume (cli.py:12077), each exit's shape.

export const OWNER = Object.freeze(['you', 'mirai']);
export const LEVELS = Object.freeze(['fresh', 'clean-rebuild', 'replan-clean', 'park']);
const FULL = LEVELS;
const LIGHT = Object.freeze(['fresh', 'park']);
// The commands that only look: a row whose only command is one of these is no exit (56d-8).
export const LOOKS = Object.freeze(['show', 'status', 'log']);

// Unit 58i (58i-1, A.2): each row's scope (src/run/scope.js): run, ticket or end.
const scopeOfMatch = (kind, code) => {
  const c = typeof code === 'string' && code.endsWith('-*') ? `${code.slice(0, -1)}x` : code;
  return routeOf({ kind, ...(c ? { code: c } : {}), ...(kind === 'parked' && c ? { park_reason: c } : {}), ...(['breaker', 'fault'].includes(kind) ? { fault_code: 'docker-down' } : {}) }).scope;
};
const you = (kind, code, commands) => ({ match: { kind, ...(code ? { code } : {}) }, owner: 'you', commands, scope: scopeOfMatch(kind, code) });
const mirai = (kind, code, commands, ladder) => ({ match: { kind, ...(code ? { code } : {}) }, owner: 'mirai', commands, ladder, scope: scopeOfMatch(kind, code) });

// Each park reason's exit (unit 30c, F23: no dead ends; unit 46: the loop guard's parks grant rounds).
const PARK_EXITS = Object.freeze({
  disputed: ['mirai unpark <T> --retry', 'mirai unpark <T> --accept <finding-id>'],
  'deps-review': ['mirai unpark <T> --accept-deps'],
  'sign-proofs': ['mirai gate record <T>'],
  'adr-conflict': ['mirai unpark <T> --retry'],
  'bad-plan': ['mirai unpark <T> --retry', 'mirai unpark <T> --replan'],
  'rebase-conflict': ['mirai unpark <T> --retry'],
  // Unit 58i: parks of a queue run.
  refused: ['mirai unpark <T> --retry'],
  unknown: ['mirai unpark <T> --retry'],
  'product-question': ['mirai unpark <T> --retry'],
  'hard-to-undo': ['mirai unpark <T> --retry'],
  // Unit 58i (58i-19, F282): a step of an epic ticket that stopped for you; and a ticket that waits
  // for another ticket of its epic to land (it wakes by itself; the retry builds it now anyway).
  'needs-you': ['mirai unpark <T> --retry'],
  'after-missing': ['mirai unpark <T> --retry'],
});

export const EXITS = Object.freeze([
  // Parks: every reason waits for you (A.4: never escalated). `repeat` is the ladder's last level.
  ...PARK_REASONS.map((r) => you('parked', r, PARK_EXITS[r] ?? ['mirai unpark <T> --retry', 'mirai unpark <T> --drop'])),
  you('parked', 'no-reason', ['mirai unpark <T> --retry']),
  // Gates: yours.
  you('gate-plan', null, ['mirai approve <T> --plan', 'mirai run <T>']),
  you('gate-qa', null, ['mirai approve <T> --qa', 'mirai run <T>']),
  you('gate-proofs', null, ['mirai gate record <T>', 'mirai run <T>']),
  // A step's stop, any outcome: MIRAI's, with the ladder. A build or fix round works on the branch
  // (in-progress), so all four levels; a step after the hand-over has a fresh try, then the park.
  mirai('needs-you', 'build-*', ['mirai run <T>', 'mirai discard <T>'], FULL),
  // The build's own checks stopping (a floor, an unknown verdict, a changed baseline): a fresh try,
  // then the park; a clean rebuild or a re-plan wouldn't change MIRAI's check.
  mirai('needs-you', 'build-needs-you', ['mirai run <T>', 'mirai discard <T>'], LIGHT),
  mirai('needs-you', 'fix-*', ['mirai run <T>', 'mirai discard <T>'], FULL),
  mirai('needs-you', 'recheck-*', ['mirai run <T>', 'mirai build <T> --recheck'], ['park']),
  mirai('needs-you', 'plan-*', ['mirai run <T>'], LIGHT),
  mirai('needs-you', 'review-*', ['mirai run <T>'], LIGHT),
  mirai('needs-you', 'qa-*', ['mirai run <T>'], LIGHT),
  // Unit 57 (57-55, F191): QA never opened a screen (every screen criterion inconclusive, no
  // screenshot). Its first sighting takes the fresh try at once: one new QA launch told to open each
  // screen criterion's screen. The same result again is QA's own park, qa-blocked, naming the re-run.
  { ...mirai('needs-you', 'qa-no-screen-evidence', ['mirai run <T>'], LIGHT), atOnce: true },
  mirai('needs-you', 'e2e-*', ['mirai run <T>'], LIGHT),
  mirai('needs-you', 'proofs-*', ['mirai run <T>'], LIGHT),
  mirai('needs-you', 'rebase-*', ['mirai run <T>'], LIGHT),
  mirai('needs-you', 'max-steps', ['mirai run <T>'], ['park']),
  // The host's side of a step: yours (a merge setting, the host's CI, its login).
  you('needs-you', 'ship-*', ['mirai run <T>']),
  you('needs-you', 'land-*', ['mirai run <T>']),
  // nextStep's own stops (src/run/drive.js).
  you('needs-you', 'no-plan', ['mirai drop <T>']),
  you('needs-you', 'no-branch', ['mirai handover <T>']),
  you('needs-you', 'review-protected', ['mirai handover <T>', 'mirai handback <T> --rex-only --accept-protected <path>']),
  you('needs-you', 'qa-rejected', ['mirai send-back <T>', 'mirai unpark <T> --retry', 'mirai drop <T>']),
  you('needs-you', 'state-*', ['mirai review-mr <T>', 'mirai handback <T> --kai']),
  // Unit 58i (58i-16): a plan whose QA need has no command waits; adding it (committed on the
  // integration branch) lets the run take it, or the next run.
  you('needs-you', 'needs-setup', ['mirai run <T>']),
  // The run's own stops: yours.
  you('interrupted', null, ['mirai resume', 'mirai run <T>']),
  you('limit', null, ['mirai resume']),
  you('max-hours', null, ['mirai resume']),
  you('breaker', null, ['mirai resume']),
  you('fault', null, ['mirai resume']),
  you('power', null, ['mirai resume']),
  you('baseline', null, ['mirai baseline']),
  you('redteam-stale', null, ['mirai redteam run --kept', 'mirai resume']),
  you('error', null, ['mirai resume']),
  // Unit 58i (58i-3, 58i-5, 58i-9): a pause past run.idle_hours (or the same unknown stop twice), and
  // a waiting run that ended at run.idle_hours or was set aside: the queue is kept.
  you('paused-out', null, ['mirai resume']),
  you('waiting', null, ['mirai inbox', 'mirai resume']),
  // Refusals on the run path that stop it, each with its exit (the rest: NOT_A_STOP below).
  you('refused', 'dirty-tree', ['mirai discard <T>']),
  you('refused', 'wrong-branch', ['mirai run <T>']),
  you('refused', 'qa-login', ['mirai run <T>']),
  you('refused', 'power', ['mirai resume']),
  you('refused', 'needs-machine-key', ['mirai key new --machine', 'mirai key publish']),
  you('refused', 'unknown-ticket', ['mirai approve <T> --file <path>']),
  you('refused', 'not-runnable', ['mirai approve <T> --file <path>']),
  // F168: someone else pushed to the ticket's branch; MIRAI never overwrites it.
  you('refused', 'remote-moved', ['mirai handover <T>']),
  // 56c-10: the host failed twice with a passing fault; the stop names the hand command.
  you('refused', 'host-transient', ['mirai run <T>']),
  you('refused', 'ticket-busy', ['mirai run <T>']),
  // 56d-11: a lone ticket's docs merge request waits on the host (a required review or check).
  you('refused', 'lone-docs-waiting', ['mirai run <T>']),
  you('refused', 'landed-elsewhere', ['mirai drop <T>']),
  you('refused', 'gh-auth', ['gh auth login', 'mirai run <T>']),
  you('refused', 'glab-auth', ['glab auth login', 'mirai run <T>']),
  you('refused', 'docker-down', ['mirai run <T>']),
  you('refused', 'run-going', ['mirai resume']),
  you('refused', 'not-resumable', ['mirai run <T>']),
  you('refused', 'merge-method', ['mirai doctor', 'mirai run <T>']),
  you('refused', 'epic-busy', ['mirai run <T>']),
  you('refused', 'epic-blocked', ['mirai run <T>']),
  you('refused', 'redteam-blocker-seen', ['mirai redteam run --kept']),
  you('refused', 'tested-claude-changed', ['mirai redteam run --kept']),
  you('refused', 'plan-not-approved', ['mirai approve <T> --plan']),
  you('refused', 'baseline-grew', ['mirai baseline --force']),
  you('refused', 'interrupted', ['mirai resume']),
  you('refused', 'git-interrupted', ['mirai resume']),
  // Unit 58h (58h-2): the launch's size check, hit: a MIRAI bug (its fitter should have kept the folder
  // under); once fixed, the run goes on from the same step.
  you('refused', 'inputs-over-budget', ['mirai resume']),
]);

// Codes thrown on the run path that are not stops of their own, each family with its reason. A
// refusal in one of these families still stops the run as `refused`, and its line says "yours:"
// with the refusal's own hint, which names the fix where it is.
export const NOT_A_STOP = Object.freeze([
  { reason: 'a value, argument or file in the wrong form: the refusal names it, and it is fixed where it was written', pattern: /^(bad|malformed)(-|$)|^(syntax|type|range|unclosed|order|loose|duplicate|duplicate-ticket|not-utf8|case-clash|journey-numbering|block-too-large|too-large|too-many|too-many-findings|too-many-ignored|inputs-too-large|docs-too-large|verify-too-large|git-output-too-large|base-too-large|copy-too-large|copy-type|copy-list|copy-link|copy-hardlink|link-in-folder|symlink|lock-symlink|package-symlink|base-symlink|hidden-files|git-file|not-file|not-folder|base-not-file|required|missing|malformed-diff)$/ },
  { reason: 'a store or record that can\'t be read or doesn\'t verify: mirai doctor names the fix', pattern: /^(corrupt|corrupt-line|counter-behind|unreadable|unreadable-ignored|stale-write|status-mismatch|trust-tampered|trust-record|unsigned|unverifiable|revoked|key-revoked|identity-changed|lock-format|lock-invalid|lock-newer|hooks-record|round-replayed|request-used|grant-used)$|-unreadable$|-invalid$/ },
  { reason: 'something not set up yet (a tool, a key, a file, a config): mirai doctor or the hint names the setup command', pattern: /^(no|not)-|^(unknown|needs)-|^(git-old|glab-old|claude-not-native|tls-off|verify-off|commit-format-unset|personal-models|ticket-not-found|local-store|two-homes|integration-branch|registry|remotes|repo-config|repo-lfs|repo-nested|repo-shape|shallow|sparse-checkout|inside-work-tree|wrong-host|host-unsupported|credential|installed|install-failed|image-build|compose-config|compose-refused|dockerfile-scripts|stray-framework|old-framework-copy|framework-changed|base-framework-changed|renamed-role|agent-read-only|agent-role|reader-tools|key-exists|key-kind|key-locked|key-mismatch|weak-passphrase|revoke-reason|version|downgrade|manifest-choice|quick-track|code-paths-hide|docs-root-backtick|overlay-widened|settings-changed|tested-claude-changed)$/ },
  { reason: 'a document or decision of yours not given yet: the refusal names the approve, publish or merge command; on the run path nextStep waits at the gate first', pattern: /-not-approved$|-not-required$|^(input-not-approved|not-approved-kind|accept-unsigned|interview-open|proposal-open|questions-lint|questions-not-approved|prd-behind-answer|business-change-stale|docs-gaps|docs-in-code-mr|docs-loop-unreadable|lone-ticket-interview|set-not-whole|ticket-of-epic|cites-code|adr-folder|adr-not-proposed|author-reviews|investigation-not-yet|reader-not-started|human-only|needs-terminal|cancelled|preflight|verify|verify-again|verify-first|already-passed|already-reviewed|nothing-to-decide|nothing-to-fix|nothing-to-prove|nothing-to-publish|nothing-to-review|drop-blocked)$/ },
  { reason: 'a git or host operation that failed: the refusal says which, and the same MIRAI command runs it again', pattern: /^git-|^(fetch-failed|fetch-first|push-refused|remote-failed|host-failed|ref-moved|branch-mismatch|branch-handed-over|branch-not-mirai|epic-branch|epic-branch-not-mirai|epic-diverged|epic-not-pushed|on-epic-branch|base-moved|base-blob|base-not-pushed|build-moved|tree-changed|changed-after-commit|changed-before-commit|repo-changed|plan-changed|ticket-changed|frozen-changed|config-mismatch|conflict|dirty|gate-branch|gate-dirty|holder-failed|cleanup-failed|inspect|inspect-mismatch|stack-down|stale-bundle|test-busy|trust-busy|baseline-busy|locked|exists|registered|ignored|ignored-pending|qa-command-fixed|review-stale|claude-failed|claude-gap|trace-fail|proofs|ci-failed|ci-pending|mr-base-mismatch|mr-checking|mr-closed|mr-head-moved|mr-locked|mr-merged|mr-not-mergeable|not-a-dispute|not-a-sync|not-blocked|not-docs-only|not-e2e|not-e2e-ready|not-epic|not-fixable|not-lone|not-ours|not-qa-ready|not-questions|not-ready|not-reviewable|not-reviewed|not-the-reviewer|not-ticket-interview|overlay-invalid|overlay-not-approved)$/ },
]);

export function notAStop(code) {
  return NOT_A_STOP.find((f) => f.pattern.test(code)) ?? null;
}

// The code a stop is matched by: its own, a park's reason, or none.
export function stopCode(stop) {
  if (!stop) return null;
  if (typeof stop.code === 'string' && stop.code) return stop.code;
  if (stop.kind === 'parked') return stop.park_reason ?? 'no-reason';
  return null;
}

const codeMatches = (want, code) => (want === undefined ? 'kind' : want === code ? 'exact' : want.endsWith('-*') && typeof code === 'string' && code.startsWith(want.slice(0, -1)) ? 'prefix' : null);

// The row for a stop: an exact code first, then a step prefix, then the kind's own row.
export function exitOf(stop) {
  if (!stop?.kind) return null;
  const code = stopCode(stop);
  let best = null;
  const rank = { exact: 3, prefix: 2, kind: 1 };
  for (const row of EXITS) {
    if (row.match.kind !== stop.kind) continue;
    const m = codeMatches(row.match.code, code);
    if (m && (!best || rank[m] > best.rank)) best = { row, rank: rank[m] };
  }
  return best?.row ?? null;
}

export const fill = (command, ticket) => (ticket ? command.split('<T>').join(ticket) : command);

const LEVEL_WORDS = Object.freeze({
  fresh: 'a fresh try (the same step with a new session)',
  'clean-rebuild': 'a clean rebuild (the branch set aside, rebuilt from the approved plan)',
  'replan-clean': 'a re-plan on a clean branch (the ticket\'s one re-plan; the plan goes through its gate)',
  park: 'a park (reason repeat; yours then: mirai unpark <T> --retry)',
});

// The level the ladder tries next for this stop, or null: after `level` (-1: none yet), skipping a
// re-plan the ticket used already.
export function nextLevel(ladder, level, { replanUsed: used = false } = {}) {
  for (let i = level + 1; i < (ladder ?? []).length; i++) {
    if (ladder[i] === 'replan-clean' && used) continue;
    return i;
  }
  return null;
}

// The stop's line: "yours: <command>" or "MIRAI's: it tries <level>".
export function exitLine(stop, ticket, { level = -1, replanUsed: used = false } = {}) {
  const row = exitOf(stop);
  if (!row) return stop?.next ? `yours: ${stop.next}` : null;
  if (row.owner === 'mirai') {
    const i = nextLevel(row.ladder, level, { replanUsed: used });
    const words = i === null ? LEVEL_WORDS.park : LEVEL_WORDS[row.ladder[i]];
    return `MIRAI's: it tries ${fill(words, ticket)} if this same stop comes back: ${fill(row.commands[0], ticket)}${row.commands[1] ? ` (yours instead: ${row.commands.slice(1).map((c) => fill(c, ticket)).join(', ')})` : ''}`;
  }
  return `yours: ${row.commands.map((c) => fill(c, ticket)).join(', or ')}`;
}

// The ticket's last human journal line (its seq), from the journal's events. F274: your session
// retry (`session_retried`, unsigned by design, 58i-14) counts as yours, as the keyed retry does.
const yours = (e) => e.by === 'human' || e.type === 'session_retried';
function lastHumanSeq(events, ticket) {
  let seq = 0;
  for (const e of events) if (yours(e) && (e.ticket === ticket || e.item === ticket) && e.seq > seq) seq = e.seq;
  return seq;
}
const lastHumanLines = (events, ticket, after) => events.filter((e) => yours(e) && (e.ticket === ticket || e.item === ticket) && e.seq > after);

function buildRecord(store, ticket) {
  try {
    return JSON.parse(readFileSync(buildRecordPath(store, ticket), 'utf8'));
  } catch {
    return null;
  }
}

// The fingerprint (A.4): ticket, phase, stop kind and code, ticket state, branch head, plan hash and
// the seq of the ticket's last human journal line. Anything you do in between changes it.
export function fingerprint({ store, ticket, stop, events }) {
  const status = readTicketStatus(store, ticket)?.status ?? null;
  const last = buildRecord(store, ticket);
  const head = typeof last?.branch === 'string' ? commitOf(store.checkout, `refs/heads/${last.branch}`, store.gitEnv) : null;
  let plan = null;
  try {
    plan = existsSync(planPath(store, ticket)) ? contentHash(readFileSync(planPath(store, ticket))) : null;
  } catch {
    plan = null;
  }
  const human = lastHumanSeq(events, ticket);
  const phase = stop.step ?? stop.kind;
  return { hash: contentHash(Buffer.from(JSON.stringify([ticket, phase, stop.kind, stopCode(stop), status?.state ?? null, head, plan, human]))), human };
}

// The levels (A.4). Each returns { go: true } to run on, or { stop } when it can't run.
const LEVEL_ACTS = Object.freeze({
  // The same step again with a new session.
  fresh({ store, ticket }) {
    forgetSession(agentSessionDir(store, ticket));
    const last = buildRecord(store, ticket);
    const state = readTicketStatus(store, ticket)?.status?.state ?? null;
    // A build record that ended in a stop is carried, so nextStep reads the step again.
    if (state === 'in-progress' && last && !['handed-over', 'checks-failed'].includes(last.outcome)) keepBuild(store, ticket, { ...last, outcome: 'escalated', why: 'the ladder\'s fresh try' });
    return { go: true };
  },
  // The branch set aside, then rebuilt from the approved plan (53-33's restart, by MIRAI, with no
  // rounds granted: that is yours; 56c-6 keeps the tree clean).
  'clean-rebuild'({ store, ticket }) {
    const state = readTicketStatus(store, ticket)?.status?.state ?? null;
    const last = buildRecord(store, ticket);
    if (state !== 'in-progress' || typeof last?.branch !== 'string') return { skip: true };
    if (workTreeChanges(store.checkout, store.gitEnv).length) return { skip: true };
    const kept = setAsideBranch({ store, ticket, branch: last.branch, word: 'restart' });
    if (kept) setAsideConfirmedRed(store, ticket, kept);
    renameSync(buildRecordPath(store, ticket), join(store.dir, 'tickets', ticket, `build.${(kept ?? 'set-aside').split('/').join('_')}.json`));
    forgetSession(agentSessionDir(store, ticket));
    toIntegration(store);
    return { go: true, kept };
  },
  // The re-plan on a clean branch (55-53), reason bad-plan: the ticket's one re-plan.
  'replan-clean'({ store, ticket, code }) {
    const current = readTicketStatus(store, ticket)?.status ?? null;
    if (current?.state !== 'in-progress' || replanUsed(store, ticket)) return { skip: true };
    if (workTreeChanges(store.checkout, store.gitEnv).length) return { skip: true };
    const last = buildRecord(store, ticket);
    let kept = null;
    if (typeof last?.branch === 'string') {
      kept = setAsideBranch({ store, ticket, branch: last.branch, word: 'replan' });
      if (kept) setAsideConfirmedRed(store, ticket, kept);
    }
    // The old build record goes aside too, as the clean rebuild's does: else nextStep reads the old
    // blocked build against a re-plan with the same text (the shadow's plan/waiting/needs-you, found
    // by the replay of escalate.test.js). 58i-19's replay: also a record with no branch of its own
    // (a build that stopped before its branch), seen as plan/auto-approved/needs-you.
    if (last) renameSync(buildRecordPath(store, ticket), join(store.dir, 'tickets', ticket, `build.${(kept ?? 'set-aside-replan').split('/').join('_')}.json`));
    toIntegration(store);
    const note = `re-plan: the same failure repeated (${code})`.slice(0, 480);
    move(TICKET, 'in-progress', 'ready-for-dev', { by: 'script', item: ticket, reason: 'bad-plan', replans: current.replans ?? 0 });
    writeTicketStatus(store, { ticket, state: 'ready-for-dev', replans: 1, note }, { expectSeq: current.seq, move: { reason: 'bad-plan' } });
    markReplan(store, ticket);
    forgetSession(agentSessionDir(store, ticket));
    return { go: true };
  },
  park({ store, ticket, code, tried }) {
    const why = `the same stop came back with nothing changed: ${code}; tried: ${tried.length ? tried.join(', ') : 'nothing yet'}`;
    // Unit 57 (57-53, F184): one sentence, never joined to the loop guard's `repeat` sentence.
    parkTicket(store, ticket, { reason: 'repeat', own: `The same stop came back with nothing changed: ${code}; tried: ${tried.length ? tried.join(', ') : 'nothing yet'}.`, evidence: [`phases/${ticket}.json`] });
    return { stop: { kind: 'parked', code: 'repeat', park_reason: 'repeat', why: `${ticket} is parked (repeat): ${why}`, next: `mirai unpark ${ticket} --retry` } };
  },
});

function toIntegration(store) {
  try {
    if (!workTreeChanges(store.checkout, store.gitEnv).length && symbolicBranch(store.checkout, 'HEAD', store.gitEnv) !== store.branch) switchBranch(store.checkout, store.branch, null, store.gitEnv);
  } catch {
    // the run's own switch says it
  }
}

// Unit 56d (56d-9): a run's stop, settled (drive.js's one call site). Every stop gets its exit line
// (`exit`: { owner, line }). A stop whose owner is MIRAI and whose fingerprint equals the ticket's
// last stop goes one level up instead of stopping; it never does a human-only act, each level runs
// once, and the last is a park. Returns { stop } (the stop to end on) or { go: true, level } (run on).
// `log(line)` writes the run-log line. A ticket another laptop holds (55-35) is never escalated
// here: its stop is the `ticket-busy` refusal, which is yours.
export function settleStop({ store, ticket, stop, log = () => {} }) {
  try {
    if (!ticket || !stop) return { stop };
    const row = exitOf(stop);
    const code = stopCode(stop);
    const events = readJournal(store).events;
    const stored = readPhase(store, ticket)?.stop ?? null;
    const used = replanUsed(store, ticket);
    const decorate = (s, level) => ({ ...s, recovery: { owner: exitOf(s)?.owner ?? 'you', line: exitLine(s, ticket, { level, replanUsed: used }) } });
    // The stop's wait is the ticket's phase now (56d-10's shadow moves on from it).
    const finish = (s, level) => {
      writePhase(store, ticket, { phase: phaseOf({ stop: s }) });
      return { stop: decorate(s, level) };
    };
    // Your stops never escalate (and keep the ladder's place: the gate of its own re-plan is one).
    if (!row || row.owner !== 'mirai') return finish(stop, -1);
    const fp = fingerprint({ store, ticket, stop, events });
    // The ladder's place: kept for the same stop code until a human line of yours comes in between
    // (the plan approval of the ladder's own re-plan doesn't count: it is the re-plan's gate).
    let level = stored && stored.code === code ? stored.level ?? -1 : -1;
    let tried = stored && stored.code === code ? stored.tried ?? [] : [];
    if (stored && stored.code === code && stored.human !== fp.human) {
      const between = lastHumanLines(events, ticket, stored.human ?? 0);
      const ownGate = row.ladder[level] === 'replan-clean' && between.every((e) => e.type === 'approval' && e.kind === 'plan');
      if (!ownGate) {
        level = -1;
        tried = [];
      }
    }
    // Unit 57 (57-55): a row taken at once climbs on its first sighting too.
    const repeat = (stored && stored.code === code && stored.fingerprint === fp.hash) || (row.atOnce === true && level < 0);
    if (!repeat) {
      writePhase(store, ticket, { stop: { code, fingerprint: fp.hash, human: fp.human, level, tried, ladder: row.ladder } });
      return finish(stop, level);
    }
    // The same stop, nothing changed: one level up (a level that can't run here is skipped).
    for (let i = nextLevel(row.ladder, level, { replanUsed: used }); i !== null; i = nextLevel(row.ladder, i, { replanUsed: used })) {
      const name = row.ladder[i];
      const r = LEVEL_ACTS[name]({ store, ticket, code, tried });
      if (r.skip) continue;
      const to = r.stop ? 'parked' : name === 'replan-clean' ? 'plan' : stop.step ?? 'build';
      log({ item: ticket, event: 'stop_escalated', ticket, phase: stop.step ?? stop.kind, code: String(code ?? stop.kind).slice(0, 64), level: name, to });
      const after = fingerprint({ store, ticket, stop, events: readJournal(store).events });
      writePhase(store, ticket, { stop: { code, fingerprint: after.hash, human: after.human, level: i, tried: [...tried, name], ladder: row.ladder } });
      if (r.stop) return { ...finish(r.stop, i), escalated: name };
      return { go: true, level: name };
    }
    return finish(stop, level);
  } catch {
    // The map never stops a run on its own: the stop stands as it was.
    return { stop };
  }
}
