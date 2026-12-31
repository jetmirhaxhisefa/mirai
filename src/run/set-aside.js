import { copyFileSync, existsSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { StatusError } from '../cli/errors.js';
import { attemptOf, buildOnDisk, MAX_NEW_PLANS, newPlansOf } from '../store/attempt.js';
import { clearBranch, lookupBranch, ticketBranches } from '../store/branches.js';
import { atomicWrite } from '../store/files.js';
import { commitOf, deleteBranchRef, moveBranchRef, switchBranch, symbolicBranch, workTreeChanges } from '../store/git.js';
import { runLockHolder } from '../store/global.js';
import { withSeq } from '../store/journal.js';
import { TICKET } from '../status/machines.js';
import { move } from '../status/move.js';
import { readTicketStatus, writeTicketStatus, writeTicketStatusIn } from '../store/tickets.js';

// Unit 58j (S3): one way to start over. A retry of a build with nothing to go on from, a new plan, your
// rejection, a restart and a wake all start a new attempt: the number in the ticket's status goes up
// in the same write as its move, with one `attempt_started` line (the cause, and the name the old
// branch is kept under: F309). From that moment no result of the old attempt counts
// (src/store/attempt.js), so a crash right after it can't bring one back. `clearOldWork` then puts
// the old work away: at once when the work tree is clean, and again before the ticket's next step.
// It replaces setAsideBuild and its five words (53-33, 55-53, 56c-2, F286, F295).

// What a kept branch is called: `<branch>-attempt-<n>`, the attempt's own number; `replan` is the plan
// step's own call (src/agent/plan.js). Nothing reads the names: whose a commit is, the pushes say (S4).
const WORDS = Object.freeze(['attempt', 'replan']);

const dirOf = (store, ticket) => join(store.dir, 'tickets', ticket);
export const branchesOf = (store, ticket) => [...new Set([buildOnDisk(store, ticket)?.branch, ...ticketBranches(store, ticket)])].filter((b) => typeof b === 'string' && commitOf(store.checkout, `refs/heads/${b}`, store.gitEnv));

// The attempt the ticket's branch, records and session on the disk are of.
const workFile = (store, ticket) => join(dirOf(store, ticket), 'work.json');
function workAttempt(store, ticket) {
  try {
    return JSON.parse(readFileSync(workFile(store, ticket), 'utf8')).attempt;
  } catch {
    return 1;
  }
}

// A ticket's branch set aside: renamed locally to `<branch>-<word>-<n>` (kept, never pushed), its
// registry entries for the ticket cleared, so the next build makes a clean branch from the ticket's
// parent (the latest base). Returns the kept name, or null when the branch doesn't exist here.
export function setAsideBranch({ store, ticket, branch, word = 'attempt', n: from = 1 }) {
  if (!WORDS.includes(word)) throw new TypeError(`not a set-aside word: ${word}`);
  const root = store.checkout;
  const genv = store.gitEnv;
  const oldHead = commitOf(root, `refs/heads/${branch}`, genv);
  if (!oldHead) return null;
  let n = from;
  // The name again after a crash between the two refs is the same branch, already kept.
  while (![null, oldHead].includes(commitOf(root, `refs/heads/${branch}-${word}-${n}`, genv))) n++;
  const kept = `${branch}-${word}-${n}`;
  if (!commitOf(root, `refs/heads/${kept}`, genv)) moveBranchRef(root, kept, oldHead, null, genv);
  if (symbolicBranch(root, 'HEAD', genv) === branch) switchBranch(root, kept, null, genv);
  deleteBranchRef(root, branch, oldHead, genv);
  for (const e of lookupBranch(store, branch).filter((x) => x.ticket === ticket)) clearBranch(store, { branch, creation_sha: e.creation_sha });
  return kept;
}

// The rows confirmed red on a set-aside branch stay with it (55-53). Unit 58j: clearOldWork does this;
// it stays for the plan step's own call (src/agent/plan.js), which finds no branch any more.
export function setAsideConfirmedRed(store, ticket, kept) {
  const file = join(dirOf(store, ticket), 'red-confirmed.json');
  if (existsSync(file)) renameSync(file, join(dirOf(store, ticket), `red-confirmed.${kept.split('/').join('_')}.json`));
}

// The ticket's next attempt, inside withSeq (`ctx`): `status` is its move ({ ticket, state, … }, as
// writeTicketStatus takes it) and `options` that write's. Returns { seq, attempt, kept_as }.
export function startAttemptIn(ctx, store, { cause, status, options = {} }) {
  const { ticket } = status;
  const old = attemptOf(store, ticket);
  const branch = branchesOf(store, ticket).at(-1) ?? null;
  // The name clearOldWork gives it: the attempt the work on the disk is of, which can be an earlier one
  // when two attempts start before it was put away (a rejection, then another).
  const kept = branch ? { kept_as: `${branch}-attempt-${workAttempt(store, ticket)}` } : {};
  const seq = writeTicketStatusIn(ctx, store, { ...status, attempt: old + 1 }, options);
  ctx.event(ctx.take(), { type: 'attempt_started', by: 'script', ticket, attempt: old + 1, cause, ...kept });
  return { seq, attempt: old + 1, ...kept };
}

// The same on its own, with the old work put away when that can be done now. Returns also `cleared`.
// `also(ctx, started)`: what belongs to the same write; its lines go in with the attempt's, all or none.
export function startAttempt(store, { also = null, ...o }) {
  const started = withSeq(store, (ctx) => {
    if (!also) return startAttemptIn(ctx, store, o);
    return ctx.batch(() => {
      const s = startAttemptIn(ctx, store, o);
      also(ctx, s);
      return s;
    });
  });
  return { ...started, cleared: clearOldWork(store, o.status.ticket) };
}

const runElsewhere = (store) => {
  try {
    const h = runLockHolder(store.gitEnv);
    return Boolean(h) && h.alive !== false && h.repo_id === store.repoId && h.pid !== process.pid;
  } catch {
    return false;
  }
};

// What an attempt leaves on the disk, put away once a newer one started: its branches kept under its
// number, its build record, confirmed red rows and disputes beside them, its agent session forgotten,
// the checkout back on the integration branch. Safe to call at any time and again after a crash.
// False when the checkout is on the old branch and can't leave it now (changes in the tree, or a run
// at work); the ticket's next step tries again, and says so.
export function clearOldWork(store, ticket) {
  const now = attemptOf(store, ticket);
  const old = workAttempt(store, ticket);
  if (old === now) return true;
  const root = store.checkout;
  const branches = branchesOf(store, ticket);
  // The checkout is on this ticket's old branch: only a clean one is switched away from, and never
  // under a run that works in it right now (that run's next step does it).
  const here = branches.includes(symbolicBranch(root, 'HEAD', store.gitEnv));
  if (here && (workTreeChanges(root, store.gitEnv).length || runElsewhere(store))) return false;
  for (const branch of branches) setAsideBranch({ store, ticket, branch, n: old });
  const dir = dirOf(store, ticket);
  for (const name of ['build', 'red-confirmed', 'disputes']) {
    if (existsSync(join(dir, `${name}.json`))) renameSync(join(dir, `${name}.json`), join(dir, `${name}.attempt-${old}.json`));
  }
  rmSync(join(dir, 'session'), { recursive: true, force: true });
  if (here) switchBranch(root, store.branch, null, store.gitEnv);
  atomicWrite(workFile(store, ticket), `${JSON.stringify({ attempt: now })}\n`);
  return true;
}

// Each plan a ticket had stays (`plan-r<attempt>.md`), with how it ended beside it: your decision and
// note, or MIRAI's reason for the new one. Called before the attempt that writes the next plan.
export function keepPlan(store, ticket, { decision, note = null, by = 'mirai', now = () => new Date() }) {
  const dir = dirOf(store, ticket);
  if (!existsSync(join(dir, 'plan.md'))) return;
  const name = `plan-r${attemptOf(store, ticket)}`;
  copyFileSync(join(dir, 'plan.md'), join(dir, `${name}.md`));
  atomicWrite(join(dir, `${name}.json`), `${JSON.stringify({ ticket, plan: `${name}.md`, decision, by, ...(note ? { note } : {}), at: now().toISOString() }, null, 2)}\n`);
}

const CAUSE_WORDS = Object.freeze({
  rejected: 'you rejected its plan', retry: 'you retried it with nothing to go on from', restart: 'you restarted it', wake: 'the ticket it needed landed',
  'same-problem': 'the same problem came back, so MIRAI plans it again', 'red-test-wrong': 'a locked red test was wrong, so MIRAI plans it again',
  'missing-in-plan': 'the plan had no room for a true finding, so MIRAI plans it again', 'qa-unreachable': 'QA couldn\'t reach the data or a screen, so MIRAI plans it again',
  'old-test-changes': 'an older test has to change, so MIRAI plans it again', 'blocked-by-plan': 'the developer couldn\'t build the plan, so MIRAI plans it again',
  'rounds-used': 'the fix rounds didn\'t get there, so MIRAI plans it again', 'no-rebase': 'its branch no longer fits what landed, so MIRAI plans it again',
  'epic-moved': 'what landed since changed the plan\'s ground, so MIRAI plans it again',
  'session-replan': 'your session asked for a new plan',
});
// One attempt in plain words, for `mirai show`, a run's notes and its report (F309).
export const attemptWords = ({ attempt, cause, kept_as: kept }) => `attempt ${attempt}: ${CAUSE_WORDS[cause] ?? cause}${kept ? `; the work before it is kept here as ${kept}` : ''}`;

// The ticket's attempts after its first, oldest first: [{ attempt, cause, kept_as }].
export const attemptsOf = (events, ticket) => events.filter((e) => e.type === 'attempt_started' && e.ticket === ticket).map(({ attempt, cause, kept_as: kept = null }) => ({ attempt, cause, kept_as: kept }));

// MIRAI's own new plan for a ticket (MIRAI_PLANS), refused when none is left: through
// in-progress where the machine asks for it, as a new attempt on a clean branch. `note` is why, for
// the planner (src/agent/review-notes.js) and for you. `seq`: the status the caller judged, when it did; `also`:
// startAttempt's.
export function replanTicket(store, ticket, { cause, reason = 'bad-plan', note, now, seq = null, also = null }) {
  if (newPlansOf(store, ticket) >= MAX_NEW_PLANS) throw new StatusError(`${ticket} had its ${MAX_NEW_PLANS} new plans by MIRAI`, { machine: 'ticket', item: ticket, from: null, to: 'ready-for-dev', code: 'replan-limit' });
  let current = readTicketStatus(store, ticket).status;
  if (current.state === 'in-review') {
    move(TICKET, 'in-review', 'in-progress', { by: 'script', item: ticket });
    writeTicketStatus(store, { ticket, state: 'in-progress' }, { expectSeq: current.seq });
    current = readTicketStatus(store, ticket).status;
  }
  const words = String(note).slice(0, 480);
  const context = current.state === 'blocked' ? { choice: 'new-plan', note: words } : { reason };
  move(TICKET, current.state, 'ready-for-dev', { by: 'script', item: ticket, ...context });
  keepPlan(store, ticket, { decision: 'replaced', note, ...(now ? { now } : {}) });
  return startAttempt(store, { cause, status: { ticket, state: 'ready-for-dev', note: words }, options: { expectSeq: seq ?? current.seq, move: context }, also });
}
