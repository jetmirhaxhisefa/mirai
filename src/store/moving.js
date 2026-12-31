import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { readBuild } from './attempt.js';
import { atomicWrite } from './files.js';
import { commitOf, moveBranchRef, resetTo, setRef, symbolicBranch, workTreeChanges } from './git.js';

// Unit 58j (S3): MIRAI's own commit on a ticket's branch and the build record that names it are two
// writes. A crash between them left a branch ahead of its record: every later step refused it
// (`build-moved`), and a rebase carried a half-made commit, conflict markers and all, into review. So
// where a step is about to move the branch from is written first, and gone once the record is kept.
// The ticket's next step finds a move that never ended and takes it back: the step runs again. The
// commit is kept under refs/mirai/undone/<ticket>/, so nothing is lost.

const movingPath = (store, ticket) => join(store.dir, 'tickets', ticket, 'moving.json');

// `kind`: 'step' (one commit on top of `from`) or 'rebase' (the branch rebuilt elsewhere).
export const startMove = (store, ticket, { branch, from, kind }) => atomicWrite(movingPath(store, ticket), `${JSON.stringify({ branch, from, kind })}\n`);
export const endMove = (store, ticket) => rmSync(movingPath(store, ticket), { force: true });

// Takes back a move a crash cut. Returns the ref the commit is kept under, or null: nothing to take
// back, or not MIRAI's alone (changes in the tree, a commit of yours on top): left as it is.
export function undoHalfMove(store, ticket) {
  if (!existsSync(movingPath(store, ticket))) return null;
  const root = store.checkout;
  const env = store.gitEnv;
  let m = null;
  try {
    m = JSON.parse(readFileSync(movingPath(store, ticket), 'utf8'));
  } catch {
    m = null;
  }
  const head = m ? commitOf(root, `refs/heads/${m.branch}`, env) : null;
  const last = readBuild(store, ticket);
  if (!head || head === m.from || [last?.head, last?.commit].includes(head)) {
    endMove(store, ticket);
    return null;
  }
  const here = symbolicBranch(root, 'HEAD', env) === m.branch;
  if (here && workTreeChanges(root, env).length) return null;
  if (m.kind === 'step' && commitOf(root, `${head}^1`, env) !== m.from) {
    endMove(store, ticket);
    return null;
  }
  const ref = `refs/mirai/undone/${ticket}/${head.slice(0, 12)}`;
  setRef(root, ref, head, env);
  if (here) resetTo(root, m.from, env);
  else moveBranchRef(root, m.branch, m.from, head, env);
  endMove(store, ticket);
  return ref;
}
