import { readFileSync } from 'node:fs';

import { EXIT } from '../exit-codes.js';
import { MiraiError } from '../errors.js';
import { checkTicketArg, confirmByTyping } from '../human-move.js';
import { createPrompter, requireTty } from '../tty.js';
import { buildRecordPath } from '../../agent/build.js';
import { lastCheckpoint } from '../../agent/checkpoints.js';
import { agentSessionDir, forgetSession } from '../../agent/session.js';
import { plain } from '../../status/text.js';
import { atomicWrite } from '../../store/files.js';
import { commitOf, commitsSince, isAncestor, resetTo, symbolicBranch, workTreeChanges } from '../../store/git.js';
import { readTicketStatus } from '../../store/tickets.js';
import { ticketBranches } from '../../store/branches.js';
import { withRun } from '../../agent/run.js';
import { openStore } from '../../store/home.js';
import { appendEvent } from '../../store/journal.js';
import { ignoredFingerprint, protectionRules } from '../../trust/protected.js';
import { snapshot, trustedConfig, trustedRegistry } from '../../trust/snapshot.js';

// mirai discard <ticket> (unit 22; design/01 §7 step 1, R-M6): throws the ticket's last step
// away. In a real terminal, with the ticket's key typed back, holding the run lock (never under a
// running build): the ticket's branch goes back to its last checkpoint, and new files git sees are
// removed. Ignored files are never deleted: the ones that changed under protected paths are listed
// for you. Only an in-progress ticket: a handed-over one (in-review) isn't yours to unwind here.
export default {
  name: 'discard',
  summary: 'Throw a ticket\'s last step away, back to its checkpoint',
  usage: 'mirai discard <ticket>',
  positionals: { min: 1, max: 1 },
  options: {},
  async run(args, io) {
    const [ticket] = args.positionals;
    checkTicketArg(ticket);
    requireTty(io, 'mirai discard');
    return await withRun({ cwd: io.cwd, env: io.env }, ({ store, tookOver }) => {
      // A crashed run was taken over: a process it left may still be writing (unit 22 re-review).
      if (tookOver) {
        io.stdout.write(`note: ${plain(tookOver)}\n`);
        if (/still working in your project/.test(tookOver)) throw new MiraiError('a process from an earlier run may still be writing to the project; stop it first', EXIT.BLOCKED);
      }
      return discard(ticket, io, store);
    });
  },
};

// `git status --porcelain=v2 -z` records → "modified: <path>", "added: …", "deleted: …",
// "renamed: <from> → <to>", "untracked: …", "conflict: …". A rename's record is followed by its
// original path (its own NUL field).
export function changeWords(records) {
  const out = [];
  for (let i = 0; i < records.length; i++) {
    const r = String(records[i]);
    if (r.startsWith('? ')) out.push(`untracked: ${r.slice(2)}`);
    else if (r.startsWith('! ')) out.push(`ignored: ${r.slice(2)}`);
    else if (r.startsWith('1 ')) {
      const f = r.split(' ');
      const xy = f[1] ?? '';
      const path = f.slice(8).join(' ');
      out.push(`${xy.includes('A') ? 'added' : xy.includes('D') ? 'deleted' : 'modified'}: ${path}`);
    } else if (r.startsWith('2 ')) {
      const path = r.split(' ').slice(9).join(' ');
      const from = records[i + 1] ?? '?';
      i += 1;
      out.push(`${/^2 .C/.test(r) || /^2 C/.test(r) ? 'copied' : 'renamed'}: ${from} → ${path}`);
    } else if (r.startsWith('u ')) out.push(`conflict: ${r.split(' ').slice(10).join(' ')}`);
    else out.push(r);
  }
  return out;
}

async function discard(ticket, io, store) {
  const state = readTicketStatus(store, ticket)?.status?.state ?? null;
  if (state !== 'in-progress') throw new MiraiError(`${ticket} is ${state ?? 'not started'}; only an in-progress ticket's step can be discarded`, EXIT.BLOCKED);
  let last = null;
  try {
    last = JSON.parse(readFileSync(buildRecordPath(store, ticket), 'utf8'));
  } catch {
    last = null;
  }
  // Uncommitted work goes first: with changes in the tree, the discard goes back to HEAD only, so
  // a committed step is never thrown away with them (a launch cut short adds no checkpoint: unit 22
  // re-review). A clean tree goes back to the last checkpoint.
  const dirty = workTreeChanges(store.checkout, store.gitEnv).length > 0;
  const last0 = lastCheckpoint(store, ticket, last?.creation_sha ?? null);
  const head = commitOf(store.checkout, 'HEAD', store.gitEnv);
  const cp = dirty ? { n: last0 ? `${last0.n}+` : 'HEAD', step: 'uncommitted work only', sha: head } : last0;
  if (!cp?.sha) throw new MiraiError(`${ticket} has no checkpoint to go back to`, EXIT.BLOCKED);
  const branch = symbolicBranch(store.checkout, 'HEAD', store.gitEnv);
  // The build record's branch, or (unit 28) one registered to the ticket: a build killed before its
  // record was written leaves only the registration, and its uncommitted work.
  const own = last?.branch ? [last.branch] : dirty ? ticketBranches(store, ticket) : [];
  if (!own.includes(branch)) throw new MiraiError(`the checkout isn't on ${ticket}'s branch${own.length ? ` (${own.at(-1)})` : ''}`, EXIT.BLOCKED);
  // The checkpoint must be in this branch's history: never a reset to another branch's commit.
  if (!isAncestor(store.checkout, cp.sha, 'HEAD', store.gitEnv)) throw new MiraiError(`the checkpoint ${cp.sha.slice(0, 12)} isn't in ${branch}'s history`, EXIT.BLOCKED);
  const commits = commitsSince(store.checkout, cp.sha, 'HEAD', store.gitEnv) ?? [];
  const changes = workTreeChanges(store.checkout, store.gitEnv);
  // Unit 52 (52-39, F90): each change in words (modified: <path>), never git's raw record.
  const words = changeWords(changes);
  io.stdout.write(`ticket:     ${ticket} on ${branch}\ncheckpoint: ${cp.n} (${cp.step}), ${cp.sha.slice(0, 12)}\ngoes away:  ${commits.length} commit(s), ${words.length} uncommitted change(s)${words.length ? ` (such as ${plain(words[0])})` : ''}\n`);
  const prompter = createPrompter(io);
  try {
    await confirmByTyping(prompter, ticket);
  } finally {
    prompter.close();
  }
  // The kept session believes in edits that are about to go: the next round starts fresh (unit 21c),
  // forgotten first so a stop in between can't leave it.
  forgetSession(agentSessionDir(store, ticket));
  resetTo(store.checkout, cp.sha, store.gitEnv);
  // Ignored files under protected paths that differ from before the step: listed, never deleted.
  let ignored = [];
  try {
    const trust = snapshot({ cwd: io.cwd, env: io.env });
    const now = ignoredFingerprint({ root: store.checkout, env: store.gitEnv, rules: protectionRules(trustedRegistry(trust), trustedConfig(trust)) });
    const before = last?.ignored_before ?? {};
    ignored = [...new Set([...Object.keys(now), ...Object.keys(before)])].filter((p) => now[p] !== before[p]).sort();
  } catch {
    ignored = [];
  }
  // Where fix rounds start again (21c re-review): the failing step the reset went back to, if it's one;
  // else none, and the next step is a build.
  const fixFrom = [last?.fix_from, last?.fix_from_prev].find((x) => x?.commit === cp.sha) ?? null;
  atomicWrite(buildRecordPath(store, ticket), `${JSON.stringify({ ...(last ?? { branch }), outcome: 'discarded', discarded_to: cp.sha, commit: null, fingerprint: null, checked_fingerprint: null, head: commitOf(store.checkout, 'HEAD', store.gitEnv), fix_from: fixFrom, fix_from_prev: null }, null, 2)}\n`);
  appendEvent(store, { type: 'note', by: 'script', item: ticket, message: `discarded the last step: ${branch} back to checkpoint ${cp.n} (${cp.sha.slice(0, 12)})` });
  io.stdout.write(`discarded: ${branch} is back at checkpoint ${cp.n}; ${ticket} stays in-progress\n`);
  if (ignored.length) io.stdout.write(`  ignored files under protected paths that changed, left as they are: ${ignored.slice(0, 20).map(plain).join(', ')}\n`);
  return EXIT.OK;
}
