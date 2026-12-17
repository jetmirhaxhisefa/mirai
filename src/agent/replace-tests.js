import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { markReplan, readLoop } from '../loop/guard.js';
import { parkTicket } from '../loop/park.js';
import { setAsideBranch, setAsideConfirmedRed } from '../run/set-aside.js';
import { TICKET } from '../status/machines.js';
import { move } from '../status/move.js';
import { contentHash } from '../sign/sign.js';
import { atomicWrite, ensurePrivateDir } from '../store/files.js';
import { commitOf, fileAt, switchBranch, symbolicBranch, workTreeChanges } from '../store/git.js';
import { appendEvent, readJournal } from '../store/journal.js';
import { readTicketStatus, writeTicketStatus } from '../store/tickets.js';
import { agentSessionDir, forgetSession } from './session.js';

// Unit 56c (56c-2..56c-5, F171; Jet's Q-1 = A): a green half or a fix round that says its own locked
// red test is wrong (build.js's wrongRedTests: files under the confirmed red lock only) re-plans by
// itself, once, as 55-53 does after your rejection:
// - the step's work was kept as a cut-short patch (56c-6) and the tree is clean;
// - the branch, with its locked test, is set aside as <branch>-replan-<n> (with its confirmed red
//   rows), so the replaced test is never on the new branch;
// - `replace-tests.json` keeps the files, Kai's reasons, the old test text and the plan you approved,
//   for the plan launch (Kai), the plan check (`replace-tests`, src/lint/checks.js) and the review
//   (Rex, replaced.json);
// - in-progress → ready-for-dev, reason `red-test-wrong`, the ticket's one re-plan used;
// - a `test_replaced` journal line.
// The re-plan already used (your rejection, Rex's or the trace's `bad-plan`, or a first wrong test)
// parks `bad-plan` instead.

export const replaceTestsRef = (ticket) => `tickets/${ticket}/replace-tests.json`;
export const replaceTestsPath = (store, ticket) => join(store.dir, replaceTestsRef(ticket));
const MAX_TEXT = 64 * 1024;

export function readReplaceTests(store, ticket) {
  try {
    const r = JSON.parse(readFileSync(replaceTestsPath(store, ticket), 'utf8'));
    return r && Array.isArray(r.files) ? r : null;
  } catch {
    return null;
  }
}

// Kai's reason as the journal and the words keep it: one line, no URL, at most 300 characters.
export const reasonLine = (s) => String(s ?? '').replace(/https?:\/\/\S+/g, '<link>').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300) || 'no reason given';
const reasonOf = (wrong) => reasonLine(wrong.map((w) => w.why).filter(Boolean).join('; '));

// Whether the ticket's one re-plan is used: the status file's count or the loop counters' (the larger).
export function replanUsed(store, ticket) {
  const status = readTicketStatus(store, ticket)?.status ?? null;
  return Math.max(status?.replans ?? 0, readLoop(store, ticket).replans_used ?? 0) >= 1;
}

// The words every place names a replaced test with (56c-5): "test replaced on SAMPLE-62:
// `<file>`, reason: …".
export const testReplacedWords = (ticket, files, reason) => `test replaced on ${ticket}: ${files.map((f) => `\`${f}\``).join(', ')}, reason: ${reason}`;

// The `test_replaced` lines of a ticket in the journal, oldest first: [{ files, reason, kept_as, seq }].
export function testsReplaced(events, ticket) {
  return (events ?? []).filter((e) => e.type === 'test_replaced' && e.ticket === ticket).map((e) => ({ files: e.files ?? [], reason: e.reason ?? '', kept_as: e.kept_as ?? null, seq: e.seq }));
}
export function testsReplacedOf(store, ticket) {
  try {
    return testsReplaced(readJournal(store).events, ticket);
  } catch {
    return [];
  }
}

// The re-plan, or the park. `branch`: the ticket's branch (the build record's); `wrong`: [{ file, why }].
// Returns { outcome: 'replan', why, kept_as } or { outcome: 'parked', park_reason: 'bad-plan', why }.
export function replaceWrongTests({ store, ticket, branch, wrong, now = () => new Date() }) {
  const files = wrong.map((w) => w.file);
  const reason = reasonOf(wrong);
  const before = readReplaceTests(store, ticket);
  if (before || replanUsed(store, ticket)) {
    const why = before
      ? `the red test is wrong again (${files.join(', ')}): ${reason}`
      : `the red test is wrong (${files.join(', ')}): ${reason}; the ticket's one re-plan is used`;
    parkTicket(store, ticket, { reason: 'bad-plan', why: why.slice(0, 480), evidence: [`tickets/${ticket}/build.json`] });
    return { outcome: 'parked', park_reason: 'bad-plan', why };
  }
  const root = store.checkout;
  const genv = store.gitEnv;
  const head = commitOf(root, 'HEAD', genv);
  const tests = wrong.map((w) => {
    const text = head ? fileAt(root, head, w.file, genv) : null;
    return { file: w.file, why: reasonLine(w.why), text: text === null ? null : text.slice(0, MAX_TEXT) };
  });
  let plan = null;
  try {
    plan = readFileSync(join(store.dir, 'tickets', ticket, 'plan.md'), 'utf8');
  } catch {
    plan = null;
  }
  const kept = setAsideBranch({ store, ticket, branch, word: 'replan' });
  if (kept) setAsideConfirmedRed(store, ticket, kept);
  // Back on the integration branch: the new plan's build makes a clean branch from there.
  try {
    if (!workTreeChanges(root, genv).length && symbolicBranch(root, 'HEAD', genv) !== store.branch) switchBranch(root, store.branch, null, genv);
  } catch {
    // the run's own switch says it
  }
  ensurePrivateDir(join(store.dir, 'tickets'));
  ensurePrivateDir(join(store.dir, 'tickets', ticket));
  atomicWrite(replaceTestsPath(store, ticket), `${JSON.stringify({
    schema: 1, ticket, at: now().toISOString(), reason, kept_as: kept ?? branch, red_head: head,
    files: tests, approved_plan: plan, approved_plan_sha256: plan === null ? null : contentHash(Buffer.from(plan)),
  }, null, 2)}\n`);
  const note = `re-plan: the red test is wrong (${files.join(', ')}): ${reason}`.slice(0, 480);
  const current = readTicketStatus(store, ticket).status;
  move(TICKET, 'in-progress', 'ready-for-dev', { by: 'script', item: ticket, reason: 'red-test-wrong', replans: current.replans ?? 0 });
  writeTicketStatus(store, { ticket, state: 'ready-for-dev', replans: 1, note }, { expectSeq: current.seq, move: { reason: 'red-test-wrong' } });
  markReplan(store, ticket);
  // The new plan gets a new build and a new session.
  forgetSession(agentSessionDir(store, ticket));
  appendEvent(store, { type: 'test_replaced', by: 'script', item: ticket, ticket, files, kept_as: kept ?? branch, reason });
  return { outcome: 'replan', why: note, kept_as: kept };
}

// The plan launch's `replace-tests.json` (56c-2): the files, Kai's reasons, the old test text, and
// the plan you approved, which every other part of the new plan keeps.
export function replaceTestsInput(rec) {
  return `${JSON.stringify({
    note: 'MIRAI re-plans because the developer reported these locked red tests as wrong. Replace only their test rows (a new file or name is fine; keep each row\'s ACs, or add some, and its kind). Every other part of the plan stays exactly as approved_plan has it: the frozen block, the Code map, the declared changes and every other test row.',
    files: rec.files.map((f) => ({ file: f.file, why: f.why, old_test: f.text })),
    approved_plan: rec.approved_plan,
  }, null, 2)}\n`;
}
