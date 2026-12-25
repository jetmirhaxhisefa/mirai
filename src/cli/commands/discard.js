import { readFileSync } from 'node:fs';

import { buildRecordPath, readBuild } from '../../store/attempt.js';
import { EXIT } from '../exit-codes.js';
import { MiraiError } from '../errors.js';
import { checkTicketArg, confirmByTyping } from '../human-move.js';
import { createPrompter, requireTty } from '../tty.js';
import { handedCommit } from '../../agent/qa-records.js';
import { lastCheckpoint } from '../../agent/checkpoints.js';
import { agentSessionDir, forgetSession } from '../../agent/session.js';
import { plain } from '../../status/text.js';
import { atomicWrite } from '../../store/files.js';
import { undoHalfMove } from '../../store/moving.js';
import { changedNames, commitOf, commitsSince, isAncestor, resetTo, switchBranch, symbolicBranch, workTreeChanges } from '../../store/git.js';
import { declaredChanges, planPath } from '../../agent/plan.js';
import { testRows } from '../../agent/tdd.js';
import { codeMap } from '../../review/code-map.js';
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
  usage: 'mirai discard <ticket> [--also <path>]',
  positionals: { min: 1, max: 1 },
  // Unit 56c (56c-7, F173): a new file the plan doesn't name is kept unless you name it here.
  options: {
    also: { type: 'string', multiple: true, description: 'a new file the plan doesn\'t name that goes too (repeatable); every other such file is kept and listed' },
  },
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
      return discard(ticket, io, store, { also: (args.values.also ?? []).flatMap((x) => String(x).split(',')).map((x) => x.trim().replace(/^\.\//, '')).filter(Boolean) });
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

// Unit 56c (56c-7): the paths a plan names: its Code map, its declared changes and its test rows'
// files. A new file on one of them is the step's work; any other is kept unless `--also` names it.
export function planNamedPaths(planText) {
  if (!planText) return new Set();
  const out = new Set(codeMap(planText).map((r) => r.path.replace(/`/g, '').trim()));
  for (const d of declaredChanges(planText)) if (d.item && !/^(?:npm|composer):/.test(d.item)) out.add(d.item.replace(/`/g, '').trim());
  for (const r of testRows(planText)) if (r.path) out.add(r.path);
  return new Set([...out].map((p) => p.replace(/^\.\//, '')).filter(Boolean));
}

// Unit 56c (56c-7): what the discard does to each file, before you type the key: the files of the
// commits that go, every uncommitted change, every new file it removes, then every one it keeps.
export function discardList({ commitFiles, words, untracked, named, also }) {
  const removed = untracked.filter((p) => named.has(p) || also.includes(p));
  const kept = untracked.filter((p) => !removed.includes(p));
  const lines = [];
  for (const f of commitFiles) lines.push(`  in a commit that goes: ${f}`);
  for (const w of words.filter((x) => !x.startsWith('untracked: '))) lines.push(`  uncommitted, goes back: ${w}`);
  for (const f of removed) lines.push(`  new file, removed: ${f}${named.has(f) ? '' : ' (--also)'}`);
  for (const f of kept) lines.push(`  kept: ${f} (a new file the plan doesn't name; --also ${f} removes it)`);
  return { lines, removed, kept };
}

async function discard(ticket, io, store, { also = [] } = {}) {
  const state = readTicketStatus(store, ticket)?.status?.state ?? null;
  if (state !== 'in-progress') throw new MiraiError(`${ticket} is ${state ?? 'not started'}; only an in-progress ticket's step can be discarded`, EXIT.BLOCKED);
  // Unit 58j (S3): a step a crash cut after MIRAI's commit and before its record: that commit alone is
  // the step's work. Taken back (and kept), never a whole checkpoint with the finished step before it.
  const undone = undoHalfMove(store, ticket);
  if (undone) {
    forgetSession(agentSessionDir(store, ticket));
    io.stdout.write(`discarded: the step a crash had cut is taken back (kept as ${undone}); ${ticket} stays in-progress\n`);
    return EXIT.OK;
  }
  const last = readBuild(store, ticket);
  // Uncommitted work goes first: with changes in the tree, the discard goes back to HEAD only, so
  // a committed step is never thrown away with them (a launch cut short adds no checkpoint: unit 22
  // re-review). A clean tree goes back to the last checkpoint.
  const dirty = workTreeChanges(store.checkout, store.gitEnv).length > 0;
  const last0 = lastCheckpoint(store, ticket, last?.creation_sha ?? null);
  let branch = symbolicBranch(store.checkout, 'HEAD', store.gitEnv);
  // The build record's branch, or (unit 28) one registered to the ticket: a build killed before its
  // record was written leaves only the registration, and its uncommitted work.
  const own = last?.branch ? [last.branch] : dirty ? ticketBranches(store, ticket) : [];
  // Unit 56c (56c-6, F172): with a clean tree on another branch (the run went back to the
  // integration branch), discard switches to the ticket's branch itself.
  if (!dirty && last?.branch && branch !== last.branch && commitOf(store.checkout, `refs/heads/${last.branch}`, store.gitEnv)) {
    switchBranch(store.checkout, last.branch, null, store.gitEnv);
    io.stdout.write(`note: switched to ${plain(last.branch)}, ${ticket}'s branch\n`);
    branch = last.branch;
  }
  if (!own.includes(branch)) throw new MiraiError(`the checkout isn't on ${ticket}'s branch${own.length ? ` (${own.at(-1)})` : ''}`, EXIT.BLOCKED);
  const head = commitOf(store.checkout, 'HEAD', store.gitEnv);
  const cp = dirty ? { n: last0 ? `${last0.n}+` : 'HEAD', step: 'uncommitted work only', sha: head } : last0;
  if (!cp?.sha) throw new MiraiError(`${ticket} has no checkpoint to go back to`, EXIT.BLOCKED);
  // The checkpoint must be in this branch's history: never a reset to another branch's commit.
  if (!isAncestor(store.checkout, cp.sha, 'HEAD', store.gitEnv)) throw new MiraiError(`the checkpoint ${cp.sha.slice(0, 12)} isn't in ${branch}'s history`, EXIT.BLOCKED);
  const commits = commitsSince(store.checkout, cp.sha, 'HEAD', store.gitEnv) ?? [];
  const changes = workTreeChanges(store.checkout, store.gitEnv);
  // Unit 52 (52-39, F90): each change in words (modified: <path>), never git's raw record.
  const words = changeWords(changes);
  // Unit 56c (56c-7, F173): every file, and what happens to it.
  let planText = null;
  try {
    planText = readFileSync(planPath(store, ticket), 'utf8');
  } catch {
    planText = null;
  }
  const named = planNamedPaths(planText);
  const untracked = changes.filter((r) => String(r).startsWith('? ')).map((r) => String(r).slice(2));
  const unknown = also.filter((p) => !untracked.includes(p));
  if (unknown.length) throw new MiraiError(`--also names ${unknown.map(plain).join(', ')}, which isn't a new file here`, EXIT.USAGE);
  const commitFiles = commits.length ? changedNames(store.checkout, cp.sha, 'HEAD', store.gitEnv) : [];
  const list = discardList({ commitFiles, words, untracked, named, also });
  io.stdout.write(`ticket:     ${ticket} on ${branch}\ncheckpoint: ${cp.n} (${cp.step}), ${cp.sha.slice(0, 12)}\ngoes away:  ${commits.length} commit(s), ${words.length - list.kept.length} uncommitted change(s); kept: ${list.kept.length} new file(s)\n${list.lines.map(plain).join('\n')}${list.lines.length ? '\n' : ''}`);
  const prompter = createPrompter(io);
  try {
    await confirmByTyping(prompter, ticket);
  } finally {
    prompter.close();
  }
  // The kept session believes in edits that are about to go: the next round starts fresh (unit 21c),
  // forgotten first so a stop in between can't leave it.
  forgetSession(agentSessionDir(store, ticket));
  resetTo(store.checkout, cp.sha, store.gitEnv, { clean: list.removed });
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
  // Unit 58j (S3): only uncommitted work went, and the last step's finished commit is where the branch
  // is: its record stands, with the review and QA findings on it (seed 1678).
  const stands = dirty && handedCommit(last) === head;
  if (!stands) atomicWrite(buildRecordPath(store, ticket), `${JSON.stringify({ ...(last ?? { branch }), outcome: 'discarded', discarded_to: cp.sha, commit: null, fingerprint: null, checked_fingerprint: null, head: commitOf(store.checkout, 'HEAD', store.gitEnv), fix_from: fixFrom, fix_from_prev: null }, null, 2)}\n`);
  appendEvent(store, { type: 'note', by: 'script', item: ticket, message: `discarded the last step: ${branch} back to checkpoint ${cp.n} (${cp.sha.slice(0, 12)}); ${commitFiles.length} file(s) in commits, ${words.length - untracked.length} uncommitted change(s), ${list.removed.length} new file(s) removed, ${list.kept.length} kept` });
  io.stdout.write(`discarded: ${branch} is back at checkpoint ${cp.n}; ${ticket} stays in-progress\n`);
  if (list.kept.length) io.stdout.write(`  kept, not named by the plan: ${list.kept.slice(0, 20).map(plain).join(', ')}${list.kept.length > 20 ? ` and ${list.kept.length - 20} more` : ''}\n`);
  if (ignored.length) io.stdout.write(`  ignored files under protected paths that changed, left as they are: ${ignored.slice(0, 20).map(plain).join(', ')}\n`);
  return EXIT.OK;
}
